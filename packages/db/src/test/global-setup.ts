/**
 * 테스트 시작 전 1회: TEST_DATABASE_URL에 마이그레이션 적용 (prisma migrate deploy).
 * 개발 DB(DATABASE_URL)는 절대 건드리지 않음.
 */
import { execSync } from 'node:child_process';

import 'dotenv/config';

export default function setup(): void {
  const url = process.env['TEST_DATABASE_URL'];
  if (!url) {
    throw new Error('TEST_DATABASE_URL이 없습니다. packages/db/.env.example을 .env로 복사해 채워 주세요');
  }
  if (url === process.env['DATABASE_URL']) {
    throw new Error('TEST_DATABASE_URL이 DATABASE_URL과 같습니다. 테스트는 데이터를 지우므로 별도 DB를 쓰세요');
  }
  execSync('pnpm exec prisma migrate deploy', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });
}
