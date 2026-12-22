-- 2단계-B: 회차·답안 테이블 추가 (기획안 8.1, 8.4, 9.3, 9.4 / 아키텍처 2장)
-- 직접 추가: CHECK, updated_at 트리거, 논리명 COMMENT, 출제 색인 NULLS FIRST

-- CreateEnum
CREATE TYPE "round_status" AS ENUM ('scheduled', 'finished', 'aborted', 'voided');

-- CreateEnum
CREATE TYPE "answer_status" AS ENUM ('correct', 'wrong', 'invalid', 'away_void');

-- CreateTable
CREATE TABLE "rounds" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "question_id" UUID NOT NULL,
    "choice_order" SMALLINT[],
    "status" "round_status" NOT NULL DEFAULT 'scheduled',
    "void_reason" TEXT,
    "voided_at" TIMESTAMPTZ(3),
    "participant_count" INTEGER NOT NULL DEFAULT 0,
    "correct_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rounds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "answers" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "round_id" UUID NOT NULL,
    "user_id" UUID,
    "status" "answer_status" NOT NULL,
    "choice_no" SMALLINT,
    "client_elapsed_ms" INTEGER,
    "server_elapsed_ms" INTEGER NOT NULL,
    "rtt_ms" INTEGER,
    "has_left_app" BOOLEAN NOT NULL DEFAULT false,
    "is_suspicious" BOOLEAN NOT NULL DEFAULT false,
    "combo" INTEGER NOT NULL DEFAULT 0,
    "combo_ms_sum" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "answers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rounds_starts_at_key" ON "rounds"("starts_at");

-- CreateIndex
CREATE INDEX "rounds_question_id_idx" ON "rounds"("question_id");

-- CreateIndex
CREATE INDEX "answers_user_id_created_at_idx" ON "answers"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "answers_round_id_user_id_key" ON "answers"("round_id", "user_id");

-- AddForeignKey
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "answers" ADD CONSTRAINT "answers_round_id_fkey" FOREIGN KEY ("round_id") REFERENCES "rounds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "answers" ADD CONSTRAINT "answers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ======== 직접 추가 (Prisma 문법으로 표현 불가 — docs/DB_표준.md) ========

-- CHECK: 회차
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_starts_at_check"
  CHECK (EXTRACT(EPOCH FROM "starts_at") % 30 = 0);
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_choice_order_check"
  CHECK ("choice_order" IS NOT NULL AND cardinality("choice_order") = 4
     AND "choice_order" @> ARRAY[1, 2, 3, 4]::smallint[]);
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_void_check"
  CHECK (("status" = 'voided') = ("voided_at" IS NOT NULL)
     AND ("status" = 'voided') = ("void_reason" IS NOT NULL));
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_counts_check"
  CHECK ("correct_count" >= 0 AND "correct_count" <= "participant_count");

-- CHECK: 답안 — 이탈 무효는 고른 보기·앱 측정 시간을 저장하지 않음 (아키텍처 2.4)
ALTER TABLE "answers" ADD CONSTRAINT "answers_away_void_check"
  CHECK (CASE WHEN "status" = 'away_void'
    THEN "choice_no" IS NULL AND "client_elapsed_ms" IS NULL AND "has_left_app"
    ELSE "choice_no" IS NOT NULL AND "client_elapsed_ms" IS NOT NULL END);
-- CHECK: 답안 — 값 범위
ALTER TABLE "answers" ADD CONSTRAINT "answers_values_check"
  CHECK ("choice_no" BETWEEN 1 AND 4 AND "client_elapsed_ms" >= 0 AND "server_elapsed_ms" >= 0 AND "rtt_ms" >= 0);
-- CHECK: 답안 — 정답이면 콤보 1 이상, 아니면 0
ALTER TABLE "answers" ADD CONSTRAINT "answers_combo_check"
  CHECK (CASE WHEN "status" = 'correct'
    THEN "combo" >= 1 AND "combo_ms_sum" >= "client_elapsed_ms"
    ELSE "combo" = 0 AND "combo_ms_sum" = 0 END);

-- 트리거: 수정 시 updated_at 자동 갱신 (함수 set_updated_at은 init 마이그레이션에 있음)
CREATE TRIGGER "rounds_set_updated_at"
  BEFORE UPDATE ON "rounds"
  FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();

-- 색인: 한 번도 안 나온 문제(last_served_at NULL)가 "오래 안 나온 순"에서 맨 앞에 오게 함
DROP INDEX "questions_serve_pick_idx";
CREATE INDEX "questions_serve_pick_idx" ON "questions"("review_status", "serve_status", "last_served_at" NULLS FIRST);

-- COMMENT: 논리명
COMMENT ON TYPE "round_status" IS '회차상태';
COMMENT ON TYPE "answer_status" IS '답안판정';

COMMENT ON TABLE "rounds" IS '회차';
COMMENT ON COLUMN "rounds"."id" IS '회차ID';
COMMENT ON COLUMN "rounds"."starts_at" IS '시작일시';
COMMENT ON COLUMN "rounds"."question_id" IS '문제ID';
COMMENT ON COLUMN "rounds"."choice_order" IS '보기순서';
COMMENT ON COLUMN "rounds"."status" IS '회차상태';
COMMENT ON COLUMN "rounds"."void_reason" IS '무효사유';
COMMENT ON COLUMN "rounds"."voided_at" IS '무효일시';
COMMENT ON COLUMN "rounds"."participant_count" IS '참여자수';
COMMENT ON COLUMN "rounds"."correct_count" IS '정답자수';
COMMENT ON COLUMN "rounds"."created_at" IS '생성일시';
COMMENT ON COLUMN "rounds"."updated_at" IS '수정일시';

COMMENT ON TABLE "answers" IS '답안';
COMMENT ON COLUMN "answers"."id" IS '답안ID';
COMMENT ON COLUMN "answers"."round_id" IS '회차ID';
COMMENT ON COLUMN "answers"."user_id" IS '사용자ID';
COMMENT ON COLUMN "answers"."status" IS '답안판정';
COMMENT ON COLUMN "answers"."choice_no" IS '고른보기';
COMMENT ON COLUMN "answers"."client_elapsed_ms" IS '앱측정시간';
COMMENT ON COLUMN "answers"."server_elapsed_ms" IS '서버경과시간';
COMMENT ON COLUMN "answers"."rtt_ms" IS '왕복지연';
COMMENT ON COLUMN "answers"."has_left_app" IS '이탈여부';
COMMENT ON COLUMN "answers"."is_suspicious" IS '의심여부';
COMMENT ON COLUMN "answers"."combo" IS '콤보';
COMMENT ON COLUMN "answers"."combo_ms_sum" IS '콤보시간합';
COMMENT ON COLUMN "answers"."created_at" IS '생성일시';
