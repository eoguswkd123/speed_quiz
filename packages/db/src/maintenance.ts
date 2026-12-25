/** 매일 한 번 하는 정리: 난이도 조정, 출제 중지, 탈퇴자 파기. 모두 여러 번 실행해도 안전 */
import type { Db } from './client';

/** 탈퇴 유예, 그리고 처음 설정을 기다려 주는 기간 */
const GRACE_MS = 7 * 24 * 3600_000;
/** 응답이 이만큼 쌓이기 전에는 정답률을 믿지 않음 (기획안 8.5) */
const MIN_ANSWERS = 30;

/** 실제 정답률로 난이도를 다시 매김 (90/70/50/30% 경계). 바뀐 문제 수를 반환 */
export function adjustDifficulty(db: Db, now = new Date()): Promise<number> {
  return db.$executeRaw`
    UPDATE questions q SET difficulty = n.difficulty, difficulty_adjusted_at = ${now}
    FROM (
      SELECT id, CASE
        WHEN correct_count >= answer_count * 0.9 THEN 1
        WHEN correct_count >= answer_count * 0.7 THEN 2
        WHEN correct_count >= answer_count * 0.5 THEN 3
        WHEN correct_count >= answer_count * 0.3 THEN 4
        ELSE 5 END AS difficulty
      FROM questions WHERE answer_count >= ${MIN_ANSWERS}
    ) n
    WHERE n.id = q.id AND n.difficulty <> q.difficulty`;
}

/**
 * 정답률 95% 이상이나 10% 미만이면 출제를 멈추고 사람이 확인 (기획안 8.5). 멈춘 문제 수를 반환.
 * 확인 후 다시 낼 때 중지사유를 남겨 두면, 다음 날 또 멈추지 않음.
 */
export function pauseOutliers(db: Db): Promise<number> {
  return db.$executeRaw`
    UPDATE questions SET serve_status = 'paused',
      pause_reason = '정답률 ' || round(correct_count * 100.0 / answer_count) || '% (응답 ' || answer_count || '명)'
    WHERE serve_status = 'available' AND pause_reason IS NULL AND answer_count >= ${MIN_ANSWERS}
      AND (correct_count >= answer_count * 0.95 OR correct_count < answer_count * 0.1)`;
}

/**
 * 탈퇴 신청 후 7일이 지난 사용자를 삭제. 세션은 함께 지워지고 답안은 사용자만 비워져 익명이 됨 (기획안 5.2).
 * 가입한 지 7일이 지나도록 처음 설정을 마치지 않은 계정도 삭제: 약관에 동의하지 않았고, 만 14세 미만을 고르고 앱을 닫았을 수 있음
 */
export async function purgeWithdrawn(db: Db, now = new Date()): Promise<number> {
  const until = { lte: new Date(now.getTime() - GRACE_MS) };
  const { count } = await db.user.deleteMany({
    where: { OR: [{ status: 'withdrawal_pending', withdrawalRequestedAt: until }, { nickname: null, createdAt: until }] },
  });
  return count;
}
