-- 지표 집계 테이블 추가 (기획안 2.2, 7.1, 9.4)
-- 직접 추가: CHECK, updated_at 트리거, 논리명 COMMENT

-- CreateEnum
CREATE TYPE "metric_dimension" AS ENUM ('age_band', 'referrer');

-- CreateTable
CREATE TABLE "daily_metrics" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "metric_date" DATE NOT NULL,
    "weekly_active_users" INTEGER NOT NULL,
    "peak_hour" SMALLINT,
    "peak_avg_participants" DOUBLE PRECISION NOT NULL,
    "new_users" INTEGER NOT NULL,
    "returned_users" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_metrics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_metric_breakdowns" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "metric_date" DATE NOT NULL,
    "dimension" "metric_dimension" NOT NULL,
    "value" TEXT NOT NULL,
    "weekly_active_users" INTEGER NOT NULL,
    "new_users" INTEGER NOT NULL,
    "returned_users" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_metric_breakdowns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "daily_metrics_metric_date_key" ON "daily_metrics"("metric_date");

-- CreateIndex
CREATE UNIQUE INDEX "daily_metric_breakdowns_metric_date_dimension_value_key" ON "daily_metric_breakdowns"("metric_date", "dimension", "value");

-- AddForeignKey
ALTER TABLE "daily_metric_breakdowns" ADD CONSTRAINT "daily_metric_breakdowns_metric_date_fkey" FOREIGN KEY ("metric_date") REFERENCES "daily_metrics"("metric_date") ON DELETE CASCADE ON UPDATE CASCADE;

-- ======== 직접 추가 (Prisma 문법으로 표현 불가 — docs/DB_표준.md) ========

-- CHECK: 재방문자는 신규 이용자를 넘을 수 없음, 피크 시각은 0~23시
ALTER TABLE "daily_metrics" ADD CONSTRAINT "daily_metrics_values_check"
  CHECK ("returned_users" BETWEEN 0 AND "new_users" AND "peak_hour" BETWEEN 0 AND 23);
ALTER TABLE "daily_metric_breakdowns" ADD CONSTRAINT "daily_metric_breakdowns_values_check"
  CHECK ("returned_users" BETWEEN 0 AND "new_users");

-- 트리거: 수정 시 updated_at 자동 갱신
CREATE TRIGGER "daily_metrics_set_updated_at"
  BEFORE UPDATE ON "daily_metrics"
  FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();
CREATE TRIGGER "daily_metric_breakdowns_set_updated_at"
  BEFORE UPDATE ON "daily_metric_breakdowns"
  FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();

-- COMMENT: 논리명
COMMENT ON TYPE "metric_dimension" IS '지표구분';

COMMENT ON TABLE "daily_metrics" IS '일별지표';
COMMENT ON COLUMN "daily_metrics"."id" IS '일별지표ID';
COMMENT ON COLUMN "daily_metrics"."metric_date" IS '기준일';
COMMENT ON COLUMN "daily_metrics"."weekly_active_users" IS '주간이용자수';
COMMENT ON COLUMN "daily_metrics"."peak_hour" IS '피크시각';
COMMENT ON COLUMN "daily_metrics"."peak_avg_participants" IS '피크평균참여자수';
COMMENT ON COLUMN "daily_metrics"."new_users" IS '신규이용자수';
COMMENT ON COLUMN "daily_metrics"."returned_users" IS '재방문자수';
COMMENT ON COLUMN "daily_metrics"."created_at" IS '생성일시';
COMMENT ON COLUMN "daily_metrics"."updated_at" IS '수정일시';

COMMENT ON TABLE "daily_metric_breakdowns" IS '일별지표분포';
COMMENT ON COLUMN "daily_metric_breakdowns"."id" IS '일별지표분포ID';
COMMENT ON COLUMN "daily_metric_breakdowns"."metric_date" IS '기준일';
COMMENT ON COLUMN "daily_metric_breakdowns"."dimension" IS '지표구분';
COMMENT ON COLUMN "daily_metric_breakdowns"."value" IS '구분값';
COMMENT ON COLUMN "daily_metric_breakdowns"."weekly_active_users" IS '주간이용자수';
COMMENT ON COLUMN "daily_metric_breakdowns"."new_users" IS '신규이용자수';
COMMENT ON COLUMN "daily_metric_breakdowns"."returned_users" IS '재방문자수';
COMMENT ON COLUMN "daily_metric_breakdowns"."created_at" IS '생성일시';
COMMENT ON COLUMN "daily_metric_breakdowns"."updated_at" IS '수정일시';
