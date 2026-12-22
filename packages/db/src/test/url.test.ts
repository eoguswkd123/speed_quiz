import { afterEach, expect, it, vi } from 'vitest';

import { testDatabaseUrl } from './url';

afterEach(() => vi.unstubAllEnvs());

it('이름이 _test로 끝나는 DB만 허용', () => {
  vi.stubEnv('TEST_DATABASE_URL', 'postgresql://u:p@localhost:5432/speed_quiz_test?schema=public');
  expect(testDatabaseUrl()).toContain('speed_quiz_test');
  vi.stubEnv('TEST_DATABASE_URL', 'postgresql://u:p@127.0.0.1:5432/speed_quiz_local');
  expect(() => testDatabaseUrl()).toThrow(/_test/);
  vi.stubEnv('TEST_DATABASE_URL', '');
  expect(() => testDatabaseUrl()).toThrow(/없습니다/);
});
