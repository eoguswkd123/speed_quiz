/** 제재 (기획안 8.3). 4차(계정 삭제·재가입 제한)는 플레이어 ID가 필요해 Play 게임즈 로그인과 함께 추가할 것 */
import type { Db } from './client';
import type { Prisma, Sanction, User } from './generated/prisma/client';
import { kstDayStart } from './rankings';
import { normalizeNickname } from './users';

const DAY_MS = 24 * 3600_000;

async function lockUser(tx: Prisma.TransactionClient, userId: string): Promise<User> {
  await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
  return tx.user.findUniqueOrThrow({ where: { id: userId } });
}

/** 닉네임으로 사용자와 제재 이력(최근 것부터) 찾기. 대소문자는 구분하지 않음 */
export function findUserByNickname(db: Db, nickname: string) {
  return db.user.findFirst({
    where: { nickname: { equals: normalizeNickname(nickname), mode: 'insensitive' } },
    include: { sanctions: { orderBy: { createdAt: 'desc' } } },
  });
}

/**
 * 경고(days 없음) 또는 이용 정지. voidScores면 오늘 지금까지의 점수·콤보를 랭킹에서 뺌.
 * 이미 정지 중이면 더 늦은 해제 시각을 따름. 게임 중인 사용자에게는 게임 서버가 다음 회차 전에 적용함.
 */
export function sanctionUser(
  db: Db,
  userId: string,
  { days, reason, voidScores }: { days?: number; reason: string; voidScores: boolean },
  now = new Date(),
): Promise<Sanction> {
  return db.$transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    const endsAt = days === undefined ? null : new Date(now.getTime() + days * DAY_MS);
    // 해제 시각 없이 정지된 계정은 기한 없는 정지이므로 그대로 둠
    const endless = user.status === 'suspended' && user.suspendedUntil === null;
    if (endsAt && !endless) {
      const later = user.suspendedUntil && user.suspendedUntil > endsAt ? user.suspendedUntil : endsAt;
      await tx.user.update({
        where: { id: userId },
        // 탈퇴 유예 중이면 유예를 유지. 탈퇴를 취소하면 정지 상태로 돌아감 (cancelWithdrawal)
        data: { suspendedUntil: later, ...(user.status === 'active' ? { status: 'suspended' as const } : {}) },
      });
    }
    return tx.sanction.create({
      data: {
        userId,
        type: endsAt ? 'suspension' : 'warning',
        reason,
        endsAt,
        scoresVoidFrom: voidScores ? new Date(kstDayStart(now.getTime())) : null,
        createdAt: now,
      },
    });
  });
}

/**
 * 가장 최근 경고·정지를 취소 (이의 인정). 점수가 돌아오고, 남은 정지가 없으면 바로 풀림. 취소할 것이 없으면 null.
 * expectedId를 넘기면 가장 최근 제재가 그것일 때만 취소
 */
export function cancelLastSanction(db: Db, userId: string, now = new Date(), expectedId?: string): Promise<Sanction | null> {
  return db.$transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    const last = await tx.sanction.findFirst({
      where: { userId, canceledAt: null, type: { not: 'nickname_change' } },
      orderBy: { createdAt: 'desc' },
    });
    if (!last || (expectedId !== undefined && last.id !== expectedId)) return null;
    const canceled = await tx.sanction.update({ where: { id: last.id }, data: { canceledAt: now } });
    if (last.type === 'suspension' && user.suspendedUntil) {
      const remaining = await tx.sanction.findFirst({
        where: { userId, canceledAt: null, type: 'suspension', endsAt: { gt: now } },
        orderBy: { endsAt: 'desc' },
      });
      await tx.user.update({
        where: { id: userId },
        data: {
          suspendedUntil: remaining?.endsAt ?? null,
          ...(user.status === 'suspended' && !remaining ? { status: 'active' as const } : {}),
        },
      });
    }
    return canceled;
  });
}

/** 부적절한 닉네임을 임시 닉네임으로 바꿈. 사용자는 설정에서 다시 바꿀 수 있음. 새 닉네임을 반환 */
export function replaceNickname(db: Db, userId: string, reason: string, now = new Date()): Promise<string> {
  return db.$transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    if (user.nickname === null) throw new Error('아직 닉네임이 없는 사용자입니다');
    let nickname: string;
    do nickname = `플레이어${Math.floor(10_000 + Math.random() * 90_000)}`;
    while ((await tx.user.count({ where: { nickname } })) > 0);
    await tx.user.update({ where: { id: userId }, data: { nickname } });
    await tx.sanction.create({
      data: { userId, type: 'nickname_change', reason, previousNickname: user.nickname, createdAt: now },
    });
    return nickname;
  });
}

export interface PlayStats {
  nickname: string;
  answers: number;
  /** 정답률 (%) */
  correctRate: number;
  /** 의심 표시된 답 (시간 조작·매크로 의심) */
  suspicious: number;
  /** 답안 시간의 중간값 (ms) */
  medianMs: number | null;
}

/** 최근 7일 답안 기록. userId가 없으면 의심 표시가 있는 사용자를 많은 순으로 20명 */
export function playStats(db: Db, userId: string | null = null, now = new Date()): Promise<PlayStats[]> {
  return db.$queryRaw<PlayStats[]>`
    SELECT u.nickname, count(*)::int AS answers,
           round(count(*) FILTER (WHERE a.status = 'correct') * 100.0 / count(*))::int AS "correctRate",
           count(*) FILTER (WHERE a.is_suspicious)::int AS suspicious,
           (percentile_cont(0.5) WITHIN GROUP (ORDER BY a.client_elapsed_ms))::int AS "medianMs"
    FROM answers a JOIN users u ON u.id = a.user_id
    WHERE a.created_at > ${new Date(now.getTime() - 7 * DAY_MS)} AND u.nickname IS NOT NULL
      AND (${userId}::uuid IS NULL OR u.id = ${userId}::uuid)
    GROUP BY u.id
    HAVING ${userId}::uuid IS NOT NULL OR bool_or(a.is_suspicious)
    ORDER BY suspicious DESC, answers DESC
    LIMIT 20`;
}

export interface UserRow {
  id: string;
  nickname: string;
  status: User['status'];
  suspendedUntil: Date | null;
  isOperator: boolean;
  createdAt: Date;
  lastSeenAt: Date | null;
  answers: number;
  suspicious: number;
  correctRate: number | null;
  medianMs: number | null;
  sanctionCount: number;
}
/** nickname은 고른 목록 안에서 일부만 맞아도 찾음 */
export type UserFilter = { id: string } | { kind: 'suspects' | 'suspended' | 'all'; nickname?: string };

/**
 * 관리 웹 사용자 목록과 최근 7일 답안 통계. 의심이 많은 순, 전체는 최근에 접속한 순. total은 페이지로 나누기 전 수.
 * 기간이 끝난 정지는 접속해야 DB에서 풀리므로 여기서 정상으로 바꿔서 보여 줌
 */
export async function listUsers(
  db: Db,
  filter: UserFilter,
  now = new Date(),
  { limit = 200, offset = 0 } = {},
): Promise<{ users: UserRow[]; total: number }> {
  const id = 'id' in filter ? filter.id : null;
  const kind = 'kind' in filter ? filter.kind : null;
  const word = 'kind' in filter && filter.nickname ? normalizeNickname(filter.nickname).toLowerCase() : null;
  const rows = await db.$queryRaw<(UserRow & { total: number })[]>`
    SELECT count(*) OVER ()::int AS total, u.id, u.nickname, u.is_operator AS "isOperator", u.created_at AS "createdAt", u.last_seen_at AS "lastSeenAt",
           CASE WHEN u.status = 'suspended' AND u.suspended_until <= ${now} THEN 'active' ELSE u.status::text END AS status,
           CASE WHEN u.suspended_until > ${now} THEN u.suspended_until END AS "suspendedUntil",
           s.answers, s.suspicious, s."correctRate", s."medianMs",
           (SELECT count(*)::int FROM sanctions x
             WHERE x.user_id = u.id AND x.canceled_at IS NULL AND x.type <> 'nickname_change') AS "sanctionCount"
    FROM users u
    CROSS JOIN LATERAL (
      SELECT count(*)::int AS answers,
             count(*) FILTER (WHERE a.is_suspicious)::int AS suspicious,
             round(count(*) FILTER (WHERE a.status = 'correct') * 100.0 / nullif(count(*), 0))::int AS "correctRate",
             (percentile_cont(0.5) WITHIN GROUP (ORDER BY a.client_elapsed_ms))::int AS "medianMs"
      FROM answers a WHERE a.user_id = u.id AND a.created_at > ${new Date(now.getTime() - 7 * DAY_MS)}
    ) s
    WHERE u.nickname IS NOT NULL
      AND (${id}::uuid IS NULL OR u.id = ${id}::uuid)
      AND (${word}::text IS NULL OR position(${word}::text IN lower(u.nickname)) > 0)
      AND (${kind}::text IS DISTINCT FROM 'suspects' OR s.suspicious > 0)
      AND (${kind}::text IS DISTINCT FROM 'suspended'
           OR u.suspended_until > ${now} OR (u.status = 'suspended' AND u.suspended_until IS NULL))
    ORDER BY (lower(u.nickname) = ${word}::text) DESC NULLS LAST,
             CASE WHEN ${kind}::text = 'all' THEN u.last_seen_at END DESC NULLS LAST,
             s.suspicious DESC, s.answers DESC, u.id
    LIMIT ${limit} OFFSET ${offset}`;
  return { users: rows.map(({ total: _, ...user }) => user), total: rows[0]?.total ?? 0 };
}

/** 사용자 한 명의 통계, 최근 답안 30개(의심만 볼 수도 있음), 제재 이력. 없는 사용자면 null */
export async function userDetail(db: Db, id: string, suspiciousOnly = false, now = new Date()) {
  const [{ users }, answers, sanctions] = await Promise.all([
    listUsers(db, { id }, now),
    db.answer.findMany({
      where: { userId: id, ...(suspiciousOnly ? { isSuspicious: true } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: { round: { select: { startsAt: true, question: { select: { questionText: true } } } } },
    }),
    db.sanction.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' } }),
  ]);
  const user = users[0];
  return user ? { user, answers, sanctions } : null;
}
