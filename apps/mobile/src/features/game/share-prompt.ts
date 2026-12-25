/** 21시 대결이 끝난 뒤(22시 직후) 첫 결과 화면에만 순위 공유를 안내 (기획안 9.1·10.3) */
import { kstTime } from '@/services/kst';

/** 이보다 늦게 들어온 사람에게는 보여 주지 않음 */
const UNTIL_MINUTE = 10;
const HOUR_MS = 60 * 60 * 1000;

let shown = { roundId: '', at: -Infinity };

/** 같은 회차로 다시 물으면(연결이 끊겨 화면을 다시 그림) 같은 답 */
export function shouldPromptShare(roundId: string, now = Date.now()): boolean {
  const { hour, minute } = kstTime(now);
  if (hour !== 22 || minute >= UNTIL_MINUTE) return false;
  if (now - shown.at > HOUR_MS) shown = { roundId, at: now };
  return shown.roundId === roundId;
}
