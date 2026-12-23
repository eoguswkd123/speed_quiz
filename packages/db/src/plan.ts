/**
 * 출제 계획: 하루치 회차의 문제를 미리 정함 (기획안 8.5).
 * 지킬 것: 24시간 안 재출제 금지, 주제 비율, 카테고리 고르게, 난이도 분포, 순서 섞기.
 * 문제가 모자라면 상식을 반복해서 채우되 MIN_GAP_MS 안에는 다시 내지 않음.
 */
import { ROUND_MS } from '@speed-quiz/protocol';

import type { Db } from './client';
import type { CategoryGroup } from './generated/prisma/client';
import { kstDayStart } from './rankings';
import { shuffledOrder } from './rounds';

const DAY_MS = 24 * 3600_000;
/** 문제가 모자랄 때도 같은 문제 사이에 두는 최소 간격 */
const MIN_GAP_MS = 10 * 60_000;
/** 그룹별 기본 비율. 상식 80% 이상, 넌센스 20% 이내 (기획안 8.5) */
const SHARE: Record<CategoryGroup, number> = { general: 0.8, nonsense: 0.1, calculation: 0.1 };
/** 상식이 모자라 다른 그룹으로 채울 때의 상한 */
const MAX_SHARE = 0.2;
/** 난이도 1~5의 목표 분포 (기획안 8.5) */
const DIFFICULTY_SHARE = [0.15, 0.25, 0.3, 0.2, 0.1];
/** 오래 안 나온 문제 중 이만큼을 후보로 두고 난이도를 맞춰 고름 */
const CANDIDATES = 20;

export interface PlanQuestion {
  id: string;
  category: string;
  group: CategoryGroup;
  difficulty: number;
  /** 마지막으로 나온(나올) 시각. 없으면 -Infinity */
  lastAt: number;
}

interface Bucket {
  /** 오래 안 나온 순 */
  queue: PlanQuestion[];
  quota: number;
  used: number;
  /** 같은 문제를 다시 내기까지 필요한 간격 */
  gap: number;
}

/** total을 똑같이 나누되 각자 가진 개수를 넘지 않게. 모두 써도 모자라면 가진 개수에 비례 */
function divide(total: number, counts: number[]): number[] {
  const sum = counts.reduce((a, b) => a + b, 0);
  if (sum <= total) return counts.map((c) => (total * c) / sum);
  const result = counts.map(() => 0);
  let left = total;
  let open = counts.map((_, i) => i).sort((a, b) => counts[a]! - counts[b]!);
  while (open.length > 0) {
    const [i, ...rest] = open;
    result[i!] = Math.min(counts[i!]!, left / open.length);
    left -= result[i!]!;
    open = rest;
  }
  return result;
}

function groupQuotas(slots: number, count: Record<CategoryGroup, number>): Record<CategoryGroup, number> {
  const groups: CategoryGroup[] = ['general', 'nonsense', 'calculation'];
  const quota = { general: 0, nonsense: 0, calculation: 0 };
  for (const g of groups) quota[g] = Math.min(SHARE[g] * slots, count[g]);
  const total = () => quota.general + quota.nonsense + quota.calculation;
  for (const g of groups) {
    const max = g === 'general' ? count[g] : Math.min(count[g], MAX_SHARE * slots);
    quota[g] += Math.min(Math.max(0, max - quota[g]), slots - total());
  }
  const short = slots - total();
  if (count.general > 0) quota.general += short; // 모자란 만큼은 상식을 반복
  else for (const g of groups) quota[g] = (slots * count[g]) / (count.nonsense + count.calculation);
  return quota;
}

/** 시각 순서대로 회차마다 낼 문제를 정함. pool이 비어 있으면 빈 배열 */
export function planSlots(slots: number[], pool: PlanQuestion[], random: () => number = Math.random): PlanQuestion[] {
  if (pool.length === 0 || slots.length === 0) return [];
  const shuffled = pool
    .map((q) => ({ q: { ...q }, r: random() }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.q)
    .sort((a, b) => (a.lastAt === b.lastAt ? 0 : a.lastAt - b.lastAt));

  const count = { general: 0, nonsense: 0, calculation: 0 };
  const byCategory = new Map<string, PlanQuestion[]>();
  for (const q of shuffled) {
    count[q.group]++;
    byCategory.set(q.category, [...(byCategory.get(q.category) ?? []), q]);
  }
  const quotas = groupQuotas(slots.length, count);
  const buckets: Bucket[] = [];
  for (const group of ['general', 'nonsense', 'calculation'] as const) {
    const queues = [...byCategory.values()].filter((list) => list[0]!.group === group);
    if (queues.length === 0) continue;
    divide(quotas[group], queues.map((q) => q.length)).forEach((quota, i) => {
      const queue = queues[i]!;
      buckets.push({ queue, quota, used: 0, gap: queue.length + 1e-6 >= quota ? DAY_MS : MIN_GAP_MS });
    });
  }

  const difficultyUsed = [0, 0, 0, 0, 0];
  return slots.map((at, i) => {
    // 몫보다 덜 나온 카테고리부터. 난수를 더해 순서가 규칙적으로 되풀이되지 않게 함
    const order = buckets
      .map((b) => ({ b, need: (b.quota * (i + 1)) / slots.length - b.used + random() }))
      .sort((x, y) => y.need - x.need)
      .map((x) => x.b);
    let bucket = order.find((b) => b.queue[0]!.lastAt <= at - b.gap);
    let pick = 0;
    if (bucket) {
      const limit = Math.max(1, Math.min(CANDIDATES, Math.floor(bucket.queue.length / 3)));
      let best = -Infinity;
      for (let k = 0; k < limit && bucket.queue[k]!.lastAt <= at - bucket.gap; k++) {
        const d = bucket.queue[k]!.difficulty - 1;
        const need = DIFFICULTY_SHARE[d]! * (i + 1) - difficultyUsed[d]!;
        if (need > best) [best, pick] = [need, k];
      }
    } else {
      // 간격을 지킬 문제가 하나도 없으면 가장 오래 안 나온 문제
      bucket = order.reduce((a, b) => (b.queue[0]!.lastAt < a.queue[0]!.lastAt ? b : a));
    }
    const [q] = bucket.queue.splice(pick, 1);
    q!.lastAt = at;
    bucket.queue.push(q!);
    bucket.used++;
    difficultyUsed[q!.difficulty - 1]!++;
    return q!;
  });
}

/**
 * from부터 그날(한국 시간) 끝까지, 아직 정해지지 않은 회차의 문제를 정해 저장. 여러 번 실행해도 안전.
 * 새로 정한 회차 수를 반환.
 */
export async function planDay(db: Db, from: Date, now = new Date()): Promise<number> {
  const end = kstDayStart(from.getTime()) + DAY_MS;
  const first = Math.ceil(from.getTime() / ROUND_MS) * ROUND_MS;
  const [existing, pool] = await Promise.all([
    db.round.findMany({ where: { startsAt: { gte: from, lt: new Date(end) } }, select: { startsAt: true } }),
    // 앞으로 나올 회차도 마지막 출제로 봄. 서버가 꺼져 있어 못 낸 지난 회차는 보지 않음
    db.$queryRaw<(Omit<PlanQuestion, 'lastAt'> & { lastMs: number | null })[]>`
      SELECT q.id, q.category_code AS category, c.category_group::text AS "group", q.difficulty::int AS difficulty,
             (extract(epoch FROM GREATEST(q.last_served_at, s.at)) * 1000)::float8 AS "lastMs"
      FROM questions q
      JOIN question_categories c ON c.code = q.category_code
      LEFT JOIN (
        SELECT question_id, max(starts_at) AS at FROM rounds
        WHERE status = 'scheduled' AND starts_at > ${now} GROUP BY question_id
      ) s ON s.question_id = q.id
      WHERE q.review_status = 'approved' AND q.serve_status = 'available' AND c.is_active`,
  ]);
  const taken = new Set(existing.map((r) => r.startsAt.getTime()));
  const slots: number[] = [];
  for (let at = first; at < end; at += ROUND_MS) if (!taken.has(at)) slots.push(at);

  const picks = planSlots(slots, pool.map(({ lastMs, ...q }) => ({ ...q, lastAt: lastMs ?? -Infinity })));
  const rows = picks.map((q, i) => ({ startsAt: new Date(slots[i]!), questionId: q.id, choiceOrder: shuffledOrder() }));
  let added = 0;
  for (let i = 0; i < rows.length; i += 500) {
    added += (await db.round.createMany({ data: rows.slice(i, i + 500), skipDuplicates: true })).count;
  }
  return added;
}

/**
 * 오늘 남은 계획을 지우고 다시 만듦 (새로 승인한 문제를 바로 내고 싶을 때).
 * 곧 시작할 회차는 게임 서버가 이미 준비해 뒀으므로 1분 뒤부터 바꿈.
 */
export async function replanToday(db: Db, now = new Date()): Promise<number> {
  const from = new Date(now.getTime() + 60_000);
  const end = new Date(kstDayStart(now.getTime()) + DAY_MS);
  if (from >= end) return 0;
  await db.round.deleteMany({ where: { status: 'scheduled', startsAt: { gt: from, lt: end } } });
  return planDay(db, from, now);
}
