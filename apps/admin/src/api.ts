/** 관리 API 호출 + 응답 형식 검증 */
import {
  AdminInquiriesSchema,
  AdminNoticesSchema,
  AdminUserDetailSchema,
  AdminUsersSchema,
  CountsSchema,
  ImportResultSchema,
  InquiryCountSchema,
  ListedQuestionsSchema,
  NicknameChangeResultSchema,
  OkSchema,
  QuestionListSchema,
  ResolveResultSchema,
  type InquiryKind,
  type NoticeRequest,
  type QuestionDraft,
  type ResolveRequest,
  type SanctionRequest,
  type UserKind,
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
  setCategory: (code: string, isActive: boolean) => call(OkSchema, 'PUT', `/categories/${code}`, { isActive }),
  pending: async (category: string) =>
    (await call(QuestionListSchema, 'GET', `/questions/pending${category ? `?category=${category}` : ''}`)).questions,
  list: async (kind: 'approved' | 'reported' | 'rejected') => (await call(ListedQuestionsSchema, 'GET', `/questions/${kind}`)).questions,
  save: async (id: string, draft: QuestionDraft) => (await call(QuestionListSchema, 'PUT', `/questions/${id}`, draft)).questions[0]!,
  review: (id: string, rejectReason: string | null) => call(OkSchema, 'POST', `/questions/${id}/review`, { rejectReason }),
  reject: (id: string, reason: string) => call(OkSchema, 'POST', `/questions/${id}/reject`, { reason }),
  undo: (id: string) => call(OkSchema, 'POST', `/questions/${id}/undo`),
  resolve: async (id: string, request: ResolveRequest) => (await call(ResolveResultSchema, 'POST', `/questions/${id}/resolve`, request)).voided,
  import: (fileName: string, data: unknown, dryRun: boolean) =>
    call(ImportResultSchema, 'POST', '/questions/import', { fileName, data, dryRun }),
  /** 닉네임을 넘기면 고른 목록 안에서 찾음 */
  users: (kind: UserKind, nickname: string, page: number) =>
    call(AdminUsersSchema, 'GET', `/users?${new URLSearchParams({ kind, page: String(page), ...(nickname ? { nickname } : {}) })}`),
  user: (id: string, suspiciousOnly: boolean) => call(AdminUserDetailSchema, 'GET', `/users/${id}${suspiciousOnly ? '?suspicious=1' : ''}`),
  sanction: (id: string, request: SanctionRequest) => call(OkSchema, 'POST', `/users/${id}/sanction`, request),
  replaceNickname: async (id: string, reason: string) =>
    (await call(NicknameChangeResultSchema, 'POST', `/users/${id}/nickname`, { reason })).nickname,
  setOperator: (id: string, isOperator: boolean) => call(OkSchema, 'POST', `/users/${id}/operator`, { isOperator }),
  cancelSanction: (id: string, sanctionId: string) => call(OkSchema, 'POST', `/users/${id}/cancel`, { sanctionId }),
  /** 7일 유예 뒤 삭제. 그동안 앱에서 취소할 수 있음 */
  withdraw: (id: string) => call(OkSchema, 'POST', `/users/${id}/withdraw`),
  /** 유예 없이 바로 삭제 */
  purge: (id: string, nickname: string) => call(OkSchema, 'POST', `/users/${id}/purge`, { nickname }),
  waitingInquiries: async () => (await call(InquiryCountSchema, 'GET', '/inquiries/waiting')).waiting,
  inquiries: async (kind: InquiryKind) => (await call(AdminInquiriesSchema, 'GET', `/inquiries?kind=${kind}`)).inquiries,
  /** reply가 null이면 답변 없이 끝냄. resolvedAt은 화면에서 본 처리 시각 */
  replyInquiry: (id: string, reply: string | null, resolvedAt: string | null) => call(OkSchema, 'POST', `/inquiries/${id}`, { reply, resolvedAt }),
  notices: async () => (await call(AdminNoticesSchema, 'GET', '/notices')).notices,
  addNotice: (notice: NoticeRequest) => call(OkSchema, 'POST', '/notices', notice),
  deleteNotice: (id: string) => call(OkSchema, 'DELETE', `/notices/${id}`),
};

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
