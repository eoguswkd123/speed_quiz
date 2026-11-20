-- CreateEnum
CREATE TYPE "age_band" AS ENUM ('under14', '14to18', '19to29', '30to39', '40plus');

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('active', 'withdrawal_pending', 'suspended');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "player_id" TEXT,
    "dev_device" TEXT,
    "nickname" TEXT,
    "age_band" "age_band",
    "install_referrer" TEXT,
    "status" "user_status" NOT NULL DEFAULT 'active',
    "withdrawal_requested_at" TIMESTAMPTZ(3),
    "suspended_until" TIMESTAMPTZ(3),
    "is_operator" BOOLEAN NOT NULL DEFAULT false,
    "last_seen_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "token_hash" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("token_hash")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_player_id_key" ON "users"("player_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_nickname_key" ON "users"("nickname");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ======== 직접 추가 (Prisma 문법으로 표현 불가 — docs/DB_표준.md) ========

-- CHECK: 로그인 수단 필수 / 닉네임 2~10자·앞뒤 공백 금지
ALTER TABLE "users" ADD CONSTRAINT "users_identity_check"
  CHECK ("player_id" IS NOT NULL OR "dev_device" IS NOT NULL);
ALTER TABLE "users" ADD CONSTRAINT "users_nickname_check"
  CHECK ("nickname" IS NULL OR (char_length("nickname") BETWEEN 2 AND 10 AND "nickname" = btrim("nickname")));

-- 트리거: 수정 시 updated_at 자동 갱신 (함수는 updated_at 있는 모든 테이블 공용)
CREATE FUNCTION "set_updated_at"() RETURNS trigger AS $$
BEGIN
  NEW."updated_at" = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "users_set_updated_at"
  BEFORE UPDATE ON "users"
  FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();

-- COMMENT: 논리명
COMMENT ON TYPE "age_band" IS '연령대';
COMMENT ON TYPE "user_status" IS '사용자상태';

COMMENT ON TABLE "users" IS '사용자';
COMMENT ON COLUMN "users"."id" IS '사용자ID';
COMMENT ON COLUMN "users"."player_id" IS '플레이어ID';
COMMENT ON COLUMN "users"."dev_device" IS '개발기기명';
COMMENT ON COLUMN "users"."nickname" IS '닉네임';
COMMENT ON COLUMN "users"."age_band" IS '연령대';
COMMENT ON COLUMN "users"."install_referrer" IS '유입경로';
COMMENT ON COLUMN "users"."status" IS '상태';
COMMENT ON COLUMN "users"."withdrawal_requested_at" IS '탈퇴신청일시';
COMMENT ON COLUMN "users"."suspended_until" IS '정지해제일시';
COMMENT ON COLUMN "users"."is_operator" IS '운영자여부';
COMMENT ON COLUMN "users"."last_seen_at" IS '최종접속일시';
COMMENT ON COLUMN "users"."created_at" IS '생성일시';
COMMENT ON COLUMN "users"."updated_at" IS '수정일시';

COMMENT ON TABLE "sessions" IS '로그인세션';
COMMENT ON COLUMN "sessions"."token_hash" IS '토큰해시';
COMMENT ON COLUMN "sessions"."user_id" IS '사용자ID';
COMMENT ON COLUMN "sessions"."created_at" IS '생성일시';
COMMENT ON COLUMN "sessions"."expires_at" IS '만료일시';
