/**
 * 게임 화면용 훅: 소켓 연결 + roundReducer + 답 보내기 + 이탈 감지.
 */
import { WS_CLOSE } from '@speed-quiz/protocol';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useAppStateChange } from '@/services/app-state';
import { now } from '@/services/clock';
import { WS_URL } from '@/services/config';
import { queryClient } from '@/services/query-client';
import { GameSocket, type SocketStatus } from '@/services/socket/game-socket';
import { useSession } from '@/stores/session';

import { AnswerOutbox } from './answer-outbox';
import { initialRoundState, roundReducer, type RoundAction, type RoundState } from './round-reducer';

/** 연결이 멈춘 이유 (자동 재연결하지 않는 경우) */
export type StopReason = 'replaced' | 'ended' | 'update' | null;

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
  const outboxRef = useRef<AnswerOutbox | null>(null);
  /** 지금 문제가 떠 있는 동안 백그라운드에 있었는지 (아키텍처 2.4 이탈 후 답안) */
  const leftAppRef = useRef(false);

  const apply = useCallback((action: RoundAction) => {
    stateRef.current = roundReducer(stateRef.current, action);
    dispatch(action);
  }, []);

  useEffect(() => {
    if (!token) return;
    const socket = new GameSocket(WS_URL);
    socketRef.current = socket;
    const outbox = new AnswerOutbox(socket);
    outboxRef.current = outbox;
    const offMsg = socket.subscribe((msg) => {
      const inBackground = AppState.currentState === 'background';
      outbox.onMessage(msg);
      switch (msg.type) {
        case 'round.question':
          // 새 문제면 초기화. 단, 백그라운드에 있는 동안 온 문제는 이미 이탈 상태
          leftAppRef.current = inBackground || (msg.data.resumed && leftAppRef.current);
          break;
        case 'notice':
          // 새 공지·제재 → 목록을 다시 받고, 바뀌었을 수 있는 내 닉네임도 갱신
          void queryClient.invalidateQueries({ queryKey: ['notices'] });
          void refreshMe();
          break;
        case 'error':
          if (msg.data.code === 'unauthorized') void signOut();
          else if (msg.data.code === 'replaced') {
            // 다른 기기에서 접속함 → 로그아웃하지 않고 멈춤 (자동 재접속 시 서로 쫓아내는 반복 방지)
            setStopReason('replaced');
            socket.stop('stopped');
          } else if (msg.data.code === 'update_required') {
            setStopReason('update');
            socket.stop('stopped');
          } else if (msg.data.code === 'withdrawal_pending' || msg.data.code === 'suspended') {
            setStopReason('ended');
            socket.stop('stopped');
            void refreshMe(); // 게이트가 맞는 화면으로 이동
          }
          break;
      }
      apply({ kind: 'server', msg, at: now(), inBackground });
    });
    const offStatus = socket.onStatus(setStatus);
    const offFatal = socket.onFatal((code) => {
      setStopReason(code === WS_CLOSE.updateRequired ? 'update' : 'ended');
      if (code === WS_CLOSE.unauthorized) void signOut();
      else if (code === WS_CLOSE.accountBlocked) void refreshMe();
    });
    socket.start(token);
    return () => {
      offMsg();
      offStatus();
      offFatal();
      outbox.clear();
      socket.stop();
      socketRef.current = null;
      outboxRef.current = null;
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
      outboxRef.current?.submit({
        roundId: s.roundId,
        choiceIndex,
        clientElapsedMs: ms,
        leftApp: leftAppRef.current,
      });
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
