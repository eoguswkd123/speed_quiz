/**
 * Play 게임즈 로그인 네이티브 모듈 (Kotlin, android/ 참고).
 * Expo Go에는 이 모듈이 없으므로 null → 앱은 개발용 가짜 로그인으로 대체.
 * 개발 빌드(EAS / expo run:android)부터 실제로 로드됨.
 */
import { requireOptionalNativeModule } from 'expo';

export interface PlayGamesNativeModule {
  /** 자동 로그인 결과 확인 (Play 게임즈 v2는 앱 실행 시 자동 로그인 시도) */
  isAuthenticated(): Promise<boolean>;
  /** 자동 로그인이 안 됐을 때 사용자가 버튼을 눌러 수동 로그인 */
  signIn(): Promise<boolean>;
  /** 게임 서버가 Google에 확인할 1회용 인증 코드 (기획안 9.2: 앱이 보낸 ID를 그대로 믿지 않음) */
  requestServerAuthCode(serverClientId: string): Promise<string>;
}

export const PlayGames = requireOptionalNativeModule<PlayGamesNativeModule>('PlayGames');
