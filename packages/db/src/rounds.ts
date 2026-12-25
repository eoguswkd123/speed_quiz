/**
 * 회차 준비·결과 저장·재시작 복구 (기획안 8.5·9.3, 아키텍처 2.3).
 * 진행 중인 회차는 게임 서버 메모리에 있고, 여기서는 DB에 읽고 쓰기만 함.
 */
import type { Db } from './client';
import { AnswerStatus, RoundStatus, type Prisma } from './generated/prisma/client';

/** 같은 문제를 다시 내기까지의 간격 */
const REPEAT_MS = 24 * 3600_000;

export interface PreparedRound {
  id: string;
  startsAt: Date;
  /** 카테고리 이름 */
  category: string;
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
function shuffledOrder(): number[] {
  const order = [1, 2, 3, 4];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/**
 * 다음에 낼 문제를 랜덤으로 고름 (기획안 8.5). 24시간 안에 나온 문제는 뺌.
 * 문제가 모자라 모두 24시간 안에 나왔으면, 나온 지 오래된 절반 중에서 고름 (방금 나온 문제가 또 나오지 않게).
 */
async function pickQuestion(db: Db, startsAt: Date): Promise<string | null> {
  const dayAgo = new Date(startsAt.getTime() - REPEAT_MS);
  const [pick] = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM (
      SELECT q.id, q.last_served_at IS NULL OR q.last_served_at <= ${dayAgo} AS fresh,
             row_number() OVER (ORDER BY q.last_served_at NULLS FIRST) AS age_rank, count(*) OVER () AS total
      FROM questions q JOIN question_categories c ON c.code = q.category_code
      WHERE q.review_status = 'approved' AND q.serve_status = 'available' AND c.is_active
    ) pool
    WHERE fresh OR age_rank * 2 <= total + 1
    ORDER BY fresh DESC, random()
    LIMIT 1`;
  return pick?.id ?? null;
}

/**
 * startsAt에 시작할 회차의 문제를 골라 저장. 낼 문제가 없거나 이미 끝난 회차면 null.
 * 시작 전에 서버가 다시 켜져 회차가 이미 있으면 문제를 새로 고름.
 */
export async function prepareRound(db: Db, startsAt: Date): Promise<PreparedRound | null> {
  const existing = await db.round.findUnique({ where: { startsAt }, select: { status: true } });
  if (existing && existing.status !== RoundStatus.scheduled) return null;
  const questionId = await pickQuestion(db, startsAt);
  if (!questionId) return null;
  const data = { questionId, choiceOrder: shuffledOrder() };
  const round = await db.round.upsert({
    where: { startsAt },
    create: { startsAt, ...data },
    update: data,
    include: { question: { include: { category: true } } },
  });

  const q = round.question;
  const original = [q.choice1, q.choice2, q.choice3, q.choice4];
  return {
    id: round.id,
    startsAt,
    category: q.category.name,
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
    if (answers.length > 0) {
      // 회차 도중 파기된 사용자의 답은 익명으로 저장. 저장이 끝날 때까지는 지워지지 않게 잠금
      const ids = answers.map((a) => a.userId);
      const users = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE id = ANY(${ids}::uuid[]) FOR KEY SHARE`;
      const existing = new Set(users.map((u) => u.id));
      await tx.answer.createMany({ data: answers.map((a) => ({ ...a, roundId, userId: existing.has(a.userId) ? a.userId : null })) });
    }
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
 * 준비만 하고 보여 주지 못한 회차는 예정으로 남겨 둠 (RoundStatus.scheduled 설명 참고).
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
