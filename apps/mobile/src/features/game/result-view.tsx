/** 결과 단계: 정답, 내 점수·답안 시간·문제 순위, 참여자 수, 콤보 (기획안 8.1·9.1) */
import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { PHASE_OFFSETS, ROUND_MS, type ResultStatus } from '@speed-quiz/protocol';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useTheme } from '@/hooks/use-theme';

import { ChoiceButton, type ChoiceTone } from './choice-button';
import { Countdown } from './countdown';
import type { RoundState } from './round-reducer';

type Result = Extract<RoundState, { phase: 'result' }>;

const HEADLINE: Record<ResultStatus, string> = {
  correct: '정답!',
  wrong: '오답',
  no_answer: '시간 초과',
  invalid: '인정되지 않은 답',
  away_void: '이번 문제는 인정되지 않아요',
};

export function ResultView({ view }: { view: Result }) {
  const theme = useTheme();
  const { result, choices, text } = view;
  const { my } = result;

  useEffect(() => {
    // 답하지 않은 회차는 진동 생략 (켜 두고 지켜보기만 할 때 30초마다 울리지 않게)
    if (my.status === 'no_answer') return;
    void Haptics.notificationAsync(
      my.status === 'correct' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error,
    );
  }, [my.status]);

  const toneOf = (i: number): ChoiceTone =>
    i === result.correctIndex ? 'correct' : i === my.choiceIndex ? 'wrong' : 'dimmed';

  return (
    <View style={styles.wrap}>
      <ThemedText type="subtitle" style={[styles.center, { color: my.status === 'correct' ? theme.success : theme.danger }]}>
        {HEADLINE[my.status]}
      </ThemedText>

      {text && <ThemedText style={styles.center}>{text}</ThemedText>}
      {choices && (
        <View style={styles.choices}>
          {choices.map((c, i) => (
            <ChoiceButton key={i} index={i} label={c} tone={toneOf(i)} disabled />
          ))}
        </View>
      )}
      {result.explanation && (
        <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
          {result.explanation}
        </ThemedText>
      )}

      <ThemedView type="backgroundElement" style={styles.card}>
        <Stat label="점수" value={`${my.score}`} />
        <Stat label="답안 시간" value={my.clientElapsedMs !== null ? `${(my.clientElapsedMs / 1000).toFixed(3)}초` : '-'} />
        <Stat label="문제 순위" value={my.rank !== null ? `${my.rank}위` : '-'} />
        <Stat label="참여" value={`${result.participants}명`} />
        <Stat label="콤보" value={`${my.combo}`} />
      </ThemedView>

      {my.status === 'away_void' && (
        <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
          자리 이탈 {my.awayStreak}회 연속이라 이번 문제는 인정되지 않아요
        </ThemedText>
      )}

      <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
        다음 문제까지
      </ThemedText>
      <Countdown deadline={view.deadline} totalMs={ROUND_MS - PHASE_OFFSETS.close} compact showBar={false} />

      <Pressable
        accessibilityRole="button"
        onPress={() => Alert.alert('문제 신고', '신고 기능은 실제 서버 연결 후 동작해요 (기획안 8.5)')}>
        <ThemedText type="small" themeColor="textSecondary" style={[styles.center, styles.report]}>
          문제 신고
        </ThemedText>
      </Pressable>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type="smallBold" style={styles.statValue}>
        {value}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, gap: 16, justifyContent: 'center' },
  center: { textAlign: 'center' },
  choices: { gap: 8 },
  card: { flexDirection: 'row', justifyContent: 'space-between', borderRadius: 16, padding: 16 },
  stat: { alignItems: 'center', gap: 2 },
  statValue: { fontVariant: ['tabular-nums'] },
  report: { textDecorationLine: 'underline', paddingVertical: 8 },
});
