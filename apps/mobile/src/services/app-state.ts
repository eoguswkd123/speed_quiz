import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

interface Handlers {
  /** 백그라운드 → 화면으로 돌아옴: 자동 재연결 (아키텍처 2.4) */
  onForeground?: () => void;
  /** 화면을 떠남: 이탈 표시 */
  onBackground?: () => void;
}

export function useAppStateChange(handlers: Handlers): void {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    let prev: AppStateStatus | string | null | undefined = AppState.currentState;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && prev !== 'active') ref.current.onForeground?.();
      if (next === 'background') ref.current.onBackground?.();
      prev = next;
    });
    return () => sub.remove();
  }, []);
}
