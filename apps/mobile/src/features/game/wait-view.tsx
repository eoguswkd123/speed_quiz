/** 대기 단계: 다음 문제까지 카운트다운 + 이번 시간 랭킹 + 21시 대결 안내 (기획안 8.1·9.1·10.3) */
import { Link } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { PHASE_OFFSETS, ROUND_MS } from '@speed-quiz/protocol';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useNotices } from '@/features/notices/use-notices';
import { remainingUntil } from '@/services/clock';
import { kstTime } from '@/services/kst';

import { Countdown } from './countdown';
import type { RoundState } from './round-reducer';
import { useTopSpace } from './use-top-space';

type Wait = Extract<RoundState, { phase: 'wait' }>;

/** 알림 한 줄 높이 (글자 20 + 위아래 8) */
const NOTICE_HEIGHT = 36;
/** 정상 대기 단계 길이 (결과 뒤 ~ 다음 문제). 중간 접속이면 더 길 수 있음 */
const WAIT_MS = ROUND_MS - PHASE_OFFSETS.wait;

function battleNotice(): string {
  const { hour, minute } = kstTime();
  if (hour === 20) return `21시 대결까지 ${60 - minute}분`;
  if (hour === 21) return '지금 21시 대결 중!';
  return '매일 21시, 같이 풀어요';
}

export function WaitView({ view }: { view: Wait }) {
  // 진행 바 기준: 이 화면을 처음 그릴 때 남은 시간이 정상 대기보다 길면(중간 접속) 그 값을 씀
  const [totalMs] = useState(() => Math.max(WAIT_MS, remainingUntil(view.deadline)));
  const { unread } = useNotices();
  const topSpace = useTopSpace();

  return (
    <View style={styles.wrap}>
      {/* 위 여백 안에 두어 알림이 생겨도 아래 내용이 밀리지 않음 */}
      <View style={[styles.noticeSlot, { height: Math.max(NOTICE_HEIGHT, topSpace) }]}>
        {unread.latest && (
          <Link href="/notices" numberOfLines={1} style={styles.notice}>
            <ThemedText type="smallBold">🔔 {unread.latest.title}</ThemedText>
          </Link>
        )}
      </View>
      <View style={styles.content}>
        <Countdown deadline={view.deadline} totalMs={totalMs} />
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.center}>
          다음 문제까지
        </ThemedText>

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
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  noticeSlot: { justifyContent: 'center' },
  content: { gap: 20 },
  center: { textAlign: 'center' },
  notice: { textAlign: 'center', paddingVertical: 8 },
  card: { borderRadius: 16, padding: 16, gap: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
});
