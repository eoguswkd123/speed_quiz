/** 지표 집계: WAU, 피크, 재방문율, 분포 */
import { afterAll, beforeEach, expect, it } from 'vitest';

import { purgeWithdrawn } from './maintenance';
import { collectMetrics, dailySummaries, latestBreakdowns, referrerSource, weeklySummaries } from './metrics';
import { finishRound, prepareRound } from './rounds';
import { seedQuestions } from './seed';
import { resetTables, testDb as db } from './test/db';
import { createDevUser, setProfile } from './users';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** 2026-12-01 0시 KST */
const D0 = Date.parse('2026-11-30T15:00:00Z');
const at = (day: number, hour = 21, n = 0) => D0 + day * DAY + hour * HOUR + n * 30_000;

beforeEach(async () => {
  await resetTables();
  await seedQuestions(db, [{ category: 'life', text: '문제', choices: ['1', '2', '3', '4'] }]);
});
afterAll(() => db.$disconnect());

let no = 0;
async function user(ageBand: '14to18' | '19to39' = '19to39', referrer: string | null = null): Promise<string> {
  const u = await createDevUser(db, `d${++no}`, referrer);
  await setProfile(db, u.id, `이용자${no}`, ageBand);
  return u.id;
}
async function round(time: number, users: string[], away: string[] = []) {
  const r = await prepareRound(db, new Date(time));
  const base = { serverElapsedMs: 1_100, comboMsSum: 0, combo: 0 };
  await finishRound(db, r!.id, [
    ...users.map((userId) => ({ ...base, userId, status: 'wrong' as const, choiceNo: 2, clientElapsedMs: 1_000 })),
    ...away.map((userId) => ({ ...base, userId, status: 'away_void' as const, choiceNo: null, clientElapsedMs: null, hasLeftApp: true })),
  ]);
}
const rows = () => db.dailyMetric.findMany({ orderBy: { metricDate: 'asc' } });

it('WAU는 그날까지 7일, 하루 경계는 한국 시간. 운영자와 이탈 무효는 빠짐', async () => {
  const [a, b, c, op, away] = [await user(), await user(), await user(), await user(), await user()];
  await db.user.update({ where: { id: op }, data: { isOperator: true } });
  await round(at(0, 0), [a, op], [away]); // 12월 1일 0시 0초
  await round(at(6, 23, 119), [b]); // 12월 7일 23시 59분 30초
  await round(at(7, 0), [c]); // 12월 8일 0시
  expect(await collectMetrics(db, new Date(at(8, 1)))).toBe(8);
  const days = await rows();
  expect(days.map((d) => d.metricDate.toISOString().slice(0, 10))).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((d) => `2026-12-0${d}`));
  expect(days.map((d) => d.weeklyActiveUsers)).toEqual([1, 1, 1, 1, 1, 1, 2, 2]);
  expect(days.map((d) => d.newUsers)).toEqual([1, 0, 0, 0, 0, 0, 1, 1]);
  expect(await collectMetrics(db, new Date(at(8, 2)))).toBe(0); // 다시 실행해도 그대로
  expect(await collectMetrics(db, new Date(at(9, 0)))).toBe(1);
});

it('피크: 답이 가장 많은 1시간의 문제당 평균. 아무도 안 푼 문제도 평균에 넣음', async () => {
  const [a, b, c] = [await user(), await user(), await user()];
  await round(at(0, 9), [a, b]); // 9시: 한 문제에 2명 (평균은 높지만 답은 2개)
  await round(at(0, 21, 0), [a, b, c]);
  await round(at(0, 21, 1), [a, b]);
  await round(at(0, 21, 2), []);
  await round(at(0, 21, 3), [a]);
  await collectMetrics(db, new Date(at(2)));
  expect(await rows()).toMatchObject([{ peakHour: 21, peakAvgParticipants: 1.5 }, { peakHour: null, peakAvgParticipants: 0 }]);
});

it('7일 재방문율: D1~D7에 다시 오면 셈, 같은 날과 D8은 아님. 7일이 지나야 값이 나옴', async () => {
  const [d1, d7, d8, same] = [await user(), await user(), await user(), await user()];
  await round(at(0), [d1, d7, d8, same]);
  await round(at(0, 22), [same]);
  await round(at(1), [d1]);
  await round(at(7), [d7]);
  await round(at(8), [d8]);
  await collectMetrics(db, new Date(at(7)));
  expect((await rows())[0]).toMatchObject({ newUsers: 4, returnedUsers: 1 });
  expect((await dailySummaries(db, 14))[0]!.returnRate).toBeNull();
  await collectMetrics(db, new Date(at(10)));
  expect((await rows())[0]).toMatchObject({ newUsers: 4, returnedUsers: 2 });
  expect((await dailySummaries(db, 14))[0]!.returnRate).toBe(0.5);
});

it('탈퇴로 파기돼도 이미 집계한 재방문자 수와 분포는 줄지 않음', async () => {
  const [gone, other] = [await user('14to18', 'utm_source=Dev&gclid=abc'), await user()];
  await round(at(0), [gone, other]);
  await round(at(1), [gone, other]);
  await collectMetrics(db, new Date(at(2)));
  await db.user.update({ where: { id: gone }, data: { status: 'withdrawal_pending', withdrawalRequestedAt: new Date(at(0)) } });
  expect(await purgeWithdrawn(db, new Date(at(7)))).toBe(1);
  await collectMetrics(db, new Date(at(9)));
  expect((await rows())[0]).toMatchObject({ newUsers: 2, returnedUsers: 2 });
  const first = await db.dailyMetricBreakdown.findMany({ where: { metricDate: new Date('2026-12-01') } });
  expect(first.map((b) => [b.value, b.weeklyActiveUsers, b.newUsers, b.returnedUsers]).sort()).toEqual([
    ['14to18', 1, 1, 1], ['19to39', 1, 1, 1], ['dev', 1, 1, 1], ['unknown', 1, 1, 1],
  ]);
});

it('유입 경로는 utm_source만 남김', () => {
  expect(referrerSource('utm_source=google-play&utm_medium=organic')).toBe('google-play');
  expect(referrerSource('gclid=abc123')).toBe('other');
  expect(referrerSource('utm_source=')).toBe('other');
  expect(referrerSource(null)).toBe('unknown');
});

it('주차별: 출시일부터 7일씩. 출시 전 기록은 빠지고, 끝나지 않은 주는 나오지 않음', async () => {
  const [tester, a, b] = [await user(), await user(), await user('19to39', 'utm_source=quiz')];
  await round(at(1), [tester]); // 출시 전
  await round(at(3), [a]);
  await round(at(9), [a, b]); // 1주차 마지막 날 (출시 12월 4일)
  await round(at(10), [b]); // 2주차
  await collectMetrics(db, new Date(at(18)));
  const weeks = await weeklySummaries(db, '2026-12-04');
  expect(weeks).toHaveLength(2);
  expect(weeks[0]).toMatchObject({ weeklyActiveUsers: 2, newUsers: 2, returnRate: 1, from: new Date('2026-12-04'), to: new Date('2026-12-10') });
  expect(weeks[0]!.peakAverage).toBeCloseTo(3 / 7);
  expect(weeks[1]).toMatchObject({ weeklyActiveUsers: 1, newUsers: 0, returnRate: null });
  expect(await weeklySummaries(db, '2027-06-07')).toEqual([]);
});

it('기록이 없으면 집계하지 않음', async () => {
  expect(await collectMetrics(db)).toBe(0);
  expect(await latestBreakdowns(db)).toEqual([]);
});
