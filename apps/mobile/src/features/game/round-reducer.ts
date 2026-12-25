/**
 * 회차 화면 상태 머신 (아키텍처 2.2): WAIT → QUIZ → RESULT → WAIT ...
 * 화면 전환은 서버 메시지로만 일어남. 앱 시계로 단계를 바꾸지 않음.
 * 순수 함수 — 시각(at)은 호출하는 쪽이 넣어 줌 → 테스트 가능.
 */
import type { RankingEntry, ServerMessage, ServerMessageOf } from '@speed-quiz/protocol';

export type RoundResult = ServerMessageOf<'round.result'>['data'];

export interface MyAnswer {
  choiceIndex: number;
  /** 재접속 시 서버가 알려 준 "이미 답함"이면 null */
  clientElapsedMs: number | null;
  status: 'sending' | 'accepted' | 'rejected';
}

export type RoundState =
  | { phase: 'connecting' }
  | {
      phase: 'wait';
      nextRoundId: string;
      /** 로컬 단조 시계 기준 다음 문제 예정 시각 (카운트다운 표시용) */
      deadline: number;
      hourlyTop: RankingEntry[];
      hourlyParticipants: number;
      lastResult: RoundResult | null;
    }
  | {
      phase: 'quiz';
      roundId: string;
      /** 카테고리 이름 */
      category: string;
      text: string;
      choices: string[];
      answerWindowMs: number;
      /** 이 메시지를 받은 로컬 시각 */
      receivedAt: number;
      /** 서버가 처음 보낸 뒤 지난 ms (재접속이면 >0) */
      elapsedAtReceipt: number;
      /** 재접속했거나 백그라운드에서 문제를 받음 → 화면에 뜬 시각이 아니라 보낸 시각부터 셈 */
      resumed: boolean;
      answer: MyAnswer | null;
    }
  | {
      phase: 'result';
      result: RoundResult;
      text: string | null;
      choices: string[] | null;
      deadline: number;
    };

export type RoundAction =
  /** inBackground: 메시지를 받을 때 앱이 백그라운드였는지 */
  | { kind: 'server'; msg: ServerMessage; at: number; inBackground?: boolean }
  | { kind: 'answered'; choiceIndex: number; clientElapsedMs: number };

export const initialRoundState: RoundState = { phase: 'connecting' };

export function roundReducer(state: RoundState, action: RoundAction): RoundState {
  if (action.kind === 'answered') {
    // 한 번 고르면 변경 불가 (기획안 8.1)
    if (state.phase !== 'quiz' || state.answer) return state;
    return {
      ...state,
      answer: { choiceIndex: action.choiceIndex, clientElapsedMs: action.clientElapsedMs, status: 'sending' },
    };
  }

  const { msg, at } = action;
  switch (msg.type) {
    case 'round.wait':
      return {
        phase: 'wait',
        nextRoundId: msg.data.nextRoundId,
        deadline: at + msg.data.msUntilQuestion,
        hourlyTop: msg.data.hourlyTop,
        hourlyParticipants: msg.data.hourlyParticipants,
        lastResult:
          state.phase === 'result' ? state.result : state.phase === 'wait' ? state.lastResult : null,
      };

    case 'round.question': {
      const d = msg.data;
      // 같은 문제를 다시 받은 경우(재접속) 이미 누른 답은 유지.
      // 서버에 답이 없으면(끊긴 동안 누름) 'sending'으로 남고, use-round가 다시 보냄
      const keep = state.phase === 'quiz' && state.roundId === d.roundId ? state.answer : null;
      const server = d.alreadyAnswered;
      const answer: MyAnswer | null = server
        ? keep && keep.choiceIndex === server.choiceIndex
          ? { ...keep, status: 'accepted' }
          : { choiceIndex: server.choiceIndex, clientElapsedMs: null, status: 'accepted' }
        : keep;
      return {
        phase: 'quiz',
        roundId: d.roundId,
        category: d.category,
        text: d.text,
        choices: d.choices,
        answerWindowMs: d.answerWindowMs,
        receivedAt: at,
        elapsedAtReceipt: d.elapsedMs,
        resumed: d.resumed || action.inBackground === true,
        answer,
      };
    }

    case 'answer.ack':
      // 다른 회차·다른 보기의 ack(예: 중복 전송 거절)는 화면에 보이는 내 답의 상태를 바꾸지 않음
      if (
        state.phase !== 'quiz' ||
        state.roundId !== msg.data.roundId ||
        !state.answer ||
        state.answer.choiceIndex !== msg.data.choiceIndex
      )
        return state;
      // 'duplicate' = 서버가 이미 이 답을 갖고 있음 (재전송) → 거절로 표시하지 않음
      if (!msg.data.accepted && msg.data.reason === 'duplicate') return state;
      return { ...state, answer: { ...state.answer, status: msg.data.accepted ? 'accepted' : 'rejected' } };

    case 'round.result': {
      const same = state.phase === 'quiz' && state.roundId === msg.data.roundId;
      return {
        phase: 'result',
        result: msg.data,
        text: same ? state.text : null,
        choices: same ? state.choices : null,
        deadline: at + msg.data.msUntilNextQuestion,
      };
    }

    default:
      return state;
  }
}

/**
 * 문제가 "화면에 뜬" 로컬 시각.
 * 새 문제: 첫 프레임 시각. 재접속: 처음 보낸 시각으로 되돌려 이어서 셈 (아키텍처 2.3).
 */
export function questionShownAt(
  q: Pick<Extract<RoundState, { phase: 'quiz' }>, 'resumed' | 'receivedAt' | 'elapsedAtReceipt'>,
  firstFrameAt: number,
): number {
  return q.resumed ? q.receivedAt - q.elapsedAtReceipt : firstFrameAt;
}
