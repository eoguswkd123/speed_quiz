// Prisma 7: .env를 자동으로 읽지 않으므로 dotenv로 불러옴
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  // 폴더 지정 → 안의 *.prisma 파일을 모두 읽음 (테이블 묶음별로 파일 분리)
  schema: 'prisma/schema',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // generate는 접속 없이도 동작해야 하므로 env()가 아닌 process.env 사용
    url: process.env['DATABASE_URL'],
  },
});
