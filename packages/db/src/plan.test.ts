/** 출제 계획과 매일 정리 배치 */
import { ROUND_MS } from '@speed-quiz/protocol';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import type { CategoryGroup } from './generated/prisma/client';
import { adjustDifficulty, pauseOutliers, purgeWithdrawn } from './maintenance';
import { planDay, planSlots, replanToday, type PlanQuestion } from './plan';
import { abortUnfinishedRounds, markServed, prepareRound } from './rounds';
import { seedQuestions } from './seed';
import { resetTables, testDb as db } from './test/db';
import { createDevUser, createSession } from './users';

const DAY = 24 * 3600_000;
const MIDNIGHT = Date.parse('2026-12-22T15:00:00Z'); // 12월 23일 0시 KST
const daySlots = (day: number) => Array.from({ length: 2_880 }, (_, i) => MIDNIGHT + day * DAY + i * ROUND_MS);
const GENERAL = ['geography', 'science', 'history', 'life', 'spelling', 'proverb', 'chosung'];

function pool(general: number, nonsense: number, math: number): PlanQuestion[] {
  const make = (n: number, group: CategoryGroup, categories: string[]) =>
    Array.from({ length: n }, (_, i) => ({
      id: `${group}${i}`, category: categories[i % categories.length]!, group, difficulty: (i % 5) + 1, lastAt: -Infinity,
    }));
  return [...make(general, 'general', GENERAL), ...make(nonsense, 'nonsense', ['nonsense']), ...make(math, 'calculation', ['math'])];
}

/** 여러 날을 이어서 계획하고, 같은 문제 사이의 가장 짧은 간격과 날짜별 결과를 구함 */
function simulate(questions: PlanQuestion[], days: number) {
  const last = new Map<string, number>();
  let minGap = Infinity;
  const plans = Array.from({ length: days }, (_, d) => {
    const slots = daySlots(d);
    const picks = planSlots(slots, questions.map((q) => ({ ...q, lastAt: last.get(q.id) ?? -Infinity })));
    picks.forEach((q, i) => {
      if (last.has(q.id)) minGap = Math.min(minGap, slots[i]! - last.get(q.id)!);
      last.set(q.id, slots[i]!);
    });
    return picks;
  });
  return { plans, minGap };
}
const share = (picks: PlanQuestion[], group: CategoryGroup) => picks.filter((q) => q.group === group).length / picks.length;

describe('출제 계획', () => {
  it('문제가 충분하면 며칠을 이어도 24시간 안에 다시 나오지 않고, 비율·카테고리·난이도가 고름', () => {
    const { plans, minGap } = simulate(pool(3_500, 500, 500), 4);
    expect(minGap).toBeGreaterThanOrEqual(DAY);
    for (const picks of plans) {
      expect(share(picks, 'general')).toBeCloseTo(0.8, 1);
      expect(share(picks, 'nonsense')).toBeCloseTo(0.1, 1);
      for (const c of GENERAL) expect(picks.filter((q) => q.category === c).length).toBeGreaterThan(250);
      const hard = picks.filter((q) => q.difficulty === 5).length / picks.length;
      const mid = picks.filter((q) => q.difficulty === 3).length / picks.length;
      expect(hard).toBeLessThan(mid);
    }
    expect(plans[0]!.slice(0, 50).map((q) => q.id)).not.toEqual(plans[1]!.slice(0, 50).map((q) => q.id));
  });

  it('출시 조건인 2,880개뿐이어도 24시간 간격을 지킴 (넌센스·암산이 조금 많아도 20% 이내)', () => {
    for (const p of [pool(2_304, 288, 288), pool(2_000, 440, 440)]) {
      const { plans, minGap } = simulate(p, 3);
      expect(minGap).toBeGreaterThanOrEqual(DAY);
      for (const picks of plans) expect(new Set(picks.map((q) => q.id)).size).toBe(2_880);
    }
  });

  it('상식이 모자라면 암산을 많이 넣어도 20%까지만, 나머지는 상식을 반복. 10분 안에는 다시 안 나옴', () => {
    const { plans, minGap } = simulate(pool(50, 8, 900), 2);
    expect(minGap).toBeGreaterThanOrEqual(10 * 60_000);
    for (const picks of plans) {
      expect(share(picks, 'calculation')).toBeLessThanOrEqual(0.21);
      expect(share(picks, 'general')).toBeGreaterThan(0.75);
    }
  });

  it('아주 적거나 한 그룹만 있어도 모든 회차를 채움', () => {
    for (const p of [pool(1, 0, 0), pool(7, 2, 40), pool(0, 3, 30), pool(0, 0, 5)]) {
      expect(simulate(p, 1).plans[0]!.filter(Boolean)).toHaveLength(2_880);
    }
    expect(planSlots(daySlots(0), [])).toEqual([]);
  });
});

describe('DB', () => {
  beforeEach(resetTables);
  afterAll(() => db.$disconnect());
  const seed = (n: number, prefix = 'q') =>
    seedQuestions(db, Array.from({ length: n }, (_, i) => ({ category: 'life', text: `${prefix}${i}`, choices: ['1', '2', '3', '4'] as [string, string, string, string] })));

  it('하루치 2,880회차를 넣고, 다시 실행하면 빠진 회차만 채움', async () => {
    await seed(100);
    const from = new Date(MIDNIGHT);
    expect(await planDay(db, from, from)).toBe(2_880);
    expect(await planDay(db, from, from)).toBe(0);
    await db.round.deleteMany({ where: { startsAt: { lt: new Date(MIDNIGHT + 10 * ROUND_MS) } } });
    expect(await planDay(db, from, from)).toBe(10);
    const rounds = await db.round.findMany({ orderBy: { startsAt: 'asc' } });
    expect(rounds[0]!.startsAt).toEqual(from);
    expect(rounds.at(-1)!.startsAt).toEqual(new Date(MIDNIGHT + DAY - ROUND_MS));
  });

  it('다시 계획하면 새 문제가 들어가고, 곧 시작할 회차와 끝난 회차는 그대로', async () => {
    await seed(30);
    const now = new Date(MIDNIGHT + 23 * 3600_000 + 5_000); // 23시 0분 5초
    await planDay(db, now, now);
    const soon = await db.round.findFirstOrThrow({ orderBy: { startsAt: 'asc' } });
    await seed(30, 'new');
    expect(await replanToday(db, now)).toBe(117); // 23:01:30 ~ 23:59:30
    expect(await db.round.findUnique({ where: { id: soon.id } })).toMatchObject({ questionId: soon.questionId });
    expect(await db.round.count({ where: { question: { questionText: { startsWith: 'new' } } } })).toBeGreaterThan(20);
    expect(await db.round.count()).toBe(119);
  });

  it('계획한 뒤 출제를 멈춘 문제는 다른 문제로 바꿈', async () => {
    await seed(2);
    const from = new Date(MIDNIGHT);
    await planDay(db, from, from);
    const round = await db.round.findUniqueOrThrow({ where: { startsAt: from } });
    await db.question.update({ where: { id: round.questionId }, data: { serveStatus: 'paused', pauseReason: '신고 3건' } });
    const prepared = await prepareRound(db, from);
    expect(prepared!.id).toBe(round.id);
    expect((await db.round.findUniqueOrThrow({ where: { startsAt: from } })).questionId).not.toBe(round.questionId);
  });

  it('재시작: 보여 준 회차만 중단, 못 보여 준 회차는 예정으로 남음', async () => {
    await seed(50);
    const from = new Date(MIDNIGHT);
    await planDay(db, from, from);
    const shown = await db.round.findUniqueOrThrow({ where: { startsAt: from } });
    await markServed(db, shown.id);
    expect(await abortUnfinishedRounds(db, new Date(MIDNIGHT + 3600_000))).toBe(1);
    expect(await db.round.findMany({ where: { status: 'aborted' } })).toMatchObject([{ id: shown.id }]);
  });

  it('난이도는 응답 30명부터 정답률로 바꾸고, 95% 이상·10% 미만은 출제를 멈춤', async () => {
    const stats: [string, number, number][] = [['적음', 29, 29], ['외움', 40, 38], ['쉬움', 40, 36], ['보통', 40, 20], ['어려움', 40, 11], ['이상', 40, 3]];
    await seedQuestions(db, stats.map(([text]) => ({ category: 'life', text, choices: ['1', '2', '3', '4'] })));
    for (const [questionText, answerCount, correctCount] of stats) {
      await db.question.updateMany({ where: { questionText }, data: { answerCount, correctCount } });
    }
    expect(await adjustDifficulty(db)).toBe(5);
    expect(await adjustDifficulty(db)).toBe(0);
    expect(await pauseOutliers(db)).toBe(2);
    const by = Object.fromEntries((await db.question.findMany()).map((q) => [q.questionText, q]));
    expect(stats.map(([t]) => by[t]!.difficulty)).toEqual([2, 1, 1, 3, 5, 5]);
    expect(by['외움']).toMatchObject({ serveStatus: 'paused', pauseReason: '정답률 95% (응답 40명)', aiDifficulty: 2 });
    expect(by['이상']!.serveStatus).toBe('paused');
    // 확인 후 다시 내기로 한 문제는 또 멈추지 않음
    await db.question.update({ where: { id: by['외움']!.id }, data: { serveStatus: 'available' } });
    expect(await pauseOutliers(db)).toBe(0);
  });

  it('탈퇴 신청 7일 뒤 사용자와 세션을 지우고, 답안은 익명으로 남김', async () => {
    await seed(1);
    const now = new Date();
    const [old, recent, active] = [await createDevUser(db, 'a', null), await createDevUser(db, 'b', null), await createDevUser(db, 'c', null)];
    await createSession(db, old.id);
    const round = await prepareRound(db, new Date(MIDNIGHT));
    await db.answer.create({ data: { roundId: round!.id, userId: old.id, status: 'wrong', choiceNo: 2, clientElapsedMs: 900, serverElapsedMs: 950 } });
    const pending = (id: string, days: number) =>
      db.user.update({ where: { id }, data: { status: 'withdrawal_pending', withdrawalRequestedAt: new Date(now.getTime() - days * DAY) } });
    await pending(old.id, 7);
    await pending(recent.id, 6.9);
    expect(await purgeWithdrawn(db, now)).toBe(1);
    expect((await db.user.findMany({ orderBy: { devDevice: 'asc' } })).map((u) => u.id)).toEqual([recent.id, active.id]);
    expect(await db.session.count()).toBe(0);
    expect(await db.answer.findMany()).toMatchObject([{ userId: null, status: 'wrong' }]);
  });
});
