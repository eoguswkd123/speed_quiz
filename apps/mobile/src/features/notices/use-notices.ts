/** 알림 목록과 읽음 여부. 마지막으로 읽은 시각은 이 기기에만 저장 */
import { useQuery } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useState } from 'react';

import { getNotices } from '@/services/api/endpoints';
import { queryClient } from '@/services/query-client';
import { useSession } from '@/stores/session';

import { summarizeUnread } from './unread';

const readKey = (userId: string | undefined) => `notices.read.${userId}`;

/** fresh: 화면을 열 때마다 새로 받음. 아니면 5분에 한 번 (새 알림이 오면 게임 소켓이 바로 갱신) */
export function useNotices(fresh = false) {
  const token = useSession((s) => s.token);
  const userId = useSession((s) => s.me?.id);
  const [openedAt] = useState(() => Date.now()); // 대기 화면은 회차마다 새로 열려 충분히 최신
  const list = useQuery({
    queryKey: ['notices', userId],
    queryFn: () => getNotices(token!),
    enabled: !!token && !!userId,
    staleTime: 5 * 60_000,
    refetchOnMount: fresh ? 'always' : true,
  });
  const read = useQuery({
    queryKey: ['notices-read', userId],
    queryFn: async () => (await SecureStore.getItemAsync(readKey(userId)).catch(() => null)) ?? '',
    enabled: !!userId,
    staleTime: Infinity,
  });

  const latest = list.data?.items[0]?.createdAt;
  const markRead = useCallback(() => {
    if (!latest || !userId) return;
    queryClient.setQueryData(['notices-read', userId], latest);
    void SecureStore.setItemAsync(readKey(userId), latest).catch(() => undefined);
  }, [latest, userId]);

  // 읽은 시각을 불러오기 전에는 모두 읽은 것으로 봄
  const unread = summarizeUnread(read.data === undefined ? [] : (list.data?.items ?? []), read.data ?? '', openedAt);
  return { list, markRead, unread };
}
