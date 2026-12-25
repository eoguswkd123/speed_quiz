import { shouldPromptShare } from './share-prompt';

const DAY_MS = 24 * 60 * 60 * 1000;
const kst = (time: string) => Date.parse(`2026-12-25T${time}+09:00`);

it('22시 직후 첫 결과 화면에만, 하루에 한 번', () => {
  expect(shouldPromptShare('a', kst('21:59:41'))).toBe(false);
  expect(shouldPromptShare('b', kst('22:00:11'))).toBe(true);
  expect(shouldPromptShare('b', kst('22:00:15'))).toBe(true); // 연결이 끊겨 같은 결과를 다시 그림
  expect(shouldPromptShare('c', kst('22:00:41'))).toBe(false);
  expect(shouldPromptShare('d', kst('22:09:41') + DAY_MS)).toBe(true);
  expect(shouldPromptShare('e', kst('22:10:11') + 2 * DAY_MS)).toBe(false);
});
