/** 회차 엔진: 실제 테스트 DB + 가상 시계로 여러 회차와 서버 재시작을 확인 */
import {
  addNotice,
  createDevUser,
  getRanking,
  loadProgress,
  purgeUser,
  requestWithdrawal,
  sanctionUser,
  seedQuestions,
  setProfile,
  type User,
} from '@speed-quiz/db';
import { resetTables, testDb as db } from '@speed-quiz/db/src/test/db';
import { PHASE_OFFSETS, ROUND_MS, parseServerMessage, type ServerMessage, type ServerMessageOf } from '@speed-quiz/protocol';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RoundEngine, type Connection } from './engine';

/** 2026-12-22 21:00:00 KST */
const START = Date.parse('2026-12-22T12:00:00Z');

let engine: RoundEngine;

class Phone implements Connection {
  seen: ServerMessage[] = [];
  closed = false;
  constructor(readonly user: User) {}
  send(raw: string) {
    this.seen.push(parseServerMessage(raw)!); // 형식이 틀리면 null → 아래 last에서 실패
  }
  close() {
    this.closed = true;
  }
  last<T extends ServerMessage['type']>(type: T): ServerMessageOf<T>['data'] {
    const m = this.seen.filter((x) => x.type === type).at(-1);
    if (!m) throw new Error(`${type} 메시지를 받지 못함`);
    return m.data as ServerMessageOf<T>['data'];
  }
  async answer(correct: boolean, clientElapsedMs: number, leftApp = false) {
    const q = this.last('round.question');
    const round = await db.round.findUniqueOrThrow({ where: { id: q.roundId }, include: { question: true } });
    const right = round.choiceOrder.indexOf(round.question.answerNo);
    const choiceIndex = correct ? right : (right + 1) % 4;
    engine.answer(this.user.id, { roundId: q.roundId, choiceIndex, clientElapsedMs, leftApp }, this);
    return this.last('answer.ack');
  }
}

/** 가상 시계를 START + ms로 옮김. DB 작업 도중에 시계가 건너뛰지 않게 1초씩 옮기며 끝나길 기다림 */
async function at(ms: number) {
  while (Date.now() < START + ms) {
    await vi.advanceTimersByTimeAsync(Math.min(1_000, START + ms - Date.now()));
    await engine.idle();
  }
}
const CLOSE = PHASE_OFFSETS.close;
const WAIT = PHASE_OFFSETS.wait;

async function phone(nickname: string): Promise<Phone> {
  const u = await createDevUser(db, nickname, null);
  return new Phone(await setProfile(db, u.id, nickname, '19to39'));
}
async function boot() {
  engine = new RoundEngine(db);
  await engine.start();
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'], now: START - 5_000 });
  await resetTables();
  await seedQuestions(
    db,
    ['가', '나', '다'].map((text) => ({ category: 'life', text, choices: ['1', '2', '3', '4'] as [string, string, string, string] })),
  );
  await boot();
});
afterEach(async () => {
  await engine.stop();
  vi.useRealTimers();
});
afterAll(() => db.$disconnect());

it('한 회차: 문제 → 채점 → 순위 → DB 저장 → 다음 문제', async () => {
  const [a, b, c] = [await phone('가가'), await phone('나나'), await phone('다다')];
  for (const p of [a, b, c]) await engine.connect(p.user, p);
  expect(a.last('round.wait').msUntilQuestion).toBe(5_000);

  await at(0);
  expect(a.last('round.question')).toEqual(b.last('round.question'));
  expect(a.last('round.question').category).toBe('생활');
  await at(2_000);
  expect(await a.answer(true, 1_500)).toMatchObject({ accepted: true });
  expect(await a.answer(false, 1_600)).toMatchObject({ accepted: false, reason: 'duplicate' });
  await b.answer(true, 1_200);

  await at(CLOSE);
  expect(a.last('round.result')).toMatchObject({ participants: 2, correctCount: 2, my: { status: 'correct', score: 100, rank: 2, combo: 1 } });
  expect(b.last('round.result').my.rank).toBe(1);
  expect(c.last('round.result').my).toMatchObject({ status: 'no_answer', score: 0, combo: 0 });

  const round = await db.round.findUniqueOrThrow({ where: { startsAt: new Date(START) }, include: { answers: true, question: true } });
  expect(round).toMatchObject({ status: 'finished', participantCount: 2, correctCount: 2 });
  expect(round.answers).toHaveLength(2); // 무응답은 저장하지 않음
  expect(round.answers.every((x) => x.choiceNo === 1)).toBe(true); // 섞기 전 원래 번호
  expect(round.question).toMatchObject({ servedCount: 1, answerCount: 2, correctCount: 2, fastestCorrectMs: 1_200, correctMsSum: 2_700n });

  await at(WAIT);
  expect(a.last('round.wait').hourlyTop.map((x) => x.nickname)).toEqual(['나나', '가가']);
  await at(ROUND_MS);
  expect(a.last('round.question').roundId).not.toBe(round.id);
  expect(a.last('round.question').text).not.toBe(round.question.questionText);
});

it('서버를 재시작해도 콤보·점수·이탈 횟수가 이어지고, 진행 중이던 회차는 중단 처리', async () => {
  const a = await phone('가가');
  await engine.connect(a.user, a);
  for (const n of [0, 1]) {
    await at(n * ROUND_MS + 2_000);
    await a.answer(true, 1_000, n === 1);
    await at(n * ROUND_MS + CLOSE);
  }
  expect(a.last('round.result').my).toMatchObject({ combo: 2, awayStreak: 1 });

  await at(2 * ROUND_MS + 3_000); // 세 번째 회차 도중에 종료
  await engine.stop();
  await boot();
  expect((await db.round.findUniqueOrThrow({ where: { startsAt: new Date(START + 2 * ROUND_MS) } })).status).toBe('aborted');

  const again = new Phone(a.user);
  await engine.connect(a.user, again);
  expect(again.last('round.wait').hourlyTop).toMatchObject([{ nickname: '가가', value: 200, timeSumMs: 2_000 }]);
  await at(3 * ROUND_MS + 2_000);
  await again.answer(true, 1_000);
  await at(3 * ROUND_MS + CLOSE);
  expect(again.last('round.result').my).toMatchObject({ combo: 3, awayStreak: 0 });
  expect((await getRanking(db, 'combo', 'current', Date.now(), a.user.id)).me).toMatchObject({ rank: 1, value: 3, timeSumMs: 3_000 });
});

it('문제를 놓치면 콤보 0: 재시작 뒤 한 회차 지나 접속, 접속을 끊은 채 다음 문제', async () => {
  const a = await phone('가가');
  await engine.connect(a.user, a);
  await at(2_000);
  await a.answer(true, 1_000);
  await at(CLOSE);
  await engine.stop();
  await boot();
  await at(ROUND_MS + 1_000); // a 없이 다음 회차가 시작됨
  const again = new Phone(a.user);
  await engine.connect(a.user, again);
  await at(2 * ROUND_MS + 2_000);
  await again.answer(true, 1_000);
  await at(2 * ROUND_MS + CLOSE);
  expect(again.last('round.result').my.combo).toBe(1);

  engine.disconnect(a.user.id, again);
  await at(3 * ROUND_MS + 1_000);
  await engine.connect(a.user, again);
  await at(4 * ROUND_MS + 2_000);
  await again.answer(true, 1_000);
  await at(4 * ROUND_MS + CLOSE);
  expect(again.last('round.result').my.combo).toBe(1);
});

it('자정(KST)이 지나면 콤보 0', async () => {
  const beforeMidnight = Date.parse('2026-12-22T14:59:30Z') - START;
  const a = await phone('가가');
  await engine.stop();
  vi.setSystemTime(START + beforeMidnight - 5_000);
  await boot();
  await engine.connect(a.user, a);
  await at(beforeMidnight + 2_000);
  await a.answer(true, 1_000);
  await at(beforeMidnight + CLOSE);
  const midnight = new Date(START + beforeMidnight + ROUND_MS);
  expect((await loadProgress(db, a.user.id, midnight)).combo).toBe(0); // 자정 넘어 재시작한 경우
  await at(beforeMidnight + ROUND_MS + 2_000);
  await a.answer(true, 1_000);
  await at(beforeMidnight + ROUND_MS + CLOSE);
  expect(a.last('round.result').my.combo).toBe(1);
});

it('검증: 불가능한 시간은 무효, 설명 안 되는 지연은 의심 표시, 늦은 답은 거절', async () => {
  const [a, b, c, d] = [await phone('가가'), await phone('나나'), await phone('다다'), await phone('라라')];
  for (const p of [a, b, c, d]) await engine.connect(p.user, p);
  await at(3_000);
  await a.answer(true, 3_100); // 보낸 뒤 지난 시간보다 김
  await b.answer(true, 100); // 사람이 낼 수 없을 만큼 짧음
  await c.answer(true, 1_500); // 1.5초 차이
  await at(10_500);
  expect(await d.answer(true, 10_200)).toMatchObject({ accepted: false, reason: 'late' });
  await at(CLOSE);
  expect(a.last('round.result').my).toMatchObject({ status: 'invalid', score: 0, rank: null });
  expect(b.last('round.result').my.status).toBe('invalid');
  expect(c.last('round.result').my).toMatchObject({ status: 'correct', rank: 1 });
  const rows = await db.answer.findMany();
  expect(rows).toHaveLength(3);
  expect(rows.every((x) => x.isSuspicious)).toBe(true);
});

it('이탈 답안: 연속 3번째부터 0점, 선택·시간은 저장하지 않음. 강제 종료도 이탈로 봄', async () => {
  const a = await phone('가가');
  await engine.connect(a.user, a);
  for (const n of [0, 1, 2]) {
    await at(n * ROUND_MS + 1_000);
    engine.disconnect(a.user.id, a);
    await at(n * ROUND_MS + 3_000);
    await engine.connect(a.user, a);
    expect(a.last('round.question')).toMatchObject({ resumed: true, elapsedMs: 3_000 });
    await at(n * ROUND_MS + 4_000);
    await a.answer(true, 4_000); // leftApp을 보내지 않음
    await at(n * ROUND_MS + CLOSE);
  }
  expect(a.last('round.result')).toMatchObject({ participants: 0, my: { status: 'away_void', choiceIndex: null, score: 0, combo: 0, awayStreak: 3 } });
  const rows = await db.answer.findMany({ orderBy: { createdAt: 'asc' } });
  expect(rows.map((x) => x.status)).toEqual(['correct', 'correct', 'away_void']);
  expect(rows[2]).toMatchObject({ choiceNo: null, clientElapsedMs: null });
});

it('다른 기기로 접속하면 옛 연결은 닫히고 더 이상 답할 수 없음', async () => {
  const a = await phone('가가');
  const other = new Phone(a.user);
  await engine.connect(a.user, a);
  await at(2_000);
  await engine.connect(a.user, other);
  expect(a.last('error').code).toBe('replaced');
  expect(a.closed).toBe(true);
  await expect(a.answer(true, 1_000)).rejects.toThrow('answer.ack'); // 답이 무시됨
  expect(await other.answer(true, 1_000)).toMatchObject({ accepted: true });
});

it('무효 처리하면 점수는 빠지고 콤보는 남음. 운영자·탈퇴 유예는 랭킹에서 제외', async () => {
  const [a, op] = [await phone('가가'), await phone('운영')];
  await db.user.update({ where: { id: op.user.id }, data: { isOperator: true } });
  for (const p of [a, op]) await engine.connect(p.user, p);
  await at(2_000);
  await a.answer(true, 1_000);
  await op.answer(true, 900);
  await at(CLOSE);
  const now = Date.now();
  expect(await getRanking(db, 'daily', 'current', now)).toMatchObject({ entries: [{ rank: 1, nickname: '가가', value: 100 }], participants: 1 });
  expect((await getRanking(db, 'hourly', 'previous', now + 3600_000)).entries).toHaveLength(1);
  expect((await getRanking(db, 'hourly', 'current', now + 3600_000)).entries).toHaveLength(0);

  await db.round.updateMany({ where: { status: 'finished' }, data: { status: 'voided', voidReason: '정답이 둘', voidedAt: new Date() } });
  expect((await getRanking(db, 'daily', 'current', now)).entries).toHaveLength(0);
  expect((await getRanking(db, 'combo', 'current', now)).entries).toMatchObject([{ nickname: '가가', value: 1 }]);
  await db.user.update({ where: { id: a.user.id }, data: { status: 'withdrawal_pending', withdrawalRequestedAt: new Date() } });
  expect((await getRanking(db, 'combo', 'current', now)).entries).toHaveLength(0);
});

it('낼 문제가 없으면 건너뛰고, 문제가 생기면 다음 회차부터 진행', async () => {
  await engine.stop();
  await resetTables();
  await boot();
  const a = await phone('가가');
  await engine.connect(a.user, a);
  await at(1_000);
  expect(a.seen.some((m) => m.type === 'round.question')).toBe(false);
  expect(a.last('round.wait').msUntilQuestion).toBe(ROUND_MS);
  await seedQuestions(db, [{ category: 'life', text: '새 문제', choices: ['1', '2', '3', '4'] }]);
  await at(ROUND_MS + 1_000); // 이 회차 문제는 이미 "없음"으로 준비됨
  await at(2 * ROUND_MS + 1_000);
  expect(a.last('round.question').text).toBe('새 문제');
});

it('서버 시각이 1초 넘게 튀어도 회차를 건너뛰지 않고, 답안 시간과 판정이 그대로', async () => {
  const a = await phone('가가');
  await engine.connect(a.user, a);
  vi.setSystemTime(Date.now() + 1_100); // 대기 중 앞으로 튐
  await at(1_000);
  const first = a.last('round.question').roundId;
  await at(3_000);
  vi.setSystemTime(Date.now() - 1_100); // 답안 중 뒤로 튐
  expect(await a.answer(true, 2_500)).toMatchObject({ accepted: true });
  await at(CLOSE + 1_000);
  expect(a.last('round.result').my).toMatchObject({ status: 'correct', combo: 1 });

  await at(ROUND_MS - 100);
  vi.setSystemTime(Date.now() + 1_100); // 문제 공개 직전에 튐 → 늦게라도 공개
  await at(ROUND_MS + 2_000);
  const second = a.last('round.question').roundId;
  expect(second).not.toBe(first);
  await at(ROUND_MS + 11_500); // 1초쯤 늦게 공개된 만큼 마감도 늦음
  expect(await a.answer(true, 9_900)).toMatchObject({ accepted: true });
  await at(ROUND_MS + 13_000);
  expect(a.last('round.result')).toMatchObject({ roundId: second, my: { status: 'correct', combo: 2 } });
});

it('게임 중 제재: 다음 문제 전에 알리고, 경고는 콤보를 0부터, 정지는 내보냄. 공지는 모두에게', async () => {
  const [a, b] = [await phone('가가'), await phone('나나')];
  for (const p of [a, b]) await engine.connect(p.user, p);
  await at(2_000);
  for (const p of [a, b]) await p.answer(true, 1_500);
  await sanctionUser(db, a.user.id, { reason: '매크로', voidScores: true });
  await sanctionUser(db, b.user.id, { days: 7, reason: '조작', voidScores: false });
  await addNotice(db, '점검', '새벽 4시');
  await at(WAIT);
  expect(a.seen.filter((m) => m.type === 'notice').map((m) => m.data)).toMatchObject([{ title: '경고를 받았어요' }, { title: '점검', body: '새벽 4시' }]);
  expect(a.last('round.wait').hourlyTop).toEqual([]); // 취소된 점수와 정지된 사용자는 랭킹에서 빠짐
  expect(b.last('error').code).toBe('suspended');
  expect([a.closed, b.closed]).toEqual([false, true]);

  await at(ROUND_MS + 2_000);
  await a.answer(true, 1_500);
  await at(ROUND_MS + WAIT);
  expect(a.last('round.result').my.combo).toBe(1);
  expect(a.last('round.wait').hourlyTop).toMatchObject([{ nickname: '가가', value: 100 }]);
  expect(a.seen.filter((m) => m.type === 'notice')).toHaveLength(2); // 한 번만 알림
});

it('게임 중 파기·탈퇴 처리: 다음 문제 전에 내보내고, 그 회차 결과는 모두 저장하고 게임은 이어짐', async () => {
  const [a, b, c] = [await phone('가가'), await phone('나나'), await phone('다다')];
  for (const p of [a, b, c]) await engine.connect(p.user, p);
  await at(2_000);
  for (const p of [a, b, c]) await p.answer(true, 1_500);
  await purgeUser(db, a.user.id, '가가');
  await requestWithdrawal(db, b.user.id);
  await at(WAIT);
  expect([a, b].map((p) => p.last('error').code)).toEqual(['unauthorized', 'withdrawal_pending']);
  expect([a.closed, b.closed, c.closed]).toEqual([true, true, false]);
  const saved = await db.answer.findMany({ select: { userId: true } });
  expect(new Set(saved.map((x) => x.userId))).toEqual(new Set([null, b.user.id, c.user.id]));
  expect(c.last('round.wait').hourlyTop.map((x) => x.nickname)).toEqual(['다다']);

  await at(ROUND_MS + 2_000);
  await c.answer(true, 1_500);
  await at(ROUND_MS + CLOSE);
  expect(c.last('round.result')).toMatchObject({ participants: 1, my: { combo: 2 } });
});
