/**
 * 개발용 가짜 게임 서버. 실제 서버가 생기기 전에 앱의 화면·타이머·재연결을 검증하는 용도.
 * - REST: /auth/dev, /me, /me/profile, /me/under14, /me/nickname, /rankings/:type, /me/withdraw(-cancel), /reports, /inquiries, /notices
 * - WebSocket: /ws (packages/protocol 메시지)
 * 실행: pnpm mock  (PORT 기본 8787)
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';

import { WebSocketServer } from 'ws';
import {
  DevAuthRequestSchema,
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
} from '@speed-quiz/protocol';

import { RoundEngine, log } from './round';
import { createUser, deleteUser, findByToken, isNicknameTaken, rankingFor, toMe, type User } from './store';

const PORT = Number(process.env.PORT ?? 8787);
const engine = new RoundEngine();
const STARTED_AT = new Date().toISOString();

// ---------- REST ----------

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return undefined;
  }
}

function authUser(req: IncomingMessage): User | undefined {
  const h = req.headers.authorization ?? '';
  return h.startsWith('Bearer ') ? findByToken(h.slice(7)) : undefined;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const route = `${req.method} ${url.pathname}`;
  try {
    if (route === 'POST /auth/dev') {
      const body = DevAuthRequestSchema.safeParse(await readBody(req));
      if (!body.success) return json(res, 400, { error: 'bad_request', message: body.error.message });
      const user = createUser(body.data.deviceName, body.data.installReferrer);
      log(`dev login ${user.id.slice(0, 8)} (${body.data.deviceName}, referrer=${body.data.installReferrer})`);
      return json(res, 200, { token: user.token, me: toMe(user) });
    }

    const user = authUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized', message: '로그인이 필요합니다' });

    if (route === 'GET /me') return json(res, 200, toMe(user));

    if (route === 'PUT /me/profile') {
      const body = ProfileRequestSchema.safeParse(await readBody(req));
      if (!body.success) return json(res, 400, { error: 'bad_request', message: body.error.message });
      if (body.data.ageBand === 'under14') {
        return json(res, 403, { error: 'under14', message: '만 14세 미만은 이용할 수 없어요' });
      }
      if (isNicknameTaken(body.data.nickname, user.id)) {
        return json(res, 409, { error: 'nickname_taken', message: '이미 사용 중인 닉네임이에요' });
      }
      user.nickname = body.data.nickname;
      user.ageBand = body.data.ageBand;
      return json(res, 200, toMe(user));
    }

    if (route === 'POST /me/under14') {
      if (user.nickname !== null) return json(res, 403, { error: 'forbidden', message: '이미 이용 중인 계정이에요' });
      deleteUser(user);
      return json(res, 200, { ok: true });
    }

    // 금칙어 필터는 실제 서버(apps/server)에만 있음
    if (route === 'PUT /me/nickname') {
      const body = NicknameRequestSchema.safeParse(await readBody(req));
      if (!body.success) return json(res, 400, { error: 'bad_request', message: body.error.message });
      if (isNicknameTaken(body.data.nickname, user.id)) {
        return json(res, 409, { error: 'nickname_taken', message: '이미 사용 중인 닉네임이에요' });
      }
      user.nickname = body.data.nickname;
      return json(res, 200, toMe(user));
    }

    if (route === 'POST /me/withdraw') {
      user.status = 'withdrawal_pending';
      return json(res, 200, toMe(user));
    }
    if (route === 'POST /me/withdraw-cancel') {
      user.status = 'active';
      return json(res, 200, toMe(user));
    }

    if (route === 'GET /notices') {
      const items = [{ id: 'mock', kind: 'notice', title: '개발용 공지', body: '가짜 서버의 알림이에요.', createdAt: STARTED_AT }];
      return json(res, 200, { items });
    }
    if (route === 'POST /reports') {
      const body = ReportRequestSchema.safeParse(await readBody(req));
      if (!body.success) return json(res, 400, { error: 'bad_request', message: body.error.message });
      log(`문제 신고 ${body.data.roundId} (${body.data.reason})`);
      return json(res, 200, { ok: true });
    }

    if (route === 'POST /inquiries') {
      const body = InquiryRequestSchema.safeParse(await readBody(req));
      if (!body.success) return json(res, 400, { error: 'bad_request', message: body.error.message });
      log(`문의 ${body.data.body.length}자`);
      return json(res, 200, { ok: true });
    }

    const m = url.pathname.match(/^\/rankings\/(\w+)$/);
    if (req.method === 'GET' && m) {
      const type = RankingTypeSchema.safeParse(m[1]);
      if (!type.success) return json(res, 404, { error: 'not_found', message: 'unknown ranking' });
      const period = url.searchParams.get('period') === 'previous' ? 'previous' : 'current';
      return json(res, 200, rankingFor(type.data, period, user));
    }

    json(res, 404, { error: 'not_found', message: route });
  } catch (e) {
    console.error(e);
    json(res, 500, { error: 'server_error', message: String(e) });
  }
});

// ---------- WebSocket ----------

const wss = new WebSocketServer({ server, path: WS_PATH });

wss.on('connection', (ws) => {
  let user: User | undefined;
  const send = (raw: string) => ws.readyState === ws.OPEN && ws.send(raw);
  const authTimeout = setTimeout(() => !user && ws.close(WS_CLOSE.authTimeout, 'auth timeout'), 5_000);

  ws.on('message', (buf) => {
    const msg = parseClientMessage(buf.toString());
    if (!msg) return send(encodeServer('error', { code: 'bad_message', message: '형식이 맞지 않는 메시지' }));

    if (msg.type === 'auth') {
      if (msg.data.protocolVersion < MIN_PROTOCOL_VERSION) {
        send(encodeServer('error', { code: 'update_required', message: '앱 업데이트가 필요합니다' }));
        return ws.close(WS_CLOSE.updateRequired, 'update_required');
      }
      const u = findByToken(msg.data.token);
      if (!u) {
        send(encodeServer('error', { code: 'unauthorized', message: '로그인이 필요합니다' }));
        return ws.close(WS_CLOSE.unauthorized, 'unauthorized');
      }
      if (u.status === 'withdrawal_pending') {
        send(encodeServer('error', { code: 'withdrawal_pending', message: '탈퇴 유예 중' }));
        return ws.close(WS_CLOSE.accountBlocked, 'withdrawal_pending');
      }
      clearTimeout(authTimeout);
      user = u;
      engine.connect(u, send);
      return;
    }
    if (!user) return send(encodeServer('error', { code: 'unauthorized', message: 'auth 먼저' }));
    if (msg.type === 'answer') engine.answer(user, msg.data, send);
    else if (msg.type === 'pong') engine.pong(user, msg.data.id);
  });

  ws.on('close', () => {
    clearTimeout(authTimeout);
    if (user) engine.disconnect(user, send);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => n!.address);
  log(`mock-server listening on :${PORT}`);
  for (const ip of ips) log(`  폰에서 접속할 주소 후보: http://${ip}:${PORT}  (ws://${ip}:${PORT}${WS_PATH})`);
  engine.start();
});
