/** 공지 명령 (관리 웹이 생기기 전까지 터미널에서 사용, 기획안 9.1) */
import 'dotenv/config';

import { addNotice, createDb, type Db } from '@speed-quiz/db';

const USAGE = `사용법
  pnpm notices list                       공지 목록
  pnpm notices add "<제목>" "<내용>"      모든 사용자에게 공지
  pnpm notices delete <번호>              목록의 번호로 내리기`;

async function run(db: Db, command: string | undefined, args: string[]): Promise<void> {
  if (command === 'add') {
    const [title, body, ...extra] = args.map((x) => x.trim());
    if (!title || !body || extra.length > 0) throw new Error(`제목과 내용을 각각 따옴표로 묶어 주세요\n${USAGE}`);
    await addNotice(db, title, body);
    return console.log('공지를 올렸습니다. 게임 중인 사용자에게는 30초 안에 알려집니다');
  }
  if (command !== 'list' && command !== 'delete') throw new Error(USAGE);
  const all = await db.notice.findMany({ orderBy: { createdAt: 'asc' } }); // 새 공지를 올려도 번호가 바뀌지 않게 오래된 것부터
  if (command === 'list') {
    if (all.length === 0) console.log('공지가 없습니다');
    all.forEach((n, i) => console.log(`${i + 1}. [${n.createdAt.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}] ${n.title}\n   ${n.body}`));
    return;
  }
  const target = all[Number(args[0]) - 1];
  if (!target) throw new Error('그 번호의 공지가 없습니다. pnpm notices list로 확인해 주세요');
  await db.notice.delete({ where: { id: target.id } });
  console.log(`공지를 내렸습니다: ${target.title}`);
}

const url = process.env['DATABASE_URL'];
if (!url) throw new Error('DATABASE_URL이 없습니다. apps/server/.env.example을 .env로 복사해 주세요');
const [command, ...args] = process.argv.slice(2);
const db = createDb(url);
try {
  await run(db, command, args);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
