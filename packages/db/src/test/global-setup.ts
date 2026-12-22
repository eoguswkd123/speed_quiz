/**
 * 테스트 시작 전 1회: TEST_DATABASE_URL에 마이그레이션 적용 (prisma migrate deploy).
 * 개발 DB(DATABASE_URL)는 절대 건드리지 않음.
 */
import { execSync } from 'node:child_process';

import { DB_ROOT, testDatabaseUrl } from './url';

export default function setup(): void {
  const url = testDatabaseUrl();
  execSync('pnpm exec prisma migrate deploy', { cwd: DB_ROOT, stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });
}
