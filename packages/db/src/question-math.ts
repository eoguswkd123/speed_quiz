/** 암산 문제 자동 생성 (기획안 8.5). 계산으로 만들어 틀릴 수 없으므로 검수 없이 바로 승인 */
import type { Db } from './client';

export interface MathQuestion {
  text: string;
  /** 첫 번째가 정답 */
  choices: [string, string, string, string];
  difficulty: number;
}

type Random = () => number;
const between = (random: Random, min: number, max: number): number => min + Math.floor(random() * (max - min + 1));

function wrongAnswers(answer: number, random: Random): number[] {
  // 끝자리가 같은 오답(±10)을 꼭 하나 넣어, 끝자리만 보고 맞히지 못하게 함
  const tens = answer > 10 && random() < 0.5 ? answer - 10 : answer + 10;
  const near = [-20, -11, -9, -2, -1, 1, 2, 9, 11, 20].map((d) => answer + d).filter((n) => n > 0);
  const picked = [tens];
  while (picked.length < 3) {
    const n = near[between(random, 0, near.length - 1)]!;
    if (!picked.includes(n)) picked.push(n);
  }
  return picked;
}

export function makeMathQuestion(random: Random = Math.random): MathQuestion {
  let expression: string;
  let answer: number;
  let difficulty: number;
  switch (between(random, 0, 3)) {
    case 0: {
      const [a, b] = [between(random, 12, 89), between(random, 12, 89)];
      [expression, answer] = [`${a} + ${b}`, a + b];
      difficulty = (a % 10) + (b % 10) < 10 ? 1 : 2;
      break;
    }
    case 1: {
      const b = between(random, 12, 79);
      const a = between(random, b + 5, 99);
      [expression, answer] = [`${a} - ${b}`, a - b];
      difficulty = a % 10 >= b % 10 ? 1 : 2;
      break;
    }
    case 2: {
      const [a, b] = [between(random, 11, 49), between(random, 3, 9)];
      [expression, answer] = [`${a} × ${b}`, a * b];
      difficulty = answer < 100 ? 2 : a < 30 ? 3 : 4;
      break;
    }
    default: {
      const b = between(random, 3, 9);
      answer = between(random, 11, 39);
      expression = `${answer * b} ÷ ${b}`;
      difficulty = answer < 20 ? 3 : 4;
    }
  }
  return {
    text: `${expression} = ?`,
    choices: [answer, ...wrongAnswers(answer, random)].map(String) as MathQuestion['choices'],
    difficulty,
  };
}

/** 이미 있는 식은 빼고 count개를 새로 넣음. 넣은 개수를 반환 */
export async function addMathQuestions(db: Db, count: number, random: Random = Math.random): Promise<number> {
  const existing = await db.question.findMany({ where: { categoryCode: 'math' }, select: { questionText: true } });
  const used = new Set(existing.map((q) => q.questionText));
  const made: MathQuestion[] = [];
  // 만들 수 있는 식이 거의 떨어져도 끝나도록 시도 횟수를 제한
  for (let tries = 0; made.length < count && tries < count * 50; tries++) {
    const q = makeMathQuestion(random);
    if (used.has(q.text)) continue;
    used.add(q.text);
    made.push(q);
  }
  const now = new Date();
  const { count: added } = await db.question.createMany({
    data: made.map((q) => ({
      categoryCode: 'math',
      difficulty: q.difficulty,
      aiDifficulty: q.difficulty,
      questionText: q.text,
      choice1: q.choices[0],
      choice2: q.choices[1],
      choice3: q.choices[2],
      choice4: q.choices[3],
      answerNo: 1,
      explanation: q.text.replace('?', q.choices[0]),
      importBatch: 'auto-math',
      reviewStatus: 'approved' as const,
      reviewedAt: now,
    })),
  });
  return added;
}
