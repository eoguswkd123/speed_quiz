/**
 * 게임 화면용 훅: 소켓 연결 + roundReducer + 답 보내기 + 이탈 감지.
 */
import type { ClientData } from '@speed-quiz/protocol';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { useAppStateChange } from '@/services/app-state';
import { now } from '@/services/clock';
import { WS_URL } from '@/services/config';
import { GameSocket, type SocketStatus } from '@/services/socket/game-socket';
import { useSession } from '@/stores/session';

import { initialRoundState, roundReducer, type RoundAction, type RoundState } from './round-reducer';

/** 연결이 멈춘 이유 (자동 재연결하지 않는 경우) */
export type StopReason = 'replaced' | 'ended' | null;

export function useRound() {
  const token = useSession((s) => s.token);
  const signOut = useSession((s) => s.signOut);
  const refreshMe = useSession((s) => s.refreshMe);
  const [state, dispatch] = useReducer(roundReducer, initialRoundState);
  const [status, setStatus] = useState<SocketStatus>('idle');
  const [stopReason, setStopReason] = useState<StopReason>(null);
  const socketRef = useRef<GameSocket | null>(null);
  /**
   * reducer와 같은 순수 함수로 동기 갱신 — 렌더를 기다리지 않으므로
   * 같은 tick에 두 번 눌러도(멀티터치) 두 번째 답은 막힘
   */
  const stateRef = useRef<RoundState>(initialRoundState);
  /** 서버 확인(ack/alreadyAnswered)을 아직 못 받은 내 답. 재접속 시 다시 보냄 */
  const pendingRef = useRef<ClientData['answer'] | null>(null);
  /** 지금 문제를 본 채 앱을 떠난 적이 있는지 (아키텍처 2.4 이탈 후 답안) */
  const leftAppRef = useRef(false);

  const apply = useCallback((action: RoundAction) => {
    stateRef.current = roundReducer(stateRef.current, action);
    dispatch(action);
  }, []);

  useEffect(() => {
    if (!token) return;
    const socket = new GameSocket(WS_URL);
    socketRef.current = socket;
    const offMsg = socket.subscribe((msg) => {
      switch (msg.type) {
        case 'round.question': {
          if (!msg.data.resumed) leftAppRef.current = false;
          const pending = pendingRef.current;
          if (pending && pending.roundId !== msg.data.roundId) pendingRef.current = null;
          else if (pending && msg.data.alreadyAnswered) pendingRef.current = null;
          else if (pending) socket.send('answer', pending); // 끊긴 동안 누른 답 → 다시 보냄
          break;
        }
        case 'answer.ack':
          if (pendingRef.current?.roundId === msg.data.roundId) pendingRef.current = null;
          break;
        case 'round.result':
        case 'round.wait':
          pendingRef.current = null;
          break;
        case 'error':
          if (msg.data.code === 'unauthorized') void signOut();
          else if (msg.data.code === 'replaced') {
            // 다른 기기에서 접속함 → 로그아웃하지 않고 멈춤 (자동 재접속 시 서로 쫓아내는 반복 방지)
            setStopReason('replaced');
            socket.stop('stopped');
          } else if (msg.data.code === 'withdrawal_pending' || msg.data.code === 'suspended') {
            setStopReason('ended');
            socket.stop('stopped');
            void refreshMe(); // 게이트가 맞는 화면으로 이동
          }
          break;
      }
      apply({ kind: 'server', msg, at: now() });
    });
    const offStatus = socket.onStatus(setStatus);
    const offFatal = socket.onFatal((code) => {
      setStopReason('ended');
      if (code === 4001) void signOut();
      else void refreshMe();
    });
    socket.start(token);
    return () => {
      offMsg();
      offStatus();
      offFatal();
      socket.stop();
      socketRef.current = null;
    };
  }, [token, signOut, refreshMe, apply]);

  useAppStateChange({
    onBackground: () => {
      const s = stateRef.current;
      if (s.phase === 'quiz' && !s.answer) leftAppRef.current = true;
    },
    onForeground: () => socketRef.current?.ensureConnected(),
  });

  const answer = useCallback(
    (choiceIndex: number, clientElapsedMs: number) => {
      const s = stateRef.current;
      if (s.phase !== 'quiz' || s.answer) return;
      const ms = Math.max(0, Math.round(clientElapsedMs));
      apply({ kind: 'answered', choiceIndex, clientElapsedMs: ms });
      const payload: ClientData['answer'] = {
        roundId: s.roundId,
        choiceIndex,
        clientElapsedMs: ms,
        leftApp: leftAppRef.current,
      };
      pendingRef.current = payload;
      // 실패(연결 끊김)해도 pending으로 남아 재접속 직후 다시 보냄
      socketRef.current?.send('answer', payload);
    },
    [apply],
  );

  /** 멈춘 연결(다른 기기 접속 등)을 이 기기에서 다시 시작 */
  const reconnect = useCallback(() => {
    if (!token || !socketRef.current) return;
    setStopReason(null);
    socketRef.current.start(token);
  }, [token]);

  return { state, status, stopReason, answer, reconnect };
}
