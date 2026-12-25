import Constants from 'expo-constants';
import { WS_PATH } from '@speed-quiz/protocol';

function devHost(): string {
  const hostUri = Constants.expoConfig?.hostUri; // 예: "192.168.0.10:8081"
  return hostUri?.split(':')[0] ?? 'localhost';
}

/**
 * 개발 중에는 비워 두면 Expo 개발 서버가 떠 있는 PC의 IP를 자동으로 씀.
 * 다른 주소를 쓰려면 apps/mobile/.env.local에 EXPO_PUBLIC_API_URL=http://192.168.x.x:8787 (.env.example 참고)
 * 릴리스 빌드는 https 주소가 반드시 있어야 함 — 없으면 시작 시 바로 실패시켜 오설정을 드러냄.
 */
function resolveUrl(name: string, value: string | undefined, devPort: number): string {
  const url = value?.trim() || (__DEV__ ? `http://${devHost()}:${devPort}` : ''); // .env.example을 그대로 복사하면 빈 문자열
  if (!__DEV__ && !url.startsWith('https://')) throw new Error(`릴리스 빌드에는 ${name}에 https 주소가 있어야 합니다`);
  return url.replace(/\/+$/, '');
}

/** 게임 서버 */
export const API_URL = resolveUrl('EXPO_PUBLIC_API_URL', process.env.EXPO_PUBLIC_API_URL, 8787);
export const WS_URL = `${API_URL.replace(/^http/, 'ws')}${WS_PATH}`;
/** 고지 웹 페이지 (apps/site) */
export const SITE_URL = resolveUrl('EXPO_PUBLIC_SITE_URL', process.env.EXPO_PUBLIC_SITE_URL, 5175);

/** 문의 이메일. 개발 중에는 비워 둘 수 있고, 그동안 화면에는 "준비 중"으로 나옴 */
export const CONTACT_EMAIL = process.env.EXPO_PUBLIC_CONTACT_EMAIL?.trim() ?? '';
if (!__DEV__ && !CONTACT_EMAIL) throw new Error('릴리스 빌드에는 EXPO_PUBLIC_CONTACT_EMAIL이 있어야 합니다');

/** Play 게임즈 서버용 인증 코드를 받을 웹 클라이언트 ID (Google Cloud 콘솔, Play Console 등록 후) */
export const PLAY_GAMES_SERVER_CLIENT_ID = process.env.EXPO_PUBLIC_PLAY_GAMES_SERVER_CLIENT_ID ?? '';
