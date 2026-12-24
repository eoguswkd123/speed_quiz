/** 하루 배치: 켤 때와 0시 5분에 어제 지표와 정리 */
import { finishRound, prepareRound, seedQuestions } from '@speed-quiz/db';
import { resetTables, testDb as db } from '@speed-quiz/db/src/test/db';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';

import { DailyBatch } from './daily';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-23T23:40:10+09:00') });
  await resetTables();
  await seedQuestions(db, Array.from({ length: 40 }, (_, i) => ({ category: 'life', text: `q${i}`, choices: ['1', '2', '3', '4'] as [string, string, string, string] })));
});
afterEach(() => vi.useRealTimers());
afterAll(() => db.$disconnect());

it('켤 때 한 번 → 다음 날 0시 5분에 다시 한 번', async () => {
  const daily = new DailyBatch(db);
  const purge = vi.spyOn(db.user, 'deleteMany');
  await daily.check();
  await daily.check();
  expect(purge).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.parse('2026-12-24T00:04:59+09:00'));
  await daily.check();
  expect(purge).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.parse('2026-12-24T00:05:00+09:00'));
  await daily.check();
  await daily.check();
  expect(purge).toHaveBeenCalledTimes(2);
  expect(await db.round.count()).toBe(0); // 문제를 미리 정하지 않음
  purge.mockRestore();
});

it('실패하면 다음 확인 때 다시 시도', async () => {
  const daily = new DailyBatch(db);
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const purge = vi.spyOn(db.user, 'deleteMany').mockRejectedValueOnce(new Error('DB 끊김'));
  await daily.check();
  await daily.check();
  await daily.check();
  expect(purge).toHaveBeenCalledTimes(2);
  purge.mockRestore();
  errors.mockRestore();
});

it('0시 5분에 어제 지표를 한 번 집계. 실패하면 다시 시도', async () => {
  const daily = new DailyBatch(db);
  const round = await prepareRound(db, new Date('2026-12-23T23:59:30+09:00'));
  await finishRound(db, round!.id, []);
  vi.setSystemTime(Date.parse('2026-12-24T00:04:59+09:00'));
  await daily.check();
  expect(await db.dailyMetric.count()).toBe(0);

  vi.setSystemTime(Date.parse('2026-12-24T00:05:00+09:00'));
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const broken = vi.spyOn(db, '$transaction').mockRejectedValueOnce(new Error('DB 끊김'));
  await daily.check();
  expect(await db.dailyMetric.count()).toBe(0);
  await daily.check();
  expect(await db.dailyMetric.findMany()).toMatchObject([{ metricDate: new Date('2026-12-23'), weeklyActiveUsers: 0 }]);
  broken.mockRestore();
  errors.mockRestore();
});
