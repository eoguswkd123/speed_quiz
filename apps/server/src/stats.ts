/** 지표 보기 (관리 웹이 생기기 전까지 터미널에서 사용, 기획안 7.1). 어제까지의 값만 나옴 */
import 'dotenv/config';

import { createDb, dailySummaries, latestBreakdowns, weeklySummaries, type MetricSummary } from '@speed-quiz/db';
import { AGE_BAND_LABEL, type AgeBand } from '@speed-quiz/protocol';

const DAYS = 14;
const date = (d: Date) => d.toISOString().slice(0, 10);
const columns = (m: MetricSummary) => ({
  '주간 이용자(WAU)': m.weeklyActiveUsers,
  '피크 평균 참여자': Number(m.peakAverage.toFixed(1)),
  신규: m.newUsers,
  '7일 재방문율': m.returnRate === null ? '-' : `${Math.round(m.returnRate * 100)}%`,
});
const label = (value: string) =>
  AGE_BAND_LABEL[value as AgeBand] ?? ({ unknown: '알 수 없음', other: '기타' } as Record<string, string>)[value] ?? value;

const url = process.env['DATABASE_URL'];
if (!url) throw new Error('DATABASE_URL이 없습니다. apps/server/.env.example을 .env로 복사해 주세요');
const launch = process.env['LAUNCH_DATE'];
const db = createDb(url);
try {
  if (launch && !(/^\d{4}-\d{2}-\d{2}$/.test(launch) && !Number.isNaN(Date.parse(launch)))) {
    throw new Error('LAUNCH_DATE는 2027-06-07처럼 적어 주세요');
  }
  const days = await dailySummaries(db, DAYS);
  if (days.length === 0) {
    console.log('아직 집계한 날이 없습니다. 게임 서버가 매일 0시 5분에 어제 값을 저장합니다');
  } else {
    console.log(`최근 ${days.length}일 (WAU는 그날까지 7일 동안 답한 사람, 재방문율은 7일이 지나야 나옴)`);
    console.table(Object.fromEntries(days.map((d) => [date(d.from), { ...columns(d), '피크 시각': d.peakHour === null ? '-' : `${d.peakHour}시` }])));

    const breakdowns = await latestBreakdowns(db);
    for (const [dimension, title] of [['age_band', '연령대'], ['referrer', '유입 경로']] as const) {
      const rows = breakdowns.filter((b) => b.dimension === dimension);
      if (rows.length === 0) continue;
      console.log(`${title}별 주간 이용자 (${date(rows[0]!.metricDate)}까지 7일)`);
      console.table(Object.fromEntries(rows.map((b) => [label(b.value), { 인원: b.weeklyActiveUsers }])));
    }

    if (launch) {
      const weeks = await weeklySummaries(db, launch);
      console.log(`출시일 ${launch}부터 주차별 (끝난 주만)`);
      if (weeks.length === 0) console.log('아직 끝난 주가 없습니다');
      else console.table(Object.fromEntries(weeks.map((w) => [`${date(w.from)} ~ ${date(w.to)}`, columns(w)])));
    } else console.log('출시한 뒤 apps/server/.env에 LAUNCH_DATE="YYYY-MM-DD"를 넣으면 주차별 값도 나옵니다');
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
