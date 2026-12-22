import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from './generated/prisma/client';

/**
 * DB 클라이언트 생성. 접속 정보는 호출하는 쪽(서버·테스트)이 넘김 —
 * 라이브러리는 .env를 직접 읽지 않음.
 */
export function createDb(connectionString: string): PrismaClient {
  // Prisma는 시각을 UTC 숫자로만 보내고 시간대를 표시하지 않음 → 연결을 UTC로 고정하지 않으면
  // DB가 자기 시간대(한국)로 해석해 9시간 이르게 저장됨. DB의 기본 시간대 설정과는 상관없음
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, options: '-c TimeZone=UTC' }) });
}

export type Db = PrismaClient;
