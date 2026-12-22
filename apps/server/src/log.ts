export function log(msg: string): void {
  console.log(`[${new Date().toLocaleTimeString('ko-KR', { hour12: false })}] ${msg}`);
}

export function logError(what: string, e: unknown): void {
  console.error(`[${new Date().toLocaleTimeString('ko-KR', { hour12: false })}] 오류: ${what}`, e);
}
