/** 공지: 쓰기 → 확인 → 올리기, 올린 공지 내리기 (기획안 9.5). 모든 사용자에게 보이므로 올리기와 내리기는 한 번 더 확인 */
import type { NoticeItem } from '@speed-quiz/protocol';
import { NOTICE_BODY_MAX, NOTICE_TITLE_MAX } from '@speed-quiz/protocol/src/admin';
import { useCallback, useEffect, useState } from 'react';

import { api, messageOf } from './api';
import { PAGE_SIZE, Pager } from './pager';
import { dateTime } from './time';

export function NoticePage() {
  const [notices, setNotices] = useState<NoticeItem[] | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  /** 확인 중인 일: 'add'는 올리기, 그 밖에는 내릴 공지의 id */
  const [confirming, setConfirming] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setNotices(await api.notices());
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const confirm = (what: string | null) => {
    setConfirming(what);
    setMessage(null);
    setError(null);
  };

  async function run(job: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    try {
      await job();
      setConfirming(null);
      setMessage(done);
    } catch (e) {
      setError(messageOf(e));
    }
    await load();
    setBusy(false);
  }

  const pages = Math.max(1, Math.ceil((notices?.length ?? 0) / PAGE_SIZE));
  const current = Math.min(page, pages);
  const first = (current - 1) * PAGE_SIZE;

  const add = () =>
    run(async () => {
      await api.addNotice({ title, body });
      setTitle('');
      setBody('');
    }, '공지를 올렸습니다. 게임 중인 사용자에게는 30초 안에 알려집니다');

  return (
    <>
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
      {confirming === 'add' ? (
        <section className="card">
          <h2>이대로 올릴까요?</h2>
          <article className="notice">
            <h3>{title.trim()}</h3>
            <p>{body.trim()}</p>
          </article>
          <p className="bad">모든 사용자의 알림 화면에 보이고, 대기 화면에는 3일 동안 나옵니다. 올린 뒤에는 고칠 수 없고, 내리고 다시 올려야 합니다.</p>
          <div className="actions">
            <button type="button" className="approve" disabled={busy} onClick={() => void add()}>
              모두에게 올리기
            </button>
            <button type="button" disabled={busy} onClick={() => confirm(null)}>
              뒤로
            </button>
          </div>
        </section>
      ) : (
        <form
          className="card edit"
          onSubmit={(e) => {
            e.preventDefault();
            confirm('add');
          }}>
          <h2>공지 쓰기</h2>
          <label>
            제목 ({title.length}/{NOTICE_TITLE_MAX})
            <input value={title} maxLength={NOTICE_TITLE_MAX} placeholder="예: 서버 점검 안내" onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            내용 ({body.length}/{NOTICE_BODY_MAX.toLocaleString()})
            <textarea
              rows={5}
              value={body}
              maxLength={NOTICE_BODY_MAX}
              placeholder="예: 오늘 밤 12시부터 10분 동안 점검합니다."
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
          <div className="actions">
            <button type="submit" className="approve" disabled={busy || !title.trim() || !body.trim()}>
              올리기
            </button>
          </div>
        </form>
      )}

      <section className="card">
        <h2>올린 공지{notices && ` ${notices.length}개`}</h2>
        {!notices && !error && <p className="muted">불러오는 중…</p>}
        {notices?.length === 0 && <p className="muted">올린 공지가 없습니다.</p>}
        {notices?.slice(first, first + PAGE_SIZE).map((n, i) => (
          <article key={n.id} className="notice">
            <h3>
              <span className="muted">{(first + i + 1).toLocaleString()}.</span> {n.title}
            </h3>
            <p>{n.body}</p>
            <div className="bar">
              <span className="muted done">{dateTime(n.createdAt)}</span>
              {confirming === n.id ? (
                <span className="actions">
                  <span className="bad">이 공지를 내릴까요? 되돌릴 수 없습니다.</span>
                  <button
                    type="button"
                    className="reject small"
                    disabled={busy}
                    onClick={() => void run(() => api.deleteNotice(n.id), `"${n.title}" 공지를 내렸습니다`)}>
                    내리기
                  </button>
                  <button type="button" className="small" disabled={busy} onClick={() => confirm(null)}>
                    뒤로
                  </button>
                </span>
              ) : (
                <button type="button" className="small" disabled={busy} onClick={() => confirm(n.id)}>
                  내리기
                </button>
              )}
            </div>
          </article>
        ))}
        <Pager page={current} pages={pages} onTurn={setPage} />
      </section>
    </>
  );
}
