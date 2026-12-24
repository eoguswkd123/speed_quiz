-- 연상 퀴즈 카테고리 추가: 힌트 3개를 보고 떠오르는 것을 고름 (기획안 3.4). 화면 순서는 암산 앞
UPDATE "question_categories" SET "sort_order" = 10 WHERE "code" = 'math';
INSERT INTO "question_categories" ("code", "name", "category_group", "is_auto_generated", "sort_order") VALUES
  ('association', '연상 퀴즈', 'general', false, 9);
