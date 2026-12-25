/** 관리 API: 등록 → 고치기 → 검수 → 되돌리기, 외부 접근 차단 */
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';

import { addInquiry, createDevUser, finishRound, listNotices, markServed, prepareRound, reportQuestion, setProfile } from '@speed-quiz/db';
import { resetTables, testDb as db } from '@speed-quiz/db/src/test/db';
import { AdminInquiriesSchema, AdminNoticesSchema, AdminUserDetailSchema, AdminUsersSchema, CountsSchema, ImportResultSchema, ListedQuestionsSchema, QuestionListSchema } from '@speed-quiz/protocol/src/admin';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAdminApi } from './admin';

let server: ReturnType<typeof createAdminApi>;
let port: number;

beforeEach(async () => {
  await resetTables();
  server = createAdminApi(db);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  port = (server.address() as AddressInfo).port;
});
afterEach(async () => {
  vi.useRealTimers();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});
afterAll(() => db.$disconnect());

/** fetch는 Host를 바꿀 수 없어 http로 보냄 */
function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; json: any }>((resolve, reject) => {
    const req = request({ port, host: '127.0.0.1', method, path: `/admin${path}`, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let text = '';
      res.setEncoding('utf8').on('data', (c: string) => (text += c)).on('end', () => resolve({ status: res.statusCode!, json: JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
const Q = { category: 'geography', difficulty: 2, text: '호주의 수도는?', choices: ['캔버라', '시드니', '멜버른', '퍼스'], answerNo: 1, explanation: null, aiReason: '호주 정부' };
/** 정답이 다른 문제 (정답이 같으면 등록되지 않음) */
const OTHER = { ...Q, text: '일본의 수도는?', choices: ['도쿄', '오사카', '교토', '나고야'] };
const add = (data: unknown, dryRun = false) => call('POST', '/questions/import', { fileName: 'a.json', data, dryRun });
const list = async (kind: string) => ListedQuestionsSchema.parse((await call('GET', `/questions/${kind}`)).json).questions;
const pending = async (query = '') => QuestionListSchema.parse((await call('GET', `/questions/pending${query}`)).json).questions;

it('파일 검사 → 등록 → 카테고리별 목록', async () => {
  const data = [Q, { ...Q, text: '물의 끓는점은?', category: 'science', choices: ['100도', '90도', '80도', '70도'] }, { ...Q, answerNo: 9 }];
  expect(ImportResultSchema.parse((await add(data, true)).json)).toMatchObject({ added: 2, problems: [{ no: 3 }] });
  expect(await pending()).toEqual([]);
  expect((await add(data)).json.added).toBe(2);
  expect((await pending()).length).toBe(2);
  expect(await pending('?category=science')).toMatchObject([{ text: '물의 끓는점은?', answerNo: 1 }]);
  const { categories } = CountsSchema.parse((await call('GET', '/counts')).json);
  expect(categories.find((c) => c.code === 'science')).toMatchObject({ name: '과학', pending: 1, approved: 0 });
  expect((await add({ not: 'list' })).status).toBe(400);
});

it('고치기: 등록할 때와 같은 규칙으로 검사. AI가 매긴 난이도는 그대로 둠', async () => {
  await add([Q, OTHER]);
  const [q, other] = await pending();
  const edit = (over: object, id = q!.id) => call('PUT', `/questions/${id}`, { ...Q, ...over });
  expect((await edit({ text: '호주 수도는 어디일까?', difficulty: 3 })).json.questions[0]).toMatchObject({ text: '호주 수도는 어디일까?', difficulty: 3 });
  expect(await db.question.findUnique({ where: { id: q!.id } })).toMatchObject({ aiDifficulty: 2, reviewStatus: 'pending' });
  expect(await edit({ choices: ['캔버라', '캔버라', '멜버른', '퍼스'] })).toMatchObject({ status: 400, json: { message: '같은 보기가 있음' } });
  expect(await edit(OTHER)).toMatchObject({ status: 400, json: { message: '이미 등록된 문제' } });
  expect(await edit({ ...OTHER, text: '일본 수도는 어디?' })).toMatchObject({ status: 400, json: { message: '정답이 같은 문제가 있음: 일본의 수도는? (검수 대기)' } });
  expect((await edit({ ...OTHER, difficulty: 1 }, other!.id)).status).toBe(200); // 자기 자신과는 겹친 것으로 보지 않음
});

it('승인·탈락 → 두 번 검수하지 않음 → 되돌리기. 이미 출제된 문제는 되돌릴 수 없음', async () => {
  await add([Q, OTHER]);
  const [a, b] = await pending();
  const review = (id: string, rejectReason: string | null) => call('POST', `/questions/${id}/review`, { rejectReason });
  expect((await review(a!.id, null)).status).toBe(200);
  expect((await review(a!.id, null)).status).toBe(409);
  expect((await call('PUT', `/questions/${a!.id}`, Q)).status).toBe(409);
  expect((await review(b!.id, '  ')).status).toBe(400);
  expect((await review(b!.id, '정답이 둘')).status).toBe(200);
  expect((await call('GET', '/questions/rejected')).json.questions).toMatchObject([{ text: OTHER.text, rejectReason: '정답이 둘' }]);

  expect((await call('POST', `/questions/${b!.id}/undo`, {})).status).toBe(200);
  expect(await pending()).toMatchObject([{ id: b!.id, rejectReason: null }]);
  expect((await call('POST', `/questions/${b!.id}/undo`, {})).status).toBe(409);
  const round = await prepareRound(db, new Date(Math.floor(Date.now() / 30_000) * 30_000));
  await markServed(db, round!.id);
  expect((await call('POST', `/questions/${a!.id}/undo`, {})).status).toBe(409);
});

it('승인 목록에는 출제 중인 문제만, 신고 목록에는 신고됐거나 멈춘 문제만', async () => {
  await add([Q, OTHER]);
  const [a, b] = await pending();
  for (const q of [a!, b!]) await call('POST', `/questions/${q.id}/review`, { rejectReason: null });
  expect((await list('approved')).length).toBe(2);
  expect(await list('reported')).toEqual([]);

  const round = await prepareRound(db, new Date(Math.floor(Date.now() / 30_000) * 30_000));
  const { questionId } = await db.round.findUniqueOrThrow({ where: { id: round!.id } });
  const report = async (n: number) => reportQuestion(db, (await createDevUser(db, `r${n}`, null)).id, round!.id, n === 1 ? 'inappropriate' : 'error');
  await report(1);
  expect(await list('reported')).toMatchObject([{ id: questionId, paused: false, reports: { error: 0, inappropriate: 1 } }]);
  expect((await list('approved')).length).toBe(2);
  await report(2);
  await report(3);
  expect(await list('reported')).toMatchObject([{ paused: true, pauseReason: '신고 3건', reports: { error: 2, inappropriate: 1 } }]);
  expect((await list('approved')).map((q) => q.id)).toEqual([a!.id, b!.id].filter((id) => id !== questionId));
});

it('승인한 문제 탈락: 이미 출제됐어도 승인 목록에서 탈락 목록으로. 사유가 꼭 있어야 하고, 신고는 처리한 것으로 닫음', async () => {
  await add([Q]);
  const [q] = await pending();
  const reject = (reason: string) => call('POST', `/questions/${q!.id}/reject`, { reason });
  expect((await reject('애매함')).status).toBe(409); // 검수 대기 문제는 검수 탭에서
  await call('POST', `/questions/${q!.id}/review`, { rejectReason: null });
  const round = await prepareRound(db, new Date(Math.floor(Date.now() / 30_000) * 30_000));
  await markServed(db, round!.id);
  await reportQuestion(db, (await createDevUser(db, 'r1', null)).id, round!.id, 'error');

  expect((await reject(' ')).status).toBe(400);
  expect((await reject('너무 쉬움')).status).toBe(200);
  expect(await list('approved')).toEqual([]);
  expect(await list('reported')).toEqual([]);
  expect(await list('rejected')).toMatchObject([{ id: q!.id, rejectReason: '너무 쉬움' }]);
  expect(await prepareRound(db, new Date(Math.floor(Date.now() / 30_000) * 30_000 + 30_000))).toBeNull(); // 더 나오지 않음
  expect((await reject('너무 쉬움')).status).toBe(409);
});

it('신고 처리: 문제없음은 승인 목록, 검수로 보내기는 검수 대기, 삭제는 탈락 목록으로. 뒤의 둘은 오늘 점수 취소', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-24T12:00:00+09:00') });
  const resolve = (id: string, body: unknown) => call('POST', `/questions/${id}/resolve`, body);
  const user = (await createDevUser(db, 'r', null)).id;
  /** 문제 하나를 승인해 minutesAgo분 전에 냈고 신고됨 */
  const reported = async (text: string, minutesAgo: number, finish = true) => {
    await add([{ ...Q, text, choices: [`정답${text}`, '시드니', '멜버른', '퍼스'] }]);
    const [q] = await pending();
    await call('POST', `/questions/${q!.id}/review`, { rejectReason: null });
    const round = await db.round.create({
      data: { startsAt: new Date(Date.now() - minutesAgo * 60_000), questionId: q!.id, choiceOrder: [1, 2, 3, 4] },
    });
    if (finish) {
      const answer = { userId: user, status: 'correct' as const, choiceNo: 1, clientElapsedMs: 1_000, serverElapsedMs: 1_100, comboMsSum: 1_000, combo: 1 };
      await finishRound(db, round.id, [answer]);
    }
    expect(await reportQuestion(db, user, round.id, 'error')).toBe(true);
    return { id: q!.id, roundId: round.id };
  };
  const voided = async (id: string) => (await db.round.findUniqueOrThrow({ where: { id } })).status === 'voided';

  const [ok, fix, bad, live] = [await reported('가', 10), await reported('나', 20), await reported('다', 30), await reported('라', 0, false)];
  expect((await list('reported')).length).toBe(4);

  expect(await resolve(ok.id, { type: 'keep' })).toMatchObject({ status: 200, json: { voided: 0 } });
  expect(await voided(ok.roundId)).toBe(false);
  expect(await resolve(ok.id, { type: 'keep' })).toMatchObject({ status: 409, json: { message: '이미 처리한 문제입니다' } });

  expect(await resolve(fix.id, { type: 'review' })).toMatchObject({ status: 200, json: { voided: 1 } });
  expect(await voided(fix.roundId)).toBe(true);

  await db.question.update({ where: { id: bad.id }, data: { serveStatus: 'paused', pauseReason: '신고 3건' } });
  expect(await resolve(bad.id, { type: 'void' })).toMatchObject({ status: 200, json: { voided: 1 } });
  expect(await voided(bad.roundId)).toBe(true);

  expect((await resolve(live.id, { type: 'void' })).json.message).toContain('지금 나오고 있는 문제');
  expect((await resolve(live.id, { type: 'delete' })).status).toBe(400);
  expect((await resolve('00000000-0000-7000-8000-000000000000', { type: 'keep' })).status).toBe(404);

  expect((await list('reported')).map((q) => q.id)).toEqual([live.id]);
  expect(await list('rejected')).toMatchObject([{ id: bad.id, rejectReason: '삭제: 신고 3건' }]);
  const approved = await list('approved');
  expect(approved.map((q) => q.text).sort()).toEqual(['가', '라']);

  // 검수에서 보기까지 고쳐 다시 승인하면 통계는 0부터
  expect(await pending()).toMatchObject([{ id: fix.id }]);
  expect((await call('PUT', `/questions/${fix.id}`, { ...Q, text: '나', choices: ['시드니', '캔버라', '다윈', '퍼스'], answerNo: 2 })).status).toBe(200);
  expect((await call('POST', `/questions/${fix.id}/review`, { rejectReason: null })).status).toBe(200);
  expect((await list('approved')).find((q) => q.id === fix.id)).toMatchObject({ answerNo: 2, answerCount: 0, reports: { error: 0 } });
});

it('신고된 암산·끝말잇기는 검수로 보내지 않고 문제없음이나 삭제만', async () => {
  const data = { categoryCode: 'math', difficulty: 2, aiDifficulty: 2, choice1: '42', choice2: '52', choice3: '41', choice4: '44', answerNo: 1 };
  const paused = { reviewStatus: 'approved' as const, reviewedAt: new Date(), serveStatus: 'paused' as const, pauseReason: '신고 3건' };
  const [a, b] = [
    await db.question.create({ data: { ...data, ...paused, questionText: '12 + 30 = ?' } }),
    await db.question.create({ data: { ...data, ...paused, categoryCode: 'wordchain', questionText: '개미 → ? → 기차' } }),
  ];
  const resolve = async (id: string, type: string) => (await call('POST', `/questions/${id}/resolve`, { type })).status;
  expect([await resolve(a.id, 'review'), await resolve(b.id, 'review')]).toEqual([400, 400]);
  expect((await list('reported')).length).toBe(2);
  expect(await resolve(a.id, 'keep')).toBe(200);
  expect(await resolve(b.id, 'void')).toBe(200);
  expect(await pending()).toEqual([]);
  expect((await list('approved')).map((q) => q.id)).toEqual([a.id]);
});

it('속담도 다른 문제처럼 등록 → 고치기 → 승인. 암산은 파일로 받지 않음', async () => {
  const proverb = { ...Q, category: 'proverb', text: '가는 말이 고와야 ___', choices: ['오는 말이 곱다', '복이 온다', '친구가 는다', '말이 빠르다'] };
  expect((await add([proverb, { ...Q, category: 'math', text: '1 + 1 = ?' }])).json).toMatchObject({ added: 1, problems: [{ no: 2 }] });
  const [q] = await pending('?category=proverb');
  expect((await call('PUT', `/questions/${q!.id}`, { ...proverb, difficulty: 1 })).json.questions[0].difficulty).toBe(1);
  expect((await call('PUT', `/questions/${q!.id}`, { ...proverb, category: 'math' })).status).toBe(400);
  expect((await call('POST', `/questions/${q!.id}/review`, { rejectReason: null })).status).toBe(200);
  expect(await list('approved')).toMatchObject([{ category: 'proverb' }]);
});

it('공지: 올리면 앱 알림에 보이고, 내리면 사라짐', async () => {
  const user = await createDevUser(db, '공지확인', null);
  const post = (title: string, body: string) => call('POST', '/notices', { title, body });
  const notices = async () => AdminNoticesSchema.parse((await call('GET', '/notices')).json).notices;
  expect((await post(' 점검 안내 ', '밤 12시에\n점검합니다')).status).toBe(200);
  expect((await post('두 번째', '내용')).status).toBe(200);
  expect(await notices()).toMatchObject([{ title: '두 번째' }, { title: '점검 안내', body: '밤 12시에\n점검합니다' }]);
  expect(await listNotices(db, user.id)).toEqual(await notices());

  for (const [title, body] of [['', '내용'], ['제목', '  '], ['가'.repeat(51), '내용'], ['제목', '가'.repeat(1_001)]]) {
    expect((await post(title!, body!)).status).toBe(400);
  }
  const { id } = (await notices())[0]!;
  expect((await call('DELETE', `/notices/${id}`)).status).toBe(200);
  expect((await call('DELETE', `/notices/${id}`)).status).toBe(409);
  expect((await listNotices(db, user.id)).map((n) => n.title)).toEqual(['점검 안내']);
});

it('문의: 답변하면 앱 알림에 보이고 처리한 목록으로 옮김. 그사이 처리됐으면 거절', async () => {
  const user = await createDevUser(db, '문의자', null);
  await setProfile(db, user.id, '퀴즈왕', '19to39');
  const { id } = await addInquiry(db, user.id, '점수가 이상해요', '0.1.0');
  const inquiries = async (kind: string) => AdminInquiriesSchema.parse((await call('GET', `/inquiries?kind=${kind}`)).json).inquiries;
  const send = (reply: string | null, resolvedAt: string | null, to = id) => call('POST', `/inquiries/${to}`, { reply, resolvedAt });
  expect((await call('GET', '/inquiries/waiting')).json).toEqual({ waiting: 1 });
  expect(await inquiries('waiting')).toMatchObject([
    { id, userId: user.id, nickname: '퀴즈왕', userStatus: 'active', body: '점수가 이상해요', appVersion: '0.1.0', reply: null, resolvedAt: null },
  ]);

  for (const reply of ['  ', '가'.repeat(1_001)]) expect((await send(reply, null)).status).toBe(400);
  expect((await send('확인했습니다', '어제')).status).toBe(400);
  expect((await send(' 확인했습니다 ', null)).status).toBe(200);
  expect((await listNotices(db, user.id))[0]).toMatchObject({ kind: 'reply', body: '확인했습니다\n\n보낸 문의: 점수가 이상해요' });
  expect((await send('다른 사람의 답변', null)).status).toBe(409);
  expect((await call('GET', '/inquiries/waiting')).json).toEqual({ waiting: 0 });

  const [done] = await inquiries('done');
  expect(done).toMatchObject({ id, reply: '확인했습니다' });
  expect((await send(null, done!.resolvedAt)).status).toBe(200); // 답변을 거두고 답변 없이 끝냄
  expect(await inquiries('done')).toMatchObject([{ id, reply: null }]);
  expect(await listNotices(db, user.id)).toEqual([]);
  expect((await call('GET', '/inquiries?kind=nope')).status).toBe(400);
  expect((await send('답변', null, '01a00000-0000-7000-8000-000000000000')).status).toBe(409);
});

it('사용자: 의심 목록 → 기록 확인 → 경고·정지·취소, 닉네임 변경, 운영자 지정', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-24T12:00:00+09:00') });
  const { id } = await createDevUser(db, 'fast', null);
  await setProfile(db, id, '번개손', '19to39');
  await add([Q]);
  const [q] = await pending();
  await call('POST', `/questions/${q!.id}/review`, { rejectReason: null });
  const round = await db.round.create({ data: { startsAt: new Date(Date.now() - 60_000), questionId: q!.id, choiceOrder: [1, 2, 3, 4] } });
  const answer = { userId: id, status: 'correct' as const, choiceNo: 1, clientElapsedMs: 400, serverElapsedMs: 3_900, comboMsSum: 400, combo: 1, isSuspicious: true };
  await finishRound(db, round.id, [answer]);

  const users = async (query: string) => AdminUsersSchema.parse((await call('GET', `/users?${query}`)).json).users;
  const detail = async (query = '') => AdminUserDetailSchema.parse((await call('GET', `/users/${id}${query}`)).json);
  const post = (action: string, body: unknown, to = id) => call('POST', `/users/${to}/${action}`, body);
  expect(await users('kind=suspects')).toMatchObject([{ id, nickname: '번개손', suspicious: 1, sanctionCount: 0 }]);
  expect(await users('kind=suspended')).toEqual([]);
  expect(await users('kind=all')).toMatchObject([{ id }]);
  for (const query of ['kind=nope', 'kind=all&page=0', 'kind=all&page=x']) expect((await call('GET', `/users?${query}`)).status).toBe(400);
  expect((await call('GET', '/users?kind=suspended')).json).toEqual({ users: [], total: 0, allUsers: 1 });
  expect((await call('GET', '/users?kind=all')).json).toMatchObject({ total: 1, allUsers: 1 });
  expect(await users(`kind=suspended&nickname=${encodeURIComponent('개손')}`)).toEqual([]);
  expect(await users('kind=all&page=2')).toEqual([]);
  expect(await users(`kind=suspects&nickname=${encodeURIComponent('개손')}`)).toMatchObject([{ id }]);
  expect((await detail('?suspicious=1')).answers).toMatchObject([{ text: Q.text, clientElapsedMs: 400, serverElapsedMs: 3_900, isSuspicious: true }]);

  for (const body of [{ days: null, reason: ' ', voidScores: true }, { days: 5, reason: '매크로', voidScores: true }, { days: 7, reason: '매크로' }]) {
    expect((await post('sanction', body)).status).toBe(400);
  }
  expect((await detail()).sanctions).toEqual([]);
  expect((await post('sanction', { days: null, reason: '매크로', voidScores: true })).status).toBe(200);
  vi.setSystemTime(Date.now() + 1_000);
  expect((await post('sanction', { days: 7, reason: '또 매크로', voidScores: false })).status).toBe(200);
  const after = await detail();
  expect(after.user).toMatchObject({ status: 'suspended', sanctionCount: 2, suspendedUntil: '2026-12-31T03:00:01.000Z' });
  expect(after.sanctions).toMatchObject([{ type: 'suspension', scoresVoided: false }, { type: 'warning', scoresVoided: true }]);
  expect(await users('kind=suspended')).toMatchObject([{ id }]);

  const [suspension, warning] = after.sanctions;
  expect((await post('cancel', { sanctionId: warning!.id })).status).toBe(409); // 가장 최근 제재부터 취소
  expect((await post('cancel', { sanctionId: suspension!.id })).status).toBe(200);
  expect((await post('cancel', { sanctionId: suspension!.id })).status).toBe(409);
  expect((await detail()).user).toMatchObject({ status: 'active', sanctionCount: 1 });

  expect((await post('nickname', { reason: '' })).status).toBe(400);
  const { nickname } = (await post('nickname', { reason: '부적절한 닉네임' })).json;
  expect(nickname).toMatch(/^플레이어\d{5}$/);
  expect((await post('operator', { isOperator: true })).status).toBe(200);
  expect((await detail()).user).toMatchObject({ nickname, isOperator: true });
  expect((await post('operator', { isOperator: true }, '00000000-0000-7000-8000-000000000000')).status).toBe(404);
});

it('사용자: 이메일로 요청받은 탈퇴 처리, 만 14세 미만 삭제는 닉네임이 같아야 함', async () => {
  const { id } = await createDevUser(db, 'a', null);
  await setProfile(db, id, '번개손', '19to39');
  const post = async (action: string, body?: unknown) => (await call('POST', `/users/${id}/${action}`, body)).status;
  const detail = () => call('GET', `/users/${id}`);
  expect(await post('withdraw')).toBe(200);
  expect(await post('withdraw')).toBe(409);
  expect((await detail()).json.user.status).toBe('withdrawal_pending');

  expect(await post('purge', {})).toBe(400);
  expect(await post('purge', { nickname: '번개' })).toBe(409);
  expect((await detail()).status).toBe(200);
  expect(await post('purge', { nickname: '번개손' })).toBe(200);
  expect((await detail()).status).toBe(404);
});

it('카테고리 켜고 끄기: 개수에 켜짐이 나오고, 낼 문제가 없어지면 거절', async () => {
  const set = (code: string, body: object) => call('PUT', `/categories/${code}`, body);
  const active = async (code: string) => CountsSchema.parse((await call('GET', '/counts')).json).categories.find((c) => c.code === code)!.isActive;
  try {
    await add([Q, { ...Q, text: '물의 끓는점은?', category: 'science', choices: ['100도', '90도', '80도', '70도'] }]);
    for (const q of await pending()) await call('POST', `/questions/${q.id}/review`, { rejectReason: null });
    expect((await set('science', { isActive: false })).status).toBe(200);
    expect([await active('science'), await active('geography')]).toEqual([false, true]);
    expect((await set('geography', { isActive: false })).status).toBe(409);
    expect((await set('science', { isActive: true })).status).toBe(200);
    expect(await active('science')).toBe(true);
    expect((await set('science', { isActive: 'no' })).status).toBe(400);
    expect((await set('nope', { isActive: true })).status).toBe(404);
  } finally {
    await db.questionCategory.updateMany({ data: { isActive: true } }); // 이 테이블은 테스트마다 비우지 않음
  }
});

it('다른 사이트나 다른 주소로 온 요청은 거절', async () => {
  expect((await call('GET', '/counts', undefined, { host: 'localhost:5174', origin: 'http://localhost:5174' })).status).toBe(200);
  expect((await call('GET', '/counts', undefined, { host: 'evil.example' })).status).toBe(403);
  expect((await call('POST', '/notices', {}, { origin: 'https://evil.example' })).status).toBe(403);
  expect((await call('POST', '/notices', {}, { origin: 'null' })).status).toBe(403);
  expect((await call('POST', '/notices', {}, { 'content-type': 'text/plain' })).status).toBe(415);
  expect((await call('GET', '/nope')).status).toBe(404);
});
