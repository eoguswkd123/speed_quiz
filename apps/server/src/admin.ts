/**
 * 관리 API (기획안 9.5). 지금은 로그인이 없으므로 이 PC에서만 접속할 수 있음.
 * 배포하려면 로그인(두 사람만 허용)·2단계 인증·접속 기록을 먼저 넣을 것 → 그전에는 운영 환경에서 켜지지 않음 (admin-main.ts).
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';

import {
  QuestionInvalidError,
  addNotice,
  allNotices,
  approvedQuestions,
  cancelLastSanction,
  deleteNotice,
  importQuestions,
  listInquiries,
  listUsers,
  pendingQuestions,
  purgeUser,
  questionCounts,
  questionsToCheck,
  rejectApproved,
  rejectedQuestions,
  replaceNickname,
  requestWithdrawal,
  resolveInquiry,
  resolveQuestion,
  reviewQuestion,
  sanctionUser,
  setCategoryActive,
  undoReview,
  updatePendingQuestion,
  userDetail,
  waitingInquiries,
  type Db,
  type Question,
  type UserRow,
} from '@speed-quiz/db';
import { INQUIRY_MAX, type ReportReason } from '@speed-quiz/protocol';
import {
  CancelSanctionRequestSchema,
  CategoryRequestSchema,
  ImportRequestSchema,
  InquiryKindSchema,
  InquiryReplyRequestSchema,
  NOTICE_BODY_MAX,
  NOTICE_TITLE_MAX,
  NicknameChangeRequestSchema,
  NoticeRequestSchema,
  OperatorRequestSchema,
  PurgeRequestSchema,
  RejectRequestSchema,
  ResolveRequestSchema,
  ReviewRequestSchema,
  SANCTION_REASON_MAX,
  SanctionRequestSchema,
  USER_PAGE_SIZE,
  UserKindSchema,
  type AdminInquiry,
  type AdminQuestion,
  type AdminUser,
  type AdminUserDetail,
  type ListedQuestion,
} from '@speed-quiz/protocol/src/admin';

import { log, logError } from './log';

/** 문제 파일을 그대로 받으므로 게임 API보다 크게 */
const MAX_BODY_BYTES = 5_000_000;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
const QUESTION_ROUTE = /^(PUT|POST) \/admin\/questions\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(\/review|\/undo|\/resolve|\/reject)?$/;
const CATEGORY_ROUTE = /^PUT \/admin\/categories\/([a-z_]+)$/;
const NOTICE_ROUTE = /^DELETE \/admin\/notices\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const INQUIRY_ROUTE = /^POST \/admin\/inquiries\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const USER_ROUTE = /^(GET|POST) \/admin\/users\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(\/sanction|\/nickname|\/operator|\/cancel|\/withdraw|\/purge)?$/;
const REASON_MESSAGE = `사유를 적어 주세요 (${SANCTION_REASON_MAX}자까지)`;

class AdminError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const toAdmin = (q: Question): AdminQuestion => ({
  id: q.id,
  category: q.categoryCode,
  difficulty: q.difficulty,
  text: q.questionText,
  choices: [q.choice1, q.choice2, q.choice3, q.choice4],
  answerNo: q.answerNo,
  explanation: q.explanation,
  aiReason: q.aiReason,
  rejectReason: q.rejectReason,
});

const toListed = (q: Question & { reports?: { reason: ReportReason }[] }): ListedQuestion => {
  const count = (reason: ReportReason) => (q.reports ?? []).filter((r) => r.reason === reason).length;
  return {
    ...toAdmin(q),
    reviewedAt: q.reviewedAt?.toISOString() ?? null,
    servedCount: q.servedCount,
    answerCount: q.answerCount,
    correctCount: q.correctCount,
    paused: q.serveStatus === 'paused',
    pauseReason: q.pauseReason,
    reports: { error: count('error'), inappropriate: count('inappropriate') },
  };
};

/** 신고 처리로 삭제한 문제는 검수에서 탈락한 문제와 구분되게 사유와 날짜를 채움 */
const toRejected = (q: Question): ListedQuestion =>
  q.serveStatus === 'deleted'
    ? { ...toListed(q), rejectReason: `삭제: ${q.pauseReason ?? '신고'}`, reviewedAt: q.updatedAt.toISOString() }
    : toListed(q);

const toUser = (u: UserRow): AdminUser => ({
  ...u,
  suspendedUntil: u.suspendedUntil?.toISOString() ?? null,
  createdAt: u.createdAt.toISOString(),
  lastSeenAt: u.lastSeenAt?.toISOString() ?? null,
});

const toDetail = ({ user, answers, sanctions }: NonNullable<Awaited<ReturnType<typeof userDetail>>>): AdminUserDetail => ({
  user: toUser(user),
  answers: answers.map((a) => ({
    id: a.id,
    startsAt: a.round.startsAt.toISOString(),
    text: a.round.question.questionText,
    status: a.status,
    clientElapsedMs: a.clientElapsedMs,
    serverElapsedMs: a.serverElapsedMs,
    isSuspicious: a.isSuspicious,
  })),
  sanctions: sanctions.map((s) => ({
    id: s.id,
    type: s.type,
    reason: s.reason,
    previousNickname: s.previousNickname,
    endsAt: s.endsAt?.toISOString() ?? null,
    scoresVoided: s.scoresVoidFrom !== null,
    canceledAt: s.canceledAt?.toISOString() ?? null,
    createdAt: s.createdAt.toISOString(),
  })),
});

const toInquiry = (q: Awaited<ReturnType<typeof listInquiries>>[number]): AdminInquiry => ({
  id: q.id,
  userId: q.userId,
  nickname: q.user.nickname ?? '',
  userStatus: q.user.status,
  body: q.body,
  appVersion: q.appVersion,
  reply: q.reply,
  resolvedAt: q.resolvedAt?.toISOString() ?? null,
  createdAt: q.createdAt.toISOString(),
});

function hostOf(value: string | undefined): string | null {
  try {
    return new URL(value?.includes('://') ? value : `http://${value}`).hostname;
  } catch {
    return null;
  }
}

/** 이 PC에서 연 관리 화면의 요청인지. 다른 웹사이트가 브라우저를 통해 몰래 보내는 요청을 막음 */
function assertLocal(req: IncomingMessage): void {
  const { host, origin } = req.headers;
  if (!LOCAL_HOSTS.has(hostOf(host) ?? '') || (origin !== undefined && !LOCAL_HOSTS.has(hostOf(origin) ?? ''))) {
    throw new AdminError(403, '이 PC에서만 접속할 수 있습니다');
  }
  if (req.method !== 'GET' && !req.headers['content-type']?.startsWith('application/json')) {
    throw new AdminError(415, 'JSON 요청만 받습니다');
  }
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new AdminError(413, '파일이 너무 큽니다 (5MB까지)');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AdminError(400, '요청 형식이 맞지 않습니다');
  }
}

export function createAdminApi(db: Db): Server {
  /** 사용자 확인, 제재(기획안 8.3), 탈퇴·삭제(5.2). 게임 중이면 게임 서버가 다음 문제 전에 적용함 */
  async function handleUser(req: IncomingMessage, url: URL, method: string, id: string, action: string | undefined): Promise<unknown> {
    const detail = await userDetail(db, id, url.searchParams.get('suspicious') === '1');
    if (!detail) throw new AdminError(404, '없는 사용자입니다');
    if (method === 'GET' && !action) return toDetail(detail);
    if (method === 'POST' && action === '/sanction') {
      const body = SanctionRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new AdminError(400, REASON_MESSAGE);
      const { days, reason, voidScores } = body.data;
      await sanctionUser(db, id, { ...(days ? { days } : {}), reason, voidScores });
      return { ok: true };
    }
    if (method === 'POST' && action === '/nickname') {
      const body = NicknameChangeRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new AdminError(400, REASON_MESSAGE);
      return { nickname: await replaceNickname(db, id, body.data.reason) };
    }
    if (method === 'POST' && action === '/operator') {
      const body = OperatorRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new AdminError(400, '요청 형식이 맞지 않습니다');
      await db.user.update({ where: { id }, data: { isOperator: body.data.isOperator } });
      return { ok: true };
    }
    if (method === 'POST' && action === '/cancel') {
      const body = CancelSanctionRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new AdminError(400, '요청 형식이 맞지 않습니다');
      if (!(await cancelLastSanction(db, id, new Date(), body.data.sanctionId))) {
        throw new AdminError(409, '이미 취소했거나 그 뒤에 다른 제재가 있습니다. 새로고침해 주세요');
      }
      return { ok: true };
    }
    if (method === 'POST' && action === '/withdraw') {
      if (detail.user.status === 'withdrawal_pending') throw new AdminError(409, '이미 탈퇴를 신청한 사용자입니다');
      await requestWithdrawal(db, id);
      return { ok: true };
    }
    if (method === 'POST' && action === '/purge') {
      const body = PurgeRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new AdminError(400, '요청 형식이 맞지 않습니다');
      if (!(await purgeUser(db, id, body.data.nickname))) throw new AdminError(409, '닉네임이 다릅니다. 지금 닉네임을 그대로 적어 주세요');
      log('만 14세 미만으로 확인된 사용자 1명 파기');
      return { ok: true };
    }
    throw new AdminError(404, '없는 주소입니다');
  }

  async function handle(req: IncomingMessage): Promise<unknown> {
    assertLocal(req);
    const url = new URL(req.url ?? '/', 'http://localhost');
    const route = `${req.method} ${url.pathname}`;

    if (route === 'GET /admin/counts') return { categories: await questionCounts(db) };
    if (route === 'GET /admin/questions/pending') {
      return { questions: (await pendingQuestions(db, url.searchParams.get('category'))).map(toAdmin) };
    }
    if (route === 'GET /admin/questions/approved') return { questions: (await approvedQuestions(db)).map(toListed) };
    if (route === 'GET /admin/questions/reported') return { questions: (await questionsToCheck(db)).map(toListed) };
    if (route === 'GET /admin/questions/rejected') return { questions: (await rejectedQuestions(db)).map(toRejected) };
    const categoryCode = CATEGORY_ROUTE.exec(route)?.[1];
    if (categoryCode) {
      const body = CategoryRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new AdminError(400, '요청 형식이 맞지 않습니다');
      const result = await setCategoryActive(db, categoryCode, body.data.isActive);
      if (result === 'missing') throw new AdminError(404, '없는 카테고리입니다');
      if (result === 'last') throw new AdminError(409, '이 카테고리를 끄면 낼 문제가 하나도 남지 않습니다. 다른 카테고리를 먼저 켜 주세요');
      return { ok: true };
    }
    if (route === 'POST /admin/questions/import') {
      const body = ImportRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new AdminError(400, '요청 형식이 맞지 않습니다');
      const { fileName, data, dryRun } = body.data;
      if (!Array.isArray(data)) throw new AdminError(400, '파일은 문제 목록([ ... ])이어야 합니다');
      return importQuestions(db, data, `${fileName} ${new Date().toISOString()}`, dryRun);
    }

    if (route === 'GET /admin/notices') return { notices: await allNotices(db) };
    if (route === 'POST /admin/notices') {
      const body = NoticeRequestSchema.safeParse(await readBody(req));
      if (!body.success) {
        throw new AdminError(400, `제목(${NOTICE_TITLE_MAX}자까지)과 내용(${NOTICE_BODY_MAX.toLocaleString()}자까지)을 모두 적어 주세요`);
      }
      await addNotice(db, body.data.title, body.data.body);
      return { ok: true };
    }
    const noticeId = NOTICE_ROUTE.exec(route)?.[1];
    if (noticeId) {
      if (!(await deleteNotice(db, noticeId))) throw new AdminError(409, '이미 내린 공지입니다');
      return { ok: true };
    }

    if (route === 'GET /admin/inquiries/waiting') return { waiting: await waitingInquiries(db) };
    if (route === 'GET /admin/inquiries') {
      const kind = InquiryKindSchema.safeParse(url.searchParams.get('kind'));
      if (!kind.success) throw new AdminError(400, '요청 형식이 맞지 않습니다');
      return { inquiries: (await listInquiries(db, kind.data === 'done')).map(toInquiry) };
    }
    const inquiryId = INQUIRY_ROUTE.exec(route)?.[1];
    if (inquiryId) {
      const body = InquiryReplyRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new AdminError(400, `답변을 적어 주세요 (${INQUIRY_MAX.toLocaleString()}자까지)`);
      const { reply, resolvedAt } = body.data;
      if (!(await resolveInquiry(db, inquiryId, reply, resolvedAt === null ? null : new Date(resolvedAt)))) {
        throw new AdminError(409, '그사이 다른 사람이 처리했거나 없어진 문의입니다. 목록을 다시 확인해 주세요');
      }
      return { ok: true };
    }

    if (route === 'GET /admin/users') {
      const nickname = url.searchParams.get('nickname')?.trim();
      const kind = UserKindSchema.safeParse(url.searchParams.get('kind'));
      const page = Number(url.searchParams.get('page') ?? 1);
      if (!kind.success || !Number.isSafeInteger(page) || page < 1 || page > 100_000) throw new AdminError(400, '요청 형식이 맞지 않습니다');
      const filter = { kind: kind.data, ...(nickname ? { nickname } : {}) };
      const [{ users, total }, allUsers] = await Promise.all([
        listUsers(db, filter, new Date(), { limit: USER_PAGE_SIZE, offset: (page - 1) * USER_PAGE_SIZE }),
        db.user.count({ where: { nickname: { not: null } } }),
      ]);
      return { users: users.map(toUser), total, allUsers };
    }
    const userRoute = USER_ROUTE.exec(route);
    if (userRoute) return handleUser(req, url, userRoute[1]!, userRoute[2]!, userRoute[3]);

    const [, method, id, action] = QUESTION_ROUTE.exec(route) ?? [];
    if (id && method === 'PUT' && !action) {
      const updated = await updatePendingQuestion(db, id, await readBody(req));
      if (!updated) throw new AdminError(409, '이미 검수한 문제입니다');
      return { questions: [toAdmin(updated)] };
    }
    if (id && method === 'POST' && action === '/review') {
      const body = ReviewRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new AdminError(400, '탈락 사유를 적어 주세요 (200자까지)');
      if (!(await reviewQuestion(db, id, body.data.rejectReason))) throw new AdminError(409, '이미 검수한 문제입니다');
      return { ok: true };
    }
    if (id && method === 'POST' && action === '/reject') {
      const body = RejectRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new AdminError(400, '탈락 사유를 적어 주세요 (200자까지)');
      if (!(await rejectApproved(db, id, body.data.reason))) throw new AdminError(409, '이미 탈락했거나 출제가 멈춘 문제입니다. 새로고침해 주세요');
      return { ok: true };
    }
    if (id && method === 'POST' && action === '/undo') {
      if (!(await undoReview(db, id))) throw new AdminError(409, '이미 출제된 문제라 되돌릴 수 없습니다');
      return { ok: true };
    }
    if (id && method === 'POST' && action === '/resolve') {
      const body = ResolveRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new AdminError(400, '요청 형식이 맞지 않습니다');
      const question = await db.question.findUnique({ where: { id }, select: { category: { select: { isAutoGenerated: true } } } });
      if (!question) throw new AdminError(404, '없는 문제입니다');
      if (body.data.type === 'review' && question.category.isAutoGenerated) {
        throw new AdminError(400, '자동으로 만든 문제는 검수로 보내지 않습니다. 문제없음이나 삭제를 골라 주세요');
      }
      const voided = await resolveQuestion(db, id, body.data);
      if (voided === 'busy') throw new AdminError(409, '지금 나오고 있는 문제입니다. 1분 뒤 다시 해 주세요');
      if (voided === 'gone') throw new AdminError(409, '이미 처리한 문제입니다');
      return { voided };
    }
    throw new AdminError(404, '없는 주소입니다');
  }

  return createServer((req, res) => {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    handle(req).then(
      (body) => reply(200, body),
      (e: unknown) => {
        if (e instanceof AdminError) return reply(e.status, { message: e.message });
        if (e instanceof QuestionInvalidError) return reply(400, { message: e.message });
        logError(`관리 API ${req.method} ${req.url}`, e);
        reply(500, { message: '서버 오류가 났습니다. 터미널의 로그를 확인해 주세요' });
      },
    );
  });
}
