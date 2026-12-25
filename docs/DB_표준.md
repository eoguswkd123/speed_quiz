# DB 표준

> 대상: PostgreSQL 18 + Prisma 7 (`packages/db`). 두 사람이 테이블을 추가·변경할 때 지키는 기준
> 테이블 목록·칼럼 상세는 자동 생성 문서 [DB_테이블정의서.md](DB_테이블정의서.md)

## 1. 환경과 계정

| 환경 | 위치 | DB | 계정 |
|---|---|---|---|
| local | 각자 PC | `speed_quiz_local` (개발), `speed_quiz_test` (테스트, 매번 비워짐) | `speed_quiz_user` |
| stg | 클라우드 공통 (운영 리허설, 서버 구축 단계에 필요할 때만 켬) | `speed_quiz_stg` | `speed_quiz_stg_owner`, `speed_quiz_stg_app` |
| prod | 클라우드 운영 | `speed_quiz_prod` | 아래 1.2 |

- 이름 규칙: DB는 `speed_quiz_<환경>`, 계정은 `speed_quiz_<환경>_<용도>`. **계정은 항상 용도(`_user` / `_owner` / `_app` / `_readonly` / `_admin`)로 끝나** DB 이름과 구분됨
- 공통 개발 서버(dev)는 두지 않음 — 2인 팀은 git + 각자 local로 충분
- 앱(게임 서버)은 `postgres` 슈퍼유저를 **절대 쓰지 않음**

### 1.1 local
- 계정 하나(`speed_quiz_user`)가 개발·테스트 DB를 모두 소유 (구조 변경 + 데이터, `CREATEDB`는 Prisma 마이그레이션 검사용 임시 DB에 필요)
- **비밀번호 = 계정 이름 (`speed_quiz_user`)으로 팀 공통 고정.** 이 PC에서만 접속 가능(`pg_hba` 127.0.0.1)하므로 허용. `packages/db/.env.example`을 `.env`로 복사만 하면 됨
- ⚠️ **stg·prod에는 이 방식을 절대 쓰지 않음**
- 준비 SQL (`postgres`로 접속해 1회)
  ```sql
  CREATE ROLE speed_quiz_user LOGIN PASSWORD 'speed_quiz_user' CREATEDB;
  CREATE DATABASE speed_quiz_local OWNER speed_quiz_user;
  CREATE DATABASE speed_quiz_test  OWNER speed_quiz_user;
  ```

### 1.2 prod (서버 구축 단계에 적용)
| 계정 | 로그인 | 권한 | 누가 |
|---|---|---|---|
| `speed_quiz_prod_owner` | O | 테이블 소유·구조 변경 | 배포 때 `prisma migrate deploy`만 |
| `speed_quiz_prod_app` | O | 데이터 읽기·쓰기(DML)만, 구조 변경 불가 | 게임 서버 |
| `speed_quiz_prod_readonly` | X (그룹) | 조회만 | 사람 |
| `speed_quiz_prod_admin` | X (그룹) | 긴급 데이터 수정 | 사람 |
| `p_<영문아이디>` | O | 위 그룹에 가입 | 사람 1명당 1개 (이니셜은 겹칠 수 있어 쓰지 않음) |

```sql
REVOKE ALL ON DATABASE speed_quiz_prod FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE speed_quiz_prod TO speed_quiz_prod_app, speed_quiz_prod_readonly, speed_quiz_prod_admin;
GRANT USAGE ON SCHEMA public TO speed_quiz_prod_app, speed_quiz_prod_readonly, speed_quiz_prod_admin;
-- 앞으로 생길 테이블에도 자동 적용 (빠뜨리기 쉬움)
ALTER DEFAULT PRIVILEGES FOR ROLE speed_quiz_prod_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO speed_quiz_prod_app, speed_quiz_prod_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE speed_quiz_prod_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO speed_quiz_prod_app;
ALTER DEFAULT PRIVILEGES FOR ROLE speed_quiz_prod_owner IN SCHEMA public
  GRANT SELECT ON TABLES TO speed_quiz_prod_readonly;
-- 안전장치
ALTER ROLE speed_quiz_prod_app SET statement_timeout = '5s';
ALTER ROLE speed_quiz_prod_app SET idle_in_transaction_session_timeout = '10s';
ALTER ROLE speed_quiz_prod_app CONNECTION LIMIT 20;
ALTER ROLE speed_quiz_prod_readonly SET default_transaction_read_only = on;
ALTER ROLE speed_quiz_prod_readonly SET log_statement = 'all';  -- 사람의 직접 조회 기록 (기획안 9.5)
-- 사람 추가/제거
CREATE ROLE p_dhlim LOGIN PASSWORD '...';  GRANT speed_quiz_prod_readonly TO p_dhlim;
DROP ROLE p_dhlim;
```
- 비밀번호 32자 이상 무작위, 클라우드 비밀 저장소·서버 환경 변수에만 (git 금지)
- 접속: 게임 서버 IP만 허용(`pg_hba`·방화벽), **TLS 필수**(`sslmode=require` 이상), 외부 인터넷 차단 (기획안 9.6)
- stg는 prod와 같은 권한 구조(owner·app)로 리허설, 개인 계정은 두지 않음

## 2. 스키마 설계 규칙

| 항목 | 규칙 | 예 |
|---|---|---|
| 스키마(이름공간) | `public` 하나 | — |
| 테이블 | snake_case **복수형** | `users`, `sessions` |
| 칼럼 | snake_case. 코드는 camelCase (`@map`) | `created_at` ↔ `createdAt` |
| 기본 키 | `id` uuid, **DB가 생성** `@default(dbgenerated("uuidv7()"))` (시간순) | — |
| 기본 키 (참조 테이블 예외) | 관리 웹에서 켜고 끄는 목록은 **의미 있는 `code`를 PK**로 + 형식 CHECK `^[a-z][a-z0-9_]*$`. 코드는 한 번 정하면 바꾸지 않고 표시 이름(`name`)만 고침 | `question_categories.code = 'geography'` |
| 참조 데이터 | 모든 환경에 필요한 기본 목록은 **마이그레이션에 INSERT**로 넣음 (시드 스크립트 아님). 테스트는 이 테이블을 비우지 않음 (`src/test/db.ts`의 `REFERENCE_TABLES`) | 카테고리 9개 |
| 외래 키 | `<참조 테이블 단수>_id` | `user_id` |
| 시각 | `timestamptz(3)`. 저장은 UTC, KST 변환은 코드에서 | — |
| 필수 칼럼 | 모든 테이블 `created_at`, 수정되는 테이블 `updated_at` | — |
| 불리언 | `is_` / `has_` + 기본값 | `is_operator` |
| 금액 (도입 시) | 원 단위 정수. 실수(float) 금지. 누적값이 아니라 건별 기록 테이블 | — |
| 제약·색인 이름 | PostgreSQL 기본 규칙 (Prisma 자동) | `users_pkey`, `sessions_user_id_fkey` |

### 2.1 `updated_at`
- `@default(now()) @updatedAt` + **트리거** `<테이블>_set_updated_at` (공용 함수 `set_updated_at()`)
- 새 테이블에 `updated_at`이 있으면 마이그레이션에 트리거 한 줄 추가
  ```sql
  CREATE TRIGGER "questions_set_updated_at" BEFORE UPDATE ON "questions"
    FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();
  ```

### 2.2 값 목록(도메인) — 공통코드 테이블은 쓰지 않음
| 값의 성격 | 방식 |
|---|---|
| 고정 값, 코드가 값마다 다르게 동작 (상태·연령대·판정 등) | **PostgreSQL enum**. DB가 다른 값을 거부. 값 설명은 `.prisma`의 enum 값마다 `///` |
| 운영 중 관리 웹에서 추가·수정 (문제 카테고리 등) | **전용 참조 테이블** + 외래 키 (`code`, `name`, `sort_order`, `is_active`) |
- 화면 표시용 한글 이름은 `packages/protocol`에 한 번만 (`USER_STATUS_LABEL` 등)
- 범용 공통코드 테이블(code_group/code)은 외래 키 무결성·타입 안전성을 잃어 쓰지 않음

### 2.3 삭제 규칙
| 관계 | 규칙 | 예 |
|---|---|---|
| 부모에 딸린 것 | `onDelete: Cascade` | 사용자 → 세션 |
| 익명화 대상 | `onDelete: SetNull` | 사용자 → 답안의 `user_id` (기획안 5.2) |
| 이력이 참조하는 것 | `Restrict` + **소프트 삭제**(상태값) | 문제는 `serve_status = deleted` |
| 개인정보 | **진짜 삭제** (소프트 삭제 금지, "사용 여부 N"은 파기가 아님 — 기획안 5.2) | 탈퇴 7일 후 `users` 행 삭제 |

### 2.4 CHECK 제약
Prisma 문법으로 못 쓰므로 `migrate dev --create-only`로 SQL을 만든 뒤 직접 추가. 앱 검증이 있어도 DB가 마지막 방어선

## 3. 설명(주석) 규칙

| 위치 | 내용 | 예 |
|---|---|---|
| `.prisma`의 `///` (**설명의 원본**) | `논리명 — 설명` 한 줄. 개인정보면 `[개인정보]` 표시 | `/// 수정일시 — 생성 시 현재 시각, 수정 시 트리거가 갱신` |
| DB `COMMENT ON` | **짧은 논리명만** | `'수정일시'` |
| 마이그레이션 SQL | Prisma 생성본 + 직접 추가한 부분에 짧은 머리말. 칼럼 옆 주석은 달지 않음 (적용 후 수정 불가라 최신으로 못 고침) | — |
| 테이블 정의서 | 위 둘을 합쳐 **자동 생성** — 직접 수정 금지 | `docs/DB_테이블정의서.md` |

논리명 용어: 시각 `~일시`, 참/거짓 `~여부`, 식별자 `~ID`

## 4. 스키마 파일 구성
```
packages/db/prisma/
  schema/
    schema.prisma     설정만 (generator, datasource)
    users.prisma      사용자·세션
    questions.prisma  문제카테고리·문제 (문제 은행 — 관리 웹이 주로 씀)
    rounds.prisma     회차·답안 (게임 서버가 계속 씀)
    moderation.prisma 문제 신고·제재·공지·문의
    metrics.prisma    지표 집계
  migrations/         자동 생성 SQL (커밋)
```
테이블 묶음별로 파일을 나눔. 고칠 묶음의 파일만 열면 됨

## 5. 변경 절차
1. `prisma/schema/*.prisma` 수정 (설명 `///` 같이)
2. `pnpm --filter @speed-quiz/db db:migrate --create-only --name <무엇을_바꿨나>` → 생성된 SQL 확인
3. 필요하면 SQL 끝에 직접 추가: CHECK, `updated_at` 트리거, `COMMENT ON`(논리명), 맨 위 머리말 1~2줄
4. `pnpm --filter @speed-quiz/db db:migrate` (로컬 적용) → `pnpm --filter @speed-quiz/db test`
5. `pnpm --filter @speed-quiz/db db:docs` (테이블 정의서 갱신)
6. 커밋 → **상대가 SQL 리뷰** → 머지
7. 상대는 `git pull` → `pnpm install` → `pnpm --filter @speed-quiz/db db:migrate`

### 금지
- pgAdmin·DBeaver·psql로 테이블 구조를 직접 변경
- 이미 적용된 마이그레이션 파일 수정 (잘못됐으면 새 마이그레이션으로)
- 운영에서 `migrate dev` / `migrate reset` (운영은 `migrate deploy`만)

### 운영 배포
- 적용 직전 백업, 새벽 4~5시 (기획안 9.3)
- 칼럼 삭제·이름 변경 같은 파괴적 변경은 2단계: ① 새 칼럼 추가 + 코드가 양쪽 사용 → ② 다음 배포에서 옛 칼럼 삭제
