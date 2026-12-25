/** REST와 WebSocket 인증 (실제 포트 + 테스트 DB) */
import type { AddressInfo } from 'node:net';

import { addNotice, prepareRound, resolveInquiry, sanctionUser, seedQuestions } from '@speed-quiz/db';
import { resetTables, testDb as db } from '@speed-quiz/db/src/test/db';
import { AuthResponseSchema, MeSchema, NoticesResponseSchema, RankingResponseSchema, WS_CLOSE, encodeClient, parseServerMessage } from '@speed-quiz/protocol';
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest';

import { createApp, type AppOptions } from './app';
import { RoundEngine } from './engine';

let engine: RoundEngine;
let server: ReturnType<typeof createApp>;
let base: string;

async function listen(allowDevLogin: boolean, limits?: AppOptions['limits']) {
  server = createApp(db, engine, { allowDevLogin, ...(limits && { limits }) });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
}
async function close() {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
}

beforeEach(async () => {
  await resetTables();
  await seedQuestions(db, [{ category: 'life', text: '문제', choices: ['1', '2', '3', '4'] }]);
  engine = new RoundEngine(db);
  await engine.start();
  await listen(true);
});
afterEach(async () => {
  await close();
  await engine.stop();
});
afterAll(() => db.$disconnect());

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(`http://${base}${path}`, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as { error?: string } };
}
const login = async (deviceName: string) =>
  AuthResponseSchema.parse((await call('POST', '/auth/dev', { deviceName, installReferrer: null })).json);
const profile = (token: string, nickname: string, ageBand = '19to39') =>
  call('PUT', '/me/profile', { nickname, ageBand, agreedToTerms: true }, token);

/** auth를 보내고, 닫히거나 round.wait를 받을 때까지 받은 것 */
function socket(first: string) {
  const ws = new WebSocket(`ws://${base}/ws`);
  const seen: string[] = [];
  let onSeen = () => {};
  const closed = new Promise<number>((done) => (ws.onclose = (e) => done(e.code)));
  ws.onopen = () => ws.send(first);
  ws.onmessage = (e) => {
    const m = parseServerMessage(String(e.data))!;
    seen.push(m.type === 'error' ? `error:${m.data.code}` : m.type);
    onSeen();
  };
  const until = (type: string) =>
    new Promise<void>((done) => {
      onSeen = () => seen.includes(type) && done();
      onSeen();
    });
  return { ws, seen, closed, until };
}

it('로그인 → 처음 설정 → 내 정보 → 랭킹. 같은 기기는 다시 로그인해도 같은 사용자', async () => {
  const { token, me } = await login('폰A');
  expect(me.onboarded).toBe(false);
  expect(MeSchema.parse((await profile(token, '퀴즈왕')).json)).toMatchObject({ nickname: '퀴즈왕', onboarded: true });
  expect((await login('폰A')).me).toMatchObject({ id: me.id, nickname: '퀴즈왕' });
  const ranking = await call('GET', '/rankings/hourly?period=current', undefined, token);
  expect(RankingResponseSchema.parse(ranking.json)).toMatchObject({ type: 'hourly', entries: [], me: null });
});

it('잘못된 요청은 알맞은 오류로 거절', async () => {
  const [a, b] = [await login('폰A'), await login('폰B')];
  await profile(a.token, '퀴즈왕');
  expect(await profile(b.token, '퀴즈왕')).toMatchObject({ status: 409, json: { error: 'nickname_taken' } });
  expect(await profile(b.token, '어린이', 'under14')).toMatchObject({ status: 403, json: { error: 'under14' } });
  expect((await profile(b.token, '가')).status).toBe(400);
  expect((await call('POST', '/auth/dev', '{잘못된 JSON')).status).toBe(400);
  expect((await call('POST', '/auth/dev', 'x'.repeat(20_000))).status).toBe(413);
  expect((await call('GET', '/me')).status).toBe(401);
  expect((await call('GET', '/me', undefined, 'wrong')).status).toBe(401);
  expect((await call('GET', '/rankings/nope', undefined, a.token)).status).toBe(404);
  expect((await call('POST', '/auth/play-games', {})).status).toBe(501);
});

it('처음 설정에서 만 14세 미만이라고 답하면 로그인하면서 만든 계정을 바로 지움. 이용 중인 계정은 거절', async () => {
  const [a, b] = [await login('폰A'), await login('폰B')];
  await profile(b.token, '퀴즈왕');
  expect(await call('POST', '/me/under14', undefined, a.token)).toEqual({ status: 200, json: { ok: true } });
  expect((await call('GET', '/me', undefined, a.token)).status).toBe(401);
  expect((await call('POST', '/me/under14', undefined, b.token)).status).toBe(403);
  expect(await db.user.findMany()).toMatchObject([{ id: b.me.id }]);
});

it('닉네임: 금칙어는 처음 설정과 변경에서 모두 거절, 변경하면 바로 반영', async () => {
  const [a, b] = [await login('폰A'), await login('폰B')];
  const change = (nickname: string, token = a.token) => call('PUT', '/me/nickname', { nickname }, token);
  expect((await change('퀴즈왕')).status).toBe(403); // 처음 설정 전
  expect(await profile(a.token, '운영자')).toMatchObject({ status: 400, json: { error: 'nickname_blocked' } });
  await profile(a.token, '퀴즈왕');
  await profile(b.token, '나나');
  expect(await change('시1발')).toMatchObject({ status: 400, json: { error: 'nickname_blocked' } });
  expect(await change('퀴 즈')).toMatchObject({ status: 400, json: { error: 'bad_request' } });
  expect(await change('나나')).toMatchObject({ status: 409, json: { error: 'nickname_taken' } });
  expect(await change('새이름')).toMatchObject({ status: 200, json: { nickname: '새이름' } });
  expect((await call('GET', '/me', undefined, a.token)).json).toMatchObject({ nickname: '새이름' });
  await call('POST', '/me/withdraw', undefined, a.token);
  expect((await change('또변경')).status).toBe(403);
});

it('정지된 계정: 게임은 접속 불가, 알림에서 사유를 볼 수 있음. 기간이 끝나면 풀림', async () => {
  const { token, me } = await login('폰A');
  await addNotice(db, '점검', '새벽 4시', new Date(Date.now() - 1_000));
  await sanctionUser(db, me.id, { days: 7, reason: '매크로 사용', voidScores: true });
  expect(await socket(encodeClient('auth', { token, protocolVersion: 1 })).closed).toBe(WS_CLOSE.accountBlocked);
  const { items } = NoticesResponseSchema.parse((await call('GET', '/notices', undefined, token)).json);
  expect(items.map((n) => n.title)).toEqual([expect.stringContaining('이용이 정지'), '점검']);
  expect(items[0]!.body).toContain('매크로 사용');
  await db.user.update({ where: { id: me.id }, data: { suspendedUntil: new Date(Date.now() - 1) } });
  expect((await call('GET', '/me', undefined, token)).json).toMatchObject({ status: 'active' });
});

it('문의: 정지된 계정도 보낼 수 있고 답변은 알림으로 받음. 처음 설정 전이거나 내용이 없으면 거절', async () => {
  const { token, me } = await login('폰A');
  const send = (body: string) => call('POST', '/inquiries', { body, appVersion: '0.1.0' }, token);
  expect((await send('문의')).status).toBe(403);
  await profile(token, '퀴즈왕');
  await sanctionUser(db, me.id, { days: 7, reason: '매크로 사용', voidScores: true });
  expect(await send(' 매크로를 쓰지 않았어요 ')).toEqual({ status: 200, json: { ok: true } });
  for (const body of ['  ', '가'.repeat(1_001)]) expect((await send(body)).status).toBe(400);

  const [inquiry] = await db.inquiry.findMany();
  expect(inquiry).toMatchObject({ userId: me.id, body: '매크로를 쓰지 않았어요', appVersion: '0.1.0' });
  await resolveInquiry(db, inquiry!.id, '정지를 풀었어요', null);
  const { items } = NoticesResponseSchema.parse((await call('GET', '/notices', undefined, token)).json);
  expect(items[0]).toMatchObject({ kind: 'reply', title: '문의에 답변이 왔어요' });
});

it('요청이 너무 많으면 429: 신고·닉네임은 사용자별, 로그인은 IP별. 다른 요청은 계속 됨', async () => {
  const two = { count: 2, perMs: 600_000 };
  await close();
  await listen(true, { nickname: two, report: two, login: two });
  const [a, b] = [await login('폰A'), await login('폰B')];
  const blocked = await fetch(`http://${base}/auth/dev`, { method: 'POST', body: '{}' });
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get('retry-after')).toBe('300');
  expect(await blocked.json()).toEqual({ error: 'rate_limited', message: '요청이 너무 많아요. 5분 뒤에 다시 시도해 주세요' });

  const names = [];
  for (const n of ['운영자', '퀴즈왕', '새이름']) names.push((await profile(a.token, n)).status);
  expect(names).toEqual([400, 200, 429]);
  expect((await profile(b.token, '나나')).status).toBe(200);
  const reports = [];
  for (let i = 0; i < 3; i++) reports.push((await call('POST', '/reports', { roundId: 'x', reason: 'error' }, a.token)).status);
  expect(reports).toEqual([404, 404, 429]);
  expect((await call('GET', '/me', undefined, a.token)).status).toBe(200);
});

it('IP 전체 제한: REST와 WebSocket 접속을 함께 셈. 상태 확인은 제외', async () => {
  await close();
  await listen(true, { ip: { count: 1, perMs: 600_000 } });
  await login('폰A');
  expect((await call('GET', '/me')).status).toBe(429);
  expect(await socket('').closed).toBe(1006); // 연결 자체가 거절됨
  expect((await call('GET', '/health')).status).toBe(200);
});

it('WebSocket 메시지를 쏟아내면 그 연결만 닫음. 사용자별 접속 횟수도 제한', async () => {
  const { token } = await login('폰A');
  const auth = encodeClient('auth', { token, protocolVersion: 1 });
  const [flood, ok] = [socket(auth), socket(encodeClient('auth', { token: (await login('폰B')).token, protocolVersion: 1 }))];
  await Promise.all([flood.until('round.wait'), ok.until('round.wait')]);
  for (let i = 0; i < 100; i++) flood.ws.send(encodeClient('pong', { id: i }));
  expect(await flood.closed).toBe(1008);
  expect(ok.ws.readyState).toBe(WebSocket.OPEN);
  ok.ws.close();

  await close();
  await listen(true, { user: { count: 1, perMs: 600_000 } });
  const first = socket(auth);
  await first.until('round.wait');
  expect(await socket(auth).closed).toBe(1013);
  first.ws.close();
});

it('문제 신고: 저장하고, 잘못된 요청과 이용할 수 없는 계정은 거절', async () => {
  const { token, me } = await login('폰A');
  const round = await prepareRound(db, new Date(Math.floor(Date.now() / 30_000) * 30_000 - 60_000));
  const report = (roundId: string, reason = 'error') => call('POST', '/reports', { roundId, reason }, token);
  expect(await report(round!.id)).toEqual({ status: 200, json: { ok: true } });
  expect((await report(round!.id)).status).toBe(200);
  expect(await db.questionReport.findMany()).toMatchObject([{ userId: me.id, roundId: round!.id, reason: 'error' }]);
  expect((await report(round!.id, 'nope')).status).toBe(400);
  expect((await report('r123')).status).toBe(404);
  expect((await report(me.id)).status).toBe(404);
  await call('POST', '/me/withdraw', undefined, token);
  expect((await report(round!.id)).status).toBe(403);
});

it('개발용 로그인을 끄면 사용할 수 없음', async () => {
  await close();
  await listen(false);
  expect((await call('POST', '/auth/dev', { deviceName: '폰A', installReferrer: null })).status).toBe(401);
  expect(await db.user.count()).toBe(0);
});

it('WebSocket: 인증되면 session.ready와 현재 단계, 토큰·버전이 틀리면 정해진 코드로 닫힘', async () => {
  const { token } = await login('폰A');
  const ok = socket(encodeClient('auth', { token, protocolVersion: 1 }));
  await ok.until('round.wait');
  expect(ok.seen[0]).toBe('session.ready');

  const bad = socket(encodeClient('auth', { token: 'wrong', protocolVersion: 1 }));
  expect(await bad.closed).toBe(WS_CLOSE.unauthorized);
  expect(bad.seen).toEqual(['error:unauthorized']);
  ok.ws.close();
});

it('탈퇴 신청하면 게임에서 나가고 접속 불가, 취소하면 다시 가능. 정지는 풀리지 않음', async () => {
  const { token, me } = await login('폰A');
  const playing = socket(encodeClient('auth', { token, protocolVersion: 1 }));
  await playing.until('round.wait');
  expect((await call('POST', '/me/withdraw', undefined, token)).json).toMatchObject({ status: 'withdrawal_pending' });
  await playing.closed;
  expect(playing.seen).toContain('error:withdrawal_pending');
  expect(await socket(encodeClient('auth', { token, protocolVersion: 1 })).closed).toBe(WS_CLOSE.accountBlocked);
  expect((await call('POST', '/me/withdraw-cancel', undefined, token)).json).toMatchObject({ status: 'active' });

  await db.user.update({ where: { id: me.id }, data: { status: 'suspended', suspendedUntil: new Date(Date.now() + 86_400_000) } });
  await call('POST', '/me/withdraw', undefined, token);
  expect((await call('POST', '/me/withdraw-cancel', undefined, token)).json).toMatchObject({ status: 'suspended' });
});
