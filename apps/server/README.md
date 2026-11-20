# apps/server — 게임 서버 (다음 단계)

Node.js(TypeScript) + WebSocket + PostgreSQL. 기획안 9.2·9.3, `docs/아키텍처_설계.md` 기준.

- 메시지 형식은 `packages/protocol`을 그대로 사용
- 30초 회차 타이머·답안 처리의 출발점은 `apps/mock-server/src/round.ts`
