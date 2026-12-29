import React, { useState, useContext, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  FlatList,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Dimensions,
  Keyboard,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import FabricMediaGallery, {
  MediaQuickSliderModal,
  useEnrichedFabricMedia,
} from './FabricMediaGallery';
import * as __R from '../utils/responsive';
import { cleanObjArticle } from '../utils/cleanArticle';
import { FastThumb } from '../utils/fastBoot';

let ImagePicker = null;
try {
  ImagePicker = require('expo-image-picker');
} catch (e) {
  ImagePicker = null;
}

let AsyncStorage = null;
try {
  AsyncStorage = require('@react-native-async-storage/async-storage').default;
} catch (e) {
  AsyncStorage = null;
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CARD_W = Math.round(SCREEN_WIDTH * 0.76);
const STAFF_PIN = '1004';

const FIBER_FILTERS = [
  { key: 'ALL', label: '전체' },
  { key: 'AVAILABLE_ONLY', label: '즉시 출고', availOnly: true },
  { key: 'COTTON', label: '코튼·데님', rgx: /cotton|co\s*\d|면|코튼/i },
  { key: 'WOOL', label: '울·모직', rgx: /wool|wo\s*\d|울|tweed|헤링본/i },
  { key: 'NYLON_POLY', label: '나일론·폴리', rgx: /nylon|ny\s*\d|poly|pe\s*\d/i },
  { key: 'LINEN_ECO', label: '리넨·친환경', rgx: /linen|li\s*\d|lyocell|hemp|organic/i },
];

const roundTo10 = (num) => Math.round(num / 10) * 10;

function base64ToUint8Array(base64) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = String(base64 || '')
    .replace(/^data:[^;]+;base64,/, '')
    .replace(/[^A-Za-z0-9+/=]/g, '');
  const bufferLength =
    clean.length * 0.75 - (clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0);
  const bytes = new Uint8Array(Math.max(0, Math.floor(bufferLength)));
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const e1 = chars.indexOf(clean[i]);
    const e2 = chars.indexOf(clean[i + 1]);
    const e3 = chars.indexOf(clean[i + 2]);
    const e4 = chars.indexOf(clean[i + 3]);
    bytes[p++] = (e1 << 2) | (e2 >> 4);
    if (clean[i + 2] !== '=' && p < bytes.length) bytes[p++] = ((e2 & 15) << 4) | (e3 >> 2);
    if (clean[i + 3] !== '=' && p < bytes.length) bytes[p++] = ((e3 & 3) << 6) | (e4 & 63);
  }
  return bytes;
}

const makeClientGroupKey = (r) => {
  const sup = String(r.supplier || 'OBJECT').replace(/\s+/g, '').toUpperCase();
  const art = cleanObjArticle(r.article_number || r.obj_code || '').toUpperCase();
  const col = String(r.color_code || '').trim().replace(/^(C\/)?#/i, '').toUpperCase();
  return `${sup}::${art}::${col}`;
};

const isRollCurrentlyHeld = (r) => {
  if (r?.status !== 'HOLDING') return false;
  if (!r?.hold_until) return true;
  return new Date(r.hold_until).getTime() > Date.now();
};

const formatHoldRemainText = (holdUntil) => {
  if (!holdUntil) return '24시간 내';
  const diffMs = new Date(holdUntil).getTime() - Date.now();
  if (diffMs <= 0) return '곧 해제';
  const hrs = Math.floor(diffMs / (1000 * 60 * 60));
  const mins = Math.max(1, Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60)));
  return hrs >= 1 ? `잔여 ${hrs}시간` : `잔여 ${mins}분`;
};

const getOriginLabel = (supplier = '') => {
  const s = String(supplier).toUpperCase();
  if (/ABRAHAM\s*MOON|HARRIS\s*TWEED/.test(s)) return '영국 수입';
  if (/LA\s*TORRE|LAMINTESS/.test(s)) return '이탈리아 수입';
  if (
    /STYLEM|TAKISADA|SUNWELL|OHARA|VANCET|HOKKOH|COSMO|KUWAMURA|SHIBAYA|DOCOBO|OGAWA|HINODE|UNITEX|MITSUMASA|KAGEYAMA|CHAMBRAY|FINETEX|SEIWA|INAMI|BIAN|SYOUSHIN|ALL\s*BLUE/.test(
      s
    )
  ) {
    return '일본 수입';
  }
  return '쇼룸 보유';
};

const getSwatchVisualTone = (colorCode = '', comp = '', productName = '') => {
  const c = `${colorCode} ${productName}`.toUpperCase();
  const f = String(comp).toUpperCase();
  if (/WHITE|#01|IVORY|CREAM/.test(c)) return { bg: '#F7F5F0', weave: '#EAE5DC', ink: '#44403C', tone: 'WHT' };
  if (/BK|BLACK|#900|SUMI|#89/.test(c)) return { bg: '#27292D', weave: '#383B42', ink: '#F3F4F6', tone: 'BLK' };
  if (/BLUE|INDIGO|ID|#6|NAVY|#770/.test(c)) return { bg: '#2F3E52', weave: '#3F5169', ink: '#F1F5F9', tone: 'NVY' };
  if (/BEIGE|#CM|#5|CAMEL|TAN|KHAKI/.test(c)) return { bg: '#DDD3C2', weave: '#CFC3AE', ink: '#3E382F', tone: 'BEG' };
  if (/WOOL|WO\s*\d|TWEED|헤링본/.test(f + c)) return { bg: '#D6D3CD', weave: '#C5C0B7', ink: '#2F2D2A', tone: 'WOOL' };
  if (/NYLON|NY\s*\d/.test(f)) return { bg: '#E2E8F0', weave: '#CBD5E1', ink: '#1E293B', tone: 'NYLON' };
  return { bg: '#ECEAE5', weave: '#DCD8CF', ink: '#292524', tone: 'SWATCH' };
};

const getSimpleUsageText = (group) => {
  const hay = `${group.comp} ${group.productName} ${group.description}`.toLowerCase();
  const gsm = parseFloat(String(group.weightGsm || '').replace(/[^0-9.]/g, '')) || 0;
  if (/gabardine|tweed|헤링본|wool|wo\s*\d/.test(hay)) return gsm >= 240 ? '코트 · 자켓' : '자켓 · 슬랙스';
  if (/jersey|smooth|knit|interlock/.test(hay)) return '티셔츠 · 이너 탑';
  if (/georgette|crepe|lawn|gauze|vyella|lyocell/.test(hay)) return '블라우스 · 셔츠 · 원피스';
  if (/nylon|ny\s*\d|microfibre|wr\b/.test(hay)) return '점퍼 · 경량 아우터';
  if (/corduroy|hopsack|twill/.test(hay) || gsm >= 250) return '팬츠 · 자켓';
  if (/linen|li\s*\d|hemp/.test(hay)) return '리조트 셔츠 · 서머 셋업';
  if (gsm > 0 && gsm <= 155) return '셔츠 · 블라우스';
  return '샘플 · 메인 소량 생산';
};

export async function lookupSpotRollForScanner(rawScanned) {
  const raw = String(rawScanned || '').trim();
  if (!raw) return null;
  const tokenMatch = raw.toUpperCase().match(/([A-Z]{2,5}-OBJ\d{2,4}|OBJ\d{2,4})/);
  const cleanCode = tokenMatch ? tokenMatch[1] : raw.toUpperCase();

  const { data: spotRows } = await supabase
    .from('deadstock_rolls')
    .select('*')
    .or(`sku_code.ilike.${cleanCode},obj_code.ilike.${cleanCode}`)
    .limit(1);

  const sp = spotRows?.[0];
  if (!sp || sp.status === 'SOLD') return null;

  const held = isRollCurrentlyHeld(sp);
  const remainTxt = held ? formatHoldRemainText(sp.hold_until) : '';
  const discPct = Number(sp.roll_discount_pct || 10);
  const rollPrice = sp.price_krw > 0 ? roundTo10(sp.price_krw * (1 - discPct / 100)) : 0;

  return {
    article: `${cleanObjArticle(sp.article_number)}${sp.color_code ? ` · ${sp.color_code}` : ''}`,
    brand: sp.supplier,
    supplier: held
      ? `${sp.supplier} · [타 업체 홀딩 중 · ${remainTxt}]`
      : `${sp.supplier} · 잔여 ${sp.stock_m}M (${sp.sku_code})`,
    price: rollPrice || sp.price_krw || 0,
    comp: `${sp.comp || sp.product_name || '스팟 원단'}${
      sp.price_krw > 0 ? ` (컷팅 ₩${Number(sp.price_krw).toLocaleString()} / 롤 -${discPct}%)` : ''
    }`,
    weight: sp.weight_gsm ? `${sp.weight_gsm}g/㎡` : '-',
    width: sp.width_cm ? `${sp.width_cm}cm` : '-',
    unit: 'M',
    currency: 'KRW',
    thumb: sp.thumb || null,
    _isSpotArchive: true,
    _spotSku: sp.sku_code,
    _spotHeld: held,
  };
}

export default function DeadstockVaultSection({
  productThumbMap = {},
  externalOpenQuery = '',
  onClearExternalQuery,
}) {
  const ctx = useContext(AppContext) || {};
  const { cart = [], updateCart, translateComp } = ctx;
  const queryClient = useQueryClient();

  const [myUserKey, setMyUserKey] = useState('');
  const [myCompany, setMyCompany] = useState('');

  const [isVaultModalOpen, setVaultModalOpen] = useState(false);
  const [vaultSearch, setVaultSearch] = useState('');
  const [vaultFilter, setVaultFilter] = useState('ALL');
  const [brokenThumbs, setBrokenThumbs] = useState({});
  const [inlineZoomUri, setInlineZoomUri] = useState(null);
  const [sliderGroup, setSliderGroup] = useState(null);

  const [selectedGroup, setSelectedGroup] = useState(null);
  const selectedSpotMedia = useEnrichedFabricMedia(selectedGroup);

  const [orderMode, setOrderMode] = useState('CUT');
  const [cutRollSku, setCutRollSku] = useState('');
  const [cutMetersInput, setCutMetersInput] = useState('10');
  const [checkedRollSkus, setCheckedRollSkus] = useState([]);
  const [requestHold24h, setRequestHold24h] = useState(false);
  const [orderMemo, setOrderMemo] = useState('');
  const [isSubmittingHold, setIsSubmittingHold] = useState(false);

  const [isStaffUnlocked, setStaffUnlocked] = useState(false);
  const [showPinBox, setShowPinBox] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [showPhotoUrlBox, setShowPhotoUrlBox] = useState(false);
  const [photoUrlInput, setPhotoUrlInput] = useState('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const u = data?.session?.user;
        if (u && alive) {
          setMyUserKey(u.id || u.email || '');
          const metaComp =
            u.user_metadata?.company_name ||
            u.user_metadata?.company ||
            u.user_metadata?.full_name ||
            ctx.companyName ||
            ctx.currentUser ||
            (u.email ? u.email.split('@')[0] : '');
          setMyCompany(String(metaComp || '고객사'));
          return;
        }
      } catch (e) {}

      if (AsyncStorage) {
        try {
          let savedKey = await AsyncStorage.getItem('@object_spot_user_key');
          if (!savedKey) {
            savedKey = `dev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            await AsyncStorage.setItem('@object_spot_user_key', savedKey);
          }
          if (alive) {
            setMyUserKey(savedKey);
            setMyCompany(String(ctx.companyName || ctx.currentUser || '고객사'));
          }
        } catch (e) {}
      }
    })();
    return () => {
      alive = false;
    };
  }, [ctx.companyName, ctx.currentUser]);

  const { data: rawRolls = [], isLoading, refetch: refetchRolls } = useQuery({
    queryKey: ['deadstock-rolls'],
    staleTime: 1000 * 60 * 10,
    queryFn: async () => {
      const rpcRes = await supabase.rpc('get_active_deadstock_rolls');
      if (!rpcRes.error && Array.isArray(rpcRes.data)) return rpcRes.data;
      const { data, error } = await supabase
        .from('deadstock_rolls')
        .select('*')
        .not('status', 'in', '("SOLD","HIDDEN")')
        .order('obj_code', { ascending: true })
        .limit(500);
      if (error) return [];
      return data || [];
    },
  });

  const groupedStocks = useMemo(() => {
    const map = new Map();
    rawRolls.forEach((r) => {
      const key = r.group_key || makeClientGroupKey(r);
      if (!map.has(key)) {
        const artUpper = cleanObjArticle(r.article_number || '').toUpperCase();
        map.set(key, {
          groupKey: key,
          leadObjCode: r.obj_code,
          supplier: r.supplier || 'OBJECT',
          originLabel: getOriginLabel(r.supplier),
          productName: r.product_name || '',
          articleNumber: cleanObjArticle(r.article_number || r.obj_code),
          colorCode: r.color_code || '',
          priceKrw: Number(r.price_krw || 0),
          rollDiscountPct: Number(r.roll_discount_pct ?? 10),
          bulkDiscountPct: Number(r.bulk_discount_pct ?? 15),
          minCutM: Number(r.min_cut_m ?? 3),
          comp: r.comp || '',
          weightGsm: r.weight_gsm || '',
          widthCm: r.width_cm || '',
          description: r.description || '',
          thumb: r.thumb || productThumbMap[artUpper] || null,
          detailImages: Array.isArray(r.detail_images) ? r.detail_images : [],
          videoUrl: r.video_url || '',
          totalMeters: 0,
          availMeters: 0,
          waitlistTotal: 0,
          rolls: [],
        });
      }
      const g = map.get(key);
      const m = Number(r.stock_m || 0);
      const held = isRollCurrentlyHeld(r);
      const heldByOther = held && (!myUserKey || r.hold_user_key !== myUserKey);

      g.totalMeters = Number((g.totalMeters + m).toFixed(1));
      if (!heldByOther && m > 0) g.availMeters = Number((g.availMeters + m).toFixed(1));
      g.waitlistTotal += Number(r.waitlist_count || 0);
      if (!g.priceKrw && r.price_krw > 0) g.priceKrw = Number(r.price_krw);
      if (!g.comp && r.comp) g.comp = r.comp;
      if (!g.productName && r.product_name) g.productName = r.product_name;
      if (!g.weightGsm && r.weight_gsm) g.weightGsm = r.weight_gsm;
      if (!g.widthCm && r.width_cm) g.widthCm = r.width_cm;
      if (!g.description && r.description) g.description = r.description;
      if (r.thumb) g.thumb = r.thumb;
      if (!g.detailImages.length && Array.isArray(r.detail_images) && r.detail_images.length) {
        g.detailImages = r.detail_images;
      }
      if (!g.videoUrl && r.video_url) g.videoUrl = r.video_url;

      g.rolls.push({
        ...r,
        _isHeld: held,
        _heldByMe: held && Boolean(myUserKey) && r.hold_user_key === myUserKey,
        _heldByOther: heldByOther,
      });
    });

    return Array.from(map.values())
      .map((g) => {
        const positiveRolls = g.rolls.filter((r) => Number(r.stock_m) > 0);
        const orderableRolls = positiveRolls.filter((r) => !r._heldByOther);
        const otherHeldRolls = positiveRolls.filter((r) => r._heldByOther);
        const myHeldRolls = positiveRolls.filter((r) => r._heldByMe);
        const earliestHoldUntil = otherHeldRolls
          .map((r) => r.hold_until)
          .filter(Boolean)
          .sort()[0];

        return {
          ...g,
          orderableRolls,
          otherHeldRolls,
          myHeldRolls,
          allHeldByOthers: positiveRolls.length > 0 && orderableRolls.length === 0,
          earliestHoldUntil,
        };
      })
      .sort((a, b) => {
        const score = (x) =>
          (x.thumb ? 3 : 0) +
          (!x.allHeldByOthers && x.totalMeters > 0 ? 4 : 1) +
          (x.priceKrw > 0 ? 2 : 0) +
          (x.comp ? 1 : 0);
        return score(b) - score(a) || b.totalMeters - a.totalMeters;
      });
  }, [rawRolls, productThumbMap, myUserKey]);

  useEffect(() => {
    if (!selectedGroup) return;
    const fresh = groupedStocks.find((g) => g.groupKey === selectedGroup.groupKey);
    if (fresh) setSelectedGroup(fresh);
  }, [groupedStocks]);

  useEffect(() => {
    if (!externalOpenQuery || groupedStocks.length === 0) return;
    const q = externalOpenQuery.trim();
    setVaultFilter('ALL');
    setVaultSearch(q);
    setVaultModalOpen(true);

    const exact = groupedStocks.find((g) =>
      g.rolls.some(
        (r) =>
          String(r.obj_code).toUpperCase() === q.toUpperCase() ||
          String(r.sku_code).toUpperCase() === q.toUpperCase()
      )
    );
    if (exact) setTimeout(() => openOrderSheet(exact), 180);
    onClearExternalQuery?.();
  }, [externalOpenQuery, groupedStocks]);

  const filteredVaultGroups = useMemo(() => {
    const q = vaultSearch.trim().toLowerCase();
    const activeRule = FIBER_FILTERS.find((f) => f.key === vaultFilter);

    return groupedStocks.filter((g) => {
      if (activeRule?.availOnly && (g.allHeldByOthers || g.totalMeters <= 0)) return false;
      if (activeRule?.rgx) {
        const hay = `${g.comp} ${g.productName} ${g.description} ${g.articleNumber}`;
        if (!activeRule.rgx.test(hay)) return false;
      }
      if (!q) return true;
      const searchHay = `${g.articleNumber} ${g.supplier} ${g.productName} ${g.colorCode} ${g.comp} ${g.rolls
        .map((r) => `${r.obj_code} ${r.sku_code}`)
        .join(' ')}`.toLowerCase();
      return searchHay.includes(q);
    });
  }, [groupedStocks, vaultSearch, vaultFilter]);

  const openOrderSheet = (group) => {
    Keyboard.dismiss();
    Haptics.selectionAsync();
    const usableRolls = group.orderableRolls?.length ? group.orderableRolls : group.rolls;
    const firstRoll = usableRolls[0];
    const firstStock = Number(firstRoll?.stock_m || 0);

    setSelectedGroup(group);
    setCutRollSku(firstRoll?.sku_code || '');
    setCheckedRollSkus(firstRoll ? [firstRoll.sku_code] : []);
    setOrderMode(firstStock > 0 && firstStock <= 8 ? 'ROLL' : 'CUT');
    setCutMetersInput(
      firstStock > 0
        ? String(Math.min(10, Math.max(group.minCutM || 3, Math.round(firstStock / 2))))
        : '10'
    );
    setRequestHold24h(false);
    setOrderMemo('');
    setShowPinBox(false);
    setShowPhotoUrlBox(false);
  };

  const calcState = useMemo(() => {
    if (!selectedGroup) return null;
    const basePrice = selectedGroup.priceKrw;
    const rollPct = selectedGroup.rollDiscountPct;
    const bulkPct = selectedGroup.bulkDiscountPct;
    const positiveRolls = selectedGroup.rolls.filter((r) => Number(r.stock_m) > 0);
    const validRolls = selectedGroup.orderableRolls || [];
    const hasMultiRolls = validRolls.length >= 2;

    const rollUnitPrice = basePrice > 0 ? roundTo10(basePrice * (1 - rollPct / 100)) : 0;
    const bulkUnitPrice = basePrice > 0 ? roundTo10(basePrice * (1 - bulkPct / 100)) : 0;

    if (selectedGroup.allHeldByOthers) {
      return {
        lockedByOther: true,
        stockPending: false,
        basePrice,
        rollUnitPrice,
        bulkUnitPrice,
        appliedUnitPrice: basePrice,
        totalMeters: selectedGroup.totalMeters,
        totalAmount: 0,
        savedAmount: 0,
        targetSkus: selectedGroup.otherHeldRolls.map((r) => r.sku_code),
      };
    }

    if (positiveRolls.length === 0) {
      return {
        lockedByOther: false,
        stockPending: true,
        basePrice,
        rollUnitPrice,
        bulkUnitPrice,
        appliedUnitPrice: basePrice,
        appliedPct: 0,
        totalMeters: parseFloat(cutMetersInput) || 0,
        totalAmount: 0,
        savedAmount: 0,
        targetSkus: [selectedGroup.rolls[0]?.sku_code].filter(Boolean),
        skuSummary: `${selectedGroup.rolls[0]?.sku_code || selectedGroup.articleNumber} (수량 확인 요청)`,
      };
    }

    const activeCutRoll = validRolls.find((r) => r.sku_code === cutRollSku) || validRolls[0];
    const maxRollM = Number(activeCutRoll?.stock_m || 0);
    const minCutM = Math.min(selectedGroup.minCutM || 3, maxRollM);

    const rawCut = parseFloat(cutMetersInput) || 0;
    const clampedCutM = Number(Math.min(maxRollM, Math.max(0, rawCut)).toFixed(1));
    const cutTotal = basePrice > 0 ? Math.round(clampedCutM * basePrice) : 0;
    const singleRollFullTotal = basePrice > 0 ? Math.round(maxRollM * rollUnitPrice) : 0;

    const isFullRollCheaper =
      orderMode === 'CUT' &&
      basePrice > 0 &&
      clampedCutM < maxRollM &&
      cutTotal >= singleRollFullTotal &&
      singleRollFullTotal > 0;

    if (orderMode === 'CUT') {
      return {
        lockedByOther: false,
        stockPending: false,
        validRolls,
        hasMultiRolls,
        basePrice,
        rollUnitPrice,
        bulkUnitPrice,
        appliedUnitPrice: basePrice,
        appliedPct: 0,
        totalMeters: clampedCutM,
        totalAmount: cutTotal,
        savedAmount: 0,
        activeCutRoll,
        maxRollM,
        minCutM,
        singleRollFullTotal,
        isFullRollCheaper,
        targetSkus: activeCutRoll ? [activeCutRoll.sku_code] : [],
        skuSummary: `${activeCutRoll?.sku_code} (${clampedCutM}M 컷팅)`,
      };
    }

    const chosenRolls =
      orderMode === 'ALL'
        ? validRolls
        : validRolls.filter((r) => checkedRollSkus.includes(r.sku_code));

    const isAllSelected = positiveRolls.length >= 2 && chosenRolls.length === positiveRolls.length;
    const appliedPct = isAllSelected ? bulkPct : rollPct;
    const appliedUnitPrice = isAllSelected ? bulkUnitPrice : rollUnitPrice;

    const totalMeters = Number(
      chosenRolls.reduce((s, r) => s + Number(r.stock_m || 0), 0).toFixed(1)
    );
    const originalAmount = basePrice > 0 ? Math.round(totalMeters * basePrice) : 0;
    const totalAmount = basePrice > 0 ? Math.round(totalMeters * appliedUnitPrice) : 0;

    return {
      lockedByOther: false,
      stockPending: false,
      validRolls,
      hasMultiRolls,
      basePrice,
      rollUnitPrice,
      bulkUnitPrice,
      appliedUnitPrice,
      appliedPct,
      totalMeters,
      totalAmount,
      savedAmount: Math.max(0, originalAmount - totalAmount),
      chosenRolls,
      isAllSelected,
      targetSkus: chosenRolls.map((r) => r.sku_code),
      skuSummary:
        chosenRolls.length <= 2
          ? chosenRolls.map((r) => `${r.sku_code}(${r.stock_m}M)`).join(', ')
          : `${chosenRolls[0]?.sku_code} 외 ${chosenRolls.length - 1}롤 (${totalMeters}M)`,
    };
  }, [selectedGroup, orderMode, cutRollSku, cutMetersInput, checkedRollSkus]);

  if (!isLoading && groupedStocks.length === 0) return null;

  const displayLabel = (g) =>
    g.colorCode ? `${g.articleNumber} · ${g.colorCode}` : g.articleNumber;

  const isGroupInCart = (g) => {
    const label = displayLabel(g).toUpperCase();
    return cart.some((c) => String(c.article || '').toUpperCase() === label);
  };

  const executeRealtimeHoldIfRequested = async (skus) => {
    if (!requestHold24h || !skus?.length) return '';
    try {
      const { data, error } = await supabase.rpc('request_deadstock_hold', {
        p_skus: skus,
        p_company: myCompany || '고객사',
        p_user_key: myUserKey || 'guest',
        p_memo: orderMemo.trim(),
        p_hours: 24,
      });
      if (error) {
        Alert.alert('홀딩 안내', error.message || '홀딩 처리 중 확인이 필요합니다.');
        return ' [24H 홀딩 희망]';
      }
      await queryClient.invalidateQueries({ queryKey: ['deadstock-rolls'] });
      return Number(data?.held_count || 0) > 0 ? ' [24H 홀딩 완료]' : ' [24H 홀딩 요청]';
    } catch {
      return ' [24H 홀딩 요청]';
    }
  };

  const handleJoinWaitlist = async () => {
    if (!selectedGroup || !calcState?.targetSkus?.length) return;
    setIsSubmittingHold(true);
    try {
      await supabase.rpc('request_deadstock_waitlist', {
        p_skus: calcState.targetSkus,
        p_company: myCompany || '고객사',
        p_user_key: myUserKey || 'guest',
        p_memo: orderMemo.trim(),
      });
      await queryClient.invalidateQueries({ queryKey: ['deadstock-rolls'] });

      const firstSku = calcState.targetSkus[0];
      const waitItem = {
        id: `SPOT-WAIT-${firstSku}-${Date.now()}`,
        cartId: `SPOT-WAIT-${firstSku}-${Date.now()}`,
        article: displayLabel(selectedGroup),
        brand: selectedGroup.supplier,
        supplier: selectedGroup.supplier,
        comp: selectedGroup.comp || '',
        weight: selectedGroup.weightGsm ? `${selectedGroup.weightGsm}g/㎡` : '',
        width: selectedGroup.widthCm ? `${selectedGroup.widthCm}cm` : '',
        price: selectedGroup.priceKrw,
        priceNum: selectedGroup.priceKrw,
        currency: 'KRW',
        unit: 'M',
        thumb: selectedGroup.thumb,
        orderType: '스와치',
        estYards: 1,
        project: '기본 보관함',
        itemMemo: `[스팟 예약대기 · ${firstSku}] ${orderMemo.trim()}`.trim(),
        inqPrice: !(selectedGroup.priceKrw > 0),
        inqStock: true,
      };
      updateCart([waitItem, ...cart]);
      setSelectedGroup(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('예약 대기 완료', '홀딩 해제 시 우선 안내드릴 수 있도록 대기 요청을 장바구니에 담았습니다.');
    } finally {
      setIsSubmittingHold(false);
    }
  };

  const handleAddSwatch = async (group) => {
    if (!calcState) return;
    setIsSubmittingHold(true);
    try {
      const targetSkus = calcState.targetSkus?.length
        ? calcState.targetSkus
        : [group.rolls[0]?.sku_code].filter(Boolean);
      const holdNote = await executeRealtimeHoldIfRequested(targetSkus);
      const firstSku = targetSkus[0] || group.articleNumber;

      const newItem = {
        id: `SPOT-SW-${firstSku}-${Date.now()}`,
        cartId: `SPOT-SW-${firstSku}-${Date.now()}`,
        article: displayLabel(group),
        brand: group.supplier,
        supplier: group.supplier,
        comp: group.comp || '',
        weight: group.weightGsm ? `${group.weightGsm}g/㎡` : '',
        width: group.widthCm ? `${group.widthCm}cm` : '',
        price: group.priceKrw,
        priceNum: group.priceKrw,
        currency: 'KRW',
        unit: 'M',
        thumb: group.thumb,
        orderType: '스와치',
        estYards: 1,
        project: '기본 보관함',
        itemMemo: `[스팟원단 스와치 · ${firstSku}]${holdNote} ${orderMemo.trim()}`.trim(),
        inqPrice: !(group.priceKrw > 0),
        inqStock: true,
      };
      updateCart([newItem, ...cart]);
      setSelectedGroup(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('스와치 담기 완료', '장바구니에 스와치 신청을 담았습니다.');
    } finally {
      setIsSubmittingHold(false);
    }
  };

  const handleConfirmOrder = async () => {
    if (!selectedGroup || !calcState) return;

    if (!calcState.stockPending) {
      if (orderMode === 'CUT' && calcState.totalMeters < calcState.minCutM) {
        Alert.alert('수량 안내', `최소 컷팅 주문 수량은 ${calcState.minCutM}M입니다.`);
        return;
      }
      if (orderMode !== 'CUT' && (!calcState.chosenRolls || calcState.chosenRolls.length === 0)) {
        Alert.alert('롤 선택', '주문할 롤을 1개 이상 선택해 주세요.');
        return;
      }
    }

    setIsSubmittingHold(true);
    try {
      const holdNote = await executeRealtimeHoldIfRequested(calcState.targetSkus);
      const modeTag = calcState.stockPending
        ? '수량확인'
        : orderMode === 'CUT'
        ? '컷팅'
        : calcState.isAllSelected
        ? `전체물량(-${calcState.appliedPct}%)`
        : `롤단위(-${calcState.appliedPct}%)`;

      const memoParts = [
        `[스팟원단 ${modeTag}]`,
        calcState.skuSummary,
        holdNote.trim(),
        orderMemo.trim(),
      ].filter(Boolean);

      const qty = Math.max(1, calcState.totalMeters || 1);

      const newItem = {
        id: `SPOT-${selectedGroup.groupKey}-${Date.now()}`,
        cartId: `SPOT-${selectedGroup.groupKey}-${Date.now()}`,
        article: displayLabel(selectedGroup),
        brand: selectedGroup.supplier,
        supplier: selectedGroup.supplier,
        comp: selectedGroup.comp || '',
        weight: selectedGroup.weightGsm ? `${String(selectedGroup.weightGsm).trim()}g/㎡` : '',
        width: selectedGroup.widthCm ? `${selectedGroup.widthCm}cm` : '',
        price: calcState.appliedUnitPrice,
        priceNum: calcState.appliedUnitPrice,
        priceStr:
          calcState.appliedUnitPrice > 0
            ? `KRW ${calcState.appliedUnitPrice.toLocaleString()} / M`
            : '단가 문의',
        currency: 'KRW',
        unit: 'M',
        thumb: selectedGroup.thumb,
        orderType: qty >= 20 ? '메인' : '샘플',
        estYards: qty,
        project: '기본 보관함',
        itemMemo: memoParts.join(' · '),
        inqPrice: !(calcState.appliedUnitPrice > 0),
        inqStock: true,
      };

      updateCart([newItem, ...cart]);
      setSelectedGroup(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('장바구니 담기 완료', `${displayLabel(selectedGroup)} (${qty}M) 건을 장바구니에 담았습니다.`);
    } finally {
      setIsSubmittingHold(false);
    }
  };

  const handleStaffPickPhoto = async (useCamera = true) => {
    if (!selectedGroup) return;
    if (!ImagePicker) {
      setShowPhotoUrlBox(true);
      return;
    }

    try {
      const perm = useCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('권한 필요', '카메라·앨범 권한을 허용해 주세요.');
        return;
      }

      const result = useCamera
        ? await ImagePicker.launchCameraAsync({ allowsEditing: true, aspect: [4, 5], quality: 0.65, base64: true })
        : await ImagePicker.launchImageLibraryAsync({ allowsEditing: true, aspect: [4, 5], quality: 0.65, base64: true });

      if (result.canceled || !result.assets?.[0]?.base64) return;

      setIsUploadingPhoto(true);
      const asset = result.assets[0];
      const filePath = `rolls/${selectedGroup.leadObjCode}-${Date.now()}.jpg`;
      const bytes = base64ToUint8Array(asset.base64);

      let finalPhotoUrl = '';
      const upRes = await supabase.storage
        .from('deadstock-photos')
        .upload(filePath, bytes.buffer, { contentType: 'image/jpeg', upsert: true });

      if (!upRes.error) {
        const pub = supabase.storage.from('deadstock-photos').getPublicUrl(filePath);
        finalPhotoUrl = pub?.data?.publicUrl || '';
      } else {
        finalPhotoUrl = `data:image/jpeg;base64,${asset.base64}`;
      }

      const { error: rpcErr } = await supabase.rpc('manage_deadstock_admin', {
        p_pin: STAFF_PIN,
        p_action: 'SET_PHOTO',
        p_group_key: selectedGroup.groupKey,
        p_skus: selectedGroup.rolls.map((r) => r.sku_code),
        p_thumb: finalPhotoUrl,
      });
      if (rpcErr) throw rpcErr;

      await queryClient.invalidateQueries({ queryKey: ['deadstock-rolls'] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('사진 등록 완료', '실물 사진이 반영되었습니다.');
    } catch (err) {
      Alert.alert('업로드 오류', err?.message || '사진 저장 중 문제가 발생했습니다.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleStaffSavePhotoUrl = async () => {
    if (!selectedGroup || !photoUrlInput.trim()) return;
    let url = photoUrlInput.trim();
    const dMatch = url.match(/\/file\/d\/([a-zA-Z0-9_-]{15,})/);
    if (dMatch?.[1]) url = `https://drive.google.com/thumbnail?id=${dMatch[1]}&sz=w1000`;

    setIsUploadingPhoto(true);
    try {
      const { error } = await supabase.rpc('manage_deadstock_admin', {
        p_pin: STAFF_PIN,
        p_action: 'SET_PHOTO',
        p_group_key: selectedGroup.groupKey,
        p_skus: selectedGroup.rolls.map((r) => r.sku_code),
        p_thumb: url,
      });
      if (error) throw error;
      setShowPhotoUrlBox(false);
      setPhotoUrlInput('');
      await queryClient.invalidateQueries({ queryKey: ['deadstock-rolls'] });
      Alert.alert('완료', '사진 링크가 반영되었습니다.');
    } catch (e) {
      Alert.alert('오류', e?.message || '저장 실패');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleStaffAdminAction = (actionType) => {
    if (!selectedGroup) return;
    const targetSkus =
      actionType === 'RELEASE'
        ? selectedGroup.rolls.filter((r) => r._isHeld).map((r) => r.sku_code)
        : calcState?.targetSkus?.length
        ? calcState.targetSkus
        : selectedGroup.rolls.map((r) => r.sku_code);

    if (!targetSkus.length) return Alert.alert('안내', '대상 롤이 없습니다.');

    Alert.alert(
      actionType === 'RELEASE' ? '홀딩 해제' : '판매 완료(SOLD)',
      `${targetSkus.join(', ')} 롤을 처리하시겠습니까?`,
      [
        { text: '취소', style: 'cancel' },
        {
          text: '확인',
          style: actionType === 'MARK_SOLD' ? 'destructive' : 'default',
          onPress: async () => {
            const { error } = await supabase.rpc('manage_deadstock_admin', {
              p_pin: STAFF_PIN,
              p_action: actionType,
              p_group_key: selectedGroup.groupKey,
              p_skus: targetSkus,
            });
            if (error) return Alert.alert('오류', error.message);
            await queryClient.invalidateQueries({ queryKey: ['deadstock-rolls'] });
            if (actionType === 'MARK_SOLD') setSelectedGroup(null);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          },
        },
      ]
    );
  };

  const renderSwatchThumb = (g) => {
    const tone = getSwatchVisualTone(g.colorCode, g.comp, g.productName);
    const hasValidImg = g.thumb && !brokenThumbs[g.thumb];

    return (
      <TouchableOpacity
        activeOpacity={0.88}
        style={st.thumbCardWrap}
        onPress={() => {
          Haptics.selectionAsync();
          setSliderGroup(g);
        }}
      >
        <View style={[st.thumbBody, { backgroundColor: tone.bg }]}>
          {hasValidImg ? (
            <FastThumb uri={g.thumb} style={{ width: "100%", height: "100%" }} contentFit="cover" onBrokenOriginal={() => setBrokenThumbs((p) => ({ ...p, [g.thumb]: true }))} />
          ) : (
            <View style={st.weaveCanvas}>
              <View style={[st.weaveLineH, { backgroundColor: tone.weave, top: '32%' }]} />
              <View style={[st.weaveLineH, { backgroundColor: tone.weave, top: '66%' }]} />
              <View style={[st.weaveLineV, { backgroundColor: tone.weave, left: '34%' }]} />
              <View style={[st.weaveLineV, { backgroundColor: tone.weave, left: '68%' }]} />
              <Text numberOfLines={1} style={[st.weaveToneLabel, { color: tone.ink }]}>
                {g.colorCode || tone.tone}
              </Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  const renderStatusPill = (g) => {
    if (g.allHeldByOthers) {
      return (
        <View style={st.heldOtherPill}>
          <Text style={st.heldOtherPillTxt}>
            홀딩 중 · {formatHoldRemainText(g.earliestHoldUntil)}
          </Text>
        </View>
      );
    }
    if (g.myHeldRolls?.length > 0) {
      return (
        <View style={st.heldMinePill}>
          <Text style={st.heldMinePillTxt}>내 24H 홀딩 ({g.myHeldRolls.length}롤)</Text>
        </View>
      );
    }
    return (
      <View style={st.stockBadge}>
        <Text style={st.stockBadgeTxt}>
          {g.totalMeters > 0
            ? `잔여 ${g.totalMeters}M${g.rolls.length > 1 ? ` · ${g.rolls.length}롤` : ''}`
            : '수량 확인 중'}
        </Text>
      </View>
    );
  };

  const renderGroupCard = (g, isHorizontal = true) => {
    const compText = g.comp
      ? translateComp
        ? translateComp(g.comp)
        : g.comp
      : g.productName || '스와치 확인 가능';
    const specParts = [
      compText,
      g.weightGsm ? `${g.weightGsm}g/㎡` : '',
      g.widthCm ? `폭 ${g.widthCm}cm` : '',
    ].filter(Boolean);
    const inCart = isGroupInCart(g);

    return (
      <TouchableOpacity
        key={g.groupKey}
        activeOpacity={0.88}
        style={[
          st.spotCard,
          g.allHeldByOthers && { borderColor: '#FCD34D' },
          isHorizontal ? { width: CARD_W } : { marginBottom: 10 },
        ]}
        onPress={() => openOrderSheet(g)}
      >
        <View style={st.rowBetween}>
          <Text numberOfLines={1} style={st.supplierLineTxt}>
            {g.supplier} · {g.originLabel}
          </Text>
          {renderStatusPill(g)}
        </View>

        <View style={{ flexDirection: 'row', marginTop: 10, gap: 11, alignItems: 'center' }}>
          {renderSwatchThumb(g)}

          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={st.articleTitle}>
              {displayLabel(g)}
            </Text>
            <Text numberOfLines={1} style={st.compLine}>
              {specParts.join(' · ')}
            </Text>
            <Text numberOfLines={1} style={st.usageLineTxt}>
              권장 용도: {getSimpleUsageText(g)}
            </Text>
          </View>
        </View>

        <View style={st.priceFooter}>
          {g.priceKrw > 0 ? (
            <View style={{ flex: 1 }}>
              <Text style={st.mainPriceTxt}>₩{g.priceKrw.toLocaleString()} / M</Text>
              <Text style={st.discountHintTxt}>
                {g.allHeldByOthers
                  ? `해제 시 알림 가능${g.waitlistTotal > 0 ? ` (대기 ${g.waitlistTotal})` : ''}`
                  : `롤 구매 -${g.rollDiscountPct}%${g.rolls.length >= 2 ? ` · 전량 -${g.bulkDiscountPct}%` : ''}`}
              </Text>
            </View>
          ) : (
            <View style={{ flex: 1 }}>
              <Text style={st.mainPriceTxt}>단가 문의</Text>
              <Text style={st.subHintTxt}>스와치 · 소량 컷팅 가능</Text>
            </View>
          )}

          <TouchableOpacity
            activeOpacity={0.82}
            style={[
              st.selectActionBtn,
              g.allHeldByOthers && st.waitlistCardBtn,
              inCart && st.selectActionBtnDone,
            ]}
            onPress={() => openOrderSheet(g)}
          >
            <Text
              style={[
                st.selectActionBtnTxt,
                g.allHeldByOthers && { color: '#92400E' },
                inCart && { color: '#FFFFFF' },
              ]}
            >
              {inCart ? '담김 ✓' : g.allHeldByOthers ? '예약 대기' : '수량 선택'}
            </Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  const renderInlinePhotoZoom = () => {
    if (!inlineZoomUri) return null;
    return (
      <View style={[StyleSheet.absoluteFillObject, st.zoomOverlay]}>
        <SafeAreaView style={{ flex: 1 }}>
          <View style={[st.rowBetween, { paddingHorizontal: 16, paddingVertical: 12 }]}>
            <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '700' }}>
              원단 조직 확대 (두 손가락으로 확대)
            </Text>
            <TouchableOpacity onPress={() => setInlineZoomUri(null)} style={{ padding: 4 }}>
              <Ionicons name="close" size={26} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center' }}
            maximumZoomScale={4}
            minimumZoomScale={1}
            centerContent
          >
            <Image
              source={{ uri: inlineZoomUri }}
              style={{ width: SCREEN_WIDTH, height: SCREEN_WIDTH * 1.15 }}
              contentFit="contain"
            />
          </ScrollView>
        </SafeAreaView>
      </View>
    );
  };

  const renderOrderSheetContent = () => {
    if (!selectedGroup || !calcState) return null;
    const hasValidPhoto = selectedGroup.thumb && !brokenThumbs[selectedGroup.thumb];

    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={st.overlayBackdrop}
      >
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setSelectedGroup(null)} />
        <View style={st.sheetWrap}>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={st.rowBetween}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#EA580C' }}>
                  {selectedGroup.supplier} ({selectedGroup.originLabel}) ·{' '}
                  {calcState.lockedByOther
                    ? `홀딩 중 (${formatHoldRemainText(selectedGroup.earliestHoldUntil)})`
                    : '쇼룸 보유'}
                </Text>
                <Text style={st.sheetArticleTitle}>{displayLabel(selectedGroup)}</Text>
              </View>

              <TouchableOpacity
                onPress={() => {
                  if (isStaffUnlocked) setStaffUnlocked(false);
                  else setShowPinBox(!showPinBox);
                }}
                style={st.staffIconBtn}
              >
                <Ionicons
                  name={isStaffUnlocked ? 'camera' : 'camera-outline'}
                  size={17}
                  color={isStaffUnlocked ? '#EA580C' : '#9CA3AF'}
                />
              </TouchableOpacity>

              <TouchableOpacity onPress={() => setSelectedGroup(null)} style={{ padding: 4, marginLeft: 4 }}>
                <Ionicons name="close" size={24} color="#111827" />
              </TouchableOpacity>
            </View>

            {showPinBox && !isStaffUnlocked && (
              <View style={st.staffPinBar}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#374151' }}>매니저 PIN</Text>
                <TextInput
                  style={st.staffPinInput}
                  placeholder="PIN 입력"
                  placeholderTextColor="#9CA3AF"
                  secureTextEntry
                  keyboardType="number-pad"
                  value={pinInput}
                  onChangeText={setPinInput}
                />
                <TouchableOpacity
                  style={st.staffPinConfirmBtn}
                  onPress={() => {
                    if (pinInput.trim() === STAFF_PIN) {
                      setStaffUnlocked(true);
                      setShowPinBox(false);
                      setPinInput('');
                      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    } else {
                      Alert.alert('PIN 오류', '매니저 PIN 번호를 확인해 주세요.');
                    }
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '700' }}>열기</Text>
                </TouchableOpacity>
              </View>
            )}

            {isStaffUnlocked && (
              <View style={st.staffToolbar}>
                <View style={st.rowBetween}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#9A3412' }}>쇼룸 매니저 관리</Text>
                  {isUploadingPhoto && <ActivityIndicator size="small" color="#EA580C" />}
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 7 }}>
                  <TouchableOpacity style={st.staffActionChip} disabled={isUploadingPhoto} onPress={() => handleStaffPickPhoto(true)}>
                    <Ionicons name="camera" size={13} color="#FFFFFF" />
                    <Text style={st.staffActionChipTxt}>현장 촬영</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={st.staffActionChip} disabled={isUploadingPhoto} onPress={() => handleStaffPickPhoto(false)}>
                    <Ionicons name="images" size={13} color="#FFFFFF" />
                    <Text style={st.staffActionChipTxt}>앨범 선택</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[st.staffActionChip, { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D1D5DB' }]}
                    onPress={() => setShowPhotoUrlBox(!showPhotoUrlBox)}
                  >
                    <Text style={[st.staffActionChipTxt, { color: '#374151' }]}>링크 입력</Text>
                  </TouchableOpacity>
                  {selectedGroup.rolls.some((r) => r._isHeld) && (
                    <TouchableOpacity style={[st.staffActionChip, { backgroundColor: '#059669' }]} onPress={() => handleStaffAdminAction('RELEASE')}>
                      <Text style={st.staffActionChipTxt}>홀딩 해제</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity style={[st.staffActionChip, { backgroundColor: '#DC2626' }]} onPress={() => handleStaffAdminAction('MARK_SOLD')}>
                    <Text style={st.staffActionChipTxt}>판매완료</Text>
                  </TouchableOpacity>
                </ScrollView>

                {showPhotoUrlBox && (
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
                    <TextInput
                      style={[st.memoInput, { flex: 1, marginTop: 0, height: 34 }]}
                      placeholder="드라이브 공유 링크 또는 이미지 URL"
                      placeholderTextColor="#9CA3AF"
                      value={photoUrlInput}
                      onChangeText={setPhotoUrlInput}
                      autoCapitalize="none"
                    />
                    <TouchableOpacity style={st.staffPinConfirmBtn} onPress={handleStaffSavePhotoUrl}>
                      <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '700' }}>저장</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}

            {(hasValidPhoto || selectedSpotMedia.detailImages?.length > 0 || selectedSpotMedia.videoUrl) && (
              <FabricMediaGallery
                thumb={selectedSpotMedia.thumb || selectedGroup.thumb}
                detailImages={selectedSpotMedia.detailImages}
                videoUrl={selectedSpotMedia.videoUrl}
                height={236}
                onPressZoom={(uri) => setInlineZoomUri(uri)}
              />
            )}

            <View style={st.specInfoBox}>
              <View style={st.specInfoRow}>
                <Text style={st.specInfoKey}>관리번호</Text>
                <Text style={st.specInfoVal}>{selectedGroup.leadObjCode}</Text>
              </View>
              <View style={st.specInfoRow}>
                <Text style={st.specInfoKey}>혼용률</Text>
                <Text style={st.specInfoVal}>
                  {selectedGroup.comp
                    ? translateComp
                      ? translateComp(selectedGroup.comp)
                      : selectedGroup.comp
                    : selectedGroup.productName || '실물 스와치 확인'}
                </Text>
              </View>
              {(selectedGroup.weightGsm || selectedGroup.widthCm || selectedGroup.totalMeters > 0) ? (
                <View style={st.specInfoRow}>
                  <Text style={st.specInfoKey}>규격 · 재고</Text>
                  <Text style={st.specInfoVal}>
                    {[
                      selectedGroup.weightGsm ? `${selectedGroup.weightGsm}g/㎡` : '',
                      selectedGroup.widthCm ? `폭 ${selectedGroup.widthCm}cm` : '',
                      selectedGroup.totalMeters > 0 ? `총 ${selectedGroup.totalMeters}M` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
              ) : null}
              <View style={st.specInfoRow}>
                <Text style={st.specInfoKey}>권장 용도</Text>
                <Text style={st.specInfoVal}>{getSimpleUsageText(selectedGroup)}</Text>
              </View>
            </View>

{selectedGroup.description ? (
              <Text style={st.descBoxTxt}>{selectedGroup.description}</Text>
            ) : null}

            {calcState.lockedByOther ? (
              <View style={st.lockedNoticeBox}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="time-outline" size={16} color="#B45309" />
                  <Text style={st.lockedNoticeTitle}>
                    타 업체 24시간 홀딩 중 ({formatHoldRemainText(selectedGroup.earliestHoldUntil)})
                  </Text>
                </View>
                <Text style={st.lockedNoticeDesc}>
                  홀딩이 해제될 때 우선 안내를 받으실 수 있도록 예약 대기를 남겨두실 수 있습니다.
                </Text>
                <TextInput
                  style={st.memoInput}
                  placeholder="희망 수량 · 요청 메모 (선택)"
                  placeholderTextColor="#9CA3AF"
                  value={orderMemo}
                  onChangeText={setOrderMemo}
                />
                <TouchableOpacity
                  style={st.waitlistSubmitBtn}
                  disabled={isSubmittingHold}
                  onPress={handleJoinWaitlist}
                >
                  <Text style={st.waitlistSubmitBtnTxt}>
                    {isSubmittingHold ? '처리 중...' : '홀딩 해제 알림 · 예약 대기 담기'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : calcState.stockPending ? (
              <View style={st.orderSectionBox}>
                <Text style={st.sectionLabel}>희망 수량 입력 (쇼룸 실측 후 안내)</Text>
                <View style={st.cutInputRow}>
                  <TextInput
                    style={st.cutMeterInput}
                    keyboardType="decimal-pad"
                    value={cutMetersInput}
                    onChangeText={setCutMetersInput}
                  />
                  <Text style={st.cutUnitTxt}>M 희망</Text>
                </View>
                <TextInput
                  style={st.memoInput}
                  placeholder="용도 · 요청 메모 (선택)"
                  placeholderTextColor="#9CA3AF"
                  value={orderMemo}
                  onChangeText={setOrderMemo}
                />
                <View style={st.sheetActionRow}>
                  <TouchableOpacity
                    style={st.subSwatchBtn}
                    disabled={isSubmittingHold}
                    onPress={() => handleAddSwatch(selectedGroup)}
                  >
                    <Text style={st.subSwatchBtnTxt}>스와치 담기</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={st.primaryOrderBtn}
                    disabled={isSubmittingHold}
                    onPress={handleConfirmOrder}
                  >
                    <Text style={st.primaryOrderBtnTxt}>수량 확인 · 주문 담기</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={st.orderSectionBox}>
                <Text style={st.sectionLabel}>주문 방식 선택</Text>
                <View style={st.modeSwitchRow}>
                  <TouchableOpacity
                    style={[st.modeSwitchBtn, orderMode === 'CUT' && st.modeSwitchBtnOn]}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setOrderMode('CUT');
                    }}
                  >
                    <Text style={[st.modeSwitchTitle, orderMode === 'CUT' && { color: '#FFFFFF' }]}>
                      소량 컷팅
                    </Text>
                    <Text style={[st.modeSwitchSub, orderMode === 'CUT' && { color: '#D1D5DB' }]}>
                      {calcState.basePrice > 0
                        ? `₩${calcState.basePrice.toLocaleString()}/M`
                        : '필요 수량 재단'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[st.modeSwitchBtn, orderMode === 'ROLL' && st.modeSwitchBtnOn]}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setOrderMode('ROLL');
                      if (checkedRollSkus.length === 0 && calcState.validRolls[0]) {
                        setCheckedRollSkus([calcState.validRolls[0].sku_code]);
                      }
                    }}
                  >
                    <Text style={[st.modeSwitchTitle, orderMode === 'ROLL' && { color: '#FFFFFF' }]}>
                      롤 단위 (-{selectedGroup.rollDiscountPct}%)
                    </Text>
                    <Text style={[st.modeSwitchSub, orderMode === 'ROLL' && { color: '#FDBA74' }]}>
                      {calcState.rollUnitPrice > 0
                        ? `₩${calcState.rollUnitPrice.toLocaleString()}/M`
                        : '완절 할인'}
                    </Text>
                  </TouchableOpacity>

                  {calcState.hasMultiRolls && (
                    <TouchableOpacity
                      style={[st.modeSwitchBtn, orderMode === 'ALL' && st.modeSwitchBtnOn]}
                      onPress={() => {
                        Haptics.selectionAsync();
                        setOrderMode('ALL');
                        setCheckedRollSkus(calcState.validRolls.map((r) => r.sku_code));
                      }}
                    >
                      <Text style={[st.modeSwitchTitle, orderMode === 'ALL' && { color: '#FFFFFF' }]}>
                        전량 (-{selectedGroup.bulkDiscountPct}%)
                      </Text>
                      <Text style={[st.modeSwitchSub, orderMode === 'ALL' && { color: '#FDBA74' }]}>
                        {calcState.bulkUnitPrice > 0
                          ? `₩${calcState.bulkUnitPrice.toLocaleString()}/M`
                          : '전체 롤 일괄'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                {orderMode === 'CUT' ? (
                  <View style={{ marginTop: 12 }}>
                    {calcState.validRolls.length > 1 && (
                      <View style={{ marginBottom: 10 }}>
                        <Text style={st.subFieldLabel}>재단할 롤 선택</Text>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={{ gap: 6 }}
                        >
                          {calcState.validRolls.map((r) => {
                            const active = calcState.activeCutRoll?.sku_code === r.sku_code;
                            return (
                              <TouchableOpacity
                                key={r.sku_code}
                                style={[st.rollPickChip, active && st.rollPickChipOn]}
                                onPress={() => {
                                  Haptics.selectionAsync();
                                  setCutRollSku(r.sku_code);
                                }}
                              >
                                <Text style={[st.rollPickChipTxt, active && { color: '#FFFFFF' }]}>
                                  {r.sku_code} ({r.stock_m}M)
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      </View>
                    )}

                    <View style={st.rowBetween}>
                      <Text style={st.subFieldLabel}>컷팅 수량 입력</Text>
                      <Text style={st.rangeHintTxt}>
                        최소 {calcState.minCutM}M ~ 최대 {calcState.maxRollM}M
                      </Text>
                    </View>

                    <View style={st.presetRow}>
                      {[3, 5, 10, 15]
                        .filter((n) => n >= calcState.minCutM && n <= calcState.maxRollM)
                        .map((n) => {
                          const on = Number(cutMetersInput) === n;
                          return (
                            <TouchableOpacity
                              key={n}
                              style={[st.presetPill, on && st.presetPillOn]}
                              onPress={() => {
                                Haptics.selectionAsync();
                                setCutMetersInput(String(n));
                              }}
                            >
                              <Text style={[st.presetPillTxt, on && { color: '#FFFFFF' }]}>
                                {n}M
                              </Text>
                            </TouchableOpacity>
                          );
                        })}

                      <View style={st.cutInputRow}>
                        <TextInput
                          style={st.cutMeterInput}
                          keyboardType="decimal-pad"
                          value={cutMetersInput}
                          onChangeText={setCutMetersInput}
                        />
                        <Text style={st.cutUnitTxt}>M</Text>
                      </View>
                    </View>

                    {calcState.isFullRollCheaper && (
                      <TouchableOpacity
                        style={st.cheaperTipBanner}
                        onPress={() => {
                          Haptics.selectionAsync();
                          setOrderMode('ROLL');
                          if (calcState.activeCutRoll) {
                            setCheckedRollSkus([calcState.activeCutRoll.sku_code]);
                          }
                        }}
                      >
                        <Ionicons name="pricetag" size={14} color="#EA580C" />
                        <Text style={st.cheaperTipTxt}>
                          롤 할인(-{selectedGroup.rollDiscountPct}%) 적용 시 {calcState.maxRollM}M 전체가 ₩
                          {calcState.singleRollFullTotal.toLocaleString()}으로 더 유리합니다 · 롤 구매로 전환 ›
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : (
                  <View style={{ marginTop: 12, gap: 6 }}>
                    <Text style={st.subFieldLabel}>출고할 롤 선택</Text>
                    {calcState.validRolls.map((r) => {
                      const checked =
                        orderMode === 'ALL' || checkedRollSkus.includes(r.sku_code);
                      return (
                        <TouchableOpacity
                          key={r.sku_code}
                          activeOpacity={0.85}
                          style={[st.rollCheckRow, checked && st.rollCheckRowOn]}
                          onPress={() => {
                            Haptics.selectionAsync();
                            if (orderMode === 'ALL') {
                              setOrderMode('ROLL');
                              setCheckedRollSkus([r.sku_code]);
                              return;
                            }
                            setCheckedRollSkus((prev) =>
                              prev.includes(r.sku_code)
                                ? prev.filter((k) => k !== r.sku_code)
                                : [...prev, r.sku_code]
                            );
                          }}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <Ionicons
                              name={checked ? 'checkbox' : 'square-outline'}
                              size={19}
                              color={checked ? '#111827' : '#9CA3AF'}
                            />
                            <Text style={st.rollCheckCode}>{r.sku_code}</Text>
                            {r._heldByMe && (
                              <View style={st.heldMinePill}>
                                <Text style={st.heldMinePillTxt}>내 홀딩</Text>
                              </View>
                            )}
                          </View>
                          <Text style={st.rollCheckMeter}>{r.stock_m} M</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                <TouchableOpacity
                  activeOpacity={0.85}
                  style={[st.holdToggleRow, requestHold24h && st.holdToggleRowOn]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setRequestHold24h(!requestHold24h);
                  }}
                >
                  <Ionicons
                    name={requestHold24h ? 'checkbox' : 'square-outline'}
                    size={19}
                    color={requestHold24h ? '#EA580C' : '#9CA3AF'}
                  />
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={st.holdToggleTitle}>24시간 재고 홀딩 함께 요청</Text>
                    <Text style={st.holdToggleSub}>
                      내부 확인 동안 다른 업체에서 출고되지 않도록 임시 선점합니다
                    </Text>
                  </View>
                </TouchableOpacity>

                <TextInput
                  style={st.memoInput}
                  placeholder="배송지 · 출고 요청 메모 (선택)"
                  placeholderTextColor="#9CA3AF"
                  value={orderMemo}
                  onChangeText={setOrderMemo}
                />

                <View style={st.totalSummaryBox}>
                  <View>
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#6B7280' }}>
                      선택 수량 {calcState.totalMeters}M
                      {calcState.appliedPct > 0 ? ` (-${calcState.appliedPct}% 적용)` : ''}
                    </Text>
                    {calcState.savedAmount > 0 && (
                      <Text style={st.savedPillTxt}>
                        기본가 대비 ₩{calcState.savedAmount.toLocaleString()} 절감
                      </Text>
                    )}
                  </View>
                  <Text style={st.totalPriceVal}>
                    {calcState.totalAmount > 0
                      ? `₩${calcState.totalAmount.toLocaleString()}`
                      : '단가 문의'}
                  </Text>
                </View>

                <View style={st.sheetActionRow}>
                  <TouchableOpacity
                    style={st.subSwatchBtn}
                    disabled={isSubmittingHold}
                    onPress={() => handleAddSwatch(selectedGroup)}
                  >
                    <Text style={st.subSwatchBtnTxt}>스와치 담기</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={st.primaryOrderBtn}
                    disabled={isSubmittingHold}
                    onPress={handleConfirmOrder}
                  >
                    <Text style={st.primaryOrderBtnTxt}>
                      {isSubmittingHold
                        ? '처리 중...'
                        : `${calcState.totalMeters}M 장바구니 담기`}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </ScrollView>

          {renderInlinePhotoZoom()}
        </View>
      </KeyboardAvoidingView>
    );
  };

  const homePreviewGroups = groupedStocks
    .filter((g) => {
      const rule = FIBER_FILTERS.find((f) => f.key === vaultFilter);
      if (rule?.availOnly && (g.allHeldByOthers || g.totalMeters <= 0)) return false;
      if (rule?.rgx) {
        const hay = `${g.comp} ${g.productName} ${g.description} ${g.articleNumber}`;
        if (!rule.rgx.test(hay)) return false;
      }
      return true;
    })
    .slice(0, 14);

  return (
    <View style={st.vaultBandWrap}>
      <View style={st.bandHeaderRow}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <Text style={st.bandEyebrow}>즉시 출고 · 소량 컷팅</Text>
          <Text style={st.bandTitle}>쇼룸 보유 스팟 원단</Text>
          <Text style={st.bandSubDesc}>
            서울 쇼룸 보유분으로 MOQ 없이 필요한 수량만 바로 출고합니다
          </Text>
        </View>
        <TouchableOpacity
          style={st.viewAllBtn}
          onPress={() => {
            Haptics.selectionAsync();
            setVaultModalOpen(true);
          }}
        >
          <Text style={st.viewAllBtnTxt}>전체 {groupedStocks.length}종 ›</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 6, marginBottom: 10 }}
      >
        {FIBER_FILTERS.map((f) => {
          const on = vaultFilter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              style={[st.filterChip, on && st.filterChipOn]}
              onPress={() => {
                Haptics.selectionAsync();
                setVaultFilter(f.key);
              }}
            >
              <Text style={[st.filterChipTxt, on && { color: '#FFFFFF' }]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {isLoading ? (
        <View style={{ paddingVertical: 28, alignItems: 'center' }}>
          <ActivityIndicator color="#111827" />
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          snapToInterval={CARD_W + 10}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}
        >
          {homePreviewGroups.map((g) => renderGroupCard(g, true))}
        </ScrollView>
      )}

      {/* 전체 스팟 원단 목록 모달 */}
      <Modal
        visible={isVaultModalOpen && !sliderGroup}
        animationType="slide"
        onRequestClose={() => {
          if (inlineZoomUri) setInlineZoomUri(null);
          else if (selectedGroup) setSelectedGroup(null);
          else setVaultModalOpen(false);
        }}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: '#F8F9FA' }}>
          <View style={st.fullModalHeader}>
            <Text style={st.fullModalTitle}>
              쇼룸 보유 스팟 원단 ({filteredVaultGroups.length}종)
            </Text>
            <TouchableOpacity onPress={() => setVaultModalOpen(false)} style={{ padding: 4 }}>
              <Ionicons name="close" size={25} color="#111827" />
            </TouchableOpacity>
          </View>

          <View style={{ backgroundColor: '#FFFFFF', paddingHorizontal: 16, paddingBottom: 10 }}>
            <View style={st.modalSearchWrap}>
              <Ionicons name="search" size={17} color="#9CA3AF" />
              <TextInput
                style={st.modalSearchInput}
                placeholder="품번 · 원단사 · 관리번호(OBJ) 검색"
                placeholderTextColor="#9CA3AF"
                value={vaultSearch}
                onChangeText={setVaultSearch}
                autoCapitalize="characters"
                autoCorrect={false}
              />
              {vaultSearch.length > 0 && (
                <TouchableOpacity onPress={() => setVaultSearch('')}>
                  <Ionicons name="close-circle" size={18} color="#D1D5DB" />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, marginTop: 9 }}
            >
              {FIBER_FILTERS.map((f) => {
                const on = vaultFilter === f.key;
                return (
                  <TouchableOpacity
                    key={f.key}
                    style={[st.filterChip, on && st.filterChipOn]}
                    onPress={() => setVaultFilter(f.key)}
                  >
                    <Text style={[st.filterChipTxt, on && { color: '#FFFFFF' }]}>{f.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <FlatList
            data={filteredVaultGroups}
            keyExtractor={(item) => item.groupKey}
            contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
            onRefresh={refetchRolls}
            refreshing={isLoading}
            renderItem={({ item }) => renderGroupCard(item, false)}
          />

          {Boolean(selectedGroup) && (
            <View style={StyleSheet.absoluteFillObject}>{renderOrderSheetContent()}</View>
          )}
        </SafeAreaView>
      </Modal>

      {/* 홈에서 바로 열리는 수량 선택 시트 */}
      <Modal
        visible={!isVaultModalOpen && Boolean(selectedGroup)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (inlineZoomUri) setInlineZoomUri(null);
          else setSelectedGroup(null);
        }}
      >
        {renderOrderSheetContent()}
      </Modal>

      {/* 썸네일 터치 시 열리는 슬라이딩 미디어 뷰어 */}
      <MediaQuickSliderModal
        visible={Boolean(sliderGroup)}
        item={sliderGroup}
        onClose={() => setSliderGroup(null)}
        onOpenDetail={(g) => openOrderSheet(g)}
      />
    </View>
  );
}

const st = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },

  vaultBandWrap: {
    marginTop: 18,
    paddingVertical: 15,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#EAECEF',
  },
  bandHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  bandEyebrow: { fontSize: 11, fontWeight: '700', color: '#EA580C' },
  bandTitle: { fontSize: __R.IS_MINI ? 16.5 : 18, fontWeight: '800', color: '#111827', marginTop: 2 },
  bandSubDesc: { fontSize: 12, color: '#6B7280', marginTop: 3 },
  viewAllBtn: { paddingVertical: 4, paddingLeft: 8 },
  viewAllBtnTxt: { fontSize: 12.5, fontWeight: '700', color: '#374151' },

  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 15,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  filterChipOn: { backgroundColor: '#111827', borderColor: '#111827' },
  filterChipTxt: { fontSize: 11.5, fontWeight: '700', color: '#4B5563' },

  spotCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 12,
  },
  supplierLineTxt: { fontSize: 11, fontWeight: '700', color: '#6B7280', flex: 1, marginRight: 6 },
  stockBadge: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 7.5,
    paddingVertical: 3,
    borderRadius: 6,
  },
  stockBadgeTxt: { fontSize: 10.5, fontWeight: '700', color: '#111827' },
  heldOtherPill: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 7.5,
    paddingVertical: 3,
    borderRadius: 6,
  },
  heldOtherPillTxt: { fontSize: 10.5, fontWeight: '700', color: '#92400E' },
  heldMinePill: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  heldMinePillTxt: { fontSize: 10, fontWeight: '700', color: '#065F46' },

  thumbCardWrap: {
    width: 64,
    height: 72,
    borderRadius: 9,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#EAECEF',
    backgroundColor: '#F3F4F6',
  },
  thumbBody: { flex: 1 },
  weaveCanvas: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 4 },
  weaveLineH: { position: 'absolute', left: 0, right: 0, height: 1 },
  weaveLineV: { position: 'absolute', top: 0, bottom: 0, width: 1 },
  weaveToneLabel: { fontSize: 9.5, fontWeight: '800' },

  articleTitle: { fontSize: 16, fontWeight: '800', color: '#111827' },
  compLine: { fontSize: 12, color: '#4B5563', marginTop: 3 },
  usageLineTxt: { fontSize: 11, color: '#9CA3AF', marginTop: 2.5 },

  priceFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 11,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  mainPriceTxt: { fontSize: 14, fontWeight: '800', color: '#111827' },
  discountHintTxt: { fontSize: 11, fontWeight: '600', color: '#EA580C', marginTop: 1.5 },
  subHintTxt: { fontSize: 11, color: '#6B7280', marginTop: 1.5 },

  selectActionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7.5,
    borderRadius: 8,
    backgroundColor: '#111827',
  },
  waitlistCardBtn: { backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#FCD34D' },
  selectActionBtnDone: { backgroundColor: '#374151' },
  selectActionBtnTxt: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },

  overlayBackdrop: { flex: 1, backgroundColor: 'rgba(17,24,39,0.48)', justifyContent: 'flex-end' },
  sheetWrap: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    maxHeight: '92%',
  },
  sheetArticleTitle: { fontSize: 20, fontWeight: '800', color: '#111827', marginTop: 2 },

  staffIconBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  staffPinBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8F9FA',
    padding: 9,
    borderRadius: 9,
    marginTop: 8,
  },
  staffPinInput: {
    flex: 1,
    height: 34,
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingHorizontal: 10,
    fontSize: 13,
    color: '#111827',
  },
  staffPinConfirmBtn: {
    backgroundColor: '#111827',
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 7,
    justifyContent: 'center',
    alignItems: 'center',
  },
  staffToolbar: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 10,
    padding: 10,
    marginTop: 9,
  },
  staffActionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#111827',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 7,
  },
  staffActionChipTxt: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },

  specInfoBox: {
    backgroundColor: '#F8F9FA',
    borderRadius: 10,
    padding: 12,
    marginTop: 12,
    gap: 6,
  },
  specInfoRow: { flexDirection: 'row', alignItems: 'center' },
  specInfoKey: { width: 72, fontSize: 12, fontWeight: '600', color: '#6B7280' },
  specInfoVal: { flex: 1, fontSize: 12.5, fontWeight: '700', color: '#111827' },
  descBoxTxt: { fontSize: 12, color: '#4B5563', lineHeight: 18, marginTop: 8 },

  lockedNoticeBox: {
    marginTop: 12,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  lockedNoticeTitle: { fontSize: 12.5, fontWeight: '800', color: '#92400E' },
  lockedNoticeDesc: { fontSize: 11.5, color: '#78350F', marginTop: 4, lineHeight: 17 },
  waitlistSubmitBtn: {
    marginTop: 10,
    backgroundColor: '#111827',
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
  },
  waitlistSubmitBtnTxt: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' },

  orderSectionBox: { marginTop: 14 },
  sectionLabel: { fontSize: 12.5, fontWeight: '800', color: '#111827', marginBottom: 8 },
  subFieldLabel: { fontSize: 11.5, fontWeight: '700', color: '#4B5563', marginBottom: 6 },
  rangeHintTxt: { fontSize: 11, fontWeight: '600', color: '#9CA3AF', marginBottom: 6 },

  modeSwitchRow: { flexDirection: 'row', gap: 6 },
  modeSwitchBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#F8F9FA',
    alignItems: 'center',
  },
  modeSwitchBtnOn: { backgroundColor: '#111827', borderColor: '#111827' },
  modeSwitchTitle: { fontSize: 12, fontWeight: '800', color: '#111827' },
  modeSwitchSub: { fontSize: 10.5, fontWeight: '600', color: '#6B7280', marginTop: 2 },

  rollPickChip: {
    paddingHorizontal: 10,
    paddingVertical: 6.5,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  rollPickChipOn: { backgroundColor: '#111827', borderColor: '#111827' },
  rollPickChipTxt: { fontSize: 11.5, fontWeight: '700', color: '#374151' },

  presetRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  presetPill: {
    paddingHorizontal: 12,
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  presetPillOn: { backgroundColor: '#111827', borderColor: '#111827' },
  presetPillTxt: { fontSize: 12.5, fontWeight: '700', color: '#111827' },

  cutInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 38,
  },
  cutMeterInput: {
    minWidth: 46,
    fontSize: 14,
    fontWeight: '800',
    color: '#111827',
    textAlign: 'right',
    paddingVertical: 0,
  },
  cutUnitTxt: { fontSize: 12.5, fontWeight: '700', color: '#4B5563', marginLeft: 4 },

  cheaperTipBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 9,
    padding: 9,
    borderRadius: 8,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  cheaperTipTxt: { flex: 1, fontSize: 11.5, fontWeight: '700', color: '#9A3412', lineHeight: 16 },

  rollCheckRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#F8F9FA',
  },
  rollCheckRowOn: { borderColor: '#111827', backgroundColor: '#FFFFFF' },
  rollCheckCode: { fontSize: 13, fontWeight: '700', color: '#111827' },
  rollCheckMeter: { fontSize: 13, fontWeight: '800', color: '#111827' },

  holdToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    padding: 10,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#F8F9FA',
  },
  holdToggleRowOn: { borderColor: '#FED7AA', backgroundColor: '#FFF4ED' },
  holdToggleTitle: { fontSize: 12, fontWeight: '700', color: '#111827' },
  holdToggleSub: { fontSize: 10.5, color: '#6B7280', marginTop: 1 },

  memoInput: {
    marginTop: 10,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 9,
    paddingHorizontal: 12,
    height: 40,
    fontSize: 13,
    color: '#111827',
  },

  totalSummaryBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: '#F8F9FA',
  },
  savedPillTxt: { fontSize: 11, fontWeight: '700', color: '#EA580C', marginTop: 2 },
  totalPriceVal: { fontSize: 17, fontWeight: '800', color: '#111827' },

  sheetActionRow: { flexDirection: 'row', gap: 8, marginTop: 12, paddingBottom: 8 },
  subSwatchBtn: {
    paddingHorizontal: 14,
    paddingVertical: 13.5,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  subSwatchBtnTxt: { fontSize: 13, fontWeight: '700', color: '#374151' },
  primaryOrderBtn: {
    flex: 1,
    paddingVertical: 13.5,
    borderRadius: 10,
    backgroundColor: '#111827',
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryOrderBtnTxt: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },

  zoomOverlay: { backgroundColor: 'rgba(11,15,25,0.96)', zIndex: 60 },

  fullModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
  },
  fullModalTitle: { fontSize: 17, fontWeight: '800', color: '#111827' },
  modalSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 40,
  },
  modalSearchInput: { flex: 1, marginLeft: 7, fontSize: 13, color: '#111827' },
});