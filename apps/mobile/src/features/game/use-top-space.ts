import { useWindowDimensions } from 'react-native';

/** 상태 표시줄·탭·화면 여백(약 158) + 가장 긴 보통 내용(약 518) */
const NEEDED = 676;

/**
 * 게임 세 화면의 맨 윗줄(남은 시간, "정답!")이 같은 높이에서 시작하게 하는 위 여백.
 * 화면 높이의 15%. 작은 폰에서는 아래가 잘리지 않게 줄임
 */
export function useTopSpace(): number {
  const { height } = useWindowDimensions();
  return Math.max(16, Math.min(height * 0.15, height - NEEDED));
}
