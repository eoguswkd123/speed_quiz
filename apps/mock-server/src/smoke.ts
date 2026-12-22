/**
 * 스모크 테스트: 가짜 사용자 2명이 실제로 한 회차를 끝까지 돈다.
 * mock-server를 띄운 상태에서: pnpm --filter @speed-quiz/mock-server smoke
 * (최대 약 45초 — 다음 30초 경계의 회차를 기다림)
 */
import {
  AuthResponseSchema,
  MeSchema,
  PROTOCOL_VERSION,
  WS_PATH,
  encodeClient,
  parseServerMessage,
  type ServerMessage,
  type ServerMessageOf,
} from '@speed-quiz/protocol';

const BASE = process.env.API_URL ?? 'http://localhost:8787';

async function post(path: string, body: unknown, token?: string, method = 'POST') {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as unknown };
}

async function player(name: string, answerDelayMs: number, pickCorrect: boolean) {
  const auth = AuthResponseSchema.parse((await post('/auth/dev', { deviceName: name, installReferrer: null })).json);
  MeSchema.parse((await post('/me/profile', { nickname: name, ageBand: '19to39', agreedToTerms: true }, auth.token, 'PUT')).json);

  const ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}${WS_PATH}`);
  const seen: ServerMessage['type'][] = [];
  let question: ServerMessageOf<'round.question'> | null = null;

  const result = await new Promise<ServerMessageOf<'round.result'>>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`${name}: 45초 안에 결과 없음 (받은 것: ${seen.join(', ')})`)), 45_000);
    ws.onopen = () => ws.send(encodeClient('auth', { token: auth.token, protocolVersion: PROTOCOL_VERSION }));
    ws.onmessage = (e) => {
      const msg = parseServerMessage(String(e.data));
      if (!msg) return reject(new Error(`${name}: 형식이 틀린 메시지 ${e.data}`));
      seen.push(msg.type);
      if (msg.type === 'ping') ws.send(encodeClient('pong', { id: msg.data.id }));
      if (msg.type === 'round.question' && !question) {
        question = msg;
        // 정답 위치는 모름 → 결과 후 검증만. pickCorrect는 "선택 0번"/"선택 1번"으로 서로 다르게
        const choiceIndex = pickCorrect ? 0 : 1;
        setTimeout(() => {
          ws.send(encodeClient('answer', { roundId: msg.data.roundId, choiceIndex, clientElapsedMs: answerDelayMs, leftApp: false }));
        }, answerDelayMs + 30);
      }
      if (msg.type === 'round.result' && question && msg.data.roundId === question.data.roundId) {
        clearTimeout(timeout);
        resolve(msg);
      }
    };
    ws.onerror = () => reject(new Error(`${name}: WebSocket 오류 (서버가 떠 있나요? ${BASE})`));
  });
  ws.close();
  return { name, seen, question: question!, result };
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`✗ ${msg}`);
    process.exit(1);
  }
  console.log(`✓ ${msg}`);
}

const [a, b] = await Promise.all([player('스모크A', 800, true), player('스모크B', 1500, false)]);

assert(a.seen.includes('session.ready') && b.seen.includes('session.ready'), 'session.ready 수신');
assert(a.question.data.roundId === b.question.data.roundId, '두 사람이 같은 회차 문제를 받음');
assert(JSON.stringify(a.question.data.choices) === JSON.stringify(b.question.data.choices), '같은 보기 순서');
assert(!('correctIndex' in a.question.data), '문제에 정답이 들어 있지 않음');
assert(a.seen.includes('answer.ack'), '답안 ack 수신');
assert(a.result.data.participants === 2, `참여자 2명 (실제 ${a.result.data.participants})`);
assert(a.result.data.my.clientElapsedMs === 800, '내 답안 시간이 결과에 그대로');

const correctIndex = a.result.data.correctIndex;
for (const p of [a, b]) {
  const my = p.result.data.my;
  const expected = my.choiceIndex === correctIndex ? 'correct' : 'wrong';
  assert(my.status === expected, `${p.name}: 판정 ${my.status} (선택 ${my.choiceIndex}, 정답 ${correctIndex})`);
  assert(my.score === (expected === 'correct' ? 100 : 0), `${p.name}: 점수 ${my.score}`);
}
console.log('\n스모크 테스트 통과');
