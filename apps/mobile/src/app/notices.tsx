/** 알림: 제재 사유·기간, 서비스 공지 (기획안 9.1). 서버 연결 후 목록 API로 채움 */
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';

export default function NoticesScreen() {
  return (
    <Screen>
      <ThemedText themeColor="textSecondary" style={{ paddingTop: 24 }}>
        새 알림이 없어요.
      </ThemedText>
    </Screen>
  );
}
