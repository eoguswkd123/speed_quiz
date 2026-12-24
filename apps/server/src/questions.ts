/**
 * 문제 등록·검수 명령 (관리 웹이 생기기 전까지 터미널에서 사용).
 *   pnpm questions import <파일.json> [--check]   검수 대기로 등록 (--check는 검사만)
 *   pnpm questions review                         하나씩 보고 승인·탈락
 *   pnpm questions reports                        신고됐거나 출제가 멈춘 문제 처리
 *   pnpm questions math <개수>                    암산 자동 생성
 *   pnpm questions chain <개수>                   끝말잇기 자동 생성
 *   pnpm questions count                          카테고리별 개수
 */
import 'dotenv/config';

import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { createInterface } from 'node:readline';

import {
  addChainQuestions,
  addMathQuestions,
  createDb,
  importQuestions,
  pendingQuestions,
  questionCounts,
  questionsToCheck,
  resolveQuestion,
  reviewQuestion,
  type CheckDecision,
  type Db,
  type Question,
} from '@speed-quiz/db';
import { REPORT_REASON_LABEL } from '@speed-quiz/protocol';

const USAGE = `사용법
  pnpm questions import <파일.json> [--check]   파일의 문제를 검수 대기로 등록 (--check는 검사만)
  pnpm questions review                         검수 대기 문제를 하나씩 승인·탈락
  pnpm questions reports                        신고됐거나 출제가 멈춘 문제를 하나씩 확인
  pnpm questions math <개수>                    암산 문제 자동 생성 (바로 승인)
  pnpm questions chain <개수>                   끝말잇기 문제 자동 생성 (바로 승인)
  pnpm questions count                          카테고리별 문제 수`;

const SERVE_HINT = '지금부터 게임에 나올 수 있습니다';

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

type Ask = (prompt: string) => Promise<string | null>;

async function withPrompt(run: (ask: Ask) => Promise<void>): Promise<void> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // 저장하는 동안 미리 친 줄도 놓치지 않게 순서대로 읽음. Ctrl+C나 입력 끝이면 null → 그만 (검수한 것은 이미 저장돼 있음)
  const lines = rl[Symbol.asyncIterator]();
  const ask: Ask = async (prompt) => {
    process.stdout.write(prompt);
    const { value, done } = await lines.next();
    return done ? null : value.trim();
  };
  try {
    await run(ask);
  } finally {
    rl.close();
  }
}

/** 정해진 글자 중 하나를 고를 때까지 물음. 입력이 끝나면 q */
async function choose(ask: Ask, keys: string, prompt: string): Promise<string> {
  for (;;) {
    const answer = (await ask(prompt))?.toLowerCase() ?? 'q';
    if (answer.length === 1 && keys.includes(answer)) return answer;
  }
}

function printQuestion(q: Question, title: string): void {
  console.log(`\n${title} ${q.categoryCode} · 난이도 ${q.difficulty}\n${q.questionText}`);
  [q.choice1, q.choice2, q.choice3, q.choice4].forEach((c, n) => console.log(`  ${n + 1 === q.answerNo ? '★' : ' '} ${n + 1}. ${c}`));
  if (q.explanation) console.log(`  풀이: ${q.explanation}`);
  console.log(`  근거: ${q.aiReason ?? '-'}`);
}

async function runReview(db: Db): Promise<void> {
  const list = await pendingQuestions(db);
  if (list.length === 0) return console.log('검수할 문제가 없습니다');
  let approved = 0;
  let rejected = 0;
  await withPrompt(async (ask) => {
    for (const [i, q] of list.entries()) {
      printQuestion(q, `[${i + 1}/${list.length}]`);
      const answer = await choose(ask, 'ynsq', 'y 승인 / n 탈락 / s 나중에 / q 그만: ');
      if (answer === 'q') return;
      if (answer === 's') continue;
      let reason: string | null = null;
      while (answer === 'n' && !reason) {
        reason = await ask('탈락 사유: ');
        if (reason === null) return;
      }
      if (!(await reviewQuestion(db, q.id, reason))) console.log('이미 다른 사람이 검수한 문제입니다');
      else if (reason) rejected++;
      else approved++;
    }
  });
  console.log(`\n승인 ${approved}개, 탈락 ${rejected}개, 남은 검수 ${(await pendingQuestions(db)).length}개`);
  if (approved > 0) console.log(SERVE_HINT);
}

async function runReports(db: Db): Promise<void> {
  const list = await questionsToCheck(db);
  if (list.length === 0) return console.log('확인할 문제가 없습니다');
  console.log(`y 문제없음 → 다시 출제
f 정답이 잘못 등록됨 → 오늘 점수 취소, 정답을 고쳐 다시 출제
x 틀리거나 애매한 문제 → 오늘 점수 취소, 삭제
d 삭제만 (점수는 그대로)`);
  await withPrompt(async (ask) => {
    for (const [i, q] of list.entries()) {
      printQuestion(q, `[${i + 1}/${list.length}]`);
      const reasons = (['error', 'inappropriate'] as const)
        .map((r) => [REPORT_REASON_LABEL[r], q.reports.filter((x) => x.reason === r).length] as const)
        .filter(([, n]) => n > 0)
        .map(([label, n]) => `${label} ${n}건`);
      console.log(`  신고: ${reasons.join(', ') || '없음'}${q.serveStatus === 'paused' ? ` / 출제 중지: ${q.pauseReason ?? '-'}` : ''}`);
      console.log(`  정답률: ${q.answerCount ? `${Math.round((q.correctCount / q.answerCount) * 100)}% (응답 ${q.answerCount}명)` : '-'}`);

      const answer = await choose(ask, 'yfxdsq', 'y 문제없음 / f 정답 고치기 / x 틀린 문제 / d 삭제만 / s 나중에 / q 그만: ');
      if (answer === 'q') return;
      if (answer === 's') continue;
      let decision: CheckDecision = { type: answer === 'y' ? 'keep' : answer === 'x' ? 'void' : 'delete' };
      if (answer === 'f') {
        const no = await choose(ask, '1234q', '맞는 정답 번호 (1~4, q 그만): ');
        if (no === 'q') return;
        if (Number(no) === q.answerNo) {
          console.log('지금 정답과 같아 바꾸지 않았습니다');
          continue;
        }
        const explanation = await ask('새 풀이 (결과 화면에 보임, 없으면 Enter): ');
        if (explanation === null) return;
        decision = { type: 'fix', answerNo: Number(no), explanation: explanation || null };
      }
      const result = await resolveQuestion(db, q.id, decision);
      if (result === 'busy') console.log('지금 나오고 있는 문제라 처리하지 않았습니다. 1분 뒤 다시 실행해 주세요');
      else if (result === 'gone') console.log('이미 다른 사람이 처리한 문제입니다');
      else console.log(answer === 'x' || answer === 'f' ? `처리함. 오늘 ${result}회차의 점수를 취소했습니다` : '처리함');
    }
  });
  console.log(`\n남은 문제 ${(await questionsToCheck(db)).length}개`);
}

async function runAuto(name: string, add: (count: number) => Promise<number>, args: string[]): Promise<void> {
  const count = Number(args[0]);
  if (!Number.isInteger(count) || count < 1 || count > 1_000) throw new Error('개수는 1~1000으로 적어 주세요. 예: 50');
  console.log(`${name} 문제 ${await add(count)}개 추가\n${SERVE_HINT}`);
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
  else if (command === 'reports') await runReports(db);
  else if (command === 'math') await runAuto('암산', (count) => addMathQuestions(db, count), args);
  else if (command === 'chain') await runAuto('끝말잇기', (count) => addChainQuestions(db, count), args);
  else if (command === 'count') await runCount(db);
  else throw new Error(USAGE);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
