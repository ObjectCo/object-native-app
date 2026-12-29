import { slimOrderItemsForSubmit } from '../utils/orderPayloadOptimizer';
import React, { useState, useContext, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  SafeAreaView,
  Switch,
  Alert,
  Share,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import AddressBookModal from '../components/AddressBookModal';
import FallbackThumbnail from '../components/FallbackThumbnail';
import { formatFullAddress } from '../utils';
import { cleanObjArticle, sanitizeObjRecord } from '../utils/cleanArticle';
import { FastThumb } from '../utils/fastBoot';
import { ButtonCutoutThumb } from '../utils/buttonCutout';
import {
  getButtonMmChoices,
  resolvePriceForButtonMm,
  stripButtonSizeFromMemo,
} from '../utils/buttonSizePricing';
import { useAppSettings } from '../utils/appSettingsStore';

const DELIVERY_QUICK_TAGS = ['택배 발송', '오후 퀵 착불', '쇼룸 방문 픽업', '컬러카드 동봉 요청'];
const CHECKOUT_MANAGERS = ['배진경', '김종후', '김지원', '류섭규', '이문예'];
const cleanProfileVal = (v) => {
  const s = String(v ?? '').trim();
  if (!s || ['알 수 없음', '알수없음', 'EMPTY', 'NULL', 'UNDEFINED', '-'].includes(s.toUpperCase())) return '';
  return s;
};

const isButtonProduct = (item, meta) => {
  const cat = String(item?.item_category || meta?.item_category || '').toLowerCase();
  const art = String(item?.article || '').trim().toUpperCase();
  return cat === 'button' || /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(art);
};

const isTrimProduct = (item, meta) => {
  const cat = String(item?.item_category || meta?.item_category || '').toLowerCase();
  return isButtonProduct(item, meta) || cat === 'accessory';
};

const extractMmFromItem = (item, meta) => {
  if (item?.selectedSize) return item.selectedSize;
  const { options } = getButtonMmChoices(item, meta);
  return options[0]?.size || '';
};

export default function OrderCheckoutScreen({ navigation, route }) {
  const {
    cart = [],
    updateCart,
    profile,
    setProfile,
    submitOrderToDB,
    activeShippingDestination,
    translateComp,
  } = useContext(AppContext);
  const queryClient = useQueryClient();
  const { settings: appSettings } = useAppSettings();

  const selectedCartIds = route?.params?.selectedCartIds || [];
  const selectedIdSet = useMemo(() => new Set(selectedCartIds), [selectedCartIds.join(',')]);

  const checkoutItems = useMemo(() => {
    const filtered = cart.filter((c) => selectedIdSet.has(c.cartId));
    return filtered.length > 0 ? filtered : cart;
  }, [cart, selectedIdSet]);

  const [addrModalOpen, setAddrModalOpen] = useState(false);
  const [orderMemo, setOrderMemo] = useState('');
  const [includeVat, setIncludeVat] = useState(Boolean(appSettings.defaultIncludeVat));
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [inlineCompany, setInlineCompany] = useState(
    cleanProfileVal(profile?.company) || cleanProfileVal(activeShippingDestination?.company)
  );
  const [inlineName, setInlineName] = useState(cleanProfileVal(profile?.name));
  const [inlinePhone, setInlinePhone] = useState(cleanProfileVal(profile?.phone));
  const [inlineManager, setInlineManager] = useState(cleanProfileVal(profile?.manager));

  useEffect(() => {
    const nextComp = cleanProfileVal(profile?.company) || cleanProfileVal(activeShippingDestination?.company);
    if (nextComp) setInlineCompany(nextComp);
    if (cleanProfileVal(profile?.name)) setInlineName(cleanProfileVal(profile.name));
    if (cleanProfileVal(profile?.phone)) setInlinePhone(cleanProfileVal(profile.phone));
    if (cleanProfileVal(profile?.manager)) setInlineManager(cleanProfileVal(profile.manager));
  }, [profile?.company, profile?.name, profile?.phone, profile?.manager, activeShippingDestination?.company]);

  const codes = useMemo(
    () =>
      Array.from(
        new Set(
          checkoutItems
            .map((it) => cleanObjArticle(String(it.article || '').split('·')[0].trim()))
            .filter(Boolean)
        )
      ),
    [checkoutItems]
  );

  const { data: metaMap = {} } = useQuery({
    queryKey: ['checkout-meta', codes.join(',')],
    enabled: codes.length > 0,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const { data } = await supabase.from('products').select('*').in('article', codes.slice(0, 80));
      const map = {};
      (data || []).map(sanitizeObjRecord).forEach((p) => {
        const k = cleanObjArticle(p.article || '').toUpperCase();
        if (!map[k] || (!map[k].price && p.price)) map[k] = p;
      });
      return map;
    },
  });

  const getMeta = (it) =>
    metaMap[cleanObjArticle(String(it?.article || '').split('·')[0].trim()).toUpperCase()] || null;

  const { swatchList, orderList, krwSupply, usdSupply } = useMemo(() => {
    const sw = [];
    const ord = [];
    let krw = 0;
    let usd = 0;

    checkoutItems.forEach((it) => {
      const meta = getMeta(it);
      const trim = isTrimProduct(it, meta);
      const isBtn = isButtonProduct(it, meta);
      const isSw = !trim && (it.orderType || '스와치') === '스와치';

      if (isSw) {
        sw.push({ it, meta, trim, isBtn });
      } else {
        const mm = isBtn ? extractMmFromItem(it, meta) : '';
        const unitP = isBtn
          ? resolvePriceForButtonMm(mm, it, meta)
          : Number(it.priceNum || it.price || meta?.price || 0);
        const qty = Number(it.estYards || 1);
        const sub = Math.round(unitP * qty);
        const cur = String(it.currency || 'KRW').toUpperCase();
        if (cur === 'KRW') krw += sub;
        else usd += Number((unitP * qty).toFixed(2));
        ord.push({ it, meta, trim, isBtn, mm, unitP, qty, sub });
      }
    });

    return { swatchList: sw, orderList: ord, krwSupply: krw, usdSupply: usd };
  }, [checkoutItems, metaMap]);

  const krwVat = includeVat ? Math.round(krwSupply * 0.1) : 0;
  const krwTotal = krwSupply + krwVat;

  const dest = activeShippingDestination || profile || {};
  const formattedDestAddress = formatFullAddress(dest);
  const isInternalStaff = /@object-tex\.com$/i.test(String(profile?.email || '').trim());
  const needInlineContact =
    !cleanProfileVal(profile?.company) || !cleanProfileVal(profile?.name) || !cleanProfileVal(profile?.phone);
  const needInlineManager = !cleanProfileVal(profile?.manager) && !isInternalStaff;

  const buildFormalQuoteText = () => {
    const today = new Date().toLocaleDateString('ko-KR');
    const lines = checkoutItems.map((it, idx) => {
      const meta = getMeta(it);
      const trim = isTrimProduct(it, meta);
      const isBtn = isButtonProduct(it, meta);
      const isSw = !trim && (it.orderType || '스와치') === '스와치';
      const activeMm = isBtn ? extractMmFromItem(it, meta) : '';
      const labelType = trim ? `부자재주문${activeMm ? `(${activeMm})` : ''}` : it.orderType || '스와치';
      const unitStr = trim ? 'PCS' : it.unit || appSettings.defaultFabricUnit || 'M';
      const unitP = isBtn
        ? resolvePriceForButtonMm(activeMm, it, meta)
        : Number(it.priceNum || it.price || meta?.price || 0);
      const qty = isSw ? '1장' : `${it.estYards || 1}${unitStr}`;
      const sub = isSw ? 0 : Math.round(unitP * (it.estYards || 1));
      const priceTxt = isSw
        ? '무료 스와치'
        : sub > 0
        ? `${it.currency || 'KRW'} ${sub.toLocaleString()}`
        : '단가 문의';
      const rawComp = it.comp || meta?.comp || meta?.sub_category || '';
      const compTxt = rawComp && translateComp ? translateComp(rawComp) : rawComp;
      const cleanMemo = stripButtonSizeFromMemo(it.itemMemo || '');
      return `${idx + 1}. [${cleanObjArticle(it.article)}] ${labelType}(${qty}) | ${priceTxt}${
        compTxt ? `\n   스펙: ${compTxt}` : ''
      }${cleanMemo ? `\n   요청: ${cleanMemo}` : ''}`;
    });

    return (
      `================================\n` +
      `   OBJECT.TEX 소싱 발주 · 가견적서\n` +
      `================================\n` +
      `발행일자: ${today}\n` +
      `수신(고객사): ${inlineCompany || profile?.company || '-'} (${inlineName || profile?.name || '-'} 님)\n` +
      `담당 매니저: ${profile?.manager || '오브젝트텍스 영업팀'}\n` +
      `--------------------------------\n` +
      `${lines.join('\n\n')}\n` +
      `--------------------------------\n` +
      `공급가액(KRW): ₩ ${krwSupply.toLocaleString()}\n` +
      (includeVat ? `부가세(10%): ₩ ${krwVat.toLocaleString()}\n` : '') +
      `총 예상 합계: ₩ ${krwTotal.toLocaleString()}${usdSupply > 0 ? ` (+ $${usdSupply})` : ''}\n` +
      (orderMemo.trim() ? `배송/요청메모: ${orderMemo.trim()}\n` : '') +
      `================================`
    );
  };

  const handleExportBom = () => {
    const header = '구분\t품번\t공급처\t스펙/분류\t규격\t수량\t단가\t예상금액\t요청메모';
    const rows = checkoutItems.map((it) => {
      const meta = getMeta(it);
      const trim = isTrimProduct(it, meta);
      const isBtn = isButtonProduct(it, meta);
      const activeMm = isBtn ? extractMmFromItem(it, meta) : '';
      const isSw = !trim && (it.orderType || '스와치') === '스와치';
      const oType = trim ? '부자재주문' : it.orderType || '스와치';
      const unitStr = trim ? 'PCS' : it.unit || 'M';
      const unitP = isBtn
        ? resolvePriceForButtonMm(activeMm, it, meta)
        : Number(it.priceNum || it.price || meta?.price || 0);
      const qty = isSw ? '1장' : `${it.estYards || 1}${unitStr}`;
      const sub = isSw ? 0 : Math.round(unitP * (it.estYards || 1));
      return [
        oType,
        cleanObjArticle(it.article),
        it.supplier || meta?.supplier || 'OBJECT',
        meta?.sub_category || it.comp || '-',
        activeMm || it.width || '-',
        qty,
        unitP,
        sub,
        stripButtonSizeFromMemo(it.itemMemo || ''),
      ].join('\t');
    });
    Share.share({ message: [header, ...rows].join('\n') }).catch(() => {});
  };

  const handleFinalSubmit = async () => {
    if (isSubmitting || checkoutItems.length === 0) return;

    const finalCompany = cleanProfileVal(inlineCompany) || cleanProfileVal(profile?.company) || cleanProfileVal(dest?.company);
    const finalName = cleanProfileVal(inlineName) || cleanProfileVal(profile?.name) || cleanProfileVal(dest?.recipient);
    const finalPhone = cleanProfileVal(inlinePhone) || cleanProfileVal(profile?.phone) || cleanProfileVal(dest?.phone);
    const finalManager =
      cleanProfileVal(inlineManager) ||
      cleanProfileVal(profile?.manager) ||
      (isInternalStaff ? cleanProfileVal(profile?.name) : '');

    if (!finalCompany || !finalName || !finalPhone) {
      return Alert.alert('고객사 · 담당자 정보 필수', '상호(업체명/브랜드명), 담당자 성함, 연락처를 모두 입력해 주세요.');
    }
    if (!finalManager) {
      return Alert.alert('전담 매니저 선택 필수', '스와치 수배를 담당할 오브젝트 전담 매니저를 선택해 주세요.');
    }
    if (!formattedDestAddress) {
      return Alert.alert('수령 배송지 필요', '스와치·원단을 수령하실 배송지 주소를 등록해 주세요.', [
        { text: '배송지 등록', onPress: () => setAddrModalOpen(true) },
      ]);
    }

    setIsSubmitting(true);
    try {
      const { data: authData } = await supabase.auth.getUser().catch(() => ({ data: null }));
      const targetUid = profile?.id || authData?.user?.id;
      if ((needInlineContact || needInlineManager) && targetUid) {
        const patch = { company: finalCompany, name: finalName, phone: finalPhone, manager: finalManager };
        try { await supabase.from('profiles').update(patch).eq('id', targetUid); } catch {}
        setProfile?.((prev) => ({ ...(prev || {}), id: targetUid, ...patch }));
      }

      const memoClean = orderMemo.trim();
      const itemsPayload = checkoutItems.map((it, idx) => {
        const meta = getMeta(it);
        const trim = isTrimProduct(it, meta);
        const isBtn = isButtonProduct(it, meta);
        const mm = isBtn ? extractMmFromItem(it, meta) : '';
        const unitP = isBtn
          ? resolvePriceForButtonMm(mm, it, meta)
          : Number(it.priceNum || it.price || meta?.price || 0);
        const userItemMemo = stripButtonSizeFromMemo(it.itemMemo || '');
        const outgoingItemMemo = [mm ? `[단추규격: ${mm}]` : '', userItemMemo]
          .filter(Boolean)
          .join(' ');

        const normalizedItem = {
          ...it,
          article: cleanObjArticle(it.article),
          orderType: trim ? '주문' : it.orderType || '스와치',
          unit: trim ? 'PCS' : it.unit || appSettings.defaultFabricUnit || 'M',
          priceNum: unitP,
          selectedSize: mm || undefined,
          itemMemo: outgoingItemMemo,
        };
        return idx === 0 && memoClean ? { ...normalizedItem, orderMemo: memoClean } : normalizedItem;
      });

      const deliveryInfo = `[${dest.label || '기본 배송지'}] ${formattedDestAddress} / [수령인] ${
        dest.recipient || finalName
      } / [연락처] ${dest.phone || finalPhone}${memoClean ? ` / [요청사항] ${memoClean}` : ''}`;

      const ok = await submitOrderToDB({
        items: slimOrderItemsForSubmit(itemsPayload),
        totalEstimate: krwSupply,
        deliveryInfo,
        shippingOverride: dest,
        customerOverride: {
          company: finalCompany,
          name: finalName,
          phone: finalPhone,
          manager: finalManager,
        },
      });

      if (ok) {
        const submittedSet = new Set(checkoutItems.map((c) => c.cartId));
        await updateCart(cart.filter((c) => !submittedSet.has(c.cartId)));
        queryClient.invalidateQueries({ queryKey: ['history'] });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        navigation.navigate('MainTabs', { screen: 'History' });
        Alert.alert('접수 완료', '발주 및 스와치 신청이 정상 접수되었습니다. 마이 라운지에서 진행 상태를 확인할 수 있습니다.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={st.container}>
      <View style={st.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 4 }}>
          <Ionicons name="chevron-back" size={24} color="#111827" />
        </TouchableOpacity>
        <Text style={st.headerTitle}>발주 · 배송 확인</Text>
        <View style={{ width: 32 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* 1. 수령 배송지 카드 */}
          <View style={st.sectionCard}>
            <View style={st.rowBetween}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="location" size={17} color="#EA580C" />
                <Text style={st.secTitle}>수령 배송지</Text>
                {dest?.label ? (
                  <View style={st.addrTag}>
                    <Text style={st.addrTagTxt}>{dest.label}</Text>
                  </View>
                ) : null}
              </View>
              <TouchableOpacity
                style={st.changeOutlineBtn}
                onPress={() => setAddrModalOpen(true)}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#374151' }}>
                  {formattedDestAddress ? '배송지 변경' : '+ 주소 등록'}
                </Text>
              </TouchableOpacity>
            </View>

            {formattedDestAddress ? (
              <View style={{ marginTop: 10 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#111827' }}>
                  {inlineCompany || profile?.company || '고객사'} · {dest.recipient || inlineName || profile?.name || '담당자'}
                </Text>
                <Text style={{ fontSize: 13, color: '#374151', marginTop: 4, lineHeight: 19 }}>
                  {formattedDestAddress}
                </Text>
                <Text style={{ fontSize: 12, color: '#6B7280', marginTop: 2 }}>
                  {dest.phone || inlinePhone || profile?.phone || ''}
                </Text>
              </View>
            ) : (
              <TouchableOpacity
                style={st.emptyAddrPrompt}
                onPress={() => setAddrModalOpen(true)}
              >
                <Ionicons name="add-circle-outline" size={18} color="#EA580C" />
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#EA580C' }}>
                  스와치·자재를 수령할 주소를 등록해 주세요
                </Text>
              </TouchableOpacity>
            )}

            {(needInlineContact || needInlineManager) && (
              <View style={st.inlineContactWrap}>
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#9A3412', marginBottom: 7 }}>
                  무료 스와치 발송을 위해 고객사 상호 및 전담 매니저를 확인해 주세요
                </Text>
                {needInlineContact && (
                  <>
                    <View style={{ flexDirection: 'row', gap: 7, marginBottom: 7 }}>
                      <TextInput
                        style={[st.input, { flex: 1 }]}
                        placeholder="상호 / 브랜드명 (필수)"
                        placeholderTextColor="#9CA3AF"
                        value={inlineCompany}
                        onChangeText={setInlineCompany}
                      />
                      <TextInput
                        style={[st.input, { flex: 0.8 }]}
                        placeholder="담당자명 (필수)"
                        placeholderTextColor="#9CA3AF"
                        value={inlineName}
                        onChangeText={setInlineName}
                      />
                    </View>
                    <TextInput
                      style={[st.input, needInlineManager && { marginBottom: 10 }]}
                      placeholder="연락처 (010-0000-0000)"
                      placeholderTextColor="#9CA3AF"
                      keyboardType="phone-pad"
                      value={inlinePhone}
                      onChangeText={setInlinePhone}
                    />
                  </>
                )}
                {needInlineManager && (
                  <View>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#374151', marginBottom: 6 }}>
                      오브젝트 전담 매니저 선택 * (기존 담당자가 없으면 첫 번째 매니저 선택)
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {CHECKOUT_MANAGERS.map((mgr) => {
                        const on = inlineManager === mgr;
                        return (
                          <TouchableOpacity
                            key={mgr}
                            onPress={() => {
                              Haptics.selectionAsync();
                              setInlineManager(mgr);
                            }}
                            style={{
                              paddingHorizontal: 12,
                              paddingVertical: 7,
                              borderRadius: 8,
                              borderWidth: 1,
                              backgroundColor: on ? '#111827' : '#FFFFFF',
                              borderColor: on ? '#111827' : '#D1D5DB',
                            }}
                          >
                            <Text style={{ fontSize: 12.5, fontWeight: '700', color: on ? '#FFFFFF' : '#374151' }}>
                              {mgr}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )}
              </View>
            )}
          </View>

          {/* 2. 신청 품목 내역 */}
          <View style={st.sectionCard}>
            <Text style={st.secTitle}>신청 품목 ({checkoutItems.length}건)</Text>

            {swatchList.length > 0 && (
              <View style={{ marginTop: 12 }}>
                <Text style={st.subGroupLabel}>무료 스와치 ({swatchList.length}종)</Text>
                {swatchList.map(({ it, meta }) => {
                  const thumb = it.labelPhoto || it.thumb || meta?.thumb || null;
                  return (
                    <View key={it.cartId} style={st.itemRow}>
                      <View style={st.itemThumb}>
                        {thumb ? (
                          thumb.startsWith('http') ? (
                            <FastThumb uri={thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                          ) : (
                            <Image source={{ uri: thumb }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                          )
                        ) : (
                          <FallbackThumbnail size={44} />
                        )}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={st.itemCode}>{cleanObjArticle(it.article)}</Text>
                        <Text numberOfLines={1} style={st.itemMeta}>
                          {it.comp || meta?.comp
                            ? translateComp
                              ? translateComp(it.comp || meta?.comp)
                              : it.comp || meta?.comp
                            : '스와치 1장'}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#059669' }}>무료</Text>
                    </View>
                  );
                })}
              </View>
            )}

            {orderList.length > 0 && (
              <View style={{ marginTop: 12 }}>
                <Text style={st.subGroupLabel}>원단 · 부자재 본발주 ({orderList.length}건)</Text>
                {orderList.map(({ it, meta, trim, isBtn, mm, qty, sub }) => {
                  const thumb = it.labelPhoto || it.thumb || meta?.thumb || null;
                  const unitStr = trim ? 'PCS' : it.unit || appSettings.defaultFabricUnit || 'M';
                  const cleanMemo = stripButtonSizeFromMemo(it.itemMemo || '');
                  return (
                    <View key={it.cartId} style={st.itemRow}>
                      <View style={[st.itemThumb, isBtn && { padding: 6, backgroundColor: '#F8F9FA' }]}>
                        {thumb ? (
                          thumb.startsWith('http') ? (
                            isBtn ? (
                              <ButtonCutoutThumb uri={thumb} style={{ width: '100%', height: '100%' }} contentFit="contain" />
                            ) : (
                              <FastThumb uri={thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                            )
                          ) : (
                            <Image source={{ uri: thumb }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                          )
                        ) : (
                          <FallbackThumbnail size={44} />
                        )}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={st.itemCode}>
                          {cleanObjArticle(it.article)}
                          {mm ? ` · ${mm}` : ''}
                        </Text>
                        <Text numberOfLines={1} style={st.itemMeta}>
                          {trim ? '부자재 주문' : it.orderType} · {qty} {unitStr}
                          {cleanMemo ? ` · ${cleanMemo}` : ''}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#111827' }}>
                        {sub > 0 ? `₩${sub.toLocaleString()}` : '단가 문의'}
                      </Text>
                    </View>
                  );
                })}
              </View>
            )}
          </View>

          {/* 3. 배송 · 발주 요청사항 */}
          <View style={st.sectionCard}>
            <Text style={st.secTitle}>배송 · 요청사항 (선택)</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, marginTop: 10, marginBottom: 9 }}
            >
              {DELIVERY_QUICK_TAGS.map((tag) => (
                <TouchableOpacity
                  key={tag}
                  style={st.quickTag}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setOrderMemo((prev) => (prev.includes(tag) ? prev : prev ? `${prev} · ${tag}` : tag));
                  }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#4B5563' }}>+ {tag}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TextInput
              style={st.input}
              placeholder="예: 오후 퀵 착불 요청 / 부재 시 샘플실 문 앞 보관"
              placeholderTextColor="#9CA3AF"
              value={orderMemo}
              onChangeText={setOrderMemo}
            />
          </View>

          {/* 4. 예상 금액 요약 및 가견적서·BOM 공유 */}
          <View style={st.sectionCard}>
            <Text style={st.secTitle}>예상 정산 금액</Text>

            <View style={{ marginTop: 12, gap: 8 }}>
              <View style={st.rowBetween}>
                <Text style={st.priceRowLbl}>공급가액 합계</Text>
                <Text style={st.priceRowVal}>₩{krwSupply.toLocaleString()}</Text>
              </View>

              {krwSupply > 0 && (
                <View style={st.rowBetween}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={st.priceRowLbl}>부가세 (VAT 10%) 포함</Text>
                    <Switch
                      value={includeVat}
                      onValueChange={setIncludeVat}
                      trackColor={{ false: '#D1D5DB', true: '#111827' }}
                    />
                  </View>
                  <Text style={st.priceRowVal}>₩{krwVat.toLocaleString()}</Text>
                </View>
              )}

              <View style={st.totalDivider} />

              <View style={st.rowBetween}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: '#111827' }}>총 예상 합계</Text>
                <Text style={{ fontSize: 19, fontWeight: '900', color: '#EA580C' }}>
                  {krwTotal > 0
                    ? `₩${krwTotal.toLocaleString()}${usdSupply > 0 ? ` + $${usdSupply}` : ''}`
                    : '₩0 (무료 스와치)'}
                </Text>
              </View>
            </View>

            <View style={st.b2bNoticeBox}>
              <Text style={{ fontSize: 11.5, color: '#4B5563', lineHeight: 17 }}>
                • 접수 즉시 전담 매니저({profile?.manager || '영업팀'})에게 내역이 전달되며, 실재고 확인 후 결제 및 출고 안내를 드립니다.
              </Text>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <TouchableOpacity
                style={st.docShareBtn}
                onPress={() => Share.share({ message: buildFormalQuoteText() }).catch(() => {})}
              >
                <Ionicons name="document-text-outline" size={15} color="#374151" />
                <Text style={st.docShareTxt}>가견적서 공유</Text>
              </TouchableOpacity>
              <TouchableOpacity style={st.docShareBtn} onPress={handleExportBom}>
                <Ionicons name="grid-outline" size={15} color="#374151" />
                <Text style={st.docShareTxt}>엑셀·노션 BOM 내보내기</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>

        <View style={st.bottomBar}>
          <TouchableOpacity
            style={[st.finalSubmitBtn, isSubmitting && { opacity: 0.65 }]}
            disabled={isSubmitting}
            onPress={handleFinalSubmit}
          >
            {isSubmitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={st.finalSubmitTxt}>
                {orderList.length > 0 && swatchList.length > 0
                  ? `발주 ${orderList.length}건 + 스와치 ${swatchList.length}종 최종 접수`
                  : orderList.length > 0
                  ? `본발주 ${orderList.length}건 최종 접수하기`
                  : `무료 스와치 ${swatchList.length}종 신청 완료하기`}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      <AddressBookModal visible={addrModalOpen} onClose={() => setAddrModalOpen(false)} />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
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
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  secTitle: { fontSize: 15, fontWeight: '800', color: '#111827' },
  addrTag: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  addrTagTxt: { fontSize: 10.5, fontWeight: '800', color: '#EA580C' },
  changeOutlineBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5.5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
  },
  emptyAddrPrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
    paddingVertical: 14,
    borderRadius: 10,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  inlineContactWrap: {
    marginTop: 12,
    padding: 11,
    borderRadius: 10,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  input: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 9,
    paddingHorizontal: 12,
    height: 40,
    fontSize: 13,
    color: '#111827',
  },
  subGroupLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#6B7280',
    marginBottom: 6,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  itemThumb: {
    width: 44,
    height: 48,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
  },
  itemCode: { fontSize: 14, fontWeight: '800', color: '#111827' },
  itemMeta: { fontSize: 11.5, color: '#6B7280', marginTop: 2 },
  quickTag: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  priceRowLbl: { fontSize: 13, fontWeight: '600', color: '#4B5563' },
  priceRowVal: { fontSize: 14, fontWeight: '700', color: '#111827' },
  totalDivider: { height: 1, backgroundColor: '#EAECEF', marginVertical: 4 },
  b2bNoticeBox: {
    marginTop: 12,
    padding: 11,
    borderRadius: 9,
    backgroundColor: '#F8F9FA',
  },
  docShareBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
  },
  docShareTxt: { fontSize: 12, fontWeight: '700', color: '#374151' },
  bottomBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#EAECEF',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 14 : 12,
  },
  finalSubmitBtn: {
    height: 50,
    borderRadius: 11,
    backgroundColor: '#111827',
    justifyContent: 'center',
    alignItems: 'center',
  },
  finalSubmitTxt: { color: '#FFFFFF', fontSize: 15.5, fontWeight: '800' },
});
