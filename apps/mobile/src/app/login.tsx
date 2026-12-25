/** 시작 화면: Play 게임즈 자동 로그인. 실패 시 안내 + 다시 시도 (기획안 9.1, 게스트 없음) */
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { ApiError } from '@/services/api/client';
import { canDevSignIn, isPlayGamesAvailable, signInDev, signInWithPlayGames } from '@/features/auth/sign-in';
import { API_URL } from '@/services/config';
import { useSession } from '@/stores/session';

export default function LoginScreen() {
  const signIn = useSession((s) => s.signIn);
  const under14 = useSession((s) => s.under14);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (fn: typeof signInDev) => {
      setBusy(true);
      setError(null);
      try {
        const { token, me } = await fn();
        await signIn(token, me);
      } catch (e) {
        setError(loginErrorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    [signIn],
  );

  // 자동 로그인 (개발 빌드에서만 — Expo Go는 버튼으로)
  useEffect(() => {
    // 마운트 시 1회 외부(Play 게임즈) 로그인 시작 — 진행 표시(busy)를 켜는 것은 의도된 동작
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isPlayGamesAvailable && !under14) void run(signInWithPlayGames);
  }, [run, under14]);

  if (under14) {
    return (
      <Screen center>
        <ThemedText style={styles.center}>만 14세 미만은 이용할 수 없어요.{'\n'}로그인하면서 저장한 정보는 모두 지웠어요.</ThemedText>
      </Screen>
    );
  }

  return (
    <Screen center>
      <View style={styles.wrap}>
        <ThemedText type="title" style={styles.center}>
          스피드 퀴즈
        </ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.center}>
          30초마다 모두에게 같은 문제.{'\n'}맞히면 100점, 순위는 밀리초로.
        </ThemedText>

        {error && (
          <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
            {error}
          </ThemedText>
        )}

        {isPlayGamesAvailable && (
          <Button title="Play 게임즈로 다시 시도" onPress={() => void run(signInWithPlayGames)} loading={busy} />
        )}
        {canDevSignIn && (
          <>
            <Button
              title="개발용 로그인"
              variant={isPlayGamesAvailable ? 'secondary' : 'primary'}
              onPress={() => void run(signInDev)}
              loading={busy}
            />
            <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
              개발 모드 · 서버 {API_URL}
            </ThemedText>
          </>
        )}
      </View>
    </Screen>
  );
}

/** 서버·네트워크 오류는 그대로 보여 주고, Play SDK 오류는 출시 빌드에서 안내 문구로 바꿈 */
function loginErrorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (__DEV__ || !isPlayGamesAvailable) return e instanceof Error ? e.message : String(e);
  return 'Play 게임즈 로그인이 필요합니다';
}

const styles = StyleSheet.create({
  wrap: { gap: 20 },
  center: { textAlign: 'center' },
});
