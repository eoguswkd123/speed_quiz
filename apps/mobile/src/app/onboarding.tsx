/** 처음 설정 (1회): 닉네임, 연령대, 약관 동의 (기획안 3.3·9.1) */
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AGE_BAND_LABEL, AgeBandSchema, ProfileRequestSchema, type AgeBand } from '@speed-quiz/protocol';

import { Button } from '@/components/button';
import { NicknameInput } from '@/components/nickname-input';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { openPage } from '@/features/support/links';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/services/api/client';
import { putProfile } from '@/services/api/endpoints';
import { useSession } from '@/stores/session';

/** 연령대 목록·이름은 packages/protocol 기준 (DB enum과 같은 값) */
const AGE_BANDS: { value: AgeBand; label: string }[] = AgeBandSchema.options.map((value) => ({
  value,
  label: AGE_BAND_LABEL[value],
}));

export default function OnboardingScreen() {
  const theme = useTheme();
  const { token, setMe, leaveUnder14 } = useSession();
  const [nickname, setNickname] = useState('');
  const [ageBand, setAgeBand] = useState<AgeBand | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const blocked = ageBand === 'under14';
  const valid = ProfileRequestSchema.shape.nickname.safeParse(nickname).success && ageBand !== null && !blocked;

  const submit = async () => {
    if (!token || !ageBand) return;
    setBusy(true);
    setError(null);
    try {
      if (blocked) await leaveUnder14();
      else setMe(await putProfile(token, { nickname: nickname.trim(), ageBand, agreedToTerms: true }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
        <ThemedText type="subtitle">처음 설정</ThemedText>

        <View style={styles.section}>
          <NicknameInput value={nickname} onChange={setNickname} />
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
              만 14세 미만은 이용할 수 없어요. 확인을 누르면 로그인하면서 저장한 정보를 바로 지워요.
            </ThemedText>
          )}
        </View>

        {!blocked && (
          <ThemedText type="small" themeColor="textSecondary">
            시작하면{' '}
            <ThemedText type="small" style={styles.link} accessibilityRole="link" onPress={() => void openPage('terms')}>
              이용약관
            </ThemedText>
            과{' '}
            <ThemedText type="small" style={styles.link} accessibilityRole="link" onPress={() => void openPage('privacy')}>
              개인정보처리방침
            </ThemedText>
            에 동의하는 것으로 봐요.
          </ThemedText>
        )}

        {error && (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {error}
          </ThemedText>
        )}
        <Button title={blocked ? '확인' : '동의하고 시작'} onPress={() => void submit()} disabled={!valid && !blocked} loading={busy} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 24, paddingVertical: 24 },
  section: { gap: 10 },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  link: { textDecorationLine: 'underline' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
});
