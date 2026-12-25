/** 오늘(일일 누적) 순위를 기본 공유창으로 보내기 (기획안 2.4). 랭킹 화면과 22시 안내에서 함께 씀 */
import { Alert, Share } from 'react-native';

import { errorMessage } from '@/services/api/client';
import { getRanking } from '@/services/api/endpoints';
import { useSession } from '@/stores/session';

export async function shareDaily(): Promise<void> {
  const { token } = useSession.getState();
  if (!token) return;
  try {
    const { me } = await getRanking(token, 'daily', 'current');
    // TODO: 스토어 링크 (출시 후, 기획안 10.1)
    await Share.share({ message: me ? `오늘 스피드 퀴즈 일일 랭킹 ${me.rank}위!` : '30초마다 같은 문제, 스피드 퀴즈' });
  } catch (e) {
    Alert.alert('공유하지 못했어요', errorMessage(e));
  }
}
