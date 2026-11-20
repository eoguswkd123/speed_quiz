/**
 * 부팅 게이트: 로그인 → 처음 설정 → 탈퇴 유예 확인 → 메인 (기획안 9.1)
 * 상태에 맞지 않는 화면은 Stack.Protected로 막혀 자동으로 맞는 화면으로 이동.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { useSession } from '@/stores/session';

void SplashScreen.preventAutoHideAsync();
const queryClient = new QueryClient();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const { hydrated, token, me, hydrate } = useSession();

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (hydrated) void SplashScreen.hideAsync();
  }, [hydrated]);

  if (!hydrated) return null;

  const signedIn = token !== null && me !== null;
  const onboarded = signedIn && me.onboarded;
  const pending = signedIn && me.status === 'withdrawal_pending';

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="login" />
          </Stack.Protected>
          <Stack.Protected guard={signedIn && pending}>
            <Stack.Screen name="withdrawal-pending" />
          </Stack.Protected>
          <Stack.Protected guard={signedIn && !pending && !onboarded}>
            <Stack.Screen name="onboarding" />
          </Stack.Protected>
          <Stack.Protected guard={signedIn && !pending && onboarded}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="notices" options={{ headerShown: true, title: '알림' }} />
          </Stack.Protected>
        </Stack>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
