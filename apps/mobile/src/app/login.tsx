/** 시작 화면: Play 게임즈 자동 로그인. 실패 시 안내 + 다시 시도 (기획안 9.1, 게스트 없음) */
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { canDevSignIn, isPlayGamesAvailable, signInDev, signInWithPlayGames } from '@/features/auth/sign-in';
import { API_URL } from '@/services/config';
import { useSession } from '@/stores/session';

export default function LoginScreen() {
  const signIn = useSession((s) => s.signIn);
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
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [signIn],
  );

  // 자동 로그인 (개발 빌드에서만 — Expo Go는 버튼으로)
  useEffect(() => {
    if (isPlayGamesAvailable) void run(signInWithPlayGames);
  }, [run]);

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
            {isPlayGamesAvailable ? 'Play 게임즈 로그인이 필요합니다' : error}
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

const styles = StyleSheet.create({
  wrap: { gap: 20 },
  center: { textAlign: 'center' },
});
