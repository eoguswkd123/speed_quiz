/**
 * REST 형식 (닉네임·랭킹 탭·설정 등 실시간이 아닌 것).
 * 게임 진행(문제·답·결과)은 WebSocket만 사용.
 */
import { z } from 'zod';

import { RankingEntrySchema } from './messages';

/** 기획안 3.3 연령대 (만 14세 미만은 이용 불가) */
export const AgeBandSchema = z.enum(['under14', '14to18', '19to39', '40plus']);
export type AgeBand = z.infer<typeof AgeBandSchema>;

export const UserStatusSchema = z.enum(['active', 'withdrawal_pending', 'suspended']);
export type UserStatus = z.infer<typeof UserStatusSchema>;

/** 화면 표시용 이름 (앱·관리 웹 공용). 값 목록 자체는 DB enum과 위 스키마가 기준 */
export const AGE_BAND_LABEL: Record<AgeBand, string> = {
  under14: '만 14세 미만',
  '14to18': '만 14~18세',
  '19to39': '만 19~39세',
  '40plus': '만 40세 이상',
};

export const USER_STATUS_LABEL: Record<UserStatus, string> = {
  active: '정상',
  withdrawal_pending: '탈퇴 유예',
  suspended: '이용 정지',
};

export const MeSchema = z.object({
  id: z.string(),
  nickname: z.string().nullable(),
  onboarded: z.boolean(),
  status: UserStatusSchema,
});
export type Me = z.infer<typeof MeSchema>;

/** POST /auth/play-games — 앱이 Play 게임즈에서 받은 서버용 인증 코드 */
export const PlayGamesAuthRequestSchema = z.object({
  serverAuthCode: z.string(),
  installReferrer: z.string().nullable(),
});

/** POST /auth/dev — 개발용 가짜 로그인 (mock-server만) */
export const DevAuthRequestSchema = z.object({
  deviceName: z.string(),
  installReferrer: z.string().nullable(),
});

export const AuthResponseSchema = z.object({ token: z.string(), me: MeSchema });
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

/**
 * 닉네임 글자 규칙: 완성된 한글·영문·숫자 2~10자. 공백·특수문자·자모(ㅅㅂ)로 금칙어를 피하지 못하게 함.
 * 자모가 분리된 한글(NFD)은 합친 뒤 길이를 셈 — DB CHECK와 같은 기준. 금칙어는 서버가 확인.
 */
export const NicknameSchema = z.string().normalize('NFC').trim().min(2).max(10).regex(/^[가-힣a-zA-Z0-9]+$/);

/** PUT /me/nickname — 닉네임 변경 */
export const NicknameRequestSchema = z.object({ nickname: NicknameSchema });
export type NicknameRequest = z.infer<typeof NicknameRequestSchema>;

/** PUT /me/profile — 처음 설정 */
export const ProfileRequestSchema = z.object({
  nickname: NicknameSchema,
  ageBand: AgeBandSchema,
  agreedToTerms: z.literal(true),
});
export type ProfileRequest = z.infer<typeof ProfileRequestSchema>;

export const RankingTypeSchema = z.enum(['hourly', 'daily', 'combo']);
export type RankingType = z.infer<typeof RankingTypeSchema>;

/** GET /rankings/:type?period=current|previous */
export const RankingResponseSchema = z.object({
  type: RankingTypeSchema,
  period: z.enum(['current', 'previous']),
  entries: z.array(RankingEntrySchema),
  me: RankingEntrySchema.nullable(),
  participants: z.number().int().nonnegative(),
});
export type RankingResponse = z.infer<typeof RankingResponseSchema>;

/** 문제 신고 사유 (기획안 2.4). 값은 DB enum report_reason과 같음 */
export const ReportReasonSchema = z.enum(['error', 'inappropriate']);
export type ReportReason = z.infer<typeof ReportReasonSchema>;

export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  error: '문제·정답 오류',
  inappropriate: '부적절한 내용',
};

/** POST /reports — 결과 화면의 문제 신고. 같은 문제를 다시 신고해도 1건 */
export const ReportRequestSchema = z.object({ roundId: z.string().max(64), reason: ReportReasonSchema });
export type ReportRequest = z.infer<typeof ReportRequestSchema>;

/** 문의와 답변의 최대 글자 수 */
export const INQUIRY_MAX = 1_000;
/** POST /inquiries — 문의 (기획안 8.4). 답변은 GET /notices로 받음 */
export const InquiryRequestSchema = z.object({ body: z.string().trim().min(1).max(INQUIRY_MAX), appVersion: z.string().max(50) });
export type InquiryRequest = z.infer<typeof InquiryRequestSchema>;

/** GET /notices — 공지, 본인의 제재, 문의 답변. 최근 것부터 (기획안 9.1) */
export const NoticeItemSchema = z.object({
  id: z.string(),
  /** 공지 / 본인의 제재 / 본인 문의의 답변 */
  kind: z.enum(['notice', 'sanction', 'reply']),
  title: z.string(),
  body: z.string(),
  createdAt: z.string(),
});
export type NoticeItem = z.infer<typeof NoticeItemSchema>;
export const NoticesResponseSchema = z.object({ items: z.array(NoticeItemSchema) });

/** 돌려줄 내용이 없는 요청(POST /reports, /inquiries, /me/under14)의 응답 */
export const OkResponseSchema = z.object({ ok: z.literal(true) });

export const ApiErrorSchema = z.object({
  error: z.enum(['unauthorized', 'bad_request', 'under14', 'nickname_taken', 'nickname_blocked', 'not_found', 'forbidden', 'rate_limited']),
  message: z.string(),
});
