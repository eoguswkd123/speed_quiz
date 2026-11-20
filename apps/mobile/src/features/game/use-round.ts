/**
 * 게임 화면용 훅: 소켓 연결 + roundReducer + 답 보내기 + 이탈 감지.
 */
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { useAppStateChange } from '@/services/app-state';
import { now } from '@/services/clock';
import { WS_URL } from '@/services/config';
import { GameSocket, type SocketStatus } from '@/services/socket/game-socket';
import { useSession } from '@/stores/session';

import { initialRoundState, roundReducer } from './round-reducer';

export function useRound() {
  const token = useSession((s) => s.token);
  const signOut = useSession((s) => s.signOut);
  const [state, dispatch] = useReducer(roundReducer, initialRoundState);
  const [status, setStatus] = useState<SocketStatus>('idle');
  const socketRef = useRef<GameSocket | null>(null);
  const stateRef = useRef(state);
  /** 지금 문제를 본 채 앱을 떠난 적이 있는지 (아키텍처 2.4 이탈 후 답안) */
  const leftAppRef = useRef(false);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    if (!token) return;
    const socket = new GameSocket(WS_URL);
    socketRef.current = socket;
    const offMsg = socket.subscribe((msg) => {
      if (msg.type === 'round.question' && !msg.data.resumed) leftAppRef.current = false;
      if (msg.type === 'error' && msg.data.code === 'unauthorized') void signOut();
      dispatch({ kind: 'server', msg, at: now() });
    });
    const offStatus = socket.onStatus(setStatus);
    socket.start(token);
    return () => {
      offMsg();
      offStatus();
      socket.stop();
      socketRef.current = null;
    };
  }, [token, signOut]);

  useAppStateChange({
    onBackground: () => {
      const s = stateRef.current;
      if (s.phase === 'quiz' && !s.answer) leftAppRef.current = true;
    },
    onForeground: () => socketRef.current?.ensureConnected(),
  });

  const answer = useCallback((choiceIndex: number, clientElapsedMs: number) => {
    const s = stateRef.current;
    if (s.phase !== 'quiz' || s.answer) return;
    const ms = Math.max(0, Math.round(clientElapsedMs));
    dispatch({ kind: 'answered', choiceIndex, clientElapsedMs: ms });
    socketRef.current?.send('answer', {
      roundId: s.roundId,
      choiceIndex,
      clientElapsedMs: ms,
      leftApp: leftAppRef.current,
    });
  }, []);

  return { state, status, answer };
}
