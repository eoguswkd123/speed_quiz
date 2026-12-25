/** 매일 정리 배치와 재시작 복구 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { adjustDifficulty, pauseOutliers, purgeWithdrawn } from './maintenance';
import { abortUnfinishedRounds, markServed, prepareRound } from './rounds';
import { seedQuestions } from './seed';
import { resetTables, testDb as db } from './test/db';
import { createDevUser, createSession, setProfile } from './users';

const DAY = 24 * 3600_000;
const MIDNIGHT = Date.parse('2026-12-22T15:00:00Z'); // 12월 23일 0시 KST

describe('DB', () => {
  beforeEach(resetTables);
  afterAll(() => db.$disconnect());
  const seed = (n: number, prefix = 'q') =>
    seedQuestions(db, Array.from({ length: n }, (_, i) => ({ category: 'life', text: `${prefix}${i}`, choices: ['1', '2', '3', '4'] as [string, string, string, string] })));

  it('재시작: 보여 준 회차만 중단, 못 보여 준 회차는 예정으로 남음', async () => {
    await seed(50);
    const shown = await prepareRound(db, new Date(MIDNIGHT));
    await markServed(db, shown!.id);
    await prepareRound(db, new Date(MIDNIGHT + 30_000));
    expect(await abortUnfinishedRounds(db, new Date(MIDNIGHT + 3600_000))).toBe(1);
    expect(await db.round.findMany({ where: { status: 'aborted' } })).toMatchObject([{ id: shown!.id }]);
    expect(await db.round.count({ where: { status: 'scheduled' } })).toBe(1);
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

  it('처음 설정을 7일 안에 마치지 않은 계정도 지움', async () => {
    const [unfinished, finished] = [await createDevUser(db, 'a', null), await createDevUser(db, 'b', null)];
    await setProfile(db, finished.id, '가가', '19to39');
    expect(await purgeWithdrawn(db, new Date(unfinished.createdAt.getTime() + 6.9 * DAY))).toBe(0);
    expect(await purgeWithdrawn(db, new Date(finished.createdAt.getTime() + 7 * DAY))).toBe(1);
    expect(await db.user.findMany()).toMatchObject([{ id: finished.id }]);
  });
});
