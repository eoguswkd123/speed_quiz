import Constants from 'expo-constants';
import { WS_PATH } from '@speed-quiz/protocol';

/**
 * 서버 주소. 개발 중에는 Expo 개발 서버가 떠 있는 PC(= mock-server가 도는 PC)의 IP를 자동으로 씀.
 * 다른 주소를 쓰려면 apps/mobile/.env.local에 EXPO_PUBLIC_API_URL=http://192.168.x.x:8787 (.env.example 참고)
 * 릴리스 빌드는 EXPO_PUBLIC_API_URL(https)이 반드시 있어야 함 — 없으면 시작 시 바로 실패시켜 오설정을 드러냄.
 */
function devHost(): string {
  const hostUri = Constants.expoConfig?.hostUri; // 예: "192.168.0.10:8081"
  return hostUri?.split(':')[0] ?? 'localhost';
}

function resolveApiUrl(): string {
  const env = process.env.EXPO_PUBLIC_API_URL?.trim(); // .env.example을 그대로 복사하면 빈 문자열
  if (__DEV__) return env || `http://${devHost()}:8787`;
  if (!env) throw new Error('EXPO_PUBLIC_API_URL이 설정되지 않았습니다 (릴리스 빌드)');
  if (!env.startsWith('https://')) throw new Error('릴리스 빌드의 EXPO_PUBLIC_API_URL은 https여야 합니다');
  return env;
}

export const API_URL = resolveApiUrl().replace(/\/+$/, '');
export const WS_URL = `${API_URL.replace(/^http/, 'ws')}${WS_PATH}`;

/** Play 게임즈 서버용 인증 코드를 받을 웹 클라이언트 ID (Google Cloud 콘솔, Play Console 등록 후) */
export const PLAY_GAMES_SERVER_CLIENT_ID = process.env.EXPO_PUBLIC_PLAY_GAMES_SERVER_CLIENT_ID ?? '';
