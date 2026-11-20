/**
 * react-query 공용 클라이언트. RN에는 브라우저 focus/online 이벤트가 없으므로
 * 앱 상태(AppState)를 focusManager에 연결 → 백그라운드에서는 폴링·재조회를 멈춤.
 */
import { focusManager, QueryClient } from '@tanstack/react-query';
import { AppState, Platform } from 'react-native';

export const queryClient = new QueryClient();

if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
}
