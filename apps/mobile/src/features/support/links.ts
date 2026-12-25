/** 고지 웹 페이지(apps/site) 열기 (기획안 5.5) */
import * as WebBrowser from 'expo-web-browser';
import { Alert } from 'react-native';

import { SITE_URL } from '@/services/config';

export async function openPage(page: 'terms' | 'privacy'): Promise<void> {
  const url = `${SITE_URL}/${page}.html`;
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch {
    Alert.alert('페이지를 열지 못했어요', url);
  }
}
