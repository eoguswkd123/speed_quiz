/** 문제 신고 접수와 처리 (기획안 8.4·8.5) */
import { ROUND_MS, type ReportReason } from '@speed-quiz/protocol';

import type { Db } from './client';
import type { Prisma } from './generated/prisma/client';
import { kstDayStart } from './rankings';

/** 확인 안 된 신고가 이만큼 쌓이면 출제를 멈춤 */
const PAUSE_AT = 3;
const REPORT_PAUSE_REASON = `신고 ${PAUSE_AT}건`;

/** 틀린 내용으로 쌓인 통계는 버림 */
const NO_STATS = { answerCount: 0, correctCount: 0, correctMsSum: 0, fastestCorrectMs: null };

/** 신고 접수와 처리가 겹쳐도 순서대로 되게 문제 행을 잠금 */
const lockQuestion = (tx: Prisma.TransactionClient, id: string) =>
  tx.$queryRaw`SELECT 1 FROM questions WHERE id = ${id}::uuid FOR UPDATE`;

/** 신고 저장. 같은 사람이 다시 신고하면 1건으로 봄. 아직 시작하지 않았거나 없는 회차면 false */
export async function reportQuestion(
  db: Db,
  userId: string,
  roundId: string,
  reason: ReportReason,
  now = new Date(),
): Promise<boolean> {
  const round = await db.round.findUnique({ where: { id: roundId } });
  if (!round || round.startsAt > now) return false;
  const { questionId } = round;
  await db.$transaction(async (tx) => {
    await lockQuestion(tx, questionId);
    const [current, question] = [
      await tx.round.findUniqueOrThrow({ where: { id: roundId } }),
      await tx.question.findUniqueOrThrow({ where: { id: questionId } }),
    ];
    if (current.status === 'voided' || question.serveStatus === 'deleted') return; // 이미 처리한 문제
    await tx.questionReport.createMany({ data: [{ questionId, roundId, userId, reason }], skipDuplicates: true });
    const pending = await tx.questionReport.count({ where: { questionId, status: 'pending' } });
    if (pending >= PAUSE_AT && question.serveStatus === 'available') {
      // 정답률 때문에 이미 확인한 문제면 그 사유를 남겨, 다시 낼 때 같은 이유로 또 멈추지 않게 함 (pauseOutliers)
      await tx.question.update({
        where: { id: questionId },
        data: { serveStatus: 'paused', pauseReason: question.pauseReason ?? REPORT_PAUSE_REASON },
      });
    }
  });
  return true;
}

/** 사람이 확인할 문제: 신고가 있거나 출제가 멈춘 문제. 멈춘 것, 신고 많은 것부터 */
export async function questionsToCheck(db: Db) {
  const rows = await db.question.findMany({
    where: {
      serveStatus: { not: 'deleted' },
      OR: [{ serveStatus: 'paused' }, { reports: { some: { status: 'pending' } } }],
    },
    include: { reports: { where: { status: 'pending' }, select: { reason: true } } },
    orderBy: { createdAt: 'asc' },
  });
  const paused = (q: (typeof rows)[number]) => Number(q.serveStatus === 'paused');
  return rows.sort((a, b) => paused(b) - paused(a) || b.reports.length - a.reports.length);
}

const VOID_REASON = { void: '틀린 문제 (삭제)', fix: '정답 오류 (정정)', review: '문제 오류 (다시 검수)' };

export type CheckDecision =
  /** 문제없음: 다시 출제 */
  | { type: 'keep' }
  /** 삭제만 하고 점수는 그대로 */
  | { type: 'delete' }
  /** 틀린 문제: 오늘 점수를 취소하고 삭제 */
  | { type: 'void' }
  /** 정답이 잘못 등록됨: 오늘 점수를 취소하고, 고쳐서 다시 출제 */
  | { type: 'fix'; answerNo: number; explanation: string | null }
  /** 고쳐야 함: 오늘 점수를 취소하고 검수 대기로. 고쳐서 다시 승인할 때까지 나오지 않음 */
  | { type: 'review' };

/**
 * 확인 결과 반영. 점수가 취소된 회차 수를 반환.
 * 무효는 오늘(한국 시간) 회차만. 이미 끝난 지난 랭킹은 고치지 않음 (기획안 8.4). 랭킹은 답안에서 매번 계산하므로 바로 반영됨.
 * 'busy': 지금 나오고 있거나 곧 나올 문제라 잠시 뒤 다시. 'gone': 다른 사람이 이미 처리함.
 */
export async function resolveQuestion(
  db: Db,
  questionId: string,
  decision: CheckDecision,
  now = new Date(),
): Promise<number | 'busy' | 'gone'> {
  return db.$transaction(async (tx) => {
    await lockQuestion(tx, questionId);
    const question = await tx.question.findUniqueOrThrow({
      where: { id: questionId },
      include: { reports: { where: { status: 'pending' }, select: { id: true } } },
    });
    if (question.serveStatus === 'deleted' || (question.serveStatus !== 'paused' && question.reports.length === 0)) {
      return 'gone';
    }

    let voided = 0;
    if (decision.type !== 'keep' && decision.type !== 'delete') {
      // 결과를 저장하기 전인 회차는 무효로 바꿀 수 없음. 다음 회차는 게임 서버가 이미 옛 내용으로 준비했을 수 있음
      const live = await tx.round.count({
        where: {
          questionId,
          status: 'scheduled',
          startsAt: { gt: new Date(now.getTime() - 2 * ROUND_MS), lte: new Date(now.getTime() + ROUND_MS) },
        },
      });
      if (live > 0) return 'busy';
      const { count } = await tx.round.updateMany({
        where: { questionId, status: 'finished', startsAt: { gte: new Date(kstDayStart(now.getTime())) } },
        data: { status: 'voided', voidedAt: now, voidReason: VOID_REASON[decision.type] },
      });
      voided = count;
    }

    const keptReason = question.pauseReason === REPORT_PAUSE_REASON ? null : question.pauseReason;
    await tx.question.update({
      where: { id: questionId },
      data:
        decision.type === 'keep'
          ? { serveStatus: 'available', pauseReason: keptReason }
          : decision.type === 'fix'
            ? {
                serveStatus: 'available',
                pauseReason: null,
                answerNo: decision.answerNo,
                explanation: decision.explanation,
                ...NO_STATS,
              }
            : decision.type === 'review'
              ? { serveStatus: 'available', pauseReason: null, reviewStatus: 'pending', reviewedAt: null, reviewedBy: null, ...NO_STATS }
              : { serveStatus: 'deleted' },
    });
    await tx.questionReport.updateMany({
      where: { questionId, status: 'pending' },
      data: { status: decision.type === 'keep' ? 'dismissed' : 'accepted', resolvedAt: now, userId: null },
    });
    return voided;
  });
}
