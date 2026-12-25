-- 문의 테이블 추가 (기획안 5.2, 8.4)
-- 직접 추가: CHECK, updated_at 트리거, 논리명 COMMENT

-- CreateTable
CREATE TABLE "inquiries" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "app_version" TEXT NOT NULL,
    "reply" TEXT,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inquiries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inquiries_user_id_idx" ON "inquiries"("user_id");

-- CreateIndex
CREATE INDEX "inquiries_resolved_at_idx" ON "inquiries"("resolved_at");

-- AddForeignKey
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ======== 직접 추가 (Prisma 문법으로 표현 불가 — docs/DB_표준.md) ========

-- CHECK: 답변이 있으면 처리일시도 있음
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_reply_check"
  CHECK ("reply" IS NULL OR "resolved_at" IS NOT NULL);

-- 트리거: 수정 시 updated_at 자동 갱신
CREATE TRIGGER "inquiries_set_updated_at"
  BEFORE UPDATE ON "inquiries"
  FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();

-- COMMENT: 논리명
COMMENT ON TABLE "inquiries" IS '문의';
COMMENT ON COLUMN "inquiries"."id" IS '문의ID';
COMMENT ON COLUMN "inquiries"."user_id" IS '사용자ID';
COMMENT ON COLUMN "inquiries"."body" IS '내용';
COMMENT ON COLUMN "inquiries"."app_version" IS '앱버전';
COMMENT ON COLUMN "inquiries"."reply" IS '답변';
COMMENT ON COLUMN "inquiries"."resolved_at" IS '처리일시';
COMMENT ON COLUMN "inquiries"."created_at" IS '생성일시';
COMMENT ON COLUMN "inquiries"."updated_at" IS '수정일시';
