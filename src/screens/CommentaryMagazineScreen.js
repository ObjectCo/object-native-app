import React, { useState, useContext, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  ActivityIndicator,
  Platform,
  Alert,
  Share,
  Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import FabricMediaGallery, {
  MediaQuickSliderModal,
  useEnrichedFabricMedia,
} from '../components/FabricMediaGallery';
import { isValidFabricArticle } from '../utils/scanTracker';
import { cleanObjArticle, sanitizeObjRecord, formatFabricWeight } from '../utils/cleanArticle';
import { FastThumb, getMemHomeBootstrap } from '../utils/fastBoot';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SAVED_ISSUES_KEY = 'OT_SAVED_COMMENTARY_IDS_V1';
const BUTTON_MM_OPTIONS = ['11.5mm', '12.5mm', '15mm', '18mm', '20mm', '23mm', '25mm'];

const isButtonProduct = (prod) => {
  const cat = String(prod?.item_category || '').toLowerCase();
  const art = String(prod?.article || '').trim().toUpperCase();
  return cat === 'button' || /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(art);
};

const isTrimProduct = (prod) => {
  const cat = String(prod?.item_category || '').toLowerCase();
  return isButtonProduct(prod) || cat === 'accessory';
};

export const DEFAULT_COMMENTARIES = [
  {
    id: 'ed-1',
    issue_label: 'COMMENTARY 01',
    category: '아우터',
    season_tag: '27 S/S',
    title: '바스락거리는 밀도의 미학, 나일론 아우터',
    subtitle: '가벼운 중량감에 실루엣이 무너지지 않는 바람막이·트렌치용 고밀도 나일론',
    editor_note:
      '간절기 아우터와 스포티 캐주얼에서 스와치 요청이 집중되는 나일론·혼방 라인업입니다. 은은한 매트 광택과 탄탄한 밀도감을 스와치로 직접 비교해 보세요.',
    filter_keyword: 'Nylon|나일론',
    target_garment: '바람막이 · 트렌치코트 · 경량 점퍼',
    touch_feel: '바스락거리는 매트 드라이 터치 · 무너지지 않는 실루엣',
    sewing_tip: '고밀도 조직 특성상 9~11호 세침 봉제 및 땀수 사전 테스트 권장',
  },
  {
    id: 'ed-2',
    issue_label: 'COMMENTARY 02',
    category: '셋업·슬랙스',
    season_tag: 'ALL SEASON',
    title: '구김 없는 테일러링, 셋업 & 슬랙스',
    subtitle: '무릎 나옴이 적고 매끄럽게 떨어지는 드레이프성 폴리·레이온 블렌드',
    editor_note:
      '슬랙스와 자켓 셋업 기획 시 디자이너들이 반복 발주하는 우븐 라인업입니다. 복원력과 형태 안정성이 검증된 실무 메인 품번을 모았습니다.',
    filter_keyword: 'Poly|Rayon|폴리|스판',
    target_garment: '와이드 슬랙스 · 테일러드 자켓 · 오피스 셋업',
    touch_feel: '매끄럽게 떨어지는 드레이프성 · 우수한 구김 복원력',
    sewing_tip: '프레싱 시 번들거림 방지를 위해 천 덧댐 스팀 다림질 권장',
  },
  {
    id: 'ed-3',
    issue_label: 'COMMENTARY 03',
    category: '셔츠·탑',
    season_tag: '27 S/S',
    title: '한 끗 다른 터치감, 고밀도 코튼 셔츠',
    subtitle: '깔끔한 카라 각과 쾌적한 사각거림을 잡아주는 코튼 셀렉션',
    editor_note:
      '베이직 셔츠·블라우스일수록 원단 조직감이 브랜드의 감도를 결정합니다. 비침이 적고 봉제 밸런스가 뛰어난 코튼 품번만 엄선했습니다.',
    filter_keyword: 'Cotton|면|코튼',
    target_garment: '오버핏 드레스 셔츠 · 포플린 블라우스 · 셔츠 원피스',
    touch_feel: '쾌적한 사각거림 · 카라와 커프스 각을 잡아주는 밀도감',
    sewing_tip: '워싱 가공 기획 시 사전 수축률(2~3%) 확인 후 요척 반영 권장',
  },
  {
    id: 'ed-4',
    issue_label: 'COMMENTARY 04',
    category: '친환경',
    season_tag: 'CONSCIOUS',
    title: '바이어가 먼저 찾는 친환경 & 내추럴 소재',
    subtitle: '오가닉 코튼·리사이클·리넨 등 컨셔스 컬렉션을 위한 원단 아카이브',
    editor_note:
      '해외 홀세일 및 컨셔스 브랜드에서 문의가 꾸준히 유입되는 오가닉·친환경·내추럴 원단입니다. 혼용률 스펙 확인 후 묶음 스와치로 받아보세요.',
    filter_keyword: 'Recycled|Organic|Eco|Linen|리넨|친환경',
    target_garment: '컨셔스 캐주얼 · 리조트 웨어 · 글로벌 홀세일 라인',
    touch_feel: '자연스러운 내추럴 결감 · 피부 자극이 적은 소프트 터치',
    sewing_tip: '친환경 행택·인증 표기 필요 시 담당 매니저에게 원사 스펙 확인 가능',
  },
  {
    id: 'ed-5',
    issue_label: 'COMMENTARY 05',
    category: '데님·트윌',
    season_tag: 'ESSENTIAL',
    title: '탄탄한 능직의 힘, 워크웨어 트윌 & 치노 코튼',
    subtitle: '워싱 후에도 바디감이 살아있는 고밀도 코튼 트윌·혼방 셀렉션',
    editor_note:
      '치노 팬츠와 유틸리티 자켓에서 꾸준히 재발주가 일어나는 중량감 있는 코튼·혼방 라인업입니다. 봉제 후 입체적인 아웃핏이 강점입니다.',
    filter_keyword: 'Cotton|코튼|면|Twill',
    target_garment: '치노 팬츠 · 유틸리티 워크 자켓 · 카펜터 팬츠',
    touch_feel: '밀도 높은 트윌 조직감 · 착용할수록 자연스러운 에이징',
    sewing_tip: '두꺼운 시접 교차 부위 쌍침 스티치 및 가먼트 워싱 궁합 우수',
  },
  {
    id: 'ed-6',
    issue_label: 'COMMENTARY 06',
    category: '스트레치',
    season_tag: 'ACTIVE',
    title: '쾌적한 회복력, 액티브 스트레치 & 컴포트 원단',
    subtitle: '활동성과 무릎 복원력(킥백)을 동시에 잡은 스판 블렌드 노트',
    editor_note:
      '컴포트 슬랙스부터 애슬레저 셋업까지 활용 폭이 넓은 스트레치 원단입니다. 신축 방향과 복원력을 스와치로 직접 당겨보며 비교해 보세요.',
    filter_keyword: 'Spandex|PU|Stretch|스판',
    target_garment: '컴포트 팬츠 · 액티브 셋업 · 스트레치 이너',
    touch_feel: '유연한 텐션감 · 처짐을 잡아주는 탄탄한 킥백(회복력)',
    sewing_tip: '스판 혼방 특성상 재단 전 24시간 이상 자연 방축(휴지) 권장',
  },
];

export const expandCommentaryTokens = (rawKeyword = '') => {
  const s = String(rawKeyword).toLowerCase();
  const base = String(rawKeyword)
    .split('|')
    .map((k) => k.trim())
    .filter(Boolean);
  const extra = [];
  if (s.includes('nylon') || s.includes('나일론')) extra.push('Ny 1', 'Ny 9', 'Ny 8', 'Ny 7', 'Ny 6');
  if (s.includes('cotton') || s.includes('코튼') || s.includes('면')) extra.push('C 100', 'C 9', 'C 8', 'CHAMBRAY');
  if (s.includes('poly') || s.includes('폴리') || s.includes('rayon')) extra.push('P 100', 'P 9', 'P 8', 'P 7', 'Ra 1');
  if (s.includes('eco') || s.includes('organic') || s.includes('recycled') || s.includes('친환경') || s.includes('linen')) {
    extra.push('Oc 100', 'Li 1', 'Li 5', 'Tencel');
  }
  if (s.includes('span') || s.includes('스판') || s.includes('stretch')) extra.push('Pu 1', 'Pu 2', 'Pu 3', 'Pu 4', 'Pu 5');
  return Array.from(new Set([...base, ...extra]));
};

export const enrichIssueMetadata = (ed, idx = 0) => {
  const numMatch = String(ed?.issue_label || '').match(/\d+/);
  const badge = `COMMENTARY ${numMatch ? numMatch[0].padStart(2, '0') : String(idx + 1).padStart(2, '0')}`;
  const kw = String(ed?.filter_keyword || '').toLowerCase();

  let fallback = DEFAULT_COMMENTARIES[0];
  if (kw.includes('poly') || kw.includes('rayon')) fallback = DEFAULT_COMMENTARIES[1];
  else if (kw.includes('twill')) fallback = DEFAULT_COMMENTARIES[4];
  else if (kw.includes('cotton') || kw.includes('코튼')) fallback = DEFAULT_COMMENTARIES[2];
  else if (kw.includes('eco') || kw.includes('recycled') || kw.includes('linen')) fallback = DEFAULT_COMMENTARIES[3];
  else if (kw.includes('span') || kw.includes('pu') || kw.includes('스판')) fallback = DEFAULT_COMMENTARIES[5];

  return {
    ...ed,
    badgeLabel: badge,
    subtitle: ed?.subtitle || fallback.subtitle,
    editor_note: ed?.editor_note || fallback.editor_note,
    category: ed?.category || fallback.category,
    season_tag: ed?.season_tag || fallback.season_tag,
    target_garment: ed?.target_garment || fallback.target_garment,
    touch_feel: ed?.touch_feel || fallback.touch_feel,
    sewing_tip: ed?.sewing_tip || fallback.sewing_tip,
  };
};

const cleanVal = (v) => {
  const s = String(v || '').trim();
  if (!s || s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') return '';
  return s;
};

const deriveFabricPointTag = (prod) => {
  if (isTrimProduct(prod)) return prod?.sub_category ? `#${prod.sub_category}` : '#부자재·주문전용';
  const c = String(prod?.comp || '').toLowerCase();
  if (/pu\s*[1-9]|spandex|스판|stretch/i.test(c)) return '#스트레치·회복력';
  if (/oc\s*\d|organic|recycled|eco|tencel/i.test(c)) return '#친환경·내추럴';
  if (/ny\s*\d|nylon|나일론/i.test(c)) return '#경량·드라이터치';
  if (/wo\s*\d|wool|울/i.test(c)) return '#테일러링·보온성';
  if (/c\s*100|cotton|코튼/i.test(c)) return '#고밀도·쾌적터치';
  if (/p\s*\d|poly|rayon/i.test(c)) return '#형태안정·구김적음';
  return '#실무추천품번';
};

export default function CommentaryMagazineScreen({ navigation, route }) {
  const {
    cart = [],
    updateCart,
    folders = ['기본 보관함'],
    translateComp,
    checkDuplicateArticle,
    toggleFavorite,
    isFavorite,
    addRecentProduct,
  } = useContext(AppContext);
  const queryClient = useQueryClient();

  // ShowcaseView가 전달하는 editorialId / editorial 및 기존 issueId / initialIssue 모두 호환
  const incomingIssueObj =
    route?.params?.initialIssue ||
    route?.params?.editorial ||
    route?.params?.initialEditorial ||
    null;

  const incomingIssueId =
    route?.params?.issueId ??
    route?.params?.editorialId ??
    route?.params?.initialEditorialId ??
    route?.params?.id ??
    incomingIssueObj?.id ??
    null;

  const openedDirectlyWithIssue = Boolean(incomingIssueId || incomingIssueObj);
  const [selectedIssueId, setSelectedIssueId] = useState(
    incomingIssueId ? String(incomingIssueId) : null
  );

  useEffect(() => {
    if (incomingIssueId) {
      setSelectedIssueId(String(incomingIssueId));
    }
  }, [incomingIssueId]);

  const [activeCat, setActiveCat] = useState('전체');
  const [savedIds, setSavedIds] = useState([]);
  const [batchFolder, setBatchFolder] = useState('기본 보관함');
  const [brokenThumbs, setBrokenThumbs] = useState({});

  const [sliderItem, setSliderItem] = useState(null);
  const [quickItem, setQuickItem] = useState(null);
  const [inlineQuickZoom, setInlineQuickZoom] = useState(null);
  const [quickOrderType, setQuickOrderType] = useState('스와치');
  const [quickYards, setQuickYards] = useState(1);
  const [quickBtnMm, setQuickBtnMm] = useState('18mm');
  const [quickFolder, setQuickFolder] = useState('기본 보관함');
  const [quickMemo, setQuickMemo] = useState('');

  const quickItemMedia = useEnrichedFabricMedia(quickItem);

  useEffect(() => {
    AsyncStorage.getItem(SAVED_ISSUES_KEY)
      .then((raw) => raw && setSavedIds(JSON.parse(raw)))
      .catch(() => {});
  }, []);

  const toggleSaveIssue = async (idStr) => {
    Haptics.selectionAsync();
    const next = savedIds.includes(idStr)
      ? savedIds.filter((x) => x !== idStr)
      : [idStr, ...savedIds];
    setSavedIds(next);
    await AsyncStorage.setItem(SAVED_ISSUES_KEY, JSON.stringify(next)).catch(() => {});
  };

  // 홈 부트스트랩에 캐싱된 코멘터리 호 목록 즉시 재사용 (6개 기본 호와 병합하여 아카이브 풍성함 유지)
  const { data: rawIssues = DEFAULT_COMMENTARIES } = useQuery({
    queryKey: ['editorial-collections'],
    initialData: () => {
      const mem = getMemHomeBootstrap()?.editorials;
      return mem?.length ? mem : undefined;
    },
    staleTime: 1000 * 60 * 15,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('editorial_collections')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true });
      if (error || !data || data.length === 0) return DEFAULT_COMMENTARIES;
      return data;
    },
  });

  const issues = useMemo(() => {
    const baseList = Array.isArray(rawIssues) && rawIssues.length > 0 ? [...rawIssues] : [...DEFAULT_COMMENTARIES];
    // DB에 ed-1..3만 들어있을 때도 ed-4..6 기본 노트를 아카이브에서 함께 볼 수 있도록 보충
    const seenIds = new Set(baseList.map((x) => String(x.id)));
    if (baseList.every((x) => String(x.id).startsWith('ed-'))) {
      DEFAULT_COMMENTARIES.forEach((def) => {
        if (!seenIds.has(String(def.id))) baseList.push(def);
      });
    }
    return baseList.map((ed, i) => enrichIssueMetadata(ed, i));
  }, [rawIssues]);

  const activeIssue = useMemo(() => {
    if (!selectedIssueId) return null;
    const found = issues.find((it) => String(it.id) === String(selectedIssueId));
    if (found) return found;
    if (incomingIssueObj) return enrichIssueMetadata(incomingIssueObj, 0);
    return null;
  }, [selectedIssueId, issues, incomingIssueObj]);

  // 홈에서 이미 받아둔 호별 매칭 원단 캐시 즉시 추출
  const getSeededDecks = () => {
    const bootDecks = getMemHomeBootstrap()?.commentary_decks || {};
    const cachedDecks = queryClient.getQueryData(['commentary-balanced-decks']) || {};
    const merged = { ...bootDecks, ...cachedDecks };
    const out = {};
    Object.entries(merged).forEach(([k, arr]) => {
      if (Array.isArray(arr) && arr.length > 0) {
        out[String(k)] = arr.map(sanitizeObjRecord);
      }
    });
    return Object.keys(out).length > 0 ? out : undefined;
  };

  // 각 호별 매칭 원단 로드 (캐시 히트 시 쿼리 생략 + 미보유 호만 media_rank 인덱스 고속 조회)
  const { data: decksByIssue = {}, isLoading: isDecksLoading } = useQuery({
    queryKey: [
      'magazine-decks-fast',
      issues.map((x) => `${x.id}:${x.filter_keyword}:${x.pinned_articles || ''}`).join('|'),
    ],
    enabled: issues.length > 0,
    placeholderData: (prev) => prev || getSeededDecks(),
    staleTime: 1000 * 60 * 15,
    queryFn: async () => {
      const seeded = getSeededDecks() || {};

      const fetchForIssue = async (ed) => {
        const idKey = String(ed.id);
        const preDeck = seeded[idKey] || [];
        // 이미 홈 부트스트랩에 6종이 준비되어 있고 별도 고정 품번이 없으면 DB 재호출 생략
        if (!ed.pinned_articles && preDeck.length >= 6) {
          return [idKey, preDeck.slice(0, 8)];
        }

        const pickedMap = new Map();

        if (ed.pinned_articles) {
          const pinnedCodes = String(ed.pinned_articles)
            .split(',')
            .map((c) => cleanObjArticle(c).toUpperCase())
            .filter(isValidFabricArticle);
          if (pinnedCodes.length > 0) {
            const { data: pinnedRows } = await supabase
              .from('products')
              .select('*')
              .in('article', pinnedCodes);
            (pinnedRows || []).map(sanitizeObjRecord).forEach((p) => {
              pickedMap.set(cleanObjArticle(p.article).toUpperCase(), p);
            });
          }
        }

        preDeck.forEach((p) => {
          const cleanP = sanitizeObjRecord(p);
          const k = cleanObjArticle(cleanP?.article || '').toUpperCase();
          if (k && !pickedMap.has(k)) pickedMap.set(k, cleanP);
        });

        if (pickedMap.size < 8) {
          const tokens = expandCommentaryTokens(ed.filter_keyword).slice(0, 6);
          const runQuery = (useRank = true) => {
            let qb = supabase.from('products').select('*');
            if (tokens.length > 0) {
              qb = qb.or(tokens.map((k) => `comp.ilike.%${k}%,article.ilike.%${k}%`).join(','));
            }
            if (useRank) {
              qb = qb.gt('media_rank', 0).order('media_rank', { ascending: false });
            } else {
              qb = qb.order('thumb', { ascending: false, nullsFirst: false });
            }
            return qb.limit(12);
          };

          let { data, error } = await runQuery(true);
          if (error || !data?.length) {
            const retry = await runQuery(false);
            data = retry.data;
          }

          (data || [])
            .map(sanitizeObjRecord)
            .filter((p) => isValidFabricArticle(p?.article))
            .forEach((p) => {
              const key = cleanObjArticle(p.article).toUpperCase();
              if (!pickedMap.has(key) && pickedMap.size < 8) {
                pickedMap.set(key, p);
              }
            });
        }

        return [idKey, Array.from(pickedMap.values()).slice(0, 8)];
      };

      const entries = await Promise.all(issues.map(fetchForIssue));
      return Object.fromEntries(entries);
    },
  });

  const resolveThumb = (prod) => {
    const uri = prod?.thumb ? String(prod.thumb).trim() : '';
    return uri && !brokenThumbs[uri] ? uri : null;
  };

  const categoryTabs = useMemo(() => {
    const dynamic = Array.from(new Set(issues.map((i) => i.category).filter(Boolean)));
    return ['전체', ...dynamic, `저장한 노트 (${savedIds.length})`];
  }, [issues, savedIds.length]);

  const filteredIssues = useMemo(() => {
    if (activeCat === '전체') return issues;
    if (activeCat.startsWith('저장한 노트')) {
      return issues.filter((i) => savedIds.includes(String(i.id)));
    }
    return issues.filter((i) => i.category === activeCat);
  }, [issues, activeCat, savedIds]);

  const goToCatalog = (searchKeyword = '') => {
    Haptics.selectionAsync();
    const cleanKw = cleanObjArticle(searchKeyword);
    navigation.navigate('MainTabs', {
      screen: 'Search',
      params: cleanKw
        ? { openTab: 'CATALOG', externalSearch: cleanKw }
        : { openTab: 'CATALOG' },
    });
  };

  const goToCart = () => {
    Haptics.selectionAsync();
    navigation.navigate('MainTabs', { screen: 'Cart' });
  };

  const buildCartPayload = (
    rawProd,
    orderType = '스와치',
    yards = 1,
    project = '기본 보관함',
    memo = '',
    btnMm = ''
  ) => {
    const prodObj = sanitizeObjRecord(rawProd);
    const trim = isTrimProduct(prodObj);
    const isBtn = isButtonProduct(prodObj);
    const effectiveType = trim ? '주문' : orderType;
    const effectiveUnit = trim ? 'PCS' : prodObj.unit || 'M';
    const finalMemo = memo.trim();

    return {
      ...prodObj,
      thumb: resolveThumb(prodObj) || quickItemMedia?.thumb || null,
      cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      priceNum: Number(prodObj.price || prodObj.priceNum || quickItemMedia?.price || 0),
      orderType: effectiveType,
      unit: effectiveUnit,
      estYards: effectiveType === '스와치' ? 1 : yards,
      selectedSize: isBtn && btnMm ? btnMm : undefined,
      project,
      itemMemo: finalMemo,
      inqPrice: !(Number(prodObj.price || prodObj.priceNum || quickItemMedia?.price) > 0),
      inqStock: false,
      inqRestock: false,
      inqMoq: false,
    };
  };

  const handleToggleSwatch = (prodObj) => {
    if (isTrimProduct(prodObj)) {
      openQuickDetail(prodObj);
      return;
    }
    const code = cleanObjArticle(prodObj?.article || '').toUpperCase();
    if (!code) return;

    const inCart = cart.some(
      (c) =>
        cleanObjArticle(c.article || '').toUpperCase() === code &&
        (c.orderType || '스와치') === '스와치'
    );
    if (inCart) {
      Haptics.selectionAsync();
      updateCart(
        cart.filter(
          (c) =>
            !(
              cleanObjArticle(c.article || '').toUpperCase() === code &&
              (c.orderType || '스와치') === '스와치'
            )
        )
      );
      return;
    }

    const prevDate = checkDuplicateArticle?.(code);
    if (prevDate) {
      Alert.alert('과거 스와치 신청 이력', `${prevDate}에 신청하셨던 품번입니다. 다시 담을까요?`, [
        { text: '취소', style: 'cancel' },
        {
          text: '담기',
          onPress: () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            updateCart([buildCartPayload(prodObj), ...cart]);
          },
        },
      ]);
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      updateCart([buildCartPayload(prodObj), ...cart]);
    }
  };

  const handleBatchAdd = (list = [], folderName = '기본 보관함') => {
    const missing = list.filter(
      (p) =>
        !isTrimProduct(p) &&
        !cart.some(
          (c) =>
            cleanObjArticle(c.article || '').toUpperCase() ===
              cleanObjArticle(p.article || '').toUpperCase() &&
            (c.orderType || '스와치') === '스와치'
        )
    );
    if (missing.length === 0) {
      Alert.alert('안내', '수록된 원단이 이미 모두 장바구니에 담겨 있습니다.');
      return;
    }
    const items = missing.map((p) => buildCartPayload(p, '스와치', 1, folderName));
    updateCart([...items, ...cart]);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert('일괄 담기 완료', `장바구니에 수록 원단 ${items.length}종을 담았습니다.`);
  };

  const openQuickDetail = (rawProd) => {
    const prod = sanitizeObjRecord(rawProd);
    if (!prod?.article) return;
    const trim = isTrimProduct(prod);
    const isBtn = isButtonProduct(prod);
    Haptics.selectionAsync();
    addRecentProduct?.(prod);
    setInlineQuickZoom(null);
    setQuickItem(prod);
    setQuickOrderType(trim ? '주문' : '스와치');
    setQuickYards(isBtn ? 30 : 1);
    setQuickBtnMm(prod.size_spec || '18mm');
    setQuickMemo('');
  };

  const openMediaSlider = (rawProd) => {
    const prod = sanitizeObjRecord(rawProd);
    Haptics.selectionAsync();
    if (prod?.thumb || prod?.video_url) {
      setSliderItem(prod);
    } else {
      openQuickDetail(prod);
    }
  };

  function renderSharedModals() {
    return (
      <>
        <MediaQuickSliderModal
          visible={Boolean(sliderItem)}
          item={sliderItem}
          onClose={() => setSliderItem(null)}
          onOpenDetail={(it) => openQuickDetail(it)}
          onAddSwatch={
            sliderItem && !isTrimProduct(sliderItem)
              ? (it) => handleToggleSwatch(it)
              : undefined
          }
          inCart={
            sliderItem && !isTrimProduct(sliderItem)
              ? cart.some(
                  (c) =>
                    cleanObjArticle(c.article || '').toUpperCase() ===
                      cleanObjArticle(sliderItem.article || '').toUpperCase() &&
                    (c.orderType || '스와치') === '스와치'
                )
              : false
          }
        />

        <Modal
          visible={Boolean(quickItem)}
          animationType="slide"
          transparent
          onRequestClose={() => {
            if (inlineQuickZoom) setInlineQuickZoom(null);
            else setQuickItem(null);
          }}
        >
          <View style={st.modalBackdrop}>
            <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setQuickItem(null)} />
            {quickItem && (() => {
              const quickIsBtn = isButtonProduct(quickItem);
              const quickIsTrim =
                isTrimProduct(quickItem) ||
                quickItemMedia?.category === 'button' ||
                quickItemMedia?.category === 'accessory';
              const unitLabel = quickIsTrim ? 'PCS' : quickItem.unit || 'M';
              const resolvedPrice = Number(quickItem.price || quickItemMedia?.price || 0);
              const resolvedComp = cleanVal(quickItem.comp || quickItemMedia?.comp);
              const resolvedWeight = cleanVal(formatFabricWeight(quickItem.weight) || quickItemMedia?.weight);
              const resolvedWidth = cleanVal(quickItem.width || quickItemMedia?.width);

              return (
                <View style={[st.sheetWrap, { maxHeight: '90%' }]}>
                  <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                    <View style={st.rowBetween}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#EA580C' }}>
                          {cleanVal(quickItem.brand || quickItem.supplier) || (quickIsBtn ? 'MUKU' : 'OBJECT')}
                        </Text>
                        <Text style={{ fontSize: 21, fontWeight: '800', color: '#111827', marginTop: 2 }}>
                          {cleanObjArticle(quickItem.article)}
                        </Text>
                      </View>
                      <TouchableOpacity onPress={() => setQuickItem(null)} style={{ padding: 4 }}>
                        <Ionicons name="close" size={24} color="#111827" />
                      </TouchableOpacity>
                    </View>

                    <FabricMediaGallery
                      thumb={quickItemMedia?.thumb || resolveThumb(quickItem)}
                      detailImages={quickItemMedia?.detailImages}
                      videoUrl={quickItemMedia?.videoUrl}
                      height={254}
                      onPressZoom={(uri) => setInlineQuickZoom(uri)}
                    />

                    <View style={st.quickSpecBox}>
                      <Text style={st.quickSpecLine}>
                        {quickIsTrim ? '소재 / 분류' : '혼용률'}:{' '}
                        {resolvedComp
                          ? translateComp
                            ? translateComp(resolvedComp)
                            : resolvedComp
                          : quickItem.sub_category || '실물 확인 가능'}
                      </Text>
                      {(resolvedWeight || resolvedWidth) ? (
                        <Text style={st.quickSpecLine}>
                          규격:{' '}
                          {[
                            resolvedWeight,
                            resolvedWidth
                              ? quickIsTrim || resolvedWidth.includes('폭') || resolvedWidth.includes('mm')
                                ? resolvedWidth
                                : `폭 ${resolvedWidth}`
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      ) : null}
                      <Text style={[st.quickSpecLine, { color: '#EA580C', fontWeight: '700' }]}>
                        단가:{' '}
                        {resolvedPrice > 0
                          ? `${quickItem.currency || 'KRW'} ${resolvedPrice.toLocaleString()} / ${unitLabel}`
                          : quickIsTrim
                          ? '단가 문의 (주문전용)'
                          : '단가 문의 (무료 스와치 가능)'}
                      </Text>
                    </View>

                    {folders.length > 1 ? (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 10 }}>
                        {folders.map((f) => (
                          <TouchableOpacity
                            key={f}
                            style={[st.folderChip, quickFolder === f && { backgroundColor: '#111827' }]}
                            onPress={() => setQuickFolder(f)}
                          >
                            <Text style={[st.folderChipTxt, quickFolder === f && { color: '#FFFFFF' }]}>{f}</Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    ) : (
                      <View style={{ height: 12 }} />
                    )}

                    {quickIsTrim ? (
                      <View style={{ marginBottom: 10 }}>
                        {quickIsBtn && (
                          <View style={{ marginBottom: 10 }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: '#111827', marginBottom: 6 }}>
                              희망 단추 규격(mm) 선택
                            </Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                              {BUTTON_MM_OPTIONS.map((mm) => {
                                const on = quickBtnMm === mm;
                                return (
                                  <TouchableOpacity
                                    key={mm}
                                    style={[st.mmSelectChip, on && st.btnDarkOn]}
                                    onPress={() => {
                                      Haptics.selectionAsync();
                                      setQuickBtnMm(mm);
                                    }}
                                  >
                                    <Text style={[st.mmSelectChipTxt, on && { color: '#FFFFFF' }]}>{mm}</Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </ScrollView>
                          </View>
                        )}

                        <View style={st.rowBetween}>
                          <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#111827' }}>
                            주문 수량 ({unitLabel})
                          </Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <TouchableOpacity
                              onPress={() => setQuickYards(Math.max(1, quickYards - (quickIsBtn ? 10 : 1)))}
                              style={st.qtyBtn}
                            >
                              <Text style={{ fontWeight: '800', fontSize: 12, color: '#111827' }}>
                                {quickIsBtn ? '-10' : '-'}
                              </Text>
                            </TouchableOpacity>
                            <Text style={{ fontWeight: '800', fontSize: 14.5 }}>
                              {quickYards} {unitLabel}
                            </Text>
                            <TouchableOpacity
                              onPress={() => setQuickYards(quickYards + (quickIsBtn ? 10 : 1))}
                              style={st.qtyBtn}
                            >
                              <Text style={{ fontWeight: '800', fontSize: 12, color: '#111827' }}>
                                {quickIsBtn ? '+10' : '+'}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      </View>
                    ) : (
                      <View style={[st.rowBetween, { marginBottom: 10 }]}>
                        <View style={{ flexDirection: 'row', backgroundColor: '#F3F4F6', borderRadius: 9, padding: 3 }}>
                          {['스와치', '샘플', '메인'].map((tp) => (
                            <TouchableOpacity
                              key={tp}
                              onPress={() => setQuickOrderType(tp)}
                              style={{
                                paddingHorizontal: 13,
                                paddingVertical: 6,
                                borderRadius: 7,
                                backgroundColor: quickOrderType === tp ? '#111827' : 'transparent',
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 12.5,
                                  fontWeight: '700',
                                  color: quickOrderType === tp ? '#FFFFFF' : '#6B7280',
                                }}
                              >
                                {tp}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>

                        {quickOrderType !== '스와치' && (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <TouchableOpacity
                              onPress={() => setQuickYards(Math.max(1, quickYards - 1))}
                              style={st.qtyBtn}
                            >
                              <Ionicons name="remove" size={16} color="#111827" />
                            </TouchableOpacity>
                            <Text style={{ fontWeight: '700', fontSize: 14.5 }}>
                              {quickYards} {quickItem.unit || 'M'}
                            </Text>
                            <TouchableOpacity onPress={() => setQuickYards(quickYards + 1)} style={st.qtyBtn}>
                              <Ionicons name="add" size={16} color="#111827" />
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                    )}

                    <TextInput
                      style={st.memoInput}
                      placeholder={
                        quickIsBtn
                          ? '단추 컬러번호 · 2홀/4홀 · 각인 등 요청 메모'
                          : '컬러 지정 / 요청 메모 (예: Black, 컬러카드 동봉)'
                      }
                      placeholderTextColor="#9CA3AF"
                      value={quickMemo}
                      onChangeText={setQuickMemo}
                    />

                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                      <TouchableOpacity
                        style={st.bridgeSubBtn}
                        onPress={() => {
                          const code = cleanObjArticle(quickItem.article);
                          setQuickItem(null);
                          goToCatalog(code);
                        }}
                      >
                        <Text style={st.bridgeSubBtnTxt}>요척계산 · 상세</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={st.bridgePrimaryBtn}
                        onPress={() => {
                          updateCart([
                            buildCartPayload(
                              quickItem,
                              quickIsTrim ? '주문' : quickOrderType,
                              quickYards,
                              quickFolder,
                              quickMemo,
                              quickBtnMm
                            ),
                            ...cart,
                          ]);
                          setQuickItem(null);
                          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                        }}
                      >
                        <Text style={st.bridgePrimaryBtnTxt}>
                          {quickIsTrim
                            ? `${quickYards} ${unitLabel} 주문 담기`
                            : `${quickOrderType} 장바구니 담기`}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </ScrollView>

                  {inlineQuickZoom && (
                    <View style={[StyleSheet.absoluteFillObject, st.inlineZoomDark]}>
                      <View style={[st.rowBetween, { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10 }]}>
                        <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' }}>
                          {cleanObjArticle(quickItem.article)} · 두 손가락으로 확대
                        </Text>
                        <TouchableOpacity onPress={() => setInlineQuickZoom(null)} style={{ padding: 4 }}>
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
                          source={{ uri: inlineQuickZoom }}
                          style={{ width: SCREEN_WIDTH, height: SCREEN_WIDTH * 1.08 }}
                          contentFit="contain"
                        />
                      </ScrollView>
                    </View>
                  )}
                </View>
              );
            })()}
          </View>
        </Modal>
      </>
    );
  }

  // ============================================================================
  // VIEW A: 개별 코멘터리 아티클 상세 리더 화면
  // ============================================================================
  if (activeIssue) {
    const issueFabrics = (decksByIssue[String(activeIssue.id)] || []).map(sanitizeObjRecord);
    const isSaved = savedIds.includes(String(activeIssue.id));
    const otherIssues = issues.filter((it) => String(it.id) !== String(activeIssue.id)).slice(0, 3);
    const primaryKeyword = String(activeIssue.filter_keyword || '').split('|')[0] || '';
    const batchableFabricCount = issueFabrics.filter((x) => !isTrimProduct(x)).length;

    return (
      <SafeAreaView edges={['top', 'bottom']} style={st.container}>
        <View style={st.header}>
          <TouchableOpacity
            style={st.backRowBtn}
            onPress={() => {
              Haptics.selectionAsync();
              if (openedDirectlyWithIssue) {
                navigation.goBack();
              } else {
                setSelectedIssueId(null);
              }
            }}
          >
            <Ionicons name="chevron-back" size={22} color="#111827" />
            <Text style={st.backRowTxt}>{openedDirectlyWithIssue ? '홈' : '전체 목록'}</Text>
          </TouchableOpacity>

          <Text style={st.headerTitle}>{activeIssue.badgeLabel}</Text>

          <View style={st.headerRightRow}>
            {openedDirectlyWithIssue && (
              <TouchableOpacity
                style={st.allIssuesMiniBtn}
                onPress={() => {
                  Haptics.selectionAsync();
                  setSelectedIssueId(null);
                }}
              >
                <Text style={st.allIssuesMiniTxt}>전체 호</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={() => toggleSaveIssue(String(activeIssue.id))} style={{ padding: 3 }}>
              <Ionicons
                name={isSaved ? 'bookmark' : 'bookmark-outline'}
                size={20}
                color={isSaved ? '#EA580C' : '#111827'}
              />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() =>
                Share.share({
                  message: `[object.tex ${activeIssue.badgeLabel}] ${activeIssue.title}\n${activeIssue.subtitle}\n추천 품번: ${issueFabrics
                    .slice(0, 5)
                    .map((f) => cleanObjArticle(f.article))
                    .join(', ')}`,
                }).catch(() => {})
              }
              style={{ padding: 3 }}
            >
              <Ionicons name="share-social-outline" size={20} color="#111827" />
            </TouchableOpacity>
            <TouchableOpacity onPress={goToCart} style={{ padding: 3, position: 'relative' }}>
              <Ionicons name="cart-outline" size={22} color="#111827" />
              {cart.length > 0 && (
                <View style={st.cartBadge}>
                  <Text style={st.cartBadgeTxt}>{cart.length}</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>
          {/* 1. 아티클 커버 & 타이틀 */}
          <View style={st.articleHeroSection}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={st.orangeBadge}>
                <Text style={st.orangeBadgeTxt}>{activeIssue.badgeLabel}</Text>
              </View>
              <View style={st.grayTag}>
                <Text style={st.grayTagTxt}>
                  {activeIssue.season_tag} · {activeIssue.category}
                </Text>
              </View>
            </View>

            <Text style={st.articleMainTitle} lineBreakStrategyIOS="hangul-word">
              {String(activeIssue.title || '').replace(/\n/g, ' ')}
            </Text>
            <Text style={st.articleSubTitle} lineBreakStrategyIOS="hangul-word">
              {activeIssue.subtitle}
            </Text>

            {/* 수록 원단 조직감 필름 스트립 (터치 시 15초 모션 & 다각도 슬라이더 즉시 오픈) */}
            {issueFabrics.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 9, paddingTop: 14 }}
              >
                {issueFabrics.slice(0, 6).map((prod) => {
                  const thumb = resolveThumb(prod);
                  const codeClean = cleanObjArticle(prod.article);
                  return (
                    <TouchableOpacity
                      key={codeClean}
                      style={st.filmTile}
                      activeOpacity={0.86}
                      onPress={() => openMediaSlider(prod)}
                    >
                      {thumb ? (
                        <FastThumb
                          uri={thumb}
                          style={st.fullImg}
                          contentFit="cover"
                          onBrokenOriginal={(u) => setBrokenThumbs((p) => ({ ...p, [u]: true }))}
                        />
                      ) : (
                        <View style={st.filmFallback}>
                          <Text style={st.filmFallbackCode}>{codeClean}</Text>
                          <Text numberOfLines={1} style={st.filmFallbackComp}>
                            {cleanVal(prod.comp) || 'OBJECT'}
                          </Text>
                        </View>
                      )}
                      {prod.video_url ? (
                        <View style={st.filmVidBadge}>
                          <Ionicons name="play" size={8} color="#FFFFFF" />
                        </View>
                      ) : null}
                      <View style={st.filmCodeTag}>
                        <Text numberOfLines={1} style={st.filmCodeTxt}>{codeClean}</Text>
                      </View>
                      {thumb && (
                        <View style={st.filmZoomIcon}>
                          <Ionicons name="albums-outline" size={11} color="#FFFFFF" />
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
          </View>

          {/* 2. 에디터 노트 & 실무 소싱 체크포인트 3단 가이드 */}
          <View style={st.sectionPad}>
            <View style={st.commentaryNoteCard}>
              <Text style={st.noteEyebrow}>EDITOR’S COMMENTARY</Text>
              <Text style={st.noteBodyTxt} lineBreakStrategyIOS="hangul-word">
                {activeIssue.editor_note}
              </Text>

              <View style={st.checkpointBox}>
                <View style={st.checkpointRow}>
                  <Text style={st.checkpointLabel}>추천 복종</Text>
                  <Text style={st.checkpointVal}>{activeIssue.target_garment}</Text>
                </View>
                <View style={st.checkpointDivider} />
                <View style={st.checkpointRow}>
                  <Text style={st.checkpointLabel}>터치 · 실루엣</Text>
                  <Text style={st.checkpointVal}>{activeIssue.touch_feel}</Text>
                </View>
                <View style={st.checkpointDivider} />
                <View style={st.checkpointRow}>
                  <Text style={st.checkpointLabel}>생산 · 봉제 팁</Text>
                  <Text style={st.checkpointVal}>{activeIssue.sewing_tip}</Text>
                </View>
              </View>
            </View>
          </View>

          {/* 3. 수록 원단 한눈에 스펙 비교표 */}
          {issueFabrics.length > 1 && (
            <View style={st.sectionPad}>
              <Text style={st.subSectionTitle}>한눈에 보는 수록 자재 스펙 비교</Text>
              <View style={st.specCompareTable}>
                <View style={[st.tableRow, st.tableHeaderRow]}>
                  <Text style={[st.tableHeaderTxt, { flex: 1.15 }]}>품번</Text>
                  <Text style={[st.tableHeaderTxt, { flex: 1.5 }]}>혼용률</Text>
                  <Text style={[st.tableHeaderTxt, { flex: 1 }]}>중량 / 폭</Text>
                  <Text style={[st.tableHeaderTxt, { width: 48, textAlign: 'center' }]}>담기</Text>
                </View>
                {issueFabrics.map((prod, idx) => {
                  const codeClean = cleanObjArticle(prod.article);
                  const trim = isTrimProduct(prod);
                  const inCart =
                    !trim &&
                    cart.some(
                      (c) =>
                        cleanObjArticle(c.article || '').toUpperCase() === codeClean.toUpperCase() &&
                        (c.orderType || '스와치') === '스와치'
                    );
                  const comp = cleanVal(prod.comp);
                  const specStr =
                    [cleanVal(formatFabricWeight(prod.weight)), cleanVal(prod.width)].filter(Boolean).join(' / ') || '실물확인';

                  return (
                    <TouchableOpacity
                      key={codeClean}
                      style={[st.tableRow, idx === issueFabrics.length - 1 && { borderBottomWidth: 0 }]}
                      onPress={() => openQuickDetail(prod)}
                    >
                      <Text numberOfLines={1} style={[st.tableCodeTxt, { flex: 1.15 }]}>
                        {codeClean}
                      </Text>
                      <Text numberOfLines={1} style={[st.tableCellTxt, { flex: 1.5 }]}>
                        {comp ? (translateComp ? translateComp(comp) : comp) : prod.sub_category || '상세확인'}
                      </Text>
                      <Text numberOfLines={1} style={[st.tableCellSub, { flex: 1 }]}>
                        {specStr}
                      </Text>
                      <TouchableOpacity
                        style={[st.tableMiniBtn, inCart && st.btnDarkOn]}
                        onPress={() => (trim ? openQuickDetail(prod) : handleToggleSwatch(prod))}
                      >
                        {trim ? (
                          <Text style={{ fontSize: 10, fontWeight: '700', color: '#374151' }}>주문</Text>
                        ) : (
                          <Ionicons
                            name={inCart ? 'checkmark' : 'add'}
                            size={13}
                            color={inCart ? '#FFFFFF' : '#111827'}
                          />
                        )}
                      </TouchableOpacity>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {/* 4. 수록 원단 상세 카드 리스트 */}
          <View style={st.sectionPad}>
            <View style={st.rowBetween}>
              <Text style={st.subSectionTitle}>수록 원단 큐레이션 ({issueFabrics.length}종)</Text>
              <Text style={{ fontSize: 11, color: '#9CA3AF', fontWeight: '500' }}>
                썸네일 터치 시 슬라이드·영상
              </Text>
            </View>

            {isDecksLoading && issueFabrics.length === 0 ? (
              <ActivityIndicator color="#111827" style={{ marginVertical: 28 }} />
            ) : (
              issueFabrics.map((prod) => {
                const thumb = resolveThumb(prod);
                const codeClean = cleanObjArticle(prod.article);
                const trim = isTrimProduct(prod);
                const inCart =
                  !trim &&
                  cart.some(
                    (c) =>
                      cleanObjArticle(c.article || '').toUpperCase() === codeClean.toUpperCase() &&
                      (c.orderType || '스와치') === '스와치'
                  );
                const fav = isFavorite?.(codeClean);
                const comp = cleanVal(prod.comp);
                const unitPrice = Number(prod.price ?? prod.priceNum ?? 0);

                return (
                  <TouchableOpacity
                    key={codeClean}
                    style={st.fabricDetailCard}
                    activeOpacity={0.88}
                    onPress={() => openQuickDetail(prod)}
                  >
                    <TouchableOpacity
                      style={st.fabricThumbBox}
                      activeOpacity={0.85}
                      onPress={() => openMediaSlider(prod)}
                    >
                      {thumb ? (
                        <FastThumb
                          uri={thumb}
                          style={st.fullImg}
                          contentFit="cover"
                          onBrokenOriginal={(u) => setBrokenThumbs((p) => ({ ...p, [u]: true }))}
                        />
                      ) : (
                        <Text style={st.fallbackLogoTxt}>O.T</Text>
                      )}
                      {prod.video_url ? (
                        <View style={st.miniVidCorner}>
                          <Ionicons name="play" size={7} color="#FFFFFF" />
                        </View>
                      ) : null}
                    </TouchableOpacity>

                    <View style={{ flex: 1, marginRight: 8 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text numberOfLines={1} style={st.fabricArticleTxt}>
                          {codeClean}
                        </Text>
                        <View style={st.pointTagPill}>
                          <Text style={st.pointTagTxt}>{deriveFabricPointTag(prod)}</Text>
                        </View>
                      </View>

                      <Text numberOfLines={1} style={st.fabricCompTxt}>
                        {comp ? (translateComp ? translateComp(comp) : comp) : '스와치 실물 확인 가능'}
                      </Text>

                      <Text numberOfLines={1} style={st.fabricSubMeta}>
                        {[
                          cleanVal(prod.brand || prod.supplier) || 'OBJECT',
                          cleanVal(formatFabricWeight(prod.weight)),
                          cleanVal(prod.width)
                            ? trim || cleanVal(prod.width).includes('폭') || cleanVal(prod.width).includes('mm')
                              ? cleanVal(prod.width)
                              : `폭 ${cleanVal(prod.width)}`
                            : '',
                          unitPrice > 0 ? `₩${unitPrice.toLocaleString()}` : '단가문의',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>

                    <View style={{ alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
                      <TouchableOpacity
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        onPress={() => {
                          Haptics.selectionAsync();
                          toggleFavorite?.(prod);
                        }}
                      >
                        <Ionicons
                          name={fav ? 'heart' : 'heart-outline'}
                          size={18}
                          color={fav ? '#DC2626' : '#9CA3AF'}
                        />
                      </TouchableOpacity>

                      {trim ? (
                        <TouchableOpacity
                          style={st.swatchOutlineBtn}
                          onPress={() => openQuickDetail(prod)}
                        >
                          <Text style={st.swatchOutlineTxt}>옵션·주문 ›</Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={[st.swatchOutlineBtn, inCart && st.btnDarkOn]}
                          onPress={() => handleToggleSwatch(prod)}
                        >
                          <Ionicons
                            name={inCart ? 'checkmark' : 'cart-outline'}
                            size={13}
                            color={inCart ? '#FFFFFF' : '#111827'}
                          />
                          <Text style={[st.swatchOutlineTxt, inCart && { color: '#FFFFFF' }]}>
                            {inCart ? '담김' : '스와치'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>

          {/* 5. 다른 코멘터리 이어보기 */}
          {otherIssues.length > 0 && (
            <View style={st.sectionPad}>
              <View style={st.rowBetween}>
                <Text style={st.subSectionTitle}>다른 패브릭 코멘터리 이어보기</Text>
                <TouchableOpacity onPress={() => setSelectedIssueId(null)}>
                  <Text style={st.linkGrayTxt}>전체 호 보기 ›</Text>
                </TouchableOpacity>
              </View>

              {otherIssues.map((ot) => (
                <TouchableOpacity
                  key={ot.id}
                  style={st.nextIssueRow}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setSelectedIssueId(String(ot.id));
                  }}
                >
                  <View style={st.orangeBadge}>
                    <Text style={st.orangeBadgeTxt}>{ot.badgeLabel}</Text>
                  </View>
                  <Text numberOfLines={1} style={st.nextIssueTitle}>
                    {String(ot.title || '').replace(/\n/g, ' ')}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* 6. 디지털 카탈로그 전체 원단 이동 브릿지 */}
          <View style={st.sectionPad}>
            <View style={st.catalogBridgeCard}>
              <Text style={st.bridgeTitle}>원하는 조건의 모든 원단을 직접 찾아보시겠어요?</Text>
              <Text style={st.bridgeDesc}>
                디지털 카탈로그에서 혼용률·중량·폭·단가 상세 필터와 요척 계산기를 이용해 전체 보유 원단·부자재를 검색할 수 있습니다.
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                {primaryKeyword ? (
                  <TouchableOpacity
                    style={st.bridgeSubBtn}
                    onPress={() => goToCatalog(primaryKeyword)}
                  >
                    <Text style={st.bridgeSubBtnTxt}>#{activeIssue.category} 더 찾기</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={st.bridgePrimaryBtn}
                  onPress={() => goToCatalog('')}
                >
                  <Text style={st.bridgePrimaryBtnTxt}>전체 디지털 카탈로그 보기 →</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </ScrollView>

        {/* 하단 고정 일괄 스와치 담기 바 */}
        {batchableFabricCount > 0 && (
          <View style={st.stickyBottomBar}>
            {folders.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                {folders.map((f) => (
                  <TouchableOpacity
                    key={f}
                    onPress={() => setBatchFolder(f)}
                    style={[st.folderChip, batchFolder === f && { backgroundColor: '#111827' }]}
                  >
                    <Text style={[st.folderChipTxt, batchFolder === f && { color: '#FFFFFF' }]}>{f}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
            <TouchableOpacity
              style={st.stickyBatchBtn}
              onPress={() => handleBatchAdd(issueFabrics, batchFolder)}
            >
              <Ionicons name="layers-outline" size={16} color="#FFFFFF" />
              <Text style={st.stickyBatchBtnTxt}>
                수록 원단 {batchableFabricCount}종 무료 스와치 한 번에 담기
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {renderSharedModals()}
      </SafeAreaView>
    );
  }

  // ============================================================================
  // VIEW B: 패브릭 코멘터리 매거진 아카이브 (전체 호 목록)
  // ============================================================================
  return (
    <SafeAreaView edges={['top', 'bottom']} style={st.container}>
      <View style={st.header}>
        <TouchableOpacity style={st.backRowBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={22} color="#111827" />
          <Text style={st.backRowTxt}>홈</Text>
        </TouchableOpacity>

        <Text style={st.headerTitle}>패브릭 코멘터리</Text>

        <View style={st.headerRightRow}>
          <TouchableOpacity style={st.allIssuesMiniBtn} onPress={() => goToCatalog('')}>
            <Text style={st.allIssuesMiniTxt}>전체 원단 ›</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={goToCart} style={{ padding: 3, position: 'relative' }}>
            <Ionicons name="cart-outline" size={22} color="#111827" />
            {cart.length > 0 && (
              <View style={st.cartBadge}>
                <Text style={st.cartBadgeTxt}>{cart.length}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <View style={st.archiveTopWrap}>
        <Text style={st.archiveIntroTitle}>실무 디자이너를 위한 시즌 원단 아카이브</Text>
        <Text style={st.archiveIntroSub}>
          복종별 추천 스펙과 봉제 포인트를 비교하고 무료 스와치를 묶음으로 신청해 보세요.
        </Text>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, paddingTop: 12, paddingBottom: 2 }}
        >
          {categoryTabs.map((cat) => {
            const on = activeCat === cat;
            return (
              <TouchableOpacity
                key={cat}
                style={[st.catChip, on && st.catChipOn]}
                onPress={() => {
                  Haptics.selectionAsync();
                  setActiveCat(cat);
                }}
              >
                <Text style={[st.catChipTxt, on && { color: '#FFFFFF', fontWeight: '700' }]}>{cat}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 14, paddingBottom: 44 }}>
        {filteredIssues.length === 0 ? (
          <View style={st.emptyArchiveBox}>
            <Ionicons name="bookmark-outline" size={34} color="#D1D5DB" />
            <Text style={{ fontSize: 13, color: '#6B7280', fontWeight: '600', marginTop: 8 }}>
              저장한 코멘터리 노트가 아직 없습니다.
            </Text>
          </View>
        ) : (
          filteredIssues.map((ed) => {
            const deck = (decksByIssue[String(ed.id)] || []).map(sanitizeObjRecord);
            const previews = deck.slice(0, 3);
            const saved = savedIds.includes(String(ed.id));

            return (
              <TouchableOpacity
                key={ed.id}
                style={st.archiveIssueCard}
                activeOpacity={0.88}
                onPress={() => {
                  Haptics.selectionAsync();
                  setSelectedIssueId(String(ed.id));
                }}
              >
                <View style={st.archiveCollageRow}>
                  {[0, 1, 2].map((slotIdx) => {
                    const prod = previews[slotIdx];
                    const thumb = prod ? resolveThumb(prod) : null;
                    const codeClean = prod?.article ? cleanObjArticle(prod.article) : '';
                    return (
                      <View key={slotIdx} style={[st.archiveTile, slotIdx === 0 && { flex: 1.3 }]}>
                        {thumb ? (
                          <FastThumb
                            uri={thumb}
                            style={st.fullImg}
                            contentFit="cover"
                            onBrokenOriginal={(u) => setBrokenThumbs((p) => ({ ...p, [u]: true }))}
                          />
                        ) : (
                          <View style={st.filmFallback}>
                            <Text style={st.filmFallbackCode}>{codeClean || 'OBJECT'}</Text>
                            {prod?.comp ? (
                              <Text numberOfLines={1} style={st.filmFallbackComp}>
                                {prod.comp}
                              </Text>
                            ) : null}
                          </View>
                        )}
                        {codeClean ? (
                          <View style={st.filmCodeTag}>
                            <Text numberOfLines={1} style={st.filmCodeTxt}>{codeClean}</Text>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>

                <View style={{ padding: 14 }}>
                  <View style={st.rowBetween}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View style={st.orangeBadge}>
                        <Text style={st.orangeBadgeTxt}>{ed.badgeLabel}</Text>
                      </View>
                      <View style={st.grayTag}>
                        <Text style={st.grayTagTxt}>
                          {ed.season_tag} · {ed.category}
                        </Text>
                      </View>
                    </View>

                    <TouchableOpacity
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      onPress={() => toggleSaveIssue(String(ed.id))}
                    >
                      <Ionicons
                        name={saved ? 'bookmark' : 'bookmark-outline'}
                        size={19}
                        color={saved ? '#EA580C' : '#9CA3AF'}
                      />
                    </TouchableOpacity>
                  </View>

                  <Text style={st.archiveCardTitle} lineBreakStrategyIOS="hangul-word">
                    {String(ed.title || '').replace(/\n/g, ' ')}
                  </Text>
                  <Text numberOfLines={2} style={st.archiveCardSub} lineBreakStrategyIOS="hangul-word">
                    {ed.editor_note || ed.subtitle}
                  </Text>

                  <View style={st.archiveCardFooter}>
                    <Text numberOfLines={1} style={st.archiveCodesSummary}>
                      {deck.length > 0
                        ? `수록 품번: ${deck
                            .slice(0, 3)
                            .map((d) => cleanObjArticle(d.article))
                            .join(', ')}${deck.length > 3 ? ` 외 ${deck.length - 3}종` : ''}`
                        : `추천 복종: ${ed.target_garment}`}
                    </Text>
                    <Text style={st.readMoreOrange}>노트 읽기 ›</Text>
                  </View>
                </View>
              </TouchableOpacity>
            );
          })
        )}

        <View style={[st.catalogBridgeCard, { marginTop: 6 }]}>
          <Text style={st.bridgeTitle}>모든 원단을 직접 조건별로 검색하고 싶으신가요?</Text>
          <Text style={st.bridgeDesc}>
            오브젝트텍스 전체 보유 원단·부자재를 품번·혼용률·중량·단가 필터로 세밀하게 조회할 수 있습니다.
          </Text>
          <TouchableOpacity
            style={[st.bridgePrimaryBtn, { marginTop: 12 }]}
            onPress={() => goToCatalog('')}
          >
            <Text style={st.bridgePrimaryBtnTxt}>전체 디지털 카탈로그에서 모든 원단 보기 →</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {renderSharedModals()}
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  fullImg: { width: '100%', height: '100%' },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    height: 48,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  backRowBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minWidth: 74 },
  backRowTxt: { fontSize: 13.5, fontWeight: '600', color: '#111827' },
  headerTitle: { fontSize: 15.5, fontWeight: '700', color: '#111827' },
  headerRightRow: { flexDirection: 'row', alignItems: 'center', gap: 9, minWidth: 74, justifyContent: 'flex-end' },
  allIssuesMiniBtn: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 7,
  },
  allIssuesMiniTxt: { fontSize: 11, fontWeight: '700', color: '#374151' },
  cartBadge: {
    position: 'absolute',
    top: -3,
    right: -4,
    backgroundColor: '#EA580C',
    minWidth: 15,
    height: 15,
    borderRadius: 7.5,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
  },
  cartBadgeTxt: { color: '#FFFFFF', fontSize: 9, fontWeight: '700' },

  orangeBadge: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 5,
  },
  orangeBadgeTxt: { color: '#EA580C', fontSize: 9.5, fontWeight: '700', letterSpacing: 0.3 },
  grayTag: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 5,
  },
  grayTagTxt: { color: '#4B5563', fontSize: 9.5, fontWeight: '700' },

  archiveTopWrap: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  archiveIntroTitle: { fontSize: 17.5, fontWeight: '700', color: '#111827' },
  archiveIntroSub: { fontSize: 12, color: '#6B7280', marginTop: 4, lineHeight: 17 },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  catChipOn: { backgroundColor: '#111827', borderColor: '#111827' },
  catChipTxt: { fontSize: 12, fontWeight: '600', color: '#4B5563' },

  emptyArchiveBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
    paddingVertical: 40,
    alignItems: 'center',
    marginBottom: 12,
  },

  archiveIssueCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#EAECEF',
    overflow: 'hidden',
    marginBottom: 12,
  },
  archiveCollageRow: {
    flexDirection: 'row',
    height: 116,
    backgroundColor: '#EAECEF',
    gap: 1.5,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  archiveTile: { flex: 1, backgroundColor: '#F3F4F6', position: 'relative' },
  archiveCardTitle: { fontSize: 16, fontWeight: '700', color: '#111827', marginTop: 9, lineHeight: 22 },
  archiveCardSub: { fontSize: 12.5, color: '#4B5563', marginTop: 4, lineHeight: 18 },
  archiveCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    gap: 8,
  },
  archiveCodesSummary: { fontSize: 11.5, fontWeight: '600', color: '#6B7280', flex: 1 },
  readMoreOrange: { fontSize: 12, fontWeight: '700', color: '#EA580C' },

  articleHeroSection: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  articleMainTitle: { fontSize: 20, fontWeight: '800', color: '#111827', marginTop: 10, lineHeight: 27 },
  articleSubTitle: { fontSize: 13, color: '#6B7280', marginTop: 5, lineHeight: 19 },
  filmTile: {
    width: Math.round(SCREEN_WIDTH * 0.34),
    height: 126,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  filmFallback: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 8, backgroundColor: '#F8F9FA' },
  filmFallbackCode: { fontSize: 12.5, fontWeight: '700', color: '#111827' },
  filmFallbackComp: { fontSize: 10, color: '#6B7280', marginTop: 2 },
  filmVidBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2.5,
    backgroundColor: 'rgba(234,88,12,0.92)',
    paddingHorizontal: 5.5,
    paddingVertical: 2,
    borderRadius: 5,
  },
  filmCodeTag: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    backgroundColor: 'rgba(255,255,255,0.94)',
    paddingHorizontal: 6.5,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  filmCodeTxt: { fontSize: 10, fontWeight: '700', color: '#111827' },
  filmZoomIcon: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(17,24,39,0.5)',
    padding: 4,
    borderRadius: 6,
  },

  sectionPad: { paddingHorizontal: 14, marginTop: 16 },
  subSectionTitle: { fontSize: 15, fontWeight: '700', color: '#111827', marginBottom: 9 },
  linkGrayTxt: { fontSize: 12, fontWeight: '600', color: '#6B7280', marginBottom: 9 },

  commentaryNoteCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
    padding: 15,
  },
  noteEyebrow: { fontSize: 10, fontWeight: '800', color: '#EA580C', letterSpacing: 0.7 },
  noteBodyTxt: { fontSize: 13.5, color: '#111827', lineHeight: 21, marginTop: 6 },
  checkpointBox: {
    marginTop: 14,
    backgroundColor: '#F8F9FA',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#EAECEF',
    padding: 12,
  },
  checkpointRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  checkpointLabel: { width: 76, fontSize: 11.5, fontWeight: '700', color: '#6B7280' },
  checkpointVal: { flex: 1, fontSize: 12, fontWeight: '600', color: '#111827', lineHeight: 17 },
  checkpointDivider: { height: 1, backgroundColor: '#EAECEF', marginVertical: 8 },

  specCompareTable: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
    overflow: 'hidden',
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    gap: 6,
  },
  tableHeaderRow: { backgroundColor: '#F8F9FA', paddingVertical: 8 },
  tableHeaderTxt: { fontSize: 11, fontWeight: '700', color: '#6B7280' },
  tableCodeTxt: { fontSize: 12.5, fontWeight: '700', color: '#111827' },
  tableCellTxt: { fontSize: 11.5, color: '#374151', fontWeight: '500' },
  tableCellSub: { fontSize: 11, color: '#6B7280' },
  tableMiniBtn: {
    width: 44,
    height: 27,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },

  fabricDetailCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
    padding: 11,
    marginBottom: 8,
  },
  fabricThumbBox: {
    width: 58,
    height: 68,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#EAECEF',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 11,
  },
  miniVidCorner: {
    position: 'absolute',
    top: 4,
    left: 4,
    backgroundColor: 'rgba(234,88,12,0.92)',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
  },
  fallbackLogoTxt: { fontSize: 13, fontWeight: '700', color: '#9CA3AF' },
  fabricArticleTxt: { fontSize: 15.5, fontWeight: '700', color: '#111827', flexShrink: 1 },
  pointTagPill: {
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  pointTagTxt: { fontSize: 9.5, fontWeight: '700', color: '#EA580C' },
  fabricCompTxt: { fontSize: 12, color: '#374151', fontWeight: '500', marginTop: 3 },
  fabricSubMeta: { fontSize: 11, color: '#9CA3AF', marginTop: 2 },

  swatchOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 9.5,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
  },
  btnDarkOn: { backgroundColor: '#111827', borderColor: '#111827' },
  swatchOutlineTxt: { fontSize: 11.5, fontWeight: '700', color: '#111827' },

  nextIssueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: '#FFFFFF',
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#EAECEF',
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 7,
  },
  nextIssueTitle: { flex: 1, fontSize: 13, fontWeight: '600', color: '#111827' },

  catalogBridgeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
    padding: 15,
  },
  bridgeTitle: { fontSize: 14.5, fontWeight: '700', color: '#111827' },
  bridgeDesc: { fontSize: 12, color: '#6B7280', lineHeight: 17.5, marginTop: 4 },
  bridgeSubBtn: {
    paddingHorizontal: 13,
    paddingVertical: 12,
    borderRadius: 9,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  bridgeSubBtnTxt: { fontSize: 12.5, fontWeight: '700', color: '#374151' },
  bridgePrimaryBtn: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 9,
    backgroundColor: '#111827',
    justifyContent: 'center',
    alignItems: 'center',
  },
  bridgePrimaryBtnTxt: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },

  stickyBottomBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#EAECEF',
    paddingHorizontal: 14,
    paddingTop: 9,
    paddingBottom: 10,
  },
  folderChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    marginRight: 7,
  },
  folderChipTxt: { fontSize: 11.5, fontWeight: '700', color: '#4B5563' },
  stickyBatchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#111827',
    paddingVertical: 13,
    borderRadius: 10,
  },
  stickyBatchBtnTxt: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(17,24,39,0.45)', justifyContent: 'flex-end' },
  sheetWrap: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
  },
  inlineZoomDark: { backgroundColor: 'rgba(11,15,25,0.96)', zIndex: 60 },
  quickSpecBox: { backgroundColor: '#F8F9FA', borderRadius: 10, padding: 12, marginTop: 12, gap: 4 },
  quickSpecLine: { fontSize: 12.5, fontWeight: '600', color: '#374151' },
  mmSelectChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },
  mmSelectChipTxt: { fontSize: 11.5, fontWeight: '700', color: '#374151' },
  qtyBtn: { paddingHorizontal: 9, paddingVertical: 7, backgroundColor: '#F3F4F6', borderRadius: 8 },
  memoInput: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 9,
    paddingHorizontal: 12,
    height: 40,
    fontSize: 13,
    color: '#111827',
  },
});
