/** 문의와 답변 */
import { afterAll, beforeEach, expect, it } from 'vitest';

import { addInquiry, listInquiries, resolveInquiry, waitingInquiries } from './inquiries';
import { addNotice, listNotices } from './notices';
import { resetTables, testDb as db } from './test/db';
import { createDevUser, purgeUser, setProfile } from './users';

const at = (min: number) => new Date(Date.parse('2026-12-25T12:00:00Z') + min * 60_000);
let a: string;
let b: string;

beforeEach(async () => {
  await resetTables();
  [a, b] = await Promise.all(['퀴즈왕', '나나'].map(async (name) => {
    const u = await createDevUser(db, name, null);
    await setProfile(db, u.id, name, '19to39');
    return u.id;
  })) as [string, string];
});
afterAll(() => db.$disconnect());

it('대기 중인 것은 오래된 순서. 답변하면 처리한 목록으로 옮기고 본인 알림에만 보임', async () => {
  const second = await addInquiry(db, b, '앱이 꺼져요', '0.1.0', at(1));
  const first = await addInquiry(db, a, '점수가 이상해요', '0.1.0', at(0));
  expect(await listInquiries(db, false)).toMatchObject([
    { id: first.id, body: '점수가 이상해요', user: { nickname: '퀴즈왕', status: 'active' } },
    { id: second.id },
  ]);
  expect(await listNotices(db, a)).toEqual([]);

  await addNotice(db, '점검 안내', '내용', at(2));
  expect(await resolveInquiry(db, first.id, '확인했습니다', null, at(3))).toBe(true);
  expect(await listNotices(db, a)).toMatchObject([
    { id: first.id, kind: 'reply', body: '확인했습니다\n\n보낸 문의: 점수가 이상해요', createdAt: at(3).toISOString() },
    { kind: 'notice' },
  ]);
  expect(await listNotices(db, b)).toMatchObject([{ kind: 'notice' }]);
  expect(await waitingInquiries(db)).toBe(1);
  expect(await listInquiries(db, true)).toMatchObject([{ id: first.id, reply: '확인했습니다' }]);
});

it('답변 없이 끝내면 알림이 없음. 처리한 것도 다시 답할 수 있고, 그사이 바뀌었으면 저장하지 않음', async () => {
  const { id } = await addInquiry(db, a, `${'가'.repeat(99)}😀뒷부분`, '0.1.0', at(0));
  expect(await resolveInquiry(db, id, null, null, at(1))).toBe(true);
  expect(await listNotices(db, a)).toEqual([]);
  expect(await resolveInquiry(db, id, '늦은 화면에서 보낸 답', null, at(2))).toBe(false);
  expect(await resolveInquiry(db, id, '답변', at(1), at(2))).toBe(true);
  expect((await listNotices(db, a))[0]!.body).toBe(`답변\n\n보낸 문의: ${'가'.repeat(99)}😀…`);
});

it('사용자를 파기하면 문의도 삭제', async () => {
  await addInquiry(db, a, '문의', '0.1.0');
  await purgeUser(db, a, '퀴즈왕');
  expect(await db.inquiry.count()).toBe(0);
});
