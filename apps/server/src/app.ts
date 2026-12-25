/** REST + WebSocket 연결·인증. 게임 진행은 engine.ts */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import {
  NicknameTakenError,
  addInquiry,
  cancelWithdrawal,
  changeNickname,
  createSession,
  findOrCreateDevUser,
  findUserBySessionToken,
  getRanking,
  listNotices,
  purgeUser,
  reportQuestion,
  requestWithdrawal,
  setProfile,
  touchLastSeen,
  type Db,
  type User,
} from '@speed-quiz/db';
import {
  DevAuthRequestSchema,
  INQUIRY_MAX,
  InquiryRequestSchema,
  MIN_PROTOCOL_VERSION,
  NicknameRequestSchema,
  ProfileRequestSchema,
  RankingTypeSchema,
  ReportRequestSchema,
  WS_CLOSE,
  WS_PATH,
  encodeServer,
  parseClientMessage,
  type Me,
  type ServerData,
} from '@speed-quiz/protocol';
import { WebSocketServer, type WebSocket } from 'ws';

import { BLOCK_MESSAGE, type Connection, type RoundEngine } from './engine';
import { log, logError } from './log';
import { nicknameProblem } from './nickname';
import { RATE_LIMITS, RateLimiter, clientIp, type RateLimits } from './rate-limit';

export interface AppOptions {
  /** POST /auth/dev 허용 (개발·테스트만) */
  allowDevLogin: boolean;
  /** 앞에 프록시가 있어 X-Forwarded-For를 믿음. 프록시 없이 켜면 IP를 꾸밀 수 있음 */
  trustProxy?: boolean;
  /** 요청 횟수 제한을 바꿈 (테스트용) */
  limits?: Partial<RateLimits>;
}

const MAX_BODY_BYTES = 10_000;
const MAX_WS_MESSAGE_BYTES = 4_000;
const AUTH_TIMEOUT_MS = 5_000;
const HEARTBEAT_MS = 30_000;
/** 요청을 일부러 천천히 보내 연결을 붙잡지 못하게 */
const REQUEST_TIMEOUT_MS = 15_000;
const BLOCK_LOG_INTERVAL_MS = 60_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const toMe = (u: User): Me => ({ id: u.id, nickname: u.nickname, onboarded: u.nickname !== null, status: u.status });

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfterSec?: number,
  ) {
    super(message);
  }
}

const NICKNAME_RULE = '닉네임은 한글·영문·숫자 2~10자로 입력해 주세요';

/** 금칙어를 확인한 뒤 저장. 겹치면 409 */
async function saveNickname(nickname: string, save: () => Promise<User>): Promise<Me> {
  const problem = nicknameProblem(nickname);
  if (problem) throw new HttpError(400, 'nickname_blocked', problem);
  try {
    return toMe(await save());
  } catch (e) {
    if (e instanceof NicknameTakenError) throw new HttpError(409, 'nickname_taken', e.message);
    throw e;
  }
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'bad_request', '요청이 너무 커요');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'bad_request', '요청 형식이 맞지 않아요');
  }
}

export function createApp(db: Db, engine: RoundEngine, options: AppOptions): Server {
  const trustProxy = options.trustProxy ?? false;
  const limiters = Object.fromEntries(
    Object.entries({ ...RATE_LIMITS, ...options.limits }).map(([name, limit]) => [name, new RateLimiter(limit)]),
  ) as Record<keyof RateLimits, RateLimiter>;
  let blockLoggedAt = -Infinity;
  /** 횟수를 1회 쓰고, 넘었으면 기다릴 ms를 반환. 로그에는 종류만 1분에 한 번 남김 */
  function overLimit(kind: keyof RateLimits, key: string): number {
    const waitMs = limiters[kind].take(key);
    if (waitMs > 0 && performance.now() - blockLoggedAt > BLOCK_LOG_INTERVAL_MS) {
      blockLoggedAt = performance.now();
      log(`요청이 너무 많아 막음 (${kind})`);
    }
    return waitMs;
  }
  function useLimit(kind: keyof RateLimits, key: string): void {
    const waitMs = overLimit(kind, key);
    if (waitMs === 0) return;
    const sec = Math.ceil(waitMs / 1000);
    const text = sec < 60 ? `${sec}초` : `${Math.ceil(sec / 60)}분`;
    throw new HttpError(429, 'rate_limited', `요청이 너무 많아요. ${text} 뒤에 다시 시도해 주세요`, sec);
  }
  let proxyWarned = false;
  function ipOf(req: IncomingMessage): string {
    if (!trustProxy && !proxyWarned && req.headers['x-forwarded-for']) {
      proxyWarned = true;
      log('주의: 프록시를 거친 요청이 왔는데 TRUST_PROXY가 꺼져 있음 → 모든 사용자를 한 IP로 세어 함께 막힐 수 있음');
    }
    return clientIp(req, trustProxy);
  }

  async function handle(req: IncomingMessage): Promise<unknown> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const route = `${req.method} ${url.pathname}`;

    if (route === 'GET /health') return { ok: true };
    const ip = ipOf(req);
    useLimit('ip', ip);
    if (url.pathname.startsWith('/auth/')) useLimit('login', ip);
    if (route === 'POST /auth/dev' && options.allowDevLogin) {
      const body = DevAuthRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new HttpError(400, 'bad_request', '요청 형식이 맞지 않아요');
      const user = await findOrCreateDevUser(db, body.data.deviceName, body.data.installReferrer);
      return { token: await createSession(db, user.id), me: toMe(user) };
    }
    if (route === 'POST /auth/play-games') {
      throw new HttpError(501, 'not_implemented', 'Play 게임즈 로그인은 아직 준비 중이에요');
    }

    const auth = req.headers.authorization ?? '';
    const user = auth.startsWith('Bearer ') ? await findUserBySessionToken(db, auth.slice(7)) : null;
    if (!user) throw new HttpError(401, 'unauthorized', '로그인이 필요합니다');
    useLimit('user', user.id);

    if (route === 'GET /me') return toMe(user);
    if (route === 'PUT /me/profile') {
      useLimit('nickname', user.id);
      const body = ProfileRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new HttpError(400, 'bad_request', NICKNAME_RULE);
      if (body.data.ageBand === 'under14') throw new HttpError(403, 'under14', '만 14세 미만은 이용할 수 없어요');
      const { nickname, ageBand } = body.data;
      return saveNickname(nickname, () => setProfile(db, user.id, nickname, ageBand));
    }
    // 처음 설정에서 만 14세 미만이라고 답함 → 로그인할 때 저장한 정보를 바로 파기 (기획안 5.2)
    if (route === 'POST /me/under14') {
      if (!(await purgeUser(db, user.id, null))) throw new HttpError(403, 'forbidden', '이미 이용 중인 계정이에요. 설정에서 탈퇴해 주세요');
      return { ok: true };
    }
    if (route === 'PUT /me/nickname') {
      useLimit('nickname', user.id);
      // 처음 설정(연령대·약관 동의)을 건너뛰고 닉네임만 정할 수 없게 함
      if (user.status !== 'active' || user.nickname === null) throw new HttpError(403, 'forbidden', '지금은 닉네임을 바꿀 수 없어요');
      const body = NicknameRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new HttpError(400, 'bad_request', NICKNAME_RULE);
      return saveNickname(body.data.nickname, () => changeNickname(db, user.id, body.data.nickname));
    }
    if (route === 'POST /me/withdraw') {
      const updated = await requestWithdrawal(db, user.id);
      engine.kick(user.id, 'withdrawal_pending');
      return toMe(updated);
    }
    if (route === 'POST /me/withdraw-cancel') return toMe(await cancelWithdrawal(db, user.id));

    // 정지된 계정도 사유와 기간을 보고 이의를 신청할 수 있어야 함
    if (route === 'GET /notices') return { items: await listNotices(db, user.id) };
    if (route === 'POST /inquiries') {
      useLimit('inquiry', user.id);
      if (user.nickname === null) throw new HttpError(403, 'forbidden', '처음 설정을 마친 뒤 문의해 주세요');
      const body = InquiryRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new HttpError(400, 'bad_request', `문의 내용을 ${INQUIRY_MAX.toLocaleString()}자 안으로 적어 주세요`);
      await addInquiry(db, user.id, body.data.body, body.data.appVersion);
      return { ok: true };
    }
    if (route === 'POST /reports') {
      useLimit('report', user.id);
      if (user.status !== 'active') throw new HttpError(403, 'forbidden', '지금은 신고할 수 없어요');
      const body = ReportRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new HttpError(400, 'bad_request', '요청 형식이 맞지 않아요');
      const { roundId, reason } = body.data;
      if (!UUID.test(roundId) || !(await reportQuestion(db, user.id, roundId, reason))) {
        throw new HttpError(404, 'not_found', '신고할 문제를 찾지 못했어요');
      }
      return { ok: true };
    }

    const ranking = /^GET \/rankings\/(\w+)$/.exec(route);
    const type = RankingTypeSchema.safeParse(ranking?.[1]);
    if (type.success) {
      const period = url.searchParams.get('period') === 'previous' ? 'previous' : 'current';
      return { type: type.data, period, ...(await getRanking(db, type.data, period, Date.now(), user.id)) };
    }
    throw new HttpError(404, 'not_found', '없는 주소예요');
  }

  const reply = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };
  const server = createServer((req, res) => {
    handle(req).then(
      (body) => reply(res, 200, body),
      (e: unknown) => {
        if (e instanceof HttpError && e.retryAfterSec) res.setHeader('retry-after', e.retryAfterSec);
        if (e instanceof HttpError) return reply(res, e.status, { error: e.code, message: e.message });
        // 내부 오류 내용은 로그에만 남기고 밖으로 보내지 않음
        logError(`${req.method} ${req.url}`, e);
        reply(res, 500, { error: 'server_error', message: '서버 오류가 났어요. 잠시 후 다시 시도해 주세요' });
      },
    );
  });

  server.requestTimeout = server.headersTimeout = REQUEST_TIMEOUT_MS;

  const wss = new WebSocketServer({
    server,
    path: WS_PATH,
    maxPayload: MAX_WS_MESSAGE_BYTES,
    // 막힌 접속은 앱이 간격을 늘려 가며 다시 시도함
    verifyClient: ({ req }, done) => (overLimit('ip', ipOf(req)) > 0 ? done(false, 429) : done(true)),
  });
  wss.on('connection', (ws) => handleSocket(ws));

  function handleSocket(ws: WebSocket): void {
    const conn: Connection = {
      send: (raw) => {
        if (ws.readyState === ws.OPEN) ws.send(raw);
      },
      close: () => ws.close(1000),
    };
    const messages = new RateLimiter(options.limits?.message ?? RATE_LIMITS.message);
    let userId: string | null = null;
    let authStarted = false;
    const reject = (code: ServerData['error']['code'], message: string, closeCode: number) => {
      conn.send(encodeServer('error', { code, message }));
      ws.close(closeCode, code);
    };
    const authTimeout = setTimeout(() => {
      if (!authStarted) ws.close(WS_CLOSE.authTimeout, 'auth timeout');
    }, AUTH_TIMEOUT_MS);

    async function authenticate(token: string, protocolVersion: number): Promise<void> {
      if (protocolVersion < MIN_PROTOCOL_VERSION) {
        return reject('update_required', '앱 업데이트가 필요합니다', WS_CLOSE.updateRequired);
      }
      const user = await findUserBySessionToken(db, token);
      if (!user) return reject('unauthorized', BLOCK_MESSAGE.unauthorized, WS_CLOSE.unauthorized);
      if (overLimit('user', user.id) > 0) return ws.close(1013, 'rate limited'); // 앱은 잠시 뒤 다시 연결
      if (user.status !== 'active') return reject(user.status, BLOCK_MESSAGE[user.status], WS_CLOSE.accountBlocked);
      await touchLastSeen(db, user.id);
      await engine.connect(user, conn, () => ws.readyState === ws.OPEN);
      if (ws.readyState === ws.OPEN) userId = user.id;
    }

    ws.on('message', (buf) => {
      if (ws.readyState !== ws.OPEN) return; // 닫는 중에 밀려온 메시지
      if (messages.take('') > 0) return ws.close(1008, 'rate limited');
      const msg = parseClientMessage(buf.toString());
      if (!msg) return conn.send(encodeServer('error', { code: 'bad_message', message: '형식이 맞지 않는 메시지' }));
      if (msg.type === 'auth') {
        if (authStarted) return;
        authStarted = true;
        clearTimeout(authTimeout);
        authenticate(msg.data.token, msg.data.protocolVersion).catch((e: unknown) => {
          logError('WebSocket 인증', e);
          reject('server_error', '서버 오류', 1011); // 앱은 간격을 늘려 가며 다시 연결
        });
      } else if (userId === null) {
        conn.send(encodeServer('error', { code: 'bad_message', message: 'auth 먼저' }));
      } else if (msg.type === 'answer') engine.answer(userId, msg.data, conn);
      else engine.pong(userId, msg.data.id);
    });

    // 응답 없는 연결 정리 (폰이 꺼지거나 통신이 끊겨 close가 오지 않는 경우)
    let alive = true;
    ws.on('pong', () => (alive = true));
    const heartbeat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, HEARTBEAT_MS);

    ws.on('error', (e) => logError('WebSocket', e));
    ws.on('close', () => {
      clearTimeout(authTimeout);
      clearInterval(heartbeat);
      if (userId) engine.disconnect(userId, conn);
    });
  }

  server.on('close', () => wss.close());
  return server;
}
