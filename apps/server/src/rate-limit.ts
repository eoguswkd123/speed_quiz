/**
 * 요청 횟수 제한. 서버 한 대 기준으로 메모리에서 셈 (재시작하면 0부터).
 * IP 주소는 여기 메모리에서만 쓰고 DB·로그에 남기지 않음 (처리방침의 수집 항목이 아님).
 */
import type { IncomingMessage } from 'node:http';

export interface Limit {
  /** 한꺼번에 쓸 수 있는 횟수 */
  count: number;
  /** 다 쓴 뒤 전부 다시 차는 시간 (ms). 그동안 조금씩 참 */
  perMs: number;
}

const MIN = 60_000;
/** 통신사·학교는 여러 사람이 IP 하나를 함께 쓰므로 IP 제한은 넉넉하게, 사용자별 제한은 좁게 */
export const RATE_LIMITS = {
  /** IP별 전체 요청과 게임 접속 */
  ip: { count: 600, perMs: MIN },
  /** IP별 로그인 */
  login: { count: 30, perMs: MIN },
  /** 사용자별 전체 요청과 게임 접속 (앱은 보통 1분에 10번 이하) */
  user: { count: 120, perMs: MIN },
  /** 사용자별 닉네임 정하기·변경 (거절된 것도 셈) */
  nickname: { count: 10, perMs: 10 * MIN },
  /** 사용자별 문제 신고 */
  report: { count: 10, perMs: 10 * MIN },
  /** 사용자별 문의. 운영자가 하나씩 읽으므로 하루 기준으로 좁게 */
  inquiry: { count: 10, perMs: 24 * 60 * MIN },
  /** 연결별 게임 메시지 (앱은 보통 30초에 2~3개) */
  message: { count: 20, perMs: 10_000 },
} satisfies Record<string, Limit>;
export type RateLimits = Record<keyof typeof RATE_LIMITS, Limit>;

/** 대상(IP·사용자)마다 사용량을 셈. 사용량은 "다시 0이 될 때까지 남은 ms"로 저장 */
export class RateLimiter {
  private readonly used = new Map<string, { ms: number; at: number }>();
  private sweptAt: number;

  constructor(
    private readonly limit: Limit,
    private readonly clock: () => number = () => performance.now(),
  ) {
    this.sweptAt = clock();
  }

  /** 1회 사용. 괜찮으면 0, 넘었으면 다시 쓸 수 있을 때까지 남은 ms */
  take(key: string): number {
    const now = this.clock();
    this.sweep(now);
    const next = this.usedMs(key, now) + this.limit.perMs / this.limit.count;
    if (next > this.limit.perMs) return Math.ceil(next - this.limit.perMs);
    this.used.set(key, { ms: next, at: now });
    return 0;
  }

  get size(): number {
    return this.used.size;
  }

  private usedMs(key: string, now: number): number {
    const u = this.used.get(key);
    return u ? Math.max(0, u.ms - (now - u.at)) : 0;
  }

  /** 사용량이 0으로 돌아간 대상을 지워 메모리가 계속 늘지 않게 함 */
  private sweep(now: number): void {
    if (now - this.sweptAt < this.limit.perMs) return;
    this.sweptAt = now;
    for (const key of this.used.keys()) if (this.usedMs(key, now) === 0) this.used.delete(key);
  }
}

/**
 * 요청한 쪽의 IP. trustProxy면 프록시가 X-Forwarded-For 맨 뒤에 붙인 값을 씀 (앞쪽은 보낸 사람이 꾸밀 수 있음).
 * IPv6는 한 사람이 주소를 많이 가지므로 앞 64비트로 묶음.
 */
export function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  const forwarded = trustProxy ? req.headers['x-forwarded-for'] : undefined;
  const ip = (String(forwarded ?? '').split(',').at(-1)!.trim() || req.socket.remoteAddress || 'unknown').replace(/^::ffff:(?=\d+\.)/i, '');
  if (!ip.includes(':')) return ip;
  const [head = '', tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(zeros).fill('0'), ...right].slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
}
