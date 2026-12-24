/** 목록 아래 페이지 버튼: 이전, 숫자, 다음. 페이지가 많으면 지금 페이지 주변 5개와 처음·마지막만 보임 */
const AROUND = 5;
/** 모든 목록에서 한 페이지에 보이는 줄 수 */
export const PAGE_SIZE = 100;

export function Pager({ page, pages, onTurn }: { page: number; pages: number; onTurn: (page: number) => void }) {
  if (pages <= 1) return null;
  const start = Math.max(1, Math.min(page - Math.floor(AROUND / 2), pages - AROUND + 1));
  const end = Math.min(pages, start + AROUND - 1);
  const number = (n: number) => (
    <button key={n} type="button" aria-label={`${n}페이지`} aria-current={n === page ? 'page' : undefined} onClick={() => onTurn(n)}>
      {n}
    </button>
  );
  return (
    <div className="pager" role="navigation" aria-label="페이지">
      <button type="button" disabled={page <= 1} onClick={() => onTurn(page - 1)}>
        이전
      </button>
      {start > 1 && number(1)}
      {start > 2 && <span>…</span>}
      {Array.from({ length: end - start + 1 }, (_, i) => number(start + i))}
      {end < pages - 1 && <span>…</span>}
      {end < pages && number(pages)}
      <button type="button" disabled={page >= pages} onClick={() => onTurn(page + 1)}>
        다음
      </button>
    </div>
  );
}
