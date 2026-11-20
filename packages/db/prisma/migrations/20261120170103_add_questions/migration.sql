-- 2단계-A: 문제카테고리·문제 테이블 추가 + 기본 카테고리 9개 (기획안 3.4, 8.5 / 아키텍처 부록 A)
-- 직접 추가: CHECK, updated_at 트리거, 논리명 COMMENT, 카테고리 기본 데이터

-- CreateEnum
CREATE TYPE "category_group" AS ENUM ('general', 'nonsense', 'calculation');

-- CreateEnum
CREATE TYPE "question_review_status" AS ENUM ('pending', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "question_serve_status" AS ENUM ('available', 'paused', 'deleted');

-- CreateTable
CREATE TABLE "question_categories" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category_group" "category_group" NOT NULL,
    "is_auto_generated" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "question_categories_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "questions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "category_code" TEXT NOT NULL,
    "difficulty" SMALLINT NOT NULL,
    "ai_difficulty" SMALLINT NOT NULL,
    "difficulty_adjusted_at" TIMESTAMPTZ(3),
    "question_text" TEXT NOT NULL,
    "choice_1" TEXT NOT NULL,
    "choice_2" TEXT NOT NULL,
    "choice_3" TEXT NOT NULL,
    "choice_4" TEXT NOT NULL,
    "answer_no" SMALLINT NOT NULL,
    "explanation" TEXT,
    "ai_reason" TEXT,
    "import_batch" TEXT,
    "review_status" "question_review_status" NOT NULL DEFAULT 'pending',
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "reject_reason" TEXT,
    "serve_status" "question_serve_status" NOT NULL DEFAULT 'available',
    "pause_reason" TEXT,
    "served_count" INTEGER NOT NULL DEFAULT 0,
    "answer_count" INTEGER NOT NULL DEFAULT 0,
    "correct_count" INTEGER NOT NULL DEFAULT 0,
    "fastest_correct_ms" INTEGER,
    "correct_ms_sum" BIGINT NOT NULL DEFAULT 0,
    "last_served_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "question_categories_name_key" ON "question_categories"("name");

-- CreateIndex
CREATE INDEX "questions_serve_pick_idx" ON "questions"("review_status", "serve_status", "last_served_at");

-- CreateIndex
CREATE INDEX "questions_category_code_idx" ON "questions"("category_code");

-- CreateIndex
CREATE UNIQUE INDEX "questions_content_key" ON "questions"("question_text", "choice_1", "choice_2", "choice_3", "choice_4");

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_category_code_fkey" FOREIGN KEY ("category_code") REFERENCES "question_categories"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ======== 직접 추가 (Prisma 문법으로 표현 불가 — docs/DB_표준.md) ========

-- CHECK: 카테고리
ALTER TABLE "question_categories" ADD CONSTRAINT "question_categories_code_check"
  CHECK ("code" ~ '^[a-z][a-z0-9_]*$');
ALTER TABLE "question_categories" ADD CONSTRAINT "question_categories_sort_order_check"
  CHECK ("sort_order" >= 0);

-- CHECK: 문제 — 값 범위
ALTER TABLE "questions" ADD CONSTRAINT "questions_difficulty_check"
  CHECK ("difficulty" BETWEEN 1 AND 5 AND "ai_difficulty" BETWEEN 1 AND 5);
ALTER TABLE "questions" ADD CONSTRAINT "questions_answer_no_check"
  CHECK ("answer_no" BETWEEN 1 AND 4);
-- CHECK: 문제 — 빈 문제·빈 보기 금지, 보기 4개는 서로 달라야 함
ALTER TABLE "questions" ADD CONSTRAINT "questions_text_check"
  CHECK (btrim("question_text") <> '' AND btrim("choice_1") <> '' AND btrim("choice_2") <> ''
     AND btrim("choice_3") <> '' AND btrim("choice_4") <> '');
ALTER TABLE "questions" ADD CONSTRAINT "questions_choices_distinct_check"
  CHECK ("choice_1" <> "choice_2" AND "choice_1" <> "choice_3" AND "choice_1" <> "choice_4"
     AND "choice_2" <> "choice_3" AND "choice_2" <> "choice_4" AND "choice_3" <> "choice_4");
-- CHECK: 문제 — 검수: 승인이면 검수일시, 탈락이면 탈락사유 필수
ALTER TABLE "questions" ADD CONSTRAINT "questions_review_check"
  CHECK (("review_status" <> 'approved' OR "reviewed_at" IS NOT NULL)
     AND ("review_status" <> 'rejected' OR "reject_reason" IS NOT NULL));
-- CHECK: 문제 — 통계: 음수 금지, 정답수 ≤ 응답수
ALTER TABLE "questions" ADD CONSTRAINT "questions_stats_check"
  CHECK ("served_count" >= 0 AND "answer_count" >= 0 AND "correct_count" >= 0
     AND "correct_count" <= "answer_count" AND "correct_ms_sum" >= 0
     AND ("fastest_correct_ms" IS NULL OR "fastest_correct_ms" >= 0));

-- 트리거: 수정 시 updated_at 자동 갱신 (함수 set_updated_at은 init 마이그레이션에 있음)
CREATE TRIGGER "question_categories_set_updated_at"
  BEFORE UPDATE ON "question_categories"
  FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();
CREATE TRIGGER "questions_set_updated_at"
  BEFORE UPDATE ON "questions"
  FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();

-- COMMENT: 논리명
COMMENT ON TYPE "category_group" IS '카테고리그룹';
COMMENT ON TYPE "question_review_status" IS '검수상태';
COMMENT ON TYPE "question_serve_status" IS '출제상태';

COMMENT ON TABLE "question_categories" IS '문제카테고리';
COMMENT ON COLUMN "question_categories"."code" IS '카테고리코드';
COMMENT ON COLUMN "question_categories"."name" IS '카테고리명';
COMMENT ON COLUMN "question_categories"."category_group" IS '카테고리그룹';
COMMENT ON COLUMN "question_categories"."is_auto_generated" IS '자동생성여부';
COMMENT ON COLUMN "question_categories"."is_active" IS '사용여부';
COMMENT ON COLUMN "question_categories"."sort_order" IS '정렬순서';
COMMENT ON COLUMN "question_categories"."created_at" IS '생성일시';
COMMENT ON COLUMN "question_categories"."updated_at" IS '수정일시';

COMMENT ON TABLE "questions" IS '문제';
COMMENT ON COLUMN "questions"."id" IS '문제ID';
COMMENT ON COLUMN "questions"."category_code" IS '카테고리코드';
COMMENT ON COLUMN "questions"."difficulty" IS '난이도';
COMMENT ON COLUMN "questions"."ai_difficulty" IS 'AI추정난이도';
COMMENT ON COLUMN "questions"."difficulty_adjusted_at" IS '난이도조정일시';
COMMENT ON COLUMN "questions"."question_text" IS '문제내용';
COMMENT ON COLUMN "questions"."choice_1" IS '보기1';
COMMENT ON COLUMN "questions"."choice_2" IS '보기2';
COMMENT ON COLUMN "questions"."choice_3" IS '보기3';
COMMENT ON COLUMN "questions"."choice_4" IS '보기4';
COMMENT ON COLUMN "questions"."answer_no" IS '정답번호';
COMMENT ON COLUMN "questions"."explanation" IS '풀이';
COMMENT ON COLUMN "questions"."ai_reason" IS 'AI근거';
COMMENT ON COLUMN "questions"."import_batch" IS '등록묶음';
COMMENT ON COLUMN "questions"."review_status" IS '검수상태';
COMMENT ON COLUMN "questions"."reviewed_by" IS '검수자';
COMMENT ON COLUMN "questions"."reviewed_at" IS '검수일시';
COMMENT ON COLUMN "questions"."reject_reason" IS '탈락사유';
COMMENT ON COLUMN "questions"."serve_status" IS '출제상태';
COMMENT ON COLUMN "questions"."pause_reason" IS '중지사유';
COMMENT ON COLUMN "questions"."served_count" IS '출제횟수';
COMMENT ON COLUMN "questions"."answer_count" IS '응답수';
COMMENT ON COLUMN "questions"."correct_count" IS '정답수';
COMMENT ON COLUMN "questions"."fastest_correct_ms" IS '최단정답시간';
COMMENT ON COLUMN "questions"."correct_ms_sum" IS '정답시간합계';
COMMENT ON COLUMN "questions"."last_served_at" IS '최종출제일시';
COMMENT ON COLUMN "questions"."created_at" IS '생성일시';
COMMENT ON COLUMN "questions"."updated_at" IS '수정일시';

-- 기본 데이터: 카테고리 9개 (모든 환경에 필요한 참조 데이터, 부록 A.2)
INSERT INTO "question_categories" ("code", "name", "category_group", "is_auto_generated", "sort_order") VALUES
  ('geography', '지리',          'general',     false, 1),
  ('science',   '과학',          'general',     false, 2),
  ('history',   '역사',          'general',     false, 3),
  ('life',      '생활',          'general',     false, 4),
  ('spelling',  '맞춤법',        'general',     false, 5),
  ('proverb',   '속담·사자성어', 'general',     true,  6),
  ('chosung',   '초성 퀴즈',     'general',     false, 7),
  ('nonsense',  '넌센스',        'nonsense',    false, 8),
  ('math',      '암산',          'calculation', true,  9);
