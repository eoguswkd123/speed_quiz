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
  { category: 'geography', text: '호주의 수도는?', choices: ['캔버라', '시드니', '멜버른', '퍼스'], explanation: '호주의 수도는 시드니가 아니라 캔버라', aiReason: '호주 연방 의회와 정부가 있는 수도는 캔버라. 시드니, 멜버른, 퍼스는 각각 다른 주의 주도' },
  { category: 'science', text: '물의 화학식은?', choices: ['H₂O', 'CO₂', 'O₂', 'NaCl'], explanation: '수소 원자 2개와 산소 원자 1개로 이루어짐', aiReason: '물 분자는 수소 2개 + 산소 1개 = H₂O. CO₂는 이산화탄소, O₂는 산소, NaCl은 염화나트륨(소금의 주성분)' },
  { category: 'history', text: '한글을 만든 조선의 왕은?', choices: ['세종대왕', '태조', '정조', '영조'], explanation: '세종대왕이 1443년에 만들고 1446년에 반포함', aiReason: '세종실록에 1443년(세종 25년) 훈민정음 창제 기록이 있음. 태조는 1대, 영조는 21대, 정조는 22대 왕으로 시대가 다름' },
  { category: 'life', text: '1년은 약 몇 주일까?', choices: ['52주', '48주', '56주', '60주'], explanation: '365일 ÷ 7일 = 약 52주', aiReason: '365 ÷ 7 = 52.14…. 48주는 336일, 56주는 392일, 60주는 420일' },
  { category: 'spelling', text: '바른 맞춤법은?', choices: ['설거지', '설겆이', '설걷이', '설거즈'], explanation: "'설거지'가 표준어", aiReason: "표준어 규정 제20항: '설거지하다'를 표준어로 삼고 '설겆다'는 버림. 표준국어대사전 '설거지' 표제어" },
  { category: 'proverb', text: '가는 말이 고와야 ___', choices: ['오는 말이 곱다', '복이 온다', '친구가 는다', '말이 빠르다'], explanation: '내가 남에게 잘해야 남도 나에게 잘한다는 뜻', aiReason: "표준국어대사전 속담 '가는 말이 고와야 오는 말이 곱다'" },
  { category: 'chosung', text: 'ㄱㅇㅇ (동물)', choices: ['고양이', '강아지', '거북이', '구렁이'], explanation: '고양이의 초성은 ㄱㅇㅇ', aiReason: '고양이 ㄱㅇㅇ, 강아지 ㄱㅇㅈ, 거북이 ㄱㅂㅇ, 구렁이 ㄱㄹㅇ' },
  { category: 'nonsense', text: '세상에서 가장 뜨거운 과일은?', choices: ['천도복숭아', '수박', '망고', '파인애플'], explanation: '천 도(1000℃)', aiReason: "'천도'복숭아의 '천도'를 온도 1000도로 읽는 말장난. 다른 보기에는 온도로 읽히는 말이 없음" },
  { category: 'nonsense', text: '왕이 넘어지면?', choices: ['킹콩', '왕관', '킹크랩', '왕자'], explanation: '킹(왕) + 콩(넘어지는 소리)', aiReason: "왕은 영어로 '킹', 넘어지는 소리는 '콩'이라 '킹콩'. 왕관·킹크랩·왕자에는 넘어지는 뜻이 없음" },
];

const MATH: SeedQuestion[] = Array.from({ length: 40 }, (_, i) => {
  const a = 11 + ((i * 7) % 19);
  const b = 3 + (i % 7);
  const answer = a * b;
  const tens = a - (a % 10);
  return {
    category: 'math',
    text: `${a} × ${b} = ?`,
    choices: [answer, answer + 10, answer - 10, answer + b].map(String) as SeedQuestion['choices'],
    explanation: `${a} × ${b} = ${answer}`,
    aiReason: `${tens} × ${b} = ${tens * b}, ${a - tens} × ${b} = ${(a - tens) * b} → 더하면 ${answer}`,
  };
});

const db = createDb(url);
const added = await seedQuestions(db, [...SAMPLES, ...MATH]);
console.log(`예시 문제 ${added}개 추가 (이미 있던 것 ${SAMPLES.length + MATH.length - added}개)`);
await db.$disconnect();
