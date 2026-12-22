/** 회차·답안 테이블 제약 확인 (DB가 직접 막는 규칙) */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import type { Prisma } from './generated/prisma/client';
import { testDb as db, resetTables } from './test/db';
import { createDevUser } from './users';

const START = new Date('2026-12-22T12:00:00Z');
let questionId: string;
let userId: string;

const newQuestion = (questionText: string, lastServedAt: Date | null = null) =>
  db.question.create({
    data: {
      categoryCode: 'geography',
      difficulty: 2,
      aiDifficulty: 2,
      questionText,
      choice1: '캔버라',
      choice2: '시드니',
      choice3: '멜버른',
      choice4: '퍼스',
      answerNo: 1,
      reviewStatus: 'approved',
      reviewedAt: START,
      lastServedAt,
    },
  });

beforeEach(async () => {
  await resetTables();
  questionId = (await newQuestion('호주의 수도는?')).id;
  userId = (await createDevUser(db, 'a', null)).id;
});
afterAll(() => db.$disconnect());

const newRound = (over: Partial<Prisma.RoundUncheckedCreateInput> = {}) =>
  db.round.create({ data: { startsAt: START, questionId, choiceOrder: [3, 1, 4, 2], ...over } });

/** 정상 정답 하나 (필요한 값만 바꿔 씀) */
const newAnswer = (roundId: string, over: Partial<Prisma.AnswerUncheckedCreateInput> = {}) =>
  db.answer.create({
    data: {
      roundId,
      userId,
      status: 'correct',
      choiceNo: 1,
      clientElapsedMs: 1234,
      serverElapsedMs: 1300,
      combo: 1,
      comboMsSum: 1234,
      ...over,
    },
  });

describe('회차', () => {
  it('정상 회차 — 예정 상태로 시작, 보기 순서 그대로 저장', async () => {
    const r = await newRound();
    expect(r.status).toBe('scheduled');
    expect(r.choiceOrder).toEqual([3, 1, 4, 2]);
  });

  it('같은 시각의 회차는 하나만, 매분 0초·30초만 허용', async () => {
    await newRound();
    await expect(newRound()).rejects.toThrow();
    await newRound({ startsAt: new Date(START.getTime() + 30_000) });
    await expect(newRound({ startsAt: new Date(START.getTime() + 45_000) })).rejects.toThrow();
    await expect(newRound({ startsAt: new Date(START.getTime() + 60_001) })).rejects.toThrow();
  });

  it('보기 순서는 1~4를 한 번씩', async () => {
    for (const choiceOrder of [[1, 2, 3], [1, 2, 3, 3], [0, 1, 2, 3], [1, 2, 3, 4, 4], []]) {
      await expect(newRound({ choiceOrder })).rejects.toThrow();
    }
    await expect(newRound({ choiceOrder: undefined })).rejects.toThrow();
  });

  it('무효면 사유·일시 필수, 무효가 아니면 비어 있어야 함', async () => {
    const { id } = await newRound({ status: 'finished' });
    const update = (data: Prisma.RoundUncheckedUpdateInput) => db.round.update({ where: { id }, data });
    await expect(update({ status: 'voided' })).rejects.toThrow();
    await expect(update({ status: 'voided', voidedAt: START })).rejects.toThrow();
    await expect(update({ voidReason: '정답이 둘' })).rejects.toThrow();
    expect((await update({ status: 'voided', voidedAt: START, voidReason: '정답이 둘' })).status).toBe('voided');
  });

  it('정답자수는 참여자수보다 많을 수 없음', async () => {
    await expect(newRound({ participantCount: 1, correctCount: 2 })).rejects.toThrow();
  });

  it('출제된 문제와 답안이 있는 회차는 삭제할 수 없음', async () => {
    const r = await newRound();
    await expect(db.question.delete({ where: { id: questionId } })).rejects.toThrow();
    await newAnswer(r.id);
    await expect(db.round.delete({ where: { id: r.id } })).rejects.toThrow();
  });

  it('SQL로 직접 수정해도 updated_at 갱신', async () => {
    const r = await newRound();
    await new Promise((done) => setTimeout(done, 20));
    await db.$executeRaw`UPDATE rounds SET status = 'finished' WHERE id = ${r.id}::uuid`;
    const after = await db.round.findUniqueOrThrow({ where: { id: r.id } });
    expect(after.updatedAt.getTime()).toBeGreaterThan(r.updatedAt.getTime());
  });
});

describe('답안', () => {
  it('한 회차에 한 번만 답할 수 있음', async () => {
    const r = await newRound();
    await newAnswer(r.id);
    await expect(newAnswer(r.id)).rejects.toThrow();
  });

  it('사용자를 삭제하면 답안은 남고 사용자만 비워짐 (익명화) — 여러 명이어도', async () => {
    const r = await newRound();
    const b = await createDevUser(db, 'b', null);
    await newAnswer(r.id);
    await newAnswer(r.id, { userId: b.id });
    await db.user.deleteMany();
    const left = await db.answer.findMany();
    expect(left.map((a) => a.userId)).toEqual([null, null]);
    expect(left[0]!.clientElapsedMs).toBe(1234);
  });

  it('이탈 무효는 고른 보기·앱 측정 시간을 저장하지 않음, 그 외에는 필수', async () => {
    const r = await newRound();
    const away = { status: 'away_void', hasLeftApp: true, combo: 0, comboMsSum: 0 } as const;
    await expect(newAnswer(r.id, away)).rejects.toThrow();
    await expect(newAnswer(r.id, { ...away, choiceNo: null, clientElapsedMs: null, hasLeftApp: false })).rejects.toThrow();
    await expect(newAnswer(r.id, { choiceNo: null })).rejects.toThrow();
    await expect(newAnswer(r.id, { clientElapsedMs: null })).rejects.toThrow();
    expect((await newAnswer(r.id, { ...away, choiceNo: null, clientElapsedMs: null })).status).toBe('away_void');
  });

  it('정답이면 콤보 1 이상, 아니면 0', async () => {
    const r = await newRound();
    await expect(newAnswer(r.id, { combo: 0, comboMsSum: 0 })).rejects.toThrow();
    await expect(newAnswer(r.id, { comboMsSum: 1000 })).rejects.toThrow(); // 이번 답 시간보다 짧을 수 없음
    await expect(newAnswer(r.id, { status: 'wrong', choiceNo: 2 })).rejects.toThrow();
    expect((await newAnswer(r.id, { status: 'wrong', choiceNo: 2, combo: 0, comboMsSum: 0 })).combo).toBe(0);
  });

  it('범위를 벗어난 값은 거절', async () => {
    const r = await newRound();
    await expect(newAnswer(r.id, { choiceNo: 5 })).rejects.toThrow();
    await expect(newAnswer(r.id, { clientElapsedMs: -1 })).rejects.toThrow();
    await expect(newAnswer(r.id, { serverElapsedMs: -1 })).rejects.toThrow();
    await expect(newAnswer(r.id, { rttMs: -1 })).rejects.toThrow();
  });
});

it('출제 색인: 한 번도 안 나온 문제가 맨 앞 (NULLS FIRST)', async () => {
  const [row] = await db.$queryRaw<{ indexdef: string }[]>`
    SELECT indexdef FROM pg_indexes WHERE indexname = 'questions_serve_pick_idx'`;
  expect(row!.indexdef).toContain('last_served_at NULLS FIRST');
  await newQuestion('물의 화학식은?', START);
  const next = await db.question.findMany({ orderBy: { lastServedAt: { sort: 'asc', nulls: 'first' } } });
  expect(next.map((q) => q.lastServedAt)).toEqual([null, START]);
});
