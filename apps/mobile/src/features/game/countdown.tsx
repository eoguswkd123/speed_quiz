/**
 * 남은 시간 표시. 그리기만 함 — 0이 돼도 화면을 바꾸지 않고 서버 메시지를 기다림.
 */
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { now, remainingUntil } from '@/services/clock';

interface Props {
  deadline: number;
  totalMs: number;
  /** 큰 숫자 대신 "n초" 한 줄만 */
  compact?: boolean;
  showBar?: boolean;
}

export function Countdown({ deadline, totalMs, compact, showBar = true }: Props) {
  const theme = useTheme();
  const [left, setLeft] = useState(() => remainingUntil(deadline));
  const progress = useSharedValue(Math.min(1, remainingUntil(deadline) / totalMs));

  useEffect(() => {
    const r = remainingUntil(deadline);
    progress.value = Math.min(1, r / totalMs);
    progress.value = withTiming(0, { duration: r, easing: Easing.linear });
    const id = setInterval(() => setLeft(remainingUntil(deadline, now())), 100);
    return () => clearInterval(id);
  }, [deadline, totalMs, progress]);

  const barStyle = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  const seconds = Math.ceil(left / 1000);

  return (
    <View style={styles.wrap}>
      <ThemedText type={compact ? 'smallBold' : 'subtitle'} style={styles.num}>
        {seconds}초
      </ThemedText>
      {showBar && (
        <View style={[styles.track, { backgroundColor: theme.backgroundElement }]}>
          <Animated.View style={[styles.bar, { backgroundColor: theme.primary }, barStyle]} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 8, alignSelf: 'stretch' },
  num: { fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', alignSelf: 'stretch' },
  bar: { height: 6, borderRadius: 3 },
});
