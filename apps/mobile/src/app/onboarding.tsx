/** 처음 설정 (1회): 닉네임, 연령대, 약관 동의 (기획안 3.3·9.1) */
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import type { AgeBand } from '@speed-quiz/protocol';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/services/api/client';
import { putProfile } from '@/services/api/endpoints';
import { useSession } from '@/stores/session';

const AGE_BANDS: { value: AgeBand; label: string }[] = [
  { value: 'under14', label: '만 14세 미만' },
  { value: '14to18', label: '만 14~18세' },
  { value: '19to29', label: '만 19~29세' },
  { value: '30to39', label: '만 30~39세' },
  { value: '40plus', label: '만 40세 이상' },
];

export default function OnboardingScreen() {
  const theme = useTheme();
  const { token, setMe } = useSession();
  const [nickname, setNickname] = useState('');
  const [ageBand, setAgeBand] = useState<AgeBand | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const blocked = ageBand === 'under14';
  const valid = nickname.trim().length >= 2 && nickname.trim().length <= 10 && ageBand !== null && !blocked;

  const submit = async () => {
    if (!token || !ageBand) return;
    setBusy(true);
    setError(null);
    try {
      setMe(await putProfile(token, { nickname: nickname.trim(), ageBand, agreedToTerms: true }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
        <ThemedText type="subtitle">처음 설정</ThemedText>

        <View style={styles.section}>
          <ThemedText type="smallBold">닉네임 (2~10자, 랭킹에 공개)</ThemedText>
          <TextInput
            value={nickname}
            onChangeText={setNickname}
            maxLength={10}
            placeholder="닉네임"
            placeholderTextColor={theme.textSecondary}
            autoCorrect={false}
            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
          />
        </View>

        <View style={styles.section}>
          <ThemedText type="smallBold">연령대 (공개되지 않아요)</ThemedText>
          {AGE_BANDS.map((b) => (
            <Pressable
              key={b.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: ageBand === b.value }}
              onPress={() => setAgeBand(b.value)}
              style={styles.radioRow}>
              <View style={[styles.radio, { borderColor: theme.primary }]}>
                {ageBand === b.value && <View style={[styles.radioDot, { backgroundColor: theme.primary }]} />}
              </View>
              <ThemedText>{b.label}</ThemedText>
            </Pressable>
          ))}
          {blocked && (
            <ThemedText type="small" style={{ color: theme.danger }}>
              만 14세 미만은 이용할 수 없어요.
            </ThemedText>
          )}
        </View>

        <ThemedText type="small" themeColor="textSecondary">
          {/* TODO: 고지 웹 페이지 URL이 생기면 링크로 (기획안 5.5) */}
          시작하면 이용약관과 개인정보처리방침에 동의하는 것으로 봐요.
        </ThemedText>

        {error && (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {error}
          </ThemedText>
        )}
        <Button title="동의하고 시작" onPress={() => void submit()} disabled={!valid} loading={busy} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 24, paddingVertical: 24 },
  section: { gap: 10 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17 },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
});
