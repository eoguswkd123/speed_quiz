/** 관리 웹 ↔ 관리 API 형식. 앱에는 필요 없어 index.ts에서 내보내지 않음 → '@speed-quiz/protocol/src/admin'으로 가져올 것 */
import { z } from 'zod';

import { NoticeItemSchema, UserStatusSchema } from './rest';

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
  /** 게임에 나오는지 */
  isActive: z.boolean(),
  pending: z.number(),
  approved: z.number(),
  rejected: z.number(),
});
export type CategoryCount = z.infer<typeof CategoryCountSchema>;

export const QuestionListSchema = z.object({ questions: z.array(AdminQuestionSchema) });
export const CountsSchema = z.object({ categories: z.array(CategoryCountSchema) });
export const OkSchema = z.object({ ok: z.literal(true) });
export const CategoryRequestSchema = z.object({ isActive: z.boolean() });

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

/** 사용자 목록 한 줄. 답안 통계는 최근 7일 */
export const AdminUserSchema = z.object({
  id: z.string(),
  nickname: z.string(),
  status: UserStatusSchema,
  /** 정지 상태인데 null이면 기한 없는 정지 */
  suspendedUntil: z.string().nullable(),
  isOperator: z.boolean(),
  createdAt: z.string(),
  lastSeenAt: z.string().nullable(),
  answers: z.number(),
  suspicious: z.number(),
  /** % */
  correctRate: z.number().nullable(),
  /** 답안 시간 중간값 */
  medianMs: z.number().nullable(),
  /** 취소하지 않은 경고·정지 수 */
  sanctionCount: z.number(),
});
export type AdminUser = z.infer<typeof AdminUserSchema>;
/** 고를 수 있는 목록: 의심 기록 있음 / 이용 정지 중 / 전체 */
export const UserKindSchema = z.enum(['suspects', 'suspended', 'all']);
export type UserKind = z.infer<typeof UserKindSchema>;
/** 한 페이지에 보여 주는 사용자 수 */
export const USER_PAGE_SIZE = 100;
export const AdminUsersSchema = z.object({
  users: z.array(AdminUserSchema),
  /** 고른 목록이나 검색에 맞는 사용자 수 */
  total: z.number(),
  /** 닉네임이 있는 전체 사용자 수 */
  allUsers: z.number(),
});
export type AdminUsers = z.infer<typeof AdminUsersSchema>;

export const AdminSanctionSchema = z.object({
  id: z.string(),
  type: z.enum(['nickname_change', 'warning', 'suspension']),
  reason: z.string(),
  previousNickname: z.string().nullable(),
  endsAt: z.string().nullable(),
  /** 그날 점수도 취소했는지 */
  scoresVoided: z.boolean(),
  canceledAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminSanction = z.infer<typeof AdminSanctionSchema>;
export const AdminUserDetailSchema = z.object({
  user: AdminUserSchema,
  answers: z.array(
    z.object({
      id: z.string(),
      startsAt: z.string(),
      text: z.string(),
      status: z.enum(['correct', 'wrong', 'invalid', 'away_void']),
      clientElapsedMs: z.number().nullable(),
      serverElapsedMs: z.number(),
      isSuspicious: z.boolean(),
    }),
  ),
  /** 최근 것부터 */
  sanctions: z.array(AdminSanctionSchema),
});
export type AdminUserDetail = z.infer<typeof AdminUserDetailSchema>;

/** 사유는 사용자에게 그대로 보임 */
export const SANCTION_REASON_MAX = 200;
const SanctionReasonSchema = z.string().trim().min(1).max(SANCTION_REASON_MAX);
/** days가 null이면 경고 */
export const SanctionRequestSchema = z.object({
  days: z.union([z.literal(7), z.literal(30)]).nullable(),
  reason: SanctionReasonSchema,
  voidScores: z.boolean(),
});
export type SanctionRequest = z.infer<typeof SanctionRequestSchema>;
export const NicknameChangeRequestSchema = z.object({ reason: SanctionReasonSchema });
export const NicknameChangeResultSchema = z.object({ nickname: z.string() });
export const OperatorRequestSchema = z.object({ isOperator: z.boolean() });
/** 화면에서 본 제재. 그사이 새 제재가 생겼으면 취소하지 않음 */
export const CancelSanctionRequestSchema = z.object({ sanctionId: z.string() });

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
