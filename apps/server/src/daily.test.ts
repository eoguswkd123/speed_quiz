/** 하루 배치: 켤 때 오늘 남은 계획, 밤 11시 50분에 내일 계획, 0시 5분에 어제 지표 */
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

it('오늘 남은 회차 → 11시 50분에 내일 하루치 → 같은 날 다시 하지 않음', async () => {
  const daily = new DailyBatch(db);
  await daily.check();
  expect(await db.round.count()).toBe(39); // 23:40:30 ~ 23:59:30
  vi.setSystemTime(Date.parse('2026-12-23T23:49:59+09:00'));
  await daily.check();
  expect(await db.round.count()).toBe(39);
  vi.setSystemTime(Date.parse('2026-12-23T23:50:00+09:00'));
  await daily.check();
  expect(await db.round.count()).toBe(39 + 2_880);
  await db.round.deleteMany();
  vi.setSystemTime(Date.parse('2026-12-24T12:00:00+09:00'));
  await daily.check();
  expect(await db.round.count()).toBe(0);
});

it('실패하면 다음 확인 때 다시 시도', async () => {
  const daily = new DailyBatch(db);
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const broken = vi.spyOn(db.user, 'deleteMany').mockRejectedValueOnce(new Error('DB 끊김'));
  await daily.check();
  expect(await db.round.count()).toBe(0);
  await daily.check();
  expect(await db.round.count()).toBe(39);
  broken.mockRestore();
  errors.mockRestore();
});

it('0시 5분에 어제 지표를 한 번 집계. 실패하면 다시 시도하고, 출제 계획은 따로 진행', async () => {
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
