/**
 * 사용자 확인·제재 명령 (관리 웹이 생기기 전까지 터미널에서 사용, 기획안 8.3).
 */
import 'dotenv/config';

import {
  cancelLastSanction,
  createDb,
  findUserByNickname,
  playStats,
  replaceNickname,
  sanctionItem,
  sanctionUser,
  type Db,
} from '@speed-quiz/db';
import { USER_STATUS_LABEL } from '@speed-quiz/protocol';

const USAGE = `사용법 (사유는 그 사용자의 알림 화면에 그대로 보임)
  pnpm users suspects                        최근 7일 동안 의심 표시가 있는 사용자
  pnpm users show <닉네임>                   상태, 최근 기록, 제재 이력
  pnpm users nickname <닉네임> "<사유>"      임시 닉네임으로 바꿈
  pnpm users warn <닉네임> "<사유>"          1차: 경고 + 오늘 점수 취소
  pnpm users suspend <닉네임> 7 "<사유>"     2차: 7일 정지 + 오늘 점수 취소 (3차는 30)
  pnpm users cancel <닉네임>                 가장 최근 경고·정지를 취소 (점수도 돌아옴)
  pnpm users operator <닉네임> on|off        운영자 지정·해제 (랭킹과 지표에서 빠짐)
  점수를 취소하지 않으려면 warn, suspend 끝에 --keep-scores`;

const kst = (d: Date) => d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });

function printStats(rows: Awaited<ReturnType<typeof playStats>>): void {
  console.table(
    Object.fromEntries(
      rows.map((r) => [r.nickname, { 답: r.answers, '정답률(%)': r.correctRate, '의심 표시': r.suspicious, '답안 시간 중간값(초)': r.medianMs === null ? '-' : r.medianMs / 1000 }]),
    ),
  );
}

async function run(db: Db, command: string | undefined, args: string[]): Promise<void> {
  if (command === 'suspects') {
    const rows = await playStats(db);
    return rows.length ? printStats(rows) : console.log('최근 7일 동안 의심 표시가 있는 사용자가 없습니다');
  }
  const keepScores = args.includes('--keep-scores');
  const [nickname, ...rest] = args.filter((x) => x !== '--keep-scores');
  if (!nickname || !['show', 'nickname', 'warn', 'suspend', 'cancel', 'operator'].includes(command ?? '')) throw new Error(USAGE);
  const user = await findUserByNickname(db, nickname);
  if (!user) throw new Error(`'${nickname}' 사용자를 찾지 못했습니다`);

  if (command === 'show') {
    const until = user.suspendedUntil ? ` (${kst(user.suspendedUntil)}까지)` : '';
    console.log(`${user.nickname}: ${USER_STATUS_LABEL[user.status]}${until}${user.isOperator ? ', 운영자' : ''}, 가입 ${kst(user.createdAt)}`);
    const stats = await playStats(db, user.id);
    if (stats.length) printStats(stats);
    else console.log('최근 7일 동안 낸 답 없음');
    if (user.sanctions.length === 0) console.log('제재 이력 없음');
    for (const s of user.sanctions) {
      const { title, body } = sanctionItem(s);
      console.log(`- ${kst(s.createdAt)} ${title}\n    ${body.replaceAll('\n', '\n    ')}`);
    }
    return;
  }
  if (command === 'operator') {
    if (rest[0] !== 'on' && rest[0] !== 'off') throw new Error('on 또는 off를 적어 주세요. 예: pnpm users operator 닉네임 on');
    const isOperator = rest[0] === 'on';
    await db.user.update({ where: { id: user.id }, data: { isOperator } });
    return console.log(`${user.nickname}: ${isOperator ? '운영자로 지정. 랭킹과 앞으로 집계할 지표에서 빠집니다' : '운영자 해제'}`);
  }
  if (command === 'cancel') {
    const canceled = await cancelLastSanction(db, user.id);
    return console.log(canceled ? `취소함: ${kst(canceled.createdAt)}의 제재 (사유: ${canceled.reason})` : '취소할 경고·정지가 없습니다');
  }

  const days = command === 'suspend' ? Number(rest.shift()) : undefined;
  if (days !== undefined && days !== 7 && days !== 30) throw new Error('정지 기간은 7 또는 30으로 적어 주세요. 예: pnpm users suspend 닉네임 7 "사유"');
  const reason = rest.join(' ').trim();
  if (!reason) throw new Error('사유를 적어 주세요. 사용자에게 그대로 보입니다');

  if (command === 'nickname') {
    console.log(`'${user.nickname}' → '${await replaceNickname(db, user.id, reason)}'로 바꿨습니다`);
  } else {
    await sanctionUser(db, user.id, { ...(days ? { days } : {}), reason, voidScores: !keepScores });
    console.log(`${user.nickname}: ${days ? `${days}일 이용 정지` : '경고'}${keepScores ? '' : ', 오늘 점수 취소'}`);
    const before = user.sanctions.filter((s) => s.type !== 'nickname_change' && !s.canceledAt).length;
    console.log(`이전 경고·정지 ${before}건. 잘못했으면: pnpm users cancel ${user.nickname}`);
  }
  console.log('게임 중이면 다음 문제 전에 적용됩니다');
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
