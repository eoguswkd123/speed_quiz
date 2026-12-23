/** REST + WebSocket 연결·인증. 게임 진행은 engine.ts */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import {
  NicknameTakenError,
  cancelWithdrawal,
  changeNickname,
  createSession,
  findOrCreateDevUser,
  findUserBySessionToken,
  getRanking,
  listNotices,
  reportQuestion,
  requestWithdrawal,
  setProfile,
  touchLastSeen,
  type Db,
  type User,
} from '@speed-quiz/db';
import {
  DevAuthRequestSchema,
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

import type { Connection, RoundEngine } from './engine';
import { logError } from './log';
import { nicknameProblem } from './nickname';

export interface AppOptions {
  /** POST /auth/dev 허용 (개발·테스트만) */
  allowDevLogin: boolean;
}

const MAX_BODY_BYTES = 10_000;
const MAX_WS_MESSAGE_BYTES = 4_000;
const AUTH_TIMEOUT_MS = 5_000;
const HEARTBEAT_MS = 30_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const toMe = (u: User): Me => ({ id: u.id, nickname: u.nickname, onboarded: u.nickname !== null, status: u.status });

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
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
  async function handle(req: IncomingMessage): Promise<unknown> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const route = `${req.method} ${url.pathname}`;

    if (route === 'GET /health') return { ok: true };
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

    if (route === 'GET /me') return toMe(user);
    if (route === 'PUT /me/profile') {
      const body = ProfileRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new HttpError(400, 'bad_request', NICKNAME_RULE);
      if (body.data.ageBand === 'under14') throw new HttpError(403, 'under14', '만 14세 미만은 이용할 수 없어요');
      const { nickname, ageBand } = body.data;
      return saveNickname(nickname, () => setProfile(db, user.id, nickname, ageBand));
    }
    if (route === 'PUT /me/nickname') {
      // 처음 설정(연령대·약관 동의)을 건너뛰고 닉네임만 정할 수 없게 함
      if (user.status !== 'active' || user.nickname === null) throw new HttpError(403, 'forbidden', '지금은 닉네임을 바꿀 수 없어요');
      const body = NicknameRequestSchema.safeParse(await readBody(req));
      if (!body.success) throw new HttpError(400, 'bad_request', NICKNAME_RULE);
      return saveNickname(body.data.nickname, () => changeNickname(db, user.id, body.data.nickname));
    }
    if (route === 'POST /me/withdraw') {
      const updated = await requestWithdrawal(db, user.id);
      engine.kick(user.id, 'withdrawal_pending', '탈퇴 유예 중');
      return toMe(updated);
    }
    if (route === 'POST /me/withdraw-cancel') return toMe(await cancelWithdrawal(db, user.id));

    // 정지된 계정도 사유와 기간을 볼 수 있어야 함
    if (route === 'GET /notices') return { items: await listNotices(db, user.id) };
    if (route === 'POST /reports') {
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
        if (e instanceof HttpError) return reply(res, e.status, { error: e.code, message: e.message });
        // 내부 오류 내용은 로그에만 남기고 밖으로 보내지 않음
        logError(`${req.method} ${req.url}`, e);
        reply(res, 500, { error: 'server_error', message: '서버 오류가 났어요. 잠시 후 다시 시도해 주세요' });
      },
    );
  });

  const wss = new WebSocketServer({ server, path: WS_PATH, maxPayload: MAX_WS_MESSAGE_BYTES });
  wss.on('connection', (ws) => handleSocket(ws));

  function handleSocket(ws: WebSocket): void {
    const conn: Connection = {
      send: (raw) => {
        if (ws.readyState === ws.OPEN) ws.send(raw);
      },
      close: () => ws.close(1000),
    };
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
      if (!user) return reject('unauthorized', '로그인이 필요합니다', WS_CLOSE.unauthorized);
      if (user.status !== 'active') {
        const message = user.status === 'suspended' ? '이용이 정지된 계정' : '탈퇴 유예 중';
        return reject(user.status, message, WS_CLOSE.accountBlocked);
      }
      await touchLastSeen(db, user.id);
      await engine.connect(user, conn, () => ws.readyState === ws.OPEN);
      if (ws.readyState === ws.OPEN) userId = user.id;
    }

    ws.on('message', (buf) => {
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
