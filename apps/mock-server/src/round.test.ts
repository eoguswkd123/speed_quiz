/** 회차 엔진: 타이머 오차·시각 보정이 있어도 한 회차는 한 번만 채점되는지 (가상 시계 사용) */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { PHASE_OFFSETS, ROUND_MS, parseServerMessage } from '@speed-quiz/protocol';

import { RoundEngine } from './round';
import { createUser } from './store';

const START = Math.ceil(Date.now() / ROUND_MS) * ROUND_MS;

/** 한 회차에서 정답을 낸 뒤, 마감 타이머가 driftMs만큼 이른 시각에 울리게 함 */
function playRound(t: TestContext, driftMs: number) {
  let now = START - 1_000;
  let pending: { at: number; fn: () => void } | null = null;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (fn: () => void, ms: number) => {
    pending = { at: now + ms, fn };
    return pending;
  });
  const fire = (early = 0) => {
    const p = pending!;
    now = p.at - early;
    p.fn();
  };

  const user = createUser('test', null);
  const results: string[] = [];
  const engine = new RoundEngine();
  engine.connect(user, (raw) => {
    const msg = parseServerMessage(raw);
    if (msg?.type === 'round.result') results.push(msg.data.roundId);
  });
  engine.start();
  fire(); // 문제 공개

  const { round } = engine as unknown as { round: { id: string; correctIndex: number } };
  now = START + 1_000;
  engine.answer(user, { roundId: round.id, choiceIndex: round.correctIndex, clientElapsedMs: 900, leftApp: false }, () => {});

  now = START + PHASE_OFFSETS.close;
  fire(driftMs); // 마감 (일찍 울림)
  return { user, results, fire, setNow: (v: number) => (now = v), engine };
}

test('마감 타이머가 1ms 일찍 울려도 한 번만 채점', (t) => {
  const { user, results, fire } = playRound(t, 1);
  fire(); // 다시 기다린 뒤 제시간에 울림
  assert.deepEqual([user.hourly.value, user.daily.value, user.combo, results.length], [100, 100, 1, 1]);
});

test('채점 뒤 서버 시각이 뒤로 보정돼도 다시 채점하지 않음', (t) => {
  const { user, results, fire, setNow, engine } = playRound(t, 0);
  assert.equal(user.hourly.value, 100);
  setNow(START + PHASE_OFFSETS.close - 50);
  engine.start(); // 되돌아간 시각으로 다음 단계를 예약 → 마감이 다시 예약됨
  fire();
  assert.deepEqual([user.hourly.value, user.combo, results.length], [100, 1, 1]);
});

/** 문제를 받은 사용자 하나. at(ms) = 회차 시작 후 시각으로 이동 */
function openRound(t: TestContext) {
  let now = START;
  t.mock.method(Date, 'now', () => now);
  const engine = new RoundEngine();
  const inner = engine as unknown as {
    round: { id: string; correctIndex: number; answers: Map<string, { leftApp: boolean }> };
    openRound(startAt: number): void;
  };
  const user = createUser('test', null);
  const seen: string[] = [];
  const connect = () => {
    const send = (raw: string) => void seen.push(parseServerMessage(raw)!.type);
    engine.connect(user, send);
    return () => engine.disconnect(user, send);
  };
  const disconnect = connect();
  inner.openRound(START);
  const answer = (clientElapsedMs: number) => {
    let accepted = false;
    const { id: roundId, correctIndex: choiceIndex } = inner.round;
    engine.answer(user, { roundId, choiceIndex, clientElapsedMs, leftApp: false }, (raw) => {
      const msg = parseServerMessage(raw);
      accepted = msg?.type === 'answer.ack' && msg.data.accepted;
    });
    return { accepted, leftApp: inner.round.answers.get(user.id)?.leftApp };
  };
  return { connect, disconnect, answer, seen, at: (ms: number) => (now = START + ms) };
}

test('앱을 강제 종료하고 돌아와 낸 답은 leftApp 없이도 이탈', (t) => {
  const r = openRound(t);
  r.at(2_000);
  r.disconnect();
  r.at(5_000);
  r.connect();
  r.at(6_000);
  assert.deepEqual(r.answer(6_000), { accepted: true, leftApp: true });
});

test('끊기기 전에 누르고 재접속 후 다시 보낸 답은 이탈 아님', (t) => {
  const r = openRound(t);
  r.at(4_000);
  r.connect(); // 옛 연결이 남은 채 교체됨
  assert.deepEqual(r.answer(1_500), { accepted: true, leftApp: false });
});

test('답안 시간 후 마감 전(10~11초)에 재접속하면 문제를 다시 받아 제시간에 누른 답을 낼 수 있음', (t) => {
  const r = openRound(t);
  r.at(9_800);
  r.disconnect();
  r.at(10_500);
  r.connect();
  assert.equal(r.seen.at(-1), 'round.question');
  assert.deepEqual(r.answer(9_500), { accepted: true, leftApp: false });
});
