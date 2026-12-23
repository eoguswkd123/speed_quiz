/** 문제 신고 접수·처리 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { pauseOutliers } from './maintenance';
import { getRanking } from './rankings';
import { questionsToCheck, reportQuestion, resolveQuestion } from './reports';
import { finishRound, loadProgress, prepareRound } from './rounds';
import { seedQuestions } from './seed';
import { resetTables, testDb as db } from './test/db';
import { createDevUser, setProfile } from './users';

const NOW = Date.parse('2026-12-23T12:00:00Z'); // 21시 KST
const now = new Date(NOW);
const HOUR = 3600_000;
let users: string[];

beforeEach(async () => {
  await resetTables();
  await seedQuestions(db, [{ category: 'life', text: '문제', choices: ['1', '2', '3', '4'] }]);
  users = [];
  for (const [i, name] of ['가가', '나나', '다다', '라라'].entries()) {
    const u = await createDevUser(db, `d${i}`, null);
    await setProfile(db, u.id, name, '19to39');
    users.push(u.id);
  }
});
afterAll(() => db.$disconnect());

/** 모두 정답을 맞힌 회차 */
async function playedRound(at: number, combo = 1) {
  const round = await prepareRound(db, new Date(at));
  await finishRound(db, round!.id, users.map((userId, i) => ({
    userId, status: 'correct' as const, choiceNo: 1, clientElapsedMs: 1_000 + i, serverElapsedMs: 1_100, combo, comboMsSum: 1_000 + i,
  })));
  return round!.id;
}
const question = () => db.question.findFirstOrThrow();
const top = async (type: 'daily' | 'combo', period: 'current' | 'previous' = 'current') =>
  (await getRanking(db, type, period, NOW)).entries[0]?.value ?? 0;

describe('접수', () => {
  it('서로 다른 3명이 신고하면 출제를 멈춤. 같은 사람은 1건', async () => {
    const round = await playedRound(NOW - HOUR);
    for (const u of [users[0]!, users[0]!, users[1]!]) expect(await reportQuestion(db, u, round, 'error', now)).toBe(true);
    expect(await db.questionReport.count()).toBe(2);
    expect((await question()).serveStatus).toBe('available');
    await reportQuestion(db, users[2]!, round, 'inappropriate', now);
    expect(await question()).toMatchObject({ serveStatus: 'paused', pauseReason: '신고 3건' });
  });

  it('동시에 신고해도 빠짐없이 세어 멈춤', async () => {
    const round = await playedRound(NOW - HOUR);
    await Promise.all(users.slice(0, 3).map((u) => reportQuestion(db, u, round, 'error', now)));
    expect((await question()).serveStatus).toBe('paused');
  });

  it('없는 회차와 아직 시작하지 않은 회차는 받지 않음', async () => {
    const next = await prepareRound(db, new Date(NOW + 30_000));
    expect(await reportQuestion(db, users[0]!, next!.id, 'error', now)).toBe(false);
    expect(await reportQuestion(db, users[0]!, users[0]!, 'error', now)).toBe(false);
    expect(await db.questionReport.count()).toBe(0);
  });
});

describe('처리', () => {
  async function reported(count = 3) {
    const yesterday = await playedRound(NOW - 24 * HOUR);
    const today = await playedRound(NOW - HOUR, 2);
    for (const u of users.slice(0, count)) await reportQuestion(db, u, today, 'error', now);
    return { yesterday, today, id: (await question()).id };
  }

  it('틀린 문제: 오늘 점수만 취소하고 콤보·어제 랭킹은 그대로, 신고자는 지움', async () => {
    const { yesterday, today, id } = await reported();
    expect(await top('daily')).toBe(100);
    expect(await resolveQuestion(db, id, { type: 'void' }, now)).toBe(1);
    expect([await top('daily'), await top('daily', 'previous'), await top('combo')]).toEqual([0, 100, 2]);
    expect(await db.round.findUnique({ where: { id: today } })).toMatchObject({ status: 'voided', voidReason: '틀린 문제 (삭제)' });
    expect((await db.round.findUnique({ where: { id: yesterday } }))!.status).toBe('finished');
    expect((await loadProgress(db, users[0]!, new Date(NOW - 20 * HOUR))).combo).toBe(2);
    expect((await question()).serveStatus).toBe('deleted');
    const reports = await db.questionReport.findMany();
    expect(reports).toHaveLength(3);
    for (const r of reports) expect(r).toMatchObject({ userId: null, status: 'accepted', resolvedAt: now });
    expect(await resolveQuestion(db, id, { type: 'keep' }, now)).toBe('gone');
    // 처리한 뒤 늦게 온 신고는 저장하지 않음
    expect(await reportQuestion(db, users[3]!, today, 'error', now)).toBe(true);
    expect(await db.questionReport.count()).toBe(3);
  });

  it('정답 고치기: 오늘 점수를 취소하고, 통계를 비우고 다시 출제', async () => {
    const { id } = await reported();
    expect(await resolveQuestion(db, id, { type: 'fix', answerNo: 3, explanation: '새 풀이' }, now)).toBe(1);
    expect(await question()).toMatchObject({
      serveStatus: 'available', pauseReason: null, answerNo: 3, explanation: '새 풀이', answerCount: 0, correctCount: 0, fastestCorrectMs: null,
    });
    expect(await top('daily')).toBe(0);
    expect(await questionsToCheck(db)).toEqual([]);
  });

  it('문제없음: 다시 출제하고 점수는 그대로. 신고는 0건부터 다시 셈', async () => {
    const { today, id } = await reported();
    expect(await resolveQuestion(db, id, { type: 'keep' }, now)).toBe(0);
    expect(await question()).toMatchObject({ serveStatus: 'available', pauseReason: null });
    expect(await top('daily')).toBe(100);
    for (const u of users.slice(0, 2)) await reportQuestion(db, u, today, 'error', now);
    expect((await question()).serveStatus).toBe('available');
  });

  it('삭제만: 점수는 그대로', async () => {
    const { id } = await reported(1);
    expect(await resolveQuestion(db, id, { type: 'delete' }, now)).toBe(0);
    expect((await question()).serveStatus).toBe('deleted');
    expect(await top('daily')).toBe(100);
  });

  it('지금 나오고 있거나 곧 나올 문제는 결과가 저장된 뒤에 무효 처리', async () => {
    const { id } = await reported(1);
    for (const at of [NOW, NOW + 30_000]) {
      const round = await prepareRound(db, new Date(at));
      expect(await resolveQuestion(db, id, { type: 'void' }, now)).toBe('busy');
      await db.round.delete({ where: { id: round!.id } });
    }
    expect(await db.questionReport.count({ where: { status: 'pending' } })).toBe(1);
    expect(await resolveQuestion(db, id, { type: 'void' }, now)).toBe(1);
  });

  it('정답률로 멈춘 문제도 목록에 나오고, 문제없음이면 다시 멈추지 않음', async () => {
    const { id } = await reported(0);
    await db.question.update({ where: { id }, data: { answerCount: 40, correctCount: 40 } });
    expect(await pauseOutliers(db)).toBe(1);
    expect(await questionsToCheck(db)).toMatchObject([{ id, reports: [], pauseReason: '정답률 100% (응답 40명)' }]);
    expect(await resolveQuestion(db, id, { type: 'keep' }, now)).toBe(0);
    expect(await pauseOutliers(db)).toBe(0);
  });
});
