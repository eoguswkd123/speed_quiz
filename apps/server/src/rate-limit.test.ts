/** 요청 횟수 계산과 IP 구분 */
import type { IncomingMessage } from 'node:http';

import { expect, it } from 'vitest';

import { RateLimiter, clientIp } from './rate-limit';

it('정한 횟수까지 허용하고, 시간이 지나면 조금씩 다시 허용. 대상끼리는 따로 셈', () => {
  let now = 0;
  const limiter = new RateLimiter({ count: 3, perMs: 30_000 }, () => now);
  expect([1, 2, 3].map(() => limiter.take('a'))).toEqual([0, 0, 0]);
  expect(limiter.take('a')).toBe(10_000);
  expect(limiter.take('b')).toBe(0);
  now = 4_000;
  expect(limiter.take('a')).toBe(6_000); // 막힌 요청은 횟수에 더하지 않음
  now = 10_000;
  expect(limiter.take('a')).toBe(0);
  expect(limiter.take('a')).toBe(10_000);
  now = 1_000_000;
  expect([1, 2, 3, 4].map(() => limiter.take('a') === 0)).toEqual([true, true, true, false]);
});

it('다시 다 찬 대상은 메모리에서 지움', () => {
  let now = 0;
  const limiter = new RateLimiter({ count: 3, perMs: 30_000 }, () => now);
  for (let i = 0; i < 1_000; i++) limiter.take(`ip${i}`);
  now = 31_000;
  limiter.take('new');
  expect(limiter.size).toBe(1);
});

const req = (remoteAddress: string, forwarded?: string) =>
  ({ headers: forwarded ? { 'x-forwarded-for': forwarded } : {}, socket: { remoteAddress } }) as unknown as IncomingMessage;

it('IP: 프록시를 믿을 때만 전달된 주소의 맨 뒤를 씀. IPv6는 앞 64비트로 묶음', () => {
  expect(clientIp(req('::ffff:192.168.0.10'), false)).toBe('192.168.0.10');
  expect(clientIp(req('10.0.0.1', '1.1.1.1, 2.2.2.2'), false)).toBe('10.0.0.1');
  expect(clientIp(req('10.0.0.1', '1.1.1.1, 2.2.2.2'), true)).toBe('2.2.2.2');
  expect(clientIp(req('10.0.0.1'), true)).toBe('10.0.0.1');
  expect(clientIp(req('2001:db8:1:2:3:4:5:6'), false)).toBe('2001:db8:1:2');
  expect(clientIp(req('2001:0db8:1:2::9'), false)).toBe('2001:db8:1:2');
  expect(clientIp(req('2001:db8::1'), false)).toBe('2001:db8:0:0');
  expect(clientIp(req('::1'), false)).toBe('0:0:0:0');
});
