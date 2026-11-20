/** 탈퇴 유예 중 진입: 취소를 눌러야만 철회 (기획안 5.2 — 자동 로그인만으로 철회되지 않게) */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { errorMessage } from '@/services/api/client';
import { cancelWithdraw } from '@/services/api/endpoints';
import { useSession } from '@/stores/session';

export default function WithdrawalPendingScreen() {
  const token = useSession((s) => s.token);
  const setMe = useSession((s) => s.setMe);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cancel = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      setMe(await cancelWithdraw(token));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen center>
      <View style={styles.wrap}>
        <ThemedText type="subtitle">탈퇴를 취소할까요?</ThemedText>
        <ThemedText themeColor="textSecondary">
          탈퇴 신청 후 7일이 지나면 정보가 파기돼요. 취소하면 기록이 그대로 돌아와요.
        </ThemedText>
        {error && (
          <ThemedText type="small" themeColor="danger">
            {error}
          </ThemedText>
        )}
        <Button title="탈퇴 취소하고 계속하기" onPress={() => void cancel()} loading={busy} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ wrap: { gap: 20 } });
