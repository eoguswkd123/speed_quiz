import type { Db } from './client';

/** 개발·테스트용 문제. choices의 첫 번째가 정답 */
export interface SeedQuestion {
  category: string;
  text: string;
  choices: [string, string, string, string];
  explanation?: string;
  aiReason?: string;
}

/** 승인된 상태로 넣음. 같은 문제는 건너뛰고, 새로 넣은 개수를 반환 */
export async function seedQuestions(db: Db, questions: SeedQuestion[]): Promise<number> {
  const { count } = await db.question.createMany({
    data: questions.map((q) => ({
      categoryCode: q.category,
      difficulty: 2,
      aiDifficulty: 2,
      questionText: q.text,
      choice1: q.choices[0],
      choice2: q.choices[1],
      choice3: q.choices[2],
      choice4: q.choices[3],
      answerNo: 1,
      explanation: q.explanation ?? null,
      aiReason: q.aiReason ?? null,
      importBatch: 'dev-seed',
      reviewStatus: 'approved' as const,
      reviewedAt: new Date(),
    })),
    skipDuplicates: true,
  });
  return count;
}
