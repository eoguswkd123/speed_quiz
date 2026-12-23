-- 제재·공지 테이블 추가 (기획안 8.3, 8.4, 9.1)
-- 직접 추가: CHECK, updated_at 트리거, 논리명 COMMENT

-- CreateEnum
CREATE TYPE "sanction_type" AS ENUM ('nickname_change', 'warning', 'suspension');

-- CreateTable
CREATE TABLE "sanctions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "type" "sanction_type" NOT NULL,
    "reason" TEXT NOT NULL,
    "previous_nickname" TEXT,
    "ends_at" TIMESTAMPTZ(3),
    "scores_void_from" TIMESTAMPTZ(3),
    "canceled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sanctions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notices" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sanctions_user_id_created_at_idx" ON "sanctions"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "sanctions_created_at_idx" ON "sanctions"("created_at");

-- CreateIndex
CREATE INDEX "notices_created_at_idx" ON "notices"("created_at");

-- AddForeignKey
ALTER TABLE "sanctions" ADD CONSTRAINT "sanctions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ======== 직접 추가 (Prisma 문법으로 표현 불가 — docs/DB_표준.md) ========

-- CHECK: 이용 정지일 때만 종료일시, 닉네임 변경일 때만 이전닉네임
ALTER TABLE "sanctions" ADD CONSTRAINT "sanctions_type_check"
  CHECK (("type" = 'suspension') = ("ends_at" IS NOT NULL)
     AND ("type" = 'nickname_change') = ("previous_nickname" IS NOT NULL));

-- 트리거: 수정 시 updated_at 자동 갱신
CREATE TRIGGER "sanctions_set_updated_at"
  BEFORE UPDATE ON "sanctions"
  FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();

-- COMMENT: 논리명
COMMENT ON TYPE "sanction_type" IS '제재종류';

COMMENT ON TABLE "sanctions" IS '제재';
COMMENT ON COLUMN "sanctions"."id" IS '제재ID';
COMMENT ON COLUMN "sanctions"."user_id" IS '사용자ID';
COMMENT ON COLUMN "sanctions"."type" IS '제재종류';
COMMENT ON COLUMN "sanctions"."reason" IS '제재사유';
COMMENT ON COLUMN "sanctions"."previous_nickname" IS '이전닉네임';
COMMENT ON COLUMN "sanctions"."ends_at" IS '정지종료일시';
COMMENT ON COLUMN "sanctions"."scores_void_from" IS '점수취소시작일시';
COMMENT ON COLUMN "sanctions"."canceled_at" IS '제재취소일시';
COMMENT ON COLUMN "sanctions"."created_at" IS '생성일시';
COMMENT ON COLUMN "sanctions"."updated_at" IS '수정일시';

COMMENT ON TABLE "notices" IS '공지';
COMMENT ON COLUMN "notices"."id" IS '공지ID';
COMMENT ON COLUMN "notices"."title" IS '제목';
COMMENT ON COLUMN "notices"."body" IS '내용';
COMMENT ON COLUMN "notices"."created_at" IS '생성일시';
