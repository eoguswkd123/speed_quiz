/**
 * 게임 WebSocket 연결 하나를 관리. 끊기면 지수 백오프로 자동 재연결, 연결되면 auth 전송.
 * ping은 여기서 바로 pong으로 답함 (서버의 왕복 지연 측정용, 기획안 9.3).
 */
import {
  PROTOCOL_VERSION,
  WS_CLOSE,
  encodeClient,
  parseServerMessage,
  type ClientData,
  type ServerMessage,
} from '@speed-quiz/protocol';

/**
 * idle: 시작 전 / connecting: 연결·인증 중 / open: session.ready 받음
 * closed: 끊김(자동 재연결 대기) / stopped: 재연결하지 않음 (치명 종료, 다른 기기 접속 등)
 */
export type SocketStatus = 'idle' | 'connecting' | 'open' | 'closed' | 'stopped';

/** 서버가 이 코드로 닫으면 재연결하지 않음 */
const FATAL_CLOSE_CODES = new Set<number>([WS_CLOSE.unauthorized, WS_CLOSE.accountBlocked, WS_CLOSE.updateRequired]);
const MAX_BACKOFF_MS = 8_000;
/** 정상 연결에서 메시지 사이 간격은 길어야 약 21초(문제 직후 접속 → 대기 시작) → 이만큼 조용하면 죽은 연결로 보고 다시 연결 */
export const STALE_MS = 25_000;
/** 연결·인증이 이보다 오래 걸리면 다시 시도 */
export const CONNECT_TIMEOUT_MS = 10_000;
const WATCHDOG_INTERVAL_MS = 5_000;

export class GameSocket {
  private ws: WebSocket | null = null;
  private token: string | null = null;
  private wanted = false;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private lastMessageAt = 0;
  private messageListeners = new Set<(m: ServerMessage) => void>();
  private statusListeners = new Set<(s: SocketStatus) => void>();
  private fatalListeners = new Set<(code: number) => void>();
  status: SocketStatus = 'idle';

  constructor(
    private readonly url: string,
    private readonly clock: () => number = Date.now,
  ) {}

  start(token: string): void {
    this.token = token;
    this.wanted = true;
    this.clearRetry();
    this.retry = 0;
    this.startWatchdog();
    this.open();
  }

  /** 연결을 끊고 재연결도 하지 않음. status는 `stopped`(사유 있는 중단) 또는 `idle`(정리) */
  stop(status: 'idle' | 'stopped' = 'idle'): void {
    this.wanted = false;
    this.clearRetry();
    this.stopWatchdog();
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.setStatus(status);
  }

  /** 앱이 다시 앞으로 왔을 때: 끊겨 있거나 죽은 연결이면 기다리지 않고 바로 재연결 */
  ensureConnected(): void {
    if (!this.wanted) return;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN && !this.isStale()) return;
    this.reconnect();
  }

  /** 지금 연결을 버리고 바로 다시 연결 (열려 있어 보여도 응답이 없을 때) */
  reconnect(): void {
    if (!this.wanted) return;
    this.clearRetry();
    this.open();
  }

  send<T extends keyof ClientData>(type: T, data: ClientData[T]): boolean {
    if (this.status !== 'open' || this.ws?.readyState !== WebSocket.OPEN) return false;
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

  /** 서버가 치명 코드로 닫았을 때 (재연결 안 함) */
  onFatal(fn: (code: number) => void): () => void {
    this.fatalListeners.add(fn);
    return () => this.fatalListeners.delete(fn);
  }

  private isStale(): boolean {
    // 연결 중 멈춤, 열렸지만 응답 없음(half-open) 모두 포함
    const limit = this.status === 'open' ? STALE_MS : CONNECT_TIMEOUT_MS;
    return this.ws !== null && this.ws.readyState <= WebSocket.OPEN && this.clock() - this.lastMessageAt > limit;
  }

  private open(): void {
    if (!this.token) return;
    // 이전 연결이 남아 있으면 버림 (onclose/onmessage는 this.ws 비교로 무시됨)
    const prev = this.ws;
    this.ws = null;
    prev?.close();

    this.setStatus('connecting');
    const ws = new WebSocket(this.url);
    this.ws = ws;
    this.lastMessageAt = this.clock();

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.lastMessageAt = this.clock();
      ws.send(encodeClient('auth', { token: this.token!, protocolVersion: PROTOCOL_VERSION }));
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return; // 교체된 옛 연결의 메시지는 버림
      this.lastMessageAt = this.clock();
      const msg = parseServerMessage(String(e.data));
      if (!msg) return;
      if (msg.type === 'session.ready') {
        this.retry = 0; // 인증까지 끝나야 성공 — 받자마자 끊는 서버에 계속 빠르게 재접속하지 않게
        this.setStatus('open');
      }
      if (msg.type === 'ping') this.send('pong', { id: msg.data.id });
      for (const fn of this.messageListeners) fn(msg);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return; // 이미 새 연결로 교체됨
      this.ws = null;
      if (FATAL_CLOSE_CODES.has(e.code)) {
        this.wanted = false;
        this.stopWatchdog();
        this.setStatus('stopped');
        for (const fn of this.fatalListeners) fn(e.code);
        return;
      }
      this.setStatus('closed');
      this.scheduleReconnect();
    };
    ws.onerror = () => {
      // onclose가 이어서 호출되므로 여기서는 아무것도 하지 않음
    };
  }

  private scheduleReconnect(): void {
    if (!this.wanted) return;
    this.clearRetry();
    // 절반은 무작위 → 서버 재시작 때 모든 앱이 같은 순간에 몰리지 않게
    const base = Math.min(MAX_BACKOFF_MS, 500 * 2 ** this.retry);
    const delay = base / 2 + Math.random() * (base / 2);
    this.retry += 1;
    this.retryTimer = setTimeout(() => this.open(), delay);
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private startWatchdog(): void {
    this.stopWatchdog();
    this.watchdog = setInterval(() => {
      if (this.wanted && this.isStale()) this.ensureConnected();
    }, WATCHDOG_INTERVAL_MS);
  }

  private stopWatchdog(): void {
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
  }

  private setStatus(s: SocketStatus): void {
    if (this.status === s) return;
    this.status = s;
    for (const fn of this.statusListeners) fn(s);
  }
}
