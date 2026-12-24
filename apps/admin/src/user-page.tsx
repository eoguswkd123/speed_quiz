/** 사용자: 전체, 의심 기록이 있거나 정지 중인 사용자, 닉네임 검색 (기획안 8.3·9.5) */
import { USER_STATUS_LABEL } from '@speed-quiz/protocol';
import { USER_PAGE_SIZE, type AdminUser, type AdminUsers, type UserKind } from '@speed-quiz/protocol/src/admin';
import { Fragment, useEffect, useState } from 'react';

import { api, messageOf } from './api';
import { dateTime, seconds } from './time';
import { UserPanel } from './user-panel';

const KINDS: Record<UserKind, string> = { all: '전체 사용자', suspects: '의심 기록 있음', suspended: '이용 정지 중' };
const EMPTY: Record<UserKind, string> = {
  suspects: '최근 7일 동안 의심 기록이 없습니다.',
  suspended: '정지 중인 사용자가 없습니다.',
  all: '사용자가 없습니다.',
};

export const statusText = (u: AdminUser) =>
  `${USER_STATUS_LABEL[u.status]}${u.suspendedUntil ? ` (${dateTime(u.suspendedUntil)}까지${u.status === 'suspended' ? '' : ' 정지'})` : ''}`;

export function UserPage() {
  const [kind, setKind] = useState<UserKind>('all');
  const [word, setWord] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<(AdminUsers & { page: number }) | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 제재한 뒤 목록을 새로 받게 함 */
  const [version, setVersion] = useState(0);

  /** 다른 목록이나 페이지를 보면 펼친 사용자와 처리 안내를 닫음 */
  const goTo = (next: number) => {
    setPage(next);
    setOpenId(null);
    setMessage(null);
  };

  /** 버튼이 목록 아래에 있으므로 넘긴 뒤 맨 위부터 보이게 함 */
  const turn = (next: number) => {
    goTo(next);
    window.scrollTo(0, 0);
  };

  const nickname = word.trim();
  useEffect(() => {
    let ignore = false;
    // 입력이 멈춘 뒤 한 번만 검색. 늦게 온 이전 결과는 버림
    const timer = setTimeout(
      () => {
        api.users(kind, nickname, page).then(
          (list) => {
            if (ignore) return;
            // 마지막 페이지의 사용자가 목록에서 빠져 비었으면 앞 페이지로
            if (list.users.length === 0 && page > 1) return setPage(page - 1);
            setData({ ...list, page });
            setError(null);
          },
          (e: unknown) => {
            if (!ignore) setError(messageOf(e));
          },
        );
      },
      nickname ? 300 : 0,
    );
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [kind, nickname, page, version]);

  const users = data?.users;
  const pages = data ? Math.ceil(data.total / USER_PAGE_SIZE) : 1;
  const countText = () => {
    const { total, allUsers, page: shown } = data!;
    const first = (shown - 1) * USER_PAGE_SIZE + 1;
    // 전체 목록이 여러 페이지면 지금 보이는 범위를, 아니면 이 목록에 있는 수를 보여 줌
    const part = total === allUsers && pages > 1 ? `${first.toLocaleString()}~${(first + users!.length - 1).toLocaleString()}` : total.toLocaleString();
    return `전체 ${allUsers.toLocaleString()}명 중 ${part}명`;
  };

  return (
    <section className="card">
      <div className="list-head">
        <div>
          <h2>사용자</h2>
          <p className="muted">의심 표시는 참고용입니다. 기록을 확인하고 제재해 주세요. 의심, 답, 정답률, 답안 시간은 최근 7일 기준입니다.</p>
        </div>
      </div>
      <div className="bar list-filter">
        <div className="actions">
          <select
            value={kind}
            onChange={(e) => {
              goTo(1);
              setKind(e.target.value as UserKind);
            }}
            aria-label="사용자 종류">
            {Object.entries(KINDS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <input
            type="search"
            value={word}
            onChange={(e) => {
              goTo(1);
              setWord(e.target.value);
            }}
            placeholder="닉네임 검색"
            aria-label="닉네임 검색"
          />
        </div>
        {data && <span>{countText()}</span>}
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
      {!users && !error && <p className="muted">불러오는 중…</p>}
      {users?.length === 0 && (
        <p className="muted">{nickname ? `'${KINDS[kind]}'에 찾는 닉네임이 없습니다.` : EMPTY[kind]}</p>
      )}
      {users?.length === 0 && nickname && kind !== 'all' && (
        <button
          type="button"
          onClick={() => {
            goTo(1);
            setKind('all');
          }}>
          전체 사용자에서 찾기
        </button>
      )}
      {users && users.length > 0 && (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>닉네임</th>
                <th>상태</th>
                <th>의심</th>
                <th>답</th>
                <th>정답률</th>
                <th>답안 시간</th>
                <th>경고·정지</th>
                <th>기록</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <Fragment key={u.id}>
                  <tr>
                    <td>
                      {u.nickname}
                      {u.isOperator && <span className="muted"> (운영자)</span>}
                    </td>
                    <td className={u.status === 'suspended' ? 'bad' : undefined}>{statusText(u)}</td>
                    <td className={u.suspicious > 0 ? 'bad' : undefined}>{u.suspicious}개</td>
                    <td>{u.answers.toLocaleString()}개</td>
                    <td>{u.correctRate === null ? '-' : `${u.correctRate}%`}</td>
                    <td>{seconds(u.medianMs)}</td>
                    <td>{u.sanctionCount ? `${u.sanctionCount}번` : '없음'}</td>
                    <td>
                      <button type="button" className="small" aria-expanded={openId === u.id} onClick={() => setOpenId(openId === u.id ? null : u.id)}>
                        {openId === u.id ? '닫기' : '보기'}
                      </button>
                    </td>
                  </tr>
                  {openId === u.id && (
                    <tr>
                      <td colSpan={8}>
                        <UserPanel
                          id={u.id}
                          onChanged={(text) => {
                            setMessage(text);
                            setVersion((v) => v + 1);
                          }}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && pages > 1 && (
        <div className="pager" role="navigation" aria-label="페이지">
          <button type="button" disabled={page <= 1} onClick={() => turn(page - 1)}>
            이전
          </button>
          <span>
            {page} / {pages} 페이지
          </span>
          <button type="button" disabled={page >= pages} onClick={() => turn(page + 1)}>
            다음
          </button>
        </div>
      )}
    </section>
  );
}
