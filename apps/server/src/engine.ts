/**
 * 30초 회차 엔진 (아키텍처 2.1·2.3·2.4). 모든 시각은 서버 시계 기준.
 * 서버 시각은 자동 동기화 때 1초 넘게 튈 수 있음 → 문제 공개부터 결과까지는 튀지 않는 단조 시계로 재고,
 * 실제 시각에는 다음 문제를 기다리는 동안에만 맞춤 (syncClock).
 *
 * 문제 공개(0초) → 마감·채점(11초) → 대기(21초) → 다음 문제(30초).
 * 채점은 메모리에서 바로 하고 결과를 보낸 뒤 DB에 저장. 저장이 끝나면 다음 회차 문제를 미리 준비.
 */
import {
  abortUnfinishedRounds,
  finishRound,
  getRanking,
  kstDayStart,
  loadProgress,
  markServed,
  noticeItem,
  prepareRound,
  recentModeration,
  sanctionItem,
  type Db,
  type PlayerProgress,
  type PreparedRound,
  type Ranking,
  type RoundAnswer,
  type User,
} from '@speed-quiz/db';
import {
  ANSWER_MS,
  AWAY_ANSWER_VOID_FROM,
  CLIENT_TIME_TOLERANCE_MS,
  CORRECT_SCORE,
  MIN_ANSWER_MS,
  PHASE_OFFSETS,
  PROTOCOL_VERSION,
  ROUND_MS,
  SUSPICIOUS_GAP_MS,
  encodeServer,
  type ClientMessageOf,
  type ServerMessageOf,
} from '@speed-quiz/protocol';

import { log, logError } from './log';

/** 사용자의 연결 하나 */
export interface Connection {
  send(raw: string): void;
  close(): void;
}

type MyResult = ServerMessageOf<'round.result'>['data']['my'];
type AckReason = ServerMessageOf<'answer.ack'>['data']['reason'];

/** 서버가 켜진 뒤 접속한 적 있는 사용자의 진행 상태 */
interface Player extends PlayerProgress {
  rttMs: number | null;
}

interface LiveAnswer {
  choiceIndex: number;
  clientElapsedMs: number;
  serverElapsedMs: number;
  rttMs: number | null;
  hasLeftApp: boolean;
  isSuspicious: boolean;
  status: RoundAnswer['status'];
}

interface LiveRound extends PreparedRound {
  /** 예정된 시작 시각 (0초·30초) */
  startAt: number;
  /** 실제로 문제를 공개한 시각. 마감·대기는 여기서부터 셈 → 조금 늦게 공개돼도 답안 시간은 그대로 */
  openedAt: number;
  sentAt: Map<string, number>;
  /** 답하기 전에 연결이 처음 끊긴 시점 (문제를 보낸 뒤 지난 ms) — 서버가 직접 본 이탈 */
  leftAt: Map<string, number>;
  answers: Map<string, LiveAnswer>;
  results: Map<string, MyResult> | null;
  participants: number;
  correctCount: number;
  waitSent: boolean;
}

/** 저장 실패 시 다시 시도하는 간격 */
const SAVE_RETRY_MS = [500, 1_000, 2_000, 4_000];
/** 문제 공개가 이보다 늦어지면(서버 멈춤·절전) 그 회차는 건너뜀 */
const MAX_OPEN_DELAY_MS = 3_000;
/** 다음 문제를 기다리는 동안 실제 시각과 맞추는 간격 */
const CLOCK_SYNC_MS = 500;
/** 새 제재·공지를 찾을 때 돌아보는 시간 (DB가 잠깐 끊겨도 놓치지 않게) */
const MODERATION_LOOKBACK_MS = 10 * 60_000;

/** 게임에 들어올 수 없는 이유. 접속할 때와 게임 중에 내보낼 때 함께 씀 */
export const BLOCK_MESSAGE = {
  withdrawal_pending: '탈퇴 유예 중',
  suspended: '이용이 정지된 계정',
  /** 계정이 파기됨 */
  unauthorized: '로그인이 필요합니다',
};

const nextBoundary = (now: number): number => (Math.floor(now / ROUND_MS) + 1) * ROUND_MS;

export class RoundEngine {
  private connections = new Map<string, Connection>();
  private players = new Map<string, Player>();
  private round: LiveRound | null = null;
  private prepared: { startAt: number; round: PreparedRound | null } | null = null;
  private hourly: Ranking = { entries: [], me: null, participants: 0 };
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  /** 실제 시각 − 단조 시계 */
  private clockOffset = Date.now() - performance.now();
  private day = kstDayStart(this.now());
  /** 켜진 뒤 문제를 한 번이라도 냈는지 — 그 뒤 처음 접속한 사용자는 문제를 놓친 것이므로 콤보 0 */
  private hasOpened = false;
  private ping = { id: 0, sentAt: 0 };
  /** 이미 적용한 제재·공지 */
  private moderated = new Set<string>();
  /** DB 작업을 순서대로 처리하는 줄 */
  private work: Promise<void> = Promise.resolve();

  constructor(private readonly db: Db) {}

  async start(): Promise<void> {
    const aborted = await abortUnfinishedRounds(this.db, new Date());
    if (aborted > 0) log(`결과 없이 끝난 회차 ${aborted}개를 중단 처리`);
    await this.syncModeration(false);
    await this.refreshHourly(this.now());
    await this.prepareNext();
    this.scheduleNext();
  }

  /** 새 회차를 멈추고, 저장 중인 결과까지 끝낸 뒤 반환 */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    await this.idle();
  }

  /** 밀린 DB 작업이 모두 끝날 때까지 기다림 */
  idle(): Promise<void> {
    return this.work;
  }

  // ---------- 시계 ----------

  private now(): number {
    return Math.floor(this.clockOffset + performance.now());
  }

  private syncClock(): void {
    this.clockOffset = Date.now() - performance.now();
  }

  // ---------- 접속 ----------

  async connect(user: User, conn: Connection, isOpen: () => boolean = () => true): Promise<void> {
    const progress = this.players.has(user.id) ? null : await loadProgress(this.db, user.id, new Date(this.day));
    if (!isOpen()) return; // DB를 읽는 동안 끊김
    if (progress && !this.players.has(user.id)) {
      const combo = this.hasOpened ? { combo: 0, comboMsSum: 0 } : {};
      this.players.set(user.id, { ...progress, ...combo, rttMs: null });
    }

    const old = this.connections.get(user.id);
    if (old) {
      this.markLeft(user.id);
      old.send(encodeServer('error', { code: 'replaced', message: '다른 기기에서 접속함' }));
      old.close();
    }
    this.connections.set(user.id, conn);
    conn.send(encodeServer('session.ready', { userId: user.id, nickname: user.nickname, protocolVersion: PROTOCOL_VERSION }));
    conn.send(this.snapshot(user.id));
  }

  disconnect(userId: string, conn: Connection): void {
    if (this.connections.get(userId) !== conn) return; // 이미 새 연결로 교체됨
    this.connections.delete(userId);
    this.markLeft(userId);
  }

  /** 게임에서 내보냄. 앱은 이유(code)에 맞는 화면으로 옮겨 감 */
  kick(userId: string, code: keyof typeof BLOCK_MESSAGE): void {
    const conn = this.connections.get(userId);
    if (!conn) return;
    this.disconnect(userId, conn);
    conn.send(encodeServer('error', { code, message: BLOCK_MESSAGE[code] }));
    conn.close();
  }

  private markLeft(userId: string): void {
    const r = this.round;
    const sentAt = r?.sentAt.get(userId);
    if (!r || sentAt === undefined || r.answers.has(userId) || r.leftAt.has(userId)) return;
    r.leftAt.set(userId, this.now() - sentAt);
  }

  /** 접속·재접속 시 현재 단계에 맞는 메시지 하나 (아키텍처 2.3) */
  private snapshot(userId: string): string {
    const now = this.now();
    const r = this.round;
    const sentAt = r?.sentAt.get(userId);
    if (!r || sentAt === undefined || r.waitSent) return this.waitMessage(now);
    if (r.results) return this.resultMessage(r, userId, now);
    // 답안 시간이 지났어도 마감 전이면 문제를 다시 보냄 → 끊긴 동안 제시간에 누른 답을 앱이 다시 보낼 수 있음
    const answered = r.answers.get(userId);
    return this.questionMessage(r, Math.min(Math.max(0, now - sentAt), ANSWER_MS), true, answered?.choiceIndex);
  }

  // ---------- 회차 진행 ----------

  private scheduleNext(): void {
    if (this.stopped) return;
    const r = this.round;
    const waiting = !r || r.waitSent;
    if (waiting) this.syncClock();
    const now = this.now();
    let nextAt: number;
    let action: () => void;
    if (r && !r.results) {
      nextAt = r.openedAt + PHASE_OFFSETS.close;
      action = () => this.closeRound(r);
    } else if (r && !r.waitSent) {
      nextAt = r.openedAt + PHASE_OFFSETS.wait;
      action = () => {
        r.waitSent = true;
        this.broadcastWait();
      };
    } else {
      const startAt = r ? Math.max(r.startAt + ROUND_MS, nextBoundary(now - MAX_OPEN_DELAY_MS)) : nextBoundary(now);
      nextAt = startAt;
      action = () => this.openRound(startAt);
    }
    this.timer = setTimeout(() => {
      // 타이머는 1ms쯤 일찍 울릴 수 있고, 대기 중에는 시계를 맞추려고 일부러 중간에 깸 → 아직 이르면 다시 기다림
      if (this.now() >= nextAt) action();
      this.scheduleNext();
    }, Math.min(Math.max(0, nextAt - now), waiting ? CLOCK_SYNC_MS : Infinity));
  }

  private openRound(startAt: number): void {
    const now = this.now();
    const prepared = this.prepared?.startAt === startAt ? this.prepared.round : null;
    if (!prepared || now - startAt > MAX_OPEN_DELAY_MS) {
      log(prepared ? '문제 공개 시각을 놓쳐 이번 회차를 건너뜀' : '낼 문제가 없어 이번 회차를 건너뜀 (문제가 등록돼 있는지 확인)');
      this.round = null;
      this.enqueue('다음 회차 준비', () => this.prepareNext());
      for (const conn of this.connections.values()) conn.send(this.waitMessage(now));
      return;
    }
    const day = kstDayStart(startAt);
    for (const [id, p] of this.players) {
      // 자정, 또는 앱을 닫은 채 다음 문제가 시작되면 콤보 초기화 (기획안 8.1)
      if (day !== this.day || !this.connections.has(id)) p.combo = p.comboMsSum = 0;
    }
    this.day = day;
    this.hasOpened = true;

    const r: LiveRound = {
      ...prepared,
      startAt,
      openedAt: now,
      sentAt: new Map(),
      leftAt: new Map(),
      answers: new Map(),
      results: null,
      participants: 0,
      correctCount: 0,
      waitSent: false,
    };
    this.round = r;
    const question = this.questionMessage(r, 0, false);
    for (const [id, conn] of this.connections) {
      r.sentAt.set(id, this.now());
      conn.send(question);
    }
    log(`문제 "${r.text}" → ${this.connections.size}명`);
    this.enqueue('출제 시각 기록', () => markServed(this.db, r.id));
  }

  answer(userId: string, msg: ClientMessageOf<'answer'>['data'], conn: Connection): void {
    if (this.connections.get(userId) !== conn) return; // 다른 기기로 교체된 연결
    const now = this.now();
    const r = this.round;
    const player = this.players.get(userId);
    const ack = (accepted: boolean, reason: AckReason) =>
      conn.send(encodeServer('answer.ack', { roundId: msg.roundId, choiceIndex: msg.choiceIndex, accepted, reason }));

    if (!r || !player || r.id !== msg.roundId) return ack(false, 'wrong_round');
    const sentAt = r.sentAt.get(userId);
    if (sentAt === undefined) return ack(false, 'not_sent');
    if (r.answers.has(userId)) return ack(false, 'duplicate');
    if (r.results || now > r.openedAt + PHASE_OFFSETS.close || msg.clientElapsedMs > ANSWER_MS) return ack(false, 'late');

    const { choiceIndex, clientElapsedMs } = msg;
    const serverElapsedMs = Math.max(0, now - sentAt);
    // 검증 (기획안 9.3): 물리적으로 불가능한 시간이면 무효, 통신 지연으로 설명 안 되는 차이는 의심 표시만
    const invalid = clientElapsedMs > serverElapsedMs + CLIENT_TIME_TOLERANCE_MS || clientElapsedMs < MIN_ANSWER_MS;
    const isSuspicious = invalid || serverElapsedMs - clientElapsedMs - (player.rttMs ?? 0) > SUSPICIOUS_GAP_MS;
    let status: LiveAnswer['status'] = invalid ? 'invalid' : choiceIndex === r.correctIndex ? 'correct' : 'wrong';

    // 이탈: 앱이 알려 주거나, 서버가 본 끊김 이후에 누른 답. 끊기기 전에 누르고 다시 보낸 답은 이탈이 아님
    const leftAt = r.leftAt.get(userId);
    const hasLeftApp = msg.leftApp || (leftAt !== undefined && clientElapsedMs >= leftAt);
    player.awayStreak = hasLeftApp ? player.awayStreak + 1 : 0;
    if (player.awayStreak >= AWAY_ANSWER_VOID_FROM) status = 'away_void';

    r.answers.set(userId, {
      choiceIndex,
      clientElapsedMs,
      serverElapsedMs,
      rttMs: player.rttMs,
      hasLeftApp,
      isSuspicious,
      status,
    });
    ack(true, null);
  }

  private closeRound(r: LiveRound): void {
    const correct = [...r.answers]
      .filter(([, a]) => a.status === 'correct')
      .sort(([, a], [, b]) => a.clientElapsedMs - b.clientElapsedMs);
    const rankOf = new Map<string, number>();
    correct.forEach(([id, a], i) => {
      const prev = correct[i - 1];
      rankOf.set(id, prev && prev[1].clientElapsedMs === a.clientElapsedMs ? rankOf.get(prev[0])! : i + 1);
    });

    const results = new Map<string, MyResult>();
    const rows: RoundAnswer[] = [];
    for (const userId of r.sentAt.keys()) {
      const player = this.players.get(userId)!;
      const a = r.answers.get(userId);
      const isCorrect = a?.status === 'correct';
      player.combo = isCorrect ? player.combo + 1 : 0;
      player.comboMsSum = isCorrect ? player.comboMsSum + a.clientElapsedMs : 0;

      const shown = a && a.status !== 'away_void' ? a : null; // 이탈 무효는 선택·시간을 남기지 않음 (아키텍처 2.4)
      results.set(userId, {
        status: a?.status ?? 'no_answer',
        choiceIndex: shown?.choiceIndex ?? null,
        clientElapsedMs: shown?.clientElapsedMs ?? null,
        score: isCorrect ? CORRECT_SCORE : 0,
        rank: rankOf.get(userId) ?? null,
        combo: player.combo,
        awayStreak: player.awayStreak,
      });
      if (!a) continue; // 무응답은 저장하지 않음
      rows.push({
        userId,
        status: a.status,
        choiceNo: shown ? r.choiceOrder[shown.choiceIndex]! : null,
        clientElapsedMs: shown?.clientElapsedMs ?? null,
        serverElapsedMs: a.serverElapsedMs,
        rttMs: a.rttMs,
        hasLeftApp: a.hasLeftApp,
        isSuspicious: a.isSuspicious,
        combo: player.combo,
        comboMsSum: player.comboMsSum,
      });
    }
    r.results = results;
    r.participants = rows.filter((a) => a.status !== 'away_void').length;
    r.correctCount = correct.length;

    const now = this.now();
    for (const [id, conn] of this.connections) {
      if (results.has(id)) conn.send(this.resultMessage(r, id, now));
    }
    log(`마감: 참여 ${r.participants}, 정답 ${r.correctCount}`);

    this.enqueue('회차 결과 저장', () => this.save(r.id, rows));
    this.enqueue('제재·공지 확인', () => this.syncModeration(true));
    this.enqueue('랭킹 계산', () => this.refreshHourly(r.startAt));
    this.enqueue('다음 회차 준비', () => this.prepareNext());
  }

  private broadcastWait(): void {
    const now = this.now();
    this.ping = { id: this.ping.id + 1, sentAt: performance.now() };
    const wait = this.waitMessage(now);
    const ping = encodeServer('ping', { id: this.ping.id });
    for (const conn of this.connections.values()) {
      conn.send(wait);
      conn.send(ping);
    }
  }

  pong(userId: string, id: number): void {
    const player = this.players.get(userId);
    if (player && id === this.ping.id) player.rttMs = Math.round(performance.now() - this.ping.sentAt);
  }

  // ---------- DB 작업 ----------

  private enqueue(what: string, job: () => Promise<void>): void {
    this.work = this.work.then(job).catch((e: unknown) => logError(what, e));
  }

  /** DB가 잠깐 끊겨도 결과를 잃지 않게 몇 번 다시 시도 */
  private async save(roundId: string, rows: RoundAnswer[]): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        await finishRound(this.db, roundId, rows);
        return;
      } catch (e) {
        const delay = SAVE_RETRY_MS[attempt];
        if (delay === undefined) throw e;
        logError(`회차 결과 저장 ${attempt + 1}번째 실패, 다시 시도`, e);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }

  /**
   * 관리 웹이나 터미널에서 한 제재·공지·탈퇴·파기를 게임 중인 사용자에게 적용 (회차마다 결과를 보여 준 뒤).
   * 켤 때 이미 있던 것은 적용하지 않음: 접속할 때 상태와 콤보를 DB에서 읽고, 알림은 앱이 목록으로 받음.
   */
  private async syncModeration(apply: boolean): Promise<void> {
    const since = new Date(this.now() - MODERATION_LOOKBACK_MS);
    const { sanctions, notices, blocked } = await recentModeration(this.db, since, [...this.connections.keys()]);
    const isNew = ({ id }: { id: string }) => !this.moderated.has(id) && this.moderated.add(id) && apply;
    for (const s of sanctions.filter(isNew)) {
      const player = this.players.get(s.userId);
      if (player && s.scoresVoidFrom) player.combo = player.comboMsSum = 0;
      const { id, title, body } = sanctionItem(s);
      this.connections.get(s.userId)?.send(encodeServer('notice', { id, title, body }));
    }
    for (const { id, status } of blocked) this.kick(id, status ?? 'unauthorized');
    for (const { id, title, body } of notices.filter(isNew).map(noticeItem)) {
      for (const conn of this.connections.values()) conn.send(encodeServer('notice', { id, title, body }));
    }
  }

  private async refreshHourly(at: number): Promise<void> {
    this.hourly = await getRanking(this.db, 'hourly', 'current', at);
  }

  private async prepareNext(): Promise<void> {
    const startAt = nextBoundary(this.now());
    this.prepared = { startAt, round: await prepareRound(this.db, new Date(startAt)) };
  }

  // ---------- 메시지 ----------

  private questionMessage(r: LiveRound, elapsedMs: number, resumed: boolean, answered?: number): string {
    return encodeServer('round.question', {
      roundId: r.id,
      category: r.category,
      text: r.text,
      choices: r.choices,
      answerWindowMs: ANSWER_MS,
      elapsedMs,
      resumed,
      alreadyAnswered: answered === undefined ? null : { choiceIndex: answered },
    });
  }

  private waitMessage(now: number): string {
    const nextAt = nextBoundary(now);
    return encodeServer('round.wait', {
      nextRoundId: (this.prepared?.startAt === nextAt && this.prepared.round?.id) || `r${nextAt}`,
      msUntilQuestion: nextAt - now,
      hourlyTop: this.hourly.entries.slice(0, 5),
      hourlyParticipants: this.hourly.participants,
    });
  }

  private resultMessage(r: LiveRound, userId: string, now: number): string {
    return encodeServer('round.result', {
      roundId: r.id,
      correctIndex: r.correctIndex,
      explanation: r.explanation,
      my: r.results!.get(userId)!,
      participants: r.participants,
      correctCount: r.correctCount,
      msUntilNextQuestion: Math.max(0, r.startAt + ROUND_MS - now),
    });
  }
}
