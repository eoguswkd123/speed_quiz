-- 연령대 19~29세·30~39세를 19~39세 하나로 합침 (5구간 → 4구간, 기획안 3.3)
-- 직접 수정: 기존 값 변환(USING CASE), 새 타입 COMMENT 재적용

-- AlterEnum
BEGIN;
CREATE TYPE "age_band_new" AS ENUM ('under14', '14to18', '19to39', '40plus');
ALTER TABLE "users" ALTER COLUMN "age_band" TYPE "age_band_new" USING (
  CASE WHEN "age_band"::text IN ('19to29', '30to39') THEN '19to39' ELSE "age_band"::text END
)::"age_band_new";
ALTER TYPE "age_band" RENAME TO "age_band_old";
ALTER TYPE "age_band_new" RENAME TO "age_band";
DROP TYPE "public"."age_band_old";
COMMIT;

-- COMMENT: 타입을 새로 만들었으므로 논리명 다시 적용
COMMENT ON TYPE "age_band" IS '연령대';
