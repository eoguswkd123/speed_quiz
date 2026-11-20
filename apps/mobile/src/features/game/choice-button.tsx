import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

export type ChoiceTone = 'idle' | 'selected' | 'correct' | 'wrong' | 'dimmed';

interface Props {
  label: string;
  index: number;
  tone: ChoiceTone;
  disabled: boolean;
  /** onPressIn 시각으로 측정 — 손가락이 닿은 순간 (onPress는 손을 뗄 때라 느림) */
  onPressIn?: (index: number) => void;
}

export function ChoiceButton({ label, index, tone, disabled, onPressIn }: Props) {
  const theme = useTheme();
  const bg =
    tone === 'selected'
      ? theme.primary
      : tone === 'correct'
        ? theme.success
        : tone === 'wrong'
          ? theme.danger
          : theme.backgroundElement;
  const fg = tone === 'idle' || tone === 'dimmed' ? theme.text : theme.onPrimary;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${index + 1}번 ${label}`}
      disabled={disabled}
      onPressIn={() => onPressIn?.(index)}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg, opacity: tone === 'dimmed' ? 0.45 : pressed ? 0.8 : 1 },
      ]}>
      <ThemedText style={[styles.label, { color: fg }]} numberOfLines={1} adjustsFontSizeToFit>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { minHeight: 64, borderRadius: 16, justifyContent: 'center', paddingHorizontal: 20 },
  label: { fontSize: 20, fontWeight: 700, textAlign: 'center' },
});
