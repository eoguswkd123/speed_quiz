/** 닉네임 변경 (기획안 9.1). 금칙어·중복은 서버가 확인 */
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { NicknameSchema } from '@speed-quiz/protocol';

import { Button } from '@/components/button';
import { NicknameInput } from '@/components/nickname-input';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/services/api/client';
import { putNickname } from '@/services/api/endpoints';
import { queryClient } from '@/services/query-client';
import { useSession } from '@/stores/session';

export default function NicknameScreen() {
  const theme = useTheme();
  const token = useSession((s) => s.token);
  const current = useSession((s) => s.me?.nickname ?? '');
  const setMe = useSession((s) => s.setMe);
  const [nickname, setNickname] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = NicknameSchema.safeParse(nickname);
  const valid = parsed.success && parsed.data !== current;

  const submit = async () => {
    if (!token || !parsed.success) return;
    setBusy(true);
    setError(null);
    try {
      setMe(await putNickname(token, { nickname: parsed.data }));
      void queryClient.invalidateQueries({ queryKey: ['ranking'] }); // 랭킹에도 새 닉네임이 보이게
      router.back();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
        <View style={styles.section}>
          <NicknameInput value={nickname} onChange={setNickname} autoFocus />
        </View>
        {error && (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {error}
          </ThemedText>
        )}
        <Button title="변경하기" onPress={() => void submit()} disabled={!valid} loading={busy} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 24, paddingVertical: 24 },
  section: { gap: 10 },
});
