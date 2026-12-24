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
pnpm questions reports                    # 신고됐거나 출제가 멈춘 문제 처리
pnpm questions math 50                    # 암산 자동 생성 (바로 승인)
pnpm questions count                      # 카테고리별 개수
pnpm questions plan                       # 새 문제를 오늘부터 내도록 출제 계획을 다시 만듦
```

## 하루 배치 (`src/daily.ts`)
밤 11시 50분(지표는 0시 5분)과 서버를 켤 때 실행. 여러 번 실행해도 안전
- **출제 계획:** 다음 날 2,880회차의 문제를 미리 정함. 새로 승인한 문제는 다음 날부터 나옴 (바로 내려면 `pnpm questions plan`)
  - 상식 80% · 넌센스 10% · 암산 10%. 상식이 모자라면 넌센스·암산을 각각 20%까지 늘리고, 그래도 모자라면 상식을 반복
  - 문제가 충분하면 24시간 안에 다시 나오지 않음. 모자라 반복할 때는 10분 이상 간격을 둠 (전체 문제가 20개 안팎보다 적으면 더 짧아질 수 있음)
- **난이도 조정·출제 중지:** 응답 30명 이상인 문제만. 정답률 95% 이상·10% 미만은 멈추고 사람이 확인
- **탈퇴자 파기:** 신청 후 7일이 지나면 사용자 삭제, 답안은 익명화
- **지표 집계:** 어제까지 빠진 날을 채움. 인원 수만 저장하므로 탈퇴자를 파기해도 남음

## 문제 신고
앱 결과 화면에서 신고 → `POST /reports`. 한 사람이 같은 문제를 여러 번 신고해도 1건이고, 3건이 쌓이면 출제를 멈춤 (이미 준비된 바로 다음 회차에는 나올 수 있음)

관리 웹의 신고·출제 중지 탭이나 `pnpm questions reports`로 확인. 검수로 보내기는 관리 웹, 정답만 바로 고치기와 점수를 그대로 두는 삭제는 터미널에서만 됨. 정답률 때문에 멈춘 문제도 함께 나옴
- **틀린 문제·정답 고치기·검수로 보내기:** 오늘(한국 시간) 그 문제로 얻은 점수를 취소. 콤보와 어제까지의 랭킹은 그대로
- 처리가 끝나면 신고한 사람 정보를 지움

## 지표
```bash
pnpm stats                               # 최근 14일, 연령대·유입 경로, 주차별 값
pnpm users operator 닉네임 on            # 운영자 지정 (랭킹과 지표에서 빠짐)
```
- 정의는 기획안 2.2. 답을 낸 사람만 세고, 이미 집계한 날은 다시 계산하지 않음 → **개발자 계정은 비공개 테스트 전에 운영자로 지정할 것**
- 출시하면 `.env`에 `LAUNCH_DATE`를 넣음. 주차별 값이 나오고 출시 전 기록은 빠짐
- 유입 경로는 스토어 링크의 `utm_source`로 나눔. 홍보하는 커뮤니티마다 다르게 붙일 것

## 제재와 공지
관리 웹(`pnpm admin`)의 사용자 탭, 공지 탭에서도 됨
```bash
pnpm users suspects                      # 최근 7일 동안 의심 표시가 있는 사용자
pnpm users show 닉네임                   # 상태, 최근 기록, 제재 이력
pnpm users nickname 닉네임 "사유"        # 임시 닉네임으로 바꿈
pnpm users warn 닉네임 "사유"            # 1차: 경고 + 오늘 점수 취소
pnpm users suspend 닉네임 7 "사유"       # 2차 7일, 3차 30일 정지 + 오늘 점수 취소
pnpm users cancel 닉네임                 # 가장 최근 경고·정지 취소 (점수도 돌아옴)
pnpm notices add "제목" "내용"           # 공지. list로 보고 delete 번호로 내림
```
- 사유는 그 사용자의 알림 화면에 그대로 보임. 의심 표시만으로 제재하지 말고 기록을 확인할 것 (기획안 8.3)
- 게임 중인 사용자에게는 다음 문제 전에 적용. 정지는 기간이 끝난 뒤 처음 접속할 때 풀림
- 닉네임 때문에 경고할 때처럼 점수를 그대로 두려면 `--keep-scores`

## 요청 횟수 제한
넘으면 429와 기다릴 시간을 답함. 메모리에서 세므로 재시작하면 0부터

| 대상 | 제한 |
|---|---|
| IP 전체 | 1분 600회 (통신사·학교는 여러 명이 IP 하나를 씀) |
| IP 로그인 | 1분 30회 |
| 사용자 전체 | 1분 120회 |
| 닉네임 정하기·변경, 문제 신고 | 각각 10분 10회 |
| 게임 메시지 | 연결마다 10초 20개. 넘으면 연결을 닫음 |

**HTTPS 프록시 뒤에 배포할 때는 `TRUST_PROXY=true`가 필요.** 빠뜨리면 모든 사용자를 IP 하나로 세어 함께 막힘 (서버 로그에 주의가 나옴)

## 구조
| 파일 | 내용 |
|---|---|
| `src/index.ts` | 시작·종료 |
| `src/app.ts` | REST, WebSocket 연결과 인증 |
| `src/admin.ts` | 관리 웹용 API (`pnpm admin`으로 따로 실행) |
| `src/rate-limit.ts` | 요청 횟수 제한 (수치는 `RATE_LIMITS`) |
| `src/nickname.ts` | 닉네임 금칙어 목록과 검사 |
| `src/engine.ts` | 30초 회차: 문제 공개 → 마감·채점 → 결과 저장 → 대기 |
| `src/daily.ts` | 하루 배치: 출제 계획, 난이도 조정, 탈퇴자 파기, 지표 집계 |
| `src/users.ts`, `src/notices.ts` | 제재·공지 명령 |
| `src/stats.ts` | 지표 보기 명령 |
| `src/seed.ts` | 개발용 예시 문제 |
| `src/questions.ts` | 문제 등록·검수·신고 처리·암산 생성 명령 |

- 메모리에는 진행 중인 회차와 콤보·이탈 연속 횟수만 있고, DB에서 복구할 수 있음. 점수·랭킹은 DB에서 계산
- DB 읽기·쓰기는 `packages/db` (`rounds.ts`, `rankings.ts`, `users.ts`)

## 아직 없는 것
- Play 게임즈 로그인 (`POST /auth/play-games`는 501), 4차 제재(계정 삭제·재가입 제한), 관리 웹의 로그인·제재 화면
