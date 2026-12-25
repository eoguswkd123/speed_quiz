import type { NoticeItem } from '@speed-quiz/protocol';

import { summarizeUnread } from './unread';

const NOW = Date.parse('2026-12-24T12:00:00.000Z');
const item = (id: string, daysAgo: number, kind: NoticeItem['kind'] = 'notice'): NoticeItem => ({
  id,
  kind,
  title: id,
  body: '',
  createdAt: new Date(NOW - daysAgo * 24 * 60 * 60_000).toISOString(),
});

it('안 읽은 개수를 세고 가장 최근 1개만 고름', () => {
  const items = [item('a', 1), item('b', 2), item('c', 5)];
  expect(summarizeUnread(items, '', NOW)).toMatchObject({ count: 3, latest: { id: 'a' } });
  expect(summarizeUnread(items, items[1]!.createdAt, NOW)).toMatchObject({ count: 1, latest: { id: 'a' } });
  expect(summarizeUnread(items, items[0]!.createdAt, NOW)).toEqual({ count: 0, latest: null });
  expect(summarizeUnread([], '', NOW)).toEqual({ count: 0, latest: null });
});

it('3일이 지난 공지는 대기 화면에서 빠지고 개수에는 남음. 제재와 문의 답변은 읽을 때까지 보임', () => {
  expect(summarizeUnread([item('a', 2.9)], '', NOW).latest?.id).toBe('a');
  expect(summarizeUnread([item('a', 3)], '', NOW)).toEqual({ count: 1, latest: null });
  expect(summarizeUnread([item('a', 4), item('s', 6, 'sanction')], '', NOW)).toMatchObject({ count: 2, latest: { id: 's' } });
  expect(summarizeUnread([item('r', 6, 'reply')], '', NOW).latest?.id).toBe('r');
});
