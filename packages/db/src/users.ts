/**
 * 사용자·세션 저장/조회 (기획안 3.3·5.2·9.6).
 * 토큰 원문은 저장하지 않고 sha256 해시만 저장 — DB가 유출돼도 세션을 가로챌 수 없음.
 */
import { createHash, randomBytes } from 'node:crypto';

import type { AgeBand as ProtocolAgeBand } from '@speed-quiz/protocol';

import type { Db } from './client';
import { AgeBand, Prisma, UserStatus, type User } from './generated/prisma/client';

const SESSION_TTL_MS = 90 * 24 * 3600_000; // 90일

export class NicknameTakenError extends Error {
  constructor() {
    super('이미 사용 중인 닉네임이에요');
  }
}

/** 만 14세 미만은 이용 불가 → 연령대를 저장하지 않음 (기획안 3.3·5.2) */
export class Under14Error extends Error {
  constructor() {
    super('만 14세 미만은 이용할 수 없어요');
  }
}

/** protocol 값('14to18') ↔ Prisma enum(age14to18). DB에는 protocol 값 그대로 저장됨 (@map) */
const AGE_BAND: Record<ProtocolAgeBand, AgeBand> = {
  under14: AgeBand.under14,
  '14to18': AgeBand.age14to18,
  '19to39': AgeBand.age19to39,
  '40plus': AgeBand.age40plus,
};

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export function createDevUser(db: Db, devDevice: string, installReferrer: string | null): Promise<User> {
  return db.user.create({ data: { devDevice, installReferrer } });
}

/** 개발용 로그인: 같은 기기 이름이면 같은 사용자 (다시 로그인해도 닉네임·기록 유지) */
export async function findOrCreateDevUser(db: Db, devDevice: string, installReferrer: string | null): Promise<User> {
  const found = await db.user.findFirst({ where: { devDevice, playerId: null }, orderBy: { createdAt: 'asc' } });
  return found ?? createDevUser(db, devDevice, installReferrer);
}

/** 새 세션 발급. 반환하는 토큰 원문은 앱에만 전달하고 어디에도 저장하지 않음 */
export async function createSession(db: Db, userId: string, now = new Date()): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.session.create({
    data: { tokenHash: hashToken(token), userId, expiresAt: new Date(now.getTime() + SESSION_TTL_MS) },
  });
  return token;
}

/** 토큰으로 사용자 찾기. 만료된 세션이면 null. 정지 기간이 끝났으면 여기서 풀어 줌 (기획안 8.3) */
export async function findUserBySessionToken(db: Db, token: string, now = new Date()): Promise<User | null> {
  const session = await db.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!session || session.expiresAt <= now) return null;
  const { user } = session;
  if (user.status !== UserStatus.suspended || !user.suspendedUntil || user.suspendedUntil > now) return user;
  await db.user.updateMany({
    where: { id: user.id, status: UserStatus.suspended, suspendedUntil: { lte: now } }, // 그사이 다시 정지했으면 그대로
    data: { status: UserStatus.active, suspendedUntil: null },
  });
  return db.user.findUnique({ where: { id: user.id } });
}

/**
 * 닉네임 정규화: 앞뒤 공백 제거 + 유니코드 NFC.
 * 같은 글자라도 한글 자모 조합 방식(NFC/NFD)이 다르면 다른 문자열이 되므로 저장·비교 전에 항상 통일.
 * 길이(2~10자)·앞뒤 공백은 DB CHECK 제약이 마지막으로 한 번 더 막음.
 */
export const normalizeNickname = (raw: string): string => raw.normalize('NFC').trim();

/** 처음 설정: 닉네임·연령대. 닉네임이 겹치면 NicknameTakenError, 만 14세 미만이면 Under14Error */
export async function setProfile(db: Db, userId: string, nickname: string, ageBand: ProtocolAgeBand): Promise<User> {
  if (ageBand === 'under14') throw new Under14Error();
  return saveNickname(db, userId, nickname, { ageBand: AGE_BAND[ageBand] });
}

/** 닉네임 변경. 겹치면 NicknameTakenError */
export const changeNickname = (db: Db, userId: string, nickname: string): Promise<User> => saveNickname(db, userId, nickname);

async function saveNickname(db: Db, userId: string, raw: string, extra: { ageBand?: AgeBand } = {}): Promise<User> {
  const nickname = normalizeNickname(raw);
  // 대소문자만 다른 닉네임은 다른 사람으로 착각할 수 있어 겹친 것으로 봄
  const same = await db.user.findFirst({ where: { nickname: { equals: nickname, mode: 'insensitive' }, id: { not: userId } } });
  if (same) throw new NicknameTakenError();
  try {
    return await db.user.update({ where: { id: userId }, data: { nickname, ...extra } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new NicknameTakenError();
    throw e;
  }
}

/** 탈퇴 신청. 이미 신청했으면 처음 신청 시각 유지 (7일 유예가 늘어나지 않게) */
export async function requestWithdrawal(db: Db, userId: string, now = new Date()): Promise<User> {
  await db.user.updateMany({
    where: { id: userId, status: { not: UserStatus.withdrawal_pending } },
    data: { status: UserStatus.withdrawal_pending, withdrawalRequestedAt: now },
  });
  return db.user.findUniqueOrThrow({ where: { id: userId } });
}

/** 탈퇴 취소. 정지 기간이 남아 있으면 정지 상태로 돌아감 (탈퇴 신청·취소로 정지를 풀 수 없게) */
export async function cancelWithdrawal(db: Db, userId: string, now = new Date()): Promise<User> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.status !== UserStatus.withdrawal_pending) return user;
  const suspended = user.suspendedUntil !== null && user.suspendedUntil > now;
  return db.user.update({
    where: { id: userId },
    data: { status: suspended ? UserStatus.suspended : UserStatus.active, withdrawalRequestedAt: null },
  });
}

/**
 * 만 14세 미만으로 확인된 사용자를 유예 없이 파기 (기획안 5.2). 세션·제재는 함께 지워지고 답안·신고는 누구의 것인지 알 수 없게 됨.
 * 되돌릴 수 없으므로 닉네임까지 같을 때만 지움 (처음 설정 전이면 null). 지웠으면 true
 */
export async function purgeUser(db: Db, userId: string, nickname: string | null): Promise<boolean> {
  return (await db.user.deleteMany({ where: { id: userId, nickname } })).count > 0;
}

export async function touchLastSeen(db: Db, userId: string, now = new Date()): Promise<void> {
  await db.user.update({ where: { id: userId }, data: { lastSeenAt: now } });
}
