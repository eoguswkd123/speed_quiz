/**
 * 게임 WebSocket 연결 하나를 관리. 끊기면 지수 백오프로 자동 재연결, 연결되면 auth 전송.
 * ping은 여기서 바로 pong으로 답함 (서버의 왕복 지연 측정용, 기획안 9.3).
 */
import {
  encodeClient,
  parseServerMessage,
  type ClientMessage,
  type ClientMessageOf,
  type ServerMessage,
} from '@speed-quiz/protocol';

export type SocketStatus = 'idle' | 'connecting' | 'open' | 'closed';

/** 서버가 이 코드로 닫으면 재연결하지 않음 (로그인 만료, 탈퇴 유예) */
const FATAL_CLOSE_CODES = new Set([4001, 4003]);
const MAX_BACKOFF_MS = 8_000;

export class GameSocket {
  private ws: WebSocket | null = null;
  private token: string | null = null;
  private wanted = false;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private messageListeners = new Set<(m: ServerMessage) => void>();
  private statusListeners = new Set<(s: SocketStatus) => void>();
  status: SocketStatus = 'idle';

  constructor(private readonly url: string) {}

  start(token: string): void {
    this.token = token;
    this.wanted = true;
    this.open();
  }

  stop(): void {
    this.wanted = false;
    this.clearRetry();
    this.ws?.close();
    this.ws = null;
    this.setStatus('idle');
  }

  /** 앱이 다시 앞으로 왔을 때: 끊겨 있으면 기다리지 않고 바로 재연결 */
  ensureConnected(): void {
    if (!this.wanted) return;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    this.clearRetry();
    this.retry = 0;
    this.open();
  }

  send<T extends ClientMessage['type']>(type: T, data: ClientMessageOf<T>['data']): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(encodeClient(type, data));
    return true;
  }

  subscribe(fn: (m: ServerMessage) => void): () => void {
    this.messageListeners.add(fn);
    return () => this.messageListeners.delete(fn);
  }

  onStatus(fn: (s: SocketStatus) => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private open(): void {
    if (!this.token) return;
    this.setStatus('connecting');
    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onopen = () => {
      this.retry = 0;
      ws.send(encodeClient('auth', { token: this.token! }));
      this.setStatus('open');
    };
    ws.onmessage = (e) => {
      const msg = parseServerMessage(String(e.data));
      if (!msg) return;
      if (msg.type === 'ping') this.send('pong', { id: msg.data.id });
      for (const fn of this.messageListeners) fn(msg);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return; // 이미 새 연결로 교체됨
      this.ws = null;
      this.setStatus('closed');
      if (FATAL_CLOSE_CODES.has(e.code)) {
        this.wanted = false;
        return;
      }
      this.scheduleReconnect();
    };
    ws.onerror = () => {
      // onclose가 이어서 호출되므로 여기서는 아무것도 하지 않음
    };
  }

  private scheduleReconnect(): void {
    if (!this.wanted) return;
    const delay = Math.min(MAX_BACKOFF_MS, 500 * 2 ** this.retry) + Math.random() * 250;
    this.retry += 1;
    this.retryTimer = setTimeout(() => this.open(), delay);
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private setStatus(s: SocketStatus): void {
    this.status = s;
    for (const fn of this.statusListeners) fn(s);
  }
}
