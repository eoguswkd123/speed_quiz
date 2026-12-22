import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // DB 패키지와 같은 테스트 DB를 씀 (packages/db/.env의 TEST_DATABASE_URL)
    globalSetup: ['../../packages/db/src/test/global-setup.ts'],
    fileParallelism: false,
  },
});
