import 'dotenv/config';

import { createDb } from '../client';

/** 테스트 DB 클라이언트 + 모든 테이블 비우기 */
export const testDb = createDb(process.env['TEST_DATABASE_URL']!);

export async function resetTables(): Promise<void> {
  const rows = await testDb.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (rows.length === 0) return;
  const list = rows.map((r) => `"${r.tablename}"`).join(', ');
  await testDb.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}
