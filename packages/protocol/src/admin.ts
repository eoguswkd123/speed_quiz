/** 관리 웹 ↔ 관리 API 형식. 앱에는 필요 없어 index.ts에서 내보내지 않음 → '@speed-quiz/protocol/src/admin'으로 가져올 것 */
import { z } from 'zod';

import { NoticeItemSchema } from './rest';

export const AdminQuestionSchema = z.object({
  id: z.string(),
  category: z.string(),
  difficulty: z.number(),
  text: z.string(),
  choices: z.array(z.string()).length(4),
  /** 1~4 */
  answerNo: z.number(),
  explanation: z.string().nullable(),
  aiReason: z.string().nullable(),
  rejectReason: z.string().nullable(),
});
export type AdminQuestion = z.infer<typeof AdminQuestionSchema>;

/** 목록 탭에 나오는 문제 */
export const ListedQuestionSchema = AdminQuestionSchema.extend({
  reviewedAt: z.string().nullable(),
  servedCount: z.number(),
  answerCount: z.number(),
  correctCount: z.number(),
  /** 출제가 멈췄는지와 그 이유 */
  paused: z.boolean(),
  pauseReason: z.string().nullable(),
  /** 아직 확인하지 않은 신고 수 */
  reports: z.object({ error: z.number(), inappropriate: z.number() }),
});
export type ListedQuestion = z.infer<typeof ListedQuestionSchema>;
export const ListedQuestionsSchema = z.object({ questions: z.array(ListedQuestionSchema) });

/** 고칠 수 있는 내용. 글자 수·초성 같은 규칙은 등록할 때와 똑같이 서버가 검사 */
export type QuestionDraft = Omit<AdminQuestion, 'id' | 'rejectReason'>;

export const CategoryCountSchema = z.object({
  code: z.string(),
  name: z.string(),
  pending: z.number(),
  approved: z.number(),
  rejected: z.number(),
});
export type CategoryCount = z.infer<typeof CategoryCountSchema>;

export const QuestionListSchema = z.object({ questions: z.array(AdminQuestionSchema) });
export const CountsSchema = z.object({ categories: z.array(CategoryCountSchema) });
export const OkSchema = z.object({ ok: z.literal(true) });
export const PlanResultSchema = z.object({ rounds: z.number() });

/** 사유가 없으면 승인, 있으면 탈락 */
export const ReviewRequestSchema = z.object({ rejectReason: z.string().trim().min(1).max(200).nullable() });

/** 신고된 문제 처리. keep: 문제없음 / review: 검수로 보내기 / void: 삭제. review와 void는 오늘 점수를 취소 */
export const ResolveRequestSchema = z.object({ type: z.enum(['keep', 'review', 'void']) });
export type ResolveRequest = z.infer<typeof ResolveRequestSchema>;
/** 점수를 취소한 회차 수 */
export const ResolveResultSchema = z.object({ voided: z.number() });

/** 공지. 모든 사용자의 알림 화면에 보임 */
export const NOTICE_TITLE_MAX = 50;
export const NOTICE_BODY_MAX = 1_000;
export const NoticeRequestSchema = z.object({
  title: z.string().trim().min(1).max(NOTICE_TITLE_MAX),
  body: z.string().trim().min(1).max(NOTICE_BODY_MAX),
});
export type NoticeRequest = z.infer<typeof NoticeRequestSchema>;
export const AdminNoticesSchema = z.object({ notices: z.array(NoticeItemSchema) });

export const ImportRequestSchema = z.object({
  fileName: z.string().min(1).max(200),
  data: z.unknown(),
  /** true면 검사만 */
  dryRun: z.boolean(),
});
export const ImportResultSchema = z.object({
  added: z.number(),
  problems: z.array(z.object({ no: z.number(), text: z.string(), reasons: z.array(z.string()) })),
});
export type ImportResult = z.infer<typeof ImportResultSchema>;
