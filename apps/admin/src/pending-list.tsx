/** 검수 화면 아래의 남은 문제 목록. 첫 번째가 지금 위에 보이는 문제이고, 보기를 누르면 그 문제부터 검수함 */
import type { AdminQuestion } from '@speed-quiz/protocol/src/admin';
import { useState } from 'react';

import { PAGE_SIZE, Pager } from './pager';

interface Props {
  queue: AdminQuestion[];
  nameOf: (code: string) => string;
  onPick: (question: AdminQuestion) => void;
}

export function PendingList({ queue, nameOf, onPick }: Props) {
  const [page, setPage] = useState(1);
  const pages = Math.ceil(queue.length / PAGE_SIZE);
  const current = Math.min(page, pages); // 검수해서 줄면 마지막 페이지가 없어질 수 있음
  const first = (current - 1) * PAGE_SIZE;
  const rows = queue.slice(first, first + PAGE_SIZE);
  return (
    <section className="card">
      <div className="bar list-filter">
        <h3>남은 문제</h3>
        <span>
          전체 {queue.length.toLocaleString()}개 중 {(first + 1).toLocaleString()}~{(first + rows.length).toLocaleString()}개
        </span>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>번호</th>
              <th>카테고리</th>
              <th>질문</th>
              <th>보기</th>
              <th>난이도</th>
              <th>검수</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((q, i) => (
              <tr key={q.id}>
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
                <td>{q.difficulty}</td>
                <td className="one-line">
                  {first + i === 0 ? (
                    <span className="muted">보는 중</span>
                  ) : (
                    <button
                      type="button"
                      className="small"
                      onClick={() => {
                        setPage(1);
                        onPick(q);
                      }}>
                      보기
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={current} pages={pages} onTurn={setPage} />
    </section>
  );
}
