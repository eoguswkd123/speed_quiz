/**
 * 부팅 게이트: 로그인 → 이용 정지 / 탈퇴 유예 확인 → 처음 설정 → 메인 (기획안 9.1)
 * 상태에 맞지 않는 화면은 Stack.Protected로 막혀 자동으로 맞는 화면으로 이동.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { queryClient } from '@/services/query-client';
import { useSession } from '@/stores/session';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const hydrated = useSession((s) => s.hydrated);
  const token = useSession((s) => s.token);
  const me = useSession((s) => s.me);
  const hydrate = useSession((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (hydrated) void SplashScreen.hideAsync();
  }, [hydrated]);

  if (!hydrated) return null;

  const signedIn = token !== null && me !== null;
  const suspended = signedIn && me.status === 'suspended';
  const pending = signedIn && me.status === 'withdrawal_pending';
  const active = signedIn && !suspended && !pending;
  const onboarded = active && me.onboarded;

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="login" />
          </Stack.Protected>
          <Stack.Protected guard={suspended}>
            <Stack.Screen name="suspended" />
          </Stack.Protected>
          <Stack.Protected guard={pending}>
            <Stack.Screen name="withdrawal-pending" />
          </Stack.Protected>
          <Stack.Protected guard={active && !onboarded}>
            <Stack.Screen name="onboarding" />
          </Stack.Protected>
          <Stack.Protected guard={onboarded}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="nickname" options={{ headerShown: true, title: '닉네임 변경' }} />
            <Stack.Screen name="notices" options={{ headerShown: true, title: '알림' }} />
            <Stack.Screen name="inquiry" options={{ headerShown: true, title: '문의하기' }} />
          </Stack.Protected>
        </Stack>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
