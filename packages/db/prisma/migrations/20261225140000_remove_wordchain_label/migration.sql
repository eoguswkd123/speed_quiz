-- 앱이 문제 위에 카테고리 이름을 보여 주므로, 이미 만든 끝말잇기 문제의 첫 줄 "끝말잇기"를 지움 (두 번 보이지 않게)
UPDATE "questions" SET "question_text" = replace("question_text", E'끝말잇기\n', '')
WHERE "category_code" = 'wordchain' AND "question_text" LIKE E'끝말잇기\n%';
