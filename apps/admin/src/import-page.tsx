/** 문제 등록: 파일을 고르면 먼저 검사만 하고, 결과를 본 뒤 등록 */
import type { ImportResult } from '@speed-quiz/protocol/src/admin';
import { useState } from 'react';

import { api, messageOf } from './api';
import { PAGE_SIZE, Pager } from './pager';

export function ImportPage({ onImported }: { onImported: () => void }) {
  const [file, setFile] = useState<{ name: string; data: unknown } | null>(null);
  const [checked, setChecked] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);

  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  const check = (picked: File) =>
    run(async () => {
      setFile(null);
      setChecked(null);
      setPage(1);
      let data: unknown;
      try {
        data = JSON.parse((await picked.text()).replace(/^\uFEFF/, ''));
      } catch {
        throw new Error('JSON 파일이 아니거나 형식이 깨졌습니다');
      }
      setChecked(await api.import(picked.name, data, true));
      setFile({ name: picked.name, data });
    });

  return (
    <section className="card">
      <h2>문제 등록</h2>
      <p>AI가 만든 문제 파일(JSON)을 고르면 먼저 검사합니다. 등록한 문제는 검수에서 승인해야 출제됩니다.</p>
      <input
        type="file"
        accept=".json,application/json"
        aria-label="문제 파일"
        disabled={busy}
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = ''; // 고친 뒤 같은 파일을 다시 고를 수 있게
          if (picked) void check(picked);
        }}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {file && checked && (
        <>
          <p>
            <strong>{file.name}</strong>: 등록할 수 있는 문제 {checked.added}개, 걸러진 문제 {checked.problems.length}개
          </p>
          <button
            type="button"
            className="approve"
            disabled={busy || checked.added === 0}
            onClick={() =>
              void run(async () => {
                await api.import(file.name, file.data, false);
                onImported();
              })
            }>
            {checked.added}개 등록하고 검수하기
          </button>
          {checked.problems.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>파일에서 번호</th>
                  <th>질문</th>
                  <th>걸러진 이유</th>
                </tr>
              </thead>
              <tbody>
                {checked.problems.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((p) => (
                  <tr key={p.no}>
                    <td>{p.no}</td>
                    <td>{p.text || '(없음)'}</td>
                    <td>{p.reasons.join(' / ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Pager page={page} pages={Math.ceil(checked.problems.length / PAGE_SIZE)} onTurn={setPage} />
        </>
      )}
    </section>
  );
}
