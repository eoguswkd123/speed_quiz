/**
 * 랭킹 (기획안 8.2). 저장해 두지 않고 답안에서 매번 계산 → 서버를 재시작해도, 회차를 무효로 바꿔도 항상 맞음.
 * 제외: 탈퇴 유예·이용 정지·운영자·처음 설정 전 사용자.
 */
import type { RankingEntry, RankingType } from '@speed-quiz/protocol';

import type { Db } from './client';
import { Prisma } from './generated/prisma/client';

const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;
const KST_OFFSET_MS = 9 * HOUR_MS;

/** 오늘 0시 (한국 시간) */
export const kstDayStart = (now: number): number => Math.floor((now + KST_OFFSET_MS) / DAY_MS) * DAY_MS - KST_OFFSET_MS;

function periodOf(type: RankingType, period: 'current' | 'previous', now: number): { from: Date; to: Date } {
  const size = type === 'hourly' ? HOUR_MS : DAY_MS;
  const start = type === 'hourly' ? Math.floor(now / HOUR_MS) * HOUR_MS : kstDayStart(now);
  const from = period === 'current' ? start : start - size;
  return { from: new Date(from), to: new Date(from + size) };
}

export interface Ranking {
  /** 상위 100명 */
  entries: RankingEntry[];
  /** 내 순위 (100위 밖이어도) */
  me: RankingEntry | null;
  /** 그 기간에 답을 낸 사람 수 (오답 포함, 기획안 8.1) */
  participants: number;
}

export async function getRanking(
  db: Db,
  type: RankingType,
  period: 'current' | 'previous',
  now: number,
  userId: string | null = null,
): Promise<Ranking> {
  const { from, to } = periodOf(type, period, now);
  const eligible = Prisma.sql`u.status = 'active' AND NOT u.is_operator AND u.nickname IS NOT NULL`;
  const inPeriod = Prisma.sql`r.starts_at >= ${from} AND r.starts_at < ${to}`;
  // 제재로 취소된 점수·콤보 (기획안 8.3). 답안은 그대로 두므로 제재를 취소하면 돌아옴
  const notVoided = Prisma.sql`NOT EXISTS (
    SELECT 1 FROM sanctions s
    WHERE s.user_id = a.user_id AND s.canceled_at IS NULL AND s.scores_void_from <= r.starts_at AND s.created_at > r.starts_at)`;
  const scores =
    type === 'combo'
      ? // 무효 회차도 콤보는 그대로 (기획안 8.4)
        Prisma.sql`
          SELECT DISTINCT ON (u.id) u.id, u.nickname, a.combo AS value, a.combo_ms_sum AS ms
          FROM rounds r JOIN answers a ON a.round_id = r.id JOIN users u ON u.id = a.user_id
          WHERE ${inPeriod} AND a.status = 'correct' AND ${eligible} AND ${notVoided}
          ORDER BY u.id, a.combo DESC, a.combo_ms_sum`
      : Prisma.sql`
          SELECT u.id, u.nickname, (count(*) * 100)::int AS value, sum(a.client_elapsed_ms)::int AS ms
          FROM rounds r JOIN answers a ON a.round_id = r.id JOIN users u ON u.id = a.user_id
          WHERE ${inPeriod} AND r.status = 'finished' AND a.status = 'correct' AND ${eligible} AND ${notVoided}
          GROUP BY u.id`;

  const [rows, [count]] = await Promise.all([
    db.$queryRaw<{ id: string; rank: number; nickname: string; value: number; ms: number }[]>`
      SELECT * FROM (
        SELECT s.*, (rank() OVER (ORDER BY s.value DESC, s.ms))::int AS rank FROM (${scores}) s
      ) t
      WHERE t.rank <= 100 OR t.id = ${userId}::uuid
      ORDER BY t.rank, t.nickname`,
    db.$queryRaw<{ n: number }[]>`
      SELECT count(DISTINCT u.id)::int AS n
      FROM rounds r JOIN answers a ON a.round_id = r.id JOIN users u ON u.id = a.user_id
      WHERE ${inPeriod} AND r.status = 'finished' AND a.status <> 'away_void' AND ${eligible}`,
  ]);

  const toEntry = (r: (typeof rows)[number]): RankingEntry => ({
    rank: r.rank,
    nickname: r.nickname,
    value: r.value,
    timeSumMs: r.ms,
  });
  const mine = rows.find((r) => r.id === userId);
  return {
    entries: rows.filter((r) => r.rank <= 100).slice(0, 100).map(toEntry),
    me: mine ? toEntry(mine) : null,
    participants: count!.n,
  };
}
