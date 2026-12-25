import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

export type ChoiceTone = 'idle' | 'selected' | 'correct' | 'wrong' | 'dimmed';

interface Props {
  label: string;
  index: number;
  tone: ChoiceTone;
  disabled: boolean;
  /** 누를 일이 없는 결과 화면에서는 낮게 */
  compact?: boolean;
  /** 세로가 짧은 폰의 문제 화면. 누르기 편한 높이(48 이상)는 지킴 */
  short?: boolean;
  /** onPressIn 시각으로 측정 — 손가락이 닿은 순간 (onPress는 손을 뗄 때라 느림) */
  onPressIn?: (index: number) => void;
}

export function ChoiceButton({ label, index, tone, disabled, compact, short, onPressIn }: Props) {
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
        compact && styles.compact,
        short && styles.short,
        { backgroundColor: bg, opacity: tone === 'dimmed' ? 0.45 : pressed ? 0.8 : 1 },
      ]}>
      <ThemedText style={[styles.label, short && styles.labelShort, { color: fg }]} numberOfLines={1} adjustsFontSizeToFit>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { minHeight: 64, borderRadius: 16, justifyContent: 'center', paddingHorizontal: 20 },
  compact: { minHeight: 44, borderRadius: 12 },
  short: { minHeight: 52 },
  label: { fontSize: 20, fontWeight: 700, textAlign: 'center' },
  labelShort: { fontSize: 18 },
});
