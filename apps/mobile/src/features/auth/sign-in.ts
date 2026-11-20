/**
 * 로그인 흐름: Play 게임즈(개발 빌드) 또는 개발용 가짜 로그인(Expo Go).
 * 게스트 이용은 없음 (기획안 9.1) — 가짜 로그인은 __DEV__에서만.
 */
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

import { PlayGames } from '../../../modules/play-games';
import { authDev, authPlayGames } from '@/services/api/endpoints';
import { PLAY_GAMES_SERVER_CLIENT_ID } from '@/services/config';

export const isPlayGamesAvailable = PlayGames !== null;
export const canDevSignIn = __DEV__;

/** 유입 경로 (기획안 9.4). Expo Go에서는 Expo Go 자체 값이라 의미 없음 → 개발 빌드부터 확인 */
async function installReferrer(): Promise<string | null> {
  if (Platform.OS !== 'android' || !isPlayGamesAvailable) return null;
  try {
    return await Application.getInstallReferrerAsync();
  } catch {
    return null;
  }
}

export async function signInWithPlayGames() {
  if (!PlayGames) throw new Error('Play 게임즈 모듈이 없습니다 (Expo Go)');
  const ok = (await PlayGames.isAuthenticated()) || (await PlayGames.signIn());
  if (!ok) throw new Error('Play 게임즈 로그인이 필요합니다');
  if (!PLAY_GAMES_SERVER_CLIENT_ID) throw new Error('EXPO_PUBLIC_PLAY_GAMES_SERVER_CLIENT_ID가 설정되지 않았습니다');
  const code = await PlayGames.requestServerAuthCode(PLAY_GAMES_SERVER_CLIENT_ID);
  return authPlayGames(code, await installReferrer());
}

export async function signInDev() {
  const name = Device.deviceName ?? Device.modelName ?? 'dev-device';
  return authDev(name, await installReferrer());
}
