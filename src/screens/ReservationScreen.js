import React, { useState, useEffect, useContext, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  SafeAreaView,
  Platform,
  TextInput,
  Share,
  KeyboardAvoidingView,
  Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { AppContext } from '../contexts/AppContext';
import { CONFIG } from '../config';
import { supabase } from '../../supabase';
import FallbackThumbnail from '../components/FallbackThumbnail';
import { MediaQuickSliderModal } from '../components/FabricMediaGallery';
import { cleanObjArticle, sanitizeObjRecord } from '../utils/cleanArticle';
import { FastThumb } from '../utils/fastBoot';
import * as __R from '../utils/responsive';
import { shouldAllowNotificationBySettings } from '../utils/appSettingsStore';

let Notifications = null;
try {
  Notifications = require('expo-notifications');
} catch (e) {
  Notifications = null;
}

const DURATIONS = [
  { label: '30분', val: 30 },
  { label: '1시간', val: 60 },
  { label: '1시간 30분', val: 90 },
  { label: '2시간', val: 120 },
];

const MEETING_PURPOSES = [
  '시즌 스와치·원단 상담',
  '홀딩 · 스팟 원단 픽업',
  '단추·부자재 매칭 상담',
  '샘플·메인 단가 협의',
  '신규 원단 개발',
];

const QUICK_MEMO_TAGS = ['1명 방문', '2~3명 팀 방문', '컬러북 함께 확인', '당일 롤 픽업 희망'];
const SKELETON_TIMES = ['10:00', '10:30', '11:00', '11:30', '13:30', '14:00', '15:00', '16:00'];

const isTrimItem = (prod) => {
  const cat = String(prod?.item_category || '').toLowerCase();
  const art = String(prod?.article || '').trim().toUpperCase();
  return cat === 'button' || cat === 'accessory' || /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(art);
};

const formatDate = (dateObj) => {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const addDaysToDateStr = (baseObj, days) => {
  const next = new Date(baseObj);
  next.setDate(next.getDate() + days);
  if (next.getDay() === 0) next.setDate(next.getDate() + 1); // 일요일이면 월요일로 보정
  return formatDate(next);
};

async function fetchCalendarSlotsApi(dateStr, manager) {
  const response = await fetch(
    `${CONFIG.CALENDAR_SCRIPT_URL}?date=${dateStr}&manager=${encodeURIComponent(manager)}`
  );
  const data = await response.json();
  if (data.result !== 'success') {
    throw new Error(data.message || '시간표를 불러오지 못했습니다.');
  }
  return {
    slots: Array.isArray(data.slots) ? data.slots : [],
    maxReached: Boolean(data.maxReached),
  };
}

const scheduleMeetingPushReminder = async (dateStr, timeStr, manager) => {
  if (!shouldAllowNotificationBySettings('MEETING')) return;
  if (!Notifications?.scheduleNotificationAsync) return;
  try {
    const perm = await Notifications.getPermissionsAsync();
    let granted = perm.status === 'granted';
    if (!granted) {
      const req = await Notifications.requestPermissionsAsync();
      granted = req.status === 'granted';
    }
    if (!granted) return;

    const [y, m, d] = dateStr.split('-').map(Number);
    const [hh, mm] = timeStr.split(':').map(Number);
    const meetingTime = new Date(y, m - 1, d, hh, mm, 0);
    const triggerTime = new Date(meetingTime.getTime() - 60 * 60 * 1000);

    if (triggerTime.getTime() > Date.now() + 60000) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: '오브젝트텍스 쇼룸 미팅 알림',
          body: `1시간 뒤(${timeStr}) ${manager} 매니저와 쇼룸 미팅이 예정되어 있습니다.`,
          sound: true,
        },
        trigger: { type: 'date', date: triggerTime },
      });
    }
  } catch (e) {}
};

export default function ReservationScreen({ navigation, route }) {
  const {
    profile,
    reservations = [],
    addReservationRecord,
    removeReservationRecord,
    cart = [],
    favorites = [],
    translateComp,
  } = useContext(AppContext);
  const queryClient = useQueryClient();

  const [selectedManager, setSelectedManager] = useState(
    profile?.manager && CONFIG.MANAGERS.includes(profile.manager)
      ? profile.manager
      : CONFIG.MANAGERS[0]
  );
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(formatDate(new Date()));
  const [selectedStartTime, setSelectedStartTime] = useState(null);
  const [selectedDuration, setSelectedDuration] = useState(60);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [guestCompany, setGuestCompany] = useState(profile?.company || '');
  const [guestName, setGuestName] = useState(profile?.name || '');
  const [guestPhone, setGuestPhone] = useState(profile?.phone || '');

  const [meetingPurpose, setMeetingPurpose] = useState(MEETING_PURPOSES[0]);
  const [meetingMemo, setMeetingMemo] = useState('');

  // 미팅 테이블 사전 자재 세팅 보드 상태
  const [spotUserKey, setSpotUserKey] = useState('');
  const [manualPrepItems, setManualPrepItems] = useState([]);
  const [selectedPrepCodes, setSelectedPrepCodes] = useState(new Set());
  const [prepInitialized, setPrepInitialized] = useState(false);
  const [prepSearchOpen, setPrepSearchOpen] = useState(false);
  const [prepSearchQuery, setPrepSearchQuery] = useState('');
  const [sliderTarget, setSliderTarget] = useState(null);

  useEffect(() => {
    const ext = route?.params?.externalPrepItems;
    if (!Array.isArray(ext) || ext.length === 0) return;
    const cleaned = ext
      .map((it) => ({ ...sanitizeObjRecord(it), article: cleanObjArticle(it?.article || '') }))
      .filter((it) => Boolean(it.article))
      .slice(0, 15);
    if (cleaned.length === 0) return;
    setManualPrepItems((prev) => {
      const seen = new Set(cleaned.map((x) => x.article.toUpperCase()));
      return [...cleaned, ...prev.filter((p) => !seen.has(cleanObjArticle(p.article).toUpperCase()))];
    });
    setSelectedPrepCodes(new Set(cleaned.map((x) => x.article.toUpperCase())));
    setPrepInitialized(true);
  }, [route?.params?.externalPrepItems]);

  const todayObj = useMemo(() => new Date(), []);
  const todayStr = useMemo(() => formatDate(todayObj), [todayObj]);
  const nextBizDayStr = useMemo(() => addDaysToDateStr(todayObj, 1), [todayObj]);

  useEffect(() => {
    if (profile?.company) setGuestCompany(profile.company);
    if (profile?.name) setGuestName(profile.name);
    if (profile?.phone) setGuestPhone(profile.phone);
  }, [profile?.company, profile?.name, profile?.phone]);

  useEffect(() => {
    (async () => {
      try {
        const [savedSpotKey, sessionRes] = await Promise.all([
          AsyncStorage.getItem('@object_spot_user_key'),
          supabase.auth.getSession(),
        ]);
        const uid = sessionRes?.data?.session?.user?.id || sessionRes?.data?.session?.user?.email || '';
        setSpotUserKey(uid || savedSpotKey || '');
      } catch {}
    })();
  }, []);

  const upcomingReservations = useMemo(
    () =>
      reservations
        .filter((r) => r.date >= todayStr)
        .map((r) => ({
          ...r,
          cleanPrepCodes: Array.isArray(r.prepCodes)
            ? Array.from(new Set(r.prepCodes.map((c) => cleanObjArticle(c)).filter(Boolean)))
            : [],
        })),
    [reservations, todayStr]
  );

  const bookedDateSet = useMemo(
    () => new Set(upcomingReservations.map((r) => r.date)),
    [upcomingReservations]
  );

  // 1) 매니저별 예약 가능 시간표 React Query 캐싱 (날짜·매니저 재선택 시 즉시 응답)
  const {
    data: slotData,
    isLoading: isSlotsLoading,
    isFetching: isSlotsFetching,
    error: slotError,
    refetch: refetchSlots,
  } = useQuery({
    queryKey: ['reservation-slots', selectedDate, selectedManager],
    staleTime: 1000 * 60 * 3,
    queryFn: () => fetchCalendarSlotsApi(selectedDate, selectedManager),
  });

  const timeSlots = slotData?.slots || [];
  const maxReached = Boolean(slotData?.maxReached);

  useEffect(() => {
    setSelectedStartTime(null);
  }, [selectedDate, selectedManager]);

  // 다음 영업일 시간표 백그라운드 프리패치
  useEffect(() => {
    if (!selectedManager || !nextBizDayStr || nextBizDayStr === selectedDate) return;
    const t = setTimeout(() => {
      queryClient
        .prefetchQuery({
          queryKey: ['reservation-slots', nextBizDayStr, selectedManager],
          staleTime: 1000 * 60 * 3,
          queryFn: () => fetchCalendarSlotsApi(nextBizDayStr, selectedManager),
        })
        .catch(() => {});
    }, 500);
    return () => clearTimeout(t);
  }, [selectedManager, nextBizDayStr, selectedDate, queryClient]);

  // 2) 내가 홀딩 중인 24시간 스팟 원단 롤 조회 (쇼룸 방문 시 실물 확인 세팅 연동)
  const { data: mySpotHolds = [] } = useQuery({
    queryKey: ['reservation-my-spot-holds', spotUserKey, profile?.company],
    enabled: Boolean(spotUserKey || profile?.company),
    staleTime: 1000 * 60 * 3,
    queryFn: async () => {
      const { data } = await supabase
        .from('deadstock_rolls')
        .select('article_number, obj_code, sku_code, supplier, comp, stock_m, price_krw, thumb, detail_images, video_url, hold_until, hold_user_key, hold_company, status')
        .eq('status', 'HOLDING');
      const now = Date.now();
      return (data || []).filter((r) => {
        if (r.hold_until && new Date(r.hold_until).getTime() <= now) return false;
        const matchKey = spotUserKey && r.hold_user_key === spotUserKey;
        const matchComp =
          profile?.company &&
          r.hold_company &&
          String(r.hold_company).trim().toLowerCase() === String(profile.company).trim().toLowerCase();
        return matchKey || matchComp;
      });
    },
  });

  // 3) 사전 세팅 후보 통합 (직접 추가 + 24H 스팟 홀딩 + 장바구니 + 스크랩북) & OBJ 괄호 정화
  const baseCandidates = useMemo(() => {
    const map = new Map();
    const pushCandidate = (rawItem, sourceLabel) => {
      if (!rawItem) return;
      const item = sanitizeObjRecord(rawItem);
      const rawCode = item.article || item.article_number || item.obj_code || '';
      const baseCode = cleanObjArticle(String(rawCode).split('·')[0].trim());
      if (!baseCode) return;
      const key = baseCode.toUpperCase();
      if (!map.has(key)) {
        map.set(key, {
          ...item,
          article: baseCode,
          _sourceLabel: sourceLabel,
          _isSpotHold: sourceLabel === '⚡24H 홀딩',
        });
      }
    };

    manualPrepItems.forEach((it) => pushCandidate(it, '직접 추가'));
    mySpotHolds.forEach((hr) =>
      pushCandidate(
        {
          article: hr.article_number || hr.obj_code,
          supplier: hr.supplier,
          comp: hr.comp || `잔여 ${hr.stock_m}M (${hr.sku_code})`,
          thumb: hr.thumb,
          detail_images: hr.detail_images,
          video_url: hr.video_url,
          price: hr.price_krw,
          item_category: 'fabric',
        },
        '⚡24H 홀딩'
      )
    );
    cart.forEach((c) => pushCandidate(c, '장바구니'));
    favorites.forEach((f) => pushCandidate(f, '스크랩북'));

    return Array.from(map.values()).slice(0, 20);
  }, [manualPrepItems, mySpotHolds, cart, favorites]);

  // 후보 품번들의 최신 썸네일 · 15초 영상 · 단추 세부 카테고리 보강
  const candidateCodeList = useMemo(
    () => baseCandidates.map((c) => c.article),
    [baseCandidates]
  );

  const { data: catalogEnrichMap = {} } = useQuery({
    queryKey: ['reservation-prep-enrich', candidateCodeList.join(',')],
    enabled: candidateCodeList.length > 0,
    staleTime: 1000 * 60 * 10,
    queryFn: async () => {
      const { data } = await supabase
        .from('products')
        .select('*')
        .in('article', candidateCodeList);
      const map = {};
      (data || []).forEach((rawP) => {
        const p = sanitizeObjRecord(rawP);
        const k = cleanObjArticle(p.article).toUpperCase();
        if (!map[k] || (!map[k].video_url && p.video_url) || (!map[k].thumb && p.thumb)) {
          map[k] = p;
        }
      });
      return map;
    },
  });

  const enrichedCandidates = useMemo(() => {
    return baseCandidates.map((item) => {
      const meta = catalogEnrichMap[item.article.toUpperCase()];
      if (!meta) return item;
      return {
        ...meta,
        ...item,
        article: cleanObjArticle(item.article),
        item_category: item.item_category || meta.item_category,
        sub_category: item.sub_category || meta.sub_category,
        thumb: item.labelPhoto || item.thumb || meta.thumb || null,
        detail_images: item.detail_images?.length ? item.detail_images : meta.detail_images || [],
        video_url: item.video_url || meta.video_url || '',
        comp: item.comp || meta.comp || '',
      };
    });
  }, [baseCandidates, catalogEnrichMap]);

  // 최초 진입 시 상위 12개 후보 자동 선택
  useEffect(() => {
    if (!prepInitialized && enrichedCandidates.length > 0) {
      setSelectedPrepCodes(
        new Set(enrichedCandidates.slice(0, 12).map((c) => c.article.toUpperCase()))
      );
      setPrepInitialized(true);
    }
  }, [enrichedCandidates, prepInitialized]);

  // 4) 인라인 사전 세팅 자재 검색 자동완성 (카탈로그 + 쇼룸 스팟 원단)
  const { data: prepSearchResults = [] } = useQuery({
    queryKey: ['reservation-prep-search', prepSearchQuery],
    enabled: prepSearchOpen && prepSearchQuery.trim().length >= 2,
    queryFn: async () => {
      const q = prepSearchQuery.trim();
      const [prodRes, spotRes] = await Promise.all([
        supabase
          .from('products')
          .select('article, supplier, brand, comp, price, thumb, detail_images, video_url, item_category, sub_category')
          .or(`article.ilike.%${q}%,sub_category.ilike.%${q}%,comp.ilike.%${q}%`)
          .order('media_rank', { ascending: false })
          .limit(6),
        /^OBJ/i.test(q)
          ? supabase
              .from('deadstock_rolls')
              .select('article_number, obj_code, sku_code, supplier, comp, stock_m, thumb')
              .not('status', 'in', '("SOLD","HIDDEN")')
              .or(`obj_code.ilike.%${q}%,article_number.ilike.%${q}%`)
              .limit(4)
          : Promise.resolve({ data: [] }),
      ]);

      const merged = [];
      const seen = new Set();
      (spotRes.data || []).forEach((sp) => {
        const cleanArt = cleanObjArticle(sp.article_number || sp.obj_code);
        const k = cleanArt.toUpperCase();
        if (cleanArt && !seen.has(k)) {
          seen.add(k);
          merged.push({
            article: cleanArt,
            supplier: sp.supplier || 'OBJECT',
            comp: `${sp.comp || '스팟 원단'} · 잔여 ${sp.stock_m}M`,
            thumb: sp.thumb || null,
            item_category: 'fabric',
            sub_category: '⚡쇼룸 스팟',
          });
        }
      });
      (prodRes.data || []).map(sanitizeObjRecord).forEach((p) => {
        const k = cleanObjArticle(p.article).toUpperCase();
        if (k && !seen.has(k)) {
          seen.add(k);
          merged.push({ ...p, article: cleanObjArticle(p.article) });
        }
      });
      return merged.slice(0, 7);
    },
  });

  const handleAddManualPrepItem = (item) => {
    const cleanArt = cleanObjArticle(item?.article || '');
    if (!cleanArt) return;
    Haptics.selectionAsync();
    setManualPrepItems((prev) => [
      { ...sanitizeObjRecord(item), article: cleanArt },
      ...prev.filter((x) => cleanObjArticle(x.article).toUpperCase() !== cleanArt.toUpperCase()),
    ]);
    setSelectedPrepCodes((prev) => {
      const next = new Set(prev);
      next.add(cleanArt.toUpperCase());
      return next;
    });
    setPrepSearchQuery('');
  };

  const togglePrepCode = (article) => {
    const key = cleanObjArticle(article).toUpperCase();
    Haptics.selectionAsync();
    setSelectedPrepCodes((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else {
        if (next.size >= 15) {
          Alert.alert('사전 세팅 안내', '미팅 테이블 사전 세팅은 최대 15종까지 선택할 수 있습니다.');
          return prev;
        }
        next.add(key);
      }
      return next;
    });
  };

  const isDurationValid = (startSlotIndex, durationMins) => {
    const slotsNeeded = durationMins / 30;
    if (startSlotIndex + slotsNeeded > timeSlots.length) return false;
    for (let i = 0; i < slotsNeeded; i++) {
      if (!timeSlots[startSlotIndex + i]?.isAvailable) return false;
    }
    return true;
  };

  const chosenPrepList = useMemo(
    () =>
      enrichedCandidates
        .filter((c) => selectedPrepCodes.has(c.article.toUpperCase()))
        .map((c) => cleanObjArticle(c.article)),
    [enrichedCandidates, selectedPrepCodes]
  );

  const submitBooking = async () => {
    const finalCompany = (profile?.company || guestCompany).trim();
    const finalName = (profile?.name || guestName).trim() || '담당자';
    const finalPhone = (profile?.phone || guestPhone).trim();

    if (!finalCompany || !finalPhone) {
      Alert.alert('예약자 정보 확인', '매니저 안내를 위해 업체명(브랜드명)과 연락처를 입력해 주세요.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(CONFIG.CALENDAR_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: selectedDate,
          startTime: selectedStartTime,
          duration: selectedDuration,
          manager: selectedManager,
          company: finalCompany,
          name: finalName,
          phone: finalPhone,
        }),
      });

      const data = await response.json();
      if (data.result === 'success') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        const prepCodes = chosenPrepList.slice(0, 15);

        if (addReservationRecord) {
          await addReservationRecord({
            date: selectedDate,
            startTime: selectedStartTime,
            duration: selectedDuration,
            manager: selectedManager,
            purpose: meetingPurpose,
            prepCodes,
          });
        }

        if (profile?.id && (prepCodes.length > 0 || meetingMemo.trim())) {
          try {
            await supabase.from('concierge_requests').insert([
              {
                profile_id: profile.id,
                request_type: `[미팅사전준비 ${selectedDate} ${selectedStartTime} ${selectedManager}] ${meetingPurpose}${
                  prepCodes.length ? ' / 품번:' + prepCodes.join(',') : ''
                }${meetingMemo.trim() ? ' / 메모:' + meetingMemo.trim() : ''}`,
              },
            ]);
          } catch {}
        }

        await scheduleMeetingPushReminder(selectedDate, selectedStartTime, selectedManager);
        queryClient.invalidateQueries({ queryKey: ['reservation-slots', selectedDate, selectedManager] });

        Alert.alert(
          '쇼룸 예약 확정 완료',
          `${selectedDate} ${selectedStartTime} (${selectedDuration}분)\n담당: ${selectedManager} 매니저${
            prepCodes.length > 0 ? `\n사전 세팅 요청: ${prepCodes.length}종` : ''
          }`,
          [{ text: '확인', onPress: () => refetchSlots() }]
        );
      } else {
        throw new Error(data.message || '예약 처리 중 확인이 필요합니다.');
      }
    } catch (error) {
      Alert.alert('예약 실패', error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderCalendar = () => {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const days = [];

    for (let i = 0; i < firstDay; i++) {
      days.push(<View key={`empty-${i}`} style={styles.calCell} />);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateObj = new Date(year, month, d);
      const dateString = formatDate(dateObj);
      const isPast = dateString < todayStr;
      const isSelected = dateString === selectedDate;
      const isToday = dateString === todayStr;
      const hasBooking = bookedDateSet.has(dateString);
      const isSun = dateObj.getDay() === 0;

      days.push(
        <TouchableOpacity
          key={d}
          disabled={isPast}
          style={[
            styles.calCell,
            isToday && !isSelected && styles.calCellToday,
            isSelected && styles.calCellActive,
          ]}
          onPress={() => {
            Haptics.selectionAsync();
            setSelectedDate(dateString);
          }}
        >
          <Text
            style={[
              styles.calText,
              isSelected && styles.calTextActive,
              isPast && styles.calTextDisabled,
              !isPast && !isSelected && isSun && { color: '#DC2626' },
            ]}
          >
            {d}
          </Text>
          {hasBooking && (
            <View
              style={[
                styles.bookedDot,
                isSelected && { backgroundColor: '#FDBA74' },
              ]}
            />
          )}
        </TouchableOpacity>
      );
    }
    return days;
  };

  const isProfileContactMissing = !profile?.company || !profile?.phone;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 4 }}>
          <Ionicons name="close" size={25} color="#111827" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>쇼룸 방문 · 미팅 예약</Text>
        <View style={{ width: 32 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 32 }}
        >
          {/* 예정된 미팅 카드 (사전 세팅 품번 표시 및 공유 보강) */}
          {upcomingReservations.length > 0 && (
            <View style={[styles.sectionBox, { backgroundColor: '#FFF4ED', borderColor: '#FED7AA' }]}>
              <Text style={[styles.sectionTitle, { color: '#9A3412', marginBottom: 10 }]}>
                나의 예정된 쇼룸 미팅 ({upcomingReservations.length}건)
              </Text>
              {upcomingReservations.map((r) => (
                <View key={r.id} style={styles.myBookingRow}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#111827' }}>
                      {r.date} · {r.startTime} ({r.duration}분)
                    </Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#EA580C', marginTop: 2 }}>
                      담당: {r.manager} 매니저 {r.purpose ? `· ${r.purpose}` : ''}
                    </Text>
                    {r.cleanPrepCodes.length > 0 && (
                      <Text numberOfLines={1} style={{ fontSize: 11, color: '#6B7280', marginTop: 3 }}>
                        사전 세팅: {r.cleanPrepCodes.slice(0, 4).join(', ')}
                        {r.cleanPrepCodes.length > 4 ? ` 외 ${r.cleanPrepCodes.length - 4}종` : ''}
                      </Text>
                    )}
                  </View>
                  <TouchableOpacity
                    style={{ marginRight: 10, padding: 4 }}
                    onPress={() =>
                      Share.share({
                        message:
                          `[Object.tex 쇼룸 미팅 예약]\n` +
                          `일시: ${r.date} ${r.startTime} (${r.duration}분)\n` +
                          `담당: ${r.manager} 매니저${r.purpose ? `\n목적: ${r.purpose}` : ''}` +
                          (r.cleanPrepCodes.length > 0
                            ? `\n사전 세팅 자재: ${r.cleanPrepCodes.join(', ')}`
                            : ''),
                      })
                    }
                  >
                    <Ionicons name="share-outline" size={18} color="#EA580C" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ padding: 4 }}
                    onPress={() =>
                      Alert.alert('내역 숨기기', '앱 목록에서 이 예약 메모를 지울까요?', [
                        { text: '취소', style: 'cancel' },
                        {
                          text: '지우기',
                          style: 'destructive',
                          onPress: () => removeReservationRecord(r.id),
                        },
                      ])
                    }
                  >
                    <Ionicons name="close-circle-outline" size={19} color="#6B7280" />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}

          {/* 1. 담당 매니저 및 예약자 확인 */}
          <View style={styles.sectionBox}>
            <Text style={styles.sectionTitle}>1. 담당 매니저 선택</Text>
            <View style={styles.managerRow}>
              {CONFIG.MANAGERS.map((m) => (
                <TouchableOpacity
                  key={m}
                  style={[styles.managerBtn, selectedManager === m && styles.managerBtnActive]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setSelectedManager(m);
                  }}
                >
                  <Text style={[styles.managerText, selectedManager === m && styles.managerTextActive]}>
                    {m}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {isProfileContactMissing ? (
              <View style={styles.inlineContactBox}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#9A3412', marginBottom: 7 }}>
                  예약 안내를 받을 업체명과 연락처를 입력해 주세요
                </Text>
                <View style={{ flexDirection: 'row', gap: 7 }}>
                  <TextInput
                    style={[styles.memoInput, { flex: 1, backgroundColor: '#FFFFFF' }]}
                    placeholder="업체명 / 브랜드명"
                    placeholderTextColor="#9CA3AF"
                    value={guestCompany}
                    onChangeText={setGuestCompany}
                  />
                  <TextInput
                    style={[styles.memoInput, { flex: 1.1, backgroundColor: '#FFFFFF' }]}
                    placeholder="연락처 (010-...)"
                    placeholderTextColor="#9CA3AF"
                    keyboardType="phone-pad"
                    value={guestPhone}
                    onChangeText={setGuestPhone}
                  />
                </View>
              </View>
            ) : (
              <View style={styles.confirmedContactStrip}>
                <Ionicons name="person-circle-outline" size={15} color="#6B7280" />
                <Text numberOfLines={1} style={{ fontSize: 12, color: '#4B5563', fontWeight: '600', flex: 1 }}>
                  예약자: {profile.company} · {profile.name || '담당자'} ({profile.phone})
                </Text>
              </View>
            )}
          </View>

          {/* 2. 날짜 선택 (빠른 오늘/다음영업일 이동 + 월간 달력) */}
          <View style={styles.sectionBox}>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>2. 방문 날짜 선택</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {[
                  { label: '오늘', dStr: todayStr },
                  { label: '다음 영업일', dStr: nextBizDayStr },
                ].map((qd) => {
                  const on = selectedDate === qd.dStr;
                  return (
                    <TouchableOpacity
                      key={qd.label}
                      style={[styles.quickDateChip, on && styles.quickDateChipOn]}
                      onPress={() => {
                        Haptics.selectionAsync();
                        const [yy, mm] = qd.dStr.split('-').map(Number);
                        setCurrentMonth(new Date(yy, mm - 1, 1));
                        setSelectedDate(qd.dStr);
                      }}
                    >
                      <Text style={[styles.quickDateTxt, on && { color: '#FFFFFF' }]}>{qd.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={[styles.calHeader, { marginTop: 12 }]}>
              <TouchableOpacity
                onPress={() =>
                  setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1))
                }
                style={{ padding: 4 }}
              >
                <Ionicons name="chevron-back" size={21} color="#111827" />
              </TouchableOpacity>
              <Text style={styles.calMonthTitle}>
                {currentMonth.getFullYear()}년 {currentMonth.getMonth() + 1}월
              </Text>
              <TouchableOpacity
                onPress={() =>
                  setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1))
                }
                style={{ padding: 4 }}
              >
                <Ionicons name="chevron-forward" size={21} color="#111827" />
              </TouchableOpacity>
            </View>

            <View style={styles.calWeekRow}>
              {['일', '월', '화', '수', '목', '금', '토'].map((w) => (
                <Text key={w} style={[styles.calWeekText, w === '일' && { color: '#DC2626' }]}>
                  {w}
                </Text>
              ))}
            </View>
            <View style={styles.calGrid}>{renderCalendar()}</View>
          </View>

          {/* 3. 시간 및 소요시간 선택 (캐싱 & 스켈레톤 슬롯 적용) */}
          <View style={styles.sectionBox}>
            <View style={[styles.rowBetween, { marginBottom: 12 }]}>
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>3. 시간 및 소요시간 선택</Text>
              {isSlotsFetching && <ActivityIndicator size="small" color="#EA580C" />}
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.durationRow}>
              {DURATIONS.map((dur) => (
                <TouchableOpacity
                  key={dur.val}
                  style={[styles.durationBtn, selectedDuration === dur.val && styles.durationBtnActive]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setSelectedDuration(dur.val);
                    setSelectedStartTime(null);
                  }}
                >
                  <Text style={[styles.durationText, selectedDuration === dur.val && { color: '#FFFFFF' }]}>
                    {dur.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {maxReached && (
              <View style={styles.maxReachedBanner}>
                <Ionicons name="information-circle-outline" size={15} color="#9A3412" />
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#9A3412', flex: 1 }}>
                  해당 담당자의 당일 예약이 마감되었습니다. 다른 날짜나 매니저를 선택해 주세요.
                </Text>
              </View>
            )}

            {slotError ? (
              <View style={styles.slotErrorBox}>
                <Text style={{ fontSize: 12.5, color: '#DC2626', fontWeight: '600' }}>
                  시간표를 불러오지 못했습니다.
                </Text>
                <TouchableOpacity style={styles.retryMiniBtn} onPress={() => refetchSlots()}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#111827' }}>다시 조회</Text>
                </TouchableOpacity>
              </View>
            ) : isSlotsLoading && timeSlots.length === 0 ? (
              <View style={styles.timeGrid}>
                {SKELETON_TIMES.map((sk) => (
                  <View key={sk} style={[styles.timeSlot, { backgroundColor: '#F3F4F6', borderColor: '#F3F4F6' }]}>
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: 'transparent' }}>{sk}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.timeGrid}>
                {timeSlots.length === 0 ? (
                  <Text style={{ color: '#9CA3AF', fontSize: 13 }}>선택 가능한 시간이 없습니다.</Text>
                ) : (
                  timeSlots.map((slot, idx) => {
                    const isPastTimeToday = (() => {
                      if (selectedDate !== todayStr || !slot?.time) return false;
                      const [sh, sm] = String(slot.time).split(':').map(Number);
                      const now = new Date();
                      return sh * 60 + (sm || 0) <= now.getHours() * 60 + now.getMinutes();
                    })();
                    const ok = !isPastTimeToday && slot.isAvailable && isDurationValid(idx, selectedDuration);
                    const on = selectedStartTime === slot.time;

                    return (
                      <TouchableOpacity
                        key={idx}
                        disabled={!ok}
                        style={[styles.timeSlot, on && styles.timeSlotActive, !ok && styles.timeSlotDisabled]}
                        onPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                          setSelectedStartTime(slot.time);
                        }}
                      >
                        <Text style={[styles.timeText, on && { color: '#FFFFFF' }, !ok && { color: '#D1D5DB' }]}>
                          {slot.time}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>
            )}
          </View>

          {/* 4. 미팅 목적 & 비주얼 사전 자재 세팅 보드 */}
          <View style={styles.sectionBox}>
            <Text style={styles.sectionTitle}>4. 미팅 목적 및 사전 자재 세팅 요청</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 14 }}>
              {MEETING_PURPOSES.map((p) => (
                <TouchableOpacity
                  key={p}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setMeetingPurpose(p);
                  }}
                  style={[
                    styles.purposeChip,
                    meetingPurpose === p && { backgroundColor: '#111827', borderColor: '#111827' },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: meetingPurpose === p ? '#FFFFFF' : '#4B5563',
                    }}
                  >
                    {p}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* 비주얼 사전 세팅 보드 헤더 */}
            <View style={styles.prepBoardBox}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.prepBoardTitle}>
                    미팅 테이블 사전 세팅 보드{' '}
                    <Text style={{ color: '#EA580C' }}>({chosenPrepList.length}종 선택)</Text>
                  </Text>
                  <Text style={styles.prepBoardSub}>
                    방문 전 원단 스와치·단추·스팟 롤을 테이블에 미리 준비해 드립니다
                  </Text>
                </View>

                <TouchableOpacity
                  style={styles.addCodeToggleBtn}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setPrepSearchOpen(!prepSearchOpen);
                  }}
                >
                  <Ionicons name={prepSearchOpen ? 'close' : 'add'} size={14} color="#EA580C" />
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#EA580C' }}>
                    {prepSearchOpen ? '닫기' : '품번 추가'}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* 카탈로그 · 스팟 원단 직접 검색 추가 드로어 */}
              {prepSearchOpen && (
                <View style={styles.prepSearchWrap}>
                  <View style={styles.prepSearchInputRow}>
                    <Ionicons name="search" size={15} color="#9CA3AF" />
                    <TextInput
                      style={styles.prepSearchInput}
                      placeholder="세팅 요청할 품번 검색 (예: KT-3101, MKH95, OBJ039)"
                      placeholderTextColor="#9CA3AF"
                      autoCapitalize="characters"
                      autoCorrect={false}
                      value={prepSearchQuery}
                      onChangeText={setPrepSearchQuery}
                    />
                    {prepSearchQuery.length > 0 && (
                      <TouchableOpacity onPress={() => setPrepSearchQuery('')}>
                        <Ionicons name="close-circle" size={16} color="#D1D5DB" />
                      </TouchableOpacity>
                    )}
                  </View>

                  {prepSearchResults.length > 0 && (
                    <View style={{ marginTop: 7, gap: 5 }}>
                      {prepSearchResults.map((sug) => {
                        const trim = isTrimItem(sug);
                        return (
                          <TouchableOpacity
                            key={`psug-${sug.article}`}
                            style={styles.prepSugRow}
                            onPress={() => handleAddManualPrepItem(sug)}
                          >
                            {sug.thumb ? (
                              <FastThumb uri={sug.thumb} style={styles.prepSugThumb} contentFit="cover" />
                            ) : (
                              <View style={[styles.prepSugThumb, { justifyContent: 'center', alignItems: 'center' }]}>
                                <Ionicons name="cube-outline" size={13} color="#9CA3AF" />
                              </View>
                            )}
                            <View style={{ flex: 1, marginLeft: 8 }}>
                              <Text style={{ fontSize: 13, fontWeight: '800', color: '#111827' }}>
                                {sug.article}
                              </Text>
                              <Text numberOfLines={1} style={{ fontSize: 11, color: '#6B7280' }}>
                                {sug.sub_category || (trim ? '부자재' : sug.comp || sug.supplier)}
                              </Text>
                            </View>
                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#EA580C' }}>+ 추가</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>
              )}

              {/* 내 24H 스팟 홀딩 · 장바구니 · 스크랩북 비주얼 선택 스트립 */}
              {enrichedCandidates.length > 0 ? (
                <>
                  <View style={[styles.rowBetween, { marginTop: 10, marginBottom: 6 }]}>
                    <Text style={{ fontSize: 11, fontWeight: '600', color: '#6B7280' }}>
                      썸네일 터치 시 15초 영상·조직 확인 / 카드 터치 시 선택
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        Haptics.selectionAsync();
                        if (selectedPrepCodes.size > 0) {
                          setSelectedPrepCodes(new Set());
                        } else {
                          setSelectedPrepCodes(
                            new Set(enrichedCandidates.slice(0, 15).map((c) => c.article.toUpperCase()))
                          );
                        }
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#374151' }}>
                        {selectedPrepCodes.size > 0 ? '전체 해제' : '전체 선택'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
                  >
                    {enrichedCandidates.map((item) => {
                      const codeKey = item.article.toUpperCase();
                      const checked = selectedPrepCodes.has(codeKey);
                      const trim = isTrimItem(item);

                      return (
                        <TouchableOpacity
                          key={`prep-${codeKey}`}
                          activeOpacity={0.88}
                          style={[styles.prepCard, checked && styles.prepCardOn]}
                          onPress={() => togglePrepCode(item.article)}
                        >
                          <View style={{ position: 'relative' }}>
                            <TouchableOpacity
                              activeOpacity={0.9}
                              style={styles.prepThumbBox}
                              onPress={() => {
                                Keyboard.dismiss();
                                if (item.thumb || item.video_url) {
                                  Haptics.selectionAsync();
                                  setSliderTarget(item);
                                } else {
                                  togglePrepCode(item.article);
                                }
                              }}
                            >
                              {item.thumb ? (
                                <FastThumb uri={item.thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                              ) : (
                                <FallbackThumbnail size={78} />
                              )}

                              <View
                                style={[
                                  styles.prepSourceTag,
                                  item._isSpotHold && { backgroundColor: '#065F46' },
                                  trim && { backgroundColor: '#92400E' },
                                ]}
                              >
                                <Text style={styles.prepSourceTagTxt}>
                                  {item._isSpotHold ? '⚡24H홀딩' : trim ? '부자재' : item._sourceLabel}
                                </Text>
                              </View>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={styles.prepCheckBadge}
                              onPress={() => togglePrepCode(item.article)}
                            >
                              <Ionicons
                                name={checked ? 'checkmark-circle' : 'ellipse-outline'}
                                size={20}
                                color={checked ? '#EA580C' : '#D1D5DB'}
                              />
                            </TouchableOpacity>
                          </View>

                          <Text numberOfLines={1} style={styles.prepCodeTxt}>
                            {item.article}
                          </Text>
                          <Text numberOfLines={1} style={styles.prepSpecTxt}>
                            {item.sub_category ||
                              (item.comp
                                ? translateComp
                                  ? translateComp(item.comp)
                                  : item.comp
                                : item.supplier || 'OBJECT')}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </>
              ) : (
                <TouchableOpacity
                  style={styles.emptyPrepGuide}
                  onPress={() => setPrepSearchOpen(true)}
                >
                  <Ionicons name="pricetag-outline" size={16} color="#9CA3AF" />
                  <Text style={{ fontSize: 12, color: '#6B7280', fontWeight: '600' }}>
                    우측 상단 [+ 품번 추가]를 눌러 쇼룸에서 실물을 확인할 품번을 골라보세요
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {/* 방문 인원 · 빠른 메모 태그 */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, marginBottom: 8 }}
            >
              {QUICK_MEMO_TAGS.map((tag) => (
                <TouchableOpacity
                  key={tag}
                  style={styles.quickMemoChip}
                  onPress={() => {
                    Haptics.selectionAsync();
                    const token = `[${tag}] `;
                    if (!meetingMemo.includes(token.trim())) {
                      setMeetingMemo((prev) => (prev ? `${prev} ${token.trim()}` : token));
                    }
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#4B5563' }}>+ {tag}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TextInput
              style={styles.memoInput}
              placeholder="방문 인원 또는 찾으시는 원단·단추 스펙 메모 (선택)"
              placeholderTextColor="#9CA3AF"
              value={meetingMemo}
              onChangeText={setMeetingMemo}
            />
          </View>
        </ScrollView>

        <View style={styles.bottomBar}>
          <View style={styles.summaryBox}>
            <Text style={styles.summaryLabel}>
              {selectedManager} 매니저
              {chosenPrepList.length > 0 ? ` · 자재 세팅 ${chosenPrepList.length}종` : ''}
            </Text>
            <Text style={styles.summaryValue}>
              {selectedDate} {selectedStartTime ? `${selectedStartTime} (${selectedDuration}분)` : '· 시간 선택'}
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.submitBtn, (!selectedStartTime || isSubmitting) && { backgroundColor: '#D1D5DB' }]}
            disabled={!selectedStartTime || isSubmitting}
            onPress={() =>
              Alert.alert(
                '쇼룸 예약 확정',
                `일시: ${selectedDate} ${selectedStartTime} (${selectedDuration}분)\n담당: ${selectedManager} 매니저\n목적: ${meetingPurpose}${
                  chosenPrepList.length > 0 ? `\n사전 세팅: ${chosenPrepList.length}종` : ''
                }\n\n예약을 확정하시겠습니까?`,
                [
                  { text: '취소', style: 'cancel' },
                  { text: '예약 확정', onPress: submitBooking },
                ]
              )
            }
          >
            {isSubmitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.submitBtnText}>예약 확정하기</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* 사전 세팅 자재 썸네일 터치 시 열리는 15초 모션 & 다각도 슬라이더 */}
      <MediaQuickSliderModal
        visible={Boolean(sliderTarget)}
        item={sliderTarget}
        onClose={() => setSliderTarget(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 11,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  headerTitle: { fontSize: 16.5, fontWeight: '800', color: '#111827' },
  sectionBox: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: __R.IS_MINI ? 12 : 16,
    marginTop: __R.IS_MINI ? 10 : 13,
    borderRadius: 13,
    padding: __R.IS_MINI ? 13 : 16,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: '#111827', marginBottom: 12 },
  myBookingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 11,
    borderRadius: 9,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#FED7AA',
  },

  managerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  managerBtn: {
    minWidth: '30%',
    flexGrow: 1,
    paddingVertical: __R.IS_MINI ? 9 : 11,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#EAECEF',
    alignItems: 'center',
  },
  managerBtnActive: { backgroundColor: '#111827', borderColor: '#111827' },
  managerText: { fontSize: 13.5, fontWeight: '600', color: '#6B7280' },
  managerTextActive: { color: '#FFFFFF', fontWeight: '700' },

  inlineContactBox: {
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  confirmedContactStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 11,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },

  quickDateChip: {
    paddingHorizontal: 9.5,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
  },
  quickDateChipOn: { backgroundColor: '#111827' },
  quickDateTxt: { fontSize: 11.5, fontWeight: '700', color: '#4B5563' },

  calHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  calMonthTitle: { fontSize: 15.5, fontWeight: '800', color: '#111827' },
  calWeekRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    paddingBottom: 7,
    marginBottom: 7,
  },
  calWeekText: { flex: 1, textAlign: 'center', fontSize: 11.5, fontWeight: '600', color: '#9CA3AF' },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calCell: {
    width: '14.28%',
    height: __R.IS_MINI ? 36 : 41,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 3,
  },
  calCellToday: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 20,
  },
  calCellActive: { backgroundColor: '#111827', borderRadius: 20 },
  calText: { fontSize: 14, fontWeight: '600', color: '#374151' },
  calTextActive: { color: '#FFFFFF', fontWeight: '700' },
  calTextDisabled: { color: '#D1D5DB' },
  bookedDot: {
    position: 'absolute',
    bottom: 4,
    width: 4.5,
    height: 4.5,
    borderRadius: 2.25,
    backgroundColor: '#EA580C',
  },

  durationRow: { flexDirection: 'row', marginBottom: 12, gap: 7 },
  durationBtn: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 8, backgroundColor: '#F3F4F6' },
  durationBtnActive: { backgroundColor: '#EA580C' },
  durationText: { fontSize: 12.5, fontWeight: '700', color: '#4B5563' },

  maxReachedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 9,
    padding: 10,
    marginBottom: 10,
  },
  slotErrorBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 10,
    borderRadius: 9,
    backgroundColor: '#FEF2F2',
  },
  retryMiniBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
  },

  timeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  timeSlot: {
    width: '23%',
    paddingVertical: __R.IS_MINI ? 8.5 : 10.5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EAECEF',
    alignItems: 'center',
  },
  timeSlotActive: { backgroundColor: '#111827', borderColor: '#111827' },
  timeSlotDisabled: { backgroundColor: '#F8F9FA', borderColor: '#F3F4F6' },
  timeText: { fontSize: 12.5, fontWeight: '700', color: '#111827' },

  purposeChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },

  prepBoardBox: {
    backgroundColor: '#F8F9FA',
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#EAECEF',
    padding: 12,
    marginBottom: 12,
  },
  prepBoardTitle: { fontSize: 13, fontWeight: '800', color: '#111827' },
  prepBoardSub: { fontSize: 11, color: '#6B7280', marginTop: 2 },
  addCodeToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 9,
    paddingVertical: 5.5,
    borderRadius: 8,
  },

  prepSearchWrap: { marginTop: 10 },
  prepSearchInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 38,
  },
  prepSearchInput: { flex: 1, marginLeft: 6, fontSize: 12.5, color: '#111827', paddingVertical: 0 },
  prepSugRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  prepSugThumb: { width: 32, height: 32, borderRadius: 6, backgroundColor: '#F3F4F6' },

  prepCard: {
    width: 104,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 7,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  prepCardOn: {
    borderColor: '#EA580C',
    borderWidth: 1.5,
    backgroundColor: '#FFFDFB',
  },
  prepThumbBox: {
    width: '100%',
    height: 76,
    borderRadius: 7,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
  },
  prepSourceTag: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    backgroundColor: 'rgba(17,24,39,0.75)',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  prepSourceTagTxt: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '800' },
  prepCheckBadge: {
    position: 'absolute',
    top: 3,
    right: 3,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 11,
  },
  prepCodeTxt: { fontSize: 12, fontWeight: '800', color: '#111827', marginTop: 6 },
  prepSpecTxt: { fontSize: 10, color: '#6B7280', marginTop: 1 },

  emptyPrepGuide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 10,
    padding: 10,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },

  quickMemoChip: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 5.5,
    borderRadius: 8,
  },
  memoInput: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
    borderRadius: 9,
    paddingHorizontal: 12,
    height: 40,
    fontSize: 13,
    color: '#111827',
  },

  bottomBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#EAECEF',
    paddingHorizontal: 18,
    paddingTop: 11,
    paddingBottom: Platform.OS === 'ios' ? 16 : 14,
  },
  summaryBox: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 9 },
  summaryLabel: { fontSize: 12.5, fontWeight: '700', color: '#EA580C' },
  summaryValue: { fontSize: 13, fontWeight: '700', color: '#111827' },
  submitBtn: {
    height: __R.IS_MINI ? 45 : 50,
    backgroundColor: '#111827',
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
