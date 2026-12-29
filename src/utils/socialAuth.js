import { Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import * as ExpoLinking from 'expo-linking';
import * as AppleAuthentication from 'expo-apple-authentication';

import { supabase } from '../../supabase';

WebBrowser.maybeCompleteAuthSession();

const APPLE_NATIVE_UNSUPPORTED_KEY = 'OT_APPLE_NATIVE_ENTITLEMENT_MISSING_V1';

export function buildRedirectUri() {
  try {
    // Expo Go에서는 exp://.../auth/callback, 정식 빌드에서는 objecttex://auth/callback 자동 생성
    return ExpoLinking.createURL('auth/callback');
  } catch (e) {
    return 'objecttex://auth/callback';
  }
}

function extractParamsFromCallbackUrl(callbackUrl) {
  const params = {};
  if (!callbackUrl || typeof callbackUrl !== 'string') return params;
  const qIdx = callbackUrl.indexOf('?');
  const hIdx = callbackUrl.indexOf('#');
  const segments = [];
  if (qIdx !== -1) {
    segments.push(callbackUrl.slice(qIdx + 1, hIdx !== -1 && hIdx > qIdx ? hIdx : undefined));
  }
  if (hIdx !== -1) {
    segments.push(callbackUrl.slice(hIdx + 1));
  }
  segments.forEach((seg) => {
    seg.split('&').forEach((pair) => {
      const eq = pair.indexOf('=');
      if (eq > 0) {
        const k = decodeURIComponent(pair.slice(0, eq));
        const v = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
        params[k] = v;
      }
    });
  });
  return params;
}

export async function ensureSocialUserProfile(user, fallbackName = '') {
  if (!user?.id) return;
  try {
    const { data: existing } = await supabase
      .from('profiles')
      .select('id, name, email')
      .eq('id', user.id)
      .maybeSingle();

    if (!existing) {
      const meta = user.user_metadata || {};
      const resolvedName =
        fallbackName ||
        meta.full_name ||
        meta.name ||
        meta.nickname ||
        meta.preferred_username ||
        (user.email ? user.email.split('@')[0] : '신규회원');

      await supabase.from('profiles').upsert([
        {
          id: user.id,
          email: user.email || meta.email || '',
          name: String(resolvedName).trim(),
          company: '',
          phone: '',
          address: '',
          detail_address: '',
          manager: '배진경',
        },
      ]);
    }
  } catch (e) {}
}

let isOAuthRunning = false;

export async function performOAuthFlow(provider) {
  if (isOAuthRunning) return { canceled: true };
  isOAuthRunning = true;

  try {
    // 이전에 남아 있는 인앱 인증창 강제 정리
    try { WebBrowser.dismissAuthSession(); } catch (e) {}
    try { await WebBrowser.dismissBrowser(); } catch (e) {}

    const redirectTo = buildRedirectUri();

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo,
        skipBrowserRedirect: true,
      },
    });

    if (error) throw error;
    if (!data?.url) throw new Error('소셜 인증 URL을 생성하지 못했습니다.');

    // 외부 크롬 대신 앱 내부 인증 시트로 실행 (완료 시 팝업 없이 자동 닫힘)
    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);

    if (result.type === 'cancel' || result.type === 'dismiss') {
      return { canceled: true };
    }

    if (result.type === 'success' && result.url) {
      const params = extractParamsFromCallbackUrl(result.url);

      if (params.error || params.error_description) {
        throw new Error(params.error_description || params.error);
      }

      let authUser = null;

      if (params.code) {
        const { data: sessionData, error: exchangeError } =
          await supabase.auth.exchangeCodeForSession(params.code);
        if (exchangeError) throw exchangeError;
        authUser = sessionData?.user || sessionData?.session?.user;
      } else if (params.access_token && params.refresh_token) {
        const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
          access_token: params.access_token,
          refresh_token: params.refresh_token,
        });
        if (sessionError) throw sessionError;
        authUser = sessionData?.user || sessionData?.session?.user;
      }

      if (authUser) {
        await ensureSocialUserProfile(authUser);
      }

      return { user: authUser };
    }

    return { canceled: true };
  } finally {
    isOAuthRunning = false;
  }
}

export async function signInOrSignUpWithKakao() {
  try {
    return await performOAuthFlow('kakao');
  } catch (err) {
    const msg = String(err?.message || err || '');
    if (/provider is not enabled|Unsupported provider/i.test(msg)) {
      Alert.alert(
        '카카오 로그인 설정 필요',
        'Supabase 대시보드 > Authentication > Providers > Kakao 를 활성화(Enabled)해 주세요.'
      );
    } else {
      Alert.alert(
        '카카오 로그인 확인',
        msg +
          '\n\n(로그인이 끝난 뒤 앱으로 안 돌아온다면 Supabase Redirect URLs 에 ' +
          buildRedirectUri() +
          ' 가 등록되어 있는지 확인해 주세요.)'
      );
    }
    return { error: err };
  }
}

export async function signInOrSignUpWithApple() {
  try {
    if (Platform.OS === 'ios') {
      const skipNative = await AsyncStorage.getItem(APPLE_NATIVE_UNSUPPORTED_KEY).catch(() => null);
      const isAvail = !skipNative && (await AppleAuthentication.isAvailableAsync().catch(() => false));

      if (isAvail) {
        try {
          const credential = await AppleAuthentication.signInAsync({
            requestedScopes: [
              AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
              AppleAuthentication.AppleAuthenticationScope.EMAIL,
            ],
          });

          if (!credential?.identityToken) {
            throw new Error('NO_IDENTITY_TOKEN');
          }

          const { data, error } = await supabase.auth.signInWithIdToken({
            provider: 'apple',
            token: credential.identityToken,
          });

          if (error) throw error;

          const appleFullName = [
            credential.fullName?.familyName || '',
            credential.fullName?.givenName || '',
          ]
            .join('')
            .trim();

          await ensureSocialUserProfile(data?.user, appleFullName);
          return { user: data?.user };
        } catch (nativeErr) {
          const nCode = String(nativeErr?.code || '');
          const nMsg = String(nativeErr?.message || nativeErr || '');

          if (nCode === 'ERR_REQUEST_CANCELED' || nCode === 'ERR_CANCELED' || /canceled/i.test(nMsg)) {
            return { canceled: true };
          }

          if (
            nCode === 'ERR_REQUEST_UNKNOWN' ||
            nCode === 'ERR_REQUEST_FAILED' ||
            /unknown reason|1000|authorization attempt failed|nonce|audience|client_id/i.test(nMsg)
          ) {
            await AsyncStorage.setItem(APPLE_NATIVE_UNSUPPORTED_KEY, '1').catch(() => {});
            return await performOAuthFlow('apple');
          }

          throw nativeErr;
        }
      }
    }

    return await performOAuthFlow('apple');
  } catch (err) {
    const msg = String(err?.message || err || '');
    if (/canceled/i.test(msg)) return { canceled: true };

    if (/provider is not enabled|Unsupported provider/i.test(msg)) {
      Alert.alert(
        'Apple 로그인 설정 확인',
        'Supabase 대시보드 > Authentication > Providers > Apple 스위치가 꺼져 있습니다. 활성화 후 Services ID와 Secret Key를 확인해 주세요.'
      );
    } else if (/invalid_client|client_id/i.test(msg)) {
      Alert.alert(
        'Apple Services ID 설정 확인',
        '현재 설치된 앱에는 네이티브 Apple 권한이 없어 웹 인증으로 전환되었으나, Supabase > Providers > Apple 에 웹용 Services ID / Secret Key 설정이 필요합니다.\n\n상세: ' +
          msg
      );
    } else {
      Alert.alert('Apple 로그인 안내', msg);
    }
    return { error: err };
  }
}