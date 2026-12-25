/** 사용자 한 명: 최근 답안, 제재 이력, 제재 (기획안 8.3), 탈퇴·삭제 (5.2). 모든 처리는 한 번 더 확인 */
import { SANCTION_REASON_MAX, type AdminSanction, type AdminUser, type AdminUserDetail } from '@speed-quiz/protocol/src/admin';
import { useEffect, useState } from 'react';

import { api, messageOf } from './api';
import { dateTime, dateTimeSeconds, seconds } from './time';

const ANSWER_STATUS = { correct: '정답', wrong: '오답', invalid: '인정 안 됨', away_void: '자리 이탈' };
const DAY_MS = 24 * 3600_000;

type Action = 'warning' | 'suspend7' | 'suspend30' | 'nickname' | 'operator' | 'cancel' | 'withdraw' | 'purge';
/** 사유를 적는 처리 */
const LABEL = { warning: '경고', suspend7: '7일 정지', suspend30: '30일 정지', nickname: '닉네임 변경' };
const DAYS = { warning: null, suspend7: 7, suspend30: 30 } as const;
const NEXT_STEP = ['warning', 'suspend7', 'suspend30'] as const;

function submitLabel(action: Action, user: AdminUser): string {
  if (action === 'operator') return user.isOperator ? '운영자 해제하기' : '운영자로 지정하기';
  if (action === 'cancel') return '제재 취소하기';
  if (action === 'withdraw') return '탈퇴 처리하기';
  return action === 'purge' ? '바로 삭제하기' : `${LABEL[action]}하기`;
}

function sanctionText(s: AdminSanction): string {
  const what =
    s.type === 'warning' ? '경고' : s.type === 'suspension' ? `이용 정지 (${dateTime(s.endsAt!)}까지)` : `닉네임 변경 (이전: ${s.previousNickname})`;
  return [what, s.reason, s.scoresVoided && '그날 점수 취소'].filter(Boolean).join(' · ');
}

export function UserPanel({ id, onChanged }: { id: string; onChanged: (message: string, removed: boolean) => void }) {
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [suspiciousOnly, setSuspiciousOnly] = useState(false);
  const [version, setVersion] = useState(0);
  const [confirming, setConfirming] = useState<{ action: Action; at: number } | null>(null);
  const [reason, setReason] = useState('');
  const [typedName, setTypedName] = useState('');
  const [voidScores, setVoidScores] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    api.user(id, suspiciousOnly).then(
      (d) => {
        if (!ignore) setDetail(d);
      },
      (e: unknown) => {
        if (!ignore) setError(messageOf(e));
      },
    );
    return () => {
      ignore = true;
    };
  }, [id, suspiciousOnly, version]);

  if (!detail) return <p className={error ? 'error' : 'muted'}>{error ?? '불러오는 중…'}</p>;
  const { user, answers, sanctions } = detail;
  /** 가장 최근 제재부터만 취소할 수 있음 */
  const cancelable = sanctions.find((s) => !s.canceledAt && s.type !== 'nickname_change');
  const next = NEXT_STEP[Math.min(user.sanctionCount, 2)]!;

  const open = (action: Action) => {
    setConfirming({ action, at: Date.now() });
    setReason('');
    setTypedName('');
    setVoidScores(true);
    setError(null);
  };

  async function submit(action: Action): Promise<string> {
    if (action === 'operator') {
      await api.setOperator(id, !user.isOperator);
      return `${user.nickname}: ${user.isOperator ? '운영자를 해제했습니다' : '운영자로 지정했습니다'}`;
    }
    if (action === 'cancel') {
      await api.cancelSanction(id, cancelable!.id);
      return `${user.nickname}: 제재를 취소했습니다`;
    }
    if (action === 'withdraw') {
      await api.withdraw(id);
      return `${user.nickname}: 탈퇴 처리했습니다. 7일 뒤 삭제됩니다`;
    }
    if (action === 'purge') {
      await api.purge(id, typedName.trim());
      return '사용자 1명의 정보를 삭제했습니다';
    }
    if (action === 'nickname') return `${user.nickname}: 닉네임을 ${await api.replaceNickname(id, reason)}(으)로 바꿨습니다`;
    await api.sanction(id, { days: DAYS[action], reason, voidScores });
    return `${user.nickname}: ${LABEL[action]} 처리했습니다${voidScores ? '. 오늘 점수도 취소했습니다' : ''}`;
  }

  async function run(action: Action) {
    setBusy(true);
    setError(null);
    try {
      onChanged(await submit(action), action === 'purge');
      setConfirming(null);
    } catch (e) {
      setError(messageOf(e));
    }
    setVersion((v) => v + 1);
    setBusy(false);
  }

  return (
    <div className="panel wide">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {confirming ? (
        <form
          className="edit confirm"
          onSubmit={(e) => {
            e.preventDefault();
            void run(confirming.action);
          }}>
          <Confirm action={confirming.action} at={confirming.at} user={user} target={cancelable} />
          {confirming.action in LABEL && (
            <label>
              사유 (사용자에게 그대로 보임)
              <input
                autoFocus
                value={reason}
                maxLength={SANCTION_REASON_MAX}
                placeholder={confirming.action === 'nickname' ? '예: 부적절한 닉네임' : '예: 매크로 사용이 확인되었습니다'}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          )}
          {confirming.action === 'purge' && (
            <label>
              확인을 위해 닉네임을 그대로 적어 주세요
              <input autoFocus value={typedName} placeholder={user.nickname} onChange={(e) => setTypedName(e.target.value)} />
            </label>
          )}
          {confirming.action in DAYS && (
            <label className="check">
              <input type="checkbox" checked={voidScores} onChange={(e) => setVoidScores(e.target.checked)} />
              오늘 지금까지 얻은 점수와 콤보도 취소
            </label>
          )}
          <div className="actions">
            <button
              type="submit"
              className={confirming.action === 'operator' || confirming.action === 'cancel' ? 'approve' : 'reject'}
              disabled={
                busy || (confirming.action in LABEL && !reason.trim()) || (confirming.action === 'purge' && typedName.trim() !== user.nickname)
              }>
              {submitLabel(confirming.action, user)}
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirming(null)}>
              뒤로
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="muted">
            가입 {dateTime(user.createdAt)} · 마지막 접속 {user.lastSeenAt ? dateTime(user.lastSeenAt) : '없음'}
          </p>
          <div className="bar">
            <h3>최근 답안 {answers.length}개</h3>
            <label className="check">
              <input type="checkbox" checked={suspiciousOnly} onChange={(e) => setSuspiciousOnly(e.target.checked)} />
              의심만 보기
            </label>
          </div>
          {answers.length === 0 ? (
            <p className="muted">답안이 없습니다.</p>
          ) : (
            <>
              <div className="scroll answers">
                <table>
                  <thead>
                    <tr>
                      <th>시각</th>
                      <th>문제</th>
                      <th>결과</th>
                      <th>앱에서 잰 시간</th>
                      <th>서버에서 잰 시간</th>
                      <th>표시</th>
                    </tr>
                  </thead>
                  <tbody>
                    {answers.map((a) => (
                      <tr key={a.id}>
                        <td>{dateTimeSeconds(a.startsAt)}</td>
                        <td>{a.text}</td>
                        <td>{ANSWER_STATUS[a.status]}</td>
                        <td>{seconds(a.clientElapsedMs)}</td>
                        <td>{seconds(a.serverElapsedMs)}</td>
                        <td className="bad">{a.isSuspicious && '의심'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted">두 시간의 차이가 크면 시간을 조작했을 수 있습니다. 통신이 느려도 차이가 나므로 한두 번으로 판단하지 마세요.</p>
            </>
          )}

          <h3>제재 이력</h3>
          {sanctions.length === 0 && <p className="muted">없음</p>}
          {sanctions.map((s) => (
            <div key={s.id} className="bar">
              <p className={s.canceledAt ? 'muted' : undefined}>
                {dateTime(s.createdAt)} {sanctionText(s)}
                {s.canceledAt && ' (취소됨)'}
              </p>
              {s.id === cancelable?.id && (
                <button type="button" className="small" onClick={() => open('cancel')}>
                  제재 취소
                </button>
              )}
            </div>
          ))}

          <p>
            다음 단계 추천: <strong>{LABEL[next]}</strong> <span className="muted">(취소하지 않은 경고·정지 {user.sanctionCount}번)</span>
          </p>
          <div className="actions">
            {(Object.keys(LABEL) as (keyof typeof LABEL)[]).map((a) => (
              <button key={a} type="button" className={a === 'nickname' ? undefined : 'reject'} onClick={() => open(a)}>
                {LABEL[a]}
              </button>
            ))}
            <button type="button" onClick={() => open('operator')}>
              {user.isOperator ? '운영자 해제' : '운영자 지정'}
            </button>
          </div>

          <h3>탈퇴·삭제</h3>
          <div className="actions">
            {user.status !== 'withdrawal_pending' && (
              <button type="button" onClick={() => open('withdraw')}>
                탈퇴 처리 (이메일로 요청받음)
              </button>
            )}
            <button type="button" className="reject" onClick={() => open('purge')}>
              바로 삭제 (만 14세 미만)
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** 무엇을 하는지와 그 결과 */
function Confirm({ action, at, user, target }: { action: Action; at: number; user: AdminUser; target: AdminSanction | undefined }) {
  const name = `'${user.nickname}'`;
  if (action === 'operator') {
    return (
      <>
        <h3>{user.isOperator ? `${name} 운영자를 해제할까요?` : `${name}을(를) 운영자로 지정할까요?`}</h3>
        <p>{user.isOperator ? '다시 랭킹에 나오고 앞으로 집계할 지표에 들어갑니다.' : '랭킹에 나오지 않고 앞으로 집계할 지표에서도 빠집니다.'}</p>
      </>
    );
  }
  if (action === 'cancel') {
    return (
      <>
        <h3>{name}의 제재를 취소할까요?</h3>
        {target && <p>{sanctionText(target)}</p>}
        <p>취소한 점수가 돌아오고, 남은 정지가 없으면 바로 풀립니다. 사용자에게 취소됐다고 알려집니다.</p>
      </>
    );
  }
  if (action === 'withdraw') {
    return (
      <>
        <h3>{name}을(를) 탈퇴 처리할까요?</h3>
        <p>
          가입 {dateTime(user.createdAt)} · 마지막 접속 {user.lastSeenAt ? dateTime(user.lastSeenAt) : '없음'}
        </p>
        <p>이메일에 적힌 때와 비슷한지 먼저 확인해 주세요. 닉네임은 랭킹에 공개되어 누구나 알 수 있습니다.</p>
        <p>바로 게임을 할 수 없게 되고 7일 뒤 정보가 삭제됩니다. 그 전에는 사용자가 앱을 켜서 취소할 수 있습니다.</p>
      </>
    );
  }
  if (action === 'purge') {
    return (
      <>
        <h3>{name}의 정보를 바로 삭제할까요?</h3>
        <p className="bad">되돌릴 수 없습니다. 만 14세 미만으로 확인된 사용자만 삭제해 주세요.</p>
        <p>닉네임, 연령대, 로그인 정보, 제재 이력이 지워집니다. 답안은 누구의 것인지 알 수 없게 바뀌어 통계에만 쓰입니다.</p>
      </>
    );
  }
  if (action === 'nickname') {
    return (
      <>
        <h3>{name} 닉네임을 바꿀까요?</h3>
        <p>"플레이어12345" 같은 임시 닉네임이 됩니다. 사용자는 설정에서 다시 바꿀 수 있습니다.</p>
      </>
    );
  }
  const days = DAYS[action];
  if (days === null) {
    return (
      <>
        <h3>{name}에게 경고할까요?</h3>
        <p>앱 알림에 경고와 사유가 나옵니다. 게임은 계속할 수 있습니다.</p>
      </>
    );
  }
  const ends = new Date(at + days * DAY_MS).toISOString();
  const endless = user.status === 'suspended' && !user.suspendedUntil;
  return (
    <>
      <h3>
        {name}을(를) {days}일 동안 이용 정지할까요?
      </h3>
      <p className="bad">
        {endless
          ? '이미 기한 없이 정지되어 있어 기간은 바뀌지 않습니다.'
          : user.suspendedUntil && user.suspendedUntil > ends
            ? `이미 ${dateTime(user.suspendedUntil)}까지 정지되어 있어 그 기간이 유지됩니다.`
            : `${dateTime(ends)}까지 게임을 할 수 없습니다. 게임 중이면 다음 문제 전에 적용됩니다.`}
      </p>
    </>
  );
}
