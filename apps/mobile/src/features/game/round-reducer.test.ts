import type { ServerMessage, ServerMessageOf } from '@speed-quiz/protocol';

import { initialRoundState, questionShownAt, roundReducer, type RoundState } from './round-reducer';

const server = (msg: ServerMessage, at = 0) => ({ kind: 'server' as const, msg, at });

const wait = (msUntilQuestion: number): ServerMessageOf<'round.wait'> => ({
  type: 'round.wait',
  ts: 0,
  data: { nextRoundId: 'r30000', msUntilQuestion, hourlyTop: [], hourlyParticipants: 0 },
});

const question = (
  over: Partial<ServerMessageOf<'round.question'>['data']> = {},
): ServerMessageOf<'round.question'> => ({
  type: 'round.question',
  ts: 0,
  data: {
    roundId: 'r30000',
    category: '지리',
    text: '호주의 수도는?',
    choices: ['시드니', '캔버라', '멜버른', '퍼스'],
    answerWindowMs: 10_000,
    elapsedMs: 0,
    resumed: false,
    alreadyAnswered: null,
    ...over,
  },
});

const ack = (accepted: boolean, roundId = 'r30000'): ServerMessageOf<'answer.ack'> => ({
  type: 'answer.ack',
  ts: 0,
  data: { roundId, choiceIndex: 1, accepted, reason: accepted ? null : 'late' },
});

const result = (roundId = 'r30000'): ServerMessageOf<'round.result'> => ({
  type: 'round.result',
  ts: 0,
  data: {
    roundId,
    correctIndex: 1,
    explanation: null,
    my: { status: 'correct', choiceIndex: 1, clientElapsedMs: 1234, score: 100, rank: 1, combo: 3, awayStreak: 0 },
    participants: 3,
    correctCount: 2,
    msUntilNextQuestion: 19_000,
  },
});

const run = (actions: Parameters<typeof roundReducer>[1][], from: RoundState = initialRoundState) =>
  actions.reduce(roundReducer, from);

describe('roundReducer', () => {
  it('정상 회차: 대기 → 문제 → 답 → ack → 결과 → 대기', () => {
    let s = run([server(wait(5_000), 100)]);
    expect(s).toMatchObject({ phase: 'wait', deadline: 5_100, lastResult: null });

    s = roundReducer(s, server(question(), 5_100));
    expect(s).toMatchObject({ phase: 'quiz', roundId: 'r30000', category: '지리', answer: null, receivedAt: 5_100 });

    s = roundReducer(s, { kind: 'answered', choiceIndex: 1, clientElapsedMs: 1234 });
    expect(s).toMatchObject({ answer: { choiceIndex: 1, clientElapsedMs: 1234, status: 'sending' } });

    s = roundReducer(s, server(ack(true)));
    expect(s).toMatchObject({ answer: { status: 'accepted' } });

    s = roundReducer(s, server(result(), 16_100));
    expect(s).toMatchObject({ phase: 'result', text: '호주의 수도는?', deadline: 35_100 });

    s = roundReducer(s, server(wait(9_000), 26_100));
    expect(s.phase).toBe('wait');
    if (s.phase === 'wait') expect(s.lastResult?.my.rank).toBe(1);
  });

  it('한 번 고른 답은 바뀌지 않음', () => {
    const s = run([
      server(question()),
      { kind: 'answered', choiceIndex: 1, clientElapsedMs: 1000 },
      { kind: 'answered', choiceIndex: 2, clientElapsedMs: 2000 },
    ]);
    expect(s).toMatchObject({ answer: { choiceIndex: 1, clientElapsedMs: 1000 } });
  });

  it('문제 단계가 아니면 답을 무시', () => {
    const s = run([server(wait(3_000)), { kind: 'answered', choiceIndex: 0, clientElapsedMs: 500 }]);
    expect(s.phase).toBe('wait');
  });

  it('중간 접속: 대기 메시지부터 받으면 대기 화면', () => {
    const s = run([server(wait(18_000), 0)]);
    expect(s).toMatchObject({ phase: 'wait', deadline: 18_000 });
  });

  it('재접속: 같은 문제를 받으면 타이머를 처음 보낸 시각부터 이어서 셈', () => {
    const s = run([server(question({ resumed: true, elapsedMs: 5_500 }), 20_000)]);
    if (s.phase !== 'quiz') throw new Error('quiz 아님');
    expect(questionShownAt(s, 20_016)).toBe(14_500);
  });

  it('새 문제는 첫 프레임 시각부터 셈', () => {
    const s = run([server(question(), 20_000)]);
    if (s.phase !== 'quiz') throw new Error('quiz 아님');
    expect(questionShownAt(s, 20_016)).toBe(20_016);
  });

  it('백그라운드에서 받은 새 문제는 돌아온 순간이 아니라 받은 순간부터 셈', () => {
    const s = roundReducer(initialRoundState, { ...server(question(), 20_000), inBackground: true });
    if (s.phase !== 'quiz') throw new Error('quiz 아님');
    expect(questionShownAt(s, 28_000)).toBe(20_000);
  });

  it('이미 답하고 나갔다 돌아오면 잠긴 상태로 복원', () => {
    const s = run([server(question({ resumed: true, elapsedMs: 4_000, alreadyAnswered: { choiceIndex: 2 } }))]);
    expect(s).toMatchObject({ answer: { choiceIndex: 2, clientElapsedMs: null, status: 'accepted' } });
  });

  it('재접속으로 같은 문제를 다시 받아도 내가 누른 답은 유지', () => {
    const s = run([
      server(question()),
      { kind: 'answered', choiceIndex: 3, clientElapsedMs: 900 },
      server(question({ resumed: true, elapsedMs: 3_000 })),
    ]);
    expect(s).toMatchObject({ answer: { choiceIndex: 3, clientElapsedMs: 900 } });
  });

  it('다른 회차의 ack는 무시', () => {
    const s = run([server(question()), { kind: 'answered', choiceIndex: 1, clientElapsedMs: 800 }, server(ack(false, 'r0'))]);
    expect(s).toMatchObject({ answer: { status: 'sending' } });
  });

  it('다른 보기에 대한 ack(중복 전송 거절)는 내 답 상태를 바꾸지 않음', () => {
    const s = run([
      server(question()),
      { kind: 'answered', choiceIndex: 1, clientElapsedMs: 800 },
      server({ type: 'answer.ack', ts: 0, data: { roundId: 'r30000', choiceIndex: 2, accepted: false, reason: 'duplicate' } }),
    ]);
    expect(s).toMatchObject({ answer: { choiceIndex: 1, status: 'sending' } });
  });

  it('재전송한 답이 duplicate로 와도 거절로 표시하지 않음', () => {
    const s = run([
      server(question()),
      { kind: 'answered', choiceIndex: 1, clientElapsedMs: 800 },
      server({ type: 'answer.ack', ts: 0, data: { roundId: 'r30000', choiceIndex: 1, accepted: false, reason: 'duplicate' } }),
    ]);
    expect(s).toMatchObject({ answer: { status: 'sending' } });
  });

  it('재접속 시 서버가 이미 받은 답이 있으면 서버 기준으로 확정', () => {
    const s = run([
      server(question()),
      { kind: 'answered', choiceIndex: 1, clientElapsedMs: 800 },
      server(question({ resumed: true, elapsedMs: 3_000, alreadyAnswered: { choiceIndex: 1 } })),
    ]);
    expect(s).toMatchObject({ answer: { choiceIndex: 1, clientElapsedMs: 800, status: 'accepted' } });
  });

  it('문제를 못 받고 결과만 오면 문제 텍스트 없이 결과 표시', () => {
    const s = run([server(wait(1_000)), server(result())]);
    expect(s).toMatchObject({ phase: 'result', text: null, choices: null });
  });
});
