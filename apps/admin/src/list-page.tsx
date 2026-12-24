/** 문제 목록 탭: 승인, 신고·출제 중지, 탈락 */
import type { CategoryCount, ListedQuestion } from '@speed-quiz/protocol/src/admin';
import { Fragment, useEffect, useState, type ReactNode } from 'react';

import { api, messageOf } from './api';
import { PAGE_SIZE, Pager } from './pager';
import { RejectForm } from './reject-form';
import { ResolvePanel } from './resolve-panel';

export type ListKind = 'approved' | 'reported' | 'rejected';

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('ko-KR') : '-');
const correctRate = (q: ListedQuestion) =>
  q.answerCount ? `${Math.round((q.correctCount / q.answerCount) * 100)}% (${q.answerCount}명)` : '-';
const reports = (q: ListedQuestion) =>
  [q.reports.error && `문제 오류 ${q.reports.error}건`, q.reports.inappropriate && `부적절한 내용 ${q.reports.inappropriate}건`]
    .filter(Boolean)
    .join(', ') || '없음';

interface View {
  title: string;
  help: string;
  empty: string;
  columns: [string, (q: ListedQuestion) => ReactNode][];
}
/** 글이 길 수 있어 줄을 바꿔도 되는 칸 */
const LONG_COLUMNS = new Set(['신고', '멈춘 이유', '사유']);
const VIEWS: Record<ListKind, View> = {
  approved: {
    title: '승인된 문제',
    help: '게임에 나오는 문제입니다. 탈락을 누르고 사유를 고르면 게임에서 빠지고 탈락 목록으로 옮겨집니다.',
    empty: '승인된 문제가 없습니다.',
    columns: [
      ['출제', (q) => `${q.servedCount}회`],
      ['정답률', correctRate],
      ['승인일', (q) => date(q.reviewedAt)],
    ],
  },
  reported: {
    title: '신고·출제 중지',
    help: '신고가 3건 쌓이거나 정답률이 너무 높거나 낮으면 게임에서 빠집니다. 신고가 1~2건이면 확인할 때까지 계속 나옵니다. 처리를 누르면 다시 내거나, 검수로 보내 고치거나, 삭제할 수 있습니다.',
    empty: '신고되거나 출제가 멈춘 문제가 없습니다.',
    columns: [
      ['상태', (q) => (q.paused ? <strong className="bad">출제 중지</strong> : '출제 중')],
      ['신고', reports],
      ['멈춘 이유', (q) => (q.paused ? (q.pauseReason ?? '-') : '-')],
      ['정답률', correctRate],
    ],
  },
  rejected: {
    title: '탈락한 문제',
    help: '탈락시켰거나 신고로 삭제한 문제입니다. 최근 200개까지 보입니다.',
    empty: '탈락한 문제가 없습니다.',
    columns: [
      ['사유', (q) => q.rejectReason],
      ['탈락일', (q) => date(q.reviewedAt)],
    ],
  },
};

const reviewedTime = (q: ListedQuestion) => (q.reviewedAt ? Date.parse(q.reviewedAt) : 0);
/** 아직 답한 사람이 없으면 정답률이 없으므로 어느 쪽으로 정렬해도 맨 뒤 */
const byRate = (direction: 1 | -1) => (a: ListedQuestion, b: ListedQuestion) => {
  if (!a.answerCount || !b.answerCount) return Number(!a.answerCount) - Number(!b.answerCount);
  return direction * (a.correctCount / a.answerCount - b.correctCount / b.answerCount);
};
/** 승인 목록의 정렬. 값이 같으면 최근에 승인한 것부터 (서버가 주는 순서) */
const SORTS: Record<string, { label: string; compare: (a: ListedQuestion, b: ListedQuestion) => number }> = {
  servedMost: { label: '출제 많은 순', compare: (a, b) => b.servedCount - a.servedCount },
  servedLeast: { label: '출제 적은 순', compare: (a, b) => a.servedCount - b.servedCount },
  rateHigh: { label: '정답률 높은 순', compare: byRate(-1) },
  rateLow: { label: '정답률 낮은 순', compare: byRate(1) },
  newest: { label: '최신 승인일순', compare: (a, b) => reviewedTime(b) - reviewedTime(a) },
  oldest: { label: '오래된 승인일순', compare: (a, b) => reviewedTime(a) - reviewedTime(b) },
};

export function ListPage({ kind, counts, onChanged }: { kind: ListKind; counts: CategoryCount[]; onChanged: () => Promise<void> }) {
  const view = VIEWS[kind];
  const [list, setList] = useState<ListedQuestion[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [category, setCategory] = useState('');
  const [word, setWord] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  /** 처리하거나 탈락시키는 화면을 펼친 문제 */
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const action = { approved: '탈락', reported: '처리', rejected: null }[kind];
  useEffect(() => {
    api.list(kind).then(setList, (e: unknown) => setMessage(messageOf(e)));
  }, [kind]);

  const nameOf = (code: string) => counts.find((c) => c.code === code)?.name ?? code;
  const found = (list ?? []).filter(
    (q) => (!category || q.category === category) && [q.text, ...q.choices].some((t) => t.toLowerCase().includes(word.trim().toLowerCase())),
  );

  const sorted = kind === 'approved' ? [...found].sort(SORTS[sort]!.compare) : found;
  // 처리해서 줄이 줄면 마지막 페이지가 없어질 수 있음
  const pages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const first = (current - 1) * PAGE_SIZE;
  const shown =
    pages > 1 && found.length === list?.length
      ? `${(first + 1).toLocaleString()}~${Math.min(first + PAGE_SIZE, found.length).toLocaleString()}`
      : found.length.toLocaleString();
  const turn = (to: number) => {
    setPage(to);
    setOpenId(null);
    window.scrollTo(0, 0);
  };

  const resolved = (id: string, text: string) => {
    setList((qs) => qs!.filter((q) => q.id !== id));
    setOpenId(null);
    setMessage(text);
    void onChanged();
  };

  const reject = async (q: ListedQuestion, reason: string) => {
    setBusy(true);
    try {
      await api.reject(q.id, reason);
      resolved(q.id, `"${q.text}" 탈락 목록으로 옮겼습니다 (${reason})`);
    } catch (e) {
      setMessage(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <div className="list-head">
        <div>
          <h2>{view.title}</h2>
          <p className="muted">{view.help}</p>
        </div>
        {list && <Summary list={list} counts={counts} />}
      </div>
      <div className="bar list-filter">
        <div className="actions">
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            aria-label="카테고리">
            <option value="">전체 카테고리</option>
            {counts.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
          {kind === 'approved' && (
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
              aria-label="정렬">
              {Object.entries(SORTS).map(([value, { label }]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
          <input
            type="search"
            value={word}
            onChange={(e) => {
              setWord(e.target.value);
              setPage(1);
            }}
            placeholder="질문이나 보기 검색"
            aria-label="질문이나 보기 검색"
          />
        </div>
        {list && (
          <span>
            전체 {list.length.toLocaleString()}개 중 {shown}개
          </span>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {!list && !message && <p className="muted">불러오는 중…</p>}
      {list?.length === 0 && <p className="muted">{view.empty}</p>}
      {list && list.length > 0 && found.length === 0 && <p className="muted">찾는 문제가 없습니다.</p>}
      {found.length > 0 && (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>번호</th>
                <th>카테고리</th>
                <th>질문</th>
                <th>보기</th>
                {view.columns.map(([name]) => (
                  <th key={name}>{name}</th>
                ))}
                {action && <th>{action}</th>}
              </tr>
            </thead>
            <tbody>
              {sorted.slice(first, first + PAGE_SIZE).map((q, i) => (
                <Fragment key={q.id}>
                  <tr>
                    <td className="no">{(first + i + 1).toLocaleString()}</td>
                    <td>{nameOf(q.category)}</td>
                    <td>{q.text}</td>
                    <td>
                      {q.choices.map((c, n) => (
                        <span key={n} className={n + 1 === q.answerNo ? 'pick good' : 'pick'}>
                          {c}
                        </span>
                      ))}
                    </td>
                    {view.columns.map(([name, cell]) => (
                      <td key={name} className={LONG_COLUMNS.has(name) ? undefined : 'one-line'}>
                        {cell(q)}
                      </td>
                    ))}
                    {action && (
                      <td>
                        <button type="button" className={kind === 'approved' ? 'small reject' : 'small'} disabled={busy} aria-expanded={openId === q.id} onClick={() => setOpenId(openId === q.id ? null : q.id)}>
                          {openId === q.id ? '닫기' : action}
                        </button>
                      </td>
                    )}
                  </tr>
                  {openId === q.id && (
                    <tr>
                      <td colSpan={view.columns.length + 5}>
                        {kind === 'approved' ? (
                          <RejectForm busy={busy} onSubmit={(reason) => void reject(q, reason)} onCancel={() => setOpenId(null)} />
                        ) : (
                          <ResolvePanel question={q} isAuto={counts.some((c) => c.code === q.category && c.isAutoGenerated)} onDone={(text) => resolved(q.id, text)} />
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={current} pages={pages} onTurn={turn} />
    </section>
  );
}

/** 카테고리별 개수와 비율. 검색이나 카테고리 선택과 상관없이 이 탭의 전체 기준 */
function Summary({ list, counts }: { list: ListedQuestion[]; counts: CategoryCount[] }) {
  const rows = counts.map((c) => ({ ...c, count: list.filter((q) => q.category === c.code).length }));
  return (
    <div className="summary">
      <table aria-label="카테고리별 개수와 비율">
        <thead>
          <tr>
            <th scope="row">카테고리</th>
            {rows.map((c) => (
              <th key={c.code} scope="col">
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">개수</th>
            {rows.map((c) => (
              <td key={c.code}>{c.count.toLocaleString()}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">비율</th>
            {rows.map((c) => (
              <td key={c.code}>{list.length ? Math.round((c.count / list.length) * 100) : 0}%</td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
