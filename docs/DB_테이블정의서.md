# DB 테이블 정의서

> **자동 생성 문서 — 직접 수정하지 마세요.** `pnpm --filter @speed-quiz/db db:docs`로 다시 만듭니다.
> 구조·논리명은 실제 DB(마이그레이션 적용 결과), 설명은 `packages/db/prisma/schema/*.prisma`의 `///` 주석에서 가져옵니다.
> 규칙은 [DB_표준.md](DB_표준.md)

## 목차
| 테이블 | 논리명 | 설명 |
|---|---|---|
| [answers](#answers) | 답안 | 한 사람이 한 회차에 낸 답 1행. 회차 마감 때 한꺼번에 저장. 점수는 저장하지 않음 (완료 회차의 정답 수 × 100) |
| [daily_metric_breakdowns](#daily_metric_breakdowns) | 일별지표분포 | 일별지표를 연령대·유입 경로별로 나눈 인원 수 |
| [daily_metrics](#daily_metrics) | 일별지표 | 하루(한국 시간) 1행. 다음 날 0시 5분 이후 배치가 저장 |
| [inquiries](#inquiries) | 문의 | 앱에서 보낸 문의 1건당 1행. 답변은 앱 알림 화면에서 본인에게 보임. 사용자를 파기하면 함께 삭제 (기획안 8.4) |
| [notices](#notices) | 공지 | 모든 사용자의 알림 화면에 보이는 글 (장애·종료 안내 등, 기획안 9.1). 내리려면 행을 삭제 |
| [question_categories](#question_categories) | 문제카테고리 | 문제 주제 목록. 지우지 않고 is_active로 끔 (부록 A.2) |
| [question_reports](#question_reports) | 문제신고 | 결과 화면에서 신고 1건당 1행. 한 사람이 같은 문제를 여러 번 신고해도 1건 (기획안 8.5) |
| [questions](#questions) | 문제 | 문제 1개당 1행. AI 생성 → 1인 검수 → 승인되면 출제 대상 (기획안 8.5) |
| [rounds](#rounds) | 회차 | 30초마다 1행. 게임 서버가 시작 직전에 문제를 랜덤으로 골라 예정 상태로 넣음 (기획안 8.5) |
| [sanctions](#sanctions) | 제재 | 1건당 1행. 사유는 앱 알림 화면에서 본인에게 보임. 사용자를 파기하면 함께 삭제 (기획안 8.3) |
| [sessions](#sessions) | 로그인세션 | 로그인 1회당 1행. 토큰 원문은 저장하지 않고 sha256 해시만 저장 (9.6). 사용자 삭제 시 함께 삭제 |
| [users](#users) | 사용자 | 앱 이용자 1명당 1행. 탈퇴 신청 7일 후 행 자체를 삭제(파기), 답안은 익명화 (소프트 삭제 금지, 5.2) |

## answers
**답안** — 한 사람이 한 회차에 낸 답 1행. 회차 마감 때 한꺼번에 저장. 점수는 저장하지 않음 (완료 회차의 정답 수 × 100)

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `id` | 답안ID | uuid | N | uuidv7() | PK | DB가 생성하는 시간순 UUID(uuidv7) |
| 2 | `round_id` | 회차ID | uuid | N |  | UK, FK→rounds.id | rounds.id |
| 3 | `user_id` | 사용자ID | uuid | Y |  | IDX, UK, FK→users.id | users.id. 탈퇴로 사용자가 파기되면 null (익명화, 기획안 5.2) |
| 4 | `status` | 답안판정 | answer_status | N |  |  | 정답 / 오답 / 검증 실패 / 이탈 무효 |
| 5 | `choice_no` | 고른보기 | smallint | Y |  |  | 1~4. 섞기 전 원래 번호. 이탈 무효면 null |
| 6 | `client_elapsed_ms` | 앱측정시간 | integer | Y |  |  | 문제가 화면에 뜬 뒤 누를 때까지(ms). 문제 순위·동점 처리 기준. 이탈 무효면 null |
| 7 | `server_elapsed_ms` | 서버경과시간 | integer | N |  |  | 문제를 보낸 뒤 답을 받을 때까지(ms). 앱측정시간 검증용 |
| 8 | `rtt_ms` | 왕복지연 | integer | Y |  |  | 대기 단계에서 잰 평소 통신 지연(ms). 아직 못 쟀으면 null |
| 9 | `has_left_app` | 이탈여부 | boolean | N | false |  | 문제가 떠 있는 동안 앱을 떠났거나 연결이 끊긴 뒤 낸 답 (아키텍처 2.4) |
| 10 | `is_suspicious` | 의심여부 | boolean | N | false |  | 시간 조작·매크로 의심. 표시만 하고 제재는 사람이 결정 (기획안 8.3) |
| 11 | `combo` | 콤보 | integer | N | 0 |  | 이 답까지의 연속 정답 수. 정답이 아니면 0 |
| 12 | `combo_ms_sum` | 콤보시간합 | integer | N | 0 |  | 그 콤보 동안의 앱측정시간 합(ms). 최고 콤보 랭킹 동점 처리용 (기획안 8.2) |
| 13 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP | IDX | 생성일시 |

| 구분 | 이름 | 정의 |
|---|---|---|
| 외래 키 | `answers_round_id_fkey` | FOREIGN KEY (round_id) REFERENCES rounds(id) ON UPDATE CASCADE ON DELETE RESTRICT |
| 외래 키 | `answers_user_id_fkey` | FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL |
| CHECK | `answers_away_void_check` | CHECK ( CASE     WHEN (status = 'away_void'::answer_status) THEN ((choice_no IS NULL) AND (client_elapsed_ms IS NULL) AND has_left_app)     ELSE ((choice_no IS NOT NULL) AND (client_elapsed_ms IS NOT NULL)) END) |
| CHECK | `answers_combo_check` | CHECK ( CASE     WHEN (status = 'correct'::answer_status) THEN ((combo >= 1) AND (combo_ms_sum >= client_elapsed_ms))     ELSE ((combo = 0) AND (combo_ms_sum = 0)) END) |
| CHECK | `answers_values_check` | CHECK ((((choice_no >= 1) AND (choice_no <= 4)) AND (client_elapsed_ms >= 0) AND (server_elapsed_ms >= 0) AND (rtt_ms >= 0))) |

## daily_metric_breakdowns
**일별지표분포** — 일별지표를 연령대·유입 경로별로 나눈 인원 수

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `id` | 일별지표분포ID | uuid | N | uuidv7() | PK | DB가 생성하는 시간순 UUID(uuidv7) |
| 2 | `metric_date` | 기준일 | date | N |  | UK, FK→daily_metrics.metric_date | daily_metrics.metric_date |
| 3 | `dimension` | 지표구분 | metric_dimension | N |  | UK | 연령대 / 유입 경로 |
| 4 | `value` | 구분값 | text | N |  | UK | 19to39, google-play 등 |
| 5 | `weekly_active_users` | 주간이용자수 | integer | N |  |  | 기준일까지 7일 동안 1문제 이상 답한 사람 |
| 6 | `new_users` | 신규이용자수 | integer | N |  |  | 기준일에 처음 답한 사람 |
| 7 | `returned_users` | 재방문자수 | integer | N | 0 |  | 그 신규 이용자 중 7일 안에 다시 답한 사람 |
| 8 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 생성일시 |
| 9 | `updated_at` | 수정일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 수정 시 트리거(set_updated_at)가 자동 갱신 |

| 구분 | 이름 | 정의 |
|---|---|---|
| 외래 키 | `daily_metric_breakdowns_metric_date_fkey` | FOREIGN KEY (metric_date) REFERENCES daily_metrics(metric_date) ON UPDATE CASCADE ON DELETE CASCADE |
| CHECK | `daily_metric_breakdowns_values_check` | CHECK (((returned_users >= 0) AND (returned_users <= new_users))) |
| 트리거 | `daily_metric_breakdowns_set_updated_at` | CREATE TRIGGER daily_metric_breakdowns_set_updated_at BEFORE UPDATE ON public.daily_metric_breakdowns FOR EACH ROW EXECUTE FUNCTION set_updated_at() |

## daily_metrics
**일별지표** — 하루(한국 시간) 1행. 다음 날 0시 5분 이후 배치가 저장

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `id` | 일별지표ID | uuid | N | uuidv7() | PK | DB가 생성하는 시간순 UUID(uuidv7) |
| 2 | `metric_date` | 기준일 | date | N |  | UK | 한국 시간 날짜 |
| 3 | `weekly_active_users` | 주간이용자수 | integer | N |  |  | WAU. 기준일까지 7일 동안 1문제 이상 답한 사람. 주차별 값은 그 주 마지막 날의 값 |
| 4 | `peak_hour` | 피크시각 | smallint | Y |  |  | 답이 가장 많았던 1시간의 시작 시(0~23). 답이 없던 날은 null |
| 5 | `peak_avg_participants` | 피크평균참여자수 | double precision | N |  |  | 피크 1시간의 문제당 평균 참여자 수 |
| 6 | `new_users` | 신규이용자수 | integer | N |  |  | 기준일에 처음 답한 사람 (D0) |
| 7 | `returned_users` | 재방문자수 | integer | N | 0 |  | 그 신규 이용자 중 다음 날부터 7일 안(D1~D7)에 다시 답한 사람. 매일 갱신하고 7일이 지나면 확정 |
| 8 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 생성일시 |
| 9 | `updated_at` | 수정일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 수정 시 트리거(set_updated_at)가 자동 갱신 |

| 구분 | 이름 | 정의 |
|---|---|---|
| CHECK | `daily_metrics_values_check` | CHECK ((((returned_users >= 0) AND (returned_users <= new_users)) AND ((peak_hour >= 0) AND (peak_hour <= 23)))) |
| 트리거 | `daily_metrics_set_updated_at` | CREATE TRIGGER daily_metrics_set_updated_at BEFORE UPDATE ON public.daily_metrics FOR EACH ROW EXECUTE FUNCTION set_updated_at() |

## inquiries
**문의** — 앱에서 보낸 문의 1건당 1행. 답변은 앱 알림 화면에서 본인에게 보임. 사용자를 파기하면 함께 삭제 (기획안 8.4)

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `id` | 문의ID | uuid | N | uuidv7() | PK | DB가 생성하는 시간순 UUID(uuidv7) |
| 2 | `user_id` | 사용자ID | uuid | N |  | IDX, FK→users.id | users.id |
| 3 | `body` | 내용 | text | N |  |  | [개인정보] 사용자가 쓴 글. 이름이나 연락처를 적었을 수 있음 |
| 4 | `app_version` | 앱버전 | text | N |  |  | 문의를 보낸 앱의 버전. 앱 오류를 확인할 때 씀 |
| 5 | `reply` | 답변 | text | Y |  |  | 본인에게 그대로 보임. 처리했는데 null이면 답변 없이 끝낸 문의 |
| 6 | `resolved_at` | 처리일시 | timestamptz(3) | Y |  | IDX | 답변하거나 답변 없이 끝낸 시각. 답변을 고치면 고친 시각. 대기 중이면 null |
| 7 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 문의한 시각 |
| 8 | `updated_at` | 수정일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 수정 시 트리거(set_updated_at)가 자동 갱신 |

| 구분 | 이름 | 정의 |
|---|---|---|
| 외래 키 | `inquiries_user_id_fkey` | FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE |
| CHECK | `inquiries_reply_check` | CHECK (((reply IS NULL) OR (resolved_at IS NOT NULL))) |
| 트리거 | `inquiries_set_updated_at` | CREATE TRIGGER inquiries_set_updated_at BEFORE UPDATE ON public.inquiries FOR EACH ROW EXECUTE FUNCTION set_updated_at() |

## notices
**공지** — 모든 사용자의 알림 화면에 보이는 글 (장애·종료 안내 등, 기획안 9.1). 내리려면 행을 삭제

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `id` | 공지ID | uuid | N | uuidv7() | PK | DB가 생성하는 시간순 UUID(uuidv7) |
| 2 | `title` | 제목 | text | N |  |  | 제목 |
| 3 | `body` | 내용 | text | N |  |  | 내용 |
| 4 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP | IDX | 올린 시각 |

## question_categories
**문제카테고리** — 문제 주제 목록. 지우지 않고 is_active로 끔 (부록 A.2)

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `code` | 카테고리코드 | text | N |  | PK | 영문 소문자 코드. AI 등록 JSON의 category 값과 같음. 한 번 정하면 바꾸지 않음 |
| 2 | `name` | 카테고리명 | text | N |  | UK | 화면·관리 웹 표시 이름 |
| 3 | `category_group` | 카테고리그룹 | category_group | N |  |  | 상식 / 넌센스 / 계산 (문제를 만들 때 비율 참고용) |
| 4 | `is_auto_generated` | 자동생성여부 | boolean | N | false |  | true면 프로그램이 문제를 만들어 검수 없이 승인 (암산, 끝말잇기) |
| 5 | `is_active` | 사용여부 | boolean | N | true |  | false면 이 카테고리 문제는 게임에 나오지 않음 (문제·기록은 남음) |
| 6 | `sort_order` | 정렬순서 | integer | N | 0 |  | 관리 웹 목록 순서 |
| 7 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 생성일시 |
| 8 | `updated_at` | 수정일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 수정 시 트리거(set_updated_at)가 자동 갱신 |

| 구분 | 이름 | 정의 |
|---|---|---|
| CHECK | `question_categories_code_check` | CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text)) |
| CHECK | `question_categories_sort_order_check` | CHECK ((sort_order >= 0)) |
| 트리거 | `question_categories_set_updated_at` | CREATE TRIGGER question_categories_set_updated_at BEFORE UPDATE ON public.question_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at() |

## question_reports
**문제신고** — 결과 화면에서 신고 1건당 1행. 한 사람이 같은 문제를 여러 번 신고해도 1건 (기획안 8.5)

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `id` | 신고ID | uuid | N | uuidv7() | PK | DB가 생성하는 시간순 UUID(uuidv7) |
| 2 | `question_id` | 문제ID | uuid | N |  | UK, FK→questions.id | questions.id |
| 3 | `round_id` | 회차ID | uuid | N |  | IDX, FK→rounds.id | rounds.id. 신고한 화면의 회차 |
| 4 | `user_id` | 사용자ID | uuid | Y |  | IDX, UK, FK→users.id | [개인정보] users.id. 처리가 끝나거나 탈퇴로 파기되면 null (익명화, 기획안 5.2) |
| 5 | `reason` | 신고사유 | report_reason | N |  |  | 문제 오류 / 부적절한 내용 |
| 6 | `status` | 신고상태 | report_status | N | 'pending'::report_status |  | 확인 대기 / 인정 / 문제없음 |
| 7 | `resolved_at` | 처리일시 | timestamptz(3) | Y |  |  | 확인을 끝낸 시각. 대기 중이면 null |
| 8 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 신고한 시각 |
| 9 | `updated_at` | 수정일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 수정 시 트리거(set_updated_at)가 자동 갱신 |

| 구분 | 이름 | 정의 |
|---|---|---|
| 외래 키 | `question_reports_question_id_fkey` | FOREIGN KEY (question_id) REFERENCES questions(id) ON UPDATE CASCADE ON DELETE RESTRICT |
| 외래 키 | `question_reports_round_id_fkey` | FOREIGN KEY (round_id) REFERENCES rounds(id) ON UPDATE CASCADE ON DELETE RESTRICT |
| 외래 키 | `question_reports_user_id_fkey` | FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL |
| CHECK | `question_reports_resolved_check` | CHECK ( CASE     WHEN (status = 'pending'::report_status) THEN (resolved_at IS NULL)     ELSE ((resolved_at IS NOT NULL) AND (user_id IS NULL)) END) |
| 트리거 | `question_reports_set_updated_at` | CREATE TRIGGER question_reports_set_updated_at BEFORE UPDATE ON public.question_reports FOR EACH ROW EXECUTE FUNCTION set_updated_at() |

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
| 26 | `last_served_at` | 최종출제일시 | timestamptz(3) | Y |  | IDX | 24시간 안에 나온 문제를 빼는 데 사용 |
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

## rounds
**회차** — 30초마다 1행. 게임 서버가 시작 직전에 문제를 랜덤으로 골라 예정 상태로 넣음 (기획안 8.5)

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `id` | 회차ID | uuid | N | uuidv7() | PK | DB가 생성하는 시간순 UUID(uuidv7) |
| 2 | `starts_at` | 시작일시 | timestamptz(3) | N |  | UK | 문제 공개 시각. 매분 0초·30초 |
| 3 | `question_id` | 문제ID | uuid | N |  | IDX, FK→questions.id | questions.id. 출제된 문제는 행을 지울 수 없음 |
| 4 | `choice_order` | 보기순서 | smallint[] | Y |  |  | 화면 위치별 원래 보기 번호. {3,1,4,2}면 첫 번째 칸에 보기3 |
| 5 | `status` | 회차상태 | round_status | N | 'scheduled'::round_status |  | 예정 / 완료 / 중단 / 무효 |
| 6 | `void_reason` | 무효사유 | text | Y |  |  | 무효일 때만 |
| 7 | `voided_at` | 무효일시 | timestamptz(3) | Y |  |  | 무효일 때만 |
| 8 | `participant_count` | 참여자수 | integer | N | 0 |  | 답을 낸 사람 (오답 포함, 이탈 무효 제외, 기획안 8.1) |
| 9 | `correct_count` | 정답자수 | integer | N | 0 |  | 정답자수 |
| 10 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 생성일시 |
| 11 | `updated_at` | 수정일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 수정 시 트리거(set_updated_at)가 자동 갱신 |

| 구분 | 이름 | 정의 |
|---|---|---|
| 외래 키 | `rounds_question_id_fkey` | FOREIGN KEY (question_id) REFERENCES questions(id) ON UPDATE CASCADE ON DELETE RESTRICT |
| CHECK | `rounds_choice_order_check` | CHECK (((choice_order IS NOT NULL) AND (cardinality(choice_order) = 4) AND (choice_order @> ARRAY[(1)::smallint, (2)::smallint, (3)::smallint, (4)::smallint]))) |
| CHECK | `rounds_counts_check` | CHECK (((correct_count >= 0) AND (correct_count <= participant_count))) |
| CHECK | `rounds_starts_at_check` | CHECK (((EXTRACT(epoch FROM starts_at) % (30)::numeric) = (0)::numeric)) |
| CHECK | `rounds_void_check` | CHECK ((((status = 'voided'::round_status) = (voided_at IS NOT NULL)) AND ((status = 'voided'::round_status) = (void_reason IS NOT NULL)))) |
| 트리거 | `rounds_set_updated_at` | CREATE TRIGGER rounds_set_updated_at BEFORE UPDATE ON public.rounds FOR EACH ROW EXECUTE FUNCTION set_updated_at() |

## sanctions
**제재** — 1건당 1행. 사유는 앱 알림 화면에서 본인에게 보임. 사용자를 파기하면 함께 삭제 (기획안 8.3)

| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |
|---|---|---|---|---|---|---|---|
| 1 | `id` | 제재ID | uuid | N | uuidv7() | PK | DB가 생성하는 시간순 UUID(uuidv7) |
| 2 | `user_id` | 사용자ID | uuid | N |  | IDX, FK→users.id | users.id |
| 3 | `type` | 제재종류 | sanction_type | N |  |  | 닉네임 변경 / 경고 / 이용 정지 |
| 4 | `reason` | 제재사유 | text | N |  |  | 본인에게 그대로 보임 |
| 5 | `previous_nickname` | 이전닉네임 | text | Y |  |  | [개인정보] 바꾸기 전 닉네임. 이의 확인용. 닉네임 변경일 때만 |
| 6 | `ends_at` | 정지종료일시 | timestamptz(3) | Y |  |  | 이용 정지일 때만. 실제 해제 시각은 users.suspended_until |
| 7 | `scores_void_from` | 점수취소시작일시 | timestamptz(3) | Y |  |  | 이 시각부터 제재한 시각까지 시작한 회차의 점수·콤보를 랭킹에서 뺌. null이면 점수는 그대로 |
| 8 | `canceled_at` | 제재취소일시 | timestamptz(3) | Y |  |  | 이의가 받아들여진 시각. 취소하면 뺀 점수도 돌아옴 |
| 9 | `created_at` | 생성일시 | timestamptz(3) | N | CURRENT_TIMESTAMP | IDX, IDX | 제재한 시각 |
| 10 | `updated_at` | 수정일시 | timestamptz(3) | N | CURRENT_TIMESTAMP |  | 수정 시 트리거(set_updated_at)가 자동 갱신 |

| 구분 | 이름 | 정의 |
|---|---|---|
| 외래 키 | `sanctions_user_id_fkey` | FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE |
| CHECK | `sanctions_type_check` | CHECK ((((type = 'suspension'::sanction_type) = (ends_at IS NOT NULL)) AND ((type = 'nickname_change'::sanction_type) = (previous_nickname IS NOT NULL)))) |
| 트리거 | `sanctions_set_updated_at` | CREATE TRIGGER sanctions_set_updated_at BEFORE UPDATE ON public.sanctions FOR EACH ROW EXECUTE FUNCTION set_updated_at() |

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
| 9 | `suspended_until` | 정지해제일시 | timestamptz(3) | Y |  |  | 이용 정지가 풀리는 시각 (8.3). 지난 뒤 처음 접속할 때 정상으로 바뀜. 정지가 아니거나 기한 없는 정지면 null |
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
| `answer_status` | 답안판정 | `correct` | 정답 |
|  |  | `wrong` | 오답 |
|  |  | `invalid` | 검증 실패 — 답안 시간이 너무 짧거나 서버 시간과 맞지 않음 (기획안 9.3) |
|  |  | `away_void` | 이탈 무효 — 이탈 후 답안 연속 3번째부터. 참여자·순위·정답률 집계에서 제외 (아키텍처 2.4) |
| `category_group` | 카테고리그룹 | `general` | 상식 (맞춤법·속담·초성·연상·끝말잇기 포함) |
|  |  | `nonsense` | 넌센스 |
|  |  | `calculation` | 계산 — 암산 (프로그램 생성) |
| `metric_dimension` | 지표구분 | `age_band` | 연령대 — 값은 users.age_band와 같음. 없으면 unknown |
|  |  | `referrer` | 유입 경로 — 설치 링크의 utm_source. 경로 정보가 없으면 unknown, utm_source가 없으면 other |
| `question_review_status` | 검수상태 | `pending` | 검수 대기 — 등록 직후 |
|  |  | `approved` | 승인 — 출제 대상. 자동 생성 카테고리는 등록 즉시 승인 |
|  |  | `rejected` | 탈락 — 지우지 않고 남김 (AI가 같은 문제를 다시 만들면 알아보기 위해) |
| `question_serve_status` | 출제상태 | `available` | 출제 가능 |
|  |  | `paused` | 출제 중지 — 신고 3건, 정답률 95% 이상 또는 10% 미만 → 확인 후 available 또는 deleted |
|  |  | `deleted` | 삭제 — 출제 기록(회차·답안)이 연결돼 있어 행은 남기고 표시만 (소프트 삭제) |
| `report_reason` | 신고사유 | `error` | 문제 오류 — 정답이 틀렸거나 정답이 둘 이상 |
|  |  | `inappropriate` | 부적절한 내용 |
| `report_status` | 신고상태 | `pending` | 확인 대기 — 같은 문제에 3건 쌓이면 출제를 멈춤 |
|  |  | `accepted` | 인정 — 문제를 삭제하거나 정답을 고침 |
|  |  | `dismissed` | 문제없음 |
| `round_status` | 회차상태 | `scheduled` | 예정 — 곧 시작할 회차. 준비만 하고 보여 주지 못했으면 시각이 지나도 예정으로 남음 |
|  |  | `finished` | 완료 — 채점하고 결과를 저장함. 점수·랭킹에 들어가는 유일한 상태 |
|  |  | `aborted` | 중단 — 진행 중 서버가 재시작됨 (기획안 9.3) |
|  |  | `voided` | 무효 — 틀린 문제로 확인되어 점수 취소. 콤보는 영향 없음 (기획안 8.4) |
| `sanction_type` | 제재종류 | `nickname_change` | 닉네임 변경 — 부적절한 닉네임을 임시 닉네임으로 바꿈 |
|  |  | `warning` | 경고 — 1차 |
|  |  | `suspension` | 이용 정지 — 2차 7일, 3차 30일 |
| `user_status` | 사용자상태 | `active` | 정상 |
|  |  | `withdrawal_pending` | 탈퇴 유예 — 신청 후 7일, 앱에서 취소 버튼을 눌러야만 철회 (기획안 5.2) |
|  |  | `suspended` | 이용 정지 — suspended_until까지 (기획안 8.3) |
