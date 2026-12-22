import { encodeServer } from '@speed-quiz/protocol';

import { CONNECT_TIMEOUT_MS, GameSocket, STALE_MS, type SocketStatus } from './game-socket';

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readyState = FakeWebSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
  }
  send(raw: string) {
    this.sent.push(raw);
  }
  close() {
    this.readyState = FakeWebSocket.CLOSED;
  }
  // ---- 테스트 조작 ----
  serverOpen() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }
  serverSend(raw: string) {
    this.onmessage?.({ data: raw });
  }
  serverClose(code: number) {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.({ code });
  }
}

const ready = encodeServer('session.ready', { userId: 'u1', nickname: 'n', protocolVersion: 1 });
const sentTypes = (ws: FakeWebSocket) => ws.sent.map((s) => (JSON.parse(s) as { type: string }).type);

let clock = 0;
const realWebSocket = globalThis.WebSocket;

beforeEach(() => {
  jest.useFakeTimers();
  FakeWebSocket.instances = [];
  clock = 0;
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeWebSocket;
});
afterEach(() => {
  jest.useRealTimers();
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = realWebSocket;
});

const make = () => {
  const s = new GameSocket('ws://test/ws', () => clock);
  const statuses: SocketStatus[] = [];
  s.onStatus((x) => statuses.push(x));
  return { s, statuses };
};

describe('GameSocket', () => {
  it('auth 전송 후 session.ready를 받아야 open', () => {
    const { s, statuses } = make();
    s.start('tok');
    const ws = FakeWebSocket.instances[0];
    ws.serverOpen();
    expect(sentTypes(ws)).toEqual(['auth']);
    expect(s.status).toBe('connecting');
    expect(s.send('pong', { id: 1 })).toBe(false); // 인증 전에는 보내지 않음
    ws.serverSend(ready);
    expect(statuses).toEqual(['connecting', 'open']);
  });

  it('ping에 바로 pong', () => {
    const { s } = make();
    s.start('tok');
    const ws = FakeWebSocket.instances[0];
    ws.serverOpen();
    ws.serverSend(ready);
    ws.serverSend(encodeServer('ping', { id: 7 }));
    expect(sentTypes(ws)).toEqual(['auth', 'pong']);
  });

  it('일반 끊김은 백오프 후 재연결', () => {
    const { s } = make();
    s.start('tok');
    FakeWebSocket.instances[0].serverOpen();
    FakeWebSocket.instances[0].serverClose(1006);
    expect(s.status).toBe('closed');
    jest.advanceTimersByTime(1_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('치명 코드(4001/4003)면 재연결하지 않고 onFatal 호출', () => {
    const { s } = make();
    const fatal = jest.fn();
    s.onFatal(fatal);
    s.start('tok');
    FakeWebSocket.instances[0].serverOpen();
    FakeWebSocket.instances[0].serverClose(4003);
    expect(s.status).toBe('stopped');
    expect(fatal).toHaveBeenCalledWith(4003);
    jest.advanceTimersByTime(60_000);
    s.ensureConnected();
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('교체된 옛 연결의 메시지는 무시', () => {
    const { s } = make();
    const seen = jest.fn();
    s.subscribe(seen);
    s.start('tok');
    const old = FakeWebSocket.instances[0];
    old.serverOpen();
    old.serverSend(ready);
    old.readyState = FakeWebSocket.CLOSING;
    s.ensureConnected(); // 새 연결로 교체
    expect(FakeWebSocket.instances).toHaveLength(2);
    old.serverSend(encodeServer('error', { code: 'replaced', message: 'x' }));
    expect(seen).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }));
  });

  it('오래 아무 메시지도 없으면(half-open) 워치독이 다시 연결', () => {
    const { s } = make();
    s.start('tok');
    const ws = FakeWebSocket.instances[0];
    ws.serverOpen();
    ws.serverSend(ready);
    clock = STALE_MS + 1;
    jest.advanceTimersByTime(5_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('연결·인증이 오래 멈춰 있으면 다시 시도', () => {
    const { s } = make();
    s.start('tok');
    clock = CONNECT_TIMEOUT_MS + 1;
    jest.advanceTimersByTime(5_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('인증 시간 초과(4008)는 다시 연결, 업데이트 필요(4010)는 멈춤', () => {
    const { s } = make();
    s.start('tok');
    FakeWebSocket.instances[0].serverOpen();
    FakeWebSocket.instances[0].serverClose(4008);
    jest.advanceTimersByTime(1_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    FakeWebSocket.instances[1].serverOpen();
    FakeWebSocket.instances[1].serverClose(4010);
    expect(s.status).toBe('stopped');
  });

  it('받자마자 끊는 서버에는 재접속 간격이 늘어남', () => {
    const { s } = make();
    s.start('tok');
    for (let t = 0; t < 60_000; t += 50) {
      const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
      if (ws.readyState === FakeWebSocket.CONNECTING) {
        ws.serverOpen();
        ws.serverClose(1006);
      }
      jest.advanceTimersByTime(50);
      clock += 50;
    }
    expect(FakeWebSocket.instances.length).toBeLessThan(25); // 고치기 전 약 95번
  });

  it('stop 후에는 재연결하지 않음', () => {
    const { s } = make();
    s.start('tok');
    FakeWebSocket.instances[0].serverOpen();
    s.stop('stopped');
    expect(s.status).toBe('stopped');
    clock = STALE_MS * 2;
    jest.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});
