/** 문의하기 (기획안 8.4). 답변은 알림 화면으로 옴. 정지된 계정은 여기서 이의를 신청 */
import Constants from 'expo-constants';
import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput } from 'react-native';
import { INQUIRY_MAX } from '@speed-quiz/protocol';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/services/api/client';
import { sendInquiry } from '@/services/api/endpoints';
import { useSession } from '@/stores/session';

export default function InquiryScreen() {
  const theme = useTheme();
  const token = useSession((s) => s.token);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = body.trim();

  const submit = async () => {
    if (!token || !text) return;
    setBusy(true);
    setError(null);
    try {
      await sendInquiry(token, { body: text, appVersion: Constants.expoConfig?.version ?? '' });
      setSent(true);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Screen center>
        <ThemedText style={styles.center}>문의를 보냈어요.{'\n'}답변이 오면 알림에서 볼 수 있어요.</ThemedText>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
        <ThemedText type="small" themeColor="textSecondary">
          보통 영업일 3일 안에 답하고, 답변은 알림에서 볼 수 있어요. 전화번호 같은 개인정보는 적지 마세요.
        </ThemedText>
        <TextInput
          value={body}
          onChangeText={setBody}
          multiline
          maxLength={INQUIRY_MAX}
          placeholder="궁금한 점이나 불편한 점을 적어 주세요"
          placeholderTextColor={theme.textSecondary}
          accessibilityLabel="문의 내용"
          style={[styles.input, { color: theme.text, borderColor: theme.border }]}
        />
        {error && (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {error}
          </ThemedText>
        )}
        <Button title="보내기" onPress={() => void submit()} disabled={!text} loading={busy} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 16, paddingVertical: 24 },
  center: { textAlign: 'center' },
  input: { minHeight: 160, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, textAlignVertical: 'top' },
});
