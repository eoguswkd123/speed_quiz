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

/** REST 호출 + 응답 형식 검증 (packages/protocol의 zod 스키마) */
export async function api<S extends z.ZodType>(path: string, opts: Options<S>): Promise<z.infer<S>> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        'content-type': 'application/json',
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, 'network', `서버에 연결할 수 없어요 (${API_URL})`);
  }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = json as { error?: string; message?: string } | null;
    throw new ApiError(res.status, err?.error ?? 'unknown', err?.message ?? `요청 실패 (${res.status})`);
  }
  const parsed = opts.schema.safeParse(json);
  if (!parsed.success) throw new ApiError(res.status, 'bad_response', '서버 응답 형식이 맞지 않아요');
  return parsed.data;
}
