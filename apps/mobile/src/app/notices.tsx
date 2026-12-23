/** 알림: 제재 사유·기간, 서비스 공지 (기획안 9.1) */
import { useEffect } from 'react';

import { Screen } from '@/components/screen';
import { NoticeList } from '@/features/notices/notice-list';
import { useNotices } from '@/features/notices/use-notices';

export default function NoticesScreen() {
  const { list, markRead } = useNotices(true);
  useEffect(markRead, [markRead]);
  return (
    <Screen>
      <NoticeList list={list} />
    </Screen>
  );
}
