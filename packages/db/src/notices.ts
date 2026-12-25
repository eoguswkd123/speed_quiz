/** 알림: 모두에게 보이는 공지 + 본인의 제재 사유·기간과 문의 답변 (기획안 8.3·8.4·9.1) */
import type { NoticeItem } from '@speed-quiz/protocol';

import type { Db } from './client';
import type { Inquiry, Notice, Sanction } from './generated/prisma/client';

const MAX_ITEMS = 20;
/** 답변에 함께 보여 주는, 보낸 문의의 앞부분 길이 */
const QUOTE_LENGTH = 100;

const kstText = (d: Date): string =>
  d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const noticeItem = (n: Notice): NoticeItem => ({
  id: n.id,
  kind: 'notice',
  title: n.title,
  body: n.body,
  createdAt: n.createdAt.toISOString(),
});

export function sanctionItem(s: Sanction): NoticeItem {
  if (s.canceledAt) {
    const body = `${kstText(s.createdAt)}에 받은 제재(사유: ${s.reason})가 취소됐어요.`;
    return { id: s.id, kind: 'sanction', title: '제재가 취소됐어요', body, createdAt: s.canceledAt.toISOString() };
  }
  const lines = [`사유: ${s.reason}`];
  if (s.scoresVoidFrom) lines.push('그날 그때까지 얻은 점수와 콤보는 랭킹에서 빠졌어요.');
  if (s.type === 'nickname_change') lines.push(`'${s.previousNickname}' 대신 임시 닉네임을 쓰고 있어요. 설정에서 바꿀 수 있어요.`);
  else lines.push('이의가 있으면 7일 안에 "문의하기"로 신청할 수 있어요.');
  const title =
    s.type === 'warning' ? '경고를 받았어요' : s.type === 'suspension' ? `${kstText(s.endsAt!)}까지 이용이 정지됐어요` : '닉네임이 변경됐어요';
  return { id: s.id, kind: 'sanction', title, body: lines.join('\n'), createdAt: s.createdAt.toISOString() };
}

function replyItem(q: Inquiry): NoticeItem {
  const letters = [...q.body]; // 이모지가 반으로 잘리지 않게 글자 단위로 자름
  const quote = letters.length > QUOTE_LENGTH ? `${letters.slice(0, QUOTE_LENGTH).join('')}…` : q.body;
  return { id: q.id, kind: 'reply', title: '문의에 답변이 왔어요', body: `${q.reply}\n\n보낸 문의: ${quote}`, createdAt: q.resolvedAt!.toISOString() };
}

/** 알림 화면 목록. 최근 것부터 */
export async function listNotices(db: Db, userId: string): Promise<NoticeItem[]> {
  const recent = { orderBy: { createdAt: 'desc' as const }, take: MAX_ITEMS };
  const [notices, sanctions, replied] = await Promise.all([
    db.notice.findMany(recent),
    db.sanction.findMany({ where: { userId }, ...recent }),
    db.inquiry.findMany({ where: { userId, reply: { not: null } }, orderBy: { resolvedAt: 'desc' }, take: MAX_ITEMS }),
  ]);
  return [...notices.map(noticeItem), ...sanctions.map(sanctionItem), ...replied.map(replyItem)]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_ITEMS);
}

export const addNotice = (db: Db, title: string, body: string, now = new Date()): Promise<Notice> =>
  db.notice.create({ data: { title, body, createdAt: now } });

/** 관리 웹 공지 목록. 최근 것부터 */
export const allNotices = async (db: Db): Promise<NoticeItem[]> =>
  (await db.notice.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })).map(noticeItem);

/** 공지 내리기. 이미 내렸으면 false */
export const deleteNotice = async (db: Db, id: string): Promise<boolean> => (await db.notice.deleteMany({ where: { id } })).count > 0;

/**
 * 게임 서버가 게임 중인 사용자에게 적용할 것: since 뒤에 생긴 제재와 공지, 접속한 사람 가운데 내보낼 사람.
 * 정지·탈퇴·파기는 관리 웹에서도 하므로 접속한 사람의 상태를 다시 읽음
 */
export async function recentModeration(db: Db, since: Date, connected: string[]) {
  const where = { createdAt: { gt: since } };
  const [sanctions, notices, users] = await Promise.all([
    db.sanction.findMany({ where: { ...where, canceledAt: null } }),
    db.notice.findMany({ where }),
    db.user.findMany({ where: { id: { in: connected } }, select: { id: true, status: true } }),
  ]);
  const statusOf = new Map(users.map((u) => [u.id, u.status]));
  const blocked = connected.flatMap((id) => {
    const status = statusOf.get(id) ?? null; // 파기되어 없으면 null
    return status === 'active' ? [] : [{ id, status }];
  });
  return { sanctions, notices, blocked };
}
