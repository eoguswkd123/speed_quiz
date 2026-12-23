-- 문제 신고 테이블 추가 (기획안 5.2, 8.4, 8.5)
-- 직접 추가: CHECK, updated_at 트리거, 논리명 COMMENT

-- CreateEnum
CREATE TYPE "report_reason" AS ENUM ('error', 'inappropriate');

-- CreateEnum
CREATE TYPE "report_status" AS ENUM ('pending', 'accepted', 'dismissed');

-- CreateTable
CREATE TABLE "question_reports" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "question_id" UUID NOT NULL,
    "round_id" UUID NOT NULL,
    "user_id" UUID,
    "reason" "report_reason" NOT NULL,
    "status" "report_status" NOT NULL DEFAULT 'pending',
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "question_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "question_reports_round_id_idx" ON "question_reports"("round_id");

-- CreateIndex
CREATE INDEX "question_reports_user_id_idx" ON "question_reports"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "question_reports_question_id_user_id_key" ON "question_reports"("question_id", "user_id");

-- AddForeignKey
ALTER TABLE "question_reports" ADD CONSTRAINT "question_reports_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_reports" ADD CONSTRAINT "question_reports_round_id_fkey" FOREIGN KEY ("round_id") REFERENCES "rounds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_reports" ADD CONSTRAINT "question_reports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ======== 직접 추가 (Prisma 문법으로 표현 불가 — docs/DB_표준.md) ========

-- CHECK: 처리가 끝나면 처리일시가 있고 신고자는 비움 (기획안 5.2 익명화)
ALTER TABLE "question_reports" ADD CONSTRAINT "question_reports_resolved_check"
  CHECK (CASE WHEN "status" = 'pending'
    THEN "resolved_at" IS NULL
    ELSE "resolved_at" IS NOT NULL AND "user_id" IS NULL END);

-- 트리거: 수정 시 updated_at 자동 갱신
CREATE TRIGGER "question_reports_set_updated_at"
  BEFORE UPDATE ON "question_reports"
  FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();

-- COMMENT: 논리명
COMMENT ON TYPE "report_reason" IS '신고사유';
COMMENT ON TYPE "report_status" IS '신고상태';

COMMENT ON TABLE "question_reports" IS '문제신고';
COMMENT ON COLUMN "question_reports"."id" IS '신고ID';
COMMENT ON COLUMN "question_reports"."question_id" IS '문제ID';
COMMENT ON COLUMN "question_reports"."round_id" IS '회차ID';
COMMENT ON COLUMN "question_reports"."user_id" IS '사용자ID';
COMMENT ON COLUMN "question_reports"."reason" IS '신고사유';
COMMENT ON COLUMN "question_reports"."status" IS '신고상태';
COMMENT ON COLUMN "question_reports"."resolved_at" IS '처리일시';
COMMENT ON COLUMN "question_reports"."created_at" IS '생성일시';
COMMENT ON COLUMN "question_reports"."updated_at" IS '수정일시';
