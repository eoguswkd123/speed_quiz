/** 알림 목록 (알림 화면·이용 정지 화면 공용) */
import { FlatList, RefreshControl, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { errorMessage } from '@/services/api/client';
import { kstDateTime } from '@/services/kst';

import type { useNotices } from './use-notices';

export function NoticeList({ list }: { list: ReturnType<typeof useNotices>['list'] }) {
  return (
    <FlatList
      data={list.data?.items ?? []}
      keyExtractor={(n) => n.id}
      renderItem={({ item }) => (
        <ThemedView type="backgroundElement" style={styles.card}>
          <ThemedText type="smallBold">{item.title}</ThemedText>
          <ThemedText type="small">{item.body}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {kstDateTime(item.createdAt)}
          </ThemedText>
        </ThemedView>
      )}
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}
      ListEmptyComponent={
        <ThemedText themeColor="textSecondary">
          {list.isPending ? '불러오는 중…' : list.isError ? errorMessage(list.error) : '새 알림이 없어요.'}
        </ThemedText>
      }
      contentContainerStyle={styles.wrap}
    />
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12, paddingVertical: 24 },
  card: { borderRadius: 16, padding: 16, gap: 6 },
});
