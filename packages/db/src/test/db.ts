import { createDb } from '../client';
import { testDatabaseUrl } from './url';

/** 테스트 DB 클라이언트 + 테이블 비우기 */
export const testDb = createDb(testDatabaseUrl());

/** 마이그레이션이 넣는 기본(참조) 데이터 테이블 — 비우지 않음 */
const REFERENCE_TABLES = new Set(['_prisma_migrations', 'question_categories']);

export async function resetTables(): Promise<void> {
  const rows = await testDb.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
  const targets = rows.map((r) => r.tablename).filter((t) => !REFERENCE_TABLES.has(t));
  if (targets.length === 0) return;
  // 참조 테이블은 남기고 나머지만 비움 (CASCADE는 비우는 테이블을 가리키는 쪽에만 적용됨)
  await testDb.$executeRawUnsafe(`TRUNCATE ${targets.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`);
}
