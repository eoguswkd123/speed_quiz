/** 결과 단계: 정답, 내 점수·답안 시간·문제 순위, 참여자 수, 콤보 (기획안 8.1·9.1) */
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { PHASE_OFFSETS, REPORT_REASON_LABEL, ROUND_MS, type ReportReason, type ResultStatus } from '@speed-quiz/protocol';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { shareDaily } from '@/features/ranking/share-daily';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/services/api/client';
import { reportQuestion } from '@/services/api/endpoints';
import { useSession } from '@/stores/session';

import { ChoiceButton, type ChoiceTone } from './choice-button';
import { Countdown } from './countdown';
import type { RoundState } from './round-reducer';
import { shouldPromptShare } from './share-prompt';
import { useTopSpace } from './use-top-space';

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
  const paddingTop = useTopSpace();
  const { result, choices, text } = view;
  const { my } = result;
  const [sharePrompt] = useState(() => shouldPromptShare(result.roundId));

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
    <ScrollView contentContainerStyle={[styles.wrap, { paddingTop }]} showsVerticalScrollIndicator={false}>
      <ThemedText type="subtitle" style={[styles.center, { color: my.status === 'correct' ? theme.success : theme.danger }]}>
        {HEADLINE[my.status]}
      </ThemedText>

      {sharePrompt && (
        <ThemedView type="backgroundElement" style={styles.share}>
          <ThemedText type="smallBold" style={styles.shareText}>
            21시 대결이 끝났어요.{'\n'}오늘 순위를 알려 보세요
          </ThemedText>
          <Button title="공유" onPress={() => void shareDaily()} />
        </ThemedView>
      )}

      {text && <ThemedText style={styles.center}>{text}</ThemedText>}
      {choices && (
        <View style={styles.choices}>
          {choices.map((c, i) => (
            <ChoiceButton key={i} index={i} label={c} tone={toneOf(i)} disabled compact />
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

      <View style={styles.next}>
        <ThemedText type="small" themeColor="textSecondary">
          다음 문제까지
        </ThemedText>
        <Countdown deadline={view.deadline} totalMs={ROUND_MS - PHASE_OFFSETS.close} compact showBar={false} />
      </View>

      <ReportButton roundId={result.roundId} />
    </ScrollView>
  );
}

const REPORT_TEXT = { idle: '문제 신고', sending: '신고하는 중…', done: '신고했어요. 확인할게요' };

/** 문제 신고 (기획안 2.4·8.5). 한 회차에 한 번 */
function ReportButton({ roundId }: { roundId: string }) {
  const token = useSession((s) => s.token);
  const [state, setState] = useState<keyof typeof REPORT_TEXT>('idle');

  async function send(reason: ReportReason) {
    if (!token) return;
    setState('sending');
    try {
      await reportQuestion(token, { roundId, reason });
      setState('done');
    } catch (e) {
      setState('idle');
      Alert.alert('신고하지 못했어요', errorMessage(e));
    }
  }

  // Android 알림창은 버튼을 3개까지만 보여 줌
  const ask = () =>
    Alert.alert('문제 신고', '어떤 점이 잘못됐나요?', [
      { text: '취소', style: 'cancel' },
      { text: REPORT_REASON_LABEL.inappropriate, onPress: () => void send('inappropriate') },
      { text: REPORT_REASON_LABEL.error, onPress: () => void send('error') },
    ]);

  return (
    <Pressable accessibilityRole="button" disabled={state !== 'idle'} onPress={ask}>
      <ThemedText type="small" themeColor="textSecondary" style={[styles.center, styles.report, state === 'idle' && styles.link]}>
        {REPORT_TEXT[state]}
      </ThemedText>
    </Pressable>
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
  wrap: { gap: 16 },
  next: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  center: { textAlign: 'center' },
  share: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, padding: 12, paddingLeft: 16 },
  shareText: { flex: 1 },
  choices: { gap: 8 },
  card: { flexDirection: 'row', justifyContent: 'space-between', borderRadius: 16, padding: 16 },
  stat: { alignItems: 'center', gap: 2 },
  statValue: { fontVariant: ['tabular-nums'] },
  report: { paddingVertical: 8 },
  link: { textDecorationLine: 'underline' },
});
