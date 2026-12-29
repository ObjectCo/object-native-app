import React, { createContext, useContext, useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  TextInput,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
  Alert,
  ScrollView,
  Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WebView } from 'react-native-webview';
import { useQueryClient } from '@tanstack/react-query';
import StaffOpsModal from './StaffOpsModal';
import { pushLiveNotification } from '../utils/liveNotifStore';
import { shouldAllowNotificationBySettings } from '../utils/appSettingsStore';
import { sendRemotePushSelfTest } from '../utils/pushNotifications';

import { AppContext } from '../contexts/AppContext';
import { useResponsive } from '../utils/responsive';
import { supabase } from '../../supabase';
import { CONFIG } from '../config';
import FallbackThumbnail from './FallbackThumbnail';
import { cleanObjArticle, sanitizeObjRecord } from '../utils/cleanArticle';
import { FastThumb } from '../utils/fastBoot';

let Notifications = null;
try {
  Notifications = require('expo-notifications');
} catch (e) {
  Notifications = null;
}

export const ConciergeContext = createContext(null);

const STAFF_MODE_KEY = 'OT_STAFF_RECEIVER_V1';
const CALL_CATEGORIES = [
  { icon: 'layers-outline', label: '원단 · 부자재 상담' },
  { icon: 'pricetag-outline', label: '스와치 · 컬러북 요청' },
  { icon: 'flash-outline', label: '스팟 롤 실물 · 픽업' },
  { icon: 'chatbox-ellipses-outline', label: '단가 · 기타 문의' },
];

const QUICK_CALL_TAGS = ['컬러카드 확인', '스팟 잔여량 확인', '단추 매칭 추천', '당일 픽업 희망'];

const CHIME_HTML = `<!DOCTYPE html><html><body><script>
var ctx = null;
window.__ring = function() {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    function tone(f, d, dur) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f, ctx.currentTime + d);
      g.gain.setValueAtTime(0.001, ctx.currentTime + d);
      g.gain.linearRampToValueAtTime(0.42, ctx.currentTime + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + d + dur);
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + d); o.stop(ctx.currentTime + d + dur);
    }
    tone(783.99, 0, 0.75);
    tone(659.25, 0.22, 1.15);
  } catch (e) {}
};
</script></body></html>`;

const cleanLabel = (s) => String(s || '').replace(/^[^\w가-힣A-Za-z0-9\[]+\s*/, '').trim();

const sanitizeMemoObjTokens = (text = '') =>
  String(text || '').replace(/\bOBJ[A-Z0-9-]*\s*[\(\（][^)\）]*[\)\）]/gi, (m) => cleanObjArticle(m));

export function ConciergeProvider({ children }) {
  const {
    profile,
    cart = [],
    favorites = [],
    recentProducts = [],
  } = useContext(AppContext) || {};
  const { isMini } = useResponsive();
  const queryClient = useQueryClient();
  const channelRef = useRef(null);
  const chimeWebRef = useRef(null);

  const [callModalOpen, setCallModalOpen] = useState(false);
  const [callMemo, setCallMemo] = useState('');
  const [attachedCodes, setAttachedCodes] = useState([]);
  const [codeSearchOpen, setCodeSearchOpen] = useState(false);
  const [codeSearchQuery, setCodeSearchQuery] = useState('');
  const [codeSearchResults, setCodeSearchResults] = useState([]);

  const [myActiveCall, setMyActiveCall] = useState(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  const [staffMode, setStaffMode] = useState({
    enabled: false,
    managerName: CONFIG.MANAGERS?.[0] || '배진경',
  });
  const [incomingCalls, setIncomingCalls] = useState([]);

  const myCallRef = useRef(null);
  myCallRef.current = myActiveCall;
  const staffRef = useRef(staffMode);
  staffRef.current = staffMode;

  useEffect(() => {
    AsyncStorage.getItem(STAFF_MODE_KEY)
      .then((raw) => {
        if (raw) setStaffMode(JSON.parse(raw));
      })
      .catch(() => {});
  }, []);

  // 내 장바구니 · 스크랩북 · 최근 본 자재에서 빠른 첨부 후보 구성 (OBJ 괄호 정화)
  const myCandidateMaterials = useMemo(() => {
    const map = new Map();
    const push = (raw, badge) => {
      if (!raw) return;
      const item = sanitizeObjRecord(raw);
      const code = cleanObjArticle(String(item.article || '').split('·')[0].trim());
      if (!code) return;
      const k = code.toUpperCase();
      if (!map.has(k)) {
        map.set(k, {
          article: code,
          thumb: item.labelPhoto || item.thumb || null,
          subLabel: item.sub_category || badge,
        });
      }
    };
    cart.forEach((c) => push(c, '장바구니'));
    favorites.forEach((f) => push(f, '스크랩'));
    recentProducts.forEach((r) => push(r, '최근 본'));
    return Array.from(map.values()).slice(0, 14);
  }, [cart, favorites, recentProducts]);

  // 호출 창 내 실시간 품번 검색 (디바운스)
  useEffect(() => {
    if (!callModalOpen || !codeSearchOpen || codeSearchQuery.trim().length < 2) {
      setCodeSearchResults([]);
      return;
    }
    const q = codeSearchQuery.trim();
    const timer = setTimeout(async () => {
      try {
        const { data } = await supabase
          .from('products')
          .select('article, supplier, comp, thumb, item_category, sub_category')
          .ilike('article', `%${q}%`)
          .order('media_rank', { ascending: false })
          .limit(5);
        setCodeSearchResults((data || []).map(sanitizeObjRecord));
      } catch {
        setCodeSearchResults([]);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [callModalOpen, codeSearchOpen, codeSearchQuery]);

  const toggleAttachedCode = (rawCode) => {
    const clean = cleanObjArticle(rawCode).toUpperCase();
    if (!clean) return;
    Haptics.selectionAsync();
    setAttachedCodes((prev) =>
      prev.includes(clean) ? prev.filter((x) => x !== clean) : [...prev, clean].slice(0, 8)
    );
  };

  const ringManagerPhone = (payload) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy), 280);
    chimeWebRef.current?.injectJavaScript('window.__ring && window.__ring(); true;');
    if (Notifications?.scheduleNotificationAsync) {
      const codeTxt =
        Array.isArray(payload.articles) && payload.articles.length > 0
          ? `\n품번: ${payload.articles.join(', ')}`
          : '';
      Notifications.scheduleNotificationAsync({
        content: {
          title: `[매니저 호출] ${payload.company || '고객사'} ${payload.callerName || ''}`,
          body: `${cleanLabel(payload.category)} · 전담: ${payload.assignedManager || '미지정'}${codeTxt}${
            payload.memo ? `\n${payload.memo}` : ''
          }`,
          sound: true,
        },
        trigger: null,
      }).catch(() => {});
    }
  };

  useEffect(() => {
    const ch = supabase.channel('object-tex-concierge-v1', {
      config: { broadcast: { self: true } },
    });

    ch.on('broadcast', { event: 'CONCIERGE_EVENT' }, ({ payload }) => {
      if (!payload?.callId) return;

      const curMine = myCallRef.current;
      if (curMine && curMine.callId === payload.callId) {
        if (payload.action === 'CALL_ACKNOWLEDGED') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setMyActiveCall((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'MOVING',
                  responderName: payload.responderName || '담당 매니저',
                  replyMessage: payload.replyMessage || prev.replyMessage || '',
                }
              : null
          );
        } else if (payload.action === 'CALL_RESOLVED') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setMyActiveCall((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'DONE',
                  responderName: payload.responderName || '담당 매니저',
                }
              : null
          );
          setTimeout(() => {
            setMyActiveCall((latest) => (latest?.callId === payload.callId ? null : latest));
          }, 2200);
        }
      }

      if (staffRef.current?.enabled) {
        if (payload.action === 'CALL_CREATED' || payload.action === 'CALL_HEARTBEAT') {
          setIncomingCalls((prev) => {
            if (prev.some((c) => c.callId === payload.callId)) return prev;
            ringManagerPhone(payload);
            return [{ ...payload, status: 'WAITING' }, ...prev];
          });
        } else if (payload.action === 'CALL_ACKNOWLEDGED') {
          setIncomingCalls((prev) =>
            prev.map((c) =>
              c.callId === payload.callId
                ? {
                    ...c,
                    status: 'MOVING',
                    responderName: payload.responderName,
                    replyMessage: payload.replyMessage || c.replyMessage,
                  }
                : c
            )
          );
        } else if (payload.action === 'CALL_RESOLVED' || payload.action === 'CALL_CANCELED') {
          setIncomingCalls((prev) => prev.filter((c) => c.callId !== payload.callId));
        }
      }
    }).subscribe();

    channelRef.current = ch;
    return () => {
      supabase.removeChannel(ch);
    };
  }, []);

  useEffect(() => {
    if (!myActiveCall || myActiveCall.status !== 'WAITING') return;
    setElapsedSec(0);
    const secTimer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - new Date(myActiveCall.createdAt).getTime()) / 1000));
    }, 1000);
    const hbTimer = setInterval(() => {
      if (myCallRef.current?.status === 'WAITING') {
        channelRef.current?.send({
          type: 'broadcast',
          event: 'CONCIERGE_EVENT',
          payload: { ...myCallRef.current, action: 'CALL_HEARTBEAT' },
        });
      }
    }, 8000);
    return () => {
      clearInterval(secTimer);
      clearInterval(hbTimer);
    };
  }, [myActiveCall?.callId, myActiveCall?.status]);

  useEffect(() => {
    if (!staffMode.enabled || !incomingCalls.some((c) => c.status === 'WAITING')) return;
    const iv = setInterval(() => {
      chimeWebRef.current?.injectJavaScript('window.__ring && window.__ring(); true;');
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }, 12000);
    return () => clearInterval(iv);
  }, [staffMode.enabled, incomingCalls]);

  useEffect(() => {
    if (!profile?.id) return;
    const ordCh = supabase
      .channel(`orders-live-${profile.id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders', filter: `profile_id=eq.${profile.id}` },
        (payload) => {
          const next = payload?.new;
          if (!next?.id) return;
          const stTxt = next.status || '처리 중';
          const memoTxt = next.admin_memo ? ` · ${next.admin_memo}` : '';
          const notifId = `ORD-${next.id}-${stTxt}-${next.admin_memo || ''}`;
          const title = `[발주 ${stTxt}] 진행 상태 안내`;
          const body = `발주 상태가 '${stTxt}'(으)로 변경되었습니다${memoTxt}`;
          pushLiveNotification({ id: notifId, type: 'ORDER', title, body });
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          if (Notifications?.scheduleNotificationAsync && shouldAllowNotificationBySettings('ORDER')) {
            Notifications.scheduleNotificationAsync({
              content: { title, body, sound: true },
              trigger: null,
            }).catch(() => {});
          }
          queryClient.invalidateQueries({ queryKey: ['history'] });
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ordCh);
    };
  }, [profile?.id, queryClient]);

  const openCallModal = (prefillMemo = '') => {
    setCallMemo(typeof prefillMemo === 'string' ? sanitizeMemoObjTokens(prefillMemo) : '');
    setAttachedCodes([]);
    setCodeSearchOpen(false);
    setCodeSearchQuery('');
    setCallModalOpen(true);
  };

  const triggerCustomerCall = async (catObj) => {
    if (!profile) {
      setCallModalOpen(false);
      return Alert.alert('안내', '로그인 후 이용할 수 있습니다.');
    }
    Keyboard.dismiss();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    const cleanArticles = attachedCodes.map((c) => cleanObjArticle(c)).filter(Boolean);
    const cleanUserMemo = sanitizeMemoObjTokens(callMemo.trim());
    const combinedMemo = [
      cleanArticles.length > 0 ? `[문의품번: ${cleanArticles.join(', ')}]` : '',
      cleanUserMemo,
    ]
      .filter(Boolean)
      .join(' ');

    const callId = `CALL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const payload = {
      callId,
      action: 'CALL_CREATED',
      profileId: profile.id,
      company: profile.company || '방문 고객사',
      callerName: profile.name || (profile.email ? profile.email.split('@')[0] : '고객'),
      phone: profile.phone || '',
      assignedManager: profile.manager || '영업팀',
      category: catObj.label,
      articles: cleanArticles,
      memo: combinedMemo,
      status: 'WAITING',
      createdAt: new Date().toISOString(),
    };

    setCallModalOpen(false);
    setCallMemo('');
    setAttachedCodes([]);
    setMyActiveCall(payload);

    await channelRef.current?.send({ type: 'broadcast', event: 'CONCIERGE_EVENT', payload });
    const dbSummary = `[매니저 호출] ${catObj.label}${
      payload.memo ? ` (${payload.memo})` : ''
    } - ${payload.company} ${payload.callerName}`;
    supabase
      .from('concierge_requests')
      .insert([{ profile_id: profile.id, request_type: dbSummary }])
      .catch(() => {});
  };

  const cancelCustomerCall = async () => {
    if (!myActiveCall) return;
    const targetId = myActiveCall.callId;
    setMyActiveCall(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await channelRef.current?.send({
      type: 'broadcast',
      event: 'CONCIERGE_EVENT',
      payload: { callId: targetId, action: 'CALL_CANCELED' },
    });
  };

  const managerRespond = async (callId, nextAction, replyMessage = '') => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await channelRef.current?.send({
      type: 'broadcast',
      event: 'CONCIERGE_EVENT',
      payload: {
        callId,
        action: nextAction,
        responderName: `${staffMode.managerName} 매니저`,
        replyMessage,
      },
    });
  };

  const updateStaffReceiver = async (nextConfig) => {
    setStaffMode(nextConfig);
    if (!nextConfig.enabled) setIncomingCalls([]);
    await AsyncStorage.setItem(STAFF_MODE_KEY, JSON.stringify(nextConfig)).catch(() => {});
  };

  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const ss = String(elapsedSec % 60).padStart(2, '0');

  return (
    <ConciergeContext.Provider
      value={{
        openCallModal,
        myActiveCall,
        cancelCustomerCall,
        staffMode,
        updateStaffReceiver,
        incomingCalls,
        managerRespond,
      }}
    >
      {children}

      {staffMode.enabled && (
        <View
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, left: -100, top: -100 }}
          pointerEvents="none"
        >
          <WebView
            ref={chimeWebRef}
            originWhitelist={['*']}
            source={{ html: CHIME_HTML }}
            javaScriptEnabled
            mediaPlaybackRequiresUserAction={false}
          />
        </View>
      )}

      {/* 고객용 상단 실시간 매니저 호출 상태 바 */}
      {myActiveCall && (
        <View
          style={[
            st.customerBar,
            myActiveCall.status === 'MOVING' && { borderColor: '#A7F3D0', backgroundColor: '#ECFDF5' },
            myActiveCall.status === 'DONE' && { borderColor: '#E5E7EB', backgroundColor: '#FFFFFF' },
          ]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 10, gap: 10 }}>
            <View
              style={[
                st.dot,
                myActiveCall.status === 'WAITING' && { backgroundColor: '#F97316' },
                myActiveCall.status === 'MOVING' && { backgroundColor: '#10B981' },
                myActiveCall.status === 'DONE' && { backgroundColor: '#6B7280' },
              ]}
            />
            <View style={{ flex: 1 }}>
              {myActiveCall.status === 'WAITING' && (
                <>
                  <Text style={st.barTitle}>매니저 호출 대기중 ({mm}:{ss})</Text>
                  <Text style={st.barSub} numberOfLines={1}>
                    {cleanLabel(myActiveCall.category)} · 전담 {myActiveCall.assignedManager}
                    {myActiveCall.articles?.length ? ` · ${myActiveCall.articles.join(', ')}` : ''}
                  </Text>
                </>
              )}
              {myActiveCall.status === 'MOVING' && (
                <>
                  <Text style={[st.barTitle, { color: '#065F46' }]}>
                    {myActiveCall.responderName}가 호출을 확인했습니다
                  </Text>
                  <Text style={[st.barSub, { color: '#047857' }]}>
                    {myActiveCall.replyMessage || '곧 안내해 드리겠습니다. 잠시만 기다려 주세요.'}
                  </Text>
                </>
              )}
              {myActiveCall.status === 'DONE' && (
                <Text style={st.barTitle}>매니저 확인 완료 · 호출이 종료되었습니다</Text>
              )}
            </View>
          </View>

          {myActiveCall.status === 'WAITING' && (
            <TouchableOpacity style={st.barBtn} onPress={cancelCustomerCall}>
              <Text style={st.barBtnTxt}>호출 취소</Text>
            </TouchableOpacity>
          )}
          {myActiveCall.status === 'MOVING' && (
            <TouchableOpacity style={st.barBtn} onPress={() => setMyActiveCall(null)}>
              <Text style={st.barBtnTxt}>닫기</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* 매니저 휴대폰 실시간 호출 수신 카드 (품번 칩 & 원탭 안내 메시지 지원) */}
      {staffMode.enabled && incomingCalls.length > 0 && (
        <View style={st.mgrWrap}>
          {incomingCalls.slice(0, 3).map((call) => {
            const isMoving = call.status === 'MOVING';
            const cleanArts = Array.isArray(call.articles)
              ? call.articles.map(cleanObjArticle).filter(Boolean)
              : [];

            return (
              <View
                key={call.callId}
                style={[st.mgrCard, isMoving && { borderLeftColor: '#10B981', borderColor: '#EAECEF' }]}
              >
                <View style={st.rowBetween}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={[st.dot, { backgroundColor: isMoving ? '#10B981' : '#F97316' }]} />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: isMoving ? '#059669' : '#EA580C' }}>
                      {isMoving ? `${call.responderName} 확인됨` : '실시간 매니저 호출'}
                    </Text>
                  </View>
                  <View style={st.mgrTag}>
                    <Text style={st.mgrTagTxt}>전담 {call.assignedManager}</Text>
                  </View>
                </View>

                <Text style={st.mgrCaller}>
                  {call.company} · {call.callerName} 님
                </Text>
                <Text style={st.mgrReq}>
                  문의 항목: {cleanLabel(call.category)}
                  {call.memo ? `\n내용: ${sanitizeMemoObjTokens(call.memo)}` : ''}
                </Text>

                {cleanArts.length > 0 && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
                    {cleanArts.map((code) => (
                      <View key={code} style={st.mgrArticlePill}>
                        <Text style={st.mgrArticlePillTxt}>{code}</Text>
                      </View>
                    ))}
                  </View>
                )}

                <View style={{ flexDirection: 'row', gap: 6, marginTop: 12 }}>
                  {!isMoving && (
                    <>
                      <TouchableOpacity
                        style={st.mgrOutlineBtn}
                        onPress={() =>
                          managerRespond(
                            call.callId,
                            'CALL_ACKNOWLEDGED',
                            '곧 안내해 드리겠습니다. 잠시만 기다려 주세요.'
                          )
                        }
                      >
                        <Text style={{ color: '#374151', fontWeight: '700', fontSize: 11.5 }}>
                          확인 (벨 중지)
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={st.mgrOutlineBtn}
                        onPress={() =>
                          managerRespond(
                            call.callId,
                            'CALL_ACKNOWLEDGED',
                            '요청하신 품번의 실물·재고를 확인 중입니다.'
                          )
                        }
                      >
                        <Text style={{ color: '#EA580C', fontWeight: '700', fontSize: 11.5 }}>
                          재고 확인중
                        </Text>
                      </TouchableOpacity>
                    </>
                  )}
                  <TouchableOpacity
                    style={st.mgrPrimaryBtn}
                    onPress={() => managerRespond(call.callId, 'CALL_RESOLVED')}
                  >
                    <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12 }}>
                      응대 완료 · 종료
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* 고객용 매니저 호출 모달 (비주얼 자재 태그 + 빠른 상황 칩 + 4대 항목 즉시 호출) */}
      <Modal
        visible={callModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCallModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={st.modalBg}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => {
              Keyboard.dismiss();
              setCallModalOpen(false);
            }}
          />
          <View style={[st.sheet, isMini && { padding: 16 }]}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={st.rowBetween}>
                <View>
                  <Text style={[st.sheetTitle, isMini && { fontSize: 15.5 }]}>매니저 호출</Text>
                  <Text style={st.sheetSub}>
                    문의할 품번을 선택하고 항목을 누르면 담당 매니저에게 바로 전달됩니다.
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setCallModalOpen(false)} style={{ padding: 4 }}>
                  <Ionicons name="close" size={22} color="#6B7280" />
                </TouchableOpacity>
              </View>

              {/* 1. 문의 자재 빠른 첨부 (장바구니·스크랩·최근 본 자재 + 검색) */}
              <View style={st.materialAttachBox}>
                <View style={st.rowBetween}>
                  <Text style={st.labelNoMargin}>
                    문의 품번 첨부{' '}
                    {attachedCodes.length > 0 ? (
                      <Text style={{ color: '#EA580C' }}>({attachedCodes.length}건)</Text>
                    ) : null}
                  </Text>
                  <TouchableOpacity
                    style={st.miniSearchToggle}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setCodeSearchOpen(!codeSearchOpen);
                    }}
                  >
                    <Ionicons name={codeSearchOpen ? 'close' : 'search'} size={12} color="#EA580C" />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#EA580C' }}>
                      {codeSearchOpen ? '검색 닫기' : '품번 검색'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {codeSearchOpen && (
                  <View style={{ marginTop: 8 }}>
                    <TextInput
                      style={[st.input, { marginBottom: 6, height: 37, backgroundColor: '#FFFFFF' }]}
                      placeholder="카탈로그 품번 검색 (예: KT-3101, MKH95, OBJ039)"
                      placeholderTextColor="#9CA3AF"
                      autoCapitalize="characters"
                      autoCorrect={false}
                      value={codeSearchQuery}
                      onChangeText={setCodeSearchQuery}
                    />
                    {codeSearchResults.map((sug) => {
                      const codeClean = cleanObjArticle(sug.article);
                      return (
                        <TouchableOpacity
                          key={`cs-${codeClean}`}
                          style={st.sugRow}
                          onPress={() => {
                            toggleAttachedCode(codeClean);
                            setCodeSearchQuery('');
                          }}
                        >
                          {sug.thumb ? (
                            <FastThumb uri={sug.thumb} style={st.sugThumb} contentFit="cover" />
                          ) : (
                            <View style={st.sugThumb} />
                          )}
                          <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#111827', marginLeft: 8 }}>
                            {codeClean}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 11, color: '#6B7280', marginLeft: 6, flex: 1 }}
                          >
                            {sug.sub_category || sug.comp || sug.supplier}
                          </Text>
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#EA580C' }}>+ 첨부</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                {myCandidateMaterials.length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 7, paddingTop: 9 }}
                  >
                    {myCandidateMaterials.map((mat) => {
                      const on = attachedCodes.includes(mat.article.toUpperCase());
                      return (
                        <TouchableOpacity
                          key={mat.article}
                          activeOpacity={0.85}
                          style={[st.matChipCard, on && st.matChipCardOn]}
                          onPress={() => toggleAttachedCode(mat.article)}
                        >
                          <View style={st.matChipThumb}>
                            {mat.thumb ? (
                              <FastThumb uri={mat.thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                            ) : (
                              <FallbackThumbnail size={32} />
                            )}
                          </View>
                          <View style={{ maxWidth: 86 }}>
                            <Text
                              numberOfLines={1}
                              style={{
                                fontSize: 11.5,
                                fontWeight: '800',
                                color: on ? '#EA580C' : '#111827',
                              }}
                            >
                              {mat.article}
                            </Text>
                            <Text numberOfLines={1} style={{ fontSize: 9.5, color: '#6B7280' }}>
                              {mat.subLabel}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}

                {attachedCodes.length > 0 && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 9 }}>
                    {attachedCodes.map((c) => (
                      <TouchableOpacity
                        key={`sel-${c}`}
                        style={st.selectedCodeBadge}
                        onPress={() => toggleAttachedCode(c)}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>{c}</Text>
                        <Ionicons name="close-circle" size={13} color="#D1D5DB" />
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>

              {/* 2. 빠른 요청 메모 & 상황 칩 */}
              <Text style={st.label}>요청 메모 (선택)</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6, marginBottom: 7 }}
              >
                {QUICK_CALL_TAGS.map((tg) => (
                  <TouchableOpacity
                    key={tg}
                    style={st.quickMemoPill}
                    onPress={() => {
                      Haptics.selectionAsync();
                      if (!callMemo.includes(tg)) {
                        setCallMemo((prev) => (prev ? `${prev} · ${tg}` : tg));
                      }
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#4B5563' }}>+ {tg}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <TextInput
                style={[st.input, isMini && { height: 38, marginBottom: 12 }]}
                placeholder="전달할 내용을 입력하세요 (예: 블랙 컬러 재고 확인)"
                placeholderTextColor="#9CA3AF"
                value={callMemo}
                onChangeText={setCallMemo}
              />

              {/* 3. 문의 항목 선택 (터치 시 즉시 호출) */}
              <Text style={st.label}>문의 항목 선택 (터치 시 즉시 호출)</Text>
              <View style={st.grid}>
                {CALL_CATEGORIES.map((c) => (
                  <TouchableOpacity
                    key={c.label}
                    style={[st.catBtn, isMini && { paddingVertical: 13 }]}
                    activeOpacity={0.8}
                    onPress={() => triggerCustomerCall(c)}
                  >
                    <Ionicons
                      name={c.icon}
                      size={isMini ? 19 : 21}
                      color="#EA580C"
                      style={{ marginBottom: 6 }}
                    />
                    <Text style={[st.catTxt, isMini && { fontSize: 12.5 }]}>{c.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ConciergeContext.Provider>
  );
}

export function StaffReceiverSettingsCard() {
  const { profile } = useContext(AppContext) || {};
  const { staffMode, updateStaffReceiver } = useContext(ConciergeContext);
  const [pinInput, setPinInput] = useState('');
  const [showAuth, setShowAuth] = useState(false);
  const [opsOpen, setOpsOpen] = useState(false);

  return (
    <View style={st.staffBox}>
      <View style={st.rowBetween}>
        <View style={{ flex: 1, marginRight: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={[st.dot, { backgroundColor: staffMode.enabled ? '#10B981' : '#9CA3AF' }]} />
            <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#111827' }}>
              매니저 호출 수신 모드 {staffMode.enabled ? '(활성)' : ''}
            </Text>
          </View>
          <Text style={{ fontSize: 11.5, color: '#6B7280', marginTop: 4, lineHeight: 17 }}>
            {staffMode.enabled
              ? `${staffMode.managerName} 매니저 계정으로 고객 호출 벨을 실시간 수신 중입니다.`
              : '사내 매니저 전용 설정입니다. 활성화 시 이 기기에서 호출 알림을 수신합니다.'}
          </Text>
        </View>
        {staffMode.enabled ? (
          <TouchableOpacity
            style={{
              backgroundColor: '#FEF2F2',
              borderWidth: 1,
              borderColor: '#FECACA',
              paddingHorizontal: 11,
              paddingVertical: 7,
              borderRadius: 8,
            }}
            onPress={() => updateStaffReceiver({ ...staffMode, enabled: false })}
          >
            <Text style={{ color: '#DC2626', fontSize: 12, fontWeight: '600' }}>비활성화</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={{
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#E5E7EB',
              paddingHorizontal: 11,
              paddingVertical: 7,
              borderRadius: 8,
            }}
            onPress={() => setShowAuth(!showAuth)}
          >
            <Text style={{ color: '#374151', fontSize: 12, fontWeight: '600' }}>직원 인증</Text>
          </TouchableOpacity>
        )}
      </View>

      {staffMode.enabled && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
          {(CONFIG.MANAGERS || ['배진경', '김종후', '김지원', '류섭규', '이문예']).map((m) => (
            <TouchableOpacity
              key={m}
              onPress={() => updateStaffReceiver({ enabled: true, managerName: m })}
              style={{
                paddingHorizontal: 11,
                paddingVertical: 6,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: staffMode.managerName === m ? '#111827' : '#E5E7EB',
                backgroundColor: staffMode.managerName === m ? '#111827' : '#FFFFFF',
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '600',
                  color: staffMode.managerName === m ? '#FFFFFF' : '#4B5563',
                }}
              >
                {m}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {staffMode.enabled && (
        <>
          <TouchableOpacity
            style={{
              marginTop: 10,
              backgroundColor: '#111827',
              borderRadius: 9,
              paddingVertical: 11,
              flexDirection: 'row',
              justifyContent: 'center',
              alignItems: 'center',
              gap: 6,
            }}
            onPress={() => {
              Haptics.selectionAsync();
              setOpsOpen(true);
            }}
          >
            <Ionicons name="shield-checkmark-outline" size={16} color="#F97316" />
            <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' }}>
              쇼룸 현장 관제 콘솔 열기 (발주 · 사전세팅 · 24H홀딩)
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{
              marginTop: 7,
              backgroundColor: '#FFF4ED',
              borderWidth: 1,
              borderColor: '#FED7AA',
              borderRadius: 9,
              paddingVertical: 9,
              flexDirection: 'row',
              justifyContent: 'center',
              alignItems: 'center',
              gap: 6,
            }}
            onPress={async () => {
              Haptics.selectionAsync();
              const res = await sendRemotePushSelfTest({ profile, staffMode });
              Alert.alert(res.ok ? '원격 푸시 테스트 발송' : '원격 푸시 점검 안내', res.message);
            }}
          >
            <Ionicons name="notifications-outline" size={15} color="#EA580C" />
            <Text style={{ color: '#9A3412', fontSize: 12, fontWeight: '800' }}>
              이 기기 백그라운드 원격 푸시 테스트 발송
            </Text>
          </TouchableOpacity>
          <StaffOpsModal
            visible={opsOpen}
            onClose={() => setOpsOpen(false)}
            managerName={staffMode.managerName}
          />
        </>
      )}

      {showAuth && !staffMode.enabled && (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <TextInput
            style={[st.input, { flex: 1, marginBottom: 0, height: 38 }]}
            placeholder="사내 인증 코드 입력"
            placeholderTextColor="#9CA3AF"
            keyboardType="number-pad"
            secureTextEntry
            value={pinInput}
            onChangeText={setPinInput}
          />
          <TouchableOpacity
            style={{
              backgroundColor: '#111827',
              justifyContent: 'center',
              paddingHorizontal: 14,
              borderRadius: 8,
            }}
            onPress={() => {
              if (pinInput.trim() === (CONFIG.STAFF_PIN || '1004')) {
                updateStaffReceiver({
                  enabled: true,
                  managerName: staffMode.managerName || '배진경',
                });
                setPinInput('');
                setShowAuth(false);
                Alert.alert('수신 모드 활성화', '고객이 매니저 호출 시 실시간 차임벨과 알림이 표시됩니다.');
              } else {
                Alert.alert('인증 실패', '사내 인증 코드가 올바르지 않습니다.');
              }
            }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '600', fontSize: 12 }}>확인</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#9CA3AF' },
  customerBar: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 52 : 14,
    left: 14,
    right: 14,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 9500,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  barTitle: { color: '#111827', fontSize: 13, fontWeight: '700' },
  barSub: { color: '#9A3412', fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  barBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  barBtnTxt: { color: '#374151', fontSize: 11.5, fontWeight: '600' },

  mgrWrap: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 54 : 16,
    left: 14,
    right: 14,
    zIndex: 9800,
    elevation: 16,
    gap: 8,
  },
  mgrCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 15,
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderLeftWidth: 4,
    borderLeftColor: '#F97316',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  mgrTag: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  mgrTagTxt: { color: '#EA580C', fontSize: 11, fontWeight: '700' },
  mgrCaller: { color: '#111827', fontSize: 16, fontWeight: '800', marginTop: 8 },
  mgrReq: { color: '#4B5563', fontSize: 12.5, fontWeight: '500', marginTop: 4, lineHeight: 18 },
  mgrArticlePill: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  mgrArticlePillTxt: { fontSize: 11, fontWeight: '800', color: '#9A3412' },
  mgrOutlineBtn: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingVertical: 9.5,
    borderRadius: 8,
    alignItems: 'center',
  },
  mgrPrimaryBtn: {
    flex: 1,
    backgroundColor: '#111827',
    paddingVertical: 9.5,
    borderRadius: 8,
    alignItems: 'center',
  },

  modalBg: {
    flex: 1,
    backgroundColor: 'rgba(17,24,39,0.45)',
    justifyContent: 'center',
    padding: 16,
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: '#EAECEF',
    maxHeight: '88%',
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sheetTitle: { fontSize: 16.5, fontWeight: '800', color: '#111827' },
  sheetSub: { fontSize: 11.5, color: '#6B7280', marginTop: 3, lineHeight: 16 },
  label: { fontSize: 12, fontWeight: '700', color: '#374151', marginBottom: 6, marginTop: 4 },
  labelNoMargin: { fontSize: 12, fontWeight: '700', color: '#374151' },

  materialAttachBox: {
    marginTop: 12,
    marginBottom: 10,
    padding: 11,
    borderRadius: 11,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  miniSearchToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 7,
  },
  sugRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EAECEF',
    marginBottom: 4,
  },
  sugThumb: { width: 28, height: 28, borderRadius: 5, backgroundColor: '#F3F4F6' },
  matChipCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 9,
    padding: 5.5,
  },
  matChipCardOn: { borderColor: '#EA580C', backgroundColor: '#FFF4ED' },
  matChipThumb: { width: 30, height: 32, borderRadius: 6, overflow: 'hidden', backgroundColor: '#F3F4F6' },
  selectedCodeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#111827',
    paddingHorizontal: 8.5,
    paddingVertical: 4,
    borderRadius: 12,
  },

  quickMemoPill: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 9.5,
    paddingVertical: 5,
    borderRadius: 8,
  },
  input: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 9,
    paddingHorizontal: 12,
    height: 41,
    fontSize: 13,
    fontWeight: '500',
    color: '#111827',
    marginBottom: 12,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  catBtn: {
    width: '48.5%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
  },
  catTxt: { fontSize: 12.5, fontWeight: '700', color: '#111827' },
  staffBox: {
    marginTop: 14,
    padding: 15,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
});
