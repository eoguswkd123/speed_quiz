/** 문제 목록 탭: 승인, 신고·출제 중지, 탈락 */
import type { CategoryCount, ListedQuestion } from '@speed-quiz/protocol/src/admin';
import { Fragment, useEffect, useState, type ReactNode } from 'react';

import { api, messageOf } from './api';
import { ResolvePanel } from './resolve-panel';

export type ListKind = 'approved' | 'reported' | 'rejected';

/** 한 번에 그리는 줄 수. 나머지는 검색으로 찾음 */
const MAX_ROWS = 200;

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
const VIEWS: Record<ListKind, View> = {
  approved: {
    title: '승인된 문제',
    help: '게임에 나오는 문제입니다. 최근에 승인한 것부터 보입니다.',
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
    help: '검수에서 탈락했거나 신고로 삭제한 문제입니다. 최근 200개까지 보입니다.',
    empty: '탈락한 문제가 없습니다.',
    columns: [
      ['사유', (q) => q.rejectReason],
      ['탈락일', (q) => date(q.reviewedAt)],
    ],
  },
};

export function ListPage({ kind, counts, onChanged }: { kind: ListKind; counts: CategoryCount[]; onChanged: () => Promise<void> }) {
  const view = VIEWS[kind];
  const [list, setList] = useState<ListedQuestion[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [category, setCategory] = useState('');
  const [word, setWord] = useState('');
  /** 처리 화면을 펼친 문제 */
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    api.list(kind).then(setList, (e: unknown) => setMessage(messageOf(e)));
  }, [kind]);

  const nameOf = (code: string) => counts.find((c) => c.code === code)?.name ?? code;
  const found = (list ?? []).filter(
    (q) => (!category || q.category === category) && [q.text, ...q.choices].some((t) => t.toLowerCase().includes(word.trim().toLowerCase())),
  );

  const resolved = (id: string, text: string) => {
    setList((qs) => qs!.filter((q) => q.id !== id));
    setOpenId(null);
    setMessage(text);
    void onChanged();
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
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="카테고리">
            <option value="">전체 카테고리</option>
            {counts.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
          <input type="search" value={word} onChange={(e) => setWord(e.target.value)} placeholder="질문이나 보기 검색" aria-label="질문이나 보기 검색" />
        </div>
        {list && <span>{found.length.toLocaleString()}개</span>}
      </div>
      {message && <p role="status">{message}</p>}
      {!list && !message && <p className="muted">불러오는 중…</p>}
      {list?.length === 0 && <p className="muted">{view.empty}</p>}
      {found.length > MAX_ROWS && <p className="muted">{MAX_ROWS}개만 보입니다. 검색으로 좁혀 주세요</p>}
      {found.length > 0 && (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>카테고리</th>
                <th>질문</th>
                <th>보기</th>
                {view.columns.map(([name]) => (
                  <th key={name}>{name}</th>
                ))}
                {kind === 'reported' && <th>처리</th>}
              </tr>
            </thead>
            <tbody>
              {found.slice(0, MAX_ROWS).map((q) => (
                <Fragment key={q.id}>
                  <tr>
                    <td>{nameOf(q.category)}</td>
                    <td>{q.text}</td>
                    <td>
                      {q.choices.map((c, i) => (
                        <span key={i} className={i + 1 === q.answerNo ? 'pick good' : 'pick'}>
                          {c}
                        </span>
                      ))}
                    </td>
                    {view.columns.map(([name, cell]) => (
                      <td key={name}>{cell(q)}</td>
                    ))}
                    {kind === 'reported' && (
                      <td>
                        <button type="button" className="small" aria-expanded={openId === q.id} onClick={() => setOpenId(openId === q.id ? null : q.id)}>
                          {openId === q.id ? '닫기' : '처리'}
                        </button>
                      </td>
                    )}
                  </tr>
                  {openId === q.id && (
                    <tr>
                      <td colSpan={view.columns.length + 4}>
                        <ResolvePanel question={q} onDone={(text) => resolved(q.id, text)} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
