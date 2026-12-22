import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { config } from 'dotenv';

/** packages/db 폴더. 다른 패키지(apps/server)의 테스트에서 불러도 여기 .env와 마이그레이션을 씀 */
export const DB_ROOT = fileURLToPath(new URL('../..', import.meta.url));

config({ path: join(DB_ROOT, '.env'), quiet: true });

/**
 * 테스트 DB 주소. 테스트는 테이블을 비우므로 DB 이름이 `_test`로 끝날 때만 허용.
 * (주소 문자열 비교만으로는 localhost / 127.0.0.1처럼 다르게 적은 같은 DB를 못 막음)
 */
export function testDatabaseUrl(): string {
  const url = process.env['TEST_DATABASE_URL'];
  if (!url) {
    throw new Error('TEST_DATABASE_URL이 없습니다. packages/db/.env.example을 .env로 복사해 채워 주세요');
  }
  const name = decodeURIComponent(new URL(url).pathname.slice(1));
  if (!name.endsWith('_test')) {
    throw new Error(`테스트는 데이터를 지우므로 이름이 _test로 끝나는 DB만 쓸 수 있습니다 (지금: ${name || '이름 없음'})`);
  }
  return url;
}
