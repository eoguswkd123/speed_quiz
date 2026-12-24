/** 검수: 한 문제씩 보고 승인·탈락 (기획안 8.5). 한 문제에 약 1분을 목표로 키보드만으로 진행할 수 있게 함 */
import type { AdminQuestion, CategoryCount } from '@speed-quiz/protocol/src/admin';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';

import { api, messageOf } from './api';
import { EditForm } from './edit-form';
import { PendingList } from './pending-list';

const REASONS = [
  '정답이 둘 이상',
  '너무 쉬움',
  '너무 어려움',
  '애매함',
  '재미없음',
  '부적절한 내용',
];
/** 이보다 오래 멈춰 있던 시간은 자리를 비운 것으로 보고 평균에서 뺌 */
const IDLE_MS = 5 * 60_000;

type Mode = 'view' | 'edit' | 'reject';
interface Done {
  question: AdminQuestion;
  approved: boolean;
}

export function ReviewPage({ counts, onChanged }: { counts: CategoryCount[]; onChanged: () => Promise<void> }) {
  const [category, setCategory] = useState('');
  const [queue, setQueue] = useState<AdminQuestion[] | null>(null);
  const [done, setDone] = useState<Done[]>([]);
  const [mode, setMode] = useState<Mode>('view');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);
  const [time, setTime] = useState({ ms: 0, count: 0 });
  const shownAt = useRef(0);
  const question = queue?.[0];

  const load = useCallback(async () => {
    try {
      setQueue(await api.pending(category));
    } catch (e) {
      setNotice({ text: messageOf(e), isError: true });
    }
  }, [category]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    shownAt.current = performance.now();
  }, [question?.id]);

  /** 누르는 동안 다시 누르지 못하게 하고, 실패하면 이유를 보여 줌 */
  async function run(job: () => Promise<string | null>) {
    if (busy) return;
    setBusy(true);
    try {
      const text = await job();
      setNotice(text ? { text, isError: false } : null);
    } catch (e) {
      setNotice({ text: messageOf(e), isError: true });
    } finally {
      setBusy(false);
    }
  }

  const review = (rejectReason: string | null) =>
    run(async () => {
      if (!question) return null;
      const spent = performance.now() - shownAt.current;
      await api.review(question.id, rejectReason);
      if (spent < IDLE_MS) setTime((t) => ({ ms: t.ms + spent, count: t.count + 1 }));
      setDone((d) => [...d, { question, approved: rejectReason === null }]);
      setQueue((q) => q!.slice(1));
      setMode('view');
      void onChanged();
      return null;
    });
  const later = () => {
    setQueue((q) => (q && q.length > 1 ? [...q.slice(1), q[0]!] : q));
    setNotice(null);
  };
  const undo = () =>
    run(async () => {
      const last = done.at(-1);
      if (!last) return null;
      await api.undo(last.question.id);
      setDone((d) => d.slice(0, -1));
      setQueue((q) => [{ ...last.question, rejectReason: null }, ...(q ?? [])]);
      setMode('view');
      void onChanged();
      return '방금 검수한 문제를 되돌렸습니다';
    });
  const search = () => {
    if (!question) return;
    const words = `${question.text} ${question.choices[question.answerNo - 1]}`;
    window.open(`https://www.google.com/search?q=${encodeURIComponent(words)}`, '_blank', 'noopener,noreferrer');
  };

  // 한글 입력 상태에서도 되도록 글자가 아니라 자판 위치(code)로 확인
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Escape') return setMode('view');
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return;
    if (mode === 'edit') return;
    if (mode === 'reject') {
      const reason = REASONS[Number(/^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1]) - 1];
      if (reason) {
        e.preventDefault();
        void review(reason);
      }
      return;
    }
    const actions: Record<string, () => unknown> = {
      KeyA: () => review(null),
      KeyR: () => question && setMode('reject'),
      KeyE: () => question && setMode('edit'),
      KeyS: later,
      KeyG: search,
      KeyZ: undo,
    };
    const action = actions[e.code];
    if (!action) return;
    e.preventDefault(); // 누른 글자가 새로 열린 입력칸에 들어가지 않게
    void action();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const nameOf = (code: string) => counts.find((c) => c.code === code)?.name ?? code;
  const approved = done.filter((d) => d.approved).length;

  return (
    <div className="review">
      <section>
        <div className="actions filter">
          <label>
            카테고리{' '}
            <select
              value={category}
              onChange={(e) => {
                setQueue(null);
                setMode('view');
                setCategory(e.target.value);
                e.target.blur(); // 고른 뒤 바로 단축키를 쓸 수 있게
              }}>
              <option value="">전체 ({counts.reduce((n, c) => n + c.pending, 0).toLocaleString()})</option>
              {counts.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.pending.toLocaleString()})
                </option>
              ))}
            </select>
          </label>
          <p className="muted done">
            이번에 검수: 승인 {approved} · 탈락 {done.length - approved}
            {time.count > 0 && ` · 문제당 평균 ${Math.round(time.ms / time.count / 1000)}초`}
          </p>
        </div>

        {notice && (
          <p className={notice.isError ? 'error' : 'info'} role="status">
            {notice.text}
          </p>
        )}
        {!queue && !notice && <p className="muted">불러오는 중…</p>}
        {queue?.length === 0 && <Empty hasDone={approved > 0} />}

        {question && mode === 'edit' && (
          <EditForm
            key={question.id}
            question={question}
            counts={counts}
            onCancel={() => setMode('view')}
            onSaved={(q) => {
              setQueue((list) => [q, ...list!.slice(1)]);
              setMode('view');
              setNotice({ text: '고쳤습니다. 다시 보고 승인해 주세요', isError: false });
            }}
          />
        )}
        {question && mode !== 'edit' && (
          <article className="card">
            <p className="muted">
              {nameOf(question.category)} · 난이도 {question.difficulty} · 남은 문제 {queue!.length}
            </p>
            <h2>{question.text}</h2>
            <ol className="choices">
              {question.choices.map((c, i) => (
                <li key={i} className={i + 1 === question.answerNo ? 'answer' : undefined}>
                  {c}
                  {i + 1 === question.answerNo && <strong>정답</strong>}
                </li>
              ))}
            </ol>
            <dl>
              <dt>근거</dt>
              <dd>{question.aiReason ?? '없음'}</dd>
              <dt>풀이 (사용자에게 보임)</dt>
              <dd>{question.explanation ?? '없음'}</dd>
            </dl>

            {mode === 'view' ? (
              <div className="actions">
                <button type="button" className="approve" disabled={busy} onClick={() => void review(null)}>
                  승인 <kbd>A</kbd>
                </button>
                <button type="button" className="reject" disabled={busy} onClick={() => setMode('reject')}>
                  탈락 <kbd>R</kbd>
                </button>
                <button type="button" disabled={busy} onClick={() => setMode('edit')}>
                  고치기 <kbd>E</kbd>
                </button>
                <button type="button" disabled={busy || queue!.length < 2} onClick={later}>
                  나중에 <kbd>S</kbd>
                </button>
                <button type="button" onClick={search}>
                  구글 검색 <kbd>G</kbd>
                </button>
              </div>
            ) : (
              <RejectForm key={question.id} busy={busy} onSubmit={(r) => void review(r)} onCancel={() => setMode('view')} />
            )}
          </article>
        )}
        {queue && queue.length > 1 && mode !== 'edit' && (
          <PendingList
            key={category}
            queue={queue}
            nameOf={nameOf}
            onPick={(picked) => {
              setQueue((q) => [picked, ...q!.filter((x) => x.id !== picked.id)]);
              setMode('view');
              setNotice(null);
              window.scrollTo(0, 0);
            }}
          />
        )}
      </section>
    </div>
  );
}

function RejectForm({ busy, onSubmit, onCancel }: { busy: boolean; onSubmit: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <form
      className="reasons"
      onSubmit={(e) => {
        e.preventDefault();
        if (reason.trim()) onSubmit(reason.trim());
      }}>
      <h3>탈락 사유</h3>
      <div className="actions">
        {REASONS.map((r, i) => (
          <button key={r} type="button" disabled={busy} onClick={() => onSubmit(r)}>
            {r} <kbd>{i + 1}</kbd>
          </button>
        ))}
      </div>
      <div className="actions">
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="직접 입력" aria-label="탈락 사유 직접 입력" />
        <button type="submit" className="reject" disabled={busy || !reason.trim()}>
          탈락
        </button>
        <button type="button" onClick={onCancel}>
          취소 <kbd>Esc</kbd>
        </button>
      </div>
    </form>
  );
}

function Empty({ hasDone }: { hasDone: boolean }) {
  return (
    <div className="card">
      <h2>검수할 문제가 없습니다</h2>
      <p>'문제 등록'에서 파일을 올리면 여기에 나옵니다.</p>
      {hasDone && <p>방금 승인한 문제는 지금부터 게임에 나올 수 있습니다.</p>}
    </div>
  );
}
