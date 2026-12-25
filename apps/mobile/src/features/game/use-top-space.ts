import { useWindowDimensions } from 'react-native';

/** 상태 표시줄·탭·화면 여백(약 158) + 가장 긴 보통 내용(약 542) */
const NEEDED = 700;
/** 작은 폰에서도 남겨 두는 위 여백 */
const MIN_TOP = 16;

/**
 * 게임 세 화면의 맨 윗줄(남은 시간, "정답!")이 같은 높이에서 시작하게 하는 위 여백.
 * 화면 높이의 15%. 작은 폰에서는 아래가 잘리지 않게 줄임
 */
export function useTopSpace(): number {
  const { height } = useWindowDimensions();
  return Math.max(MIN_TOP, Math.min(height * 0.15, height - NEEDED));
}

/** 세로가 짧아 문제 화면이 보통 크기로는 다 들어가지 않는 폰인지 (예: 360 × 640). 글자·버튼·간격을 줄여서 보여 줌 */
export function useShortScreen(): boolean {
  return useWindowDimensions().height < NEEDED + MIN_TOP;
}
