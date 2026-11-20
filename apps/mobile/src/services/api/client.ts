import type { z } from 'zod';

import { API_URL } from '../config';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface Options<S extends z.ZodType> {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  token?: string | null;
  schema: S;
}

const TIMEOUT_MS = 10_000;

let onUnauthorized: (() => void) | null = null;
/** 토큰을 붙인 요청이 401이면 호출 (세션 스토어가 로그아웃 처리를 등록) */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorized = fn;
}

/** REST 호출 + 응답 형식 검증 (packages/protocol의 zod 스키마) */
export async function api<S extends z.ZodType>(path: string, opts: Options<S>): Promise<z.infer<S>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        'content-type': 'application/json',
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: controller.signal,
    });
  } catch {
    if (controller.signal.aborted) throw new ApiError(0, 'timeout', '서버 응답이 너무 늦어요. 잠시 후 다시 시도해 주세요');
    throw new ApiError(0, 'network', `서버에 연결할 수 없어요 (${API_URL})`);
  } finally {
    clearTimeout(timer);
  }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && opts.token) onUnauthorized?.();
    const err = json as { error?: string; message?: string } | null;
    throw new ApiError(res.status, err?.error ?? 'unknown', err?.message ?? `요청 실패 (${res.status})`);
  }
  const parsed = opts.schema.safeParse(json);
  if (!parsed.success) throw new ApiError(res.status, 'bad_response', '서버 응답 형식이 맞지 않아요');
  return parsed.data;
}

/** 화면에 보여 줄 오류 문구 */
export function errorMessage(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  return String(e);
}
