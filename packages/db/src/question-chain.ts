/**
 * 끝말잇기 문제 자동 생성 (기획안 8.5): 앞뒤 낱말 사이에 들어갈 낱말을 고름.
 * 맞는 보기가 하나뿐인지 글자만 보고 가릴 수 있어 검수 없이 바로 승인
 */
import { CHAIN_WORDS } from './chain-words';
import type { Db } from './client';
import { insertAutoQuestions, oneOf, type AutoQuestion, type Random } from './question-auto';

/** 앞뒤 낱말을 합친 글자 수. 폰에서 한 줄에 들어가게 함 */
export const HINT_MAX = 7;

const first = (word: string): string => word[0]!;
const last = (word: string): string => word[word.length - 1]!;

function groupBy(syllableOf: (word: string) => string): (syllable: string) => string[] {
  const groups = new Map<string, string[]>();
  for (const w of CHAIN_WORDS) groups.set(syllableOf(w), [...(groups.get(syllableOf(w)) ?? []), w]);
  return (syllable) => groups.get(syllable) ?? [];
}
const startingWith = groupBy(first);
const endingWith = groupBy(last);

/** 두음법칙을 적용한 글자 (리 → 이, 락 → 낙, 녀 → 여). 바뀌지 않으면 그대로 */
function softened(syllable: string): string {
  const code = syllable.charCodeAt(0) - 0xac00;
  const [initial, vowel] = [Math.floor(code / 588), Math.floor(code / 28) % 21];
  const beforeI = [2, 3, 6, 7, 12, 17, 20].includes(vowel); // ㅑ ㅒ ㅕ ㅖ ㅛ ㅠ ㅣ
  const [NIEUN, RIEUL, IEUNG] = [2, 5, 11];
  if (initial !== RIEUL && !(initial === NIEUN && beforeI)) return syllable;
  return String.fromCharCode(0xac00 + (beforeI ? IEUNG : NIEUN) * 588 + (code % 588));
}

/** 두 낱말이 이어지는지. 두음법칙으로 이을 수 있는 것도 이어진다고 봄 (요리 → 이불) */
const links = (before: string, after: string): boolean => softened(last(before)) === softened(first(after));

/** answer가 정답인 문제. 앞뒤에 놓을 낱말이나 헷갈릴 보기가 모자라면 null. uses는 낱말마다 지금까지 쓴 횟수 */
export function makeChainQuestion(answer: string, random: Random = Math.random, uses = new Map<string, number>()): AutoQuestion | null {
  const picked = [answer];
  /** 아직 안 고른 것 중 가장 적게 쓴 낱말. 같은 낱말이 자꾸 보이지 않게 함 */
  const pick = (words: string[]): string | null => {
    const left = words.filter((w) => !picked.includes(w));
    if (left.length === 0) return null;
    const usesOf = (w: string) => uses.get(w) ?? 0;
    const least = Math.min(...left.map(usesOf));
    const word = oneOf(random, left.filter((w) => usesOf(w) === least));
    picked.push(word);
    return word;
  };

  const before = pick(endingWith(first(answer)));
  if (!before) return null;
  const after = pick(startingWith(last(answer)).filter((w) => before.length + w.length <= HINT_MAX));
  if (!after) return null;
  // 앞만 맞는 보기와 뒤만 맞는 보기를 섞어, 양쪽을 다 봐야 풀 수 있게 함
  const wrong = (words: string[]) => words.filter((w) => !(links(before, w) && links(w, after)));
  const [sameStart, sameEnd] = [wrong(startingWith(first(answer))), wrong(endingWith(last(answer)))];
  const others = [pick(sameStart), pick(sameEnd), pick(random() < 0.5 ? sameStart : sameEnd) ?? pick([...sameStart, ...sameEnd])];
  if (others.includes(null)) return null;

  for (const w of picked) uses.set(w, (uses.get(w) ?? 0) + 1);
  return {
    // 앱에는 카테고리 이름이 나오지 않으므로 첫 줄에 무슨 문제인지 적음
    text: `끝말잇기\n${before} → ? → ${after}`,
    choices: [answer, ...others] as AutoQuestion['choices'],
    difficulty: 2,
    explanation: `${before} → ${answer} → ${after}`,
  };
}

/** 정답이 겹치지 않게 count개를 새로 넣음. 넣은 개수를 반환. 탈락하거나 삭제한 문제의 정답도 다시 쓰지 않음 */
export async function addChainQuestions(db: Db, count: number, random: Random = Math.random): Promise<number> {
  const existing = await db.question.findMany({
    where: { categoryCode: 'wordchain' },
    select: { questionText: true, choice1: true, choice2: true, choice3: true, choice4: true, answerNo: true },
  });
  const texts = new Set(existing.map((q) => q.questionText));
  const answers = new Set(existing.map((q) => [q.choice1, q.choice2, q.choice3, q.choice4][q.answerNo - 1]!));
  const shuffled = CHAIN_WORDS.filter((w) => !answers.has(w))
    .map((word) => ({ word, at: random() }))
    .sort((a, b) => a.at - b.at);

  const made: AutoQuestion[] = [];
  const uses = new Map<string, number>();
  for (const { word } of shuffled) {
    if (made.length === count) break;
    const question = makeChainQuestion(word, random, uses);
    if (!question || texts.has(question.text)) continue;
    texts.add(question.text);
    made.push(question);
  }
  return insertAutoQuestions(db, 'wordchain', made, random);
}
