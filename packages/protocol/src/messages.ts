/**
 * 서버 ↔ 앱 WebSocket 메시지 (아키텍처 설계 3단계 초안).
 * 봉투: { type, ts, data } — ts는 보낸 쪽의 epoch ms (디버깅용, 판정에 쓰지 않음).
 * 받는 쪽은 항상 parse*Message로 검증한다.
 */
import { z } from 'zod';

import { CHOICE_COUNT } from './constants';

// ---------- 공통 ----------

export const RankingEntrySchema = z.object({
  rank: z.number().int().positive(),
  nickname: z.string(),
  /** 시간별·일일: 점수, 최고 콤보: 콤보 수 */
  value: z.number().int().nonnegative(),
  /** 동점 처리용 답안 시간 합 (ms) */
  timeSumMs: z.number().int().nonnegative(),
});
export type RankingEntry = z.infer<typeof RankingEntrySchema>;

export const ResultStatusSchema = z.enum([
  'correct',
  'wrong',
  'no_answer',
  /** 검증 실패 (너무 짧음·시간 불일치) */
  'invalid',
  /** 이탈 후 답안 3번째 이후 — 인정 안 함 (아키텍처 2.4) */
  'away_void',
]);
export type ResultStatus = z.infer<typeof ResultStatusSchema>;

const envelope = <T extends string, D extends z.ZodType>(type: T, data: D) =>
  z.object({ type: z.literal(type), ts: z.number(), data });

// ---------- 서버 → 앱 ----------

export const SessionReadySchema = envelope(
  'session.ready',
  z.object({
    userId: z.string(),
    nickname: z.string().nullable(),
    protocolVersion: z.number().int(),
  }),
);

export const RoundWaitSchema = envelope(
  'round.wait',
  z.object({
    nextRoundId: z.string(),
    /** 다음 문제까지 남은 ms (서버 기준). 앱은 받은 순간부터 카운트다운만 그림 */
    msUntilQuestion: z.number().int().nonnegative(),
    hourlyTop: z.array(RankingEntrySchema),
    hourlyParticipants: z.number().int().nonnegative(),
  }),
);

export const RoundQuestionSchema = envelope(
  'round.question',
  z.object({
    roundId: z.string(),
    /** 카테고리 이름. 앱이 문제 위에 작게 보여 줌 */
    category: z.string(),
    text: z.string(),
    /** 이번 회차 순서로 섞인 보기. 정답 위치는 보내지 않음 */
    choices: z.array(z.string()).length(CHOICE_COUNT),
    answerWindowMs: z.number().int().positive(),
    /** 이 사용자에게 처음 보낸 뒤 지난 ms. 새 문제는 0, 재접속이면 >0 → 앱 타이머가 이어서 셈 */
    elapsedMs: z.number().int().nonnegative(),
    resumed: z.boolean(),
    /** 이미 답하고 나갔다 돌아온 경우 */
    alreadyAnswered: z.object({ choiceIndex: z.number().int().min(0).max(CHOICE_COUNT - 1) }).nullable(),
  }),
);

export const AnswerAckSchema = envelope(
  'answer.ack',
  z.object({
    roundId: z.string(),
    choiceIndex: z.number().int(),
    accepted: z.boolean(),
    reason: z.enum(['late', 'duplicate', 'wrong_round', 'not_sent']).nullable(),
  }),
);

export const RoundResultSchema = envelope(
  'round.result',
  z.object({
    roundId: z.string(),
    /** 정답은 결과 단계에서만 보냄 (기획안 9.3) */
    correctIndex: z.number().int().min(0).max(CHOICE_COUNT - 1),
    explanation: z.string().nullable(),
    my: z.object({
      status: ResultStatusSchema,
      choiceIndex: z.number().int().nullable(),
      clientElapsedMs: z.number().int().nullable(),
      score: z.number().int().nonnegative(),
      /** 정답자 중 밀리초 순위 */
      rank: z.number().int().positive().nullable(),
      combo: z.number().int().nonnegative(),
      /** 이탈 후 답안 연속 횟수 */
      awayStreak: z.number().int().nonnegative(),
    }),
    participants: z.number().int().nonnegative(),
    correctCount: z.number().int().nonnegative(),
    msUntilNextQuestion: z.number().int().nonnegative(),
  }),
);

export const PingSchema = envelope('ping', z.object({ id: z.number().int() }));

export const NoticeSchema = envelope(
  'notice',
  z.object({ id: z.string(), title: z.string(), body: z.string() }),
);

export const ServerErrorSchema = envelope(
  'error',
  z.object({
    code: z.enum(['unauthorized', 'replaced', 'bad_message', 'suspended', 'withdrawal_pending', 'update_required', 'server_error']),
    message: z.string(),
  }),
);

export const ServerMessageSchema = z.discriminatedUnion('type', [
  SessionReadySchema,
  RoundWaitSchema,
  RoundQuestionSchema,
  AnswerAckSchema,
  RoundResultSchema,
  PingSchema,
  NoticeSchema,
  ServerErrorSchema,
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;
export type ServerMessageOf<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

// ---------- 앱 → 서버 ----------

export const AuthSchema = envelope(
  'auth',
  z.object({ token: z.string().min(1), protocolVersion: z.number().int().positive() }),
);

export const AnswerSchema = envelope(
  'answer',
  z.object({
    roundId: z.string(),
    choiceIndex: z.number().int().min(0).max(CHOICE_COUNT - 1),
    /** 문제가 화면에 그려진 순간 → 누른 순간 (ms) */
    clientElapsedMs: z.number().int().nonnegative(),
    /** 문제를 본 채 앱을 떠났다 돌아와 낸 답인지 (최종 판정은 서버) */
    leftApp: z.boolean(),
  }),
);

export const PongSchema = envelope('pong', z.object({ id: z.number().int() }));

export const ClientMessageSchema = z.discriminatedUnion('type', [AuthSchema, AnswerSchema, PongSchema]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;
export type ClientMessageOf<T extends ClientMessage['type']> = Extract<ClientMessage, { type: T }>;

// ---------- 인코딩 / 검증 ----------

/** 메시지 type → data 형식 표 (제네릭 함수에서 쓰기 편하게) */
export type ServerData = { [M in ServerMessage as M['type']]: M['data'] };
export type ClientData = { [M in ClientMessage as M['type']]: M['data'] };

export function encodeServer<T extends keyof ServerData>(type: T, data: ServerData[T]): string {
  return JSON.stringify({ type, ts: Date.now(), data });
}

export function encodeClient<T extends keyof ClientData>(type: T, data: ClientData[T]): string {
  return JSON.stringify({ type, ts: Date.now(), data });
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function parseServerMessage(raw: string): ServerMessage | null {
  const r = ServerMessageSchema.safeParse(safeJson(raw));
  return r.success ? r.data : null;
}

export function parseClientMessage(raw: string): ClientMessage | null {
  const r = ClientMessageSchema.safeParse(safeJson(raw));
  return r.success ? r.data : null;
}
