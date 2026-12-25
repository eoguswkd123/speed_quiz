/** 설정 탭: 닉네임, 문의, 고지, 탈퇴(7일 유예), 알림 (기획안 9.1) */
import { Link } from 'expo-router';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { useNotices } from '@/features/notices/use-notices';
import { openContact, openPage } from '@/features/support/links';
import { errorMessage } from '@/services/api/client';
import { withdraw } from '@/services/api/endpoints';
import { API_URL, CONTACT_EMAIL } from '@/services/config';
import { useSession } from '@/stores/session';

export default function SettingsScreen() {
  const me = useSession((s) => s.me);
  const token = useSession((s) => s.token);
  const setMe = useSession((s) => s.setMe);
  const signOut = useSession((s) => s.signOut);
  const { unread } = useNotices();

  const doWithdraw = async () => {
    if (!token) return;
    try {
      setMe(await withdraw(token));
    } catch (e) {
      Alert.alert('탈퇴하지 못했어요', errorMessage(e));
    }
  };

  const confirmWithdraw = () =>
    Alert.alert('탈퇴할까요?', '7일 동안은 앱을 켜서 취소할 수 있어요. 7일이 지나면 정보가 파기돼요.', [
      { text: '취소', style: 'cancel' },
      { text: '탈퇴', style: 'destructive', onPress: () => void doWithdraw() },
    ]);

  return (
    <Screen>
      <View style={[styles.wrap, { paddingBottom: BottomTabInset + Spacing.three }]}>
        <ThemedView type="backgroundElement" style={styles.card}>
          <ThemedText type="small" themeColor="textSecondary">
            닉네임
          </ThemedText>
          <ThemedText type="subtitle">{me?.nickname}</ThemedText>
          <Link href="/nickname" style={styles.change}>
            <ThemedText type="small">닉네임 변경</ThemedText>
          </Link>
        </ThemedView>

        <Link href="/notices">
          <ThemedText>알림 보기{unread.count > 0 ? ` 🔔 ${unread.count}` : ''}</ThemedText>
        </Link>
        {CONTACT_EMAIL ? (
          <ThemedText accessibilityRole="link" onPress={() => void openContact()}>
            문의하기
          </ThemedText>
        ) : (
          <ThemedText themeColor="textSecondary">문의하기 (준비 중)</ThemedText>
        )}
        <ThemedText accessibilityRole="link" onPress={() => void openPage('terms')}>
          이용약관
        </ThemedText>
        <ThemedText accessibilityRole="link" onPress={() => void openPage('privacy')}>
          개인정보처리방침
        </ThemedText>

        <View style={styles.spacer} />
        <Button title="탈퇴하기" variant="danger" onPress={confirmWithdraw} />
        {__DEV__ && (
          <>
            <Button title="로그아웃 (개발용)" variant="secondary" onPress={() => void signOut()} />
            <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
              서버 {API_URL}
            </ThemedText>
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, gap: 16, paddingTop: 24 },
  card: { borderRadius: 16, padding: 16, gap: 4 },
  change: { textDecorationLine: 'underline', paddingVertical: 8 },
  spacer: { flex: 1 },
  center: { textAlign: 'center' },
});
