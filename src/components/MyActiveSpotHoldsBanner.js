import React, { useContext, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import FallbackThumbnail from './FallbackThumbnail';
import { cleanObjArticle } from '../utils/cleanArticle';
import { FastThumb } from '../utils/fastBoot';
import { pushLiveNotification } from '../utils/liveNotifStore';
import { shouldAllowNotificationBySettings } from '../utils/appSettingsStore';
import * as __R from '../utils/responsive';

const SIDE_PAD = __R.IS_MINI ? 12 : 16;

export default function MyActiveSpotHoldsBanner({ navigation, compact = false }) {
  const { profile, cart = [], updateCart } = useContext(AppContext) || {};
  const queryClient = useQueryClient();
  const [spotUserKey, setSpotUserKey] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const [savedKey, sess] = await Promise.all([
          AsyncStorage.getItem('@object_spot_user_key'),
          supabase.auth.getSession(),
        ]);
        const uid = sess?.data?.session?.user?.id || sess?.data?.session?.user?.email || '';
        setSpotUserKey(uid || savedKey || '');
      } catch {}
    })();
  }, []);

  const { data: myHolds = [], refetch } = useQuery({
    queryKey: ['my-active-spot-holds-banner', spotUserKey, profile?.company],
    enabled: Boolean(spotUserKey || profile?.company),
    staleTime: 1000 * 45,
    queryFn: async () => {
      const { data } = await supabase
        .from('deadstock_rolls')
        .select('*')
        .eq('status', 'HOLDING');
      const now = Date.now();
      return (data || []).filter((r) => {
        if (r.hold_until && new Date(r.hold_until).getTime() <= now) return false;
        const byKey = spotUserKey && r.hold_user_key === spotUserKey;
        const byComp =
          profile?.company &&
          r.hold_company &&
          String(r.hold_company).trim().toLowerCase() === String(profile.company).trim().toLowerCase();
        return byKey || byComp;
      });
    },
  });

  useEffect(() => {
    const now = Date.now();
    myHolds.forEach((hr) => {
      if (!hr.hold_until) return;
      const remainMs = new Date(hr.hold_until).getTime() - now;
      if (remainMs > 0 && remainMs <= 3 * 3600000 && shouldAllowNotificationBySettings('HOLD')) {
        const code = cleanObjArticle(hr.article_number || hr.obj_code);
        const mins = Math.max(1, Math.round(remainMs / 60000));
        pushLiveNotification({
          id: `HOLD-EXP-${hr.sku_code}-${hr.hold_until}`,
          type: 'HOLD',
          article: code,
          title: `[24H 홀딩 만료 임박] ${code}`,
          body: `홀딩해 두신 스팟 원단(${hr.stock_m}M) 만료가 약 ${mins}분 남았습니다. 발주 접수 또는 쇼룸 방문 예약을 진행해 주세요.`,
        });
      }
    });
  }, [myHolds]);

  if (!myHolds.length) return null;

  const handleOrderNow = async (hr) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const code = cleanObjArticle(hr.article_number || hr.obj_code);
    const newItem = {
      id: `SPOT-${hr.sku_code}`,
      cartId: `SPOT-${hr.sku_code}-${Date.now()}`,
      article: code,
      supplier: hr.supplier || 'OBJECT',
      comp: hr.comp || '',
      weight: hr.weight || '',
      width: hr.width || '',
      price: Number(hr.price_krw || 0),
      priceNum: Number(hr.price_krw || 0),
      unit: 'M',
      currency: 'KRW',
      thumb: hr.thumb || null,
      detail_images: hr.detail_images || [],
      video_url: hr.video_url || '',
      orderType: '메인',
      estYards: Math.max(1, Math.round(Number(hr.stock_m || 1))),
      project: '기본 보관함',
      itemMemo: `[스팟 홀딩 발주 · ${hr.sku_code}${hr.color_code ? ` · ${hr.color_code}` : ''}]`,
      _isSpotArchive: true,
      inqPrice: !(Number(hr.price_krw) > 0),
      inqStock: false,
    };
    await updateCart([newItem, ...cart]);
    navigation?.navigate('Cart');
  };

  const handleShowroomBook = (hr) => {
    Haptics.selectionAsync();
    const code = cleanObjArticle(hr.article_number || hr.obj_code);
    navigation?.navigate('Reservation', {
      externalPrepItems: [
        {
          article: code,
          supplier: hr.supplier || 'OBJECT',
          comp: `${hr.comp || '스팟 원단'} · ${hr.stock_m}M (${hr.sku_code})`,
          thumb: hr.thumb || null,
          item_category: 'fabric',
        },
      ],
    });
  };

  const handleRelease = (hr) => {
    const code = cleanObjArticle(hr.article_number || hr.obj_code);
    Alert.alert('24시간 홀딩 해제', `[${code}] (${hr.stock_m}M) 홀딩을 해제할까요?`, [
      { text: '유지', style: 'cancel' },
      {
        text: '홀딩 해제',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('release_my_spot_hold', {
            p_sku_code: hr.sku_code,
            p_user_key: spotUserKey || '',
            p_company: profile?.company || '',
          });
          if (!error) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            refetch();
            queryClient.invalidateQueries({ queryKey: ['deadstock-rolls'] });
          } else {
            Alert.alert('해제 오류', error.message);
          }
        },
      },
    ]);
  };

  return (
    <View style={[st.wrap, compact && { marginHorizontal: 0, marginTop: 0, marginBottom: 12 }]}>
      <View style={st.topRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="flash" size={14} color="#059669" />
          <Text style={st.heading}>내가 홀딩 중인 24H 스팟 원단 ({myHolds.length}건)</Text>
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 9, marginTop: 8 }}>
        {myHolds.map((hr) => {
          const code = cleanObjArticle(hr.article_number || hr.obj_code);
          const diffMs = hr.hold_until ? new Date(hr.hold_until).getTime() - Date.now() : 86400000;
          const urgent = diffMs <= 3 * 3600000;
          const hrs = Math.max(0, Math.floor(diffMs / 3600000));
          const mins = Math.max(1, Math.floor((diffMs % 3600000) / 60000));

          return (
            <View key={hr.sku_code} style={[st.card, urgent && { borderColor: '#FDBA74', backgroundColor: '#FFFDFB' }]}>
              <View style={{ flexDirection: 'row', gap: 9 }}>
                <View style={st.thumb}>
                  {hr.thumb ? (
                    <FastThumb uri={hr.thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                  ) : (
                    <FallbackThumbnail size={48} />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[st.timerTxt, urgent && { color: '#EA580C' }]}>
                    {urgent ? '만료 임박 · ' : ''}
                    {hrs > 0 ? `${hrs}시간 ${mins}분 남음` : `${mins}분 남음`}
                  </Text>
                  <Text numberOfLines={1} style={st.codeTxt}>
                    {code} {hr.color_code ? `· ${hr.color_code}` : ''}
                  </Text>
                  <Text numberOfLines={1} style={st.metaTxt}>
                    잔여 {hr.stock_m}M {hr.price_krw > 0 ? `· ₩${Number(hr.price_krw).toLocaleString()}/M` : ''}
                  </Text>
                </View>
              </View>

              <View style={st.btnRow}>
                <TouchableOpacity style={st.primaryBtn} onPress={() => handleOrderNow(hr)}>
                  <Text style={st.primaryBtnTxt}>발주 담기</Text>
                </TouchableOpacity>
                <TouchableOpacity style={st.subBtn} onPress={() => handleShowroomBook(hr)}>
                  <Text style={st.subBtnTxt}>쇼룸 예약</Text>
                </TouchableOpacity>
                <TouchableOpacity style={st.relBtn} onPress={() => handleRelease(hr)}>
                  <Text style={st.relBtnTxt}>해제</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: {
    marginHorizontal: SIDE_PAD,
    marginTop: 14,
    padding: 12,
    borderRadius: 13,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heading: { fontSize: 12.5, fontWeight: '800', color: '#065F46' },
  card: {
    width: 264,
    backgroundColor: '#FFFFFF',
    borderRadius: 11,
    padding: 10,
    borderWidth: 1,
    borderColor: '#D1FAE5',
  },
  thumb: { width: 48, height: 52, borderRadius: 7, overflow: 'hidden', backgroundColor: '#F3F4F6' },
  timerTxt: { fontSize: 10.5, fontWeight: '800', color: '#059669' },
  codeTxt: { fontSize: 14, fontWeight: '800', color: '#111827', marginTop: 1 },
  metaTxt: { fontSize: 11, color: '#6B7280', marginTop: 1 },
  btnRow: { flexDirection: 'row', gap: 5, marginTop: 9 },
  primaryBtn: { flex: 1.15, backgroundColor: '#111827', paddingVertical: 6.5, borderRadius: 7, alignItems: 'center' },
  primaryBtnTxt: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  subBtn: { flex: 0.95, backgroundColor: '#F3F4F6', paddingVertical: 6.5, borderRadius: 7, alignItems: 'center' },
  subBtnTxt: { color: '#374151', fontSize: 11, fontWeight: '700' },
  relBtn: { paddingHorizontal: 8, paddingVertical: 6.5, borderRadius: 7, backgroundColor: '#FEF2F2', alignItems: 'center' },
  relBtnTxt: { color: '#DC2626', fontSize: 11, fontWeight: '700' },
});
