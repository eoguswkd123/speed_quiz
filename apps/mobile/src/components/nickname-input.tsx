/** 닉네임 입력칸 (처음 설정·닉네임 변경 공용) */
import { StyleSheet, TextInput } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

import { ThemedText } from './themed-text';

export function NicknameInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const theme = useTheme();
  return (
    <>
      <ThemedText type="smallBold">닉네임 (랭킹에 공개)</ThemedText>
      <TextInput
        value={value}
        onChangeText={onChange}
        maxLength={10}
        placeholder="닉네임"
        placeholderTextColor={theme.textSecondary}
        autoCorrect={false}
        autoCapitalize="none"
        autoFocus={autoFocus}
        style={[styles.input, { color: theme.text, borderColor: theme.border }]}
      />
      <ThemedText type="small" themeColor="textSecondary">
        한글·영문·숫자 2~10자 (띄어쓰기 없이)
      </ThemedText>
    </>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17 },
});
