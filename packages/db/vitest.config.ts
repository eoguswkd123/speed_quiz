import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 테스트 DB에 최신 마이그레이션을 적용한 뒤 실행
    globalSetup: ['./src/test/global-setup.ts'],
    // 같은 테스트 DB를 쓰므로 파일을 동시에 돌리지 않음
    fileParallelism: false,
  },
});
