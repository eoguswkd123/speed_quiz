/** 검수 중 문구·정답 고치기. 규칙 검사는 서버가 등록할 때와 똑같이 함 */
import type { AdminQuestion, CategoryCount, QuestionDraft } from '@speed-quiz/protocol/src/admin';
import { useState } from 'react';

import { api, messageOf } from './api';

interface Props {
  question: AdminQuestion;
  counts: CategoryCount[];
  onSaved: (q: AdminQuestion) => void;
  onCancel: () => void;
}

export function EditForm({ question, counts, onSaved, onCancel }: Props) {
  const { id, rejectReason: _, ...initial } = question;
  const [draft, setDraft] = useState<QuestionDraft>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const change = (over: Partial<QuestionDraft>) => setDraft((d) => ({ ...d, ...over }));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.save(id, draft));
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  return (
    <form
      className="card edit"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}>
      <label>
        질문 ({[...draft.text].length}/30자)
        <input value={draft.text} onChange={(e) => change({ text: e.target.value })} autoFocus />
      </label>
      <fieldset>
        <legend>보기 (10자까지, 정답을 선택)</legend>
        {draft.choices.map((c, i) => (
          <div key={i} className="choice">
            <input type="radio" name="answer" checked={draft.answerNo === i + 1} onChange={() => change({ answerNo: i + 1 })} aria-label={`${i + 1}번이 정답`} />
            <input value={c} onChange={(e) => change({ choices: draft.choices.map((x, n) => (n === i ? e.target.value : x)) })} aria-label={`보기 ${i + 1}`} />
          </div>
        ))}
      </fieldset>
      <label>
        근거
        <textarea rows={2} value={draft.aiReason ?? ''} onChange={(e) => change({ aiReason: e.target.value })} />
      </label>
      <label>
        풀이 (사용자에게 보임, 없으면 비움)
        <textarea rows={2} value={draft.explanation ?? ''} onChange={(e) => change({ explanation: e.target.value })} />
      </label>
      <div className="bar">
        <label>
          카테고리{' '}
          <select value={draft.category} onChange={(e) => change({ category: e.target.value })}>
            {counts.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          난이도{' '}
          <select value={draft.difficulty} onChange={(e) => change({ difficulty: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5].map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="approve" disabled={busy}>
          저장
        </button>
        <button type="button" onClick={onCancel}>
          취소 <kbd>Esc</kbd>
        </button>
      </div>
    </form>
  );
}
