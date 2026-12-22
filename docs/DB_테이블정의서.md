# DB 테이블 정의서

> **자동 생성 문서 — 직접 수정하지 마세요.** `pnpm --filter @speed-quiz/db db:docs`로 다시 만듭니다.
> 구조·논리명은 실제 DB(마이그레이션 적용 결과), 설명은 `packages/db/prisma/schema/*.prisma`의 `///` 주석에서 가져옵니다.
> 규칙은 [DB_표준.md](DB_표준.md)

## 목차
| 테이블 | 논리명 | 설명 |
|---|---|---|
| [question_categories](#question_categories) | 문제카테고리 | 문제 주제 목록. 지우지 않고 is_active로 끔 (부록 A.2) |
| [questions](#questions) | 문제 | 문제 1개당 1행. AI 생성 → 1인 검수 → 승인되면 출제 대상 (기획안 8.5) |
| [sessions](#sessions) | 로그인세션 | 로그인 1회당 1행. 토큰 원문은 저장하지 않고 sha256 해시만 저장 (9.6). 사용자 삭제 시 함께 삭제 |
| [users](#users) | 사용자 | 앱 이용자 1명당 1행. 탈퇴 신청 7일 후 행 자체를 삭제(파기), 답안은 익명화 (소프트 삭제 금지, 5.2) |

## question_categories
**문제카테고리** — 문제 주제 목록. 지우지 않고 is_active로 끔 (부록 A.2)

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `code` | 카테고리코드 | text | N |  | PK | 영문 소문자 코드. AI 등록 JSON의 category 값과 같음. 한 번 정하면 바꾸지 않음 |
| 2 | `name` | 카테고리명 | text | N |  | UK | 화면·관리 웹 표시 이름 |
| 3 | `category_group` | 카테고리그룹 | category_group | N |  |  | 상식 / 넌센스 / 계산 (출제 비율 계산용) |
| 4 | `is_auto_generated` | 자동생성여부 | boolean | N | false |  | true면 프로그램이 문제를 만들어 문제별 검수 없이 승인 (속담은 원본 목록을 한 번 검수, 암산은 검수 불필요) |
| 5 | `is_active` | 사용여부 | boolean | N | true |  | false면 이 카테고리 문제는 출제 계획에서 빠짐 (문제·기록은 남음) |
| 6 | `sort_order` | 정렬순서 | integer | N | 0 |  | 관리 웹 목록 순서 |
| 7 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 생성일시 |
| 8 | `updated_at` | 수정일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 수정 시 트리거(set_updated_at)가 자동 갱신 |

| 구분 | 이름 | 정의 |
|---|---|---|
| CHECK | `question_categories_code_check` | CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text)) |
| CHECK | `question_categories_sort_order_check` | CHECK ((sort_order >= 0)) |
| 트리거 | `question_categories_set_updated_at` | CREATE TRIGGER question_categories_set_updated_at BEFORE UPDATE ON public.question_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at() |

## questions
**문제** — 문제 1개당 1행. AI 생성 → 1인 검수 → 승인되면 출제 대상 (기획안 8.5)

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `id` | 문제ID | uuid | N | uuidv7() | PK | DB가 생성하는 시간순 UUID(uuidv7) |
| 2 | `category_code` | 카테고리코드 | text | N |  | IDX, FK→question_categories.code | question_categories.code |
| 3 | `difficulty` | 난이도 | smallint | N |  |  | 1(아주 쉬움)~5(아주 어려움). 응답 30명 이상이면 매일 자정 배치가 정답률로 재조정 (90/70/50/30% 경계) |
| 4 | `ai_difficulty` | AI추정난이도 | smallint | N |  |  | AI가 처음 준 값 보존. 배치 조정 결과와 비교해 AI 지시문 개선에 사용 |
| 5 | `difficulty_adjusted_at` | 난이도조정일시 | timestamptz(3) | Y |  |  | 배치가 마지막으로 난이도를 바꾼 시각. 한 번도 안 바뀌었으면 null |
| 6 | `question_text` | 문제내용 | text | N |  | UK | 질문 (30자 이내는 등록할 때 검사, 비공개 테스트에서 조정) |
| 7 | `choice_1` | 보기1 | text | N |  | UK | 원래 순서로 저장, 출제할 때 회차마다 섞음 (10자 이내는 등록할 때 검사) |
| 8 | `choice_2` | 보기2 | text | N |  | UK | 보기2 |
| 9 | `choice_3` | 보기3 | text | N |  | UK | 보기3 |
| 10 | `choice_4` | 보기4 | text | N |  | UK | 보기4 |
| 11 | `answer_no` | 정답번호 | smallint | N |  |  | 1~4. 보기1~4 원래 순서 기준 |
| 12 | `explanation` | 풀이 | text | Y |  |  | 결과 화면에서 사용자에게 보여 줌. 넌센스는 말장난 설명 |
| 13 | `ai_reason` | AI근거 | text | Y |  |  | 왜 정답인지 AI가 적은 근거(확인 가능한 출처 형태). 검수자가 사실인지 확인. 사용자에게는 안 보임 |
| 14 | `import_batch` | 등록묶음 | text | Y |  |  | 관리 웹에서 업로드한 파일 이름 + 시각 (자동). AI 지시문별 탈락률·신고율 비교에 사용 |
| 15 | `review_status` | 검수상태 | question_review_status | N | 'pending'::question_review_status | IDX | 대기 / 승인 / 탈락 |
| 16 | `reviewed_by` | 검수자 | uuid | Y |  |  | 검수한 운영자. 관리자 계정 테이블이 생기면 외래 키 연결. 자동 생성은 null |
| 17 | `reviewed_at` | 검수일시 | timestamptz(3) | Y |  |  | 승인·탈락한 시각 (자동 생성은 등록 시각) |
| 18 | `reject_reason` | 탈락사유 | text | Y |  |  | 검수에서 떨어진 이유 |
| 19 | `serve_status` | 출제상태 | question_serve_status | N | 'available'::question_serve_status | IDX | 출제 가능 / 출제 중지 / 삭제 |
| 20 | `pause_reason` | 중지사유 | text | Y |  |  | 신고 3건, 정답률 이상 등 |
| 21 | `served_count` | 출제횟수 | integer | N | 0 |  | 회차 결과 저장 때 같이 갱신 |
| 22 | `answer_count` | 응답수 | integer | N | 0 |  | 답을 낸 사람 수 누적 (무효·이탈 무효 제외). 난이도 재조정은 30 이상부터 |
| 23 | `correct_count` | 정답수 | integer | N | 0 |  | 정답률 = 정답수 ÷ 응답수 |
| 24 | `fastest_correct_ms` | 최단정답시간 | integer | Y |  |  | 지금까지 가장 빠른 정답의 답안 시간(ms). 매크로 의심 판단에도 사용 (8.3) |
| 25 | `correct_ms_sum` | 정답시간합계 | bigint | N | 0 |  | 정답자 답안 시간(ms) 누적. 평균 정답 시간 = 정답시간합계 ÷ 정답수 |
| 26 | `last_served_at` | 최종출제일시 | timestamptz(3) | Y |  | IDX | 24시간 안 재출제 금지, 오래 안 나온 순 출제에 사용 |
| 27 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 등록한 시각 |
| 28 | `updated_at` | 수정일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 수정 시 트리거(set_updated_at)가 자동 갱신 |

| 구분 | 이름 | 정의 |
|---|---|---|
| 외래 키 | `questions_category_code_fkey` | FOREIGN KEY (category_code) REFERENCES question_categories(code) ON UPDATE RESTRICT ON DELETE RESTRICT |
| CHECK | `questions_answer_no_check` | CHECK (((answer_no >= 1) AND (answer_no <= 4))) |
| CHECK | `questions_choices_distinct_check` | CHECK (((choice_1 <> choice_2) AND (choice_1 <> choice_3) AND (choice_1 <> choice_4) AND (choice_2 <> choice_3) AND (choice_2 <> choice_4) AND (choice_3 <> choice_4))) |
| CHECK | `questions_difficulty_check` | CHECK ((((difficulty >= 1) AND (difficulty <= 5)) AND ((ai_difficulty >= 1) AND (ai_difficulty <= 5)))) |
| CHECK | `questions_review_check` | CHECK ((((review_status <> 'approved'::question_review_status) OR (reviewed_at IS NOT NULL)) AND ((review_status <> 'rejected'::question_review_status) OR (reject_reason IS NOT NULL)))) |
| CHECK | `questions_stats_check` | CHECK (((served_count >= 0) AND (answer_count >= 0) AND (correct_count >= 0) AND (correct_count <= answer_count) AND (correct_ms_sum >= 0) AND ((fastest_correct_ms IS NULL) OR (fastest_correct_ms >= 0)))) |
| CHECK | `questions_text_check` | CHECK (((btrim(question_text) <> ''::text) AND (btrim(choice_1) <> ''::text) AND (btrim(choice_2) <> ''::text) AND (btrim(choice_3) <> ''::text) AND (btrim(choice_4) <> ''::text))) |
| 트리거 | `questions_set_updated_at` | CREATE TRIGGER questions_set_updated_at BEFORE UPDATE ON public.questions FOR EACH ROW EXECUTE FUNCTION set_updated_at() |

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
| CHECK | `users_withdrawal_check` | CHECK (((status <> 'withdrawal_pending'::user_status) OR (withdrawal_requested_at IS NOT NULL))) |
| 트리거 | `users_set_updated_at` | CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION set_updated_at() |

## enum 타입 (값 목록)
| 타입 | 논리명 | 값 | 값 설명 |
|---|---|---|---|
| `age_band` | 연령대 | `under14` | 만 14세 미만 — 이용 불가 (처음 설정에서 차단) |
|  |  | `14to18` | 만 14~18세 — 이용 가능, 주 타깃 아님 |
|  |  | `19to39` | 만 19~39세 — 주 타깃 (기획안 3.1) |
|  |  | `40plus` | 만 40세 이상 |
| `category_group` | 카테고리그룹 | `general` | 상식 — 전체의 80% 이상 (맞춤법·속담·초성 포함) |
|  |  | `nonsense` | 넌센스 — 전체의 20% 이내 |
|  |  | `calculation` | 계산 — 암산 (프로그램 생성) |
| `question_review_status` | 검수상태 | `pending` | 검수 대기 — 등록 직후 |
|  |  | `approved` | 승인 — 출제 대상. 자동 생성 카테고리는 등록 즉시 승인 |
|  |  | `rejected` | 탈락 — 지우지 않고 남김 (AI가 같은 문제를 다시 만들면 알아보기 위해) |
| `question_serve_status` | 출제상태 | `available` | 출제 가능 |
|  |  | `paused` | 출제 중지 — 신고 3건, 정답률 95% 이상 또는 10% 미만 → 확인 후 available 또는 deleted |
|  |  | `deleted` | 삭제 — 출제 기록(회차·답안)이 연결돼 있어 행은 남기고 표시만 (소프트 삭제) |
| `user_status` | 사용자상태 | `active` | 정상 |
|  |  | `withdrawal_pending` | 탈퇴 유예 — 신청 후 7일, 앱에서 취소 버튼을 눌러야만 철회 (기획안 5.2) |
|  |  | `suspended` | 이용 정지 — suspended_until까지 (기획안 8.3) |
