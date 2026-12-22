/** 게임 탭: 대기 → 답안 → 결과를 서버 메시지대로 돈다 (기획안 8.1, 아키텍처 2.2) */
import { useKeepAwake } from 'expo-keep-awake';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { QuizView } from '@/features/game/quiz-view';
import { ResultView } from '@/features/game/result-view';
import { useRound } from '@/features/game/use-round';
import { WaitView } from '@/features/game/wait-view';
import { BottomTabInset } from '@/constants/theme';

export default function GameScreen() {
  useKeepAwake(); // 게임 중 화면 꺼짐 방지
  const { state, status, stopReason, answer, reconnect } = useRound();

  if (status === 'stopped') {
    return (
      <Screen center>
        <View style={styles.stopped}>
          <ThemedText style={styles.center}>
            {stopReason === 'update'
              ? '새 버전이 나왔어요. 스토어에서 앱을 업데이트해 주세요.'
              : stopReason === 'replaced'
                ? '다른 기기에서 접속 중이에요.'
                : '연결이 종료됐어요.'}
          </ThemedText>
          {stopReason !== 'update' && <Button title="이 기기에서 계속하기" onPress={reconnect} />}
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={[styles.body, { paddingBottom: BottomTabInset }]}>
        {status !== 'open' && (
          <ThemedText type="small" themeColor="textSecondary" style={styles.banner}>
            {status === 'closed' ? '연결이 끊겼어요. 다시 연결하는 중…' : '연결 중…'}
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
  stopped: { gap: 20 },
  center: { textAlign: 'center' },
});
