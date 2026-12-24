const format = (options: Intl.DateTimeFormatOptions) => (iso: string) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', ...options });

/** 2026. 12. 24. 오후 9:10 */
export const dateTime = format({ dateStyle: 'medium', timeStyle: 'short' });
/** 12. 24. 오후 9:10:05 */
export const dateTimeSeconds = format({ month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });

/** 412 → 0.412초 */
export const seconds = (ms: number | null) => (ms === null ? '-' : `${(ms / 1000).toFixed(3)}초`);
