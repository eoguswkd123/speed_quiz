/** 탈락 사유 고르기: 검수 탭과 승인 목록에서 같이 씀 */
import { useState } from 'react';

export const REASONS = [
  '정답이 둘 이상',
  '너무 쉬움',
  '너무 어려움',
  '애매함',
  '재미없음',
  '부적절한 내용',
];

interface Props {
  busy: boolean;
  /** 단축키(1~6, Esc) 표시. 단축키 처리는 쓰는 화면이 함 */
  showKeys?: boolean;
  onSubmit: (reason: string) => void;
  onCancel: () => void;
}

export function RejectForm({ busy, showKeys = false, onSubmit, onCancel }: Props) {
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
            {r} {showKeys && <kbd>{i + 1}</kbd>}
          </button>
        ))}
      </div>
      <div className="actions">
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="직접 입력" aria-label="탈락 사유 직접 입력" />
        <button type="submit" className="reject" disabled={busy || !reason.trim()}>
          탈락
        </button>
        <button type="button" onClick={onCancel}>
          취소 {showKeys && <kbd>Esc</kbd>}
        </button>
      </div>
    </form>
  );
}
