/** 이용 정지 상태로 진입: 사유·기간 안내 + 상태 다시 확인 (기획안 8.3·9.1) */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { NoticeList } from '@/features/notices/notice-list';
import { useNotices } from '@/features/notices/use-notices';
import { openContact } from '@/features/support/links';
import { CONTACT_EMAIL } from '@/services/config';
import { useSession } from '@/stores/session';

export default function SuspendedScreen() {
  const refreshMe = useSession((s) => s.refreshMe);
  const signOut = useSession((s) => s.signOut);
  const { list } = useNotices(true);
  const [busy, setBusy] = useState(false);

  const recheck = async () => {
    setBusy(true);
    try {
      await Promise.all([refreshMe(), list.refetch()]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={styles.header}>
        <ThemedText type="subtitle">이용이 정지된 계정이에요</ThemedText>
        <ThemedText themeColor="textSecondary">
          운영 정책 위반으로 이용이 제한됐어요. 정지 기간이 끝나면 다시 이용할 수 있어요.
        </ThemedText>
      </View>
      <View style={styles.list}>
        <NoticeList list={list} />
      </View>
      <View style={styles.footer}>
        <Button title="상태 다시 확인" onPress={() => void recheck()} loading={busy} />
        {/* 이의 신청 (기획안 8.4). 정지되면 설정 탭에 들어갈 수 없어 여기에도 둠 */}
        <Button
          title={CONTACT_EMAIL ? '문의하기' : '문의하기 (준비 중)'}
          variant="secondary"
          disabled={!CONTACT_EMAIL}
          onPress={() => void openContact()}
        />
        {__DEV__ && <Button title="로그아웃 (개발용)" variant="secondary" onPress={() => void signOut()} />}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: 12, paddingTop: 48 },
  list: { flex: 1 },
  footer: { gap: 12 },
});
