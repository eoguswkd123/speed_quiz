/**
 * 회차 준비·결과 저장·재시작 복구 (기획안 8.5·9.3, 아키텍처 2.3).
 * 진행 중인 회차는 게임 서버 메모리에 있고, 여기서는 DB에 읽고 쓰기만 함.
 */
import type { Db } from './client';
import { AnswerStatus, RoundStatus, type Prisma } from './generated/prisma/client';

export interface PreparedRound {
  id: string;
  startsAt: Date;
  text: string;
  /** 이번 회차 순서로 섞은 보기 */
  choices: string[];
  /** 화면 위치별 원래 보기 번호 (1~4) */
  choiceOrder: number[];
  /** 섞은 순서에서 정답 위치 (0~3) */
  correctIndex: number;
  explanation: string | null;
}

/** 보기 순서 섞기: 화면 위치별 원래 보기 번호 */
export function shuffledOrder(): number[] {
  const order = [1, 2, 3, 4];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/** 계획에 없을 때 낼 문제: 가장 오래 안 나온 것 */
async function pickQuestion(db: Db): Promise<string | null> {
  const [pick] = await db.$queryRaw<{ id: string }[]>`
    SELECT q.id FROM questions q JOIN question_categories c ON c.code = q.category_code
    WHERE q.review_status = 'approved' AND q.serve_status = 'available' AND c.is_active
    ORDER BY q.last_served_at NULLS FIRST, random()
    LIMIT 1`;
  return pick?.id ?? null;
}

/**
 * startsAt에 시작할 회차를 준비. 출제 계획(plan.ts)에 있으면 그대로 쓰고, 없으면 문제를 골라 만듦.
 * 계획한 뒤 출제가 중지된 문제면 다른 문제로 바꿈. 낼 문제가 없으면 null.
 */
export async function prepareRound(db: Db, startsAt: Date): Promise<PreparedRound | null> {
  const include = { question: { include: { category: true } } };
  let round = await db.round.findUnique({ where: { startsAt }, include });
  if (round && round.status !== RoundStatus.scheduled) return null;
  const planned = round?.question;
  if (!round || planned?.reviewStatus !== 'approved' || planned.serveStatus !== 'available' || !planned.category.isActive) {
    const questionId = await pickQuestion(db);
    if (!questionId) return null;
    round = round
      ? await db.round.update({ where: { id: round.id }, data: { questionId }, include })
      : await db.round.create({ data: { startsAt, questionId, choiceOrder: shuffledOrder() }, include });
  }

  const q = round.question;
  const original = [q.choice1, q.choice2, q.choice3, q.choice4];
  return {
    id: round.id,
    startsAt,
    text: q.questionText,
    choices: round.choiceOrder.map((no) => original[no - 1]!),
    choiceOrder: round.choiceOrder,
    correctIndex: round.choiceOrder.indexOf(q.answerNo),
    explanation: q.explanation,
  };
}

export type RoundAnswer = Omit<Prisma.AnswerCreateManyInput, 'id' | 'roundId' | 'userId' | 'createdAt'> & { userId: string };

/**
 * 회차 결과를 한 번에 저장: 회차 완료 + 답안 + 문제 통계.
 * 이미 저장된 회차면 아무것도 하지 않고 false (저장 응답이 끊겨 다시 시도해도 두 번 더해지지 않음).
 */
export async function finishRound(db: Db, roundId: string, answers: RoundAnswer[]): Promise<boolean> {
  const correct = answers.filter((a) => a.status === AnswerStatus.correct);
  // 문제 통계는 검증 실패·이탈 무효를 뺀 답만 (정답률이 흔들리지 않게)
  const valid = correct.length + answers.filter((a) => a.status === AnswerStatus.wrong).length;
  const times = correct.map((a) => a.clientElapsedMs!);
  const fastest = times.length > 0 ? times.reduce((a, b) => Math.min(a, b)) : null;
  const msSum = times.reduce((a, b) => a + b, 0);

  return db.$transaction(async (tx) => {
    const { count } = await tx.round.updateMany({
      where: { id: roundId, status: RoundStatus.scheduled },
      data: {
        status: RoundStatus.finished,
        participantCount: answers.filter((a) => a.status !== AnswerStatus.away_void).length,
        correctCount: correct.length,
      },
    });
    if (count === 0) return false;
    if (answers.length > 0) await tx.answer.createMany({ data: answers.map((a) => ({ ...a, roundId })) });
    // LEAST는 NULL을 무시함 → 정답자가 없으면 기존 값 유지
    await tx.$executeRaw`
      UPDATE questions q SET
        served_count = q.served_count + 1,
        answer_count = q.answer_count + ${valid}::int,
        correct_count = q.correct_count + ${correct.length}::int,
        correct_ms_sum = q.correct_ms_sum + ${msSum}::bigint,
        fastest_correct_ms = LEAST(q.fastest_correct_ms, ${fastest}::int),
        last_served_at = r.starts_at
      FROM rounds r WHERE r.id = ${roundId}::uuid AND q.id = r.question_id`;
    return true;
  });
}

/** 문제를 공개한 직후 최종출제일시를 기록. 결과를 저장하기 전에 서버가 꺼져도 보여 준 문제인지 알 수 있음 */
export async function markServed(db: Db, roundId: string): Promise<void> {
  await db.$executeRaw`
    UPDATE questions q SET last_served_at = r.starts_at
    FROM rounds r WHERE r.id = ${roundId}::uuid AND q.id = r.question_id`;
}

/**
 * 서버 시작 시 1회: 문제를 보여 줬는데 결과가 없는 회차를 중단 처리 (기획안 9.3 서버 재시작).
 * 서버가 꺼져 있어 보여 주지 못한 회차는 예정으로 남겨 둠 (RoundStatus.scheduled 설명 참고).
 */
export function abortUnfinishedRounds(db: Db, now: Date): Promise<number> {
  return db.$executeRaw`
    UPDATE rounds r SET status = 'aborted'
    FROM questions q WHERE q.id = r.question_id AND r.status = 'scheduled'
      AND r.starts_at <= ${now} AND q.last_served_at = r.starts_at`;
}

export interface PlayerProgress {
  combo: number;
  comboMsSum: number;
  awayStreak: number;
}

/**
 * 서버 재시작 후 이어 갈 콤보·이탈 연속 횟수. dayStart = 오늘 0시(KST).
 * 무응답은 저장하지 않으므로, 가장 최근 완료 회차에 답이 있을 때만 콤보가 이어짐. 중단된 회차는 없던 것으로 봄.
 */
export async function loadProgress(db: Db, userId: string, dayStart: Date): Promise<PlayerProgress> {
  const [recent, lastRound, lastVoid] = await Promise.all([
    db.answer.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 }),
    db.round.findFirst({
      where: { status: { in: [RoundStatus.finished, RoundStatus.voided] } },
      orderBy: { startsAt: 'desc' },
    }),
    db.sanction.findFirst({ where: { userId, canceledAt: null, scoresVoidFrom: { not: null } }, orderBy: { createdAt: 'desc' } }),
  ]);
  const firstStayed = recent.findIndex((a) => !a.hasLeftApp);
  const awayStreak = firstStayed === -1 ? recent.length : firstStayed;
  const last = recent[0];
  const voided = lastVoid && lastRound && lastVoid.createdAt > lastRound.startsAt; // 제재로 취소된 콤보
  const continues = last && lastRound && last.roundId === lastRound.id && lastRound.startsAt >= dayStart && !voided;
  return { combo: continues ? last.combo : 0, comboMsSum: continues ? last.comboMsSum : 0, awayStreak };
}
