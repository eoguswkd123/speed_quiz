/**
 * 하루 배치 (기획안 8.5·9.4). 0시 5분에 실행하고, 실패하면 1분 뒤 다시 시도.
 * 어제 지표 집계 → 탈퇴자 파기, 난이도 조정·출제 중지. 어제 마지막 회차의 결과까지 저장된 뒤에 함.
 * 서버를 켤 때도 실행해, 꺼져 있던 동안 못 한 일을 채움.
 */
import { adjustDifficulty, collectMetrics, kstDayStart, pauseOutliers, purgeWithdrawn, type Db } from '@speed-quiz/db';

import { log, logError } from './log';

const AFTER_MIDNIGHT_MS = 5 * 60_000;
const CHECK_MS = 60_000;

export class DailyBatch {
  private metricsDoneFor = 0;
  private cleanupDoneFor = 0;
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> = Promise.resolve();

  constructor(private readonly db: Db) {}

  /** 첫 실행이 끝난 뒤 반환. 실패해도 게임은 진행되게 하고 1분 뒤 다시 시도 */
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
    const until = new Date(now.getTime() - AFTER_MIDNIGHT_MS);
    const day = kstDayStart(until.getTime());
    await this.checkMetrics(until, day);
    await this.checkCleanup(now, day);
  }

  private async checkMetrics(until: Date, day: number): Promise<void> {
    if (this.metricsDoneFor >= day) return;
    this.metricsDoneFor = day; // 오래 걸려도 겹쳐 실행하지 않게 먼저 표시
    try {
      const days = await collectMetrics(this.db, until);
      if (days > 0) log(`지표 집계: ${days}일치 저장`);
    } catch (e) {
      this.metricsDoneFor = 0;
      logError('지표 집계 (1분 뒤 다시 시도)', e);
    }
  }

  private async checkCleanup(now: Date, day: number): Promise<void> {
    if (this.cleanupDoneFor >= day) return;
    this.cleanupDoneFor = day;
    try {
      const purged = await purgeWithdrawn(this.db, now);
      const adjusted = await adjustDifficulty(this.db, now);
      const paused = await pauseOutliers(this.db);
      log(`하루 배치: 난이도 조정 ${adjusted}개, 출제 중지 ${paused}개, 탈퇴·설정 안 한 계정 파기 ${purged}개`);
    } catch (e) {
      this.cleanupDoneFor = 0;
      logError('하루 배치 (1분 뒤 다시 시도)', e);
    }
  }
}
