/** 문제 일괄 등록·검수, 암산 자동 생성 */
import { readFileSync } from 'node:fs';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { CHOICE_MAX, QUESTION_TEXT_MAX, importQuestions, initialsOf, pendingQuestions, questionCounts, reviewQuestion } from './question-import';
import { MATH_TARGETS, addMathQuestions, makeMathQuestion, mathKindOf, type MathKind } from './question-math';
import { prepareRound } from './rounds';
import { resetTables, testDb as db } from './test/db';

beforeEach(resetTables);
afterAll(() => db.$disconnect());

const base = {
  category: 'geography',
  difficulty: 2,
  text: '호주의 수도는?',
  choices: ['캔버라', '시드니', '멜버른', '퍼스'],
  answerNo: 1,
  aiReason: '호주 정부 누리집',
};
const reasonsOf = async (...items: unknown[]) => (await importQuestions(db, items, 'test')).problems.map((p) => p.reasons.join(' / '));

describe('일괄 등록', () => {
  it('정상 문제는 검수 대기로 들어가고, 승인해야 출제됨', async () => {
    expect(await importQuestions(db, [base], 'a.json')).toEqual({ added: 1, problems: [] });
    const [q] = await pendingQuestions(db);
    expect(q).toMatchObject({ questionText: '호주의 수도는?', importBatch: 'a.json', aiDifficulty: 2, reviewedAt: null });
    expect(await prepareRound(db, new Date('2026-12-23T00:00:00Z'))).toBeNull();
    expect(await reviewQuestion(db, q!.id, null)).toBe(true);
    expect(await prepareRound(db, new Date('2026-12-23T00:00:00Z'))).toMatchObject({ category: '지리', text: '호주의 수도는?' });
    expect(await reviewQuestion(db, q!.id, '늦은 탈락')).toBe(false); // 이미 검수됨
  });

  it('예시 파일이 그대로 통과함', async () => {
    const file = JSON.parse(readFileSync(new URL('../../../docs/문제_등록_예시.json', import.meta.url), 'utf8')) as unknown[];
    expect(await importQuestions(db, file, 'example')).toEqual({ added: file.length, problems: [] });
  });

  it('잘못된 문제는 이유와 번호를 알려 주고, 정상 문제만 넣음', async () => {
    const r = await importQuestions(
      db,
      [
        { ...base, category: 'english' },
        { ...base, category: 'math' },
        { ...base, text: '가'.repeat(31) },
        { ...base, choices: ['캔버라', '시드니', '멜버른', '열한글자가되는긴보기요'] },
        { ...base, choices: ['캔버라', '캔 버라', '멜버른', '퍼스'] },
        { ...base, choices: ['캔버라', '시드니', ''] },
        { ...base, answerNo: '1' },
        { ...base, difficulty: 0 },
        { ...base, aiReason: ' ' },
        { ...base, category: 'nonsense' },
        null,
        base,
      ],
      'b.json',
    );
    expect(r.added).toBe(1);
    expect(r.problems.map((p) => p.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const text = r.problems.map((p) => p.reasons.join());
    ['없는 카테고리', '프로그램이 만드는', '30자', '10자', '같은 보기', '4개', '정답 번호', '난이도', '근거', '풀이'].forEach((w, i) =>
      expect(text[i]).toContain(w),
    );
    await expect(importQuestions(db, { questions: [] }, 'c')).rejects.toThrow('목록');
  });

  it('중복: 보기 순서나 띄어쓰기만 달라도 거르고, 질문만 같으면 허용', async () => {
    await importQuestions(db, [base], 'a');
    expect(
      await reasonsOf(
        { ...base, text: '호주의  수도는? ', choices: ['퍼스', '캔버라', '시드니', '멜버른'], answerNo: 2 },
        { ...base, choices: ['캔버라', '다윈', '애들레이드', '호바트'] }, // 정답이 같음
        { ...base, answerNo: 2 }, // 보기가 같은데 정답이 다름
      ),
    ).toEqual(['이미 등록된 문제', '이미 등록된 문제', '이미 등록된 문제']);
    const spelling = { ...base, category: 'spelling', text: '바른 맞춤법은?' };
    const a = { ...spelling, choices: ['설거지', '설겆이', '설걷이', '설거즈'] };
    const b = { ...spelling, choices: ['며칠', '몇일', '몇 칠', '며질'] };
    expect(await reasonsOf(a, b, a)).toEqual(['파일 안에서 1번째 문제와 같음']);
  });

  it('탈락한 문제가 다시 들어오면 알려 줌', async () => {
    await importQuestions(db, [base], 'a');
    await reviewQuestion(db, (await pendingQuestions(db))[0]!.id, '정답이 둘');
    expect(await reasonsOf(base)).toEqual(['검수에서 탈락했던 문제']);
  });

  it('정답이 같으면 말을 바꾸거나 카테고리가 달라도 거름. 탈락한 문제와도 비교하고, 암산과는 비교하지 않음', async () => {
    await importQuestions(db, [base], 'a');
    await reviewQuestion(db, (await pendingQuestions(db))[0]!.id, '애매함');
    const seoul = { ...base, text: '한국의 수도는?', choices: ['서울', '부산', '대구', '인천'] };
    expect(
      await reasonsOf(
        { ...base, text: '호주 수도는 어디일까?', choices: ['다윈', '캔 버라', '호바트', '퍼스'], answerNo: 2 },
        { ...base, category: 'life', text: '호주 의회가 있는 도시는?' },
        seoul,
        { ...seoul, text: '경복궁이 있는 도시는?' },
      ),
    ).toEqual([
      '정답이 같은 문제가 있음: 호주의 수도는? (탈락)',
      '정답이 같은 문제가 있음: 호주의 수도는? (탈락)',
      '파일 안에서 3번째 문제와 정답이 같음',
    ]);

    await addMathQuestions(db, 1);
    const math = await db.question.findFirstOrThrow({ where: { categoryCode: 'math' } });
    expect(await reasonsOf({ ...base, text: '이 숫자는?', choices: [[math.choice1, math.choice2, math.choice3, math.choice4][math.answerNo - 1], '가', '나', '다'] })).toEqual([]);
  });

  it('연상 퀴즈는 다른 카테고리와 정답이 같아도 되고, 연상 퀴즈끼리는 거름', async () => {
    await importQuestions(db, [base], 'a');
    const hint = { ...base, category: 'association', text: '호주 · 수도 · 국회' };
    expect(await reasonsOf(hint, { ...hint, text: '캥거루 · 시드니 아님 · 도시' })).toEqual(['파일 안에서 1번째 문제와 정답이 같음']);
    await importQuestions(db, [hint], 'b');
    expect(await reasonsOf({ ...hint, text: '오세아니아 · 계획도시 · 수도' })).toEqual(['정답이 같은 문제가 있음: 호주 · 수도 · 국회 (검수 대기)']);
  });

  it('초성: 맞는 보기가 정답 하나뿐이어야 함', async () => {
    expect(initialsOf('꿀 벌')).toBe('ㄲㅂ');
    const c = { ...base, category: 'chosung' };
    expect(
      await reasonsOf(
        { ...c, text: 'ㅅㅈㄷㅇ (조선의 왕)', choices: ['세종대왕', '선조대왕', '성종대왕', '태조'] },
        { ...c, text: 'ㄱㅇㅇ (동물)', choices: ['강아지', '고양이', '거북이', '구렁이'] },
        { ...c, text: '이 동물은?', choices: ['강아지', '고양이', '거북이', '구렁이'] },
        { ...c, text: 'ㄱㅇㅇ (동물)', choices: ['고양이', '강아지', '거북이', '구렁이'] },
      ),
    ).toEqual(['초성이 맞는 보기가 여럿: 세종대왕, 선조대왕, 성종대왕', '정답의 초성이 ㄱㅇㅇ이(가) 아님', '질문에 초성이 없음']);
  });

  it('검사만 하면 DB에 넣지 않음', async () => {
    expect((await importQuestions(db, [base], 'a', true)).added).toBe(1);
    expect(await db.question.count()).toBe(0);
  });
});

describe('암산', () => {
  const kinds = Object.keys(MATH_TARGETS) as MathKind[];
  const num = (v: string) => Number(v.replace(/[,원]/g, ''));
  /** 질문 글만 보고 따로 계산한 답 */
  function solve(text: string): number {
    const change = /^([\d,]+)원 내고 ([\d,]+)원 쓰면 거스름돈은\?$/.exec(text);
    if (change) return num(change[1]!) - num(change[2]!);
    const percent = /^(\d+)의 (\d+)%는\?$/.exec(text);
    if (percent) return (Number(percent[1]) * Number(percent[2])) / 100;
    const [left, right] = text.split(' = ') as [string, string];
    const calc = (expression: string) => {
      const t = expression.split(' ');
      let value = Number(t[0]);
      for (let i = 1; i < t.length; i += 2) {
        const n = Number(t[i + 1]);
        value = t[i] === '+' ? value + n : t[i] === '-' ? value - n : t[i] === '×' ? value * n : value / n;
      }
      return value;
    };
    if (right === '?') return calc(left);
    const fits = Array.from({ length: 1_000 }, (_, n) => n + 1).filter((n) => calc(left.replace('□', String(n))) === Number(right));
    expect(fits).toHaveLength(1);
    return fits[0]!;
  }

  it('종류마다 정답이 맞고, 보기가 서로 다른 양수이며, 끝자리가 같은 오답이 있음', () => {
    for (const kind of kinds) {
      for (let i = 0; i < 1_500; i++) {
        const q = makeMathQuestion(kind);
        const unit = kind === 'change' ? 100 : 1;
        const nums = q.choices.map((v) => num(v) / unit);
        expect(mathKindOf(q.text)).toBe(kind);
        if (nums[0]! * unit !== solve(q.text)) throw new Error(`답이 틀림: ${q.text} ${q.choices[0]}`);
        if (new Set(nums).size !== 4 || !nums.every((n) => Number.isInteger(n) && n > 0)) throw new Error(`보기: ${q.text} ${q.choices}`);
        if (!nums.slice(1).some((n) => n % 10 === nums[0]! % 10)) throw new Error(`끝자리: ${q.text} ${q.choices}`);
        if ([...q.text].length > QUESTION_TEXT_MAX || q.choices.some((v) => [...v].length > CHOICE_MAX)) throw new Error(`글자 수: ${q.text}`);
        if (q.difficulty < 1 || q.difficulty > 5) throw new Error(`난이도: ${q.text}`);
        if (!q.explanation.includes(q.choices[0])) throw new Error(`풀이: ${q.explanation}`);
      }
    }
  });

  it('곱하기 33개가 있을 때 667개를 넣어 700개가 되면 종류별 목표와 정확히 같음. 뺀 문제는 세지 않고 다시 만들지도 않음', async () => {
    const texts = Array.from({ length: 40 }, (_, i) => `${11 + i} × 3 = ?`);
    await db.question.createMany({
      data: texts.map((questionText, i) => ({
        categoryCode: 'math', difficulty: 2, aiDifficulty: 2, questionText, choice1: '1', choice2: '2', choice3: '3', choice4: '4', answerNo: 1,
        reviewStatus: 'approved' as const, reviewedAt: new Date(), serveStatus: i < 7 ? ('deleted' as const) : ('available' as const),
      })),
    });
    expect(await addMathQuestions(db, 667)).toBe(667);
    const all = await db.question.findMany({ select: { questionText: true, serveStatus: true, answerNo: true } });
    expect(new Set(all.map((q) => q.questionText)).size).toBe(707);
    const count: Record<string, number> = {};
    for (const q of all) if (q.serveStatus === 'available') count[mathKindOf(q.questionText)] = (count[mathKindOf(q.questionText)] ?? 0) + 1;
    expect(count).toEqual(MATH_TARGETS);
    // 있던 문제의 정답이 모두 1번이어도 1~4번이 175개씩
    expect([1, 2, 3, 4].map((n) => all.filter((q) => q.serveStatus === 'available' && q.answerNo === n).length)).toEqual([175, 175, 175, 175]);
  });

  it('여러 번 넣어도 같은 식이 겹치지 않고, 바로 승인됨', async () => {
    expect(await addMathQuestions(db, 200)).toBe(200);
    expect(await addMathQuestions(db, 100)).toBe(100);
    const at = [0, 0, 0, 0];
    for (const q of await db.question.findMany()) {
      at[q.answerNo - 1]!++;
      const answer = [q.choice1, q.choice2, q.choice3, q.choice4][q.answerNo - 1]!;
      expect(num(answer)).toBe(solve(q.questionText));
    }
    expect(at).toEqual([75, 75, 75, 75]);
    const all = await db.question.findMany({ select: { questionText: true } });
    expect(new Set(all.map((q) => q.questionText)).size).toBe(300);
    expect((await questionCounts(db)).find((c) => c.name === '암산')).toMatchObject({ approved: 300, pending: 0 });
  });
});
