/** 프로그램이 만드는 문제(암산, 끝말잇기)가 함께 쓰는 부분 (기획안 8.5) */
import type { Db } from './client';

export interface AutoQuestion {
  text: string;
  /** 첫 번째가 정답 */
  choices: [string, string, string, string];
  difficulty: number;
  explanation: string;
}

export type Random = () => number;
export const between = (random: Random, min: number, max: number): number => min + Math.floor(random() * (max - min + 1));
export const oneOf = <T>(random: Random, list: readonly T[]): T => list[between(random, 0, list.length - 1)]!;

/** 검수 없이 바로 승인된 문제로 넣음. 넣은 개수를 반환 */
export async function insertAutoQuestions(db: Db, categoryCode: string, made: AutoQuestion[], random: Random): Promise<number> {
  const placed = await db.question.groupBy({
    by: ['answerNo'],
    where: { categoryCode, reviewStatus: 'approved', serveStatus: 'available' },
    _count: true,
  });
  const positions = [1, 2, 3, 4].map((no) => placed.find((p) => p.answerNo === no)?._count ?? 0); // 정답이 1~4번에 있는 개수
  const now = new Date();
  const { count } = await db.question.createMany({
    data: made.map((q) => {
      // 첫 번째에 있던 정답을 지금 가장 적은 위치로 옮겨 1~4번을 고르게 맞춤 (같으면 랜덤)
      const least = Math.min(...positions);
      const at = oneOf(random, [0, 1, 2, 3].filter((i) => positions[i] === least));
      positions[at]!++;
      const choices = [...q.choices] as AutoQuestion['choices'];
      [choices[0], choices[at]] = [choices[at]!, choices[0]];
      return {
        categoryCode,
        difficulty: q.difficulty,
        aiDifficulty: q.difficulty,
        questionText: q.text,
        choice1: choices[0],
        choice2: choices[1],
        choice3: choices[2],
        choice4: choices[3],
        answerNo: at + 1,
        explanation: q.explanation,
        importBatch: `auto-${categoryCode}`,
        reviewStatus: 'approved' as const,
        reviewedAt: now,
      };
    }),
  });
  return count;
}
