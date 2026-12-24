/** 문제 일괄 등록·검수, 암산 자동 생성 */
import { readFileSync } from 'node:fs';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { importQuestions, initialsOf, pendingQuestions, questionCounts, reviewQuestion } from './question-import';
import { addMathQuestions, makeMathQuestion } from './question-math';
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
    expect(await prepareRound(db, new Date('2026-12-23T00:00:00Z'))).toMatchObject({ text: '호주의 수도는?' });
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
    expect(await reasonsOf({ ...base, text: '이 숫자는?', choices: [math.choice1, '가', '나', '다'] })).toEqual([]);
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
  it('정답이 맞고, 보기가 서로 다른 양수이며, 끝자리가 같은 오답이 있음', () => {
    for (let i = 0; i < 5_000; i++) {
      const q = makeMathQuestion();
      const [, a, op, b] = /^(\d+) ([+×÷-]) (\d+) = \?$/.exec(q.text)!;
      const [x, y] = [Number(a), Number(b)];
      const answer = op === '+' ? x + y : op === '-' ? x - y : op === '×' ? x * y : x / y;
      const nums = q.choices.map(Number);
      expect(nums[0]).toBe(answer);
      expect(new Set(nums).size).toBe(4);
      expect(nums.every((n) => Number.isInteger(n) && n > 0)).toBe(true);
      expect(nums.slice(1).some((n) => n % 10 === answer % 10)).toBe(true);
      expect(q.difficulty).toBeGreaterThanOrEqual(1);
      expect(q.difficulty).toBeLessThanOrEqual(5);
    }
  });

  it('여러 번 넣어도 같은 식이 겹치지 않고, 바로 승인됨', async () => {
    expect(await addMathQuestions(db, 200)).toBe(200);
    expect(await addMathQuestions(db, 100)).toBe(100);
    const all = await db.question.findMany({ select: { questionText: true } });
    expect(new Set(all.map((q) => q.questionText)).size).toBe(300);
    expect((await questionCounts(db)).find((c) => c.name === '암산')).toMatchObject({ approved: 300, pending: 0 });
  });
});
