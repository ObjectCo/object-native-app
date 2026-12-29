import React, { useEffect, useContext, useRef } from 'react';
import { Platform, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../supabase';
import { CONFIG } from '../config';
import { AppContext } from '../contexts/AppContext';
import { ConciergeContext } from '../components/ConciergeSystem';
import { pushLiveNotification } from './liveNotifStore';
import { cleanObjArticle } from './cleanArticle';

const PUSH_TOKEN_CACHE_KEY = '@object_expo_push_token_v1';

let Notifications = null;
let Constants = null;
try { Notifications = require('expo-notifications'); } catch {}
try { Constants = require('expo-constants'); } catch {}
if (Constants?.default) Constants = Constants.default;

if (Notifications?.setNotificationHandler) {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });
  } catch {}
}

let memExpoPushToken = '';

export function getCachedExpoPushToken() {
  return memExpoPushToken;
}

export async function ensureAndroidPushChannel() {
  if (Platform.OS !== 'android' || !Notifications?.setNotificationChannelAsync) return;
  try {
    await Notifications.setNotificationChannelAsync('object-tex-alerts', {
      name: '발주 · 쇼룸 실시간 알림',
      importance: Notifications.AndroidImportance?.MAX || 5,
      vibrationPattern: [0, 250, 200, 250],
      lightColor: '#EA580C',
      sound: 'default',
    });
  } catch {}
}

export async function acquireExpoPushToken() {
  if (!Notifications?.getExpoPushTokenAsync) return '';
  try {
    await ensureAndroidPushChannel();
    const perm = await Notifications.getPermissionsAsync();
    let status = perm?.status;
    if (status !== 'granted') {
      const req = await Notifications.requestPermissionsAsync();
      status = req?.status;
    }
    if (status !== 'granted') return '';

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ||
      Constants?.easConfig?.projectId ||
      undefined;

    const tokenRes = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    const token = String(tokenRes?.data || '').trim();
    if (token) {
      memExpoPushToken = token;
      await AsyncStorage.setItem(PUSH_TOKEN_CACHE_KEY, token).catch(() => {});
    }
    return token;
  } catch {
    const cached = await AsyncStorage.getItem(PUSH_TOKEN_CACHE_KEY).catch(() => '');
    return cached || '';
  }
}

export async function syncDevicePushToken({ profile, staffMode } = {}) {
  const token = memExpoPushToken || (await acquireExpoPushToken());
  if (!token) return { ok: false, reason: 'no_token' };

  const isStaff = Boolean(staffMode?.enabled);
  try {
    const { data, error } = await supabase.rpc('upsert_device_push_token', {
      p_token: token,
      p_profile_id: profile?.id ? String(profile.id) : '',
      p_platform: Platform.OS,
      p_company: profile?.company || '',
      p_user_name: profile?.name || '',
      p_is_staff: isStaff,
      p_staff_pin: isStaff ? CONFIG.STAFF_PIN || '1004' : '',
      p_staff_manager_name: isStaff ? staffMode?.managerName || '' : '',
    });
    if (error) return { ok: false, token, reason: error.message };
    return { ok: true, token, ...(data || {}) };
  } catch (e) {
    return { ok: false, token, reason: e?.message || 'rpc_failed' };
  }
}

export async function sendRemotePushSelfTest({ profile, staffMode } = {}) {
  const syncRes = await syncDevicePushToken({ profile, staffMode });
  if (!syncRes.token) {
    return {
      ok: false,
      message: '푸시 토큰을 발급받지 못했습니다. 실제 휴대폰 기기에서 알림 권한이 허용되어 있는지 확인해 주세요.',
    };
  }
  const { data, error } = await supabase.rpc('send_test_push_to_token', {
    p_token: syncRes.token,
  });
  if (error) {
    return { ok: false, message: error.message };
  }
  if (Number(data?.sent || 0) > 0) {
    return { ok: true, message: '원격 푸시 서버로 테스트 알림을 발송했습니다. 잠시 후 상단 배너 또는 잠금 화면에서 확인해 보세요.' };
  }
  return {
    ok: false,
    message: `푸시 토큰(${syncRes.token.slice(0, 24)}...)은 등록되었으나 DB 원격 발송(${data?.reason || '확인 필요'}) 상태를 점검해 주세요.`,
  };
}

export default function PushNotificationManager({ navigationRef }) {
  const { profile } = useContext(AppContext) || {};
  const concierge = useContext(ConciergeContext) || {};
  const staffMode = concierge?.staffMode;
  const lastSyncSig = useRef('');

  useEffect(() => {
    const sig = `${profile?.id || 'anon'}::${Boolean(staffMode?.enabled)}::${staffMode?.managerName || ''}`;
    if (sig === lastSyncSig.current) return;
    lastSyncSig.current = sig;
    syncDevicePushToken({ profile, staffMode }).catch(() => {});
  }, [profile?.id, profile?.company, staffMode?.enabled, staffMode?.managerName]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncDevicePushToken({ profile, staffMode }).catch(() => {});
      }
    });
    return () => sub.remove();
  }, [profile?.id, staffMode?.enabled, staffMode?.managerName]);

  useEffect(() => {
    if (!Notifications?.addNotificationReceivedListener) return;

    const recvSub = Notifications.addNotificationReceivedListener((notification) => {
      const req = notification?.request;
      const content = req?.content || {};
      const data = content?.data || {};
      pushLiveNotification({
        id: req?.identifier || `PUSH-${Date.now()}`,
        type: data?.type === 'STAFF_ORDER' ? 'ORDER' : data?.type || 'ORDER',
        title: content?.title || '오브젝트텍스 알림',
        body: content?.body || '',
        article: data?.article ? cleanObjArticle(data.article) : '',
      });
    });

    const respSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response?.notification?.request?.content?.data || {};
      const nav = navigationRef?.current;
      if (!nav?.isReady?.()) return;

      const tp = String(data?.type || '').toUpperCase();
      if (tp === 'ORDER' || tp === 'STAFF_ORDER' || tp === 'STAFF_CALL') {
        nav.navigate('History');
      } else if (tp === 'MEETING' || tp === 'RESERVATION') {
        nav.navigate('Reservation');
      } else if (tp === 'CART') {
        nav.navigate('Cart');
      } else if ((tp === 'HOLD' || tp === 'SPOT' || tp === 'PRODUCT') && data?.article) {
        nav.navigate('Search', { externalSearch: cleanObjArticle(data.article) });
      }
    });

    return () => {
      recvSub?.remove?.();
      respSub?.remove?.();
    };
  }, [navigationRef]);

  return null;
}
