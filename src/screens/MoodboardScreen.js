import React, { useContext, useMemo, useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  Share,
  TextInput,
  Alert,
  Keyboard,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useQuery } from '@tanstack/react-query';

import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import FallbackThumbnail from '../components/FallbackThumbnail';
import { MediaQuickSliderModal } from '../components/FabricMediaGallery';
import MyActiveSpotHoldsBanner from '../components/MyActiveSpotHoldsBanner';
import { cleanObjArticle, sanitizeObjRecord } from '../utils/cleanArticle';
import { FastThumb } from '../utils/fastBoot';
import { ButtonCutoutThumb } from '../utils/buttonCutout';
import {
  formatButtonCardPrice,
  getButtonMmChoices,
  resolvePriceForButtonMm,
} from '../utils/buttonSizePricing';
import { useMoodboardStore } from '../utils/moodboardStore';

const CATALOG_SELECT_COLS =
  'article, supplier, brand, comp, price, thumb, detail_images, video_url, item_category, sub_category, size_spec, size_options';

const CATALOG_FILTER_CHIPS = [
  { k: 'ALL', l: '추천 전체' },
  { k: 'BUTTON', l: '단추 전체' },
  { k: 'FABRIC', l: '원단 전체' },
  { k: 'MKH', l: '소뿔 단추(MKH)' },
  { k: 'MKW', l: '우드·너트(MKW)' },
  { k: 'MKOP', l: '자개 단추(MKOP)' },
  { k: 'MKU', l: '유레아(MKU)' },
  { k: 'OBJ', l: '쇼룸 스팟(OBJ)' },
];

const GARMENT_PATTERNS = [
  {
    key: 'SHIRT',
    label: '셔츠·블라우스',
    recMm: '11.5mm',
    recFabricZoom: 1.25,
    recMulti: true,
    guideDesc: '셔츠 앞단작(폭 3.2cm) 비율 · 11.5~13mm 권장',
    singlePos: [{ x: 50, y: 52 }],
    multiPos: [
      { x: 50, y: 34 },
      { x: 50, y: 70 },
    ],
  },
  {
    key: 'JACKET',
    label: '자켓·아우터',
    recMm: '20mm',
    recFabricZoom: 1.0,
    recMulti: false,
    guideDesc: '테일러드 라펠 & 프론트 여밈 · 18~20mm 권장',
    singlePos: [{ x: 53, y: 58 }],
    multiPos: [
      { x: 53, y: 46 },
      { x: 53, y: 77 },
    ],
  },
  {
    key: 'COAT',
    label: '코트·트렌치',
    recMm: '25mm',
    recFabricZoom: 1.0,
    recMulti: true,
    guideDesc: '코트 더블 브레스티드 여밈 · 23~28mm 권장',
    singlePos: [{ x: 50, y: 55 }],
    multiPos: [
      { x: 35, y: 40 },
      { x: 61, y: 40 },
      { x: 35, y: 73 },
      { x: 61, y: 73 },
    ],
  },
  {
    key: 'PANTS',
    label: '팬츠·슬랙스',
    recMm: '15mm',
    recFabricZoom: 1.15,
    recMulti: false,
    guideDesc: '슬랙스 오비(폭 4.0cm) 앞여밈 탭 · 15~18mm 권장',
    singlePos: [{ x: 54, y: 24.5 }],
    multiPos: [
      { x: 47, y: 24.5 },
      { x: 60, y: 24.5 },
    ],
  },
  {
    key: 'CARDIGAN',
    label: '원피스·가디건',
    recMm: '18mm',
    recFabricZoom: 1.1,
    recMulti: true,
    guideDesc: 'V넥 여밈 플라켓 · 15~18mm 권장',
    singlePos: [{ x: 50, y: 54 }],
    multiPos: [
      { x: 50, y: 37 },
      { x: 50, y: 59 },
      { x: 50, y: 81 },
    ],
  },
  {
    key: 'NONE',
    label: '패턴 숨김',
    recMm: '20mm',
    recFabricZoom: 1.0,
    recMulti: false,
    guideDesc: '순수 원단 스와치 × 단추 1:1 직관 비교',
    singlePos: [{ x: 50, y: 50 }],
    multiPos: [
      { x: 38, y: 50 },
      { x: 62, y: 50 },
    ],
  },
];

const MM_PRESETS = ['11.5mm', '13mm', '15mm', '18mm', '20mm', '23mm', '25mm', '28mm'];
const FABRIC_ZOOMS = [
  { label: '0.8x', val: 0.85 },
  { label: '1.0x', val: 1.0 },
  { label: '1.3x', val: 1.3 },
  { label: '1.7x', val: 1.7 },
];

const isButtonProduct = (item, meta) => {
  const cat = String(item?.item_category || meta?.item_category || '').toLowerCase();
  const art = String(item?.article || '').trim().toUpperCase();
  return cat === 'button' || /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(art);
};

const isTrimProduct = (item, meta) => {
  const cat = String(item?.item_category || meta?.item_category || '').toLowerCase();
  return isButtonProduct(item, meta) || cat === 'accessory';
};

const mmToBasePx = (mmStr = '18mm', isFull = false) => {
  const num = parseFloat(String(mmStr).replace(/[^0-9.]/g, '')) || 18;
  const pxPerMm = isFull ? 4.35 : 3.15;
  return Math.round(num * pxPerMm);
};

function GarmentPatternSvgOverlay({ patternKey }) {
  if (!patternKey || patternKey === 'NONE') return null;

  if (patternKey === 'SHIRT') {
    return (
      <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
        <View style={st.patShirtNeckCutout} />
        <View style={st.patShirtCollarBand} />
        <View style={st.patShirtPlacket}>
          <View style={st.patShirtStitchLeft} />
          <View style={st.patShirtStitchRight} />
        </View>
      </View>
    );
  }

  if (patternKey === 'JACKET') {
    return (
      <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
        <View style={st.patJacketNeckCutout} />
        <View style={st.patJacketFrontOverlap}>
          <View style={st.patJacketPickStitch} />
        </View>
        <View style={st.patJacketLapelCrease} />
        <View style={st.patJacketWeltPocket} />
      </View>
    );
  }

  if (patternKey === 'COAT') {
    return (
      <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
        <View style={st.patCoatNeckCutout} />
        <View style={st.patCoatDoubleOverlap}>
          <View style={st.patJacketPickStitch} />
        </View>
        <View style={st.patCoatWideLapel} />
        <View style={[st.patJacketWeltPocket, { right: '7%', width: '25%' }]} />
      </View>
    );
  }

  if (patternKey === 'PANTS') {
    return (
      <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
        <View style={st.patPantsTopBackdrop} />
        <View style={st.patPantsWaistband}>
          <View style={st.patPantsExtendedTab} />
        </View>
        <View style={[st.patPantsBeltLoop, { left: '19%' }]} />
        <View style={[st.patPantsBeltLoop, { right: '19%' }]} />
        <View style={st.patPantsFlySeam} />
        <View style={st.patPantsFlyJStitch} />
        <View style={st.patPantsSidePocket} />
      </View>
    );
  }

  if (patternKey === 'CARDIGAN') {
    return (
      <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
        <View style={st.patCardiganVCutout} />
        <View style={st.patCardiganPlacket}>
          <View style={st.patShirtStitchLeft} />
          <View style={st.patShirtStitchRight} />
        </View>
      </View>
    );
  }

  return null;
}

export default function MoodboardScreen({ navigation }) {
  const {
    cart = [],
    updateCart,
    favorites = [],
    recentProducts = [],
    translateComp,
  } = useContext(AppContext);

  const {
    customPinned,
    savedPairings,
    isPinned,
    seedBoardOnceFromCartAndFavs,
    pinItemToMoodboard,
    unpinItemFromMoodboard,
    removeMultipleFromMoodboard,
    clearAllMoodboardItems,
    togglePinInMoodboard,
    savePairingRecipe,
    removePairingRecipe,
  } = useMoodboardStore();

  const [sourceTab, setSourceTab] = useState('BOARD');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [activeFolder] = useState('ALL');

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalTab, setAddModalTab] = useState('SEARCH');
  const [catalogFilter, setCatalogFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [editSelectedCodes, setEditSelectedCodes] = useState(new Set());

  const [studioOpen, setStudioOpen] = useState(true);
  const [compareMode, setCompareMode] = useState('OVERLAY');
  const [patternKey, setPatternKey] = useState('SHIRT');
  const [buttonMm, setButtonMm] = useState('11.5mm');
  const [btnUserScale, setBtnUserScale] = useState(1.0);
  const [cutoutEnabled, setCutoutEnabled] = useState(true);
  const [fabricZoom, setFabricZoom] = useState(1.25);
  const [multiButtonMode, setMultiButtonMode] = useState(true);
  const [fullscreenCompareOpen, setFullscreenCompareOpen] = useState(false);

  const [selectedFabricCode, setSelectedFabricCode] = useState('');
  const [selectedTrimCode, setSelectedTrimCode] = useState('');
  const [sliderTarget, setSliderTarget] = useState(null);

  useEffect(() => {
    seedBoardOnceFromCartAndFavs(cart, favorites);
  }, [cart.length, favorites.length]);

  const activePatternObj = useMemo(
    () => GARMENT_PATTERNS.find((p) => p.key === patternKey) || GARMENT_PATTERNS[0],
    [patternKey]
  );

  const handleSelectPattern = (pat) => {
    Haptics.selectionAsync();
    setPatternKey(pat.key);
    setButtonMm(pat.recMm);
    setFabricZoom(pat.recFabricZoom);
    setMultiButtonMode(pat.recMulti);
    setBtnUserScale(1.0);
  };

  const openAddModal = (initialFilter = 'ALL', initialTab = 'SEARCH') => {
    Haptics.selectionAsync();
    setAddModalTab(initialTab);
    setCatalogFilter(initialFilter);
    setSearchQuery('');
    setAddModalOpen(true);
  };

  // 검색어 입력 전에도 추천 단추·원단 목록이 즉시 노출되도록 개선
  const { data: searchSuggestions = [], isLoading: isLoadingCatalog } = useQuery({
    queryKey: ['moodboard-catalog-picker-v3', catalogFilter, searchQuery.trim()],
    enabled: addModalOpen && addModalTab === 'SEARCH',
    staleTime: 1000 * 60 * 3,
    queryFn: async () => {
      const q = searchQuery.trim();
      const out = [];
      const seen = new Set();

      const pushProd = (raw) => {
        const p = sanitizeObjRecord(raw);
        const cleanArt = cleanObjArticle(p?.article || '');
        const k = cleanArt.toUpperCase();
        if (cleanArt && !seen.has(k)) {
          seen.add(k);
          out.push({ ...p, article: cleanArt });
        }
      };

      const pushSpot = (sp) => {
        const cleanArt = cleanObjArticle(sp?.article_number || sp?.obj_code || '');
        const k = cleanArt.toUpperCase();
        if (cleanArt && !seen.has(k)) {
          seen.add(k);
          out.push({
            article: cleanArt,
            supplier: sp.supplier || 'OBJECT',
            comp: sp.comp || `스팟 잔여 ${sp.stock_m}M`,
            price: sp.price_krw || 0,
            thumb: sp.thumb || null,
            item_category: 'fabric',
          });
        }
      };

      // 1) 검색어가 비어 있을 때: 카테고리별 추천 단추·원단을 즉시 로드
      if (!q) {
        if (catalogFilter === 'OBJ') {
          const { data } = await supabase
            .from('deadstock_rolls')
            .select('article_number, obj_code, supplier, comp, stock_m, price_krw, thumb')
            .not('status', 'in', '("SOLD","HIDDEN")')
            .limit(24);
          (data || []).forEach(pushSpot);
          return out;
        }

        if (['MKH', 'MKW', 'MKOP', 'MKU'].includes(catalogFilter)) {
          const { data } = await supabase
            .from('products')
            .select(CATALOG_SELECT_COLS)
            .ilike('article', `${catalogFilter}%`)
            .order('media_rank', { ascending: false })
            .limit(30);
          (data || []).forEach(pushProd);
          return out;
        }

        if (catalogFilter === 'BUTTON') {
          const { data } = await supabase
            .from('products')
            .select(CATALOG_SELECT_COLS)
            .or('item_category.eq.button,article.ilike.MK%')
            .not('thumb', 'is', null)
            .order('media_rank', { ascending: false })
            .limit(30);
          (data || []).forEach(pushProd);
          return out;
        }

        if (catalogFilter === 'FABRIC') {
          const { data } = await supabase
            .from('products')
            .select(CATALOG_SELECT_COLS)
            .or('item_category.eq.fabric,item_category.is.null')
            .not('thumb', 'is', null)
            .order('media_rank', { ascending: false })
            .limit(26);
          (data || []).filter((r) => !isTrimProduct(r, null)).forEach(pushProd);
          return out;
        }

        // 'ALL': 상단에 추천 천연 단추 10종 + 추천 원단 12종 즉시 표시
        const [btnRes, fabRes] = await Promise.all([
          supabase
            .from('products')
            .select(CATALOG_SELECT_COLS)
            .or('item_category.eq.button,article.ilike.MK%')
            .not('thumb', 'is', null)
            .order('media_rank', { ascending: false })
            .limit(10),
          supabase
            .from('products')
            .select(CATALOG_SELECT_COLS)
            .or('item_category.eq.fabric,item_category.is.null')
            .not('thumb', 'is', null)
            .order('media_rank', { ascending: false })
            .limit(12),
        ]);
        (btnRes.data || []).forEach(pushProd);
        (fabRes.data || []).filter((r) => !isTrimProduct(r, null)).forEach(pushProd);
        return out;
      }

      // 2) 검색어가 입력되었을 때
      const wantSpot = catalogFilter === 'OBJ' || /^OBJ/i.test(q);
      let prodQuery = supabase
        .from('products')
        .select(CATALOG_SELECT_COLS)
        .or(`article.ilike.%${q}%,sub_category.ilike.%${q}%,comp.ilike.%${q}%`)
        .order('media_rank', { ascending: false })
        .limit(36);

      if (['MKH', 'MKW', 'MKOP', 'MKU'].includes(catalogFilter)) {
        prodQuery = prodQuery.ilike('article', `${catalogFilter}%`);
      }

      const [prodRes, spotRes] = await Promise.all([
        catalogFilter === 'OBJ' ? Promise.resolve({ data: [] }) : prodQuery,
        wantSpot
          ? supabase
              .from('deadstock_rolls')
              .select('article_number, obj_code, supplier, comp, stock_m, price_krw, thumb')
              .not('status', 'in', '("SOLD","HIDDEN")')
              .or(`obj_code.ilike.%${q}%,article_number.ilike.%${q}%`)
              .limit(12)
          : Promise.resolve({ data: [] }),
      ]);

      (spotRes.data || []).forEach(pushSpot);
      (prodRes.data || []).forEach((r) => {
        const trim = isTrimProduct(r, null);
        if (catalogFilter === 'BUTTON' && !trim) return;
        if (catalogFilter === 'FABRIC' && trim) return;
        pushProd(r);
      });

      return out.slice(0, 30);
    },
  });

  const quickPickPool = useMemo(() => {
    const map = new Map();
    const push = (arr, tag) => {
      (Array.isArray(arr) ? arr : []).forEach((raw) => {
        const it = sanitizeObjRecord(raw);
        const code = cleanObjArticle(it?.article || '').toUpperCase();
        if (code && !map.has(code)) {
          map.set(code, { ...it, article: code, _tag: tag });
        }
      });
    };
    push(cart, '장바구니');
    push(favorites, '스크랩');
    push(recentProducts, '최근 본');
    return Array.from(map.values());
  }, [cart, favorites, recentProducts]);

  const sourceItems = useMemo(() => {
    const rawList =
      sourceTab === 'BOARD'
        ? customPinned
        : sourceTab === 'CART'
        ? cart
        : sourceTab === 'FAV'
        ? favorites
        : recentProducts;

    const dedup = new Map();
    (Array.isArray(rawList) ? rawList : []).forEach((raw) => {
      const item = sanitizeObjRecord(raw);
      const code = cleanObjArticle(item?.article || '').toUpperCase();
      if (code && !dedup.has(code)) {
        dedup.set(code, { ...item, article: code });
      }
    });

    let arr = Array.from(dedup.values());
    if (activeFolder !== 'ALL') {
      arr = arr.filter((it) => (it.project || '기본 보관함') === activeFolder);
    }
    return arr;
  }, [sourceTab, customPinned, cart, favorites, recentProducts, activeFolder]);

  const allKnownItems = useMemo(() => {
    const m = new Map();
    [...customPinned, ...sourceItems, ...cart].forEach((raw) => {
      const it = sanitizeObjRecord(raw);
      const code = cleanObjArticle(it?.article || '').toUpperCase();
      if (code && !m.has(code)) m.set(code, { ...it, article: code });
    });
    return Array.from(m.values());
  }, [customPinned, sourceItems, cart]);

  const metaCodes = useMemo(
    () => Array.from(new Set(allKnownItems.map((i) => i.article))).slice(0, 75),
    [allKnownItems]
  );

  const { data: metaMap = {} } = useQuery({
    queryKey: ['moodboard-meta-v2', metaCodes.join(',')],
    enabled: metaCodes.length > 0,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const { data } = await supabase.from('products').select('*').in('article', metaCodes);
      const out = {};
      (data || []).map(sanitizeObjRecord).forEach((p) => {
        const k = cleanObjArticle(p.article).toUpperCase();
        if (!out[k] || (!out[k].thumb && p.thumb) || (!out[k].price && p.price)) {
          out[k] = p;
        }
      });
      return out;
    },
  });

  const visibleGridItems = useMemo(() => {
    if (typeFilter === 'ALL') return sourceItems;
    return sourceItems.filter((it) => {
      const trim = isTrimProduct(it, metaMap[it.article]);
      return typeFilter === 'TRIM' ? trim : !trim;
    });
  }, [sourceItems, typeFilter, metaMap]);

  const fabricPool = useMemo(
    () => allKnownItems.filter((it) => !isTrimProduct(it, metaMap[it.article])),
    [allKnownItems, metaMap]
  );
  const trimPool = useMemo(
    () => allKnownItems.filter((it) => isTrimProduct(it, metaMap[it.article])),
    [allKnownItems, metaMap]
  );

  const activeFabric = useMemo(() => {
    const hit = fabricPool.find((f) => f.article === selectedFabricCode);
    const target = hit || fabricPool[0] || null;
    if (!target) return null;
    const m = metaMap[target.article];
    return { ...m, ...target, thumb: target.labelPhoto || target.thumb || m?.thumb || null };
  }, [fabricPool, selectedFabricCode, metaMap]);

  const activeTrim = useMemo(() => {
    const hit = trimPool.find((t) => t.article === selectedTrimCode);
    const target = hit || trimPool[0] || null;
    if (!target) return null;
    const m = metaMap[target.article];
    return { ...m, ...target, thumb: target.labelPhoto || target.thumb || m?.thumb || null };
  }, [trimPool, selectedTrimCode, metaMap]);

  const boardReserveList = useMemo(() => {
    const map = new Map();
    [activeFabric, activeTrim, ...customPinned, ...(customPinned.length === 0 ? visibleGridItems.slice(0, 6) : [])]
      .filter(Boolean)
      .forEach((it) => {
        const c = cleanObjArticle(it.article).toUpperCase();
        if (c && !map.has(c)) map.set(c, { ...metaMap[c], ...it, article: c });
      });
    return Array.from(map.values()).slice(0, 15);
  }, [activeFabric, activeTrim, customPinned, visibleGridItems, metaMap]);

  const handleToggleBoardItem = async (item, meta) => {
    const merged = { ...meta, ...item, article: cleanObjArticle(item.article).toUpperCase() };
    const wasPinned = isPinned(merged.article);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await togglePinInMoodboard(merged, activeFolder === 'ALL' ? '기본 보관함' : activeFolder);
    if (!wasPinned) {
      if (isTrimProduct(merged, meta)) setSelectedTrimCode(merged.article);
      else setSelectedFabricCode(merged.article);
    }
  };

  const handleToggleSwatch = (item, meta) => {
    const prod = { ...meta, ...item };
    if (isTrimProduct(item, meta)) {
      const isBtn = isButtonProduct(item, meta);
      const { options } = getButtonMmChoices(prod, meta);
      const chosenMm =
        isBtn && activeTrim?.article === item.article
          ? buttonMm
          : options.find((o) => o.size === '18mm')?.size || options[0]?.size || '18mm';
      const unitP = isBtn
        ? resolvePriceForButtonMm(chosenMm, prod, meta)
        : Number(prod.price || prod.priceNum || 0);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      updateCart([
        {
          ...sanitizeObjRecord(prod),
          cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          orderType: '주문',
          unit: 'PCS',
          estYards: isBtn ? 30 : 1,
          selectedSize: isBtn ? chosenMm : undefined,
          priceNum: unitP,
          itemMemo: '',
          project: activeFolder === 'ALL' ? '기본 보관함' : activeFolder,
        },
        ...cart,
      ]);
      Alert.alert('부자재 담기 완료', `[${item.article}] (${chosenMm || '주문'}) 장바구니에 담았습니다.`);
      return;
    }

    const exists = cart.some(
      (c) =>
        cleanObjArticle(c.article).toUpperCase() === item.article &&
        (c.orderType || '스와치') === '스와치'
    );
    if (exists) {
      Haptics.selectionAsync();
      updateCart(
        cart.filter(
          (c) =>
            !(
              cleanObjArticle(c.article).toUpperCase() === item.article &&
              (c.orderType || '스와치') === '스와치'
            )
        )
      );
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    updateCart([
      {
        ...sanitizeObjRecord(prod),
        cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        orderType: '스와치',
        estYards: 1,
        priceNum: Number(prod.price || prod.priceNum || 0),
        project: activeFolder === 'ALL' ? '기본 보관함' : activeFolder,
      },
      ...cart,
    ]);
  };

  const handleAddPairBothToCart = () => {
    if (!activeFabric && !activeTrim) return;
    const toAdd = [];
    const targetFolder = activeFolder === 'ALL' ? '기본 보관함' : activeFolder;

    if (
      activeFabric &&
      !cart.some(
        (c) =>
          cleanObjArticle(c.article).toUpperCase() === activeFabric.article &&
          (c.orderType || '스와치') === '스와치'
      )
    ) {
      toAdd.push({
        ...sanitizeObjRecord(activeFabric),
        cartId: `${Date.now()}-fab-${Math.random().toString(36).slice(2, 6)}`,
        orderType: '스와치',
        estYards: 1,
        priceNum: Number(activeFabric.price || activeFabric.priceNum || 0),
        project: targetFolder,
      });
    }

    if (
      activeTrim &&
      !cart.some((c) => cleanObjArticle(c.article).toUpperCase() === activeTrim.article)
    ) {
      const isBtn = isButtonProduct(activeTrim, null);
      toAdd.push({
        ...sanitizeObjRecord(activeTrim),
        cartId: `${Date.now()}-trm-${Math.random().toString(36).slice(2, 6)}`,
        orderType: '주문',
        unit: 'PCS',
        estYards: isBtn ? 30 : 1,
        selectedSize: isBtn ? buttonMm : undefined,
        priceNum: isBtn
          ? resolvePriceForButtonMm(buttonMm, activeTrim, null)
          : Number(activeTrim.price || 0),
        itemMemo: '',
        project: targetFolder,
      });
    }

    if (toAdd.length === 0) {
      return Alert.alert('안내', '선택된 원단·부자재 조합이 이미 장바구니에 담겨 있습니다.');
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    updateCart([...toAdd, ...cart]);
    Alert.alert('조합 담기 완료', `매칭 조합(${buttonMm}) ${toAdd.length}종을 장바구니에 담았습니다.`);
  };

  const handleBookShowroomWithBoard = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    navigation.navigate('Reservation', { externalPrepItems: boardReserveList });
  };

  const shareBoard = () => {
    const targetList = customPinned.length > 0 ? customPinned : visibleGridItems;
    const pairLine =
      activeFabric && activeTrim
        ? `[시뮬레이션 조합] ${activePatternObj.label} · 원단 ${activeFabric.article} × 단추 ${activeTrim.article} (${buttonMm})\n\n`
        : '';
    const lines = targetList.map((it, i) => {
      const m = metaMap[it.article];
      const c = it.comp || m?.comp || m?.sub_category || '';
      return `${i + 1}. ${it.article}${c ? ` (${translateComp ? translateComp(c) : c})` : ''}`;
    });
    Share.share({
      message: `[Object.tex 무드보드]\n\n${pairLine}${lines.join('\n')}`,
    }).catch(() => {});
  };

  const renderOverlayCanvas = (isFullscreen = false) => {
    const stageHeight = isFullscreen ? 420 : 296;
    const baseDiameter = mmToBasePx(buttonMm, isFullscreen);
    const finalDiameter = Math.max(24, Math.min(isFullscreen ? 170 : 132, Math.round(baseDiameter * btnUserScale)));
    const isTrimBtn = Boolean(activeTrim && isButtonProduct(activeTrim, null));
    const positions = multiButtonMode ? activePatternObj.multiPos : activePatternObj.singlePos;

    return (
      <View style={[st.overlayStage, { height: stageHeight }]}>
        <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
          {activeFabric?.thumb ? (
            <FastThumb
              uri={activeFabric.thumb}
              style={{
                width: '100%',
                height: '100%',
                transform: [{ scale: fabricZoom }],
              }}
              contentFit="cover"
            />
          ) : (
            <View style={st.emptyStageBg}>
              <Ionicons name="layers-outline" size={26} color="#9CA3AF" />
              <Text style={{ fontSize: 12.5, color: '#6B7280', fontWeight: '700', marginTop: 6 }}>
                상단 [+ 자재 추가] 또는 아래 카드에서 원단을 선택해 주세요
              </Text>
            </View>
          )}
        </View>

        <GarmentPatternSvgOverlay patternKey={patternKey} />

        {activeTrim ? (
          positions.map((pos, idx) => (
            <TouchableOpacity
              key={`btn-pos-${idx}`}
              activeOpacity={0.92}
              onPress={() => setSliderTarget(activeTrim)}
              style={[
                st.floatingTrimAbs,
                {
                  left: `${pos.x}%`,
                  top: `${pos.y}%`,
                  width: finalDiameter,
                  height: finalDiameter,
                  marginLeft: -finalDiameter / 2,
                  marginTop: -finalDiameter / 2,
                },
              ]}
            >
              <View
                style={{
                  width: '100%',
                  height: '100%',
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                {activeTrim.thumb ? (
                  isTrimBtn ? (
                    <ButtonCutoutThumb
                      uri={activeTrim.thumb}
                      enabled={cutoutEnabled}
                      style={{ width: '100%', height: '100%' }}
                      contentFit="contain"
                    />
                  ) : (
                    <FastThumb
                      uri={activeTrim.thumb}
                      style={{ width: '100%', height: '100%', borderRadius: finalDiameter / 2 }}
                      contentFit="cover"
                    />
                  )
                ) : (
                  <FallbackThumbnail size={finalDiameter} />
                )}
              </View>
            </TouchableOpacity>
          ))
        ) : (
          <TouchableOpacity
            style={st.pickTrimPromptPill}
            onPress={() => openAddModal('BUTTON', 'SEARCH')}
          >
            <Ionicons name="add-circle-outline" size={15} color="#FFFFFF" />
            <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
              단추 추가해 원단 위에 올려보기
            </Text>
          </TouchableOpacity>
        )}

        <View style={st.stageTopBarRow} pointerEvents="box-none">
          <View style={st.stageTopLeftBadge} pointerEvents="none">
            <Text numberOfLines={1} style={st.stageFabricTagTxt}>
              {activeFabric ? `원단 ${activeFabric.article}` : '원단 미선택'}
              {activeTrim ? ` × ${activeTrim.article} (${buttonMm})` : ''}
            </Text>
          </View>
          {!isFullscreen && (
            <TouchableOpacity
              style={st.stageExpandBtn}
              onPress={() => {
                Haptics.selectionAsync();
                setFullscreenCompareOpen(true);
              }}
            >
              <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
              <Text style={{ color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' }}>크게 보기</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={st.stageBottomGuideBar}>
          <Text numberOfLines={1} style={{ color: '#F3F4F6', fontSize: 10.5, fontWeight: '600', flex: 1 }}>
            {activePatternObj.guideDesc}
          </Text>
          {activeTrim && isButtonProduct(activeTrim, null) && (
            <TouchableOpacity
              style={st.cropTogglePill}
              onPress={() => {
                Haptics.selectionAsync();
                setCutoutEnabled((prev) => !prev);
              }}
            >
              <Text style={{ color: '#FDBA74', fontSize: 10, fontWeight: '800' }}>
                {cutoutEnabled ? '투명 누끼 ON' : '원본 배경'} ↻
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  const renderSimulatorControls = () => (
    <View style={{ marginTop: 10 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 6, paddingBottom: 8 }}
      >
        {GARMENT_PATTERNS.map((pat) => {
          const on = patternKey === pat.key;
          return (
            <TouchableOpacity
              key={pat.key}
              style={[st.patternChip, on && st.patternChipOn]}
              onPress={() => handleSelectPattern(pat)}
            >
              <Text style={[st.patternChipTxt, on && { color: '#FFFFFF', fontWeight: '800' }]}>
                {pat.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <View style={st.controlBox}>
        <View style={st.rowBetween}>
          <Text style={st.ctrlLabel}>단추 규격 · 크기 조절</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <TouchableOpacity
              style={st.scaleStepBtn}
              onPress={() => {
                Haptics.selectionAsync();
                setBtnUserScale((s) => Math.max(0.65, Number((s - 0.15).toFixed(2))));
              }}
            >
              <Ionicons name="remove" size={14} color="#111827" />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setBtnUserScale(1.0)}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: '#EA580C', minWidth: 38, textAlign: 'center' }}>
                {Math.round(btnUserScale * 100)}%
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={st.scaleStepBtn}
              onPress={() => {
                Haptics.selectionAsync();
                setBtnUserScale((s) => Math.min(1.85, Number((s + 0.15).toFixed(2))));
              }}
            >
              <Ionicons name="add" size={14} color="#111827" />
            </TouchableOpacity>

            <TouchableOpacity
              style={[st.arrayToggleBtn, multiButtonMode && { backgroundColor: '#111827', borderColor: '#111827' }]}
              onPress={() => {
                Haptics.selectionAsync();
                setMultiButtonMode(!multiButtonMode);
              }}
            >
              <Text style={{ fontSize: 10.5, fontWeight: '800', color: multiButtonMode ? '#FFFFFF' : '#374151' }}>
                {multiButtonMode ? '패턴 배열' : '1개 단독'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 5, marginTop: 7 }}
        >
          {MM_PRESETS.map((mm) => {
            const on = buttonMm === mm;
            return (
              <TouchableOpacity
                key={mm}
                style={[st.mmPill, on && st.mmPillOn]}
                onPress={() => {
                  Haptics.selectionAsync();
                  setButtonMm(mm);
                }}
              >
                <Text style={[st.mmPillTxt, on && { color: '#FFFFFF' }]}>{mm}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={[st.rowBetween, { marginTop: 9, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#EAECEF' }]}>
          <Text style={st.ctrlLabel}>원단 조직(결) 배율</Text>
          <View style={{ flexDirection: 'row', gap: 5 }}>
            {FABRIC_ZOOMS.map((fz) => {
              const on = Math.abs(fabricZoom - fz.val) < 0.06;
              return (
                <TouchableOpacity
                  key={fz.label}
                  style={[st.zoomMiniBtn, on && { backgroundColor: '#EA580C', borderColor: '#EA580C' }]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setFabricZoom(fz.val);
                  }}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: on ? '#FFFFFF' : '#4B5563' }}>
                    {fz.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={st.container}>
      <View style={st.topBar}>
        <View>
          <Text style={st.eyebrow}>VISUAL PAIRING STUDIO</Text>
          <Text style={st.title}>무드보드</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <TouchableOpacity
            style={st.addSearchPill}
            onPress={() => openAddModal('ALL', 'SEARCH')}
          >
            <Ionicons name="add" size={16} color="#FFFFFF" />
            <Text style={st.addSearchPillTxt}>자재 추가</Text>
          </TouchableOpacity>
          <TouchableOpacity style={st.iconBtn} onPress={shareBoard}>
            <Ionicons name="share-social-outline" size={17} color="#111827" />
          </TouchableOpacity>
        </View>
      </View>

      <View style={st.filterWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {[
            { k: 'BOARD', l: `내 무드보드 (${customPinned.length})` },
            { k: 'CART', l: `장바구니 (${cart.length})` },
            { k: 'FAV', l: `스크랩 (${favorites.length})` },
            { k: 'RECENT', l: `최근 본 (${recentProducts.length})` },
          ].map((t) => (
            <TouchableOpacity
              key={t.k}
              style={[st.pill, sourceTab === t.k && st.pillOn]}
              onPress={() => {
                Haptics.selectionAsync();
                setSourceTab(t.k);
                setEditMode(false);
                setEditSelectedCodes(new Set());
              }}
            >
              <Text style={[st.pillTxt, sourceTab === t.k && { color: '#FFFFFF' }]}>{t.l}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={[st.rowBetween, { marginTop: 8 }]}>
          <View style={{ flexDirection: 'row', gap: 5 }}>
            {[
              { k: 'ALL', l: '전체' },
              { k: 'FABRIC', l: '원단만' },
              { k: 'TRIM', l: '단추·부자재' },
            ].map((tf) => {
              const on = typeFilter === tf.k;
              return (
                <TouchableOpacity
                  key={tf.k}
                  style={[st.subPill, on && st.subPillOn]}
                  onPress={() => setTypeFilter(tf.k)}
                >
                  <Text style={[st.subPillTxt, on && { color: '#EA580C', fontWeight: '800' }]}>{tf.l}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {sourceTab === 'BOARD' && customPinned.length > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {editMode && editSelectedCodes.size > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    removeMultipleFromMoodboard(Array.from(editSelectedCodes));
                    setEditSelectedCodes(new Set());
                    setEditMode(false);
                  }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#DC2626' }}>
                    선택 빼기({editSelectedCodes.size})
                  </Text>
                </TouchableOpacity>
              )}
              {editMode && (
                <TouchableOpacity
                  onPress={() =>
                    Alert.alert('무드보드 비우기', '내 무드보드에 담긴 자재를 모두 비울까요?', [
                      { text: '취소', style: 'cancel' },
                      {
                        text: '모두 비우기',
                        style: 'destructive',
                        onPress: () => {
                          clearAllMoodboardItems();
                          setEditMode(false);
                        },
                      },
                    ])
                  }
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#6B7280' }}>전체비우기</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={() => {
                  Haptics.selectionAsync();
                  setEditMode(!editMode);
                  setEditSelectedCodes(new Set());
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: editMode ? '#EA580C' : '#374151' }}>
                  {editMode ? '편집 완료' : '편집 · 빼기'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 108 }} showsVerticalScrollIndicator={false}>
        <MyActiveSpotHoldsBanner navigation={navigation} compact />

        {savedPairings.length > 0 && (
          <View style={{ marginBottom: 12 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#111827', marginBottom: 7 }}>
              저장한 매칭 레시피 ({savedPairings.length})
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {savedPairings.map((rp) => {
                const rpIsBtn = Boolean(rp.trim && isButtonProduct(rp.trim, null));
                return (
                  <TouchableOpacity
                    key={rp.id}
                    activeOpacity={0.9}
                    style={st.recipeCard}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setStudioOpen(true);
                      if (rp.fabric?.article) setSelectedFabricCode(rp.fabric.article);
                      if (rp.trim?.article) setSelectedTrimCode(rp.trim.article);
                      if (rp.buttonMm) setButtonMm(rp.buttonMm);
                      if (rp.fabricZoom) setFabricZoom(rp.fabricZoom);
                      const foundPat = GARMENT_PATTERNS.find((p) => p.label === rp.garmentTag);
                      if (foundPat) setPatternKey(foundPat.key);
                    }}
                  >
                    <View style={st.rowBetween}>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: '#EA580C' }}>
                        {rp.garmentTag} {rp.buttonMm ? `· ${rp.buttonMm}` : ''}
                      </Text>
                      <TouchableOpacity onPress={() => removePairingRecipe(rp.id)}>
                        <Ionicons name="close-circle" size={15} color="#9CA3AF" />
                      </TouchableOpacity>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 5, marginTop: 6 }}>
                      <View style={st.recipeHalfThumb}>
                        {rp.fabric?.thumb ? (
                          <FastThumb uri={rp.fabric.thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                        ) : (
                          <FallbackThumbnail size={56} />
                        )}
                      </View>
                      <View style={[st.recipeHalfThumb, rpIsBtn && { padding: 6 }]}>
                        {rp.trim?.thumb ? (
                          rpIsBtn ? (
                            <ButtonCutoutThumb uri={rp.trim.thumb} style={{ width: '100%', height: '100%' }} contentFit="contain" />
                          ) : (
                            <FastThumb uri={rp.trim.thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                          )
                        ) : (
                          <FallbackThumbnail size={56} />
                        )}
                      </View>
                    </View>
                    <Text numberOfLines={1} style={{ fontSize: 11.5, fontWeight: '800', color: '#111827', marginTop: 6 }}>
                      {rp.fabric?.article || '-'} × {rp.trim?.article || '-'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {(activeFabric || activeTrim || visibleGridItems.length > 0) && (
          <View style={st.studioCard}>
            <View style={st.rowBetween}>
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}
                onPress={() => {
                  Haptics.selectionAsync();
                  setStudioOpen(!studioOpen);
                }}
              >
                <Ionicons name="layers-outline" size={16} color="#EA580C" />
                <Text style={st.studioTitle}>복종별 원단 × 단추 매칭 시뮬레이터</Text>
                <Ionicons name={studioOpen ? 'chevron-up' : 'chevron-down'} size={15} color="#6B7280" />
              </TouchableOpacity>

              {studioOpen && (
                <View style={st.modeSeg}>
                  {[
                    { k: 'OVERLAY', l: '겹쳐보기' },
                    { k: 'SPLIT', l: '나란히 크게' },
                  ].map((m) => (
                    <TouchableOpacity
                      key={m.k}
                      style={[st.modeSegBtn, compareMode === m.k && st.modeSegBtnOn]}
                      onPress={() => {
                        Haptics.selectionAsync();
                        setCompareMode(m.k);
                      }}
                    >
                      <Text style={[st.modeSegTxt, compareMode === m.k && { color: '#111827', fontWeight: '800' }]}>
                        {m.l}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>

            {studioOpen && (
              <View style={{ marginTop: 10 }}>
                {compareMode === 'OVERLAY' ? (
                  <>
                    {renderOverlayCanvas(false)}
                    {renderSimulatorControls()}
                  </>
                ) : (
                  <View style={st.splitStageRow}>
                    <TouchableOpacity
                      activeOpacity={0.9}
                      style={st.splitHalfCard}
                      onPress={() =>
                        activeFabric ? setSliderTarget(activeFabric) : openAddModal('FABRIC', 'SEARCH')
                      }
                    >
                      <View style={st.splitHalfThumb}>
                        {activeFabric?.thumb ? (
                          <FastThumb
                            uri={activeFabric.thumb}
                            style={{ width: '100%', height: '100%', transform: [{ scale: fabricZoom }] }}
                            contentFit="cover"
                          />
                        ) : (
                          <FallbackThumbnail size={186} />
                        )}
                      </View>
                      <Text style={st.splitRoleLbl}>BASE FABRIC ({fabricZoom}x)</Text>
                      <Text numberOfLines={1} style={st.splitCodeTxt}>
                        {activeFabric?.article || '원단 미선택'}
                      </Text>
                      <Text numberOfLines={1} style={st.splitMetaTxt}>
                        {activeFabric?.comp
                          ? translateComp
                            ? translateComp(activeFabric.comp)
                            : activeFabric.comp
                          : '탭하여 원단 추가'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.9}
                      style={st.splitHalfCard}
                      onPress={() =>
                        activeTrim ? setSliderTarget(activeTrim) : openAddModal('BUTTON', 'SEARCH')
                      }
                    >
                      <View style={st.splitHalfThumb}>
                        {activeTrim?.thumb ? (
                          isButtonProduct(activeTrim, null) ? (
                            <View style={{ flex: 1, padding: 20, backgroundColor: '#F8F9FA' }}>
                              <ButtonCutoutThumb
                                uri={activeTrim.thumb}
                                enabled={cutoutEnabled}
                                style={{ width: '100%', height: '100%' }}
                                contentFit="contain"
                              />
                            </View>
                          ) : (
                            <FastThumb uri={activeTrim.thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                          )
                        ) : (
                          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                            <Ionicons name="add-circle-outline" size={26} color="#9CA3AF" />
                            <Text style={{ fontSize: 11.5, color: '#6B7280', marginTop: 5 }}>단추 추가</Text>
                          </View>
                        )}
                      </View>
                      <Text style={[st.splitRoleLbl, { color: '#92400E' }]}>
                        PAIRING TRIM ({buttonMm})
                      </Text>
                      <Text numberOfLines={1} style={st.splitCodeTxt}>
                        {activeTrim?.article || '부자재 미선택'}
                      </Text>
                      <Text numberOfLines={1} style={st.splitMetaTxt}>
                        {activeTrim
                          ? activeTrim.sub_category || formatButtonCardPrice(activeTrim)
                          : '탭하여 단추 선택'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                <View style={[st.rowBetween, { marginTop: 10 }]}>
                  <Text numberOfLines={1} style={{ fontSize: 11, color: '#6B7280', flex: 1, marginRight: 8 }}>
                    아래 자재 카드의 [비교]를 누르면 즉시 교체됩니다
                  </Text>
                  {(activeFabric || activeTrim) && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <TouchableOpacity
                        style={st.recipeSaveBtn}
                        onPress={async () => {
                          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                          await savePairingRecipe({
                            fabric: activeFabric,
                            trim: activeTrim,
                            garmentTag: activePatternObj.label,
                            buttonMm,
                            fabricZoom,
                          });
                          Alert.alert('레시피 저장 완료', `[${activePatternObj.label} · ${buttonMm}] 조합이 상단 레시피에 저장되었습니다.`);
                        }}
                      >
                        <Text style={{ color: '#EA580C', fontSize: 11.5, fontWeight: '800' }}>
                          레시피 저장
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity style={st.pairCartBtn} onPress={handleAddPairBothToCart}>
                        <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' }}>
                          + 조합 담기
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              </View>
            )}
          </View>
        )}

        {visibleGridItems.length === 0 ? (
          <View style={st.emptyCard}>
            <Ionicons name="grid-outline" size={40} color="#D1D5DB" />
            <Text style={st.emptyTitle}>
              {sourceTab === 'BOARD' ? '내 무드보드가 비어 있습니다' : '해당 탭에 표시할 자재가 없습니다'}
            </Text>
            <Text style={st.emptyTxt}>
              비교하고 싶은 원단과 단추만 골라 나만의 소싱 보드를 구성해 보세요.
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 15 }}>
              <TouchableOpacity
                style={[st.goSearchBtn, { backgroundColor: '#EA580C' }]}
                onPress={() => openAddModal('ALL', 'SEARCH')}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 12.5 }}>
                  + 단추 · 원단 추가하기
                </Text>
              </TouchableOpacity>
              {quickPickPool.length > 0 && (
                <TouchableOpacity
                  style={st.goSearchBtn}
                  onPress={() => openAddModal('ALL', 'PICK')}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12.5 }}>
                    내 보관함에서 선택
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        ) : (
          <View style={st.grid}>
            {visibleGridItems.map((item) => {
              const meta = metaMap[item.article];
              const trim = isTrimProduct(item, meta);
              const isBtn = isButtonProduct(item, meta);
              const thumb = item.labelPhoto || item.thumb || meta?.thumb || null;
              const isPinnedInStudio = trim
                ? activeTrim?.article === item.article
                : activeFabric?.article === item.article;
              const inMyBoard = isPinned(item.article);
              const isEditChecked = editSelectedCodes.has(item.article);
              const inCart =
                !trim &&
                cart.some(
                  (c) =>
                    cleanObjArticle(c.article).toUpperCase() === item.article &&
                    (c.orderType || '스와치') === '스와치'
                );
              const rawComp = item.comp || meta?.comp || '';

              return (
                <View
                  key={`${sourceTab}-${item.article}`}
                  style={[
                    st.tile,
                    isPinnedInStudio && { borderColor: '#EA580C', borderWidth: 1.6 },
                    editMode && isEditChecked && { borderColor: '#DC2626', borderWidth: 1.8 },
                  ]}
                >
                  <TouchableOpacity
                    activeOpacity={0.9}
                    style={st.thumb}
                    onPress={() => {
                      if (editMode && sourceTab === 'BOARD') {
                        Haptics.selectionAsync();
                        setEditSelectedCodes((prev) => {
                          const next = new Set(prev);
                          next.has(item.article) ? next.delete(item.article) : next.add(item.article);
                          return next;
                        });
                        return;
                      }
                      setSliderTarget({ ...meta, ...item, thumb });
                    }}
                  >
                    {thumb ? (
                      isBtn ? (
                        <View style={{ flex: 1, padding: 26, backgroundColor: '#F8F9FA' }}>
                          <ButtonCutoutThumb uri={thumb} style={{ width: '100%', height: '100%' }} contentFit="contain" />
                        </View>
                      ) : (
                        <FastThumb uri={thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                      )
                    ) : (
                      <FallbackThumbnail size={168} />
                    )}

                    <View style={[st.badge, trim && { backgroundColor: '#78350F' }]}>
                      <Text style={st.badgeTxt}>{trim ? (isBtn ? '단추' : '부자재') : '원단'}</Text>
                    </View>

                    {editMode && sourceTab === 'BOARD' ? (
                      <View style={st.editCheckOverlay}>
                        <Ionicons
                          name={isEditChecked ? 'checkmark-circle' : 'ellipse-outline'}
                          size={24}
                          color={isEditChecked ? '#DC2626' : '#FFFFFF'}
                        />
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={[st.comparePinBtn, isPinnedInStudio && { backgroundColor: '#EA580C' }]}
                        onPress={() => {
                          Haptics.selectionAsync();
                          setStudioOpen(true);
                          if (trim) setSelectedTrimCode(item.article);
                          else setSelectedFabricCode(item.article);
                        }}
                      >
                        <Text style={st.comparePinTxt}>{isPinnedInStudio ? '비교중 ✓' : '비교'}</Text>
                      </TouchableOpacity>
                    )}
                  </TouchableOpacity>

                  <View style={{ padding: 10 }}>
                    <View style={st.rowBetween}>
                      <Text numberOfLines={1} style={[st.code, { flex: 1, marginRight: 4 }]}>
                        {item.article}
                      </Text>

                      {sourceTab === 'BOARD' ? (
                        <TouchableOpacity
                          style={st.removeMiniBtn}
                          onPress={() => {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            unpinItemFromMoodboard(item.article);
                          }}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        >
                          <Ionicons name="close" size={12} color="#6B7280" />
                          <Text style={{ fontSize: 10, fontWeight: '700', color: '#6B7280' }}>빼기</Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={[st.boardToggleMiniBtn, inMyBoard && st.boardToggleMiniBtnOn]}
                          onPress={() => handleToggleBoardItem(item, meta)}
                        >
                          <Text style={{ fontSize: 10, fontWeight: '800', color: inMyBoard ? '#EA580C' : '#374151' }}>
                            {inMyBoard ? '보드담김✓' : '+보드추가'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    <Text numberOfLines={1} style={st.comp}>
                      {rawComp
                        ? translateComp
                          ? translateComp(rawComp)
                          : rawComp
                        : meta?.sub_category || '실물 조직 확인'}
                    </Text>

                    <View style={st.row}>
                      <Text numberOfLines={1} style={st.price}>
                        {trim
                          ? formatButtonCardPrice({ ...meta, ...item })
                          : (item.price || meta?.price) > 0
                          ? `₩${Number(item.price || meta?.price).toLocaleString()}`
                          : '무료 스와치'}
                      </Text>
                      <TouchableOpacity
                        style={[st.actionBtn, inCart && st.actionBtnOn]}
                        onPress={() => handleToggleSwatch(item, meta)}
                      >
                        <Text style={[st.actionTxt, inCart && { color: '#FFFFFF' }]}>
                          {trim ? '+ 주문' : inCart ? '담김 ✓' : '+ 스와치'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {boardReserveList.length > 0 && (
        <View style={st.bottomReserveBar}>
          <View style={{ flex: 1, marginRight: 10 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#111827' }}>
              쇼룸 테이블에 이 보드 자재 미리 세팅하기
            </Text>
            <Text style={{ fontSize: 11, color: '#6B7280', marginTop: 1 }}>
              방문 전 매니저가 {boardReserveList.length}종의 실물 스와치·단추를 준비합니다
            </Text>
          </View>
          <TouchableOpacity style={st.reserveCtaBtn} onPress={handleBookShowroomWithBoard}>
            <Ionicons name="calendar-outline" size={14} color="#FFFFFF" />
            <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' }}>쇼룸 미팅 예약</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* 전체화면 시뮬레이터 확대 모달 */}
      <Modal
        visible={fullscreenCompareOpen}
        animationType="slide"
        onRequestClose={() => setFullscreenCompareOpen(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: '#111827' }}>
          <View style={[st.rowBetween, { paddingHorizontal: 16, paddingVertical: 12 }]}>
            <View>
              <Text style={{ color: '#F97316', fontSize: 10, fontWeight: '800' }}>FULLSCREEN SIMULATOR</Text>
              <Text style={{ color: '#FFFFFF', fontSize: 16.5, fontWeight: '800' }}>
                {activePatternObj.label} · {buttonMm} 확대 비교
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setFullscreenCompareOpen(false)}
              style={{ padding: 6, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 20 }}
            >
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 36 }}>
            {renderOverlayCanvas(true)}
            <View style={{ backgroundColor: '#FFFFFF', borderRadius: 14, padding: 12, marginTop: 12 }}>
              {renderSimulatorControls()}
            </View>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* 개편된 전체화면 자재 추가 모달 (키보드 가림 & 높이 0 축소 완전 해결) */}
      <Modal
        visible={addModalOpen}
        animationType="slide"
        onRequestClose={() => setAddModalOpen(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={st.addModalHeader}>
              <View>
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#EA580C', letterSpacing: 0.5 }}>
                  ADD TO MOODBOARD
                </Text>
                <Text style={{ fontSize: 17, fontWeight: '800', color: '#111827', marginTop: 1 }}>
                  단추 · 원단 자재 추가
                </Text>
              </View>
              <TouchableOpacity
                style={st.addModalDoneBtn}
                onPress={() => {
                  Keyboard.dismiss();
                  setAddModalOpen(false);
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#FFFFFF' }}>
                  완료 ({customPinned.length})
                </Text>
              </TouchableOpacity>
            </View>

            <View style={[st.sheetTabRow, { marginHorizontal: 16, marginTop: 10, marginBottom: 10 }]}>
              {[
                { k: 'SEARCH', l: '카탈로그 단추 · 원단' },
                { k: 'PICK', l: `내 보관함 (${quickPickPool.length})` },
              ].map((tb) => {
                const on = addModalTab === tb.k;
                return (
                  <TouchableOpacity
                    key={tb.k}
                    style={[st.sheetTabBtn, on && st.sheetTabBtnOn]}
                    onPress={() => {
                      Keyboard.dismiss();
                      setAddModalTab(tb.k);
                    }}
                  >
                    <Text style={[st.sheetTabTxt, on && { color: '#111827', fontWeight: '800' }]}>
                      {tb.l}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {addModalTab === 'SEARCH' ? (
              <View style={{ flex: 1, paddingHorizontal: 16 }}>
                <View style={st.searchInputBox}>
                  <Ionicons name="search" size={16} color="#9CA3AF" />
                  <TextInput
                    style={st.searchInput}
                    placeholder="단추(MKH/MKW), 원단 품번, 혼용률 검색..."
                    placeholderTextColor="#9CA3AF"
                    autoCapitalize="characters"
                    autoCorrect={false}
                    returnKeyType="search"
                    onSubmitEditing={() => Keyboard.dismiss()}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                  />
                  {searchQuery.length > 0 && (
                    <TouchableOpacity onPress={() => setSearchQuery('')} style={{ padding: 4 }}>
                      <Ionicons name="close-circle" size={18} color="#9CA3AF" />
                    </TouchableOpacity>
                  )}
                </View>

                <View style={{ paddingVertical: 9 }}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={{ gap: 6 }}
                  >
                    {CATALOG_FILTER_CHIPS.map((chip) => {
                      const on = catalogFilter === chip.k;
                      return (
                        <TouchableOpacity
                          key={chip.k}
                          style={[st.subPill, on && st.catalogChipOn]}
                          onPress={() => {
                            Haptics.selectionAsync();
                            setCatalogFilter(chip.k);
                          }}
                        >
                          <Text style={[st.subPillTxt, on && { color: '#FFFFFF', fontWeight: '800' }]}>
                            {chip.l}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>

                <ScrollView
                  style={{ flex: 1 }}
                  contentContainerStyle={{ paddingBottom: 36 }}
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="on-drag"
                  showsVerticalScrollIndicator={false}
                >
                  {isLoadingCatalog ? (
                    <View style={{ paddingVertical: 48, alignItems: 'center' }}>
                      <ActivityIndicator size="small" color="#EA580C" />
                      <Text style={{ fontSize: 12.5, color: '#6B7280', marginTop: 10, fontWeight: '600' }}>
                        단추 · 원단 카탈로그를 불러오는 중...
                      </Text>
                    </View>
                  ) : searchSuggestions.length === 0 ? (
                    <View style={{ paddingVertical: 48, alignItems: 'center' }}>
                      <Ionicons name="search-outline" size={30} color="#D1D5DB" />
                      <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#4B5563', marginTop: 8 }}>
                        조건에 맞는 자재가 없습니다
                      </Text>
                      <Text style={{ fontSize: 12, color: '#9CA3AF', marginTop: 4 }}>
                        상단 분류 칩을 바꾸거나 다른 품번을 입력해 보세요.
                      </Text>
                    </View>
                  ) : (
                    searchSuggestions.map((sug) => {
                      const trim = isTrimProduct(sug, null);
                      const sugIsBtn = isButtonProduct(sug, null);
                      const pinned = isPinned(sug.article);
                      return (
                        <TouchableOpacity
                          key={`s-${sug.article}`}
                          style={st.sugRow}
                          onPress={async () => {
                            Haptics.selectionAsync();
                            if (pinned) {
                              await unpinItemFromMoodboard(sug.article);
                            } else {
                              await pinItemToMoodboard(sug, activeFolder === 'ALL' ? '기본 보관함' : activeFolder);
                              setSourceTab('BOARD');
                              if (trim) setSelectedTrimCode(sug.article.toUpperCase());
                              else setSelectedFabricCode(sug.article.toUpperCase());
                            }
                          }}
                        >
                          <View style={[st.sugThumb, sugIsBtn && { padding: 6 }]}>
                            {sug.thumb ? (
                              sugIsBtn ? (
                                <ButtonCutoutThumb uri={sug.thumb} style={{ width: '100%', height: '100%' }} contentFit="contain" />
                              ) : (
                                <FastThumb uri={sug.thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                              )
                            ) : (
                              <FallbackThumbnail size={46} />
                            )}
                          </View>

                          <View style={{ flex: 1, marginLeft: 11, marginRight: 8 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <Text style={{ fontSize: 14, fontWeight: '800', color: '#111827' }}>
                                {sug.article}
                              </Text>
                              <View
                                style={{
                                  paddingHorizontal: 6,
                                  paddingVertical: 1.5,
                                  borderRadius: 4,
                                  backgroundColor: trim ? '#FEF3C7' : '#FFF4ED',
                                }}
                              >
                                <Text style={{ fontSize: 9.5, fontWeight: '800', color: trim ? '#92400E' : '#EA580C' }}>
                                  {trim ? sug.sub_category || '단추·부자재' : '원단'}
                                </Text>
                              </View>
                            </View>

                            <Text numberOfLines={1} style={{ fontSize: 11.5, color: '#6B7280', marginTop: 2 }}>
                              {sug.comp
                                ? translateComp
                                  ? translateComp(sug.comp)
                                  : sug.comp
                                : sug.supplier || 'OBJECT'}
                            </Text>

                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#374151', marginTop: 2 }}>
                              {trim
                                ? formatButtonCardPrice(sug)
                                : Number(sug.price) > 0
                                ? `₩${Number(sug.price).toLocaleString()}`
                                : '무료 스와치 가능'}
                            </Text>
                          </View>

                          <View
                            style={[
                              st.addStatusBadge,
                              pinned && { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
                            ]}
                          >
                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: pinned ? '#059669' : '#EA580C' }}>
                              {pinned ? '담김 ✓' : '+ 추가'}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            ) : (
              <ScrollView
                style={{ flex: 1, paddingHorizontal: 16 }}
                contentContainerStyle={{ paddingBottom: 36 }}
                showsVerticalScrollIndicator={false}
              >
                {quickPickPool.length === 0 ? (
                  <View style={{ paddingVertical: 50, alignItems: 'center' }}>
                    <Text style={{ textAlign: 'center', color: '#9CA3AF', fontSize: 13 }}>
                      장바구니·스크랩·최근 본 자재가 없습니다.{'\n'}좌측 카탈로그 탭에서 단추와 원단을 선택해 보세요.
                    </Text>
                  </View>
                ) : (
                  quickPickPool.map((cand) => {
                    const meta = metaMap[cand.article];
                    const trim = isTrimProduct(cand, meta);
                    const candIsBtn = isButtonProduct(cand, meta);
                    const pinned = isPinned(cand.article);
                    const thumb = cand.labelPhoto || cand.thumb || meta?.thumb || null;
                    return (
                      <TouchableOpacity
                        key={`pk-${cand.article}`}
                        style={st.sugRow}
                        onPress={() => {
                          setSourceTab('BOARD');
                          handleToggleBoardItem(cand, meta);
                        }}
                      >
                        <View style={[st.sugThumb, candIsBtn && { padding: 6 }]}>
                          {thumb ? (
                            candIsBtn ? (
                              <ButtonCutoutThumb uri={thumb} style={{ width: '100%', height: '100%' }} contentFit="contain" />
                            ) : (
                              <FastThumb uri={thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                            )
                          ) : (
                            <FallbackThumbnail size={46} />
                          )}
                        </View>
                        <View style={{ flex: 1, marginLeft: 11 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={{ fontSize: 14, fontWeight: '800', color: '#111827' }}>
                              {cand.article}
                            </Text>
                            <Text style={{ fontSize: 10, fontWeight: '700', color: '#6B7280' }}>
                              {cand._tag} · {trim ? '단추·부자재' : '원단'}
                            </Text>
                          </View>
                          <Text numberOfLines={1} style={{ fontSize: 11.5, color: '#6B7280', marginTop: 2 }}>
                            {cand.comp || meta?.comp || meta?.sub_category || 'OBJECT'}
                          </Text>
                        </View>
                        <View
                          style={[
                            st.addStatusBadge,
                            pinned && { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
                          ]}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: pinned ? '#059669' : '#EA580C' }}>
                            {pinned ? '담김 ✓' : '+ 추가'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })
                )}
              </ScrollView>
            )}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      <MediaQuickSliderModal
        visible={Boolean(sliderTarget)}
        item={sliderTarget}
        onClose={() => setSliderTarget(null)}
        onOpenDetail={(it) => navigation.navigate('Search', { externalSearch: it.article })}
        onAddSwatch={
          sliderTarget && !isTrimProduct(sliderTarget, metaMap[sliderTarget.article])
            ? (it) => handleToggleSwatch(it, metaMap[it.article])
            : undefined
        }
      />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 11,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  eyebrow: { fontSize: 10, fontWeight: '800', color: '#EA580C', letterSpacing: 0.7 },
  title: { fontSize: 18.5, fontWeight: '800', color: '#111827', marginTop: 1 },
  addSearchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#111827',
    paddingHorizontal: 12,
    paddingVertical: 7.5,
    borderRadius: 10,
  },
  addSearchPillTxt: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
  iconBtn: {
    width: 35,
    height: 35,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
  },

  filterWrap: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  pill: { paddingHorizontal: 12, paddingVertical: 6.5, borderRadius: 16, backgroundColor: '#F3F4F6' },
  pillOn: { backgroundColor: '#111827' },
  pillTxt: { fontSize: 12, fontWeight: '700', color: '#4B5563' },
  subPill: {
    paddingHorizontal: 10.5,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  subPillOn: { backgroundColor: '#FFF4ED', borderColor: '#FED7AA' },
  catalogChipOn: { backgroundColor: '#111827', borderColor: '#111827' },
  subPillTxt: { fontSize: 11.5, fontWeight: '700', color: '#6B7280' },

  recipeCard: {
    width: 202,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 9,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  recipeHalfThumb: {
    flex: 1,
    height: 56,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
  },

  studioCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EAECEF',
    padding: 12,
    marginBottom: 13,
  },
  studioTitle: { fontSize: 13.5, fontWeight: '800', color: '#111827' },
  modeSeg: { flexDirection: 'row', backgroundColor: '#F3F4F6', borderRadius: 8, padding: 2 },
  modeSegBtn: { paddingHorizontal: 9, paddingVertical: 4.5, borderRadius: 6 },
  modeSegBtnOn: { backgroundColor: '#FFFFFF' },
  modeSegTxt: { fontSize: 11, fontWeight: '600', color: '#6B7280' },

  overlayStage: {
    width: '100%',
    height: 296,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#E5E7EB',
    position: 'relative',
  },
  emptyStageBg: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },

  patShirtNeckCutout: {
    position: 'absolute',
    top: -18,
    left: '34%',
    width: '32%',
    height: 36,
    borderRadius: 36,
    backgroundColor: 'rgba(17,24,39,0.62)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.65)',
  },
  patShirtCollarBand: {
    position: 'absolute',
    top: 0,
    left: '27%',
    width: '46%',
    height: 32,
    borderBottomLeftRadius: 36,
    borderBottomRightRadius: 36,
    borderBottomWidth: 1.5,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: 'rgba(17,24,39,0.38)',
  },
  patShirtPlacket: {
    position: 'absolute',
    top: 18,
    bottom: 0,
    left: '50%',
    width: 66,
    marginLeft: -33,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderLeftWidth: 1.5,
    borderRightWidth: 1.5,
    borderColor: 'rgba(17,24,39,0.42)',
  },
  patShirtStitchLeft: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 6,
    borderLeftWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.75)',
  },
  patShirtStitchRight: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 6,
    borderRightWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.75)',
  },
  patJacketNeckCutout: {
    position: 'absolute',
    top: -40,
    left: '24%',
    width: 110,
    height: 140,
    transform: [{ rotate: '-20deg' }],
    backgroundColor: 'rgba(17,24,39,0.58)',
    borderRightWidth: 2,
    borderColor: 'rgba(255,255,255,0.65)',
  },
  patJacketFrontOverlap: {
    position: 'absolute',
    top: '36%',
    bottom: 0,
    left: '47%',
    right: 0,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderLeftWidth: 1.8,
    borderColor: 'rgba(17,24,39,0.48)',
  },
  patJacketPickStitch: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 6,
    borderLeftWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.75)',
  },
  patJacketLapelCrease: {
    position: 'absolute',
    top: -10,
    left: '36%',
    width: 2,
    height: '58%',
    backgroundColor: 'rgba(255,255,255,0.68)',
    transform: [{ rotate: '-18deg' }],
  },
  patJacketWeltPocket: {
    position: 'absolute',
    right: '9%',
    bottom: '19%',
    width: '30%',
    height: 20,
    borderWidth: 1.3,
    borderColor: 'rgba(17,24,39,0.48)',
    backgroundColor: 'rgba(0,0,0,0.08)',
    borderRadius: 2,
  },
  patCoatNeckCutout: {
    position: 'absolute',
    top: -36,
    left: '35%',
    width: '30%',
    height: 92,
    borderBottomLeftRadius: 48,
    borderBottomRightRadius: 48,
    backgroundColor: 'rgba(17,24,39,0.58)',
  },
  patCoatDoubleOverlap: {
    position: 'absolute',
    top: '26%',
    bottom: 0,
    left: '27%',
    right: 0,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderLeftWidth: 1.8,
    borderColor: 'rgba(17,24,39,0.48)',
  },
  patCoatWideLapel: {
    position: 'absolute',
    top: 0,
    left: '48%',
    width: 2,
    height: '46%',
    backgroundColor: 'rgba(255,255,255,0.72)',
    transform: [{ rotate: '28deg' }],
  },
  patPantsTopBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '14%',
    backgroundColor: 'rgba(17,24,39,0.68)',
  },
  patPantsWaistband: {
    position: 'absolute',
    top: '14%',
    left: 0,
    right: 0,
    height: '21%',
    borderTopWidth: 2,
    borderBottomWidth: 1.8,
    borderColor: 'rgba(17,24,39,0.52)',
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  patPantsExtendedTab: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    left: '42%',
    width: '23%',
    borderRightWidth: 1.8,
    borderTopRightRadius: 8,
    borderBottomRightRadius: 8,
    borderColor: 'rgba(255,255,255,0.78)',
  },
  patPantsBeltLoop: {
    position: 'absolute',
    top: '12.5%',
    width: 15,
    height: '24.5%',
    borderWidth: 1.4,
    borderColor: 'rgba(17,24,39,0.5)',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 2,
  },
  patPantsFlySeam: {
    position: 'absolute',
    top: '35%',
    bottom: 0,
    left: '46%',
    borderLeftWidth: 1.6,
    borderColor: 'rgba(17,24,39,0.48)',
  },
  patPantsFlyJStitch: {
    position: 'absolute',
    top: '35%',
    left: '46%',
    width: 34,
    height: '45%',
    borderRightWidth: 1.3,
    borderBottomWidth: 1.3,
    borderBottomRightRadius: 26,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.78)',
  },
  patPantsSidePocket: {
    position: 'absolute',
    top: '35%',
    right: '8%',
    width: 2,
    height: '44%',
    backgroundColor: 'rgba(17,24,39,0.42)',
    transform: [{ rotate: '-14deg' }],
  },
  patCardiganVCutout: {
    position: 'absolute',
    top: -42,
    left: '36%',
    width: '28%',
    height: 112,
    transform: [{ rotate: '45deg' }],
    backgroundColor: 'rgba(17,24,39,0.62)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.7)',
  },
  patCardiganPlacket: {
    position: 'absolute',
    top: '25%',
    bottom: 0,
    left: '50%',
    width: 48,
    marginLeft: -24,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderLeftWidth: 1.5,
    borderRightWidth: 1.5,
    borderColor: 'rgba(17,24,39,0.42)',
  },

  floatingTrimAbs: {
    position: 'absolute',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pickTrimPromptPill: {
    position: 'absolute',
    alignSelf: 'center',
    top: '44%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(17,24,39,0.84)',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
  },
  stageTopBarRow: {
    position: 'absolute',
    top: 9,
    left: 9,
    right: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stageTopLeftBadge: {
    flexShrink: 1,
    backgroundColor: 'rgba(17,24,39,0.78)',
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 7,
  },
  stageFabricTagTxt: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  stageExpandBtn: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(17,24,39,0.78)',
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 7,
  },
  stageBottomGuideBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(17,24,39,0.74)',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  cropTogglePill: {
    marginLeft: 8,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 5,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },

  patternChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  patternChipOn: { backgroundColor: '#EA580C', borderColor: '#EA580C' },
  patternChipTxt: { fontSize: 11.5, fontWeight: '700', color: '#4B5563' },

  controlBox: {
    backgroundColor: '#F8F9FA',
    borderRadius: 11,
    padding: 10,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  ctrlLabel: { fontSize: 11.5, fontWeight: '800', color: '#374151' },
  scaleStepBtn: {
    width: 26,
    height: 26,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    justifyContent: 'center',
    alignItems: 'center',
  },
  arrayToggleBtn: {
    marginLeft: 4,
    paddingHorizontal: 8.5,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },
  mmPill: {
    paddingHorizontal: 9.5,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },
  mmPillOn: { backgroundColor: '#111827', borderColor: '#111827' },
  mmPillTxt: { fontSize: 11, fontWeight: '700', color: '#374151' },
  zoomMiniBtn: {
    paddingHorizontal: 8.5,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },

  splitStageRow: { flexDirection: 'row', gap: 8 },
  splitHalfCard: {
    flex: 1,
    backgroundColor: '#F8F9FA',
    borderRadius: 11,
    padding: 8,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  splitHalfThumb: {
    width: '100%',
    height: 186,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#EAECEF',
  },
  splitRoleLbl: { fontSize: 9.5, fontWeight: '800', color: '#EA580C', marginTop: 7 },
  splitCodeTxt: { fontSize: 13.5, fontWeight: '800', color: '#111827', marginTop: 1 },
  splitMetaTxt: { fontSize: 10.5, color: '#6B7280', marginTop: 1 },

  recipeSaveBtn: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  pairCartBtn: {
    backgroundColor: '#111827',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },

  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  tile: {
    width: '48.4%',
    backgroundColor: '#FFFFFF',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#EAECEF',
    overflow: 'hidden',
  },
  thumb: { width: '100%', height: 168, backgroundColor: '#F3F4F6', overflow: 'hidden' },
  badge: {
    position: 'absolute',
    top: 7,
    left: 7,
    backgroundColor: 'rgba(17,24,39,0.78)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgeTxt: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800' },
  comparePinBtn: {
    position: 'absolute',
    top: 7,
    right: 7,
    backgroundColor: 'rgba(17,24,39,0.74)',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 6,
  },
  comparePinTxt: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  editCheckOverlay: {
    position: 'absolute',
    top: 7,
    right: 7,
    backgroundColor: 'rgba(17,24,39,0.55)',
    borderRadius: 14,
  },

  code: { fontSize: 13.5, fontWeight: '800', color: '#111827' },
  removeMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
    paddingHorizontal: 5.5,
    paddingVertical: 2.5,
    borderRadius: 5,
    backgroundColor: '#F3F4F6',
  },
  boardToggleMiniBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 5,
    backgroundColor: '#F3F4F6',
  },
  boardToggleMiniBtnOn: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  comp: { fontSize: 11, color: '#6B7280', marginTop: 3 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 4 },
  price: { fontSize: 11, fontWeight: '800', color: '#111827', flex: 1 },
  actionBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
  },
  actionBtnOn: { backgroundColor: '#111827', borderColor: '#111827' },
  actionTxt: { fontSize: 10.5, fontWeight: '700', color: '#111827' },

  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: '#111827', marginTop: 10 },
  emptyTxt: { fontSize: 12.5, color: '#6B7280', fontWeight: '500', marginTop: 5, textAlign: 'center', lineHeight: 18 },
  goSearchBtn: {
    backgroundColor: '#111827',
    paddingHorizontal: 14,
    paddingVertical: 10.5,
    borderRadius: 9,
  },

  bottomReserveBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 13,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#FED7AA',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  reserveCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EA580C',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
  },

  addModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  addModalDoneBtn: {
    backgroundColor: '#111827',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 9,
  },
  sheetTabRow: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    borderRadius: 9,
    padding: 3,
  },
  sheetTabBtn: { flex: 1, paddingVertical: 7.5, borderRadius: 7, alignItems: 'center' },
  sheetTabBtnOn: { backgroundColor: '#FFFFFF' },
  sheetTabTxt: { fontSize: 12, fontWeight: '600', color: '#6B7280' },
  searchInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 10,
    paddingHorizontal: 11,
    height: 44,
  },
  searchInput: { flex: 1, marginLeft: 7, fontSize: 13.5, color: '#111827', paddingVertical: 0 },
  sugRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  sugThumb: {
    width: 48,
    height: 48,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  addStatusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
});
