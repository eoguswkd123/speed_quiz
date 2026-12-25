import {
  AuthResponseSchema,
  MeSchema,
  NoticesResponseSchema,
  OkResponseSchema,
  RankingResponseSchema,
  type InquiryRequest,
  type NicknameRequest,
  type ProfileRequest,
  type RankingType,
  type ReportRequest,
} from '@speed-quiz/protocol';

import { api } from './client';

export const authDev = (deviceName: string, installReferrer: string | null) =>
  api('/auth/dev', { method: 'POST', body: { deviceName, installReferrer }, schema: AuthResponseSchema });

export const authPlayGames = (serverAuthCode: string, installReferrer: string | null) =>
  api('/auth/play-games', { method: 'POST', body: { serverAuthCode, installReferrer }, schema: AuthResponseSchema });

export const getMe = (token: string) => api('/me', { token, schema: MeSchema });

export const putProfile = (token: string, body: ProfileRequest) =>
  api('/me/profile', { method: 'PUT', token, body, schema: MeSchema });

/** 처음 설정에서 만 14세 미만이라고 답했을 때. 로그인하면서 만든 계정을 바로 지움 */
export const leaveUnder14 = (token: string) => api('/me/under14', { method: 'POST', token, schema: OkResponseSchema });

export const putNickname = (token: string, body: NicknameRequest) =>
  api('/me/nickname', { method: 'PUT', token, body, schema: MeSchema });

export const withdraw = (token: string) => api('/me/withdraw', { method: 'POST', token, schema: MeSchema });

export const cancelWithdraw = (token: string) =>
  api('/me/withdraw-cancel', { method: 'POST', token, schema: MeSchema });

export const getNotices = (token: string) => api('/notices', { token, schema: NoticesResponseSchema });

export const sendInquiry = (token: string, body: InquiryRequest) =>
  api('/inquiries', { method: 'POST', token, body, schema: OkResponseSchema });

export const reportQuestion = (token: string, body: ReportRequest) =>
  api('/reports', { method: 'POST', token, body, schema: OkResponseSchema });

export const getRanking = (token: string, type: RankingType, period: 'current' | 'previous') =>
  api(`/rankings/${type}?period=${period}`, { token, schema: RankingResponseSchema });
