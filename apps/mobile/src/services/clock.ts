/**
 * 단조 시계 (기기 시각 변경에 영향받지 않음). 답안 시간 측정과 카운트다운에만 사용.
 * 단계 전환은 서버 메시지로만 함 (아키텍처 2.4) — 이 시계로 단계를 판단하지 않는다.
 */
export const now = (): number => performance.now();

/** 서버가 준 "남은 ms"를 받은 순간 기준의 로컬 마감 시각으로 바꿈 */
export const deadlineFrom = (remainingMs: number, receivedAt: number): number => receivedAt + remainingMs;

export const remainingUntil = (deadline: number, t: number = now()): number => Math.max(0, deadline - t);
