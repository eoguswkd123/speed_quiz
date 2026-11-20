/**
 * 로그인 세션. 토큰은 SecureStore에만 저장 (기기 암호화 저장소).
 * 부팅 게이트(src/app/_layout.tsx)가 이 상태로 어느 화면을 보여 줄지 정함.
 */
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import type { Me } from '@speed-quiz/protocol';

import { ApiError } from '@/services/api/client';
import { getMe } from '@/services/api/endpoints';

const TOKEN_KEY = 'session.token';

interface SessionState {
  hydrated: boolean;
  token: string | null;
  me: Me | null;
  hydrate: () => Promise<void>;
  signIn: (token: string, me: Me) => Promise<void>;
  setMe: (me: Me) => void;
  signOut: () => Promise<void>;
}

export const useSession = create<SessionState>((set) => ({
  hydrated: false,
  token: null,
  me: null,

  hydrate: async () => {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    if (!token) return set({ hydrated: true });
    try {
      const me = await getMe(token);
      set({ hydrated: true, token, me });
    } catch (e) {
      // 토큰 만료(mock-server 재시작 등)면 다시 로그인. 네트워크 오류도 로그인 화면에서 재시도
      if (e instanceof ApiError && e.status === 401) await SecureStore.deleteItemAsync(TOKEN_KEY);
      set({ hydrated: true, token: null, me: null });
    }
  },

  signIn: async (token, me) => {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
    set({ token, me });
  },

  setMe: (me) => set({ me }),

  signOut: async () => {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    set({ token: null, me: null });
  },
}));
