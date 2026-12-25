import type { NoticeItem } from '@speed-quiz/protocol';

/** 공지를 대기 화면에 보여 주는 기간. 지나도 알림 화면에는 남음 */
const NOTICE_SHOWN_MS = 3 * 24 * 60 * 60_000;

/**
 * 안 읽은 알림 수와 대기 화면에 보여 줄 가장 최근 1개.
 * 본인에게만 온 알림(제재, 문의 답변)은 기간 없이 읽을 때까지 보여 줌
 * @param items 최근 것부터
 * @param readAt 마지막으로 읽은 알림의 시각. 읽은 적이 없으면 ''
 */
export function summarizeUnread(items: NoticeItem[], readAt: string, now: number): { count: number; latest: NoticeItem | null } {
  const unread = items.filter((n) => n.createdAt > readAt);
  const latest = unread.find((n) => n.kind !== 'notice' || now - Date.parse(n.createdAt) < NOTICE_SHOWN_MS);
  return { count: unread.length, latest: latest ?? null };
}
