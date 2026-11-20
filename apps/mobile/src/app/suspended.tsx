/** 이용 정지 상태로 진입: 안내 + 상태 다시 확인 (기획안 9.1 — 제재 사유·기간은 알림 API 연결 후 표시) */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useSession } from '@/stores/session';

export default function SuspendedScreen() {
  const refreshMe = useSession((s) => s.refreshMe);
  const signOut = useSession((s) => s.signOut);
  const [busy, setBusy] = useState(false);

  const recheck = async () => {
    setBusy(true);
    try {
      await refreshMe();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen center>
      <View style={styles.wrap}>
        <ThemedText type="subtitle">이용이 정지된 계정이에요</ThemedText>
        <ThemedText themeColor="textSecondary">
          운영 정책 위반으로 이용이 제한됐어요. 정지 기간이 끝나면 다시 이용할 수 있어요.
        </ThemedText>
        <Button title="상태 다시 확인" onPress={() => void recheck()} loading={busy} />
        {__DEV__ && <Button title="로그아웃 (개발용)" variant="secondary" onPress={() => void signOut()} />}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ wrap: { gap: 20 } });
