/** 관리 API: 등록 → 고치기 → 검수 → 되돌리기, 외부 접근 차단 */
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';

import { createDevUser, markServed, prepareRound, reportQuestion } from '@speed-quiz/db';
import { resetTables, testDb as db } from '@speed-quiz/db/src/test/db';
import { CountsSchema, ImportResultSchema, ListedQuestionsSchema, QuestionListSchema } from '@speed-quiz/protocol/src/admin';
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest';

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
const add = (data: unknown, dryRun = false) => call('POST', '/questions/import', { fileName: 'a.json', data, dryRun });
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
  await add([Q, { ...Q, text: '다른 문제' }]);
  const [q, other] = await pending();
  const edit = (over: object, id = q!.id) => call('PUT', `/questions/${id}`, { ...Q, ...over });
  expect((await edit({ text: '호주 수도는 어디일까?', difficulty: 3 })).json.questions[0]).toMatchObject({ text: '호주 수도는 어디일까?', difficulty: 3 });
  expect(await db.question.findUnique({ where: { id: q!.id } })).toMatchObject({ aiDifficulty: 2, reviewStatus: 'pending' });
  expect(await edit({ choices: ['캔버라', '캔버라', '멜버른', '퍼스'] })).toMatchObject({ status: 400, json: { message: '같은 보기가 있음' } });
  expect(await edit({ text: '다른 문제' })).toMatchObject({ status: 400, json: { message: '이미 등록된 문제' } });
  expect((await edit({ text: '다른 문제', difficulty: 1 }, other!.id)).status).toBe(200); // 자기 자신과는 겹친 것으로 보지 않음
});

it('승인·탈락 → 두 번 검수하지 않음 → 되돌리기. 이미 출제된 문제는 되돌릴 수 없음', async () => {
  await add([Q, { ...Q, text: '다른 문제' }]);
  const [a, b] = await pending();
  const review = (id: string, rejectReason: string | null) => call('POST', `/questions/${id}/review`, { rejectReason });
  expect((await review(a!.id, null)).status).toBe(200);
  expect((await review(a!.id, null)).status).toBe(409);
  expect((await call('PUT', `/questions/${a!.id}`, Q)).status).toBe(409);
  expect((await review(b!.id, '  ')).status).toBe(400);
  expect((await review(b!.id, '정답이 둘')).status).toBe(200);
  expect((await call('GET', '/questions/rejected')).json.questions).toMatchObject([{ text: '다른 문제', rejectReason: '정답이 둘' }]);

  expect((await call('POST', `/questions/${b!.id}/undo`, {})).status).toBe(200);
  expect(await pending()).toMatchObject([{ id: b!.id, rejectReason: null }]);
  expect((await call('POST', `/questions/${b!.id}/undo`, {})).status).toBe(409);
  const round = await prepareRound(db, new Date(Math.floor(Date.now() / 30_000) * 30_000));
  await markServed(db, round!.id);
  expect((await call('POST', `/questions/${a!.id}/undo`, {})).status).toBe(409);
});

it('승인 목록에는 출제 중인 문제만, 신고 목록에는 신고됐거나 멈춘 문제만', async () => {
  const list = async (kind: string) => ListedQuestionsSchema.parse((await call('GET', `/questions/${kind}`)).json).questions;
  await add([Q, { ...Q, text: '다른 문제' }]);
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

it('다른 사이트나 다른 주소로 온 요청은 거절', async () => {
  expect((await call('GET', '/counts', undefined, { host: 'localhost:5174', origin: 'http://localhost:5174' })).status).toBe(200);
  expect((await call('GET', '/counts', undefined, { host: 'evil.example' })).status).toBe(403);
  expect((await call('POST', '/plan', {}, { origin: 'https://evil.example' })).status).toBe(403);
  expect((await call('POST', '/plan', {}, { origin: 'null' })).status).toBe(403);
  expect((await call('POST', '/plan', {}, { 'content-type': 'text/plain' })).status).toBe(415);
  expect((await call('GET', '/nope')).status).toBe(404);
});
