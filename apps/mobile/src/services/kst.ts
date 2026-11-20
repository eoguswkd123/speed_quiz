/**
 * 한국 표준시(KST, UTC+9, 서머타임 없음) 기준 시·분.
 * "21시 대결"은 서비스 기준 시각이라 기기 시간대와 무관하게 KST로 판단.
 */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function kstTime(epochMs: number = Date.now()): { hour: number; minute: number } {
  const d = new Date(epochMs + KST_OFFSET_MS);
  return { hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}
