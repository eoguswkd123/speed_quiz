/** 신고된 문제 처리: 문제없음 / 검수로 보내기 / 삭제 (기획안 8.4). 뒤의 둘은 점수를 되돌릴 수 없어 한 번 더 확인 */
import type { ListedQuestion, ResolveRequest } from '@speed-quiz/protocol/src/admin';
import { useState } from 'react';

import { api, messageOf } from './api';

const CONFIRM = {
  review: {
    ask: '검수로 보낼까요? 검수 탭에서 질문, 보기, 정답을 고쳐 다시 승인할 때까지 게임에 나오지 않습니다.',
    button: '검수로 보내고 점수 취소',
    done: '검수로 보냈습니다',
  },
  void: { ask: '이 문제를 삭제할까요?', button: '삭제하고 점수 취소', done: '삭제했습니다' },
};

interface Props {
  question: ListedQuestion;
  /** 자동으로 만든 문제는 검수로 보내지 않음 */
  isAuto: boolean;
  onDone: (message: string) => void;
}

export function ResolvePanel({ question, isAuto, onDone }: Props) {
  const [confirming, setConfirming] = useState<keyof typeof CONFIRM | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function resolve(type: ResolveRequest['type']) {
    setBusy(true);
    setError(null);
    try {
      const voided = await api.resolve(question.id, { type });
      const result = type === 'keep' ? '문제없음으로 처리했습니다' : `${CONFIRM[type].done}. 오늘 ${voided}회차의 점수를 취소했습니다`;
      onDone(`"${question.text}" ${result}`);
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      {confirming ? (
        <>
          <p className="bad">{CONFIRM[confirming].ask} 오늘 이 문제로 얻은 점수가 모두 취소되고, 점수는 되돌릴 수 없습니다.</p>
          <div className="actions">
            <button type="button" className={confirming === 'void' ? 'reject' : 'approve'} disabled={busy} onClick={() => void resolve(confirming)}>
              {CONFIRM[confirming].button}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirming(null);
                setError(null);
              }}>
              뒤로
            </button>
          </div>
        </>
      ) : (
        <>
          <dl>
            <dt>근거</dt>
            <dd>{question.aiReason ?? '없음'}</dd>
            <dt>풀이 (사용자에게 보임)</dt>
            <dd>{question.explanation ?? '없음'}</dd>
          </dl>
          <div className="actions">
            <button type="button" className="approve" disabled={busy} onClick={() => void resolve('keep')}>
              문제없음
            </button>
            <button type="button" disabled={busy || isAuto} onClick={() => setConfirming('review')}>
              검수로 보내기
            </button>
            <button type="button" className="reject" disabled={busy} onClick={() => setConfirming('void')}>
              삭제
            </button>
          </div>
          {isAuto && <p className="muted">자동으로 만든 문제는 검수로 보내지 않습니다.</p>}
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
