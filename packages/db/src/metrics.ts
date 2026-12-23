/**
 * 지표 집계 (기획안 2.2·7.1·9.4). 답을 낸 사람만 셈 (이탈 무효 제외). 운영자 계정은 모든 지표에서 제외.
 * 주간 이용자를 "그날까지 7일" 값으로 매일 저장 → 출시일이 언제든 그 주 마지막 날의 값이 주차별 WAU.
 */
import type { Db } from './client';
import { Prisma, type DailyMetric, type MetricDimension } from './generated/prisma/client';
import { kstDayStart } from './rankings';

const DAY_MS = 24 * 3600_000;
const KST_OFFSET_MS = 9 * 3600_000;
/** 재방문을 보는 기간 (D1~D7) */
const RETURN_DAYS = 7;

/** 그날 0시(한국 시간) ↔ DB의 날짜 칼럼 (UTC 0시로 주고받음) */
const toDate = (dayStart: number): Date => new Date(dayStart + KST_OFFSET_MS);
const fromDate = (date: Date): number => date.getTime() - KST_OFFSET_MS;

interface Person {
  ageBand: string | null;
  referrer: string | null;
}

/** 설치 링크에서 어느 커뮤니티인지(utm_source)만 남김. 광고 클릭 번호처럼 한 사람을 가리킬 수 있는 값은 저장하지 않음 */
export function referrerSource(raw: string | null): string {
  if (!raw) return 'unknown';
  return new URLSearchParams(raw).get('utm_source')?.trim().toLowerCase().slice(0, 50) || 'other';
}

const VALUE_OF: Record<MetricDimension, (p: Person) => string> = {
  age_band: (p) => p.ageBand ?? 'unknown',
  referrer: (p) => referrerSource(p.referrer),
};
const DIMENSIONS = Object.keys(VALUE_OF) as MetricDimension[];

interface Player extends Person {
  /** 답한 날들. 0 = 7일 전, 7 = 집계하는 날 */
  days: number[];
  /** 처음 답한 날 (같은 기준). 그보다 전이면 음수 */
  firstDay: number;
}

/**
 * 집계하는 날과 그 앞 7일 동안 답한 사람들. 이 한 번의 조회로 WAU·신규·재방문을 모두 계산.
 * 처음 답한 날은 사람마다 색인으로 첫 답 하나만 찾음 → 기록이 쌓여도 느려지지 않음.
 */
function playersUntil(tx: Prisma.TransactionClient, start: number, end: number): Promise<Player[]> {
  const from = new Date(start);
  const dayOf = Prisma.sql`floor(extract(epoch FROM r.starts_at - ${from}::timestamptz) / 86400)::int`;
  return tx.$queryRaw<Player[]>`
    SELECT u.age_band::text AS "ageBand", u.install_referrer AS referrer, p.days, f."firstDay"
    FROM (
      SELECT a.user_id, array_agg(DISTINCT ${dayOf}) AS days
      FROM rounds r JOIN answers a ON a.round_id = r.id
      WHERE r.starts_at >= ${from} AND r.starts_at < ${new Date(end)} AND a.status <> 'away_void'
      GROUP BY a.user_id
    ) p
    JOIN users u ON u.id = p.user_id AND NOT u.is_operator
    CROSS JOIN LATERAL (
      SELECT ${dayOf} AS "firstDay" FROM answers a JOIN rounds r ON r.id = a.round_id
      WHERE a.user_id = u.id AND a.status <> 'away_void'
      ORDER BY a.created_at LIMIT 1
    ) f`;
}

function countBy(people: Person[], dimension: MetricDimension): Map<string, number> {
  const counts = new Map<string, number>();
  for (const p of people) counts.set(VALUE_OF[dimension](p), (counts.get(VALUE_OF[dimension](p)) ?? 0) + 1);
  return counts;
}

async function collectDay(tx: Prisma.TransactionClient, day: number): Promise<void> {
  const end = day + DAY_MS;
  const metricDate = toDate(day);
  const players = await playersUntil(tx, day - RETURN_DAYS * DAY_MS, end);
  const active = players.filter((p) => p.days.some((d) => d > 0));
  const added = players.filter((p) => p.firstDay === RETURN_DAYS);
  // 답이 가장 많은 1시간. 답이 없던 회차도 문제 수에 넣어 평균을 냄
  const [peak] = await tx.$queryRaw<{ hour: number; answers: number; average: number }[]>`
    SELECT extract(hour FROM r.starts_at AT TIME ZONE 'Asia/Seoul')::int AS hour, count(u.id)::int AS answers,
           count(u.id)::float8 / count(DISTINCT r.id) AS average
    FROM rounds r
    LEFT JOIN answers a ON a.round_id = r.id AND a.status <> 'away_void'
    LEFT JOIN users u ON u.id = a.user_id AND NOT u.is_operator
    WHERE r.status IN ('finished', 'voided') AND r.starts_at >= ${new Date(day)} AND r.starts_at < ${new Date(end)}
    GROUP BY 1 ORDER BY answers DESC, hour LIMIT 1`;
  await tx.dailyMetric.create({
    data: {
      metricDate,
      weeklyActiveUsers: active.length,
      peakHour: peak?.answers ? peak.hour : null,
      peakAvgParticipants: peak?.average ?? 0,
      newUsers: added.length,
    },
  });
  await tx.dailyMetricBreakdown.createMany({
    data: DIMENSIONS.flatMap((dimension) => {
      const [activeBy, addedBy] = [countBy(active, dimension), countBy(added, dimension)];
      return [...activeBy].map(([value, n]) => ({
        metricDate, dimension, value, weeklyActiveUsers: n, newUsers: addedBy.get(value) ?? 0,
      }));
    }),
  });

  // 지난 7일의 신규 이용자가 다시 왔는지 갱신. 그사이 탈퇴로 파기된 사람은 세지 못하므로 전에 센 수보다 줄이지 않음
  for (let ago = RETURN_DAYS; ago > 0; ago--) {
    const d = day - ago * DAY_MS;
    const firstDay = RETURN_DAYS - ago;
    const returned = players.filter((p) => p.firstDay === firstDay && p.days.some((x) => x > firstDay));
    if (returned.length === 0) continue;
    await tx.$executeRaw`
      UPDATE daily_metrics SET returned_users = LEAST(new_users, GREATEST(returned_users, ${returned.length}::int))
      WHERE metric_date = ${toDate(d)}::date`;
    for (const dimension of DIMENSIONS) {
      for (const [value, n] of countBy(returned, dimension)) {
        await tx.$executeRaw`
          UPDATE daily_metric_breakdowns SET returned_users = LEAST(new_users, GREATEST(returned_users, ${n}::int))
          WHERE metric_date = ${toDate(d)}::date AND dimension = ${dimension}::metric_dimension AND value = ${value}`;
      }
    }
  }
}

/**
 * 어제(한국 시간)까지 아직 집계하지 않은 날을 오래된 날부터 저장. 여러 번 실행해도 안전. 저장한 날 수를 반환.
 * 서버가 꺼져 있던 날은 0으로 저장. 첫 회차가 있던 날부터 시작.
 */
export async function collectMetrics(db: Db, now = new Date()): Promise<number> {
  const [last, first] = await Promise.all([
    db.dailyMetric.findFirst({ orderBy: { metricDate: 'desc' } }),
    db.round.findFirst({ where: { status: { in: ['finished', 'voided'] } }, orderBy: { startsAt: 'asc' } }),
  ]);
  if (!last && !first) return 0;
  const today = kstDayStart(now.getTime());
  let days = 0;
  for (let day = last ? fromDate(last.metricDate) + DAY_MS : kstDayStart(first!.startsAt.getTime()); day < today; day += DAY_MS) {
    await db.$transaction((tx) => collectDay(tx, day), { timeout: 60_000 });
    days++;
  }
  return days;
}

export interface MetricSummary {
  from: Date;
  to: Date;
  weeklyActiveUsers: number;
  /** 일별 피크 평균 참여자 수의 평균 */
  peakAverage: number;
  newUsers: number;
  /** 7일이 모두 지난 신규 이용자만으로 계산한 7일 재방문율 (0~1). 아직 없으면 null */
  returnRate: number | null;
}

/** 재방문을 볼 7일이 모두 집계된 날의 신규 이용자만으로 재방문율 계산 */
function returnRate(days: DailyMetric[], lastDate: Date): number | null {
  const settled = days.filter((d) => d.metricDate.getTime() + RETURN_DAYS * DAY_MS <= lastDate.getTime());
  const newUsers = settled.reduce((n, d) => n + d.newUsers, 0);
  return newUsers > 0 ? settled.reduce((n, d) => n + d.returnedUsers, 0) / newUsers : null;
}

/** 최근 집계. 오래된 날부터 */
export async function dailySummaries(db: Db, count: number): Promise<(MetricSummary & { peakHour: number | null })[]> {
  const days = (await db.dailyMetric.findMany({ orderBy: { metricDate: 'desc' }, take: count })).reverse();
  return days.map((d) => ({
    from: d.metricDate,
    to: d.metricDate,
    weeklyActiveUsers: d.weeklyActiveUsers,
    peakHour: d.peakHour,
    peakAverage: d.peakAvgParticipants,
    newUsers: d.newUsers,
    returnRate: returnRate([d], days.at(-1)!.metricDate),
  }));
}

/** 출시일(YYYY-MM-DD)부터 7일씩 나눈 주차별 값. 7일이 모두 집계된 주만 (기획안 7.1) */
export async function weeklySummaries(db: Db, launchDate: string): Promise<MetricSummary[]> {
  const days = await db.dailyMetric.findMany({ where: { metricDate: { gte: new Date(launchDate) } }, orderBy: { metricDate: 'asc' } });
  // 집계는 빠진 날 없이 이어지지만, 첫 집계가 출시일보다 늦으면 주차가 밀리지 않게 날짜로 나눔
  const weeks = new Map<number, DailyMetric[]>();
  for (const d of days) {
    const week = Math.floor((d.metricDate.getTime() - Date.parse(launchDate)) / (7 * DAY_MS));
    weeks.set(week, [...(weeks.get(week) ?? []), d]);
  }
  return [...weeks.values()]
    .filter((w) => w.length === 7)
    .map((w) => ({
      from: w[0]!.metricDate,
      to: w[6]!.metricDate,
      weeklyActiveUsers: w[6]!.weeklyActiveUsers,
      peakAverage: w.reduce((n, d) => n + d.peakAvgParticipants, 0) / 7,
      newUsers: w.reduce((n, d) => n + d.newUsers, 0),
      returnRate: returnRate(w, days.at(-1)!.metricDate),
    }));
}

/** 가장 최근 집계일의 연령대·유입 경로 분포 (주간 이용자 많은 순) */
export async function latestBreakdowns(db: Db) {
  const last = await db.dailyMetric.findFirst({
    orderBy: { metricDate: 'desc' },
    include: { breakdowns: { orderBy: [{ weeklyActiveUsers: 'desc' }, { value: 'asc' }] } },
  });
  return last?.breakdowns ?? [];
}
