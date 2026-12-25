/** 관리 웹 틀: 탭과 카테고리별 개수 */
import type { CategoryCount } from '@speed-quiz/protocol/src/admin';
import { useCallback, useEffect, useState } from 'react';

import { api, messageOf } from './api';
import { CategoryPage } from './category-page';
import { ImportPage } from './import-page';
import { InquiryPage } from './inquiry-page';
import { ListPage } from './list-page';
import { NoticePage } from './notice-page';
import { ReviewPage } from './review-page';
import { UserPage } from './user-page';

const TABS = { review: '검수', import: '문제 등록', approved: '승인 목록', reported: '신고·출제 중지', rejected: '탈락 목록', categories: '카테고리', users: '사용자', inquiries: '문의', notices: '공지' };
/** 출시에 필요한 최소 개수 (기획안 2.4). 상한이 아니며 출시 뒤에도 계속 늘어남 */
const GOAL = 2_880;
/** 새 문의가 왔는지 확인하는 간격 */
const INQUIRY_CHECK_MS = 60_000;

export function App() {
  const [tab, setTab] = useState<keyof typeof TABS>('review');
  const [counts, setCounts] = useState<CategoryCount[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // 실패해도 다른 탭은 쓸 수 있으므로 오류는 문의 탭에서만 보여 줌
  const checkInquiries = useCallback(() => void api.waitingInquiries().then(setWaiting, () => undefined), []);
  useEffect(() => {
    checkInquiries();
    const timer = setInterval(checkInquiries, INQUIRY_CHECK_MS);
    return () => clearInterval(timer);
  }, [checkInquiries]);

  const refresh = useCallback(async () => {
    try {
      setCounts(await api.counts());
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const pending = counts.reduce((n, c) => n + c.pending, 0);
  const available = counts.reduce((n, c) => n + (c.isActive ? c.approved : 0), 0);

  return (
    <>
      <header>
        <h1>스피드 퀴즈 관리</h1>
        <nav>
          {(Object.keys(TABS) as (keyof typeof TABS)[]).map((t) => (
            <button key={t} type="button" aria-current={t === tab ? 'page' : undefined} onClick={() => setTab(t)}>
              {TABS[t]}
              {t === 'review' && counts.length > 0 && ` ${pending}`}
              {t === 'inquiries' && waiting > 0 && ` ${waiting}`}
            </button>
          ))}
        </nav>
        {counts.length > 0 && (
          <p className="goal">
            출제 가능 {available.toLocaleString()}개
            <span className="muted">출시 목표 {GOAL.toLocaleString()}개 이상</span>
          </p>
        )}
      </header>
      <main>
        {error && (
          <p className="error" role="alert">
            {error}{' '}
            <button type="button" onClick={() => void refresh()}>
              다시 시도
            </button>
          </p>
        )}
        {tab === 'review' && <ReviewPage counts={counts} onChanged={refresh} />}
        {tab === 'import' && (
          <ImportPage
            onImported={() => {
              void refresh();
              setTab('review');
            }}
          />
        )}
        {tab === 'categories' && <CategoryPage counts={counts} available={available} onChanged={refresh} />}
        {tab === 'users' && <UserPage />}
        {tab === 'inquiries' && <InquiryPage waiting={waiting} onChanged={checkInquiries} />}
        {tab === 'notices' && <NoticePage />}
        {(tab === 'approved' || tab === 'reported' || tab === 'rejected') && (
          <ListPage key={tab} kind={tab} counts={counts} onChanged={refresh} />
        )}
      </main>
    </>
  );
}
