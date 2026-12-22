/** 시각이 DB의 기본 시간대와 상관없이 정확히 저장되는지 (한국 시간 PC에서 9시간 이르게 저장되던 버그) */
import { afterAll, beforeEach, expect, it } from 'vitest';

import { Prisma } from './generated/prisma/client';
import { createDb } from './client';
import { resetTables, testDb } from './test/db';
import { testDatabaseUrl } from './test/url';

const name = Prisma.raw(`"${decodeURIComponent(new URL(testDatabaseUrl()).pathname.slice(1))}"`);

beforeEach(resetTables);
afterAll(async () => {
  await testDb.$executeRaw`ALTER DATABASE ${name} RESET TimeZone`;
  await testDb.$disconnect();
});

it('DB 기본 시간대가 한국이어도 시각을 그대로 저장', async () => {
  await testDb.$executeRaw`ALTER DATABASE ${name} SET TimeZone = 'Asia/Seoul'`;
  const db = createDb(testDatabaseUrl()); // 바뀐 기본값은 새 연결부터 적용됨
  try {
    const at = new Date('2026-12-22T14:19:00.123Z'); // 한국 시간 23:19
    const { id } = await db.user.create({ data: { lastSeenAt: at, devDevice: 'tz' } });
    const [row] = await db.$queryRaw<{ ms: number; kst: string; gap: number; same: boolean }[]>`
      SELECT (extract(epoch FROM last_seen_at) * 1000)::float8 AS ms,
             to_char(last_seen_at AT TIME ZONE 'Asia/Seoul', 'HH24:MI') AS kst,
             abs(extract(epoch FROM now() - created_at))::float8 AS gap,
             last_seen_at = ${at} AS same
      FROM users WHERE id = ${id}::uuid`;
    expect(row).toMatchObject({ ms: at.getTime(), kst: '23:19', same: true });
    expect(row!.gap).toBeLessThan(60); // DB 시계와 앱 시계가 같은 시각을 가리킴
    expect((await db.user.findUniqueOrThrow({ where: { id } })).lastSeenAt).toEqual(at);
  } finally {
    await db.$disconnect();
  }
});
