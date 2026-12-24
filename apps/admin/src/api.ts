/** 관리 API 호출 + 응답 형식 검증 */
import {
  AdminNoticesSchema,
  CountsSchema,
  ImportResultSchema,
  ListedQuestionsSchema,
  OkSchema,
  PlanResultSchema,
  QuestionListSchema,
  ResolveResultSchema,
  type NoticeRequest,
  type QuestionDraft,
  type ResolveRequest,
} from '@speed-quiz/protocol/src/admin';
import type { z } from 'zod';

async function call<S extends z.ZodType>(schema: S, method: string, path: string, body?: unknown): Promise<z.infer<S>> {
  let res: Response;
  try {
    res = await fetch(`/admin${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    });
  } catch {
    throw new Error('관리 서버에 연결할 수 없습니다. pnpm admin이 켜져 있는지 확인해 주세요');
  }
  const json = (await res.json().catch(() => null)) as { message?: string } | null;
  if (!res.ok) throw new Error(json?.message ?? `관리 API가 응답하지 않습니다 (${res.status}). 터미널을 확인해 주세요`);
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    console.error(parsed.error);
    throw new Error('화면과 관리 서버의 버전이 다릅니다. 터미널에서 pnpm admin을 껐다 켠 뒤 새로고침해 주세요');
  }
  return parsed.data;
}

export const api = {
  counts: async () => (await call(CountsSchema, 'GET', '/counts')).categories,
  pending: async (category: string) =>
    (await call(QuestionListSchema, 'GET', `/questions/pending${category ? `?category=${category}` : ''}`)).questions,
  list: async (kind: 'approved' | 'reported' | 'rejected') => (await call(ListedQuestionsSchema, 'GET', `/questions/${kind}`)).questions,
  save: async (id: string, draft: QuestionDraft) => (await call(QuestionListSchema, 'PUT', `/questions/${id}`, draft)).questions[0]!,
  review: (id: string, rejectReason: string | null) => call(OkSchema, 'POST', `/questions/${id}/review`, { rejectReason }),
  undo: (id: string) => call(OkSchema, 'POST', `/questions/${id}/undo`),
  resolve: async (id: string, request: ResolveRequest) => (await call(ResolveResultSchema, 'POST', `/questions/${id}/resolve`, request)).voided,
  import: (fileName: string, data: unknown, dryRun: boolean) =>
    call(ImportResultSchema, 'POST', '/questions/import', { fileName, data, dryRun }),
  notices: async () => (await call(AdminNoticesSchema, 'GET', '/notices')).notices,
  addNotice: (notice: NoticeRequest) => call(OkSchema, 'POST', '/notices', notice),
  deleteNotice: (id: string) => call(OkSchema, 'DELETE', `/notices/${id}`),
  plan: async () => (await call(PlanResultSchema, 'POST', '/plan')).rounds,
};

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
