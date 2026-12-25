/** 고지 웹 페이지(apps/site)와 문의 이메일 열기 (기획안 5.5·8.4) */
import Constants from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import { Alert, Linking } from 'react-native';

import { CONTACT_EMAIL, SITE_URL } from '@/services/config';
import { useSession } from '@/stores/session';

export async function openPage(page: 'terms' | 'privacy'): Promise<void> {
  const url = `${SITE_URL}/${page}.html`;
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch {
    Alert.alert('페이지를 열지 못했어요', url);
  }
}

/** 메일 앱에 받는 사람과, 답변에 필요한 닉네임·앱 버전을 미리 채워서 엶 */
export async function openContact(): Promise<void> {
  const nickname = useSession.getState().me?.nickname ?? '없음';
  const body = ['', '', '---', `닉네임: ${nickname}`, `앱 버전: ${Constants.expoConfig?.version ?? '모름'}`].join('\r\n');
  try {
    await Linking.openURL(`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('스피드 퀴즈 문의')}&body=${encodeURIComponent(body)}`);
  } catch {
    Alert.alert('메일 앱을 열지 못했어요', `아래 주소로 보내 주세요.\n${CONTACT_EMAIL}`);
  }
}
