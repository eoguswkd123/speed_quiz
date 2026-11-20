import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from './generated/prisma/client';

/**
 * DB 클라이언트 생성. 접속 정보는 호출하는 쪽(서버·테스트)이 넘김 —
 * 라이브러리는 .env를 직접 읽지 않음.
 */
export function createDb(connectionString: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

export type Db = PrismaClient;
