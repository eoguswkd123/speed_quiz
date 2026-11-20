/** 게임 탭: 대기 → 답안 → 결과를 서버 메시지대로 돈다 (기획안 8.1, 아키텍처 2.2) */
import { useKeepAwake } from 'expo-keep-awake';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { QuizView } from '@/features/game/quiz-view';
import { ResultView } from '@/features/game/result-view';
import { useRound } from '@/features/game/use-round';
import { WaitView } from '@/features/game/wait-view';
import { BottomTabInset } from '@/constants/theme';

export default function GameScreen() {
  useKeepAwake(); // 게임 중 화면 꺼짐 방지
  const { state, status, answer } = useRound();

  return (
    <Screen>
      <View style={[styles.body, { paddingBottom: BottomTabInset }]}>
        {status !== 'open' && (
          <ThemedText type="small" themeColor="textSecondary" style={styles.banner}>
            {status === 'connecting' ? '연결 중…' : '연결이 끊겼어요. 다시 연결하는 중…'}
          </ThemedText>
        )}
        {state.phase === 'connecting' && <ActivityIndicator style={styles.body} />}
        {state.phase === 'wait' && <WaitView view={state} />}
        {state.phase === 'quiz' && <QuizView key={state.roundId} quiz={state} onAnswer={answer} />}
        {state.phase === 'result' && <ResultView key={state.result.roundId} view={state} />}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  banner: { textAlign: 'center', paddingTop: 8 },
});
