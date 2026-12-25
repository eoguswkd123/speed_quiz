/**
 * 로그인 세션. 토큰은 SecureStore에만 저장 (기기 암호화 저장소).
 * 부팅 게이트(src/app/_layout.tsx)가 이 상태로 어느 화면을 보여 줄지 정함.
 */
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import type { Me } from '@speed-quiz/protocol';

import { ApiError, setUnauthorizedHandler } from '@/services/api/client';
import { getMe, leaveUnder14 } from '@/services/api/endpoints';
import { queryClient } from '@/services/query-client';

const TOKEN_KEY = 'session.token';

interface SessionState {
  hydrated: boolean;
  token: string | null;
  me: Me | null;
  /** 만 14세 미만이라고 답해 계정을 지움 → 앱을 다시 켤 때까지 로그인하지 않음 (자동 로그인으로 바로 다시 가입되지 않게) */
  under14: boolean;
  hydrate: () => Promise<void>;
  signIn: (token: string, me: Me) => Promise<void>;
  setMe: (me: Me) => void;
  /** 서버의 내 상태(탈퇴 유예·정지 등)를 다시 받아 게이트에 반영 */
  refreshMe: () => Promise<void>;
  signOut: () => Promise<void>;
  leaveUnder14: () => Promise<void>;
}

async function readToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    // 키스토어 손상(백업 복원 등) → 저장값을 버리고 새로 로그인
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
    return null;
  }
}

export const useSession = create<SessionState>((set, get) => ({
  hydrated: false,
  token: null,
  me: null,
  under14: false,

  hydrate: async () => {
    const token = await readToken();
    if (!token) return set({ hydrated: true });
    try {
      const me = await getMe(token);
      set({ hydrated: true, token, me });
    } catch (e) {
      // 토큰 만료(mock-server 재시작 등)면 다시 로그인. 네트워크 오류도 로그인 화면에서 재시도
      if (e instanceof ApiError && e.status === 401) await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
      set({ hydrated: true, token: null, me: null });
    }
  },

  signIn: async (token, me) => {
    queryClient.clear();
    await SecureStore.setItemAsync(TOKEN_KEY, token);
    set({ token, me });
  },

  setMe: (me) => set({ me }),

  refreshMe: async () => {
    const { token } = get();
    if (!token) return;
    try {
      set({ me: await getMe(token) });
    } catch {
      // 401은 공통 핸들러가 로그아웃 처리. 그 외(네트워크)는 다음 기회에
    }
  },

  signOut: async () => {
    queryClient.clear();
    set({ token: null, me: null });
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
  },

  leaveUnder14: async () => {
    const { token, signOut } = get();
    if (!token) return;
    await leaveUnder14(token);
    set({ under14: true });
    await signOut();
  },
}));

setUnauthorizedHandler(() => {
  if (useSession.getState().token) void useSession.getState().signOut();
});
