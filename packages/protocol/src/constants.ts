/**
 * 회차·검증 수치. 기획안 8.1·9.3, 아키텍처 설계 2.1 기준.
 * 비공개 테스트에서 조정할 값은 여기 한 곳만 바꾼다 (기획안 7.3).
 */
export const PROTOCOL_VERSION = 1;
/** 서버가 받아 주는 가장 낮은 앱 버전. 옛 앱이 못 읽는 변경을 배포할 때 올림 → 옛 앱은 업데이트 안내를 봄 */
export const MIN_PROTOCOL_VERSION = 1;

/** 회차 길이. 매 정각 기준 0초·30초에 시작 (하루 2,880회차) */
export const ROUND_MS = 30_000;
/** 답안 시간 (5~10초, 비공개 테스트에서 확정) */
export const ANSWER_MS = 10_000;
/** 답안 시간 후 늦게 도착한 답을 받는 시간 */
export const LATE_GRACE_MS = 1_000;
/** 결과 단계 길이 (마감 직후부터) */
export const RESULT_MS = 10_000;

/** 앱 측정 시간이 서버 경과 시간보다 이만큼 넘게 길면 무효 */
export const CLIENT_TIME_TOLERANCE_MS = 50;
/** 이보다 짧은 답안 시간은 무효 + 매크로 의심 */
export const MIN_ANSWER_MS = 200;
/** 서버 경과 − 앱 측정 − 평소 왕복 지연이 이보다 크면 의심 표시 */
export const SUSPICIOUS_GAP_MS = 1_000;

/** 이탈 후 답안이 이 횟수째부터 인정되지 않음 (아키텍처 2.4) */
export const AWAY_ANSWER_VOID_FROM = 3;

export const CHOICE_COUNT = 4;
export const CORRECT_SCORE = 100;

export const WS_PATH = '/ws';

/** 서버가 연결을 닫을 때 쓰는 코드 */
export const WS_CLOSE = {
  /** 로그인 만료 → 앱은 로그아웃 */
  unauthorized: 4001,
  /** 탈퇴 유예·이용 정지 → 앱은 내 상태를 다시 받음 */
  accountBlocked: 4003,
  /** 연결 후 auth가 제시간에 안 옴 (느린 연결) → 앱은 다시 연결 */
  authTimeout: 4008,
  /** 앱 버전이 너무 낮음 → 앱은 업데이트 안내 */
  updateRequired: 4010,
} as const;

/** 단계 시작 시각 (회차 시작 기준 ms) */
export const PHASE_OFFSETS = {
  question: 0,
  close: ANSWER_MS + LATE_GRACE_MS,
  wait: ANSWER_MS + LATE_GRACE_MS + RESULT_MS,
  next: ROUND_MS,
} as const;
