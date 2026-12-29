import React, { useState, useEffect, useContext, useLayoutEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  Alert,
  Modal,
  TextInput,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';

import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import ScanArchiveModal from '../components/ScanArchiveModal';
import SmartZoomView from '../components/SmartZoomView';
import FallbackThumbnail from '../components/FallbackThumbnail';
import UnregisteredFabricModal, { promptLabelPhotoPicker } from '../components/UnregisteredFabricModal';
import { MediaQuickSliderModal } from '../components/FabricMediaGallery';
import { fetchThumbnailFromURL } from '../utils';
import { useTabScrollToTop } from '../utils/useTabScrollToTop';
import { cleanObjArticle, sanitizeObjRecord } from '../utils/cleanArticle';
import { FastThumb } from '../utils/fastBoot';
import { ButtonCutoutThumb } from '../utils/buttonCutout';
import {
  getButtonMmChoices,
  resolvePriceForButtonMm,
  stripButtonSizeFromMemo,
} from '../utils/buttonSizePricing';
import { useAppSettings } from '../utils/appSettingsStore';
import * as __R from '../utils/responsive';

const GARMENT_YIELD_PRESETS = [
  { label: '셔츠·블라우스', meters: 1.6 },
  { label: '슬랙스·팬츠', meters: 1.4 },
  { label: '자켓', meters: 2.2 },
  { label: '원피스', meters: 2.5 },
  { label: '트렌치·코트', meters: 3.2 },
  { label: '셋업 상하의', meters: 3.5 },
];

const isNarrowFabricWidth = (widthStr = '') => {
  const str = String(widthStr || '').toLowerCase();
  const num = parseFloat(str.replace(/[^0-9.]/g, ''));
  if (!num) return false;
  if (str.includes('cm') || num >= 80) return num <= 122;
  return num <= 48;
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

const isSpotProduct = (item) =>
  Boolean(
    item?._isSpotArchive ||
      String(item?.cartId || '').startsWith('SPOT-') ||
      String(item?.id || '').startsWith('SPOT-') ||
      String(item?.itemMemo || '').includes('[스팟')
  );

const extractMmFromItem = (item, meta) => {
  if (item?.selectedSize) return item.selectedSize;
  const memoMatch = String(item?.itemMemo || '').match(/(\d{1,2}(?:\.\d)?\s*mm)/i);
  if (memoMatch) return memoMatch[1].replace(/\s+/g, '');
  const { options } = getButtonMmChoices(item, meta);
  return options[0]?.size || '';
};

export default function CartScreen({ navigation }) {
  const {
    cart = [],
    updateCart,
    folders = ['기본 보관함'],
    deleteFolder,
    scanBatches = [],
    recentProducts = [],
    favorites = [],
    translateComp,
  } = useContext(AppContext);

  const { settings: appSettings } = useAppSettings();

  const [activeFolder, setActiveFolder] = useState('ALL');
  const [selectedKeys, setSelectedKeys] = useState(new Set());
  const [expandedMemoIds, setExpandedMemoIds] = useState({});

  const [zoomImage, setZoomImage] = useState(null);
  const [sliderTarget, setSliderTarget] = useState(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [unregCartModalOpen, setUnregCartModalOpen] = useState(false);

  const [calcTarget, setCalcTarget] = useState(null);
  const [calcPerPieceM, setCalcPerPieceM] = useState('1.6');
  const [calcPieces, setCalcPieces] = useState('30');
  const [calcLossPct, setCalcLossPct] = useState(5);

  const [autoThumbs, setAutoThumbs] = useState({});
  const seenCartIdsRef = useRef(new Set());
  const { containerRef, kbOverlap } = __R.useKeyboardOverlap();
  const listRef = useRef(null);
  const listOffsetRef = useRef(0);
  useTabScrollToTop(navigation, listRef, listOffsetRef);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: '장바구니',
      headerRight: () => null,
    });
  }, [navigation]);

  // 새로 담긴 품목은 언제나 자동으로 체크 상태가 되도록 보장
  useEffect(() => {
    const validIds = new Set(cart.map((c) => c.cartId));
    setSelectedKeys((prev) => {
      const next = new Set([...prev].filter((id) => validIds.has(id)));
      cart.forEach((c) => {
        if (!seenCartIdsRef.current.has(c.cartId)) {
          seenCartIdsRef.current.add(c.cartId);
          next.add(c.cartId);
        }
      });
      for (const oldId of Array.from(seenCartIdsRef.current)) {
        if (!validIds.has(oldId)) seenCartIdsRef.current.delete(oldId);
      }
      return next;
    });
  }, [cart]);

  const cartArticleCodes = useMemo(() => {
    const s = new Set();
    cart.forEach((it) => {
      const base = cleanObjArticle(String(it.article || '').split('·')[0].trim());
      if (base && !it.isUnregistered) s.add(base);
    });
    return Array.from(s);
  }, [cart]);

  const { data: dbCatalogMap = {} } = useQuery({
    queryKey: ['cart-catalog-enrich', cartArticleCodes.join(',')],
    enabled: cartArticleCodes.length > 0,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const { data } = await supabase
        .from('products')
        .select('*')
        .in('article', cartArticleCodes.slice(0, 80));
      const map = {};
      (data || []).map(sanitizeObjRecord).forEach((p) => {
        const k = cleanObjArticle(p.article || '').toUpperCase();
        if (!map[k] || (!map[k].video_url && p.video_url) || (!map[k].price && p.price)) {
          map[k] = p;
        }
      });
      return map;
    },
  });

  const getMetaForItem = (item) => {
    const base = cleanObjArticle(String(item?.article || '').split('·')[0].trim()).toUpperCase();
    return dbCatalogMap[base] || null;
  };

  useEffect(() => {
    if (!cart.length) return;
    let changed = false;
    const normalized = cart.map((origIt) => {
      let it = origIt;
      const cleanedObjArt = cleanObjArticle(it.article || '');
      if (cleanedObjArt && cleanedObjArt !== it.article) {
        changed = true;
        it = { ...it, article: cleanedObjArt };
      }

      const meta = getMetaForItem(it);
      const trim = isTrimProduct(it, meta);
      const isBtn = isButtonProduct(it, meta);

      if (trim) {
        const cleanedMemo = stripButtonSizeFromMemo(it.itemMemo || '');
        const resolvedMm = isBtn ? extractMmFromItem(it, meta) : undefined;
        const resolvedPrice = isBtn
          ? resolvePriceForButtonMm(resolvedMm, it, meta)
          : Number(it.priceNum || it.price || meta?.price || 0);

        if (
          (it.orderType || '스와치') === '스와치' ||
          cleanedMemo !== (it.itemMemo || '') ||
          (isBtn && resolvedMm && it.selectedSize !== resolvedMm) ||
          (resolvedPrice > 0 && Number(it.priceNum) !== resolvedPrice)
        ) {
          changed = true;
          it = {
            ...it,
            item_category: it.item_category || meta?.item_category || (isBtn ? 'button' : 'accessory'),
            orderType: '주문',
            unit: 'PCS',
            estYards: Number(it.estYards) > 1 ? Number(it.estYards) : isBtn ? 30 : 1,
            selectedSize: resolvedMm,
            priceNum: resolvedPrice,
            itemMemo: cleanedMemo,
          };
        }
      } else if (meta?.price > 0 && !(Number(it.priceNum) > 0)) {
        changed = true;
        it = { ...it, priceNum: Number(meta.price) };
      }
      return it;
    });
    if (changed) updateCart(normalized);
  }, [cart.length, Object.keys(dbCatalogMap).length]);

  useEffect(() => {
    let mounted = true;
    const missing = cart.filter((it) => {
      const meta = getMetaForItem(it);
      return !it.thumb && !meta?.thumb && !it.labelPhoto && !it.isUnregistered && it.article && !autoThumbs[it.article];
    });
    if (missing.length === 0) return;
    (async () => {
      for (const it of missing.slice(0, 6)) {
        const url = it.url || `https://object-tex.com/shop/fabric/code/${encodeURIComponent(it.article)}`;
        const img = await fetchThumbnailFromURL(url);
        if (mounted && img) setAutoThumbs((prev) => ({ ...prev, [it.article]: img }));
      }
    })();
    return () => {
      mounted = false;
    };
  }, [cart, dbCatalogMap]);

  const hasAnyTrimInCart = useMemo(
    () => cart.some((it) => isTrimProduct(it, getMetaForItem(it))),
    [cart, dbCatalogMap]
  );

  const { data: recommendedButtons = [] } = useQuery({
    queryKey: ['cart-cross-sell-buttons', cart.length, hasAnyTrimInCart],
    enabled: cart.length > 0 && !hasAnyTrimInCart,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const allComps = cart.map((c) => c.comp || '').join(' ').toLowerCase();
      let prefix = 'MKU';
      if (/wool|울|tweed|cashmere/.test(allComps)) prefix = 'MKH';
      else if (/linen|리넨|organic/.test(allComps)) prefix = 'MKW';
      else if (/cotton|코튼|면|silk/.test(allComps)) prefix = 'MKOP';

      const { data } = await supabase
        .from('products')
        .select('*')
        .eq('item_category', 'button')
        .not('thumb', 'is', null)
        .ilike('article', `${prefix}%`)
        .order('media_rank', { ascending: false })
        .limit(6);
      return (data || []).map(sanitizeObjRecord);
    },
  });

  const visibleCart = useMemo(
    () =>
      activeFolder === 'ALL'
        ? cart
        : cart.filter((c) => (c.project || '기본 보관함') === activeFolder),
    [cart, activeFolder]
  );

  const selectedItems = useMemo(
    () => cart.filter((c) => selectedKeys.has(c.cartId)),
    [cart, selectedKeys]
  );

  const { krwSupply, usdSupply, selectedSwatchCnt, selectedOrderCnt } = useMemo(() => {
    let krw = 0;
    let usd = 0;
    let swCnt = 0;
    let ordCnt = 0;

    selectedItems.forEach((it) => {
      const meta = getMetaForItem(it);
      const trim = isTrimProduct(it, meta);
      const isBtn = isButtonProduct(it, meta);
      const isSw = !trim && (it.orderType || '스와치') === '스와치';
      if (isSw) {
        swCnt++;
        return;
      }
      ordCnt++;
      const activeMm = isBtn ? extractMmFromItem(it, meta) : '';
      const unitP = isBtn
        ? resolvePriceForButtonMm(activeMm, it, meta)
        : Number(it.priceNum || it.price || meta?.price || 0);
      const qty = Number(it.estYards || 1);
      const cur = String(it.currency || 'KRW').toUpperCase();
      if (cur === 'KRW') krw += Math.round(unitP * qty);
      else usd += Number((unitP * qty).toFixed(2));
    });

    return { krwSupply: krw, usdSupply: usd, selectedSwatchCnt: swCnt, selectedOrderCnt: ordCnt };
  }, [selectedItems, dbCatalogMap]);

  const mutateItem = (cartId, patch) => {
    updateCart(cart.map((it) => (it.cartId === cartId ? { ...it, ...patch } : it)));
  };

  const duplicateButtonSubSize = (item) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const meta = getMetaForItem(item);
    const { options } = getButtonMmChoices(item, meta);
    const curMm = extractMmFromItem(item, meta);
    const altOpt = options.find((o) => o.size !== curMm) || options[0];
    const subMm = altOpt?.size || '15mm';

    const clone = {
      ...item,
      cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      selectedSize: subMm,
      estYards: Math.max(10, Math.round((Number(item.estYards) || 30) / 2)),
      priceNum: resolvePriceForButtonMm(subMm, item, meta),
      itemMemo: '',
    };
    const idx = cart.findIndex((c) => c.cartId === item.cartId);
    const next = [...cart];
    next.splice(idx + 1, 0, clone);
    updateCart(next);
  };

  const handleSelectButtonMm = (item, mm, meta) => {
    Haptics.selectionAsync();
    const nextPrice = resolvePriceForButtonMm(mm, item, meta);
    mutateItem(item.cartId, { selectedSize: mm, priceNum: nextPrice });
  };

  const handleQuickAddCrossButton = (btn) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const { options } = getButtonMmChoices(btn, null);
    const defaultMm = options.find((o) => o.size === '18mm')?.size || options[0]?.size || '18mm';
    const unitPrice = resolvePriceForButtonMm(defaultMm, btn, null);

    const newBtnItem = {
      ...btn,
      cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      item_category: 'button',
      orderType: '주문',
      unit: 'PCS',
      estYards: 30,
      selectedSize: defaultMm,
      priceNum: unitPrice,
      project: activeFolder === 'ALL' ? '기본 보관함' : activeFolder,
      itemMemo: '',
    };
    updateCart([newBtnItem, ...cart]);
  };

  const openThumbViewer = async (item, resolvedThumb, meta) => {
    Keyboard.dismiss();
    Haptics.selectionAsync();
    if (item.isUnregistered && item.labelPhoto) {
      setZoomImage(item.labelPhoto);
      return;
    }
    if (resolvedThumb || meta?.thumb || meta?.video_url) {
      setSliderTarget({
        ...meta,
        ...item,
        article: cleanObjArticle(item.article),
        thumb: resolvedThumb || meta?.thumb,
        detail_images: item.detail_images || meta?.detail_images || (resolvedThumb ? [resolvedThumb] : []),
        video_url: item.video_url || meta?.video_url || '',
      });
      return;
    }
    const targetUrl = item.url || `https://object-tex.com/shop/fabric/code/${encodeURIComponent(item.article)}`;
    const img = await fetchThumbnailFromURL(targetUrl);
    if (img) setZoomImage(img);
    else Alert.alert('이미지 안내', `[${cleanObjArticle(item.article)}] 등록된 상세 이미지가 없습니다.`);
  };

  const handleProceedToCheckout = () => {
    if (selectedItems.length === 0) {
      return Alert.alert('품목 선택 안내', '발주 또는 스와치를 신청할 품목을 선택해 주세요.');
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    navigation.navigate('OrderCheckout', {
      selectedCartIds: selectedItems.map((it) => it.cartId),
    });
  };

  const renderRichEmptyState = () => {
    const quickRecent = [...favorites, ...recentProducts].slice(0, 8);
    return (
      <ScrollView contentContainerStyle={cs.emptyScrollWrap} showsVerticalScrollIndicator={false}>
        <View style={cs.emptyHeroCard}>
          <View style={cs.emptyIconCircle}>
            <Ionicons name="cart-outline" size={28} color="#EA580C" />
          </View>
          <Text style={cs.emptyMainTitle}>장바구니에 담긴 자재가 없습니다</Text>
          <Text style={cs.emptySubDesc}>
            원단은 무료 스와치로 먼저 받아보고,{'\n'}천연 단추와 스팟 원단은 필요한 수량만큼 발주해 보세요.
          </Text>

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 16, width: '100%' }}>
            <TouchableOpacity
              style={cs.emptyPrimaryBtn}
              onPress={() => navigation.navigate('Search', { externalCategory: 'ALL' })}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>카탈로그 둘러보기</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={cs.emptySecondaryBtn}
              onPress={() => setUnregCartModalOpen(true)}
            >
              <Ionicons name="camera-outline" size={15} color="#EA580C" />
              <Text style={{ color: '#EA580C', fontSize: 13, fontWeight: '700' }}>미등록 스와치 입력</Text>
            </TouchableOpacity>
          </View>
        </View>

        {quickRecent.length > 0 && (
          <View style={{ marginTop: 22, width: '100%' }}>
            <Text style={{ fontSize: 14, fontWeight: '800', color: '#111827', marginBottom: 10, paddingHorizontal: 16 }}>
              최근 눈여겨본 자재 바로 담기
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}>
              {quickRecent.map((rp, i) => {
                const trim = isTrimProduct(rp, null);
                const isBtn = isButtonProduct(rp, null);
                const { options } = getButtonMmChoices(rp, null);
                const defMm = isBtn ? options[0]?.size || '18mm' : undefined;
                const defPrice = isBtn
                  ? resolvePriceForButtonMm(defMm, rp, null)
                  : Number(rp.price || rp.priceNum || 0);

                return (
                  <View key={`${rp.article}-${i}`} style={cs.quickRecentCard}>
                    <View style={cs.quickRecentThumb}>
                      {rp.thumb ? (
                        isBtn ? (
                          <View style={{ flex: 1, padding: 14, backgroundColor: '#F8F9FA' }}>
                            <ButtonCutoutThumb uri={rp.thumb} style={{ width: '100%', height: '100%' }} contentFit="contain" />
                          </View>
                        ) : (
                          <FastThumb uri={rp.thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                        )
                      ) : (
                        <FallbackThumbnail size={96} />
                      )}
                    </View>
                    <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '800', color: '#111827', marginTop: 7 }}>
                      {cleanObjArticle(rp.article)}
                    </Text>
                    <Text numberOfLines={1} style={{ fontSize: 10.5, color: '#6B7280', marginTop: 1 }}>
                      {rp.sub_category || rp.comp || rp.supplier || 'OBJECT'}
                    </Text>
                    <TouchableOpacity
                      style={cs.quickRecentAddBtn}
                      onPress={() => {
                        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                        updateCart([
                          {
                            ...sanitizeObjRecord(rp),
                            cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            orderType: trim ? '주문' : '스와치',
                            unit: trim ? 'PCS' : rp.unit || appSettings.defaultFabricUnit || 'M',
                            estYards: isBtn ? 30 : 1,
                            selectedSize: defMm,
                            priceNum: defPrice,
                            itemMemo: '',
                            project: '기본 보관함',
                          },
                          ...cart,
                        ]);
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#111827' }}>
                        {trim ? '+ 주문 담기' : '+ 스와치'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        )}
      </ScrollView>
    );
  };

  const allVisibleSelected =
    visibleCart.length > 0 && visibleCart.every((c) => selectedKeys.has(c.cartId));

  const summaryParts = [];
  if (selectedSwatchCnt > 0) summaryParts.push(`무료 스와치 ${selectedSwatchCnt}종`);
  if (selectedOrderCnt > 0) summaryParts.push(`본발주 ${selectedOrderCnt}건`);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#F8F9FA' }}>
      <View ref={containerRef} collapsable={false} style={{ flex: 1, paddingBottom: kbOverlap }}>
        {cart.length === 0 ? (
          renderRichEmptyState()
        ) : (
          <>
            {/* 사용자 생성 폴더가 2개 이상일 때만 심플하게 노출 */}
            {folders.length > 1 && (
              <View style={cs.folderStrip}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 6 }}>
                  <TouchableOpacity
                    style={[cs.fTab, activeFolder === 'ALL' && cs.fTabOn]}
                    onPress={() => setActiveFolder('ALL')}
                  >
                    <Text style={[cs.fTabTxt, activeFolder === 'ALL' && { color: '#FFFFFF' }]}>
                      전체 ({cart.length})
                    </Text>
                  </TouchableOpacity>
                  {folders.map((f) => {
                    const cnt = cart.filter((c) => (c.project || '기본 보관함') === f).length;
                    return (
                      <TouchableOpacity
                        key={f}
                        style={[cs.fTab, activeFolder === f && cs.fTabOn]}
                        onPress={() => setActiveFolder(f)}
                        onLongPress={() =>
                          f !== '기본 보관함' &&
                          Alert.alert('폴더 삭제', `[${f}] 폴더를 삭제할까요?`, [
                            { text: '취소', style: 'cancel' },
                            {
                              text: '삭제',
                              style: 'destructive',
                              onPress: () => {
                                deleteFolder(f);
                                setActiveFolder('ALL');
                              },
                            },
                          ])
                        }
                      >
                        <Text style={[cs.fTabTxt, activeFolder === f && { color: '#FFFFFF' }]}>
                          {f} ({cnt})
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* 단일 슬림 컨트롤 바 (좌측: 전체선택·선택삭제 / 우측: 직접입력·스캔기록 - 상단 헤더 겹침 0%) */}
            <View style={cs.slimSelectBar}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                  onPress={() => {
                    Haptics.selectionAsync();
                    const visIds = visibleCart.map((c) => c.cartId);
                    const next = new Set(selectedKeys);
                    visIds.forEach((id) => (allVisibleSelected ? next.delete(id) : next.add(id)));
                    setSelectedKeys(next);
                  }}
                >
                  <Ionicons
                    name={allVisibleSelected ? 'checkmark-circle' : 'ellipse-outline'}
                    size={20}
                    color={allVisibleSelected ? '#111827' : '#9CA3AF'}
                  />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#111827' }}>
                    전체선택 ({selectedKeys.size}/{cart.length})
                  </Text>
                </TouchableOpacity>

                {selectedKeys.size > 0 && (
                  <TouchableOpacity
                    onPress={() => {
                      Alert.alert('선택 품목 삭제', `선택한 ${selectedKeys.size}개 품목을 장바구니에서 삭제할까요?`, [
                        { text: '취소', style: 'cancel' },
                        {
                          text: '삭제',
                          style: 'destructive',
                          onPress: () => {
                            updateCart(cart.filter((c) => !selectedKeys.has(c.cartId)));
                            setSelectedKeys(new Set());
                          },
                        },
                      ]);
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#DC2626' }}>선택삭제</Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {scanBatches.length > 0 && (
                  <TouchableOpacity
                    style={[cs.headerSubBtn, { backgroundColor: '#FFF4ED', borderColor: '#FED7AA' }]}
                    onPress={() => setArchiveOpen(true)}
                  >
                    <Ionicons name="images-outline" size={13} color="#EA580C" />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#EA580C' }}>스캔기록</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={cs.headerSubBtn}
                  onPress={() => setUnregCartModalOpen(true)}
                >
                  <Ionicons name="add" size={13} color="#374151" />
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#374151' }}>직접입력</Text>
                </TouchableOpacity>
              </View>
            </View>

            <FlatList
              ref={listRef}
              onScroll={(e) => {
                listOffsetRef.current = e.nativeEvent.contentOffset.y;
              }}
              scrollEventThrottle={16}
              style={{ flex: 1 }}
              data={visibleCart}
              extraData={[selectedKeys, autoThumbs, dbCatalogMap, expandedMemoIds]}
              keyExtractor={(item) => item.cartId}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
              ListFooterComponent={
                recommendedButtons.length > 0 && !hasAnyTrimInCart ? (
                  <View style={cs.crossSellBox}>
                    <View style={cs.rowBetween}>
                      <Text style={{ fontSize: 13, fontWeight: '800', color: '#111827' }}>
                        담으신 원단과 어울리는 천연 단추 추천
                      </Text>
                      <TouchableOpacity onPress={() => navigation.navigate('Search', { externalCategory: 'button' })}>
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#6B7280' }}>전체보기 ›</Text>
                      </TouchableOpacity>
                    </View>

                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 10 }}>
                      {recommendedButtons.map((btn) => (
                        <View key={`rec-${btn.id || btn.article}`} style={cs.crossBtnCard}>
                          <TouchableOpacity
                            activeOpacity={0.88}
                            style={cs.crossBtnThumb}
                            onPress={() => setSliderTarget(btn)}
                          >
                            <ButtonCutoutThumb uri={btn.thumb} style={{ width: '100%', height: '100%' }} contentFit="contain" />
                          </TouchableOpacity>
                          <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '800', color: '#111827', marginTop: 6 }}>
                            {cleanObjArticle(btn.article)}
                          </Text>
                          <TouchableOpacity
                            style={cs.crossAddMiniBtn}
                            onPress={() => handleQuickAddCrossButton(btn)}
                          >
                            <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#111827' }}>+ 담기</Text>
                          </TouchableOpacity>
                        </View>
                      ))}
                    </ScrollView>
                  </View>
                ) : null
              }
              renderItem={({ item }) => {
                const isSel = selectedKeys.has(item.cartId);
                const meta = getMetaForItem(item);
                const trim = isTrimProduct(item, meta);
                const isBtn = isButtonProduct(item, meta);
                const spot = isSpotProduct(item);
                const oType = trim ? '주문' : item.orderType || '스와치';
                const activeMm = isBtn ? extractMmFromItem(item, meta) : '';
                const { options: btnChoices, hasVariedPrices } = isBtn
                  ? getButtonMmChoices(item, meta)
                  : { options: [], hasVariedPrices: false };
                const unitPrice = isBtn
                  ? resolvePriceForButtonMm(activeMm, item, meta)
                  : Number(item.priceNum || item.price || meta?.price || 0);
                const hasPrice = unitPrice > 0;
                const unitLabel = trim ? 'PCS' : item.unit || appSettings.defaultFabricUnit || 'M';
                const qty = Number(item.estYards || 1);
                const lineSubtotal = oType === '스와치' ? 0 : Math.round(unitPrice * qty);
                const resolvedThumb = item.labelPhoto || item.thumb || meta?.thumb || autoThumbs[item.article] || null;
                const hasVideo = Boolean(item.video_url || meta?.video_url);
                const cleanItemMemo = trim ? stripButtonSizeFromMemo(item.itemMemo || '') : item.itemMemo || '';
                const rawComp = item.comp || meta?.comp || '';
                const isMemoExpanded = Boolean(expandedMemoIds[item.cartId]);
                const activeInqTags = [
                  item.inqPrice && !hasPrice && '단가문의',
                  item.inqStock && '재고확인',
                  item.inqRestock && '입고일정',
                  item.inqMoq && 'MOQ/납기',
                ].filter(Boolean);

                return (
                  <View style={[cs.card, !isSel && { opacity: 0.68 }]}>
                    {/* 상단 메인 정보 영역: 체크박스 + 썸네일 + 품번/스펙/가격 + 삭제(✕) */}
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 11 }}>
                      <TouchableOpacity
                        style={{ paddingTop: 2 }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        onPress={() => {
                          Haptics.selectionAsync();
                          const n = new Set(selectedKeys);
                          isSel ? n.delete(item.cartId) : n.add(item.cartId);
                          setSelectedKeys(n);
                        }}
                      >
                        <Ionicons
                          name={isSel ? 'checkmark-circle' : 'ellipse-outline'}
                          size={22}
                          color={isSel ? '#111827' : '#D1D5DB'}
                        />
                      </TouchableOpacity>

                      <TouchableOpacity
                        activeOpacity={0.88}
                        style={[cs.thumbBox, isBtn && { width: 76, height: 76, padding: 9, backgroundColor: '#F8F9FA' }]}
                        onPress={() => openThumbViewer(item, resolvedThumb, meta)}
                      >
                        {resolvedThumb ? (
                          resolvedThumb.startsWith('http') ? (
                            isBtn ? (
                              <ButtonCutoutThumb
                                uri={resolvedThumb}
                                style={{ width: '100%', height: '100%' }}
                                contentFit="contain"
                              />
                            ) : (
                              <FastThumb uri={resolvedThumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                            )
                          ) : (
                            <Image source={{ uri: resolvedThumb }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                          )
                        ) : (
                          <FallbackThumbnail size={72} />
                        )}
                        {hasVideo && (
                          <View style={cs.thumbVideoBadge}>
                            <Ionicons name="play" size={8} color="#FFFFFF" />
                          </View>
                        )}
                      </TouchableOpacity>

                      <View style={{ flex: 1 }}>
                        <View style={cs.rowBetween}>
                          <Text numberOfLines={1} style={cs.brandMetaTxt}>
                            {spot
                              ? '쇼룸 스팟 원단'
                              : item.isUnregistered
                              ? '미등록 스와치'
                              : meta?.sub_category || item.supplier || meta?.supplier || (isBtn ? 'MUKU 단추' : 'OBJECT')}
                          </Text>
                          <TouchableOpacity
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            onPress={() => updateCart(cart.filter((c) => c.cartId !== item.cartId))}
                          >
                            <Ionicons name="close" size={18} color="#9CA3AF" />
                          </TouchableOpacity>
                        </View>

                        <Text style={cs.articleTitle}>{cleanObjArticle(item.article)}</Text>

                        {rawComp ? (
                          <Text numberOfLines={1} style={cs.compSubTxt}>
                            {translateComp ? translateComp(rawComp) : rawComp}
                          </Text>
                        ) : null}

                        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 6 }}>
                          {oType === '스와치' ? (
                            <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#059669' }}>무료 스와치</Text>
                          ) : lineSubtotal > 0 ? (
                            <>
                              <Text style={{ fontSize: 15, fontWeight: '800', color: '#111827' }}>
                                ₩{lineSubtotal.toLocaleString()}
                              </Text>
                              <Text style={{ fontSize: 11, color: '#9CA3AF', fontWeight: '600' }}>
                                (₩{unitPrice.toLocaleString()} / {unitLabel})
                              </Text>
                            </>
                          ) : (
                            <Text style={{ fontSize: 13, fontWeight: '700', color: '#6B7280' }}>
                              단가 문의
                            </Text>
                          )}
                        </View>
                      </View>
                    </View>

                    {/* 필수 옵션 & 수량 조절 영역 (간결한 1블록) */}
                    {trim ? (
                      <View style={cs.optionSection}>
                        {isBtn && (
                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={{ gap: 5, marginBottom: 9 }}
                          >
                            {btnChoices.map((opt) => {
                              const on = activeMm === opt.size;
                              return (
                                <TouchableOpacity
                                  key={opt.size}
                                  style={[cs.mmChip, on && cs.mmChipOn]}
                                  onPress={() => handleSelectButtonMm(item, opt.size, meta)}
                                >
                                  <Text style={[cs.mmChipTxt, on && { color: '#FFFFFF' }]}>
                                    {hasVariedPrices && opt.price > 0
                                      ? `${opt.size} · ₩${opt.price.toLocaleString()}`
                                      : opt.size}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </ScrollView>
                        )}

                        <View style={cs.rowBetween}>
                          {isBtn ? (
                            <TouchableOpacity onPress={() => duplicateButtonSubSize(item)}>
                              <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#6B7280' }}>
                                + 다른 사이즈 추가
                              </Text>
                            </TouchableOpacity>
                          ) : (
                            <Text style={{ fontSize: 12, fontWeight: '600', color: '#6B7280' }}>주문 수량</Text>
                          )}

                          <View style={cs.qtyBox}>
                            <TouchableOpacity
                              style={cs.qtyStepTouch}
                              onPress={() =>
                                mutateItem(item.cartId, {
                                  estYards: Math.max(1, (item.estYards || 1) - (isBtn ? 10 : 1)),
                                })
                              }
                            >
                              <Text style={cs.qtyStepLabel}>{isBtn ? '-10' : '−'}</Text>
                            </TouchableOpacity>
                            <TextInput
                              style={cs.qtyInput}
                              keyboardType="number-pad"
                              value={String(item.estYards || 1)}
                              onChangeText={(v) =>
                                mutateItem(item.cartId, {
                                  estYards: Math.max(1, parseInt(v.replace(/[^0-9]/g, '') || '1', 10)),
                                })
                              }
                            />
                            <TouchableOpacity
                              style={cs.qtyStepTouch}
                              onPress={() =>
                                mutateItem(item.cartId, {
                                  estYards: (item.estYards || 1) + (isBtn ? 10 : 1),
                                })
                              }
                            >
                              <Text style={cs.qtyStepLabel}>{isBtn ? '+10' : '+'}</Text>
                            </TouchableOpacity>
                            <Text style={cs.qtyUnitTxt}>{unitLabel}</Text>
                          </View>
                        </View>
                      </View>
                    ) : (
                      <View style={cs.optionSection}>
                        <View style={cs.rowBetween}>
                          <View style={cs.typeWrap}>
                            {[
                              { k: '스와치', l: '무료 스와치' },
                              { k: '샘플', l: '샘플' },
                              { k: '메인', l: '메인' },
                            ].map((tp) => (
                              <TouchableOpacity
                                key={tp.k}
                                style={[cs.typeBtn, oType === tp.k && cs.typeBtnOn]}
                                onPress={() =>
                                  mutateItem(item.cartId, {
                                    orderType: tp.k,
                                    estYards: tp.k === '스와치' ? 1 : Math.max(1, item.estYards === 1 ? 3 : item.estYards || 3),
                                  })
                                }
                              >
                                <Text style={[cs.typeTxt, oType === tp.k && { color: '#111827', fontWeight: '800' }]}>
                                  {tp.l}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>

                          {oType !== '스와치' && (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <TouchableOpacity
                                style={cs.yieldMiniBtn}
                                onPress={() => {
                                  Haptics.selectionAsync();
                                  setCalcTarget({
                                    cartId: item.cartId,
                                    article: cleanObjArticle(item.article),
                                    unit: unitLabel,
                                    unitPrice,
                                    width: item.width || meta?.width || '',
                                    orderType: oType,
                                  });
                                  setCalcPieces(oType === '샘플' ? '2' : '50');
                                }}
                              >
                                <Ionicons name="calculator-outline" size={12} color="#EA580C" />
                                <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#EA580C' }}>요척</Text>
                              </TouchableOpacity>

                              <View style={cs.qtyBox}>
                                <TouchableOpacity
                                  style={cs.qtyStepTouch}
                                  onPress={() => mutateItem(item.cartId, { estYards: Math.max(1, (item.estYards || 1) - 1) })}
                                >
                                  <Text style={cs.qtyStepLabel}>−</Text>
                                </TouchableOpacity>
                                <TextInput
                                  style={cs.qtyInput}
                                  keyboardType="number-pad"
                                  value={String(item.estYards || 1)}
                                  onChangeText={(v) =>
                                    mutateItem(item.cartId, {
                                      estYards: Math.max(1, parseInt(v.replace(/[^0-9]/g, '') || '1', 10)),
                                    })
                                  }
                                />
                                <TouchableOpacity
                                  style={cs.qtyStepTouch}
                                  onPress={() => mutateItem(item.cartId, { estYards: (item.estYards || 1) + 1 })}
                                >
                                  <Text style={cs.qtyStepLabel}>+</Text>
                                </TouchableOpacity>
                                <Text style={cs.qtyUnitTxt}>{unitLabel}</Text>
                              </View>
                            </View>
                          )}
                        </View>
                      </View>
                    )}

                    {/* 접이식 요청 메모 · 문의사항 (기본 숨김으로 화면 복잡도 해소) */}
                    <TouchableOpacity
                      style={cs.memoAccordionHeader}
                      onPress={() =>
                        setExpandedMemoIds((prev) => ({ ...prev, [item.cartId]: !prev[item.cartId] }))
                      }
                    >
                      <Ionicons
                        name={cleanItemMemo || activeInqTags.length > 0 ? 'chatbox-ellipses' : 'create-outline'}
                        size={13}
                        color={cleanItemMemo || activeInqTags.length > 0 ? '#EA580C' : '#9CA3AF'}
                      />
                      <Text
                        numberOfLines={1}
                        style={{
                          flex: 1,
                          fontSize: 11.5,
                          fontWeight: cleanItemMemo || activeInqTags.length > 0 ? '700' : '500',
                          color: cleanItemMemo || activeInqTags.length > 0 ? '#EA580C' : '#9CA3AF',
                        }}
                      >
                        {cleanItemMemo || activeInqTags.length > 0
                          ? [cleanItemMemo, activeInqTags.join('·')].filter(Boolean).join(' / ')
                          : isBtn
                          ? '컬러번호 · 2홀/4홀 · 각인 등 요청 메모 남기기'
                          : '컬러번호 · 재고/납기 문의 메모 남기기'}
                      </Text>
                      <Ionicons
                        name={isMemoExpanded ? 'chevron-up' : 'chevron-down'}
                        size={14}
                        color="#9CA3AF"
                      />
                    </TouchableOpacity>

                    {isMemoExpanded && (
                      <View style={{ marginTop: 8 }}>
                        <TextInput
                          style={cs.itemMemoInput}
                          placeholder={
                            isBtn
                              ? '단추 컬러번호 · 2홀/4홀 · 각인 여부 등 요청 메모'
                              : '컬러번호 / 요청 메모 (예: Black 3M, 컬러카드 동봉)'
                          }
                          placeholderTextColor="#9CA3AF"
                          value={cleanItemMemo}
                          onChangeText={(txt) => mutateItem(item.cartId, { itemMemo: txt })}
                        />
                        <View style={{ flexDirection: 'row', gap: 6, marginTop: 7, flexWrap: 'wrap' }}>
                          {[
                            [!hasPrice && oType !== '스와치', 'inqPrice', '단가 확인'],
                            [true, 'inqStock', '재고 확인'],
                            [true, 'inqMoq', 'MOQ · 납기 문의'],
                          ]
                            .filter(([show]) => show)
                            .map(([_, field, label]) => (
                              <TouchableOpacity
                                key={field}
                                style={[cs.inqChip, item[field] && { backgroundColor: '#111827', borderColor: '#111827' }]}
                                onPress={() => mutateItem(item.cartId, { [field]: !item[field] })}
                              >
                                <Text style={[cs.inqTxt, item[field] && { color: '#FFFFFF' }]}>{label}</Text>
                              </TouchableOpacity>
                            ))}

                          {item.isUnregistered && (
                            <TouchableOpacity
                              style={[cs.inqChip, { backgroundColor: '#FFF4ED', borderColor: '#FED7AA' }]}
                              onPress={() =>
                                promptLabelPhotoPicker((uri) =>
                                  mutateItem(item.cartId, { labelPhoto: uri, thumb: uri })
                                )
                              }
                            >
                              <Text style={{ fontSize: 11, fontWeight: '700', color: '#EA580C' }}>
                                {item.labelPhoto ? '사진 변경' : '+ 사진 첨부'}
                              </Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>
                    )}
                  </View>
                );
              }}
            />

            {/* 하단 고정 바: 심플한 금액 요약 + 다음 단계(발주·배송 확인) 이동 버튼 */}
            <View style={cs.bottomCheckoutBar}>
              <View style={cs.rowBetween}>
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#6B7280' }}>
                  {summaryParts.length > 0 ? summaryParts.join(' · ') : '선택된 품목 없음'}
                </Text>
                <Text style={{ fontSize: 16.5, fontWeight: '800', color: '#111827' }}>
                  {krwSupply > 0
                    ? `₩${krwSupply.toLocaleString()}${usdSupply > 0 ? ` + $${usdSupply}` : ''}`
                    : selectedSwatchCnt > 0
                    ? '₩0 (무료 스와치)'
                    : '₩0'}
                </Text>
              </View>

              <TouchableOpacity
                style={[cs.checkoutNextBtn, selectedItems.length === 0 && { backgroundColor: '#D1D5DB' }]}
                activeOpacity={0.88}
                onPress={handleProceedToCheckout}
              >
                <Text style={cs.checkoutNextBtnTxt}>
                  {selectedItems.length === 0
                    ? '신청할 품목을 선택해 주세요'
                    : `발주 · 신청하기 (${selectedItems.length}건)`}
                </Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </View>

      {/* 복종별 요척 · 로스율 계산기 바텀시트 */}
      <Modal
        visible={Boolean(calcTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setCalcTarget(null)}
      >
        <KeyboardAvoidingView style={cs.modalBg} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setCalcTarget(null)} />
          {calcTarget && (() => {
            const isYd = String(calcTarget.unit || 'M').toUpperCase() === 'YD';
            const narrow = isNarrowFabricWidth(calcTarget.width);
            const perM = Math.max(0.1, parseFloat(calcPerPieceM) || 1.6) * (narrow ? 1.15 : 1);
            const perInUnit = isYd ? perM * 1.0936 : perM;
            const pcs = Math.max(1, parseInt(calcPieces.replace(/[^0-9]/g, '') || '1', 10));
            const rawTotal = perInUnit * pcs * (1 + calcLossPct / 100);
            const finalQty = Math.max(1, Math.ceil(rawTotal));
            const estCost = calcTarget.unitPrice > 0 ? Math.round(finalQty * calcTarget.unitPrice) : 0;
            const perPieceCost = estCost > 0 ? Math.round(estCost / pcs) : 0;

            return (
              <View style={cs.modalSheet}>
                <View style={[cs.rowBetween, { marginBottom: 10 }]}>
                  <View>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#EA580C' }}>
                      {calcTarget.article} {calcTarget.width ? `· 폭 ${calcTarget.width}` : ''}
                    </Text>
                    <Text style={{ fontSize: 16.5, fontWeight: '800', color: '#111827', marginTop: 1 }}>
                      복종별 요척 · 로스율 계산기
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setCalcTarget(null)}>
                    <Ionicons name="close" size={24} color="#6B7280" />
                  </TouchableOpacity>
                </View>

                {narrow && (
                  <View style={{ backgroundColor: '#FFF4ED', borderWidth: 1, borderColor: '#FED7AA', borderRadius: 8, padding: 8, marginBottom: 10 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#9A3412' }}>
                      좁은 폭({calcTarget.width}) 원단으로 감지되어 기본 요척에 15% 여유분이 반영되었습니다.
                    </Text>
                  </View>
                )}

                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginBottom: 10 }}>
                  {GARMENT_YIELD_PRESETS.map((gp) => {
                    const on = parseFloat(calcPerPieceM) === gp.meters;
                    return (
                      <TouchableOpacity
                        key={gp.label}
                        style={[cs.mmChip, on && cs.mmChipOn]}
                        onPress={() => {
                          Haptics.selectionAsync();
                          setCalcPerPieceM(String(gp.meters));
                        }}
                      >
                        <Text style={[cs.mmChipTxt, on && { color: '#FFFFFF' }]}>
                          {gp.label} ({gp.meters}M)
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#4B5563', marginBottom: 4 }}>
                      1벌당 요척 (M)
                    </Text>
                    <TextInput
                      style={cs.fInput}
                      keyboardType="decimal-pad"
                      value={calcPerPieceM}
                      onChangeText={setCalcPerPieceM}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#4B5563', marginBottom: 4 }}>
                      제작 수량 (벌)
                    </Text>
                    <TextInput
                      style={cs.fInput}
                      keyboardType="number-pad"
                      value={calcPieces}
                      onChangeText={setCalcPieces}
                    />
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 7, marginBottom: 14 }}>
                  {[
                    { pct: 0, lbl: '로스 0%' },
                    { pct: 5, lbl: '로스 5% (권장)' },
                    { pct: 10, lbl: '로스 10%' },
                  ].map((ls) => {
                    const on = calcLossPct === ls.pct;
                    return (
                      <TouchableOpacity
                        key={ls.pct}
                        style={[cs.mmChip, { flex: 1, alignItems: 'center' }, on && cs.mmChipOn]}
                        onPress={() => setCalcLossPct(ls.pct)}
                      >
                        <Text style={[cs.mmChipTxt, on && { color: '#FFFFFF' }]}>{ls.lbl}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={{ backgroundColor: '#F8F9FA', borderRadius: 11, padding: 13, borderWidth: 1, borderColor: '#EAECEF', marginBottom: 14 }}>
                  <View style={cs.rowBetween}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#374151' }}>권장 발주 수량</Text>
                    <Text style={{ fontSize: 19, fontWeight: '900', color: '#EA580C' }}>
                      {finalQty.toLocaleString()} {calcTarget.unit}
                    </Text>
                  </View>
                  {estCost > 0 && (
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#059669', marginTop: 5 }}>
                      예상 총액 ₩{estCost.toLocaleString()} (벌당 약 ₩{perPieceCost.toLocaleString()})
                    </Text>
                  )}
                </View>

                <TouchableOpacity
                  style={{ backgroundColor: '#111827', paddingVertical: 14, borderRadius: 10, alignItems: 'center' }}
                  onPress={() => {
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    mutateItem(calcTarget.cartId, { estYards: finalQty });
                    setCalcTarget(null);
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '800' }}>
                    {finalQty} {calcTarget.unit} 적용하기
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })()}
        </KeyboardAvoidingView>
      </Modal>

      <MediaQuickSliderModal
        visible={Boolean(sliderTarget)}
        item={sliderTarget}
        onClose={() => setSliderTarget(null)}
      />
      <UnregisteredFabricModal visible={unregCartModalOpen} onClose={() => setUnregCartModalOpen(false)} />
      <SmartZoomView visible={!!zoomImage} uri={zoomImage} title="스와치 사진 확대" onClose={() => setZoomImage(null)} />
      <ScanArchiveModal visible={archiveOpen} onClose={() => setArchiveOpen(false)} />
    </SafeAreaView>
  );
}

const cs = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerSubBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  folderStrip: {
    backgroundColor: '#FFFFFF',
    paddingTop: 10,
    paddingBottom: 6,
  },
  fTab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 15,
    backgroundColor: '#F3F4F6',
  },
  fTabOn: { backgroundColor: '#111827' },
  fTabTxt: { fontSize: 12, fontWeight: '700', color: '#4B5563' },

  slimSelectBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 11,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },

  emptyScrollWrap: { paddingVertical: 28, alignItems: 'center' },
  emptyHeroCard: {
    width: '92%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: '#EAECEF',
    alignItems: 'center',
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FFF4ED',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  emptyMainTitle: { fontSize: 16.5, fontWeight: '800', color: '#111827' },
  emptySubDesc: { fontSize: 12.5, color: '#6B7280', textAlign: 'center', lineHeight: 19, marginTop: 6 },
  emptyPrimaryBtn: {
    flex: 1,
    backgroundColor: '#111827',
    paddingVertical: 12.5,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptySecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 5,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingVertical: 12.5,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickRecentCard: {
    width: 126,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 9,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  quickRecentThumb: {
    width: '100%',
    height: 96,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
  },
  quickRecentAddBtn: {
    marginTop: 7,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  thumbBox: {
    width: 72,
    height: 82,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#F3F4F6',
  },
  thumbVideoBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(234,88,12,0.9)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  brandMetaTxt: { fontSize: 11, fontWeight: '700', color: '#9CA3AF', flex: 1, marginRight: 6 },
  articleTitle: { fontSize: 16.5, fontWeight: '800', color: '#111827', marginTop: 2 },
  compSubTxt: { fontSize: 12, color: '#6B7280', fontWeight: '500', marginTop: 2 },

  optionSection: {
    marginTop: 12,
    paddingTop: 11,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  mmChip: {
    paddingHorizontal: 10,
    paddingVertical: 5.5,
    borderRadius: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  mmChipOn: { backgroundColor: '#111827', borderColor: '#111827' },
  mmChipTxt: { fontSize: 11.5, fontWeight: '700', color: '#374151' },

  typeWrap: { flexDirection: 'row', backgroundColor: '#F3F4F6', borderRadius: 9, padding: 2.5 },
  typeBtn: { paddingHorizontal: 10, paddingVertical: 5.5, borderRadius: 7 },
  typeBtnOn: { backgroundColor: '#FFFFFF' },
  typeTxt: { fontSize: 11.5, fontWeight: '600', color: '#6B7280' },

  yieldMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 7.5,
    paddingVertical: 6.5,
    borderRadius: 8,
  },
  qtyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 8,
    height: 33,
  },
  qtyStepTouch: { paddingHorizontal: 9, height: '100%', justifyContent: 'center' },
  qtyStepLabel: { fontSize: 12, fontWeight: '800', color: '#111827' },
  qtyInput: {
    minWidth: 34,
    textAlign: 'center',
    fontWeight: '800',
    fontSize: 13,
    color: '#111827',
    paddingVertical: 0,
  },
  qtyUnitTxt: { fontSize: 10.5, fontWeight: '700', color: '#6B7280', marginRight: 7 },

  memoAccordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: '#F8F9FA',
  },
  itemMemoInput: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 9,
    paddingHorizontal: 11,
    height: 38,
    fontSize: 12.5,
    color: '#111827',
  },
  inqChip: {
    paddingVertical: 5.5,
    paddingHorizontal: 10,
    borderRadius: 7,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  inqTxt: { fontSize: 11, fontWeight: '700', color: '#4B5563' },

  crossSellBox: {
    marginTop: 4,
    padding: 13,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  crossBtnCard: {
    width: 108,
    padding: 8,
    borderRadius: 10,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
    alignItems: 'center',
  },
  crossBtnThumb: { width: 62, height: 62, padding: 4 },
  crossAddMiniBtn: {
    marginTop: 6,
    width: '100%',
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    alignItems: 'center',
  },

  bottomCheckoutBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#EAECEF',
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: Platform.OS === 'ios' ? 14 : 12,
    gap: 10,
  },
  checkoutNextBtn: {
    height: 48,
    borderRadius: 11,
    backgroundColor: '#111827',
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkoutNextBtnTxt: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },

  modalBg: { flex: 1, backgroundColor: 'rgba(17,24,39,0.48)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
  },
  fInput: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 9,
    paddingHorizontal: 12,
    height: 42,
    fontWeight: '700',
    color: '#111827',
  },
});
