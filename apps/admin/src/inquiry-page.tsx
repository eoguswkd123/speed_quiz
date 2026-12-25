/** 문의: 답변을 기다리는 것부터 보고 답함 (기획안 8.4). 보낸 사람의 기록도 바로 확인하고 처리할 수 있음 */
import { INQUIRY_MAX, USER_STATUS_LABEL } from '@speed-quiz/protocol';
import type { AdminInquiry, InquiryKind } from '@speed-quiz/protocol/src/admin';
import { useEffect, useState } from 'react';

import { api, messageOf } from './api';
import { PAGE_SIZE, Pager } from './pager';
import { dateTime } from './time';
import { UserPanel } from './user-panel';

const KINDS: Record<InquiryKind, string> = { waiting: '답변 대기', done: '처리한 문의' };
const EMPTY: Record<InquiryKind, string> = { waiting: '답변을 기다리는 문의가 없습니다.', done: '처리한 문의가 없습니다.' };

/** waiting: 답변 대기 건수. 새 문의가 와서 바뀌면 목록도 새로 받음 */
export function InquiryPage({ waiting, onChanged }: { waiting: number; onChanged: () => void }) {
  const [kind, setKind] = useState<InquiryKind>('waiting');
  const [inquiries, setInquiries] = useState<AdminInquiry[] | null>(null);
  const [page, setPage] = useState(1);
  /** 답변을 쓰고 있는 문의 */
  const [writingId, setWritingId] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  /** 보낸 사람의 기록을 펼친 문의 */
  const [recordId, setRecordId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 처리한 뒤 목록을 새로 받게 함 */
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let ignore = false; // 늦게 온 이전 목록은 버림
    api.inquiries(kind).then(
      (list) => {
        if (!ignore) setInquiries(list);
      },
      (e: unknown) => {
        if (!ignore) setError(messageOf(e));
      },
    );
    return () => {
      ignore = true;
    };
  }, [kind, version, waiting]);

  const changed = () => {
    setVersion((v) => v + 1);
    onChanged();
  };

  /** text가 null이면 답변 없이 끝냄 */
  async function save(q: AdminInquiry, text: string | null) {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      await api.replyInquiry(q.id, text, q.resolvedAt);
      setWritingId(null);
      setMessage(text === null ? `${q.nickname}: 답변 없이 끝냈습니다` : `${q.nickname}: 답변을 보냈습니다. 앱 알림에 보입니다`);
    } catch (e) {
      setError(messageOf(e));
    }
    changed();
    setBusy(false);
  }

  const pages = Math.max(1, Math.ceil((inquiries?.length ?? 0) / PAGE_SIZE));
  const current = Math.min(page, pages);
  const first = (current - 1) * PAGE_SIZE;

  return (
    <section className="card">
      <div className="list-head">
        <div>
          <h2>문의</h2>
          <p className="muted">답변은 보낸 사람의 앱 알림에 그대로 보입니다. 영업일 3일 안에 답해 주세요.</p>
        </div>
      </div>
      <div className="bar list-filter">
        <select
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as InquiryKind);
            setInquiries(null);
            setPage(1);
            setWritingId(null);
            setRecordId(null);
            setMessage(null);
            setError(null);
          }}
          aria-label="문의 종류">
          {Object.entries(KINDS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {inquiries && <span>전체 {inquiries.length.toLocaleString()}건</span>}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="info" role="status">
          {message}
        </p>
      )}
      {!inquiries && !error && <p className="muted">불러오는 중…</p>}
      {inquiries?.length === 0 && <p className="muted">{EMPTY[kind]}</p>}
      {inquiries?.slice(first, first + PAGE_SIZE).map((q, i) => (
        <article key={q.id} className="notice">
          <h3>
            <span className="muted">{(first + i + 1).toLocaleString()}.</span> {q.nickname}
            {q.userStatus !== 'active' && <span className="bad"> ({USER_STATUS_LABEL[q.userStatus]})</span>}
          </h3>
          <p>{q.body}</p>
          {q.reply !== null && <p className="reply">{q.reply}</p>}
          <div className="bar">
            <span className="muted done">
              {dateTime(q.createdAt)} 문의 · 앱 {q.appVersion || '버전 모름'}
              {q.resolvedAt && ` · ${dateTime(q.resolvedAt)} ${q.reply === null ? '답변 없이 끝냄' : '답변'}`}
            </span>
            <span className="actions">
              <button type="button" className="small" aria-expanded={recordId === q.id} onClick={() => setRecordId(recordId === q.id ? null : q.id)}>
                {recordId === q.id ? '기록 닫기' : '사용자 기록'}
              </button>
              {writingId !== q.id && (
                <button
                  type="button"
                  className="small"
                  disabled={busy}
                  onClick={() => {
                    setWritingId(q.id);
                    setReply(q.reply ?? '');
                    setMessage(null);
                    setError(null);
                  }}>
                  {q.reply === null ? '답변 쓰기' : '답변 고치기'}
                </button>
              )}
            </span>
          </div>
          {writingId === q.id && (
            <form
              className="edit confirm"
              onSubmit={(e) => {
                e.preventDefault();
                void save(q, reply);
              }}>
              <label>
                답변 ({reply.length}/{INQUIRY_MAX.toLocaleString()})
                <textarea autoFocus rows={4} value={reply} maxLength={INQUIRY_MAX} onChange={(e) => setReply(e.target.value)} />
              </label>
              <div className="actions">
                <button type="submit" className="approve" disabled={busy || !reply.trim()}>
                  답변 보내기
                </button>
                {!q.resolvedAt && (
                  <button type="button" disabled={busy} onClick={() => void save(q, null)}>
                    답변 없이 끝내기
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => setWritingId(null)}>
                  뒤로
                </button>
              </div>
            </form>
          )}
          {recordId === q.id && (
            <UserPanel
              id={q.userId}
              onChanged={(text, removed) => {
                setMessage(text);
                setError(null);
                changed();
                if (removed) setRecordId(null);
              }}
            />
          )}
        </article>
      ))}
      <Pager
        page={current}
        pages={pages}
        onTurn={(next) => {
          setPage(next);
          window.scrollTo(0, 0);
        }}
      />
    </section>
  );
}
