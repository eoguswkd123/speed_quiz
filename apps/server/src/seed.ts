/**
 * 개발용 예시 문제 넣기 (아키텍처 부록 A.3 + 암산). 이미 있는 문제는 건너뜀.
 * 실행: pnpm --filter @speed-quiz/server seed
 */
import 'dotenv/config';

import { createDb, seedQuestions, type SeedQuestion } from '@speed-quiz/db';

if (process.env['NODE_ENV'] === 'production') throw new Error('운영 DB에는 예시 문제를 넣지 않습니다');
const url = process.env['DATABASE_URL'];
if (!url) throw new Error('DATABASE_URL이 없습니다. apps/server/.env.example을 .env로 복사해 주세요');

/** 첫 번째 보기가 정답 */
const SAMPLES: SeedQuestion[] = [
  { category: 'geography', text: '호주의 수도는?', choices: ['캔버라', '시드니', '멜버른', '퍼스'] },
  { category: 'science', text: '물의 화학식은?', choices: ['H₂O', 'CO₂', 'O₂', 'NaCl'] },
  { category: 'history', text: '한글을 만든 조선의 왕은?', choices: ['세종대왕', '태조', '정조', '영조'] },
  { category: 'life', text: '1년은 약 몇 주일까?', choices: ['52주', '48주', '56주', '60주'] },
  { category: 'spelling', text: '바른 맞춤법은?', choices: ['설거지', '설겆이', '설걷이', '설거즈'], explanation: "'설거지'가 표준어" },
  { category: 'proverb', text: '가는 말이 고와야 ___', choices: ['오는 말이 곱다', '복이 온다', '친구가 는다', '말이 빠르다'] },
  { category: 'chosung', text: 'ㄱㅇㅇ (동물)', choices: ['고양이', '강아지', '거북이', '구렁이'] },
  { category: 'nonsense', text: '세상에서 가장 뜨거운 과일은?', choices: ['천도복숭아', '수박', '망고', '파인애플'], explanation: '천 도(1000℃)' },
  { category: 'nonsense', text: '왕이 넘어지면?', choices: ['킹콩', '왕관', '킹크랩', '왕자'], explanation: '킹(왕) + 콩(넘어지는 소리)' },
];

const MATH: SeedQuestion[] = Array.from({ length: 40 }, (_, i) => {
  const a = 11 + ((i * 7) % 19);
  const b = 3 + (i % 7);
  const answer = a * b;
  return {
    category: 'math',
    text: `${a} × ${b} = ?`,
    choices: [answer, answer + 10, answer - 10, answer + b].map(String) as SeedQuestion['choices'],
    explanation: `${a} × ${b} = ${answer}`,
  };
});

const db = createDb(url);
const added = await seedQuestions(db, [...SAMPLES, ...MATH]);
console.log(`예시 문제 ${added}개 추가 (이미 있던 것 ${SAMPLES.length + MATH.length - added}개)`);
await db.$disconnect();
