# apps/server — 게임 서버

Node.js(TypeScript) + WebSocket + PostgreSQL. 기획안 9.2·9.3, `docs/아키텍처_설계.md` 기준.

## 실행
```bash
# 준비: packages/db의 로컬 DB와 마이그레이션 (docs/DB_표준.md), apps/server/.env (.env.example 복사)
pnpm --filter @speed-quiz/server seed   # 개발용 예시 문제 넣기 (여러 번 실행해도 중복 안 됨)
pnpm game                               # :8787 — mock-server와 같은 포트라 둘 중 하나만 실행
```
앱은 바꿀 것 없이 `pnpm mobile`로 접속. 한 회차 자동 확인: `pnpm --filter @speed-quiz/mock-server smoke`

## 구조
| 파일 | 내용 |
|---|---|
| `src/index.ts` | 시작·종료 |
| `src/app.ts` | REST, WebSocket 연결과 인증 |
| `src/engine.ts` | 30초 회차: 문제 공개 → 마감·채점 → 결과 저장 → 대기 |
| `src/seed.ts` | 개발용 예시 문제 |

- 메모리에는 진행 중인 회차와 콤보·이탈 연속 횟수만 있고, DB에서 복구할 수 있음. 점수·랭킹은 DB에서 계산
- DB 읽기·쓰기는 `packages/db` (`rounds.ts`, `rankings.ts`, `users.ts`)

## 아직 없는 것
- Play 게임즈 로그인 (`POST /auth/play-games`는 501), 자정 배치(하루치 출제 계획, 난이도 조정, 탈퇴 파기), 신고·제재·공지, 관리 API
- 이용 정지 자동 해제, 요청 횟수 제한 (배포 전에 필요)
