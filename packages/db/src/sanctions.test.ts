/** 제재와 알림 */
import { afterAll, beforeEach, expect, it } from 'vitest';

import { addNotice, listNotices } from './notices';
import { getRanking } from './rankings';
import { finishRound, loadProgress, prepareRound } from './rounds';
import { cancelLastSanction, findUserByNickname, listUsers, playStats, replaceNickname, sanctionUser, userDetail } from './sanctions';
import { seedQuestions } from './seed';
import { resetTables, testDb as db } from './test/db';
import { cancelWithdrawal, createDevUser, createSession, findUserBySessionToken, requestWithdrawal, setProfile } from './users';

const NOW = Date.parse('2026-12-23T12:00:00Z'); // 21시 KST
const now = new Date(NOW);
const MIN = 60_000;
const DAY = 24 * 3600_000;
let a: string;
let b: string;

beforeEach(async () => {
  await resetTables();
  await seedQuestions(db, [{ category: 'life', text: '문제', choices: ['1', '2', '3', '4'] }]);
  [a, b] = await Promise.all(['Cheat', '나나'].map(async (name) => {
    const u = await createDevUser(db, name, null);
    await setProfile(db, u.id, name, '19to39');
    return u.id;
  })) as [string, string];
});
afterAll(() => db.$disconnect());

async function played(at: number, combo: number) {
  const round = await prepareRound(db, new Date(at));
  await finishRound(db, round!.id, [a, b].map((userId) => ({
    userId, status: 'correct' as const, choiceNo: 1, clientElapsedMs: 1_000, serverElapsedMs: 1_100, combo, comboMsSum: 1_000 * combo, isSuspicious: userId === a,
  })));
}
const score = async (type: 'daily' | 'combo', period: 'current' | 'previous' = 'current', userId = a) =>
  (await getRanking(db, type, period, NOW, userId)).me?.value ?? 0;
const status = async () => (await db.user.findUniqueOrThrow({ where: { id: a } })).status;

it('경고: 오늘 그때까지의 점수·콤보만 빠지고, 어제와 이후 점수는 그대로. 취소하면 돌아옴', async () => {
  await played(NOW - DAY, 1);
  await played(NOW - 10 * MIN, 5);
  await sanctionUser(db, a, { reason: '매크로', voidScores: true }, now);
  expect([await score('daily'), await score('combo'), await score('daily', 'previous')]).toEqual([0, 0, 100]);
  expect(await score('daily', 'current', b)).toBe(100);
  expect(await status()).toBe('active');
  // 서버를 다시 켜도 취소된 콤보를 이어 가지 않음
  expect((await loadProgress(db, a, new Date(NOW - 20 * 3600_000))).combo).toBe(0);
  expect((await loadProgress(db, b, new Date(NOW - 20 * 3600_000))).combo).toBe(5);

  await played(NOW + MIN, 1);
  expect([await score('daily'), await score('combo')]).toEqual([100, 1]);
  await cancelLastSanction(db, a, now);
  expect([await score('daily'), await score('combo')]).toEqual([200, 5]);
  expect(await cancelLastSanction(db, a, now)).toBeNull();
});

it('이용 정지: 기간이 끝나면 접속할 때 자동으로 풀림', async () => {
  const token = await createSession(db, a, now);
  await sanctionUser(db, a, { days: 7, reason: '매크로', voidScores: false }, now);
  const at = async (ms: number) => (await findUserBySessionToken(db, token, new Date(NOW + ms)))!;
  expect((await at(7 * DAY - 1)).status).toBe('suspended');
  expect(await at(7 * DAY)).toMatchObject({ status: 'active', suspendedUntil: null });
  expect(await status()).toBe('active');
});

it('정지가 겹치면 더 늦은 해제 시각. 하나를 취소하면 남은 정지를 따름', async () => {
  const until = async () => (await db.user.findUniqueOrThrow({ where: { id: a } })).suspendedUntil?.getTime() ?? null;
  await sanctionUser(db, a, { days: 7, reason: '1', voidScores: false }, now);
  await sanctionUser(db, a, { days: 30, reason: '2', voidScores: false }, new Date(NOW + 1));
  expect(await until()).toBe(NOW + 1 + 30 * DAY);
  await cancelLastSanction(db, a, new Date(NOW + 2));
  expect([await until(), await status()]).toEqual([NOW + 7 * DAY, 'suspended']);
  await cancelLastSanction(db, a, new Date(NOW + 3));
  expect([await until(), await status()]).toEqual([null, 'active']);
});

it('탈퇴 유예 중에 정지하면 유예가 유지되고, 탈퇴를 취소하면 정지 상태', async () => {
  await requestWithdrawal(db, a, now);
  await sanctionUser(db, a, { days: 7, reason: '매크로', voidScores: false }, now);
  expect(await status()).toBe('withdrawal_pending');
  expect((await cancelWithdrawal(db, a, now)).status).toBe('suspended');
});

it('임시 닉네임으로 바꾸고 이전 닉네임을 남김. 대소문자 상관없이 찾음', async () => {
  expect((await findUserByNickname(db, ' cheat '))!.id).toBe(a);
  const nickname = await replaceNickname(db, a, '부적절한 닉네임', now);
  expect(nickname).toMatch(/^플레이어\d{5}$/);
  expect(await findUserByNickname(db, nickname)).toMatchObject({ id: a, sanctions: [{ previousNickname: 'Cheat' }] });
  expect(await findUserByNickname(db, 'Cheat')).toBeNull();
});

it('알림 목록: 공지는 모두에게, 제재는 본인에게만. 최근 것부터', async () => {
  await addNotice(db, '점검 안내', '새벽 4시', new Date(NOW - MIN));
  await sanctionUser(db, a, { days: 7, reason: '매크로 사용', voidScores: true }, now);
  const mine = await listNotices(db, a);
  expect(mine.map((n) => n.title)).toEqual([expect.stringMatching(/12월 30일.*9:00까지 이용이 정지/), '점검 안내']);
  expect(mine[0]!.body).toContain('사유: 매크로 사용');
  expect((await listNotices(db, b)).map((n) => n.title)).toEqual(['점검 안내']);
  await cancelLastSanction(db, a, new Date(NOW + MIN));
  expect((await listNotices(db, a))[0]!.title).toBe('제재가 취소됐어요');
});

it('사용자를 파기하면 제재 기록도 삭제', async () => {
  await sanctionUser(db, a, { reason: '매크로', voidScores: false }, now);
  await db.user.delete({ where: { id: a } });
  expect(await db.sanction.count()).toBe(0);
});

it('최근 기록: 의심 표시가 있는 사용자만 목록에, 한 사람은 표시가 없어도', async () => {
  await played(NOW - MIN, 1);
  expect(await playStats(db)).toEqual([{ nickname: 'Cheat', answers: 1, correctRate: 100, suspicious: 1, medianMs: 1_000 }]);
  expect(await playStats(db, b)).toMatchObject([{ nickname: '나나', suspicious: 0 }]);
});

it('관리 웹 사용자 목록: 의심 기록, 정지 중, 닉네임 일부로 검색', async () => {
  const names = async (filter: Parameters<typeof listUsers>[1], at = NOW) => (await listUsers(db, filter, new Date(at))).users.map((u) => u.nickname);
  expect(await names({ kind: 'suspects' })).toEqual([]);
  await played(NOW - MIN, 1);
  expect((await listUsers(db, { kind: 'suspects' }, now)).users).toMatchObject([
    { id: a, nickname: 'Cheat', status: 'active', answers: 1, suspicious: 1, correctRate: 100, medianMs: 1_000, sanctionCount: 0 },
  ]);
  // 전체는 최근에 접속한 순. 접속한 적이 없으면 뒤로
  expect(await names({ kind: 'all' })).toEqual(['Cheat', '나나']);
  await db.user.update({ where: { id: b }, data: { lastSeenAt: now } });
  expect(await names({ kind: 'all' })).toEqual(['나나', 'Cheat']);
  const page = (offset: number) => listUsers(db, { kind: 'all' }, now, { limit: 1, offset });
  expect(await page(0)).toMatchObject({ total: 2, users: [{ nickname: '나나' }] });
  expect(await page(1)).toMatchObject({ total: 2, users: [{ nickname: 'Cheat' }] });
  expect((await page(2)).users).toEqual([]);
  expect(await names({ kind: 'all', nickname: 'HEA' })).toEqual(['Cheat']);
  expect(await names({ kind: 'suspects', nickname: 'hea' })).toEqual(['Cheat']);
  expect(await names({ kind: 'suspects', nickname: '나' })).toEqual([]); // 고른 목록 안에서만 찾음
  expect(await names({ kind: 'all', nickname: '%' })).toEqual([]);
  expect((await listUsers(db, { kind: 'all', nickname: '나나' }, new Date(NOW + 30 * DAY))).users).toMatchObject([{ answers: 0, correctRate: null, medianMs: null }]);

  await sanctionUser(db, b, { days: 7, reason: '매크로', voidScores: false }, now);
  expect(await names({ kind: 'suspended' })).toEqual(['나나']);
  // 기간이 끝나면 아직 접속하지 않았어도 정상으로 보임
  expect(await names({ kind: 'suspended' }, NOW + 7 * DAY)).toEqual([]);
  expect((await listUsers(db, { id: b }, new Date(NOW + 7 * DAY))).users).toMatchObject([{ status: 'active', suspendedUntil: null, sanctionCount: 1 }]);
});

it('사용자 상세: 최근 답안과 제재 이력. 화면에서 본 제재가 최근 것이 아니면 취소하지 않음', async () => {
  await played(NOW - 2 * MIN, 1);
  await played(NOW - MIN, 2);
  const first = await sanctionUser(db, a, { reason: '1', voidScores: false }, now);
  await sanctionUser(db, a, { days: 7, reason: '2', voidScores: false }, new Date(NOW + 1));
  expect(await cancelLastSanction(db, a, new Date(NOW + 2), first.id)).toBeNull();
  const detail = (await userDetail(db, a, false, new Date(NOW + 2)))!;
  expect(detail.user).toMatchObject({ status: 'suspended', sanctionCount: 2 });
  expect(detail.answers.length).toBe(2);
  expect(detail.answers[0]).toMatchObject({ round: { question: { questionText: '문제' } } });
  expect(detail.sanctions.map((s) => s.reason)).toEqual(['2', '1']);
  expect((await userDetail(db, a, true, now))!.answers.length).toBe(2);
  expect((await userDetail(db, b, true, now))!.answers).toEqual([]);
  expect(await userDetail(db, '00000000-0000-7000-8000-000000000000')).toBeNull();
});
