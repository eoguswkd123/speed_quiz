/** 랭킹 탭: 시간별 / 일일 누적 / 일일 최고 콤보, 상위 100 + 내 순위, 직전 결과, 공유 (기획안 8.2·9.1) */
import { useQuery } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, Share, StyleSheet, View } from 'react-native';
import type { RankingEntry, RankingType } from '@speed-quiz/protocol';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/services/api/client';
import { getRanking } from '@/services/api/endpoints';
import { kstTime } from '@/services/kst';
import { useSession } from '@/stores/session';

const TABS: { type: RankingType; label: string; unit: string }[] = [
  { type: 'hourly', label: '시간별', unit: '점' },
  { type: 'daily', label: '일일 누적', unit: '점' },
  { type: 'combo', label: '최고 콤보', unit: '콤보' },
];

export default function RankingScreen() {
  const theme = useTheme();
  const token = useSession((s) => s.token);
  const userId = useSession((s) => s.me?.id);
  // 탭은 화면을 유지하므로, 보고 있을 때만 폴링 (백그라운드는 focusManager가 멈춤)
  const focused = useIsFocused();
  const [type, setType] = useState<RankingType>('hourly');
  const [period, setPeriod] = useState<'current' | 'previous'>('current');
  const tab = TABS.find((t) => t.type === type)!;

  const q = useQuery({
    queryKey: ['ranking', userId, type, period],
    queryFn: () => getRanking(token!, type, period),
    enabled: !!token && focused,
    refetchInterval: focused ? 15_000 : false,
  });

  const shareDaily = async () => {
    try {
      const daily = await getRanking(token!, 'daily', 'current');
      const msg = daily.me ? `오늘 스피드 퀴즈 일일 랭킹 ${daily.me.rank}위!` : '30초마다 같은 문제, 스피드 퀴즈';
      // TODO: 스토어 링크 (출시 후, 기획안 10.1)
      await Share.share({ message: msg });
    } catch (e) {
      Alert.alert('공유하지 못했어요', errorMessage(e));
    }
  };

  const isHourly21 = type === 'hourly' && period === 'current' && kstTime().hour === 21;

  return (
    <Screen>
      <View style={styles.tabs}>
        {TABS.map((t) => (
          <Pressable
            key={t.type}
            onPress={() => setType(t.type)}
            style={[styles.tab, { backgroundColor: t.type === type ? theme.primary : theme.backgroundElement }]}>
            <ThemedText type="smallBold" style={{ color: t.type === type ? theme.onPrimary : theme.text }}>
              {t.label}
            </ThemedText>
          </Pressable>
        ))}
      </View>
      <Pressable onPress={() => setPeriod(period === 'current' ? 'previous' : 'current')}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.period}>
          {period === 'current' ? '지금' : type === 'hourly' ? '직전 시간' : '어제'} · {q.data?.participants ?? 0}명 참여 ·{' '}
          {period === 'current' ? (type === 'hourly' ? '직전 시간 보기' : '어제 보기') : '지금 보기'}
        </ThemedText>
      </Pressable>
      {isHourly21 && (
        <ThemedText type="smallBold" style={[styles.period, { color: theme.primary }]}>
          🔥 21시 대결
        </ThemedText>
      )}

      <FlatList
        data={q.data?.entries ?? []}
        keyExtractor={(e) => `${e.rank}-${e.nickname}`}
        renderItem={({ item }) => <Row entry={item} unit={tab.unit} />}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
        ListEmptyComponent={
          <ThemedText themeColor="textSecondary" style={styles.empty}>
            {q.isLoading ? '불러오는 중…' : q.isError ? errorMessage(q.error) : '아직 기록이 없어요. 지금 맞히면 1위!'}
          </ThemedText>
        }
        contentContainerStyle={{ paddingBottom: 16 }}
      />

      <View style={[styles.footer, { paddingBottom: BottomTabInset }]}>
        <ThemedView type="backgroundElement" style={styles.me}>
          <ThemedText type="smallBold">내 순위</ThemedText>
          <ThemedText type="smallBold">
            {q.data?.me ? `${q.data.me.rank}위 · ${q.data.me.value}${tab.unit}` : '순위 없음'}
          </ThemedText>
        </ThemedView>
        <Button title="오늘 순위 공유" variant="secondary" onPress={() => void shareDaily()} />
      </View>
    </Screen>
  );
}

function Row({ entry, unit }: { entry: RankingEntry; unit: string }) {
  return (
    <View style={styles.row}>
      <ThemedText style={styles.rank}>{entry.rank}</ThemedText>
      <ThemedText style={styles.name} numberOfLines={1}>
        {entry.nickname}
      </ThemedText>
      <ThemedText themeColor="textSecondary">
        {entry.value}
        {unit}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: 8, paddingTop: 16 },
  tab: { flex: 1, borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  period: { textAlign: 'center', paddingVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 12 },
  rank: { width: 36, fontVariant: ['tabular-nums'], fontWeight: 700 },
  name: { flex: 1 },
  empty: { textAlign: 'center', paddingTop: 40 },
  footer: { gap: 10 },
  me: { flexDirection: 'row', justifyContent: 'space-between', borderRadius: 12, padding: 14 },
});
