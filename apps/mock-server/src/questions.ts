/** 샘플 문제 (아키텍처 설계 부록 A.3). answerIndex는 원래 순서 기준, 출제 때 섞음 */
export interface Question {
  /** 카테고리 이름 */
  category: string;
  text: string;
  choices: [string, string, string, string];
  answerIndex: number;
  explanation: string | null;
}

export const SAMPLE_QUESTIONS: Question[] = [
  { category: '지리', text: '호주의 수도는?', choices: ['캔버라', '시드니', '멜버른', '퍼스'], answerIndex: 0, explanation: null },
  { category: '과학', text: '물의 화학식은?', choices: ['H₂O', 'CO₂', 'O₂', 'NaCl'], answerIndex: 0, explanation: null },
  { category: '역사', text: '한글을 만든 조선의 왕은?', choices: ['세종대왕', '태조', '정조', '영조'], answerIndex: 0, explanation: null },
  { category: '생활', text: '1년은 약 몇 주일까?', choices: ['52주', '48주', '56주', '60주'], answerIndex: 0, explanation: null },
  { category: '맞춤법', text: '바른 맞춤법은?', choices: ['설거지', '설겆이', '설걷이', '설거즈'], answerIndex: 0, explanation: "'설거지'가 표준어" },
  { category: '속담·사자성어', text: '가는 말이 고와야 ___', choices: ['오는 말이 곱다', '복이 온다', '친구가 는다', '말이 빠르다'], answerIndex: 0, explanation: null },
  { category: '초성 퀴즈', text: 'ㄱㅇㅇ (동물)', choices: ['고양이', '강아지', '거북이', '구렁이'], answerIndex: 0, explanation: null },
  { category: '넌센스', text: '세상에서 가장 뜨거운 과일은?', choices: ['천도복숭아', '수박', '망고', '파인애플'], answerIndex: 0, explanation: '천 도(1000℃)' },
  { category: '넌센스', text: '왕이 넘어지면?', choices: ['킹콩', '왕관', '킹크랩', '왕자'], answerIndex: 0, explanation: '킹(왕) + 콩(넘어지는 소리)' },
];

/** 암산·수열은 프로그램 생성 (부록 A.2) */
export function generateMath(): Question {
  const a = 11 + Math.floor(Math.random() * 19);
  const b = 2 + Math.floor(Math.random() * 8);
  const ans = a * b;
  const wrong = new Set<number>();
  while (wrong.size < 3) {
    const d = [-10, 10, -6, 6, -4, 4, b, -b][Math.floor(Math.random() * 8)]!;
    if (ans + d > 0 && ans + d !== ans) wrong.add(ans + d);
  }
  return {
    category: '암산',
    text: `${a} × ${b} = ?`,
    choices: [String(ans), ...[...wrong].map(String)] as Question['choices'],
    answerIndex: 0,
    explanation: `${a} × ${b} = ${ans}`,
  };
}

export function pickQuestion(roundNumber: number): Question {
  if (roundNumber % 4 === 3) return generateMath();
  return SAMPLE_QUESTIONS[roundNumber % SAMPLE_QUESTIONS.length]!;
}

export function shuffleChoices(q: Question): { choices: string[]; correctIndex: number } {
  const order = [0, 1, 2, 3];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return {
    choices: order.map((i) => q.choices[i]!),
    correctIndex: order.indexOf(q.answerIndex),
  };
}
