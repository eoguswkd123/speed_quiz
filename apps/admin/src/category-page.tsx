/** 카테고리 켜고 끄기 (기획안 9.5). 끄면 게임에서 바로 빠지므로 끌 때만 한 번 더 확인 */
import type { CategoryCount } from '@speed-quiz/protocol/src/admin';
import { useState } from 'react';

import { api, messageOf } from './api';

/** 이보다 적으면 문제를 먼저 늘릴 것 (기획안 8.5) */
const MIN_AVAILABLE = 3_000;

interface Props {
  counts: CategoryCount[];
  /** 켜진 카테고리의 출제 가능 문제 수 */
  available: number;
  onChanged: () => Promise<void>;
}

export function CategoryPage({ counts, available, onChanged }: Props) {
  /** 끌지 확인 중인 카테고리 */
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function change(c: CategoryCount) {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      await api.setCategory(c.code, !c.isActive);
      setMessage(`${c.name} 카테고리를 ${c.isActive ? '껐습니다' : '켰습니다'}. 1분 안에 게임에 적용됩니다`);
    } catch (e) {
      setError(messageOf(e));
    }
    setConfirming(null);
    await onChanged();
    setBusy(false);
  }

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
      <section className="card">
        <h2>카테고리</h2>
        <p className="muted">끄면 그 카테고리 문제가 게임에 나오지 않습니다. 문제와 지난 점수는 그대로 남고, 다시 켜면 또 나옵니다.</p>
        {counts.length > 0 && available < MIN_AVAILABLE && (
          <p className="error">
            출제 가능 문제가 {available.toLocaleString()}개로 {MIN_AVAILABLE.toLocaleString()}개보다 적습니다. 문제를 더 등록해 주세요. 2,880개보다
            적으면 같은 문제가 24시간 안에 다시 나옵니다.
          </p>
        )}
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>번호</th>
                <th>카테고리</th>
                <th>출제 가능 문제</th>
                <th>게임에 나오기</th>
              </tr>
            </thead>
            <tbody>
              {counts.map((c, i) => (
                <tr key={c.code}>
                  <td className="no">{i + 1}</td>
                  <td>{c.name}</td>
                  <td>{c.approved.toLocaleString()}개</td>
                  <td>
                    {confirming === c.code ? (
                      <span className="actions">
                        <span className="bad">{c.name} 문제를 게임에서 뺄까요?</span>
                        <button type="button" className="reject small" disabled={busy} onClick={() => void change(c)}>
                          끄기
                        </button>
                        <button type="button" className="small" disabled={busy} onClick={() => setConfirming(null)}>
                          뒤로
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={c.isActive}
                        aria-label={`${c.name} 게임에 나오기`}
                        className={`small ${c.isActive ? 'approve' : ''}`}
                        disabled={busy}
                        onClick={() => (c.isActive ? setConfirming(c.code) : void change(c))}>
                        {c.isActive ? '켜짐' : '꺼짐'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
