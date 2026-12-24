/** 암산 문제 자동 생성 (기획안 8.5). 계산으로 만들어 틀릴 수 없으므로 검수 없이 바로 승인 */
import type { Db } from './client';

/**
 * 종류별 목표 개수 (합계 700). 몇 개를 넣든 이 비율에 맞게 모자란 종류부터 만듦.
 * 계산식 6종류 234개(39개씩), 거스름돈 233개, 빈칸 233개로 셋이 거의 같음.
 */
export const MATH_TARGETS = {
  plusMinus: 39,
  multiplyAdd: 39,
  multiplySubtract: 39,
  multiply: 39,
  divide: 39,
  percent: 39,
  change: 233,
  blank: 233,
};
export type MathKind = keyof typeof MATH_TARGETS;
const KINDS = Object.keys(MATH_TARGETS) as MathKind[];

export interface MathQuestion {
  text: string;
  /** 첫 번째가 정답 */
  choices: [string, string, string, string];
  difficulty: number;
  explanation: string;
}

type Random = () => number;
const between = (random: Random, min: number, max: number): number => min + Math.floor(random() * (max - min + 1));
const oneOf = <T>(random: Random, list: readonly T[]): T => list[between(random, 0, list.length - 1)]!;
const won = (n: number): string => `${n.toLocaleString('ko-KR')}원`;

/** unit은 답의 가장 작은 자리 (거스름돈은 100원) */
function wrongAnswers(answer: number, random: Random, unit = 1): number[] {
  // 끝자리가 같은 오답(±10)을 꼭 하나 넣어, 끝자리만 보고 맞히지 못하게 함
  const tens = answer > 10 * unit && random() < 0.5 ? answer - 10 * unit : answer + 10 * unit;
  const near = [-20, -11, -9, -2, -1, 1, 2, 9, 11, 20].map((d) => answer + d * unit).filter((n) => n > 0);
  const picked = [tens];
  while (picked.length < 3) {
    const n = oneOf(random, near);
    if (!picked.includes(n)) picked.push(n);
  }
  return picked;
}

/** 저장된 질문이 어떤 종류인지 */
export function mathKindOf(text: string): MathKind {
  if (text.includes('□')) return 'blank';
  if (text.includes('거스름돈')) return 'change';
  if (text.includes('%')) return 'percent';
  if (text.includes('×')) return text.includes('+') ? 'multiplyAdd' : text.includes('-') ? 'multiplySubtract' : 'multiply';
  return text.includes('÷') ? 'divide' : 'plusMinus';
}

function plusMinus(random: Random): [string, number, number] {
  switch (between(random, 0, 2)) {
    case 0: {
      const [a, b] = [between(random, 12, 89), between(random, 12, 89)];
      return [`${a} + ${b}`, a + b, (a % 10) + (b % 10) < 10 ? 1 : 2];
    }
    case 1: {
      const b = between(random, 12, 79);
      const a = between(random, b + 5, 99);
      return [`${a} - ${b}`, a - b, a % 10 >= b % 10 ? 1 : 2];
    }
    default: {
      const [a, b, c] = [between(random, 12, 49), between(random, 12, 49), between(random, 3, 19)];
      return [`${a} + ${b} - ${c}`, a + b - c, 3];
    }
  }
}

/** 식, 답, 난이도 */
function calculation(kind: Exclude<MathKind, 'percent' | 'change' | 'blank'>, random: Random): [string, number, number] {
  if (kind === 'plusMinus') return plusMinus(random);
  if (kind === 'multiply') {
    const [a, b] = [between(random, 11, 49), between(random, 3, 9)];
    return [`${a} × ${b}`, a * b, a * b < 100 ? 2 : a < 30 ? 3 : 4];
  }
  if (kind === 'divide') {
    const [b, answer] = [between(random, 3, 9), between(random, 11, 39)];
    return [`${answer * b} ÷ ${b}`, answer, answer < 20 ? 3 : 4];
  }
  // 순서를 헷갈리지 않게 곱하기를 항상 앞에 둠
  const [a, b, c] = [between(random, 6, 19), between(random, 3, 9), between(random, 3, 17)];
  const difficulty = a < 10 ? 2 : a * b < 100 ? 3 : 4;
  return kind === 'multiplyAdd' ? [`${a} × ${b} + ${c}`, a * b + c, difficulty] : [`${a} × ${b} - ${c}`, a * b - c, difficulty];
}

/** □가 있는 식, □의 값, 난이도 */
function blank(random: Random): [string, number, number] {
  const [answer, other] = [between(random, 11, 79), between(random, 12, 89)];
  const [small, large] = [between(random, 3, 9), between(random, 11, 29)];
  return oneOf<[string, number, number]>(random, [
    [`□ + ${other} = ${answer + other}`, answer, 2],
    [`${other} + □ = ${answer + other}`, answer, 2],
    [`□ - ${other} = ${answer}`, answer + other, 3],
    [`${answer + other} - □ = ${other}`, answer, 3],
    [`□ × ${small} = ${large * small}`, large, 4],
    [`${large} × □ = ${large * small}`, small, 3],
    [`□ ÷ ${small} = ${large}`, large * small, 4],
    [`${large * small} ÷ □ = ${large}`, small, 3],
  ]);
}

export function makeMathQuestion(kind: MathKind, random: Random = Math.random): MathQuestion {
  if (kind === 'change') {
    const paid = oneOf(random, [5_000, 10_000, 50_000]);
    let price: number;
    do price = between(random, paid === 50_000 ? 101 : 11, paid / 100 - 1) * 100;
    while (price % 1_000 === 0); // 6,000원처럼 딱 떨어지면 너무 쉬움
    const answer = paid - price;
    return {
      text: `${won(paid)} 내고 ${won(price)} 쓰면 거스름돈은?`,
      choices: [answer, ...wrongAnswers(answer, random, 100)].map(won) as MathQuestion['choices'],
      difficulty: paid === 50_000 ? 3 : 2,
      explanation: `${won(paid)} - ${won(price)} = ${won(answer)}`,
    };
  }

  let text: string;
  let answer: number;
  let difficulty: number;
  let explanation: string;
  if (kind === 'percent') {
    const [base, percent] = [between(random, 2, 20) * 20, oneOf(random, [5, 10, 15, 20, 25, 30, 40, 50, 75])];
    answer = (base * percent) / 100;
    difficulty = percent === 10 || percent === 50 ? 2 : percent % 10 === 0 || percent === 25 ? 3 : 4;
    text = `${base}의 ${percent}%는?`;
    explanation = `${base}의 ${percent}%는 ${answer}`;
  } else if (kind === 'blank') {
    [text, answer, difficulty] = blank(random);
    explanation = text.replace('□', String(answer));
  } else {
    let expression: string;
    [expression, answer, difficulty] = calculation(kind, random);
    text = `${expression} = ?`;
    explanation = `${expression} = ${answer}`;
  }
  return { text, choices: [answer, ...wrongAnswers(answer, random)].map(String) as MathQuestion['choices'], difficulty, explanation };
}

/** 이미 있는 식은 빼고 count개를 새로 넣음. 넣은 개수를 반환 */
export async function addMathQuestions(db: Db, count: number, random: Random = Math.random): Promise<number> {
  const existing = await db.question.findMany({
    where: { categoryCode: 'math' },
    select: { questionText: true, reviewStatus: true, serveStatus: true, answerNo: true },
  });
  const used = new Set(existing.map((q) => q.questionText));
  const have = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<MathKind, number>;
  const positions = [0, 0, 0, 0]; // 정답이 1~4번에 있는 개수
  for (const q of existing) {
    if (q.reviewStatus !== 'approved' || q.serveStatus !== 'available') continue;
    have[mathKindOf(q.questionText)]++;
    positions[q.answerNo - 1]!++;
  }

  const made: MathQuestion[] = [];
  let kinds = KINDS;
  while (made.length < count && kinds.length > 0) {
    // 목표에 비해 가장 모자란 종류
    const kind = kinds.reduce((a, b) => ((have[b] + 1) / MATH_TARGETS[b] < (have[a] + 1) / MATH_TARGETS[a] ? b : a));
    let question: MathQuestion | null = null;
    for (let tries = 0; !question && tries < 500; tries++) {
      const q = makeMathQuestion(kind, random);
      if (!used.has(q.text)) question = q;
    }
    if (!question) {
      kinds = kinds.filter((k) => k !== kind); // 만들 수 있는 식이 거의 떨어짐
      continue;
    }
    used.add(question.text);
    have[kind]++;
    made.push(question);
  }
  const now = new Date();
  const { count: added } = await db.question.createMany({
    data: made.map(({ choices, ...q }) => {
      // 첫 번째에 있던 정답을 지금 가장 적은 위치로 옮겨 1~4번을 고르게 맞춤 (같으면 랜덤)
      const least = Math.min(...positions);
      const at = oneOf(random, [0, 1, 2, 3].filter((i) => positions[i] === least));
      positions[at]!++;
      [choices[0], choices[at]] = [choices[at]!, choices[0]];
      return {
        categoryCode: 'math',
        difficulty: q.difficulty,
        aiDifficulty: q.difficulty,
        questionText: q.text,
        choice1: choices[0],
        choice2: choices[1],
        choice3: choices[2],
        choice4: choices[3],
        answerNo: at + 1,
        explanation: q.explanation,
        importBatch: 'auto-math',
        reviewStatus: 'approved' as const,
        reviewedAt: now,
      };
    }),
  });
  return added;
}
