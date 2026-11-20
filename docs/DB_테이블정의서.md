# DB 테이블 정의서

> **자동 생성 문서 — 직접 수정하지 마세요.** `pnpm --filter @speed-quiz/db db:docs`로 다시 만듭니다.
> 구조·논리명은 실제 DB(마이그레이션 적용 결과), 설명은 `packages/db/prisma/schema/*.prisma`의 `///` 주석에서 가져옵니다.
> 규칙은 [DB_표준.md](DB_표준.md)

## 목차
| 테이블 | 논리명 | 설명 |
|---|---|---|
| [sessions](#sessions) | 로그인세션 | 로그인 1회당 1행. 토큰 원문은 저장하지 않고 sha256 해시만 저장 (9.6). 사용자 삭제 시 함께 삭제 |
| [users](#users) | 사용자 | 앱 이용자 1명당 1행. 탈퇴 신청 7일 후 행 자체를 삭제(파기), 답안은 익명화 (소프트 삭제 금지, 5.2) |

## sessions
**로그인세션** — 로그인 1회당 1행. 토큰 원문은 저장하지 않고 sha256 해시만 저장 (9.6). 사용자 삭제 시 함께 삭제

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `token_hash` | 토큰해시 | text | N |  | PK | 로그인 토큰의 sha256 해시. 원문은 앱(SecureStore)에만 있음 |
| 2 | `user_id` | 사용자ID | uuid | N |  | IDX, FK→users.id | users.id |
| 3 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 로그인한 시각 |
| 4 | `expires_at` | 만료일시 | timestamptz(3) | N |  |  | 발급 후 90일. 지나면 다시 로그인 필요 |

| 구분 | 이름 | 정의 |
|---|---|---|
| 외래 키 | `sessions_user_id_fkey` | FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE |

## users
**사용자** — 앱 이용자 1명당 1행. 탈퇴 신청 7일 후 행 자체를 삭제(파기), 답안은 익명화 (소프트 삭제 금지, 5.2)

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `id` | 사용자ID | uuid | N | uuidv7() | PK | DB가 생성하는 시간순 UUID(uuidv7). 다른 테이블은 이 값으로 사용자를 가리킴 |
| 2 | `player_id` | 플레이어ID | text | Y |  | UK | [개인정보] Google Play 게임즈 플레이어 ID. 서버가 Google에 확인한 값만 저장. 개발용 로그인은 null |
| 3 | `dev_device` | 개발기기명 | text | Y |  |  | 개발용 로그인의 기기 이름 (개발 환경 전용, 실제 사용자는 null) |
| 4 | `nickname` | 닉네임 | text | Y |  | UK | [개인정보·공개] 랭킹에 공개되는 유일한 정보 (1.3). 처음 설정 전 null. 앱에서 정규화(공백 제거·NFC) 후 저장 |
| 5 | `age_band` | 연령대 | age_band | Y |  |  | [개인정보] 공개하지 않음. 만 14세 미만 차단과 타깃 분석용 (3.3) |
| 6 | `install_referrer` | 유입경로 | text | Y |  |  | [개인정보] 어느 홍보 링크로 설치했는지 (9.4) |
| 7 | `status` | 상태 | user_status | N | 'active'::user_status |  | 정상 / 탈퇴 유예 / 이용 정지. 탈퇴 유예·정지 중에는 랭킹에서 제외 (8.2) |
| 8 | `withdrawal_requested_at` | 탈퇴신청일시 | timestamptz(3) | Y |  |  | 이 시각 + 7일이 지나면 파기 배치가 행을 삭제. 탈퇴 취소 시 null |
| 9 | `suspended_until` | 정지해제일시 | timestamptz(3) | Y |  |  | 이용 정지가 풀리는 시각 (8.3). 정지 아니면 null |
| 10 | `is_operator` | 운영자여부 | boolean | N | false |  | true면 랭킹·지표에서 제외 (문제 정답을 모두 알기 때문, 8.2·9.4) |
| 11 | `last_seen_at` | 최종접속일시 | timestamptz(3) | Y |  |  | 마지막으로 게임 서버에 접속한 시각 |
| 12 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 처음 로그인(가입)한 시각 |
| 13 | `updated_at` | 수정일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 생성 시 현재 시각, 수정 시 DB 트리거(set_updated_at)가 자동 갱신. SQL로 직접 수정해도 적용 |

| 구분 | 이름 | 정의 |
|---|---|---|
| CHECK | `users_identity_check` | CHECK (((player_id IS NOT NULL) OR (dev_device IS NOT NULL))) |
| CHECK | `users_nickname_check` | CHECK (((nickname IS NULL) OR (((char_length(nickname) >= 2) AND (char_length(nickname) <= 10)) AND (nickname = btrim(nickname))))) |
| 트리거 | `users_set_updated_at` | CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION set_updated_at() |

## enum 타입 (값 목록)
| 타입 | 논리명 | 값 | 값 설명 |
|---|---|---|---|
| `age_band` | 연령대 | `under14` | 만 14세 미만 — 이용 불가 (처음 설정에서 차단) |
|  |  | `14to18` | 만 14~18세 — 이용 가능, 주 타깃 아님 |
|  |  | `19to29` | 만 19~29세 |
|  |  | `30to39` | 만 30~39세 |
|  |  | `40plus` | 만 40세 이상 |
| `user_status` | 사용자상태 | `active` | 정상 |
|  |  | `withdrawal_pending` | 탈퇴 유예 — 신청 후 7일, 앱에서 취소 버튼을 눌러야만 철회 (기획안 5.2) |
|  |  | `suspended` | 이용 정지 — suspended_until까지 (기획안 8.3) |
