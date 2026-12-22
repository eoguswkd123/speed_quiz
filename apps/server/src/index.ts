/** 게임 서버 시작·종료. 실행: pnpm server (환경 변수는 .env.example 참고) */
import 'dotenv/config';

import { networkInterfaces } from 'node:os';

import { createDb } from '@speed-quiz/db';

import { createApp } from './app';
import { RoundEngine } from './engine';
import { log, logError } from './log';

const url = process.env['DATABASE_URL'];
if (!url) throw new Error('DATABASE_URL이 없습니다. apps/server/.env.example을 .env로 복사해 주세요');
const port = Number(process.env['PORT'] ?? 8787);
const allowDevLogin = process.env['ALLOW_DEV_LOGIN'] === 'true' && process.env['NODE_ENV'] !== 'production';

const db = createDb(url);
const engine = new RoundEngine(db);
await engine.start();

const server = createApp(db, engine, { allowDevLogin });
server.listen(port, '0.0.0.0', () => {
  log(`게임 서버 :${port} (개발용 로그인 ${allowDevLogin ? '켜짐' : '꺼짐'})`);
  for (const n of Object.values(networkInterfaces()).flat()) {
    if (n && n.family === 'IPv4' && !n.internal) log(`  폰에서 접속할 주소 후보: http://${n.address}:${port}`);
  }
});

let closing = false;
async function shutdown(): Promise<void> {
  if (closing) return;
  closing = true;
  log('종료 중 — 저장 중인 결과를 마무리');
  setTimeout(() => process.exit(1), 10_000).unref(); // DB가 응답하지 않아도 끝나게
  try {
    await engine.stop();
    await db.$disconnect();
  } catch (e) {
    logError('종료', e);
  }
  process.exit(0);
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
