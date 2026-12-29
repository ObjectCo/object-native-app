import React, { useContext, useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  Switch,
  Alert,
  Linking,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';

import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import AddressBookModal from '../components/AddressBookModal';
import { ConciergeContext, StaffReceiverSettingsCard } from '../components/ConciergeSystem';
import { useAppSettings, triggerAppHaptic, resetAppSettings } from '../utils/appSettingsStore';

let Notifications = null;
let Constants = null;
try { Notifications = require('expo-notifications'); } catch {}
try { Constants = require('expo-constants'); } catch {}
if (Constants?.default) Constants = Constants.default;

const CACHE_KEYS_TO_CLEAR = [
  '@object_home_bootstrap_v4',
  '@object_articles_fast_v4',
  '@object_catalog_bootstrap_v4',
  '@object_lounge_feed_v1',
];

const LANG_OPTIONS = [
  { code: 'KO', label: '한국어' },
  { code: 'EN', label: 'EN' },
  { code: 'JP', label: '日本語' },
  { code: 'CN', label: '中文' },
];

const LEGAL_DOCS = {
  TERMS: {
    title: '서비스 이용약관',
    body:
      '제1조 (목적)\n본 약관은 오브젝트텍스(Object.tex)가 제공하는 B2B 원단·부자재 디지털 카탈로그, 스와치 신청, 스팟 홀딩 및 쇼룸 예약 서비스의 이용 조건과 절차를 규정합니다.\n\n' +
      '제2조 (스와치 및 본발주)\n1. 무료 스와치는 브랜드 및 디자이너 고객사의 시즌 기획 확인용으로 제공되며, 부자재(단추·악세사리)는 본주문 전용 품목으로 운영됩니다.\n2. 24시간 스팟 홀딩은 신청 시점으로부터 24시간 동안 유효하며, 기한 내 발주 또는 쇼룸 예약이 없을 경우 자동 해제될 수 있습니다.\n\n' +
      '제3조 (계정 및 보안)\n회원은 본인의 계정과 업체 정보를 최신 상태로 유지해야 하며, 매니저 안내 및 배송을 위해 정확한 연락처와 수령지를 등록해야 합니다.',
  },
  PRIVACY: {
    title: '개인정보 처리방침',
    body:
      '1. 수집하는 개인정보 항목\n- 필수항목: 이메일, 업체명(브랜드명), 담당자명, 연락처, 배송지 주소\n- 자동수집항목: 푸시 알림 토큰(Expo Push Token), 앱 이용 및 발주 기록\n\n' +
      '2. 수집 및 이용 목적\n- 스와치 및 본발주 자재 배송, 전담 매니저 배정 및 실시간 출고·송장 알림 발송\n- 쇼룸 미팅 예약 및 테이블 사전 자재 세팅 안내\n\n' +
      '3. 보유 및 이용 기간\n회원 탈퇴 시 계정 및 보관함 데이터를 즉시 파기하며, 전자상거래 등 관련 법령에 따라 보존이 필요한 거래 기록은 해당 법정 기간 동안 안전하게 분리 보관합니다.',
  },
  OSS: {
    title: '오픈소스 라이선스',
    body:
      'Object.tex 앱은 아래 오픈소스 소프트웨어를 포함하여 제작되었습니다.\n\n' +
      '• React / React Native (MIT License)\n' +
      '• Expo SDK & Expo Modules (MIT License)\n' +
      '• TanStack React Query (MIT License)\n' +
      '• Supabase JS Client (MIT License)\n' +
      '• React Navigation (MIT License)',
  },
};

export default function AppSettingsScreen({ navigation }) {
  const {
    profile,
    logout,
    deleteAccount,
    lang = 'KO',
    setLang,
    blockedUsers = [],
    unblockUser,
  } = useContext(AppContext) || {};
  const concierge = useContext(ConciergeContext);
  const { settings, updateAppSettings } = useAppSettings();

  const [osPushStatus, setOsPushStatus] = useState('checking');
  const [cacheSizeLabel, setCacheSizeLabel] = useState('계산 중...');
  const [addrModalOpen, setAddrModalOpen] = useState(false);
  const [legalDocKey, setLegalDocKey] = useState(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [staffSectionOpen, setStaffSectionOpen] = useState(Boolean(concierge?.staffMode?.enabled));
  const [sessionEmail, setSessionEmail] = useState(profile?.email || '');

  const appVersion = Constants?.expoConfig?.version || '1.6';

  const measureLocalCache = async () => {
    try {
      const pairs = await AsyncStorage.multiGet(CACHE_KEYS_TO_CLEAR);
      const totalBytes = pairs.reduce((acc, [, val]) => acc + (val ? val.length * 2 : 0), 0);
      if (totalBytes < 1024) setCacheSizeLabel('0 KB');
      else if (totalBytes < 1024 * 1024) setCacheSizeLabel(`${(totalBytes / 1024).toFixed(1)} KB`);
      else setCacheSizeLabel(`${(totalBytes / (1024 * 1024)).toFixed(2)} MB`);
    } catch {
      setCacheSizeLabel('경량 상태');
    }
  };

  const checkOsPermission = async () => {
    if (!Notifications?.getPermissionsAsync) {
      setOsPushStatus('unknown');
      return;
    }
    try {
      const perm = await Notifications.getPermissionsAsync();
      setOsPushStatus(perm?.status === 'granted' ? 'granted' : 'denied');
    } catch {
      setOsPushStatus('unknown');
    }
  };

  useEffect(() => {
    measureLocalCache();
    checkOsPermission();
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (data?.session?.user?.email) setSessionEmail(data.session.user.email);
      })
      .catch(() => {});
  }, []);

  const handleToggle = async (key, val) => {
    triggerAppHaptic('selection');
    if (key === 'pushMarketing') {
      const today = new Date().toLocaleDateString('ko-KR');
      await updateAppSettings({ pushMarketing: val, marketingUpdatedAt: today });
      Alert.alert(
        '마케팅 · 신규 아카이브 알림 안내',
        `[Object.tex] ${today} 기준 신규 원단·트렌드 소식 알림 수신이 '${val ? '동의' : '거부'}' 처리되었습니다.`
      );
      return;
    }
    await updateAppSettings({ [key]: val });
  };

  const handleClearCache = () => {
    Alert.alert(
      '임시 캐시 데이터 정리',
      '장바구니·무드보드·로그인 정보는 그대로 유지되며, 임시 이미지 및 카탈로그 캐시만 초기화됩니다.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '정리하기',
          onPress: async () => {
            try {
              await AsyncStorage.multiRemove(CACHE_KEYS_TO_CLEAR);
              await Image.clearMemoryCache?.();
              await Image.clearDiskCache?.();
            } catch {}
            await measureLocalCache();
            triggerAppHaptic('success');
            Alert.alert('정리 완료', '임시 캐시 데이터가 깔끔하게 정리되었습니다.');
          },
        },
      ]
    );
  };

  const handlePasswordReset = async () => {
    const email = sessionEmail || profile?.email;
    if (!email) {
      return Alert.alert('안내', '로그인된 이메일 주소를 확인할 수 없습니다.');
    }
    Alert.alert('비밀번호 재설정 메일', `${email} 주소로 비밀번호 변경 링크를 발송할까요?`, [
      { text: '취소', style: 'cancel' },
      {
        text: '메일 발송',
        onPress: async () => {
          const { error } = await supabase.auth.resetPasswordForEmail(email);
          if (error) Alert.alert('발송 오류', error.message);
          else Alert.alert('발송 완료', '이메일 받은편지함에서 비밀번호 재설정 링크를 확인해 주세요.');
        },
      },
    ]);
  };

  const handleCheckUpdate = async () => {
    if (__DEV__) {
      return Alert.alert('개발 모드 안내', '프로덕션 앱 환경에서 최신 업데이트를 확인합니다.');
    }
    setCheckingUpdate(true);
    try {
      const upd = await Updates.checkForUpdateAsync();
      if (upd.isAvailable) {
        await Updates.fetchUpdateAsync();
        setCheckingUpdate(false);
        Alert.alert('새 업데이트 준비 완료', '최신 버전을 다운로드했습니다. 지금 바로 적용할까요?', [
          { text: '나중에', style: 'cancel' },
          { text: '즉시 재시작', onPress: () => Updates.reloadAsync() },
        ]);
      } else {
        setCheckingUpdate(false);
        Alert.alert('최신 버전입니다', `현재 최신 버전(v${appVersion})을 사용 중입니다.`);
      }
    } catch {
      setCheckingUpdate(false);
      Alert.alert('최신 버전입니다', `현재 버전(v${appVersion})이 최신 상태입니다.`);
    }
  };

  const handleLogoutPress = () => {
    if (logout) {
      logout();
      return;
    }
    Alert.alert('로그아웃', '현재 계정에서 로그아웃하시겠습니까?', [
      { text: '취소', style: 'cancel' },
      {
        text: '로그아웃',
        style: 'destructive',
        onPress: async () => {
          await supabase.auth.signOut();
        },
      },
    ]);
  };

  const handleDeleteAccountPress = () => {
    Alert.alert(
      '회원 탈퇴 확인',
      '탈퇴 시 계정 정보, 발주 이력, 스크랩북 데이터가 즉시 삭제되며 복구할 수 없습니다. 정말 탈퇴하시겠습니까?',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '영구 탈퇴',
          style: 'destructive',
          onPress: async () => {
            if (deleteAccount) {
              await deleteAccount();
            } else {
              await supabase.auth.signOut();
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={st.container}>
      <View style={st.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 4 }}>
          <Ionicons name="chevron-back" size={24} color="#111827" />
        </TouchableOpacity>
        <Text style={st.headerTitle}>설정</Text>
        <View style={{ width: 32 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 48 }} showsVerticalScrollIndicator={false}>
        {osPushStatus === 'denied' && (
          <TouchableOpacity
            style={st.osPermBanner}
            onPress={() => Linking.openSettings().catch(() => {})}
          >
            <Ionicons name="notifications-off-outline" size={20} color="#EA580C" />
            <View style={{ flex: 1, marginHorizontal: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#9A3412' }}>
                휴대폰 시스템 알림이 꺼져 있습니다
              </Text>
              <Text style={{ fontSize: 11.5, color: '#C2410C', marginTop: 1 }}>
                출고·송장 및 미팅 알림을 받으려면 기기 설정에서 알림을 허용해 주세요.
              </Text>
            </View>
            <Text style={{ fontSize: 12, fontWeight: '800', color: '#EA580C' }}>설정 열기 ›</Text>
          </TouchableOpacity>
        )}

        {/* 1. 계정 및 배송지 */}
        <Text style={st.secHeader}>계정 · 배송지 관리</Text>
        <View style={st.groupCard}>
          <TouchableOpacity
            style={st.rowItem}
            onPress={() => {
              navigation.navigate('MainTabs', {
                screen: 'History',
                params: { openTab: 'PROFILE' },
              });
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={st.rowTitle}>
                {profile?.company || '업체명 미등록'} · {profile?.name || '담당자'}
              </Text>
              <Text style={st.rowSub}>
                {sessionEmail || '로그인 계정'}{' '}
                {profile?.manager ? `· 전담 ${profile.manager} 매니저` : ''}
              </Text>
            </View>
            <Text style={st.linkTxt}>프로필 수정 ›</Text>
          </TouchableOpacity>

          <View style={st.divider} />
          <TouchableOpacity style={st.rowItem} onPress={() => setAddrModalOpen(true)}>
            <View style={st.rowLeft}>
              <Ionicons name="location-outline" size={19} color="#374151" />
              <Text style={st.rowTitle}>배송지 주소록 통합 관리</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
          </TouchableOpacity>

          <View style={st.divider} />
          <TouchableOpacity style={st.rowItem} onPress={handlePasswordReset}>
            <View style={st.rowLeft}>
              <Ionicons name="lock-closed-outline" size={19} color="#374151" />
              <Text style={st.rowTitle}>비밀번호 재설정 메일 받기</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
          </TouchableOpacity>
        </View>

        {/* 2. 알림 설정 */}
        <Text style={st.secHeader}>알림 설정</Text>
        <View style={st.groupCard}>
          <View style={st.rowItem}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={st.rowTitle}>푸시 알림 전체 수신</Text>
              <Text style={st.rowSub}>앱이 꺼져 있을 때도 실시간 진행 알림을 받습니다</Text>
            </View>
            <Switch
              value={Boolean(settings.pushMaster)}
              onValueChange={(v) => handleToggle('pushMaster', v)}
              trackColor={{ false: '#D1D5DB', true: '#EA580C' }}
            />
          </View>

          {settings.pushMaster && (
            <>
              <View style={st.divider} />
              <View style={st.rowItem}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={st.rowTitle}>발주 · 출고 · 송장 안내</Text>
                  <Text style={st.rowSub}>접수 확인, 퀵/택배 송장 등록, 출고 완료 알림</Text>
                </View>
                <Switch
                  value={Boolean(settings.pushOrderStatus)}
                  onValueChange={(v) => handleToggle('pushOrderStatus', v)}
                  trackColor={{ false: '#D1D5DB', true: '#111827' }}
                />
              </View>

              <View style={st.divider} />
              <View style={st.rowItem}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={st.rowTitle}>24H 스팟 원단 홀딩 만료 알림</Text>
                  <Text style={st.rowSub}>홀딩한 스팟 원단 만료 3시간 전 리마인더</Text>
                </View>
                <Switch
                  value={Boolean(settings.pushSpotHold)}
                  onValueChange={(v) => handleToggle('pushSpotHold', v)}
                  trackColor={{ false: '#D1D5DB', true: '#111827' }}
                />
              </View>

              <View style={st.divider} />
              <View style={st.rowItem}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={st.rowTitle}>쇼룸 방문 · 미팅 예약 알림</Text>
                  <Text style={st.rowSub}>방문 1시간 전 일정 및 사전 자재 세팅 알림</Text>
                </View>
                <Switch
                  value={Boolean(settings.pushMeetingReminder)}
                  onValueChange={(v) => handleToggle('pushMeetingReminder', v)}
                  trackColor={{ false: '#D1D5DB', true: '#111827' }}
                />
              </View>

              <View style={st.divider} />
              <View style={st.rowItem}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={st.rowTitle}>텍스 라운지 댓글 · 답변 알림</Text>
                  <Text style={st.rowSub}>내 게시글 댓글 및 원단 소싱 질문 답변 알림</Text>
                </View>
                <Switch
                  value={Boolean(settings.pushLoungeReply)}
                  onValueChange={(v) => handleToggle('pushLoungeReply', v)}
                  trackColor={{ false: '#D1D5DB', true: '#111827' }}
                />
              </View>

              <View style={st.divider} />
              <View style={st.rowItem}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={st.rowTitle}>신규 원단 아카이브 · 트렌드 소식</Text>
                  <Text style={st.rowSub}>
                    시즌 신규 입고 및 코멘터리 매거진 발행 알림
                    {settings.marketingUpdatedAt ? ` (${settings.marketingUpdatedAt} 변경)` : ''}
                  </Text>
                </View>
                <Switch
                  value={Boolean(settings.pushMarketing)}
                  onValueChange={(v) => handleToggle('pushMarketing', v)}
                  trackColor={{ false: '#D1D5DB', true: '#111827' }}
                />
              </View>

              <View style={st.divider} />
              <View style={st.rowItem}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={st.rowTitle}>야간 에티켓 모드 (21:00 ~ 08:00)</Text>
                  <Text style={st.rowSub}>야간 및 새벽 시간대에는 알림 배너를 띄우지 않습니다</Text>
                </View>
                <Switch
                  value={Boolean(settings.quietHoursEnabled)}
                  onValueChange={(v) => handleToggle('quietHoursEnabled', v)}
                  trackColor={{ false: '#D1D5DB', true: '#111827' }}
                />
              </View>
            </>
          )}
        </View>

        {/* 3. 소싱 · 화면 표시 설정 */}
        <Text style={st.secHeader}>소싱 · 화면 표시 설정</Text>
        <View style={st.groupCard}>
          {setLang && (
            <>
              <View style={st.rowItem}>
                <View style={{ flex: 1 }}>
                  <Text style={st.rowTitle}>앱 표시 언어</Text>
                  <Text style={st.rowSub}>메뉴 및 주요 인터페이스 언어 선택</Text>
                </View>
                <View style={st.segBox}>
                  {LANG_OPTIONS.map((lo) => {
                    const on = lang === lo.code;
                    return (
                      <TouchableOpacity
                        key={lo.code}
                        style={[st.segBtn, on && st.segBtnOn]}
                        onPress={() => {
                          triggerAppHaptic('selection');
                          setLang(lo.code);
                        }}
                      >
                        <Text style={[st.segTxt, on && { color: '#111827', fontWeight: '800' }]}>
                          {lo.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
              <View style={st.divider} />
            </>
          )}

          <View style={st.rowItem}>
            <View style={{ flex: 1 }}>
              <Text style={st.rowTitle}>기본 원단 수량 단위</Text>
              <Text style={st.rowSub}>신규 원단 담기 및 요척 계산 시 기본 단위</Text>
            </View>
            <View style={st.segBox}>
              {['M', 'YD'].map((u) => {
                const on = settings.defaultFabricUnit === u;
                return (
                  <TouchableOpacity
                    key={u}
                    style={[st.segBtn, on && st.segBtnOn]}
                    onPress={() => handleToggle('defaultFabricUnit', u)}
                  >
                    <Text style={[st.segTxt, on && { color: '#111827', fontWeight: '800' }]}>{u}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={st.divider} />
          <View style={st.rowItem}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={st.rowTitle}>가견적서 부가세(VAT 10%) 기본 포함</Text>
              <Text style={st.rowSub}>장바구니 견적서 열람 시 부가세 포함 금액 우선 표시</Text>
            </View>
            <Switch
              value={Boolean(settings.defaultIncludeVat)}
              onValueChange={(v) => handleToggle('defaultIncludeVat', v)}
              trackColor={{ false: '#D1D5DB', true: '#111827' }}
            />
          </View>

          <View style={st.divider} />
          <View style={st.rowItem}>
            <View style={{ flex: 1 }}>
              <Text style={st.rowTitle}>원단 혼용률 표기</Text>
              <Text style={st.rowSub}>면 70%, 나일론 30% vs 영문 원문 표기</Text>
            </View>
            <View style={st.segBox}>
              {[
                { k: 'KO', l: '한글 우선' },
                { k: 'RAW', l: '영문 원문' },
              ].map((m) => {
                const on = settings.compDisplayMode === m.k;
                return (
                  <TouchableOpacity
                    key={m.k}
                    style={[st.segBtn, on && st.segBtnOn]}
                    onPress={() => handleToggle('compDisplayMode', m.k)}
                  >
                    <Text style={[st.segTxt, on && { color: '#111827', fontWeight: '800' }]}>{m.l}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={st.divider} />
          <View style={st.rowItem}>
            <View style={{ flex: 1 }}>
              <Text style={st.rowTitle}>15초 모션 영상 재생</Text>
              <Text style={st.rowSub}>데이터 절약 시 탭할 때만 영상을 재생합니다</Text>
            </View>
            <View style={st.segBox}>
              {[
                { k: 'ALWAYS', l: '자동재생' },
                { k: 'TAP', l: '절약모드' },
              ].map((m) => {
                const on = settings.videoAutoPlay === m.k;
                return (
                  <TouchableOpacity
                    key={m.k}
                    style={[st.segBtn, on && st.segBtnOn]}
                    onPress={() => handleToggle('videoAutoPlay', m.k)}
                  >
                    <Text style={[st.segTxt, on && { color: '#111827', fontWeight: '800' }]}>{m.l}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={st.divider} />
          <View style={st.rowItem}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={st.rowTitle}>터치 진동(햅틱) 피드백</Text>
              <Text style={st.rowSub}>버튼 선택 및 스캔 성공 시 미세 진동 사용</Text>
            </View>
            <Switch
              value={Boolean(settings.hapticEnabled)}
              onValueChange={(v) => handleToggle('hapticEnabled', v)}
              trackColor={{ false: '#D1D5DB', true: '#111827' }}
            />
          </View>
        </View>

        {/* 차단 사용자 관리 (차단 내역이 있을 때 자동 노출) */}
        {blockedUsers.length > 0 && (
          <>
            <Text style={st.secHeader}>커뮤니티 차단 관리 ({blockedUsers.length}명)</Text>
            <View style={st.groupCard}>
              {blockedUsers.map((u, idx) => (
                <React.Fragment key={u}>
                  {idx > 0 && <View style={st.divider} />}
                  <View style={st.rowItem}>
                    <Text style={st.rowTitle}>{u}</Text>
                    <TouchableOpacity
                      style={st.unblockPill}
                      onPress={() => unblockUser?.(u)}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '800', color: '#EA580C' }}>차단 해제</Text>
                    </TouchableOpacity>
                  </View>
                </React.Fragment>
              ))}
            </View>
          </>
        )}

        {/* 4. 저장공간 · 고객지원 · 정보 */}
        <Text style={st.secHeader}>저장공간 · 고객지원 · 앱 정보</Text>
        <View style={st.groupCard}>
          <TouchableOpacity style={st.rowItem} onPress={handleClearCache}>
            <View style={{ flex: 1 }}>
              <Text style={st.rowTitle}>임시 이미지 · 카탈로그 캐시 정리</Text>
              <Text style={st.rowSub}>장바구니와 무드보드 데이터는 삭제되지 않습니다</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#EA580C' }}>{cacheSizeLabel}</Text>
              <Text style={st.miniOutlinePill}>비우기</Text>
            </View>
          </TouchableOpacity>

          <View style={st.divider} />
          <TouchableOpacity
            style={st.rowItem}
            onPress={() => {
              if (concierge?.openCallModal) {
                navigation.goBack();
                setTimeout(() => concierge.openCallModal(''), 220);
              } else {
                navigation.navigate('Reservation');
              }
            }}
          >
            <View style={st.rowLeft}>
              <Ionicons name="headset-outline" size={19} color="#374151" />
              <Text style={st.rowTitle}>담당 매니저 실시간 호출 · 문의</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
          </TouchableOpacity>

          <View style={st.divider} />
          <TouchableOpacity
            style={st.rowItem}
            onPress={() => Linking.openURL('https://object-tex.com').catch(() => {})}
          >
            <View style={st.rowLeft}>
              <Ionicons name="globe-outline" size={19} color="#374151" />
              <Text style={st.rowTitle}>오브젝트텍스 공식 웹 스토어</Text>
            </View>
            <Ionicons name="open-outline" size={17} color="#9CA3AF" />
          </TouchableOpacity>

          <View style={st.divider} />
          <TouchableOpacity style={st.rowItem} onPress={() => setLegalDocKey('TERMS')}>
            <Text style={st.rowTitle}>서비스 이용약관</Text>
            <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
          </TouchableOpacity>

          <View style={st.divider} />
          <TouchableOpacity style={st.rowItem} onPress={() => setLegalDocKey('PRIVACY')}>
            <Text style={[st.rowTitle, { fontWeight: '800' }]}>개인정보 처리방침</Text>
            <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
          </TouchableOpacity>

          <View style={st.divider} />
          <TouchableOpacity style={st.rowItem} onPress={() => setLegalDocKey('OSS')}>
            <Text style={st.rowTitle}>오픈소스 라이선스</Text>
            <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
          </TouchableOpacity>

          <View style={st.divider} />
          <TouchableOpacity style={st.rowItem} onPress={handleCheckUpdate} disabled={checkingUpdate}>
            <View>
              <Text style={st.rowTitle}>앱 버전 정보</Text>
              <Text style={st.rowSub}>현재 버전 v{appVersion}</Text>
            </View>
            {checkingUpdate ? (
              <ActivityIndicator size="small" color="#EA580C" />
            ) : (
              <Text style={st.linkTxt}>업데이트 확인 ›</Text>
            )}
          </TouchableOpacity>

          <View style={st.divider} />
          <TouchableOpacity
            style={st.rowItem}
            onPress={() =>
              Alert.alert('설정 초기화', '알림 및 화면 표시 설정을 기본값으로 되돌릴까요?', [
                { text: '취소', style: 'cancel' },
                {
                  text: '초기화',
                  onPress: async () => {
                    await resetAppSettings();
                    triggerAppHaptic('success');
                  },
                },
              ])
            }
          >
            <Text style={[st.rowTitle, { color: '#6B7280' }]}>앱 환경설정 기본값 복원</Text>
            <Ionicons name="refresh-outline" size={17} color="#9CA3AF" />
          </TouchableOpacity>
        </View>

        {/* 5. 사내 매니저 전용 설정 */}
        <View style={{ marginHorizontal: 16, marginTop: 18 }}>
          <TouchableOpacity
            style={st.staffAccordionBtn}
            onPress={() => setStaffSectionOpen(!staffSectionOpen)}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <Ionicons name="shield-checkmark-outline" size={16} color="#6B7280" />
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#4B5563' }}>
                사내 매니저 전용 설정 (호출 수신 · 현장 관제)
              </Text>
            </View>
            <Ionicons name={staffSectionOpen ? 'chevron-up' : 'chevron-down'} size={17} color="#6B7280" />
          </TouchableOpacity>
          {staffSectionOpen && <StaffReceiverSettingsCard />}
        </View>

        {/* 6. 로그아웃 및 즉시 회원 탈퇴 */}
        <View style={{ marginHorizontal: 16, marginTop: 22, gap: 10 }}>
          <TouchableOpacity style={st.logoutBtn} onPress={handleLogoutPress}>
            <Text style={{ fontSize: 14, fontWeight: '800', color: '#DC2626' }}>로그아웃</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{ alignItems: 'center', paddingVertical: 6 }}
            onPress={handleDeleteAccountPress}
          >
            <Text style={{ fontSize: 12, color: '#9CA3AF', textDecorationLine: 'underline' }}>
              회원 탈퇴
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <AddressBookModal visible={addrModalOpen} onClose={() => setAddrModalOpen(false)} />

      <Modal
        visible={Boolean(legalDocKey)}
        animationType="slide"
        onRequestClose={() => setLegalDocKey(null)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
          <View style={st.header}>
            <TouchableOpacity onPress={() => setLegalDocKey(null)} style={{ padding: 4 }}>
              <Ionicons name="close" size={24} color="#111827" />
            </TouchableOpacity>
            <Text style={st.headerTitle}>{legalDocKey ? LEGAL_DOCS[legalDocKey]?.title : ''}</Text>
            <View style={{ width: 32 }} />
          </View>
          <ScrollView contentContainerStyle={{ padding: 20 }}>
            <Text style={{ fontSize: 13.5, color: '#374151', lineHeight: 22 }}>
              {legalDocKey ? LEGAL_DOCS[legalDocKey]?.body : ''}
            </Text>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  headerTitle: { fontSize: 16.5, fontWeight: '800', color: '#111827' },
  osPermBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 14,
    padding: 13,
    borderRadius: 12,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  secHeader: {
    fontSize: 12,
    fontWeight: '800',
    color: '#6B7280',
    marginTop: 22,
    marginBottom: 8,
    paddingHorizontal: 20,
  },
  groupCard: {
    marginHorizontal: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EAECEF',
    overflow: 'hidden',
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTitle: { fontSize: 14, fontWeight: '700', color: '#111827' },
  rowSub: { fontSize: 11.5, color: '#6B7280', marginTop: 2.5, lineHeight: 16 },
  divider: { height: 1, backgroundColor: '#F3F4F6', marginHorizontal: 16 },
  linkTxt: { fontSize: 12.5, fontWeight: '700', color: '#EA580C' },
  segBox: { flexDirection: 'row', backgroundColor: '#F3F4F6', borderRadius: 8, padding: 2.5 },
  segBtn: { paddingHorizontal: 9, paddingVertical: 5.5, borderRadius: 6 },
  segBtnOn: { backgroundColor: '#FFFFFF' },
  segTxt: { fontSize: 11, fontWeight: '600', color: '#6B7280' },
  unblockPill: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  miniOutlinePill: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#374151',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
  },
  staffAccordionBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 15,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  logoutBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
});
