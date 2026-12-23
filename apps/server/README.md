# apps/server — 게임 서버

Node.js(TypeScript) + WebSocket + PostgreSQL. 기획안 9.2·9.3, `docs/아키텍처_설계.md` 기준.

## 실행
```bash
# 준비: packages/db의 로컬 DB와 마이그레이션 (docs/DB_표준.md), apps/server/.env (.env.example 복사)
pnpm --filter @speed-quiz/server seed   # 개발용 예시 문제 넣기 (여러 번 실행해도 중복 안 됨)
pnpm game                               # :8787 — mock-server와 같은 포트라 둘 중 하나만 실행
```
앱은 바꿀 것 없이 `pnpm mobile`로 접속. 한 회차 자동 확인: `pnpm --filter @speed-quiz/mock-server smoke`

## 문제 등록
저장소 루트에서 실행. `apps/server/.env`의 DB에 들어감. 형식은 `docs/문제_등록_예시.json`, 설명은 아키텍처 부록 A.1
```bash
pnpm questions import 문제.json --check   # 검사만
pnpm questions import 문제.json           # 검수 대기로 등록 (승인 전에는 출제되지 않음)
pnpm questions review                     # 하나씩 보고 승인·탈락
pnpm questions math 50                    # 암산 자동 생성 (바로 승인)
pnpm questions count                      # 카테고리별 개수
```
- 출제할 때 주제 비율을 맞추는 기능은 아직 없음 → 암산을 많이 넣으면 암산만 자주 나옴

## 구조
| 파일 | 내용 |
|---|---|
| `src/index.ts` | 시작·종료 |
| `src/app.ts` | REST, WebSocket 연결과 인증 |
| `src/engine.ts` | 30초 회차: 문제 공개 → 마감·채점 → 결과 저장 → 대기 |
| `src/seed.ts` | 개발용 예시 문제 |
| `src/questions.ts` | 문제 등록·검수·암산 생성 명령 |

- 메모리에는 진행 중인 회차와 콤보·이탈 연속 횟수만 있고, DB에서 복구할 수 있음. 점수·랭킹은 DB에서 계산
- DB 읽기·쓰기는 `packages/db` (`rounds.ts`, `rankings.ts`, `users.ts`)

## 아직 없는 것
- Play 게임즈 로그인 (`POST /auth/play-games`는 501), 자정 배치(하루치 출제 계획, 난이도 조정, 탈퇴 파기), 신고·제재·공지, 관리 API
- 이용 정지 자동 해제, 요청 횟수 제한 (배포 전에 필요)
