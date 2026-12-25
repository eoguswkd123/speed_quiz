/** 문의: 앱에서 보내고 관리 웹에서 답함 (기획안 8.4). 답변은 보낸 사람의 알림 목록(notices.ts)에 보임 */
import type { Db } from './client';
import type { Inquiry } from './generated/prisma/client';

export const addInquiry = (db: Db, userId: string, body: string, appVersion: string, now = new Date()): Promise<Inquiry> =>
  db.inquiry.create({ data: { userId, body, appVersion, createdAt: now } });

/** 관리 웹 목록. 답변을 기다리는 것은 오래된 순서, 처리한 것(done)은 최근 순서 */
export const listInquiries = (db: Db, done: boolean) =>
  db.inquiry.findMany({
    where: { resolvedAt: done ? { not: null } : null },
    orderBy: done ? [{ resolvedAt: 'desc' }, { id: 'desc' }] : [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { user: { select: { nickname: true, status: true } } },
  });

export const waitingInquiries = (db: Db): Promise<number> => db.inquiry.count({ where: { resolvedAt: null } });

/**
 * 답변을 저장하거나, reply가 null이면 답변 없이 끝냄. 이미 한 답변도 고칠 수 있음.
 * seen은 화면에서 본 처리일시. 그사이 다른 사람이 처리했으면 바꾸지 않고 false
 */
export async function resolveInquiry(db: Db, id: string, reply: string | null, seen: Date | null, now = new Date()): Promise<boolean> {
  return (await db.inquiry.updateMany({ where: { id, resolvedAt: seen }, data: { reply, resolvedAt: now } })).count > 0;
}
