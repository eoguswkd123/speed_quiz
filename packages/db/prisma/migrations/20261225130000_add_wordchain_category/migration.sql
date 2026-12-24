-- 끝말잇기 카테고리 추가: 앞뒤 낱말 사이에 들어갈 낱말을 고름. 프로그램이 만들어 검수 없이 승인 (기획안 8.5). 화면 순서는 암산 앞
UPDATE "question_categories" SET "sort_order" = 11 WHERE "code" = 'math';
INSERT INTO "question_categories" ("code", "name", "category_group", "is_auto_generated", "sort_order") VALUES
  ('wordchain', '끝말잇기', 'general', true, 10);
