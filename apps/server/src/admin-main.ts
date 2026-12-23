/** 관리 API 시작. 실행: pnpm admin (관리 화면과 함께 켜짐) */
import 'dotenv/config';

import { createDb } from '@speed-quiz/db';

import { createAdminApi } from './admin';
import { log } from './log';

if (process.env['NODE_ENV'] === 'production') throw new Error('관리 API는 로그인 기능을 넣기 전까지 운영 환경에서 켤 수 없습니다');
const url = process.env['DATABASE_URL'];
if (!url) throw new Error('DATABASE_URL이 없습니다. apps/server/.env.example을 .env로 복사해 주세요');
const port = Number(process.env['ADMIN_PORT'] ?? 8788);

createAdminApi(createDb(url)).listen(port, '127.0.0.1', () => log(`관리 API :${port} (이 PC에서만 접속 가능)`));
