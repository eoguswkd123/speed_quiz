/**
 * 30초 회차 엔진 (아키텍처 설계 2.1·2.3·2.4). 모든 시각은 서버 시계 기준.
 * 실제 게임 서버(apps/server)의 출발점으로 쓸 수 있게 DB 없이 메모리로만 동작.
 */
import {
  ANSWER_MS,
  AWAY_ANSWER_VOID_FROM,
  CLIENT_TIME_TOLERANCE_MS,
  CORRECT_SCORE,
  MIN_ANSWER_MS,
  PHASE_OFFSETS,
  PROTOCOL_VERSION,
  ROUND_MS,
  encodeServer,
  type ClientMessageOf,
  type ResultStatus,
} from '@speed-quiz/protocol';

import { pickQuestion, shuffleChoices } from './questions';
import { ranking, rollPeriods, allUsers, type User } from './store';

type Send = (raw: string) => void;

interface Answer {
  choiceIndex: number;
  clientElapsedMs: number;
  serverElapsedMs: number;
  leftApp: boolean;
  status: ResultStatus;
}

interface UserResult {
  status: ResultStatus;
  choiceIndex: number | null;
  clientElapsedMs: number | null;
  score: number;
  rank: number | null;
  combo: number;
  awayStreak: number;
}

interface Round {
  id: string;
  number: number;
  startAt: number;
  category: string;
  text: string;
  choices: string[];
  correctIndex: number;
  explanation: string | null;
  sentAt: Map<string, number>;
  /** 답하기 전에 연결이 처음 끊긴 시점 (문제를 보낸 뒤 지난 ms) — 서버가 직접 본 이탈 */
  leftAt: Map<string, number>;
  answers: Map<string, Answer>;
  results: Map<string, UserResult> | null;
  participants: number;
  correctCount: number;
}

const roundIdOf = (startAt: number) => `r${startAt}`;

export class RoundEngine {
  private sessions = new Map<string, { user: User; send: Send }>();
  private round: Round | null = null;
  private timer: NodeJS.Timeout | null = null;
  private pingId = 0;
  private pings = new Map<number, number>();

  start(): void {
    this.scheduleNext();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
  }

  // ---------- 접속 ----------

  connect(user: User, send: Send): void {
    this.sessions.get(user.id)?.send(encodeServer('error', { code: 'replaced', message: '다른 기기에서 접속함' }));
    if (this.sessions.has(user.id)) this.markLeft(user);
    this.sessions.set(user.id, { user, send });
    send(encodeServer('session.ready', { userId: user.id, nickname: user.nickname, protocolVersion: PROTOCOL_VERSION }));
    this.sendSnapshot(user, send);
  }

  disconnect(user: User, send: Send): void {
    if (this.sessions.get(user.id)?.send !== send) return;
    this.sessions.delete(user.id);
    this.markLeft(user);
  }

  private markLeft(user: User): void {
    const r = this.round;
    const sentAt = r?.sentAt.get(user.id);
    if (!r || sentAt === undefined || r.answers.has(user.id) || r.leftAt.has(user.id)) return;
    r.leftAt.set(user.id, Date.now() - sentAt);
  }

  /** 접속·재접속 시 현재 단계에 맞는 메시지 하나 (아키텍처 2.3) */
  private sendSnapshot(user: User, send: Send): void {
    const now = Date.now();
    const r = this.round;
    if (!r) return send(this.waitMessage(now));
    const offset = now - r.startAt;
    const sentAt = r.sentAt.get(user.id);

    if (offset < PHASE_OFFSETS.close && sentAt !== undefined) {
      const answered = r.answers.get(user.id);
      // 답안 시간이 지났어도 마감 전이면 문제를 다시 보냄 → 끊긴 동안 제시간에 누른 답을 앱이 다시 보낼 수 있음
      return send(
        encodeServer('round.question', {
          roundId: r.id,
          category: r.category,
          text: r.text,
          choices: r.choices,
          answerWindowMs: ANSWER_MS,
          elapsedMs: Math.min(now - sentAt, ANSWER_MS),
          resumed: true,
          alreadyAnswered: answered ? { choiceIndex: answered.choiceIndex } : null,
        }),
      );
    }
    if (offset >= PHASE_OFFSETS.close && offset < PHASE_OFFSETS.wait && r.results?.has(user.id)) {
      return send(this.resultMessage(r, user.id, now));
    }
    send(this.waitMessage(now));
  }

  // ---------- 회차 진행 ----------

  private scheduleNext(): void {
    const now = Date.now();
    const r = this.round;
    let nextAt: number;
    let action: () => void;
    if (!r || now >= r.startAt + ROUND_MS) {
      const startAt = Math.ceil(now / ROUND_MS) * ROUND_MS;
      nextAt = startAt;
      action = () => this.openRound(startAt);
    } else if (now < r.startAt + PHASE_OFFSETS.close) {
      nextAt = r.startAt + PHASE_OFFSETS.close;
      action = () => this.closeRound(r);
    } else if (now < r.startAt + PHASE_OFFSETS.wait) {
      nextAt = r.startAt + PHASE_OFFSETS.wait;
      action = () => this.broadcastWait();
    } else {
      nextAt = r.startAt + ROUND_MS;
      action = () => this.openRound(r.startAt + ROUND_MS);
    }
    this.timer = setTimeout(() => {
      // setTimeout은 Date.now() 기준으로 1ms쯤 일찍 울릴 수 있음 → 아직 이르면 다시 기다림 (같은 단계가 두 번 실행되지 않게)
      if (Date.now() < nextAt) return this.scheduleNext();
      action();
      this.scheduleNext();
    }, Math.max(0, nextAt - now));
  }

  private openRound(startAt: number): void {
    rollPeriods(startAt);
    const number = Math.floor(startAt / ROUND_MS);
    const q = pickQuestion(number);
    const { choices, correctIndex } = shuffleChoices(q);
    const r: Round = {
      id: roundIdOf(startAt),
      number,
      startAt,
      category: q.category,
      text: q.text,
      choices,
      correctIndex,
      explanation: q.explanation,
      sentAt: new Map(),
      leftAt: new Map(),
      answers: new Map(),
      results: null,
      participants: 0,
      correctCount: 0,
    };
    this.round = r;

    // 앱을 닫은 채 다음 문제가 시작되면 콤보 초기화 (기획안 8.1)
    for (const u of allUsers()) {
      if (!this.sessions.has(u.id)) {
        u.combo = 0;
        u.comboTimeSumMs = 0;
      }
    }
    for (const { user, send } of this.sessions.values()) {
      r.sentAt.set(user.id, Date.now());
      send(
        encodeServer('round.question', {
          roundId: r.id,
          category: r.category,
          text: r.text,
          choices: r.choices,
          answerWindowMs: ANSWER_MS,
          elapsedMs: 0,
          resumed: false,
          alreadyAnswered: null,
        }),
      );
    }
    log(`round ${r.id} "${r.text}" → ${this.sessions.size}명`);
  }

  answer(user: User, msg: ClientMessageOf<'answer'>['data'], send: Send): void {
    const now = Date.now();
    const r = this.round;
    const ack = (accepted: boolean, reason: 'late' | 'duplicate' | 'wrong_round' | 'not_sent' | null) =>
      send(encodeServer('answer.ack', { roundId: msg.roundId, choiceIndex: msg.choiceIndex, accepted, reason }));

    if (!r || r.id !== msg.roundId) return ack(false, 'wrong_round');
    const sentAt = r.sentAt.get(user.id);
    if (sentAt === undefined) return ack(false, 'not_sent');
    if (r.answers.has(user.id)) return ack(false, 'duplicate');
    if (now > r.startAt + PHASE_OFFSETS.close || msg.clientElapsedMs > ANSWER_MS) return ack(false, 'late');

    const serverElapsedMs = now - sentAt;
    let status: ResultStatus = msg.choiceIndex === r.correctIndex ? 'correct' : 'wrong';
    if (msg.clientElapsedMs > serverElapsedMs + CLIENT_TIME_TOLERANCE_MS || msg.clientElapsedMs < MIN_ANSWER_MS) {
      status = 'invalid';
    }
    // 앱을 강제 종료하면 leftApp이 사라지므로, 서버가 본 끊김 이후에 누른 답도 이탈로 봄.
    // 끊기기 전에 누르고 재접속 후 다시 보낸 답은 이탈이 아님
    const leftAt = r.leftAt.get(user.id);
    const leftApp = msg.leftApp || (leftAt !== undefined && msg.clientElapsedMs >= leftAt);
    if (leftApp) {
      user.awayStreak += 1;
      if (user.awayStreak >= AWAY_ANSWER_VOID_FROM) status = 'away_void';
    } else {
      user.awayStreak = 0;
    }
    r.answers.set(user.id, { ...msg, leftApp, serverElapsedMs, status });
    ack(true, null);
  }

  private closeRound(r: Round): void {
    if (r.results) return; // 이미 채점함 — 서버 시각이 뒤로 보정돼도 점수·콤보를 두 번 더하지 않음
    const counted = [...r.answers.entries()].filter(([, a]) => a.status !== 'away_void');
    const correct = counted.filter(([, a]) => a.status === 'correct').sort(([, a], [, b]) => a.clientElapsedMs - b.clientElapsedMs);
    const rankOf = new Map<string, number>();
    correct.forEach(([id, a], i) => {
      const prev = correct[i - 1];
      rankOf.set(id, prev && prev[1].clientElapsedMs === a.clientElapsedMs ? rankOf.get(prev[0])! : i + 1);
    });

    const results = new Map<string, UserResult>();
    for (const u of allUsers()) {
      if (!r.sentAt.has(u.id)) continue;
      const a = r.answers.get(u.id);
      const status: ResultStatus = a ? a.status : 'no_answer';
      if (status === 'correct') {
        const ms = a!.clientElapsedMs;
        u.combo += 1;
        u.comboTimeSumMs += ms;
        u.hourly.value += CORRECT_SCORE;
        u.hourly.timeSumMs += ms;
        u.daily.value += CORRECT_SCORE;
        u.daily.timeSumMs += ms;
        if (u.combo > u.bestCombo.value || (u.combo === u.bestCombo.value && u.comboTimeSumMs < u.bestCombo.timeSumMs)) {
          u.bestCombo = { value: u.combo, timeSumMs: u.comboTimeSumMs };
        }
      } else {
        u.combo = 0;
        u.comboTimeSumMs = 0;
      }
      const hide = status === 'away_void';
      results.set(u.id, {
        status,
        choiceIndex: a && !hide ? a.choiceIndex : null,
        clientElapsedMs: a && !hide ? a.clientElapsedMs : null,
        score: status === 'correct' ? CORRECT_SCORE : 0,
        rank: rankOf.get(u.id) ?? null,
        combo: u.combo,
        awayStreak: u.awayStreak,
      });
    }
    r.results = results;
    r.participants = counted.length;
    r.correctCount = correct.length;

    const now = Date.now();
    for (const { user, send } of this.sessions.values()) {
      if (results.has(user.id)) send(this.resultMessage(r, user.id, now));
    }
    log(`close ${r.id}: 참여 ${r.participants}, 정답 ${r.correctCount}`);
  }

  private broadcastWait(): void {
    const now = Date.now();
    const id = ++this.pingId;
    this.pings.set(id, now);
    for (const { send } of this.sessions.values()) {
      send(this.waitMessage(now));
      send(encodeServer('ping', { id }));
    }
  }

  pong(user: User, id: number): void {
    const sentAt = this.pings.get(id);
    if (sentAt !== undefined) user.rttMs = Date.now() - sentAt;
  }

  // ---------- 메시지 ----------

  private nextQuestionAt(now: number): number {
    return Math.ceil((now + 1) / ROUND_MS) * ROUND_MS;
  }

  private waitMessage(now: number): string {
    const hourly = ranking('hourly', 1000);
    return encodeServer('round.wait', {
      nextRoundId: roundIdOf(this.nextQuestionAt(now)),
      msUntilQuestion: this.nextQuestionAt(now) - now,
      hourlyTop: hourly.slice(0, 5),
      hourlyParticipants: hourly.length,
    });
  }

  private resultMessage(r: Round, userId: string, now: number): string {
    const my = r.results!.get(userId)!;
    return encodeServer('round.result', {
      roundId: r.id,
      correctIndex: r.correctIndex,
      explanation: r.explanation,
      my,
      participants: r.participants,
      correctCount: r.correctCount,
      msUntilNextQuestion: r.startAt + ROUND_MS - now,
    });
  }
}

export function log(msg: string): void {
  const t = new Date().toLocaleTimeString('ko-KR', { hour12: false });
  console.log(`[${t}] ${msg}`);
}
