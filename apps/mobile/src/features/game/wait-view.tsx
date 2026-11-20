/** 대기 단계: 다음 문제까지 카운트다운 + 이번 시간 랭킹 + 21시 대결 안내 (기획안 8.1·9.1·10.3) */
import { StyleSheet, View } from 'react-native';
import { ROUND_MS } from '@speed-quiz/protocol';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';

import { Countdown } from './countdown';
import type { RoundState } from './round-reducer';

type Wait = Extract<RoundState, { phase: 'wait' }>;

function battleNotice(d = new Date()): string {
  const h = d.getHours();
  if (h === 20) return `21시 대결까지 ${60 - d.getMinutes()}분`;
  if (h === 21) return '지금 21시 대결 중!';
  return '매일 21시, 같이 풀어요';
}

export function WaitView({ view }: { view: Wait }) {
  return (
    <View style={styles.wrap}>
      <ThemedText type="smallBold" themeColor="textSecondary" style={styles.center}>
        다음 문제까지
      </ThemedText>
      <Countdown deadline={view.deadline} totalMs={ROUND_MS} />

      <ThemedText type="small" style={styles.center}>
        {battleNotice()}
      </ThemedText>

      <ThemedView type="backgroundElement" style={styles.card}>
        <ThemedText type="smallBold">이번 시간 랭킹 · {view.hourlyParticipants}명</ThemedText>
        {view.hourlyTop.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            아직 아무도 없어요. 지금 맞히면 1위!
          </ThemedText>
        ) : (
          view.hourlyTop.map((e) => (
            <View key={`${e.rank}-${e.nickname}`} style={styles.row}>
              <ThemedText type="small">
                {e.rank}. {e.nickname}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {e.value}점
              </ThemedText>
            </View>
          ))
        )}
      </ThemedView>

      {view.lastResult && (
        <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
          직전 문제: {view.lastResult.my.status === 'correct' ? `정답 · ${view.lastResult.my.rank}위` : '못 맞힘'} · 콤보{' '}
          {view.lastResult.my.combo}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, gap: 20, justifyContent: 'center' },
  center: { textAlign: 'center' },
  card: { borderRadius: 16, padding: 16, gap: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
});
