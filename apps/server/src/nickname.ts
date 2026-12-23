/**
 * 닉네임 금칙어 필터 (기획안 5.4): 욕설·혐오, 운영자 사칭, 연락처.
 * 글자 종류와 길이는 protocol의 NicknameSchema가 먼저 검사함 (공백·특수문자·자모는 여기까지 오지 않음).
 * 단어를 추가할 때는 평범한 말에 들어 있지 않은지 확인하고, 있으면 SAFE에 그 말을 넣을 것.
 * 이미 등록된 닉네임에는 적용되지 않음.
 */

/** 들어 있기만 하면 막는 욕설·혐오·성적 표현 */
const BANNED = [
  // 욕설
  '시발', '씨발', '쉬발', '시빨', '씨빨', '씨팔', '시팔', '씨바', '병신', '븅신', '빙신', '지랄', '좆', '좃', '씹', '썅',
  '새끼', '섀끼', '쉐끼', '새키', '개색기', '개색끼', '존나', '쌍년', '쌍놈', '미친년', '미친놈', '엠창', '느금마', '니애미', '니에미', '애미애비',
  // 혐오·비하
  '한남충', '한녀충', '김치녀', '된장녀', '맘충', '틀딱', '급식충', '짱깨', '쪽바리', '깜둥이', '전라디언', '일베', '메갈', '워마드', '히틀러',
  // 성적 표현·폭력
  '섹스', '야동', '창녀', '강간', '성폭행', '개보지', '딸딸이', '자위행위', '자살해', '자살각',
  // 영문 (한글 욕설을 영문 자판으로 친 것 포함)
  'fuck', 'fvck', 'shit', 'bitch', 'cunt', 'nigger', 'nigga', 'asshole', 'porn', 'pussy', 'penis', 'whore', 'slut', 'hitler', 'sex',
  'sibal', 'ssibal', 'tlqkf', 'qudtls',
];
/** 닉네임 전체가 이 말일 때만 막음 (다른 말에 흔히 섞여 있음) */
const BANNED_WHOLE = ['보지', '자지', '자위', '자살', '후장', '걸레', 'rape', 'nazi', 'dick', 'gm'];
/** 금칙어가 들어 있지만 괜찮은 말 */
const SAFE = [
  '시발점', '시발역', '다시발', '도시팔', '역시팔', '날씨바', '씹는', '곱씹', '새끼손가락', '새끼발가락', '새끼고양이', '새끼강아지',
  '생일베', '메갈로돈', '에섹스', '고창녀', '혼자살', '여자살', '남자살',
  'shiitake', 'essex', 'sussex', 'middlesex', 'unisex', 'scunthorpe', 'pussycat',
];
/** 운영자로 오해할 수 있는 말 */
const STAFF = ['운영자', '운영진', '운영팀', '관리자', '고객센터', '공식계정', '스피드퀴즈', 'admin', 'operator', 'official', 'speedquiz'];
/** 연락처·메신저로 유도하는 말 */
const CONTACT = ['공일공', '영일영', '카톡', '카카오톡', '오픈챗', '오픈채팅', '텔레그램', '라인아이디', 'kakaotalk', 'telegram'];
/** 숫자가 이만큼 들어 있으면 전화번호로 봄 (010을 뺀 번호가 8자리, 옛 번호가 7자리) */
const PHONE_DIGITS = 7;

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't' };

/** 사이에 숫자·영문을 끼우거나(시1발) 숫자로 바꿔 쓴(sh1t) 것도 찾도록 여러 모양으로 비교 */
function shapes(nickname: string): string[] {
  const lower = nickname.normalize('NFC').toLowerCase();
  return [
    lower,
    lower.replace(/[^가-힣]/g, ''),
    lower.replace(/[^a-z]/g, ''),
    lower.replace(/[013457]/g, (d) => LEET[d]!).replace(/[^a-z]/g, ''),
  ];
}
const removeSafe = (text: string): string => SAFE.reduce((t, word) => t.replaceAll(word, ' '), text);

/** 쓸 수 없는 닉네임이면 사용자에게 보여 줄 이유, 괜찮으면 null */
export function nicknameProblem(nickname: string): string | null {
  const all = shapes(nickname);
  const has = (words: string[]) => all.some((text) => words.some((w) => text.includes(w)));

  if (nickname.replace(/\D/g, '').length >= PHONE_DIGITS || has(CONTACT)) return '연락처로 보이는 닉네임은 쓸 수 없어요';
  if (has(STAFF)) return '운영자로 오해할 수 있는 닉네임은 쓸 수 없어요';
  if (all.some((text) => BANNED_WHOLE.includes(text) || BANNED.some((w) => removeSafe(text).includes(w)))) {
    return '쓸 수 없는 말이 들어 있어요. 다른 닉네임을 입력해 주세요';
  }
  return null;
}
