/**
 * 하루 배치 (기획안 8.5·9.4). 두 가지를 따로 실행하고, 실패하면 1분 뒤 다시 시도.
 * - 밤 11시 50분: 탈퇴자 파기 → 난이도 조정·출제 중지 → 다음 날 출제 계획. 0시 0초 문제부터 정해져 있어야 하므로 미리 함.
 * - 0시 5분: 어제 지표 집계. 마지막 회차의 결과까지 저장된 뒤에 함.
 * 서버를 켤 때도 실행해, 꺼져 있던 동안 못 한 일과 오늘 남은 계획을 채움.
 */
import { adjustDifficulty, collectMetrics, kstDayStart, pauseOutliers, planDay, purgeWithdrawn, type Db } from '@speed-quiz/db';

import { log, logError } from './log';

const DAY_MS = 24 * 3600_000;
const BEFORE_MIDNIGHT_MS = 10 * 60_000;
const AFTER_MIDNIGHT_MS = 5 * 60_000;
const CHECK_MS = 60_000;

/** 지금 계획돼 있어야 하는 마지막 날(0시). 밤 11시 50분부터는 내일 */
const targetDay = (now: number): number => kstDayStart(now + BEFORE_MIDNIGHT_MS);

export class DailyBatch {
  private doneFor = 0;
  private metricsDoneFor = 0;
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> = Promise.resolve();

  constructor(private readonly db: Db) {}

  /** 첫 실행이 끝난 뒤 반환. 실패해도 게임은 진행되게 하고(회차마다 문제를 고름) 1분 뒤 다시 시도 */
  async start(): Promise<void> {
    await this.check();
    this.timer = setInterval(() => {
      this.running = this.check();
    }, CHECK_MS);
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  /** 아직 안 한 일이 있으면 실행. 지표를 먼저: 오래 꺼져 있었다면 탈퇴자를 파기하기 전에 세어야 함 */
  async check(): Promise<void> {
    const now = new Date();
    await this.checkMetrics(now);
    await this.checkPlan(now);
  }

  private async checkMetrics(now: Date): Promise<void> {
    const until = new Date(now.getTime() - AFTER_MIDNIGHT_MS);
    const day = kstDayStart(until.getTime());
    if (this.metricsDoneFor >= day) return;
    this.metricsDoneFor = day;
    try {
      const days = await collectMetrics(this.db, until);
      if (days > 0) log(`지표 집계: ${days}일치 저장`);
    } catch (e) {
      this.metricsDoneFor = 0;
      logError('지표 집계 (1분 뒤 다시 시도)', e);
    }
  }

  private async checkPlan(now: Date): Promise<void> {
    const day = targetDay(now.getTime());
    if (this.doneFor >= day) return;
    this.doneFor = day; // 오래 걸려도 겹쳐 실행하지 않게 먼저 표시
    try {
      const purged = await purgeWithdrawn(this.db, now);
      const adjusted = await adjustDifficulty(this.db, now);
      const paused = await pauseOutliers(this.db);
      let planned = await planDay(this.db, now, now);
      if (day > now.getTime()) planned += await planDay(this.db, new Date(day), now);
      log(`하루 배치: 출제 계획 ${planned}회차, 난이도 조정 ${adjusted}개, 출제 중지 ${paused}개, 탈퇴자 파기 ${purged}명`);
    } catch (e) {
      this.doneFor = 0;
      logError('하루 배치 (1분 뒤 다시 시도)', e);
    }
  }
}
