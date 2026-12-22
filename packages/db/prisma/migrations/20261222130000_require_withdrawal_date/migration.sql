-- 탈퇴 유예 상태면 탈퇴신청일시 필수 — 날짜가 없으면 7일 후 파기 배치에서 빠짐 (기획안 5.2·9.4)
-- 직접 작성: CHECK는 Prisma 문법으로 표현 불가

-- 이미 날짜 없이 저장된 행은 마지막 수정 시각을 신청 시각으로 채움
UPDATE "users" SET "withdrawal_requested_at" = "updated_at"
  WHERE "status" = 'withdrawal_pending' AND "withdrawal_requested_at" IS NULL;

ALTER TABLE "users" ADD CONSTRAINT "users_withdrawal_check"
  CHECK ("status" <> 'withdrawal_pending' OR "withdrawal_requested_at" IS NOT NULL);
