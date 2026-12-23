/**
 * 문제 등록·검수 명령 (관리 웹이 생기기 전까지 터미널에서 사용).
 *   pnpm questions import <파일.json> [--check]   검수 대기로 등록 (--check는 검사만)
 *   pnpm questions review                         하나씩 보고 승인·탈락
 *   pnpm questions math <개수>                    암산 자동 생성
 *   pnpm questions count                          카테고리별 개수
 *   pnpm questions plan                           오늘 남은 출제 계획을 새로 만듦
 */
import 'dotenv/config';

import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { createInterface } from 'node:readline';

import { addMathQuestions, createDb, importQuestions, pendingQuestions, questionCounts, replanToday, reviewQuestion, type Db } from '@speed-quiz/db';

const USAGE = `사용법
  pnpm questions import <파일.json> [--check]   파일의 문제를 검수 대기로 등록 (--check는 검사만)
  pnpm questions review                         검수 대기 문제를 하나씩 승인·탈락
  pnpm questions math <개수>                    암산 문제 자동 생성 (바로 승인)
  pnpm questions count                          카테고리별 문제 수
  pnpm questions plan                           새 문제를 오늘부터 내도록 출제 계획을 다시 만듦`;

const PLAN_HINT = '내일부터 출제됩니다. 오늘부터 내려면: pnpm questions plan';

async function runImport(db: Db, args: string[]): Promise<void> {
  const checkOnly = args.includes('--check');
  const [file] = args.filter((a) => !a.startsWith('--'));
  if (!file) throw new Error(USAGE);
  // pnpm이 실행 위치를 apps/server로 바꾸므로, 명령을 친 폴더 기준으로 파일을 찾음
  const path = resolve(process.env['INIT_CWD'] ?? '.', file);
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error(`파일을 읽지 못했습니다: ${path}\n${e instanceof Error ? e.message : String(e)}`);
  }
  const batch = `${basename(path)} ${new Date().toISOString()}`;
  const { added, problems } = await importQuestions(db, data, batch, checkOnly);
  for (const p of problems) console.log(`✗ ${p.no}번째 "${p.text}": ${p.reasons.join(' / ')}`);
  if (checkOnly) console.log(`\n검사만 함: 등록할 수 있는 문제 ${added}개, 걸러진 문제 ${problems.length}개`);
  else console.log(`\n검수 대기로 등록 ${added}개, 걸러진 문제 ${problems.length}개${added ? ' → pnpm questions review로 검수' : ''}`);
}

async function runReview(db: Db): Promise<void> {
  const list = await pendingQuestions(db);
  if (list.length === 0) return console.log('검수할 문제가 없습니다');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // 저장하는 동안 미리 친 줄도 놓치지 않게 순서대로 읽음. Ctrl+C나 입력 끝이면 null → 그만 (검수한 것은 이미 저장돼 있음)
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (prompt: string): Promise<string | null> => {
    process.stdout.write(prompt);
    const { value, done } = await lines.next();
    return done ? null : value.trim();
  };
  let approved = 0;
  let rejected = 0;
  try {
    review: for (const [i, q] of list.entries()) {
      console.log(`\n[${i + 1}/${list.length}] ${q.categoryCode} · 난이도 ${q.difficulty}\n${q.questionText}`);
      [q.choice1, q.choice2, q.choice3, q.choice4].forEach((c, n) => console.log(`  ${n + 1 === q.answerNo ? '★' : ' '} ${n + 1}. ${c}`));
      if (q.explanation) console.log(`  풀이: ${q.explanation}`);
      console.log(`  근거: ${q.aiReason ?? '-'}`);
      let answer = '';
      while (!['y', 'n', 's', 'q'].includes(answer)) {
        answer = (await ask('y 승인 / n 탈락 / s 나중에 / q 그만: '))?.toLowerCase() ?? 'q';
      }
      if (answer === 'q') break;
      if (answer === 's') continue;
      let reason: string | null = null;
      while (answer === 'n' && !reason) {
        reason = await ask('탈락 사유: ');
        if (reason === null) break review;
      }
      if (!(await reviewQuestion(db, q.id, reason))) console.log('이미 다른 사람이 검수한 문제입니다');
      else if (reason) rejected++;
      else approved++;
    }
  } finally {
    rl.close();
  }
  console.log(`\n승인 ${approved}개, 탈락 ${rejected}개, 남은 검수 ${(await pendingQuestions(db)).length}개`);
  if (approved > 0) console.log(PLAN_HINT);
}

async function runMath(db: Db, args: string[]): Promise<void> {
  const count = Number(args[0]);
  if (!Number.isInteger(count) || count < 1 || count > 1_000) throw new Error('개수는 1~1000으로 적어 주세요. 예: pnpm questions math 50');
  console.log(`암산 문제 ${await addMathQuestions(db, count)}개 추가\n${PLAN_HINT}`);
}

async function runCount(db: Db): Promise<void> {
  const rows = await questionCounts(db);
  console.table(Object.fromEntries(rows.map((r) => [r.name, { '검수 대기': r.pending, 출제가능: r.approved, 탈락: r.rejected }])));
  console.log(`출제 가능 합계 ${rows.reduce((n, r) => n + r.approved, 0)}개 (출시 조건 2,880개)`);
}

const url = process.env['DATABASE_URL'];
if (!url) throw new Error('DATABASE_URL이 없습니다. apps/server/.env.example을 .env로 복사해 주세요');
const [command, ...args] = process.argv.slice(2);
const db = createDb(url);
try {
  if (command === 'import') await runImport(db, args);
  else if (command === 'review') await runReview(db);
  else if (command === 'math') await runMath(db, args);
  else if (command === 'count') await runCount(db);
  else if (command === 'plan') console.log(`오늘 남은 ${await replanToday(db)}회차의 문제를 새로 정했습니다 (1분 뒤부터 적용)`);
  else throw new Error(USAGE);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
