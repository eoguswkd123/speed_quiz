import { ProfileRequestSchema } from '@speed-quiz/protocol';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { sanctionUser } from './sanctions';
import { testDb as db, resetTables } from './test/db';
import {
  NicknameTakenError,
  Under14Error,
  changeNickname,
  createDevUser,
  createSession,
  findUserBySessionToken,
  hashToken,
  purgeUser,
  setProfile,
} from './users';

beforeEach(resetTables);
afterAll(() => db.$disconnect());

describe('사용자·세션', () => {
  it('세션 토큰으로 사용자를 찾고, DB에는 토큰 원문이 없음', async () => {
    const user = await createDevUser(db, 'test-phone', null);
    const token = await createSession(db, user.id);

    expect((await findUserBySessionToken(db, token))?.id).toBe(user.id);
    expect(await findUserBySessionToken(db, 'wrong-token')).toBeNull();

    const stored = await db.session.findMany();
    expect(stored).toHaveLength(1);
    expect(stored[0]!.tokenHash).toBe(hashToken(token));
    expect(stored[0]!.tokenHash).not.toBe(token);
  });

  it('만료된 세션은 찾지 못함', async () => {
    const user = await createDevUser(db, 'test-phone', null);
    const token = await createSession(db, user.id, new Date('2020-01-01'));
    expect(await findUserBySessionToken(db, token)).toBeNull();
  });

  it('같은 닉네임은 거절', async () => {
    const a = await createDevUser(db, 'a', null);
    const b = await createDevUser(db, 'b', null);
    await setProfile(db, a.id, '퀴즈왕', '19to39');
    await expect(setProfile(db, b.id, '퀴즈왕', '40plus')).rejects.toBeInstanceOf(NicknameTakenError);
  });

  it('닉네임 변경: 연령대는 그대로, 겹치면(대소문자만 달라도) 거절, 내 닉네임의 대소문자는 바꿀 수 있음', async () => {
    const [a, b] = [await createDevUser(db, 'a', null), await createDevUser(db, 'b', null)];
    await setProfile(db, a.id, 'Quiz', '14to18');
    await setProfile(db, b.id, '나나', '19to39');
    await expect(changeNickname(db, b.id, 'qUIZ')).rejects.toBeInstanceOf(NicknameTakenError);
    expect(await changeNickname(db, a.id, 'quiz')).toMatchObject({ nickname: 'quiz', ageBand: 'age14to18' });
    expect((await changeNickname(db, a.id, '새이름')).nickname).toBe('새이름');
    expect((await changeNickname(db, b.id, 'Quiz')).nickname).toBe('Quiz'); // 쓰지 않게 된 닉네임은 다른 사람이 쓸 수 있음
  });

  it('연령대는 protocol 값 그대로 DB에 저장', async () => {
    const u = await createDevUser(db, 'a', null);
    await setProfile(db, u.id, '닉네임', '14to18');
    const [row] = await db.$queryRaw<{ age_band: string }[]>`SELECT age_band::text FROM users WHERE id = ${u.id}::uuid`;
    expect(row!.age_band).toBe('14to18');
  });

  it('닉네임은 정규화해서 저장 → 공백·자모 조합만 다른 닉네임도 중복으로 거절', async () => {
    const a = await createDevUser(db, 'a', null);
    const b = await createDevUser(db, 'b', null);
    const c = await createDevUser(db, 'c', null);
    expect((await setProfile(db, a.id, '  퀴즈왕 ', '19to39')).nickname).toBe('퀴즈왕');
    await expect(setProfile(db, b.id, '퀴즈왕'.normalize('NFD'), '19to39')).rejects.toBeInstanceOf(NicknameTakenError);
    await expect(setProfile(db, c.id, '퀴즈왕  ', '19to39')).rejects.toBeInstanceOf(NicknameTakenError);
  });

  it('DB 제약: 로그인 수단 없는 사용자, 규칙에 안 맞는 닉네임은 DB가 거절', async () => {
    await expect(db.user.create({ data: {} })).rejects.toThrow();
    const u = await createDevUser(db, 'a', null);
    await expect(db.user.update({ where: { id: u.id }, data: { nickname: '가' } })).rejects.toThrow();
    await expect(db.user.update({ where: { id: u.id }, data: { nickname: ' 공백 ' } })).rejects.toThrow();
  });

  it('만 14세 미만은 저장하지 않음', async () => {
    const u = await createDevUser(db, 'a', null);
    await expect(setProfile(db, u.id, '어린이', 'under14')).rejects.toBeInstanceOf(Under14Error);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).ageBand).toBeNull();
  });

  it('바로 파기: 닉네임까지 같을 때만 지우고, 세션과 제재도 함께 지워짐', async () => {
    const [a, b] = [await createDevUser(db, 'a', null), await createDevUser(db, 'b', null)];
    await setProfile(db, a.id, '가가', '19to39');
    await createSession(db, a.id);
    await sanctionUser(db, a.id, { reason: '매크로', voidScores: true });
    for (const nickname of ['나나', null]) expect(await purgeUser(db, a.id, nickname)).toBe(false);
    expect(await purgeUser(db, a.id, '가가')).toBe(true);
    expect(await purgeUser(db, a.id, '가가')).toBe(false);
    expect([await db.session.count(), await db.sanction.count()]).toEqual([0, 0]);
    expect(await purgeUser(db, b.id, null)).toBe(true); // 처음 설정 전
    expect(await db.user.count()).toBe(0);
  });

  it('탈퇴 유예는 탈퇴신청일시가 있어야 함 (없으면 파기 배치에서 빠짐)', async () => {
    const u = await createDevUser(db, 'a', null);
    await expect(db.user.update({ where: { id: u.id }, data: { status: 'withdrawal_pending' } })).rejects.toThrow();
    const ok = await db.user.update({
      where: { id: u.id },
      data: { status: 'withdrawal_pending', withdrawalRequestedAt: new Date() },
    });
    expect(ok.status).toBe('withdrawal_pending');
  });

  it('protocol 닉네임 검증은 DB와 같은 기준: 자모가 분리된 한 글자는 거절', () => {
    const nickname = ProfileRequestSchema.shape.nickname;
    expect(nickname.safeParse('가'.normalize('NFD')).success).toBe(false);
    expect(nickname.parse(' 퀴즈왕 '.normalize('NFD'))).toBe('퀴즈왕');
  });

  it('updated_at: 생성 시 created_at과 같고, SQL로 직접 수정해도 트리거가 갱신', async () => {
    const u = await createDevUser(db, 'a', null);
    // Prisma는 생성 시 updatedAt을 직접 넣으므로 created_at과 몇 ms 차이 날 수 있음
    expect(Math.abs(u.updatedAt.getTime() - u.createdAt.getTime())).toBeLessThan(1000);

    await new Promise((r) => setTimeout(r, 20));
    await db.$executeRaw`UPDATE users SET dev_device = 'b' WHERE id = ${u.id}::uuid`;
    const after = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after.updatedAt.getTime()).toBeGreaterThan(u.updatedAt.getTime());
    expect(after.createdAt.getTime()).toBe(u.createdAt.getTime());
  });

  it('enum 칼럼에는 정해진 값만 들어감 (SQL로 직접 넣어도 DB가 거부)', async () => {
    const u = await createDevUser(db, 'a', null);
    // 오류 문구는 DB 언어 설정(한국어 등)에 따라 달라지므로 SQLSTATE 코드로 확인 (22P02 = 잘못된 입력 값)
    await expect(db.$executeRaw`UPDATE users SET status = 'deleted' WHERE id = ${u.id}::uuid`).rejects.toThrow(/22P02/);
    await db.$executeRaw`UPDATE users SET status = 'suspended' WHERE id = ${u.id}::uuid`;
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe('suspended');
  });

  it('id는 DB가 uuidv7로 생성 (시간순)', async () => {
    const a = await createDevUser(db, 'a', null);
    const b = await createDevUser(db, 'b', null);
    expect(a.id[14]).toBe('7'); // UUID 버전 자리
    expect(a.id < b.id).toBe(true);
  });

  it('사용자를 삭제하면 세션도 삭제', async () => {
    const user = await createDevUser(db, 'test-phone', null);
    await createSession(db, user.id);
    await db.user.delete({ where: { id: user.id } });
    expect(await db.session.count()).toBe(0);
  });
});
