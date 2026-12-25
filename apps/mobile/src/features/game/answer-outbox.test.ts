import type { ServerMessage } from '@speed-quiz/protocol';

import { ACK_TIMEOUT_MS, AnswerOutbox } from './answer-outbox';

const answer = { roundId: 'r1', choiceIndex: 1, clientElapsedMs: 900, leftApp: false };
const ack: ServerMessage = {
  type: 'answer.ack',
  ts: 0,
  data: { roundId: 'r1', choiceIndex: 1, accepted: true, reason: null },
};
const question = (roundId = 'r1'): ServerMessage => ({
  type: 'round.question',
  ts: 0,
  data: {
    roundId,
    category: 'c',
    text: 'q',
    choices: ['a', 'b', 'c', 'd'],
    answerWindowMs: 10_000,
    elapsedMs: 3_000,
    resumed: true,
    alreadyAnswered: null,
  },
});

const make = (connected = true) => {
  const socket = { send: jest.fn(() => connected), reconnect: jest.fn() };
  return { socket, outbox: new AnswerOutbox(socket) };
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('AnswerOutbox', () => {
  it('ack를 받으면 다시 연결하지 않음', () => {
    const { socket, outbox } = make();
    outbox.submit(answer);
    outbox.onMessage(ack);
    jest.advanceTimersByTime(ACK_TIMEOUT_MS * 2);
    expect(socket.reconnect).not.toHaveBeenCalled();
  });

  it('ack가 없으면 한 번 다시 연결하고, 같은 문제를 받으면 답을 다시 보냄', () => {
    const { socket, outbox } = make();
    outbox.submit(answer);
    jest.advanceTimersByTime(ACK_TIMEOUT_MS);
    expect(socket.reconnect).toHaveBeenCalledTimes(1);
    outbox.onMessage(question());
    expect(socket.send).toHaveBeenCalledTimes(2);
    expect(socket.send).toHaveBeenLastCalledWith('answer', answer);
    jest.advanceTimersByTime(ACK_TIMEOUT_MS * 5);
    expect(socket.reconnect).toHaveBeenCalledTimes(1);
  });

  it('끊긴 동안 누른 답은 재접속 후 보내고, 다음 문제에는 보내지 않음', () => {
    const { socket, outbox } = make(false);
    outbox.submit(answer);
    jest.advanceTimersByTime(ACK_TIMEOUT_MS);
    expect(socket.reconnect).not.toHaveBeenCalled(); // 이미 끊김 → 소켓이 스스로 재연결 중
    outbox.onMessage(question());
    expect(socket.send).toHaveBeenCalledTimes(2);
    outbox.onMessage(question('r2'));
    outbox.onMessage(question('r2'));
    expect(socket.send).toHaveBeenCalledTimes(2);
  });
});
