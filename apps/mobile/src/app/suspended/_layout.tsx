/**
 * 이용 정지 안내와, 거기서 여는 문의하기 (기획안 8.4).
 * 문의하기를 정상 계정의 화면과 같이 쓰면 라우터가 정지 안내보다 문의하기를 먼저 고르므로 따로 묶음
 */
import { Stack } from 'expo-router';

export default function SuspendedLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="inquiry" options={{ headerShown: true, title: '문의하기' }} />
    </Stack>
  );
}
