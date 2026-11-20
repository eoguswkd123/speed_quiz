import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** 화면 공통 틀: 안전 영역 + 배경 + 좌우 여백 */
export function Screen({ children, center }: { children: ReactNode; center?: boolean }) {
  const theme = useTheme();
  return (
    <SafeAreaView
      style={[styles.wrap, { backgroundColor: theme.background }, center && styles.center]}
      edges={['top', 'left', 'right']}>
      {children}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, paddingHorizontal: Spacing.four, paddingBottom: Spacing.four },
  center: { justifyContent: 'center' },
});
