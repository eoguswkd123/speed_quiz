/** 닉네임 금칙어 필터와 글자 규칙 */
import { NicknameSchema } from '@speed-quiz/protocol';
import { expect, it } from 'vitest';

import { nicknameProblem } from './nickname';

it.each([
  '시발', '씨발놈아', '시1발', '시a발', '병신2', '새끼들', '생일시발점시발', 'FUCKyou', 'fu1ck', 'sh1t', 'b1tch', 'tlqkf', '자지', '자지7', 'Sex왕', '일베왕',
])('욕설·혐오를 막음: %s', (n) => expect(nicknameProblem(n)).toMatch('쓸 수 없는 말'));

it.each(['운영자', '운영자2', '관1리자', '스피드퀴즈', 'Admin1', 'adm1n', '공식계정'])('운영자 사칭을 막음: %s', (n) =>
  expect(nicknameProblem(n)).toMatch('운영자'));

it.each(['1012345678', '번호1234567', '12가34나56다7', '공일공일이삼사', '카톡친구해요', '텔레그램'])('연락처를 막음: %s', (n) =>
  expect(nicknameProblem(n)).toMatch('연락처'));

it.each([
  '퀴즈왕', '스모크A', '시발점', '다시발견', '새끼고양이', '생일베이커리', '메갈로돈', '무지개색', '혼자지냄', '바보지만', '왕자지요', '혼자살아요', '날씨바라기',
  '수학공식', '택시기사', '시바견', '지나치킨', '홍어삼합', 'essex', 'grape', 'class1', 'user12345', '199912', 'dickens', 'sigma',
])('평범한 닉네임은 통과: %s', (n) => expect(nicknameProblem(n)).toBeNull());

it('글자 규칙: 완성된 한글·영문·숫자 2~10자', () => {
  for (const n of ['퀴즈왕', 'Quiz왕1', ' 앞뒤공백 ', '퀴즈왕'.normalize('NFD')]) expect(NicknameSchema.safeParse(n).success).toBe(true);
  for (const n of ['가', '가나다라마바사아자차카', '퀴 즈', 'ㅅㅂ', '퀴즈ㅋㅋ', '왕!!', '퀴즈\u200b왕', '왕😀', 'a@b.c', '']) {
    expect(NicknameSchema.safeParse(n).success).toBe(false);
  }
});
