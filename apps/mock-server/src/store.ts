/** 메모리 사용자 저장소 + 랭킹 (개발용, 재시작하면 사라짐) */
import { randomUUID } from 'node:crypto';

import type { AgeBand, Me, RankingEntry, RankingType } from '@speed-quiz/protocol';

interface Tally {
  value: number;
  timeSumMs: number;
}

export interface User {
  id: string;
  token: string;
  deviceName: string;
  installReferrer: string | null;
  nickname: string | null;
  ageBand: AgeBand | null;
  status: Me['status'];
  combo: number;
  comboTimeSumMs: number;
  awayStreak: number;
  rttMs: number | null;
  hourly: Tally;
  daily: Tally;
  bestCombo: Tally;
}

const users = new Map<string, User>();
const byToken = new Map<string, User>();

const KST_OFFSET_MS = 9 * 3600_000;
export const hourKey = (t: number) => Math.floor((t + KST_OFFSET_MS) / 3600_000);
export const dayKey = (t: number) => Math.floor((t + KST_OFFSET_MS) / 86_400_000);

let currentHour = hourKey(Date.now());
let currentDay = dayKey(Date.now());
const previous: Record<RankingType, RankingEntry[]> = { hourly: [], daily: [], combo: [] };
const previousParticipants: Record<RankingType, number> = { hourly: 0, daily: 0, combo: 0 };

export function createUser(deviceName: string, installReferrer: string | null): User {
  const user: User = {
    id: randomUUID(),
    token: randomUUID(),
    deviceName,
    installReferrer,
    nickname: null,
    ageBand: null,
    status: 'active',
    combo: 0,
    comboTimeSumMs: 0,
    awayStreak: 0,
    rttMs: null,
    hourly: { value: 0, timeSumMs: 0 },
    daily: { value: 0, timeSumMs: 0 },
    bestCombo: { value: 0, timeSumMs: 0 },
  };
  users.set(user.id, user);
  byToken.set(user.token, user);
  return user;
}

export function deleteUser(user: User): void {
  users.delete(user.id);
  byToken.delete(user.token);
}

export const findByToken = (token: string) => byToken.get(token);
export const allUsers = () => users.values();

export function toMe(u: User): Me {
  return { id: u.id, nickname: u.nickname, onboarded: u.nickname !== null, status: u.status };
}

export function isNicknameTaken(nickname: string, exceptId: string): boolean {
  for (const u of users.values()) if (u.id !== exceptId && u.nickname === nickname) return true;
  return false;
}

/** 매 정각 시간별, 매일 자정(KST) 일일·콤보 랭킹 초기화. 직전 결과는 previous로 보관 */
export function rollPeriods(now: number): void {
  const h = hourKey(now);
  if (h !== currentHour) {
    previousParticipants.hourly = participantsOf('hourly');
    previous.hourly = ranking('hourly');
    for (const u of users.values()) u.hourly = { value: 0, timeSumMs: 0 };
    currentHour = h;
  }
  const d = dayKey(now);
  if (d !== currentDay) {
    previousParticipants.daily = participantsOf('daily');
    previousParticipants.combo = participantsOf('combo');
    previous.daily = ranking('daily');
    previous.combo = ranking('combo');
    for (const u of users.values()) {
      u.daily = { value: 0, timeSumMs: 0 };
      u.bestCombo = { value: 0, timeSumMs: 0 };
      u.combo = 0; // 자정에 진행 중 콤보도 초기화 (기획안 8.1)
      u.comboTimeSumMs = 0;
    }
    currentDay = d;
  }
}

const tallyOf = (u: User, type: RankingType): Tally =>
  type === 'hourly' ? u.hourly : type === 'daily' ? u.daily : u.bestCombo;

const participantsOf = (type: RankingType) =>
  [...users.values()].filter((u) => u.nickname && tallyOf(u, type).value > 0).length;

/** 점수(콤보) 내림차순, 같으면 답안 시간 합 오름차순 (기획안 8.2) */
export function ranking(type: RankingType, limit = 100): RankingEntry[] {
  const rows = [...users.values()]
    .filter((u) => u.nickname && u.status === 'active' && tallyOf(u, type).value > 0)
    .map((u) => ({ nickname: u.nickname!, ...tallyOf(u, type) }))
    .sort((a, b) => b.value - a.value || a.timeSumMs - b.timeSumMs);
  const out: RankingEntry[] = [];
  rows.forEach((r, i) => {
    const prev = out[i - 1];
    const same = prev && prev.value === r.value && prev.timeSumMs === r.timeSumMs;
    out.push({ rank: same ? prev.rank : i + 1, nickname: r.nickname, value: r.value, timeSumMs: r.timeSumMs });
  });
  return out.slice(0, limit);
}

export function rankingFor(type: RankingType, period: 'current' | 'previous', user: User) {
  const entries = period === 'current' ? ranking(type, 1000) : previous[type];
  return {
    type,
    period,
    entries: entries.slice(0, 100),
    me: entries.find((e) => e.nickname === user.nickname) ?? null,
    participants: period === 'current' ? participantsOf(type) : previousParticipants[type],
  };
}
