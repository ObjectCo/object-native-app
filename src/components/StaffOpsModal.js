import React, { useState, useMemo } from 'react';
import {
  View, Text, Modal, TouchableOpacity, ScrollView, TextInput,
  StyleSheet, SafeAreaView, ActivityIndicator, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { supabase } from '../../supabase';
import { CONFIG } from '../config';
import SmartZoomView from './SmartZoomView';
import FallbackThumbnail from './FallbackThumbnail';
import { cleanObjArticle } from '../utils/cleanArticle';
import { FastThumb } from '../utils/fastBoot';
import { stripButtonSizeFromMemo } from '../utils/buttonSizePricing';

const STATUS_OPTIONS = ['접수 대기', '처리 중', '발송 완료', '취소/거절'];
const QUICK_MEMOS = ['스와치 우편 발송 완료', '당일 퀵 발송 완료', '쇼룸 픽업 준비 완료', '재고 확인 후 안내 예정'];

const formatRemain = (holdUntil) => {
  if (!holdUntil) return '24H';
  const diff = new Date(holdUntil).getTime() - Date.now();
  if (diff <= 0) return '만료 임박';
  const h = Math.floor(diff / 3600000);
  const m = Math.max(1, Math.floor((diff % 3600000) / 60000));
  return h > 0 ? `${h}시간 ${m}분 남음` : `${m}분 남음`;
};

export default function StaffOpsModal({ visible, onClose, managerName = '매니저' }) {
  const queryClient = useQueryClient();
  const staffPin = CONFIG.STAFF_PIN || '1004';

  const [tab, setTab] = useState('ORDERS');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [editingMemoMap, setEditingMemoMap] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [checkedPrepIds, setCheckedPrepIds] = useState({});
  const [zoomUri, setZoomUri] = useState(null);

  const { data: opsData, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['staff-live-ops'],
    enabled: visible,
    staleTime: 1000 * 20,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('staff_get_live_ops', { p_pin: staffPin, p_limit: 40 });
      if (error) throw new Error(error.message);
      return data || { orders: [], requests: [], holds: [] };
    },
  });

  const orders = Array.isArray(opsData?.orders) ? opsData.orders : [];
  const requests = Array.isArray(opsData?.requests) ? opsData.requests : [];
  const holds = Array.isArray(opsData?.holds) ? opsData.holds : [];

  const meetingPreps = useMemo(
    () => requests.filter((r) => String(r?.request_type || '').includes('[미팅사전준비')),
    [requests]
  );

  const filteredOrders = useMemo(
    () => (statusFilter === 'ALL' ? orders : orders.filter((o) => (o.status || '접수 대기') === statusFilter)),
    [orders, statusFilter]
  );

  const handleUpdateOrder = async (ord, nextStatus) => {
    const idStr = String(ord.id);
    const memoVal = editingMemoMap[idStr] !== undefined ? editingMemoMap[idStr] : ord.admin_memo || '';
    setSavingId(idStr);
    try {
      const { error } = await supabase.rpc('staff_update_order_status', {
        p_pin: staffPin,
        p_order_id: idStr,
        p_status: nextStatus || ord.status || '접수 대기',
        p_admin_memo: memoVal,
      });
      if (error) throw error;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await refetch();
      queryClient.invalidateQueries({ queryKey: ['history'] });
    } catch (e) {
      Alert.alert('업데이트 오류', e?.message || '처리 중 문제가 발생했습니다.');
    } finally {
      setSavingId(null);
    }
  };

  const handleReleaseHold = (skuCode, compName) => {
    Alert.alert('홀딩 해제', `[${skuCode}] (${compName || '고객사'}) 홀딩을 해제할까요?`, [
      { text: '취소', style: 'cancel' },
      {
        text: '해제',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('release_my_spot_hold', {
            p_sku_code: skuCode,
            p_user_key: 'STAFF_1004',
            p_company: '',
          });
          if (!error) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            refetch();
            queryClient.invalidateQueries({ queryKey: ['deadstock-rolls'] });
          }
        },
      },
    ]);
  };

  if (!visible) return null;
  const waitingCnt = orders.filter((o) => (o.status || '접수 대기') === '접수 대기').length;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={st.container}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={st.header}>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <Ionicons name="close" size={24} color="#111827" />
            </TouchableOpacity>
            <View style={{ alignItems: 'center' }}>
              <Text style={st.eyebrow}>SHOWROOM LIVE OPS · {managerName}</Text>
              <Text style={st.title}>쇼룸 현장 관제 콘솔</Text>
            </View>
            <TouchableOpacity onPress={() => refetch()} style={{ padding: 4 }}>
              {isFetching ? <ActivityIndicator size="small" color="#EA580C" /> : <Ionicons name="refresh" size={21} color="#111827" />}
            </TouchableOpacity>
          </View>

          <View style={st.tabRow}>
            {[
              { k: 'ORDERS', l: `발주 (${waitingCnt > 0 ? `대기 ${waitingCnt}` : orders.length})` },
              { k: 'PREPS', l: `미팅세팅 (${meetingPreps.length})` },
              { k: 'HOLDS', l: `24H홀딩 (${holds.length})` },
            ].map((t) => (
              <TouchableOpacity key={t.k} style={[st.tabBtn, tab === t.k && st.tabBtnOn]} onPress={() => setTab(t.k)}>
                <Text style={[st.tabTxt, tab === t.k && st.tabTxtOn]}>{t.l}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {isLoading ? (
            <View style={st.center}><ActivityIndicator size="large" color="#111827" /></View>
          ) : tab === 'ORDERS' ? (
            <>
              <View style={st.filterBar}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 6 }}>
                  {['ALL', ...STATUS_OPTIONS].map((sName) => (
                    <TouchableOpacity key={sName} style={[st.chip, statusFilter === sName && st.chipOn]} onPress={() => setStatusFilter(sName)}>
                      <Text style={[st.chipTxt, statusFilter === sName && { color: '#FFFFFF' }]}>
                        {sName === 'ALL' ? `전체 (${orders.length})` : sName}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 44 }} keyboardShouldPersistTaps="handled">
                {filteredOrders.map((ord) => {
                  const idStr = String(ord.id);
                  const curStatus = ord.status || '접수 대기';
                  let rawItems = [];
                  try { rawItems = typeof ord.items === 'string' ? JSON.parse(ord.items) : ord.items || []; } catch {}
                  const itemsList = Array.isArray(rawItems) ? rawItems : [];
                  const memoDraft = editingMemoMap[idStr] !== undefined ? editingMemoMap[idStr] : ord.admin_memo || '';

                  return (
                    <View key={idStr} style={st.card}>
                      <View style={st.rowBetween}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={st.compTxt}>{ord.customer_company || '고객사'} · {ord.customer_name || '담당자'}</Text>
                          <Text style={st.metaTxt}>
                            {ord.created_at ? new Date(ord.created_at).toLocaleString('ko-KR') : ''}
                            {ord.customer_manager ? ` · 전담 ${ord.customer_manager}` : ''}
                          </Text>
                        </View>
                        <View style={[st.statusBadge, curStatus === '발송 완료' && { backgroundColor: '#DCFCE7' }]}>
                          <Text style={[st.statusBadgeTxt, curStatus === '발송 완료' && { color: '#166534' }]}>{curStatus}</Text>
                        </View>
                      </View>

                      {(ord.delivery_info || ord.customer_address) ? (
                        <Text style={st.addrTxt} numberOfLines={2}>배송: {ord.delivery_info || ord.customer_address}</Text>
                      ) : null}

                      <View style={st.itemsWrap}>
                        {itemsList.map((it, idx) => {
                          const photo = it.labelPhoto || it.thumb || null;
                          const cleanCode = cleanObjArticle(it.article || '');
                          const isSw = (it.orderType || '스와치') === '스와치' && it.unit !== 'PCS';
                          const cleanItMemo = stripButtonSizeFromMemo(it.itemMemo || '');
                          return (
                            <View key={`${idStr}-${idx}`} style={st.itemRow}>
                              <TouchableOpacity style={st.itemThumb} onPress={() => photo && setZoomUri(photo)}>
                                {photo ? (
                                  photo.startsWith('http') ? <FastThumb uri={photo} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                                  : <Image source={{ uri: photo }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                                ) : <FallbackThumbnail size={34} />}
                              </TouchableOpacity>
                              <View style={{ flex: 1 }}>
                                <Text style={st.itemCode}>{cleanCode}{it.selectedSize ? ` (${it.selectedSize})` : ''}</Text>
                                {cleanItMemo ? <Text style={{ fontSize: 11, color: '#EA580C' }}>메모: {cleanItMemo}</Text> : null}
                              </View>
                              <Text style={st.itemQty}>{isSw ? '스와치 1장' : `${it.orderType || '주문'} ${it.estYards || 1}${it.unit || 'M'}`}</Text>
                            </View>
                          );
                        })}
                      </View>

                      <View style={st.actionBox}>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5, marginBottom: 6 }}>
                          {QUICK_MEMOS.map((qm) => (
                            <TouchableOpacity
                              key={qm}
                              style={st.qChip}
                              onPress={() => setEditingMemoMap((p) => ({ ...p, [idStr]: p[idStr] ? `${p[idStr]} · ${qm}` : qm }))}
                            >
                              <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#4B5563' }}>+ {qm}</Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>

                        <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                          <TextInput
                            style={st.input}
                            placeholder="송장번호 · 퀵 기사 · 출고 안내 메모"
                            placeholderTextColor="#9CA3AF"
                            value={memoDraft}
                            onChangeText={(txt) => setEditingMemoMap((p) => ({ ...p, [idStr]: txt }))}
                          />
                          <TouchableOpacity style={st.saveBtn} disabled={savingId === idStr} onPress={() => handleUpdateOrder(ord, curStatus)}>
                            <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '700' }}>저장</Text>
                          </TouchableOpacity>
                        </View>

                        <View style={{ flexDirection: 'row', gap: 5 }}>
                          {STATUS_OPTIONS.map((stOpt) => (
                            <TouchableOpacity
                              key={stOpt}
                              disabled={savingId === idStr}
                              style={[st.stBtn, curStatus === stOpt && st.stBtnOn]}
                              onPress={() => handleUpdateOrder(ord, stOpt)}
                            >
                              <Text style={[st.stBtnTxt, curStatus === stOpt && { color: '#FFFFFF' }]}>{stOpt}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            </>
          ) : tab === 'PREPS' ? (
            <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
              {meetingPreps.map((req) => {
                const rid = String(req.id);
                const done = Boolean(checkedPrepIds[rid]);
                return (
                  <TouchableOpacity
                    key={rid}
                    style={[st.card, done && { opacity: 0.55 }]}
                    onPress={() => setCheckedPrepIds((p) => ({ ...p, [rid]: !p[rid] }))}
                  >
                    <View style={st.rowBetween}>
                      <Text style={st.compTxt}>{req.customer_company || '고객사'} · {req.customer_name || '담당자'}</Text>
                      <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={done ? '#059669' : '#EA580C'} />
                    </View>
                    <Text style={[st.addrTxt, { color: '#111827', fontWeight: '600' }]}>{req.request_type}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : (
            <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
              {holds.map((hr) => (
                <View key={hr.sku_code} style={st.card}>
                  <View style={st.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#059669' }}>
                        {formatRemain(hr.hold_until)} · {hr.hold_company || '고객사'}
                      </Text>
                      <Text style={[st.compTxt, { marginTop: 2 }]}>{cleanObjArticle(hr.article_number || hr.obj_code)}</Text>
                      <Text style={st.metaTxt}>SKU: {hr.sku_code} · 잔여 {hr.stock_m}M</Text>
                    </View>
                    <TouchableOpacity style={st.relBtn} onPress={() => handleReleaseHold(hr.sku_code, hr.hold_company)}>
                      <Text style={{ color: '#DC2626', fontSize: 11.5, fontWeight: '800' }}>해제</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </ScrollView>
          )}
        </KeyboardAvoidingView>
        <SmartZoomView visible={Boolean(zoomUri)} uri={zoomUri} title="스와치 사진 확인" onClose={() => setZoomUri(null)} />
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 11, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#EAECEF' },
  eyebrow: { fontSize: 9.5, fontWeight: '800', color: '#059669', letterSpacing: 0.6 },
  title: { fontSize: 16, fontWeight: '800', color: '#111827', marginTop: 1 },
  tabRow: { flexDirection: 'row', backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#EAECEF' },
  tabBtn: { flex: 1, paddingVertical: 11, alignItems: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabBtnOn: { borderBottomColor: '#111827' },
  tabTxt: { fontSize: 12.5, fontWeight: '600', color: '#9CA3AF' },
  tabTxtOn: { color: '#111827', fontWeight: '800' },
  filterBar: { backgroundColor: '#FFFFFF', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#EAECEF' },
  chip: { paddingHorizontal: 11, paddingVertical: 5.5, borderRadius: 14, backgroundColor: '#F3F4F6' },
  chipOn: { backgroundColor: '#111827' },
  chipTxt: { fontSize: 11.5, fontWeight: '700', color: '#4B5563' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 13, padding: 13, marginBottom: 10, borderWidth: 1, borderColor: '#EAECEF' },
  compTxt: { fontSize: 14.5, fontWeight: '800', color: '#111827' },
  metaTxt: { fontSize: 11.5, color: '#6B7280', marginTop: 2 },
  statusBadge: { backgroundColor: '#FFF4ED', paddingHorizontal: 8, paddingVertical: 3.5, borderRadius: 6 },
  statusBadgeTxt: { fontSize: 11, fontWeight: '800', color: '#EA580C' },
  addrTxt: { fontSize: 11.5, color: '#4B5563', marginTop: 6, lineHeight: 16.5 },
  itemsWrap: { marginTop: 8, borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingTop: 6 },
  itemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4.5, gap: 8 },
  itemThumb: { width: 34, height: 36, borderRadius: 6, overflow: 'hidden', backgroundColor: '#F3F4F6' },
  itemCode: { fontSize: 13, fontWeight: '800', color: '#111827' },
  itemQty: { fontSize: 11.5, fontWeight: '700', color: '#374151' },
  actionBox: { marginTop: 9, paddingTop: 9, borderTopWidth: 1, borderTopColor: '#EAECEF' },
  qChip: { backgroundColor: '#F3F4F6', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  input: { flex: 1, height: 36, backgroundColor: '#F8F9FA', borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, paddingHorizontal: 10, fontSize: 12, color: '#111827' },
  saveBtn: { backgroundColor: '#374151', justifyContent: 'center', paddingHorizontal: 11, borderRadius: 8 },
  stBtn: { flex: 1, paddingVertical: 7, borderRadius: 7, backgroundColor: '#F3F4F6', alignItems: 'center' },
  stBtnOn: { backgroundColor: '#111827' },
  stBtnTxt: { fontSize: 10.5, fontWeight: '800', color: '#4B5563' },
  relBtn: { backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA', paddingHorizontal: 10, paddingVertical: 6.5, borderRadius: 8 },
});
