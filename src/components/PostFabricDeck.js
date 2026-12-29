import React, { useContext, useEffect, useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Platform,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import { lookupProductFast } from '../utils';
import * as __R from '../utils/responsive';
import IG_OCR_MAP from '../data/igOcrMap.json';

const IGNORE_PREFIX = new Set([
  'HTTP', 'HTTPS', 'WWW', 'TEL', 'FAX', 'KRW', 'USD', 'EUR', 'JPY', 'CNY',
  'GSM', 'YDS', 'YARD', 'MTR', 'MAX', 'MIN', 'UP', 'OFF', 'SALE', 'NEW',
  'TOP', 'VIP', 'B2B', 'FAQ', 'QNA', 'SNS', 'APP', 'IOS', 'VER', 'STEP',
  'PROMO', 'EVENT', 'OPEN', 'AM', 'PM', 'KST', 'SIZE', 'WIDTH', 'WEIGHT',
]);

const IGNORE_EXACT = new Set([
  '24SS', '24FW', '25SS', '25FW', '26SS', '26FW', '27SS', '27FW',
  '2024', '2025', '2026', '2027', '100%', '2WAY', '4WAY', 'OEKO-TEX', 'T-SHIRT',
]);

export function extractArticleCodesFromPost(item) {
  const found = [];
  const seen = new Set();

  const pushCode = (raw) => {
    if (!raw) return;
    let clean = String(raw)
      .trim()
      .replace(/^[#\[(<'"“‘]+|[>\])'"”’.,!?]+$/g, '')
      .replace(/_/g, '-')
      .toUpperCase();

    if (/^\d+-OBJ/i.test(clean)) {
      clean = clean.replace(/^\d+-/i, '');
    }

    if (clean.length < 4 || clean.length > 22) return;
    if (IGNORE_EXACT.has(clean)) return;
    if (!/[A-Z]/.test(clean) || !/\d/.test(clean)) return;

    if (/^(19|20)\d{2}-\d{1,2}(-\d{1,2})?$/.test(clean)) return;
    if (/^0\d{1,2}-\d{3,4}(-\d{4})?$/.test(clean)) return;
    if (/^\d+(CM|MM|KG|GM|GSM|OZ|YD|YDS|M|G|ML|PX|PT|EA|PCS)$/.test(clean)) return;
    if (/^(SS|FW|AW)\d{2,4}$/.test(clean) || /^\d{2,4}(SS|FW|AW)$/.test(clean)) return;

    const prefix = clean.split('-')[0].replace(/\d+$/, '');
    if (prefix && IGNORE_PREFIX.has(prefix)) return;

    if (!seen.has(clean)) {
      seen.add(clean);
      found.push(clean);
    }
  };

  // 1) 본문 [원단:품번] 태그
  const text = String(item?.content || '');
  const explicitRegex = /\[원단:\s*([A-Za-z0-9_-]{3,24})\s*\]/g;
  let m;
  while ((m = explicitRegex.exec(text)) !== null) {
    pushCode(m[1]);
  }

  // 2) threads_handle 내 OCR 코드 + 앱 내장 igOcrMap 사전 매칭 (RLS 우회 보장!)
  if (item?.id && IG_OCR_MAP?.byPostId?.[String(item.id)]) {
    IG_OCR_MAP.byPostId[String(item.id)].forEach((c) => pushCode(c));
  }

  const rawHandle = String(item?.threads_handle || '');
  if (rawHandle.startsWith('ig:')) {
    const parts = rawHandle.slice(3).split('|');
    const [igId, link, embeddedCodes] = parts;
    if (embeddedCodes) {
      embeddedCodes.split(',').forEach((c) => pushCode(c));
    }
    if (igId && IG_OCR_MAP?.byIgKey?.[igId]) {
      IG_OCR_MAP.byIgKey[igId].forEach((c) => pushCode(c));
    }
    const cleanLink = String(link || '').replace(/\/$/, '');
    if (cleanLink && IG_OCR_MAP?.byIgKey?.[cleanLink]) {
      IG_OCR_MAP.byIgKey[cleanLink].forEach((c) => pushCode(c));
    }
  }

  // 3) 본문 자연어 품번 패턴
  const stripped = text.replace(/https?:\/\/[^\s]+/g, ' ');
  const hyphenRegex = /(?:^|[\s#(\[/"'“‘,:])([A-Za-z]{2,6}\d{0,3}-[A-Za-z0-9]{2,10}(?:-[A-Za-z0-9]{1,6})?)(?=$|[\s.,!?)\]/'"”’:;])/g;
  while ((m = hyphenRegex.exec(stripped)) !== null) {
    pushCode(m[1]);
  }

  const objCompactRegex = /(?:^|[\s#(\[/])(OBJ\d{2,4}[A-Za-z0-9-]{0,8})(?=$|[\s.,!?)\]/])/gi;
  while ((m = objCompactRegex.exec(stripped)) !== null) {
    pushCode(m[1]);
  }

  return found.slice(0, 6);
}

export default function PostFabricDeck({ post, navigation, compact = false }) {
  const {
    cart = [],
    updateCart,
    translateComp,
    checkDuplicateArticle,
  } = useContext(AppContext);

  const codes = useMemo(
    () => extractArticleCodesFromPost(post),
    [post?.id, post?.content, post?.threads_handle]
  );

  const [specMap, setSpecMap] = useState({});

  useEffect(() => {
    let alive = true;
    if (codes.length === 0) return undefined;

    (async () => {
      const entries = await Promise.all(
        codes.map(async (code) => {
          try {
            let { prod, thumb } = await lookupProductFast(code);
            if (!prod) {
              const { data } = await supabase.from('products').select('*').in('article', [code]).limit(1);
              if (Array.isArray(data) && data[0]) {
                prod = data[0];
                thumb = prod.thumb || thumb;
              }
            }
            return [code, { prod: prod || null, thumb: prod?.thumb || thumb || null, loaded: true }];
          } catch (e) {
            return [code, { prod: null, thumb: null, loaded: true }];
          }
        })
      );
      if (alive) {
        setSpecMap(Object.fromEntries(entries));
      }
    })();

    return () => {
      alive = false;
    };
  }, [codes.join(',')]);

  if (codes.length === 0) return null;
  const verifiedCodes = codes.filter((c) => Boolean(specMap[c]?.prod));
  if (verifiedCodes.length === 0) return null;

  const fallbackPostThumb =
    Array.isArray(post?.images) && post.images.length > 0 ? post.images[0] : null;

  const buildCartItem = (code, info) => {
    const prod = info?.prod;
    const ocrSpec = IG_OCR_MAP?.specsByCode?.[code] || {};
    const thumb = info?.thumb || fallbackPostThumb || null;

    if (prod) {
      return {
        ...prod,
        thumb: prod.thumb || thumb,
        cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        priceNum: prod.price || prod.priceNum || 0,
        orderType: '스와치',
        estYards: 1,
        project: '기본 보관함',
        itemMemo: '',
        inqPrice: false,
        inqStock: false,
        inqRestock: false,
        inqMoq: false,
      };
    }

    return {
      id: `POST-${code}-${Date.now()}`,
      cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      article: code,
      brand: code.startsWith('OBJ') ? 'OBJECT' : '미등록 신규',
      supplier: code.startsWith('OBJ') ? 'OBJECT' : '미등록 신규',
      comp: ocrSpec.comp || '매니저 확인 예정',
      weight: ocrSpec.weight || '-',
      width: ocrSpec.width || '-',
      price: 0,
      priceNum: 0,
      currency: 'KRW',
      unit: 'M',
      thumb,
      labelPhoto: !code.startsWith('OBJ') ? thumb : null,
      isUnregistered: !code.startsWith('OBJ'),
      orderType: '스와치',
      estYards: 1,
      project: '기본 보관함',
      itemMemo: '피드 게시물 연동 신청',
      inqPrice: true,
      inqStock: true,
      inqRestock: false,
      inqMoq: false,
    };
  };

  const handleToggleSwatch = (code) => {
    const inCart = cart.some(
      (c) =>
        String(c.article || '').toUpperCase() === code &&
        (c.orderType || '스와치') === '스와치'
    );

    if (inCart) {
      Haptics.selectionAsync();
      updateCart(
        cart.filter(
          (c) =>
            !(
              String(c.article || '').toUpperCase() === code &&
              (c.orderType || '스와치') === '스와치'
            )
        )
      );
      return;
    }

    const info = specMap[code];
    const prevDate = checkDuplicateArticle?.(code);
    if (prevDate) {
      Alert.alert('과거 스와치 신청 이력', `${prevDate}에 신청하셨던 품번입니다. 다시 담을까요?`, [
        { text: '취소', style: 'cancel' },
        {
          text: '담기',
          onPress: () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            updateCart([buildCartItem(code, info), ...cart]);
          },
        },
      ]);
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      updateCart([buildCartItem(code, info), ...cart]);
    }
  };

  const renderCard = (code, isMulti) => {
    const info = specMap[code];
    const prod = info?.prod;
    const ocrSpec = IG_OCR_MAP?.specsByCode?.[code] || {};
    const displayThumb = info?.thumb || fallbackPostThumb;

    const inCart = cart.some(
      (c) =>
        String(c.article || '').toUpperCase() === code &&
        (c.orderType || '스와치') === '스와치'
    );

    const rawComp = prod?.comp || ocrSpec.comp || '';
    const compLine = rawComp
      ? translateComp
        ? translateComp(rawComp)
        : rawComp
      : info?.loaded
      ? '카탈로그 상세 스펙 · 단가 문의'
      : '원단 스펙 확인 중...';

    const subSpecParts = [];
    const effWidth = prod?.width && prod.width !== '-' ? prod.width : ocrSpec.width;
    const effWeight = prod?.weight && prod.weight !== '-' ? prod.weight : ocrSpec.weight;
    if (effWidth) subSpecParts.push(`폭 ${effWidth}`);
    if (effWeight) subSpecParts.push(effWeight);
    if (prod?.price > 0) subSpecParts.push(`₩${Number(prod.price).toLocaleString()}`);

    return (
      <TouchableOpacity
        key={code}
        activeOpacity={0.86}
        onPress={() => {
          Haptics.selectionAsync();
          navigation.navigate('Search', { externalSearch: code });
        }}
        style={[
          st.hangerCard,
          isMulti && { width: __R.IS_MINI ? 248 : 272, marginRight: 9 },
          inCart && st.hangerCardActive,
        ]}
      >
        <View style={[st.leftEdgeBar, inCart && { backgroundColor: '#EA580C' }]} />

        <View style={st.swatchSquare}>
          {displayThumb ? (
            <Image source={{ uri: displayThumb }} style={st.swatchImg} contentFit="cover" />
          ) : (
            <Text style={st.swatchFallbackTxt}>{code.slice(0, 3)}</Text>
          )}
          <View style={st.swatchPinHole} />
        </View>

        <View style={st.metaCol}>
          <View style={st.codeRow}>
            <Text style={st.articleCode} numberOfLines={1}>
              {code}
            </Text>
            <Text style={st.specLinkHint}>스펙 ›</Text>
          </View>

          <Text style={st.compText} numberOfLines={1}>
            {compLine}
          </Text>

          {subSpecParts.length > 0 && (
            <Text style={st.subSpecText} numberOfLines={1}>
              {subSpecParts.join(' · ')}
            </Text>
          )}
        </View>

        <TouchableOpacity
          activeOpacity={0.82}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
          onPress={() => handleToggleSwatch(code)}
          style={[st.swatchBtn, inCart && st.swatchBtnActive]}
        >
          <Ionicons
            name={inCart ? 'checkmark' : 'add'}
            size={13}
            color={inCart ? '#FFFFFF' : '#111827'}
          />
          <Text style={[st.swatchBtnTxt, inCart && st.swatchBtnTxtActive]}>
            {inCart ? '담김' : '스와치'}
          </Text>
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[st.deckContainer, compact && { marginTop: 2, marginBottom: 10 }]}>
      <View style={st.deckHeaderRow}>
        <View style={st.deckTitleGroup}>
          <View style={st.hangerDot} />
          <Text style={st.deckEyebrow}>FEATURED FABRIC</Text>
          {verifiedCodes.length > 1 && <Text style={st.deckCount}>{verifiedCodes.length}</Text>}
        </View>
        {verifiedCodes.length > 1 && (
          <TouchableOpacity
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            onPress={() => {
              const missing = verifiedCodes.filter(
                (code) =>
                  !cart.some(
                    (c) =>
                      String(c.article || '').toUpperCase() === code &&
                      (c.orderType || '스와치') === '스와치'
                  )
              );
              if (missing.length === 0) return;
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              const toAdd = missing.map((code) => buildCartItem(code, specMap[code]));
              updateCart([...toAdd, ...cart]);
            }}
          >
            <Text style={st.addAllTxt}>+ 전체 스와치 담기</Text>
          </TouchableOpacity>
        )}
      </View>

      {verifiedCodes.length === 1 ? (
        renderCard(verifiedCodes[0], false)
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingRight: 4 }}
        >
          {verifiedCodes.map((code) => renderCard(code, true))}
        </ScrollView>
      )}
    </View>
  );
}

const MONO_FONT = Platform.select({ ios: 'Menlo', android: 'monospace' });

const st = StyleSheet.create({
  deckContainer: { marginTop: 2, marginBottom: 11 },
  deckHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    paddingHorizontal: 1,
  },
  deckTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  hangerDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: '#111827' },
  deckEyebrow: { fontSize: 10, fontWeight: '800', color: '#6B7280', letterSpacing: 0.9 },
  deckCount: {
    fontSize: 10,
    fontWeight: '800',
    color: '#EA580C',
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 5,
    paddingVertical: 0.5,
    borderRadius: 4,
    overflow: 'hidden',
  },
  addAllTxt: { fontSize: 11, fontWeight: '700', color: '#111827' },
  hangerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FAF9F6',
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingVertical: 9,
    paddingRight: 10,
    paddingLeft: 12,
    overflow: 'hidden',
  },
  hangerCardActive: { backgroundColor: '#FFFFFF', borderColor: '#111827' },
  leftEdgeBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3.5,
    backgroundColor: '#111827',
  },
  swatchSquare: {
    width: 40,
    height: 44,
    borderRadius: 7,
    backgroundColor: '#EAECEF',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(17,24,39,0.08)',
    marginRight: 10,
  },
  swatchImg: { width: '100%', height: '100%' },
  swatchFallbackTxt: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#6B7280',
    fontFamily: MONO_FONT,
  },
  swatchPinHole: {
    position: 'absolute',
    top: 3.5,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.88)',
    borderWidth: 0.5,
    borderColor: 'rgba(17,24,39,0.25)',
  },
  metaCol: { flex: 1, marginRight: 8, justifyContent: 'center' },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  articleCode: {
    fontSize: 13,
    fontWeight: '800',
    color: '#111827',
    fontFamily: MONO_FONT,
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  specLinkHint: { fontSize: 10.5, fontWeight: '700', color: '#9CA3AF' },
  compText: { fontSize: 11.5, fontWeight: '500', color: '#4B5563', marginTop: 2 },
  subSpecText: { fontSize: 10.5, fontWeight: '600', color: '#9CA3AF', marginTop: 1.5 },
  swatchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },
  swatchBtnActive: { backgroundColor: '#111827', borderColor: '#111827' },
  swatchBtnTxt: { fontSize: 11.5, fontWeight: '700', color: '#111827' },
  swatchBtnTxtActive: { color: '#FFFFFF' },
});
