import React, { useState, useContext, useMemo, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Modal, TextInput, ActivityIndicator, RefreshControl, Platform, Alert, Dimensions, Keyboard, SafeAreaView, Image as RNImage } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import SmartZoomView from './SmartZoomView';
import UnregisteredFabricModal from './UnregisteredFabricModal';
import DeadstockVaultSection from './DeadstockVaultSection';
import MyActiveSpotHoldsBanner from './MyActiveSpotHoldsBanner';
import { useMoodboardStore } from '../utils/moodboardStore';
import ShoppableLookbookSection, { QuickSourcingGrid } from './ShoppableLookbookSection';
import { extractArticleCodesFromPost } from './PostFabricDeck';
import { isValidFabricArticle } from '../utils/scanTracker';
import FabricMediaGallery, { MediaQuickSliderModal, useEnrichedFabricMedia } from './FabricMediaGallery';
import * as __R from '../utils/responsive';
import { cleanObjArticle, sanitizeObjRecord, formatFabricWeight } from '../utils/cleanArticle';
import { FastThumb, getMemHomeBootstrap, getMemArticlesList, fetchAndSeedHomeBootstrap, fetchFastObjectLabArticles } from '../utils/fastBoot';
import { getButtonMmChoices, resolvePriceForButtonMm, formatButtonCardPrice } from '../utils/buttonSizePricing';
const {
  width: SCREEN_WIDTH
} = Dimensions.get('window');
const SIDE_PAD = __R.IS_MINI ? 12 : 16;
const MAG_CARD_W = Math.round(SCREEN_WIDTH * 0.82);
const COMMENTARY_W = Math.round(SCREEN_WIDTH * 0.86);
const SLIDE_W = SCREEN_WIDTH;
const BUTTON_MM_OPTIONS = ['11.5mm', '12.5mm', '15mm', '18mm', '20mm', '23mm', '25mm'];
const isButtonProduct = prod => {
  const cat = String(prod?.item_category || '').toLowerCase();
  const art = String(prod?.article || '').trim().toUpperCase();
  return cat === 'button' || /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(art);
};
const isTrimProduct = prod => {
  const cat = String(prod?.item_category || '').toLowerCase();
  return isButtonProduct(prod) || cat === 'accessory';
};
const getFiberSwatchPalette = (comp = '') => {
  const s = String(comp).toLowerCase();
  if (/wool|wo\s*\d|울|cashmere/.test(s)) return {
    bg: '#EAE6DF',
    line: '#DDD7CC',
    tag: 'WOOL ARCHIVE',
    txt: '#3F3D39'
  };
  if (/nylon|ny\s*\d|나일론/.test(s)) return {
    bg: '#E8EEF4',
    line: '#D8E2EC',
    tag: 'TECH NYLON',
    txt: '#334155'
  };
  if (/linen|li\s*\d|리넨|hemp|organic|oc\s*\d/.test(s)) return {
    bg: '#EFECE3',
    line: '#E2DDD0',
    tag: 'NATURAL ECO',
    txt: '#4A453B'
  };
  if (/poly|p\s*\d|pe\s*\d|폴리|rayon/.test(s)) return {
    bg: '#ECEEF2',
    line: '#DFE3E9',
    tag: 'FLUID DRAPE',
    txt: '#374151'
  };
  return {
    bg: '#F3EFE9',
    line: '#E5DFD5',
    tag: 'COTTON ARCHIVE',
    txt: '#44403C'
  };
};
const cleanVal = v => {
  const s = String(v || '').trim();
  if (!s || s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') return '';
  return s;
};
const expandKeywordTokens = (rawKeyword = '') => {
  const s = String(rawKeyword).toLowerCase();
  const base = String(rawKeyword).split('|').map(k => k.trim()).filter(Boolean);
  const extra = [];
  if (s.includes('nylon') || s.includes('나일론')) extra.push('Ny 1', 'Ny 9', 'Ny 8', 'Ny 7', 'Ny 6');
  if (s.includes('cotton') || s.includes('코튼') || s.includes('면')) extra.push('C 100', 'C 9', 'C 8', 'CHAMBRAY');
  if (s.includes('poly') || s.includes('폴리') || s.includes('rayon')) extra.push('P 100', 'P 9', 'P 8', 'P 7', 'Ra 1');
  if (s.includes('eco') || s.includes('organic') || s.includes('linen') || s.includes('리넨')) extra.push('Oc 100', 'Li 1', 'Li 5', 'Tencel');
  if (s.includes('wool') || s.includes('울')) extra.push('Wo 1', 'Wo 9', 'Wo 8', 'Wo 7');
  if (s.includes('스판')) extra.push('Pu 1', 'Pu 2', 'Pu 3', 'Pu 4', 'Pu 5');
  return Array.from(new Set([...base, ...extra]));
};
const matchesKeyword = (prod, rawKeyword = '') => {
  const hay = [prod?.article, prod?.comp, prod?.brand, prod?.supplier, prod?.eco].filter(Boolean).join(' ').toLowerCase();
  if (!hay) return false;
  return expandKeywordTokens(rawKeyword).some(tk => hay.includes(tk.toLowerCase()));
};
const inferKeywordFromCaption = (text = '') => {
  const s = String(text).toLowerCase();
  if (/울|트위드|코트|헤링본|모직|테일러|wool|tweed/.test(s)) return 'Wool|울';
  if (/나일론|바람막이|아웃도어|경량|발수|기능성|nylon|sport/.test(s)) return 'Nylon|나일론';
  if (/린넨|리넨|오가닉|헴프|친환경|지속가능|내추럴|linen|organic|eco/.test(s)) return 'Linen|Organic|리넨|친환경';
  if (/실루엣|드레이프|스커트|슬랙스|셋업|레이온|시어|블라우스|drape|sheer|skirt/.test(s)) return 'Poly|Rayon|폴리|스판';
  return 'Cotton|코튼|면';
};
function transformObjectLabPostToArticle(post, brokenMap = {}) {
  let rawImages = [];
  if (Array.isArray(post?.images)) {
    rawImages = post.images;
  } else if (typeof post?.images === 'string' && post.images.trim().startsWith('[')) {
    try {
      rawImages = JSON.parse(post.images);
    } catch {
      rawImages = [];
    }
  }
  const validImages = rawImages.map(u => String(u || '').trim()).filter(u => (u.startsWith('http') || u.startsWith('data:image/')) && !brokenMap[u]);
  if (validImages.length === 0) return null;
  const rawContent = String(post?.content || '').trim();
  if (/^\(재발송\)|휴무\s*안내|연휴\s*배송\s*안내/i.test(rawContent)) return null;
  const explicitCodes = extractArticleCodesFromPost(post).filter(isValidFabricArticle).map(cleanObjArticle);
  const hashtags = [];
  const hashRgx = /#([가-힣a-zA-Z0-9_]{2,18})/g;
  let hm;
  while ((hm = hashRgx.exec(rawContent)) !== null) {
    const tag = hm[1];
    if (!/^(objecttex|objectlab|오브젝트텍스|오브젝트랩)$/i.test(tag) && !hashtags.includes(tag)) {
      hashtags.push(tag);
    }
  }
  const cleanedText = rawContent.replace(/\[원단:[^\]]+\]/g, '').replace(/https?:\/\/\S+/g, '').replace(/\r\n/g, '\n');
  const rawLines = cleanedText.split(/\n+/).map(line => line.replace(/(?:^|\s)#[가-힣a-zA-Z0-9_]+(?:\s+#[가-힣a-zA-Z0-9_]+){1,}\s*$/g, '').trim()).filter(line => line && !/^(#[가-힣a-zA-Z0-9_]+\s*)+$/.test(line));
  let title = 'OBJECT LAB 패브릭 & 트렌드 노트';
  let paragraphs = [];
  if (rawLines.length > 0) {
    const first = rawLines[0].replace(/^\[[^\]]+\]\s*/, '').trim();
    if (first.length <= 50) {
      title = first || title;
      paragraphs = rawLines.slice(1);
    } else {
      const sentMatch = first.match(/^(.{12,50}?[.!?])(?:\s+|$)/);
      if (sentMatch) {
        title = sentMatch[1].trim();
      } else {
        const cutSpace = first.slice(0, 44).lastIndexOf(' ');
        title = (cutSpace > 14 ? first.slice(0, cutSpace) : first.slice(0, 42)).trim() + '…';
      }
      paragraphs = rawLines;
    }
  }
  const excerpt = paragraphs.find(p => p.length >= 16) || paragraphs[0] || (validImages.length > 1 ? `슬라이드 화보 ${validImages.length}장으로 보는 시즌 소재 인사이트` : '');
  const d = post?.created_at ? new Date(post.created_at) : null;
  const dateLabel = d && !isNaN(d.getTime()) ? `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}` : 'OBJECT LAB';
  return {
    id: `objlab-${post.id}`,
    rawPost: post,
    sourceLabel: 'OBJECT LAB',
    dateLabel,
    title,
    excerpt,
    paragraphs,
    images: validImages,
    coverImage: validImages[0],
    slideCount: Math.max(validImages.length, Number(post?.slide_count || validImages.length)),
    hashtags: hashtags.slice(0, 5),
    explicitCodes,
    matchKeyword: inferKeywordFromCaption(rawContent)
  };
}
const formatFabricMetaLine = (prod, translateComp) => {
  const rawComp = cleanVal(prod?.comp);
  const comp = rawComp ? translateComp ? translateComp(rawComp) : rawComp : '';
  const weight = cleanVal(prod?.weight);
  const rawWidth = cleanVal(prod?.width || prod?.size_spec);
  const trim = isTrimProduct(prod);
  const width = rawWidth ? trim || rawWidth.includes('폭') || rawWidth.includes('mm') ? rawWidth : `폭 ${rawWidth}` : '';
  const parts = [comp, weight, width].filter(Boolean);
  if (parts.length > 0) return parts.join(' · ');
  if (trim) return prod?.sub_category || '옵션 선택 후 주문 가능';
  return cleanVal(prod?.brand || prod?.supplier) || '무료 스와치 신청 가능';
};
const formatRankStats = (row, compact = false) => {
  const brands = Math.max(1, Number(row.brand_count || 1));
  const scans = Number(row.scan_count || 0);
  const orders = Number(row.order_count || 0);
  if (compact) return scans > 0 ? `스캔 ${scans} · 발주 ${orders}` : `${brands}개사 픽 · 발주 ${orders}`;
  return scans > 0 ? `${brands}개사 픽 · 스캔 ${scans} · 발주 ${orders}` : `${brands}개사 픽 · 스와치 발주 ${orders}건`;
};
const TEXTURE_CHIPS = [{
  key: '',
  label: '전체'
}, {
  key: 'Nylon|나일론|Ny 1|Ny 9|Ny 8|Ny 7|Ny 6',
  label: '바스락 나일론'
}, {
  key: 'Cotton|면|코튼|C 100|C 9|C 8|CHAMBRAY',
  label: '고밀도 코튼'
}, {
  key: 'Poly|폴리|P 100|P 9|P 8|P 7',
  label: '셋업 폴리'
}, {
  key: 'Spandex|PU|Stretch|스판|Pu 1|Pu 2|Pu 3|Pu 4',
  label: '스판·텐션'
}, {
  key: 'Wool|울|Wo 1|Wo 9|Wo 8|Wo 7',
  label: '테일러드 울'
}, {
  key: 'Linen|리넨|Organic|Oc 100|친환경',
  label: '리넨·친환경'
}];
const DEFAULT_EDITORIALS = [{
  id: 'ed-1',
  issue_label: 'COMMENTARY 01',
  title: '바스락거리는 밀도의 미학, 나일론 아우터',
  editor_note: '간절기 아우터와 스포티 캐주얼에서 스와치 요청이 집중되는 나일론 라인업입니다. 매트한 광택과 탄탄한 밀도감을 스와치로 비교해 보세요.',
  filter_keyword: 'Nylon|나일론'
}, {
  id: 'ed-2',
  issue_label: 'COMMENTARY 02',
  title: '구김 없는 테일러링, 셋업 & 슬랙스',
  editor_note: '슬랙스와 자켓 셋업 기획 시 디자이너들이 반복 발주하는 우븐 라인업입니다. 무릎 나옴이 적고 드레이프성이 검증된 메인 품번을 모았습니다.',
  filter_keyword: 'Poly|Rayon|폴리|스판'
}, {
  id: 'ed-3',
  issue_label: 'COMMENTARY 03',
  title: '한 끗 다른 터치감, 고밀도 코튼 셔츠',
  editor_note: '베이직 셔츠일수록 원단 조직감이 브랜드의 감도를 결정합니다. 깔끔한 카라 각과 비침 없는 밀도를 잡아주는 스테디 코튼 품번입니다.',
  filter_keyword: 'Cotton|면|코튼'
}];
export default function ShowcaseView({
  navigation,
  scrollRef,
  onScrollOffsetChange
}) {
  const {
    cart = [],
    updateCart,
    translateComp,
    checkDuplicateArticle,
    toggleFavorite,
    isFavorite,
    addRecentProduct
  } = useContext(AppContext);
  const queryClient = useQueryClient();
  const {
    isPinned: isPinnedInBoard,
    togglePinInMoodboard
  } = useMoodboardStore();
  const [quickSearch, setQuickSearch] = useState('');
  const [vaultDeepQuery, setVaultDeepQuery] = useState('');
  const [unregModalOpen, setUnregModalOpen] = useState(false);
  const [metric, setMetric] = useState('all');
  const [period, setPeriod] = useState('30d');
  const [textureKey, setTextureKey] = useState('');
  const [showAllRanks, setShowAllRanks] = useState(false);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [brokenImgMap, setBrokenImgMap] = useState({});
  const [zoomImage, setZoomImage] = useState(null);
  const [activeArticle, setActiveArticle] = useState(null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [slideAspect, setSlideAspect] = useState(0.82);
  const [quickItem, setQuickItem] = useState(null);
  const [inlineQuickZoom, setInlineQuickZoom] = useState(null);
  const [sliderItem, setSliderItem] = useState(null);
  const [quickOrderType, setQuickOrderType] = useState('스와치');
  const [quickYards, setQuickYards] = useState(1);
  const [quickBtnMm, setQuickBtnMm] = useState('18mm');
  const [quickMemo, setQuickMemo] = useState('');
  const markBroken = uri => {
    if (!uri) return;
    setBrokenImgMap(prev => prev[uri] ? prev : {
      ...prev,
      [uri]: true
    });
  };

  // [핵심] 단일 부트스트랩 쿼리: 홈 전체 섹션을 1회 RPC(또는 디스크 스냅샷 0ms)로 동시 로드
  const {
    data: homeBoot
  } = useQuery({
    queryKey: ['home-showcase-bootstrap'],
    initialData: () => getMemHomeBootstrap() || undefined,
    staleTime: 1000 * 60 * 10,
    queryFn: () => fetchAndSeedHomeBootstrap(queryClient),
    retry: 0
  });

  // 1) @objectlab.kr 트렌드 아티클 (전용 디스크 캐시 0ms 복원 + 중복 경쟁 호출 원천 차단)
  const {
    data: rawObjectLabPosts = [],
    isLoading: isArticlesLoading
  } = useQuery({
    queryKey: ['showcase-objectlab-articles'],
    initialData: () => {
      const memArt = getMemArticlesList();
      if (memArt?.length) return memArt;
      const bootArt = getMemHomeBootstrap()?.articles;
      return bootArt?.length ? bootArt : undefined;
    },
    staleTime: 1000 * 60 * 10,
    queryFn: () => fetchFastObjectLabArticles(queryClient)
  });
  const effectiveRawPosts = rawObjectLabPosts?.length ? rawObjectLabPosts : homeBoot?.articles || [];
  const objectLabArticles = useMemo(() => {
    return (effectiveRawPosts || []).map(post => transformObjectLabPostToArticle(post, brokenImgMap)).filter(Boolean).slice(0, 12);
  }, [effectiveRawPosts, brokenImgMap]);
  useEffect(() => {
    if (!activeArticle?.id) return;
    setSlideIdx(0);
    setSlideAspect(0.82);

    // 홈 고속 로딩을 위해 표지 1장만 먼저 내려온 경우, 리더 오픈 즉시 나머지 슬라이드를 백그라운드 보충
    const postId = activeArticle?.rawPost?.id;
    if (!postId || activeArticle.images.length >= activeArticle.slideCount) return;
    let alive = true;
    (async () => {
      const {
        data
      } = await supabase.from('community_posts').select('images').eq('id', postId).maybeSingle();
      if (!alive || !data?.images) return;
      let rawImgs = Array.isArray(data.images) ? data.images : [];
      if (typeof data.images === 'string' && data.images.trim().startsWith('[')) {
        try {
          rawImgs = JSON.parse(data.images);
        } catch {}
      }
      const fullValid = rawImgs.map(u => String(u || '').trim()).filter(u => (u.startsWith('http') || u.startsWith('data:image/')) && !brokenImgMap[u]);
      if (fullValid.length > activeArticle.images.length) {
        setActiveArticle(prev => prev && prev.id === activeArticle.id ? {
          ...prev,
          images: fullValid,
          slideCount: fullValid.length
        } : prev);
      }
    })();
    return () => {
      alive = false;
    };
  }, [activeArticle?.id]);

  // 2) 패브릭 코멘터리 (부트스트랩 즉시 수신 + 직렬 재호출 차단)
  const editorials = homeBoot?.editorials?.length ? homeBoot.editorials : DEFAULT_EDITORIALS;
  const {
    data: fallbackDecks = {}
  } = useQuery({
    queryKey: ['commentary-balanced-decks'],
    initialData: () => homeBoot?.commentary_decks && Object.keys(homeBoot.commentary_decks).length > 0 ? homeBoot.commentary_decks : undefined,
    enabled: !homeBoot?.commentary_decks || Object.keys(homeBoot.commentary_decks).length === 0,
    staleTime: 1000 * 60 * 15,
    queryFn: async () => {
      const entries = await Promise.all(editorials.map(async ed => {
        const tokens = expandKeywordTokens(ed.filter_keyword).slice(0, 6);
        let qb = supabase.from('products').select('*').order('media_rank', {
          ascending: false
        }).limit(10);
        if (tokens.length > 0) {
          qb = qb.or(tokens.map(k => `comp.ilike.%${k}%,article.ilike.%${k}%`).join(','));
        }
        const {
          data
        } = await qb;
        const list = (data || []).map(sanitizeObjRecord).filter(p => isValidFabricArticle(p?.article)).slice(0, 6);
        return [String(ed.id), list];
      }));
      return Object.fromEntries(entries);
    }
  });
  const commentaryDecks = homeBoot?.commentary_decks && Object.keys(homeBoot.commentary_decks).length > 0 ? homeBoot.commentary_decks : fallbackDecks;

  // 3) 단추 · 부자재 모션 아카이브
  const {
    data: fallbackTrims = []
  } = useQuery({
    queryKey: ['showcase-trims-archive'],
    initialData: () => homeBoot?.trims?.length ? homeBoot.trims : undefined,
    enabled: !homeBoot?.trims?.length,
    staleTime: 1000 * 60 * 10,
    queryFn: async () => {
      const {
        data
      } = await supabase.from('products').select('*').in('item_category', ['button', 'accessory']).not('thumb', 'is', null).order('media_rank', {
        ascending: false
      }).limit(16);
      return (data || []).map(sanitizeObjRecord);
    }
  });
  const trimArchiveItems = homeBoot?.trims?.length ? homeBoot.trims : fallbackTrims;

  // 4) 인기 원단 스캔 · 발주 순위 (필터 변경 시에도 기존 리스트 유지하여 화면 덜컥거림 방지)
  const isDefaultRankFilter = period === '30d' && metric === 'all' && textureKey === '';
  const {
    data: rawRankingRows = [],
    isFetching: isRankFetching,
    refetch: refetchRankings
  } = useQuery({
    queryKey: ['fabric-rankings', period, metric, textureKey],
    initialData: () => isDefaultRankFilter && homeBoot?.rankings?.length ? homeBoot.rankings : undefined,
    placeholderData: prev => prev || (homeBoot?.rankings?.length ? homeBoot.rankings : undefined),
    staleTime: 1000 * 60 * 10,
    queryFn: async () => {
      const {
        data,
        error
      } = await supabase.rpc('get_fabric_rankings', {
        p_period: period,
        p_metric: metric,
        p_keyword: textureKey,
        p_limit: 32
      });
      if (!error && Array.isArray(data) && data.length > 0) return data;
      let qb = supabase.from('products').select('*').order('media_rank', {
        ascending: false
      }).limit(24);
      if (textureKey) qb = qb.ilike('comp', `%${textureKey.split('|')[0]}%`);
      const {
        data: prods
      } = await qb;
      return (prods || []).map((p, idx) => ({
        rank_num: idx + 1,
        article: cleanObjArticle(p.article),
        scan_count: 0,
        order_count: Math.max(1, 10 - Math.floor(idx / 2)),
        brand_count: Math.max(1, 7 - Math.floor(idx / 3)),
        product: sanitizeObjRecord(p)
      }));
    }
  });
  const rankingRows = useMemo(() => {
    return (rawRankingRows || []).filter(r => isValidFabricArticle(r?.article)).slice(0, 30).map((r, idx) => ({
      ...r,
      rank_num: idx + 1,
      article: cleanObjArticle(r.article),
      product: sanitizeObjRecord(r.product || {})
    }));
  }, [rawRankingRows]);
  const {
    data: taggedArticleProducts = []
  } = useQuery({
    staleTime: 1000 * 60 * 10,
    queryKey: ['article-tagged-products', activeArticle?.id],
    enabled: Boolean(activeArticle?.explicitCodes?.length),
    queryFn: async () => {
      const codes = activeArticle.explicitCodes;
      const {
        data
      } = await supabase.from('products').select('*').in('article', codes);
      return (data || []).map(sanitizeObjRecord);
    }
  });
  const quickItemMedia = useEnrichedFabricMedia(quickItem);
  const productThumbMap = useMemo(() => {
    const map = {};
    rankingRows.forEach(r => {
      if (r.product?.thumb) map[String(r.article).toUpperCase()] = r.product.thumb;
    });
    Object.values(commentaryDecks).flat().forEach(p => {
      if (p?.thumb) map[String(cleanObjArticle(p.article)).toUpperCase()] = p.thumb;
    });
    return map;
  }, [rankingRows, commentaryDecks]);
  const resolveThumb = (prodOrCode, explicit) => {
    const code = typeof prodOrCode === 'string' ? cleanObjArticle(prodOrCode).toUpperCase() : cleanObjArticle(prodOrCode?.article || '').toUpperCase();
    const candidate = explicit || prodOrCode?.thumb || productThumbMap[code] || null;
    return candidate && !brokenImgMap[candidate] ? candidate : null;
  };
  const articleMatchedFabrics = useMemo(() => {
    if (!activeArticle) return [];
    const unique = new Map();
    taggedArticleProducts.forEach(p => {
      const c = cleanObjArticle(p?.article || '').toUpperCase();
      if (c && !isTrimProduct(p)) unique.set(c, p);
    });
    const kw = activeArticle.matchKeyword || 'Cotton';
    const pool = [...Object.values(commentaryDecks).flat(), ...rankingRows.map(r => ({
      ...r.product,
      article: r.article
    }))];
    pool.forEach(p => {
      const code = cleanObjArticle(p?.article || '').toUpperCase();
      if (code && !unique.has(code) && matchesKeyword(p, kw)) {
        unique.set(code, p);
      }
    });
    const list = Array.from(unique.values());
    return (list.length >= 2 ? list : rankingRows.map(r => ({
      ...r.product,
      article: r.article
    }))).slice(0, 4);
  }, [activeArticle, taggedArticleProducts, rankingRows, commentaryDecks]);
  const buildCartPayload = (prodObj, orderType = '스와치', yards = 1, memo = '', btnMm = '') => {
    const trim = isTrimProduct(prodObj);
    const isBtn = isButtonProduct(prodObj);
    const effectiveType = trim ? '주문' : orderType;
    const effectiveUnit = trim ? 'PCS' : prodObj.unit || 'M';
    const finalMemo = memo.trim();
    return {
      ...sanitizeObjRecord(prodObj),
      thumb: resolveThumb(prodObj) || quickItemMedia?.thumb || null,
      cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      priceNum: isBtn ? resolvePriceForButtonMm(btnMm, prodObj, quickItemMedia) : Number(prodObj.price || prodObj.priceNum || quickItemMedia?.price || 0),
      orderType: effectiveType,
      unit: effectiveUnit,
      estYards: effectiveType === '스와치' ? 1 : yards,
      selectedSize: isBtn && btnMm ? btnMm : undefined,
      project: '기본 보관함',
      itemMemo: finalMemo,
      inqPrice: !(Number(prodObj.price || prodObj.priceNum || quickItemMedia?.price) > 0),
      inqStock: false
    };
  };
  const handleToggleSwatch = prodObj => {
    if (isTrimProduct(prodObj)) {
      openQuickDetail(prodObj);
      return;
    }
    const code = cleanObjArticle(prodObj?.article || '').toUpperCase();
    if (!code) return;
    const inCart = cart.some(c => cleanObjArticle(c.article || '').toUpperCase() === code && (c.orderType || '스와치') === '스와치');
    if (inCart) {
      Haptics.selectionAsync();
      updateCart(cart.filter(c => !(cleanObjArticle(c.article || '').toUpperCase() === code && (c.orderType || '스와치') === '스와치')));
      return;
    }
    const prevDate = checkDuplicateArticle?.(code);
    if (prevDate) {
      Alert.alert('과거 스와치 신청 이력', `${prevDate}에 신청하셨던 품번입니다. 다시 담을까요?`, [{
        text: '취소',
        style: 'cancel'
      }, {
        text: '담기',
        onPress: () => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          updateCart([buildCartPayload(prodObj), ...cart]);
        }
      }]);
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      updateCart([buildCartPayload(prodObj), ...cart]);
    }
  };
  const handleBatchAddSwatches = (list = [], label = '추천 원단') => {
    const missing = list.filter(p => !isTrimProduct(p) && !cart.some(c => cleanObjArticle(c.article || '').toUpperCase() === cleanObjArticle(p.article || '').toUpperCase() && (c.orderType || '스와치') === '스와치'));
    if (missing.length === 0) {
      Alert.alert('안내', '추천 원단이 이미 모두 장바구니에 담겨 있습니다.');
      return;
    }
    const items = missing.map(p => buildCartPayload(p, '스와치', 1));
    updateCart([...items, ...cart]);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert('스와치 일괄 담기', `${label} ${items.length}종을 장바구니에 담았습니다.`);
  };
  const openQuickDetail = rowOrProd => {
    const rawProd = rowOrProd?.product ? {
      ...rowOrProd.product,
      article: rowOrProd.article,
      _rankMeta: rowOrProd
    } : rowOrProd;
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
  const submitQuickCatalogSearch = () => {
    const q = quickSearch.trim();
    Keyboard.dismiss();
    setQuickSearch('');
    if (!q) {
      navigation.navigate('Search');
      return;
    }
    if (/^(?:[A-Z]{2,5}-)?OBJ\d{2,4}$/i.test(q)) {
      setVaultDeepQuery(q);
      return;
    }
    navigation.navigate('Search', {
      externalSearch: q
    });
  };
  const handlePullRefresh = async () => {
    setIsManualRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const refreshWork = Promise.allSettled([fetchFastObjectLabArticles(queryClient), fetchAndSeedHomeBootstrap(queryClient), !isDefaultRankFilter ? refetchRankings() : Promise.resolve()]);
    await Promise.race([refreshWork, new Promise(resolve => setTimeout(resolve, 380))]);
    setIsManualRefreshing(false);
  };
  const renderTactileFabricTile = (prod, showCode = true) => {
    const pal = getFiberSwatchPalette(prod?.comp);
    return <View style={[st.tactileTile, {
      backgroundColor: pal.bg
    }]}>
        <View style={[st.weaveLineH, {
        backgroundColor: pal.line,
        top: '30%'
      }]} />
        <View style={[st.weaveLineH, {
        backgroundColor: pal.line,
        top: '65%'
      }]} />
        <View style={[st.weaveLineV, {
        backgroundColor: pal.line,
        left: '34%'
      }]} />
        <View style={[st.weaveLineV, {
        backgroundColor: pal.line,
        left: '68%'
      }]} />
        <Text style={[st.tactileFiberTag, {
        color: pal.txt
      }]}>{pal.tag}</Text>
        {showCode && prod?.article ? <Text numberOfLines={1} style={[st.tactileCodeTxt, {
        color: pal.txt
      }]}>
            {cleanObjArticle(prod.article)}
          </Text> : null}
      </View>;
  };
  const top1 = rankingRows[0] || null;
  const top2And3 = rankingRows.slice(1, 3);
  const listRanks = showAllRanks ? rankingRows.slice(3, 30) : rankingRows.slice(3, 10);
  return <View style={{
    flex: 1,
    backgroundColor: '#F8F9FA'
  }}>
      <ScrollView ref={scrollRef} onScroll={e => onScrollOffsetChange?.(e.nativeEvent.contentOffset.y)} scrollEventThrottle={16} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{
      paddingBottom: 120
    }} refreshControl={<RefreshControl refreshing={isManualRefreshing} onRefresh={handlePullRefresh} tintColor="#111827" />}>
        {/* 상단 검색 & 바로가기 */}
        <View style={st.slimTopWrap}>
          <View style={st.slimSearchBar}>
            <Ionicons name="search" size={16} color="#9CA3AF" />
            <TextInput style={st.slimSearchInput} placeholder="품번 · 스팟(OBJ039) · 소재 검색" placeholderTextColor="#9CA3AF" value={quickSearch} onChangeText={setQuickSearch} autoCapitalize="characters" autoCorrect={false} returnKeyType="search" onSubmitEditing={submitQuickCatalogSearch} />
            {quickSearch.length > 0 && <TouchableOpacity onPress={submitQuickCatalogSearch} style={st.slimSearchBtn}>
                <Text style={{
              color: '#FFFFFF',
              fontSize: 11,
              fontWeight: '700'
            }}>검색</Text>
              </TouchableOpacity>}
          </View>

          <TouchableOpacity style={st.slimIconPill} onPress={() => navigation.navigate('Reservation')}>
            <Ionicons name="calendar-outline" size={14} color="#111827" />
            <Text style={st.slimIconPillTxt}>쇼룸예약</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[st.slimIconPill, {
          backgroundColor: '#FFF4ED',
          borderColor: '#FED7AA'
        }]} onPress={() => setUnregModalOpen(true)}>
            <Ionicons name="camera-outline" size={14} color="#EA580C" />
            <Text style={[st.slimIconPillTxt, {
            color: '#EA580C'
          }]}>스와치신청</Text>
          </TouchableOpacity>
        </View>

        {/* 0-1. 의류 아이템·목적별 8대 비주얼 숏컷 */}
        <QuickSourcingGrid navigation={navigation} onOpenSpotVault={() => setVaultDeepQuery('OBJ')} />

        {/* 0-2. '+' 핀 태그 원단×부자재 매칭 룩북 */}
        <ShoppableLookbookSection navigation={navigation} onOpenProductDetail={prod => openQuickDetail(prod)} onToggleSwatch={prod => handleToggleSwatch(prod)} />

        {/* 1. @objectlab.kr 기반 인앱 트렌드 & 소재 아티클 (레이아웃 점프 방지 고정 슬롯) */}
        {(objectLabArticles.length > 0 || isArticlesLoading) && <View style={st.sectionWrap}>
            <View style={st.sectionHeaderRow}>
              <View>
                <Text style={st.eyebrowTxt}>OBJECT LAB ARCHIVE</Text>
                <Text style={st.sectionTitle}>트렌드 & 소재 아티클</Text>
              </View>
              <Text style={{
            fontSize: 11.5,
            color: '#6B7280',
            fontWeight: '600'
          }}>
                @objectlab.kr 연동
              </Text>
            </View>

            {objectLabArticles.length === 0 ? <View style={{
          flexDirection: 'row',
          paddingHorizontal: SIDE_PAD,
          gap: 12
        }}>
                <View style={[st.magEditorialCard, {
            height: 318,
            backgroundColor: '#FFFFFF'
          }]}>
                  <View style={[st.magCoverWrap, {
              backgroundColor: '#EFEFEF'
            }]} />
                  <View style={{
              padding: 14,
              gap: 8
            }}>
                    <View style={{
                width: '75%',
                height: 15,
                borderRadius: 5,
                backgroundColor: '#F3F4F6'
              }} />
                    <View style={{
                width: '92%',
                height: 12,
                borderRadius: 5,
                backgroundColor: '#F3F4F6'
              }} />
                  </View>
                </View>
              </View> : <ScrollView horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={MAG_CARD_W + 12} contentContainerStyle={{
          paddingHorizontal: SIDE_PAD,
          gap: 12
        }}>
                {objectLabArticles.map((art, artIdx) => <TouchableOpacity key={art.id} activeOpacity={0.88} style={st.magEditorialCard} onPress={() => {
            Haptics.selectionAsync();
            setActiveArticle(art);
          }}>
                    <View style={st.magCoverWrap}>
                      <FastThumb uri={art.coverImage} priority={artIdx < 3 ? 'high' : 'normal'} style={st.fullImg} contentFit="cover" onBrokenOriginal={() => markBroken(art.coverImage)} />
                      <View style={st.magTopBadgeRow}>
                        <View style={st.magSourcePill}>
                          <Text style={st.magSourceTxt}>OBJECT LAB</Text>
                        </View>
                      </View>
                      {art.slideCount > 1 && <View style={st.slideCountPill}>
                          <Ionicons name="copy-outline" size={11} color="#FFFFFF" />
                          <Text style={st.slideCountTxt}>{art.slideCount}</Text>
                        </View>}
                    </View>

                    <View style={st.magTextBody}>
                      <Text numberOfLines={2} lineBreakStrategyIOS="hangul-word" style={st.magCardTitle}>
                        {art.title}
                      </Text>

                      {art.excerpt ? <Text numberOfLines={2} lineBreakStrategyIOS="hangul-word" style={st.magCardExcerpt}>
                          {art.excerpt}
                        </Text> : null}

                      <View style={st.magCardFooter}>
                        <Text style={st.magReadTimeTxt}>{art.dateLabel}</Text>
                        <Text style={st.magReadCta}>아티클 읽기 ›</Text>
                      </View>
                    </View>
                  </TouchableOpacity>)}
              </ScrollView>}
          </View>}

        {/* 2. 쇼룸 보유 스팟 원단 */}
        <MyActiveSpotHoldsBanner navigation={navigation} />
        <DeadstockVaultSection productThumbMap={productThumbMap} externalOpenQuery={vaultDeepQuery} onClearExternalQuery={() => setVaultDeepQuery('')} />

        {/* 3. 실무자를 위한 패브릭 코멘터리 */}
        <View style={st.sectionWrap}>
          <View style={st.sectionHeaderRow}>
            <View>
              <Text style={st.eyebrowTxt}>FABRIC COMMENTARY</Text>
              <Text style={st.sectionTitle}>실무자를 위한 패브릭 코멘터리</Text>
            </View>
            <TouchableOpacity onPress={() => {
            Haptics.selectionAsync();
            navigation.navigate('CommentaryMagazine');
          }}>
              <Text style={[st.moreLinkTxt, {
              color: '#EA580C',
              fontWeight: '700'
            }]}>
                코멘터리 매거진 ›
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={COMMENTARY_W + 12} contentContainerStyle={{
          paddingHorizontal: SIDE_PAD,
          gap: 12
        }}>
            {editorials.map((ed, idx) => {
            const matched = commentaryDecks[String(ed.id)] || [];
            const preview3 = matched.slice(0, 3);
            const numMatch = String(ed.issue_label || '').match(/\d+/);
            const badgeTxt = `COMMENTARY ${numMatch ? numMatch[0].padStart(2, '0') : String(idx + 1).padStart(2, '0')}`;
            const goMagazine = () => {
              Haptics.selectionAsync();
              navigation.navigate('CommentaryMagazine', {
                editorial: ed,
                initialEditorial: ed,
                editorialId: ed.id,
                initialEditorialId: ed.id,
                id: ed.id
              });
            };
            return <View key={ed.id} style={st.commentaryCard}>
                  <TouchableOpacity activeOpacity={0.9} style={st.collageWrap} onPress={goMagazine}>
                    <View style={{
                  flex: 1.35,
                  backgroundColor: '#F3F4F6'
                }}>
                      {resolveThumb(preview3[0]) ? <FastThumb uri={resolveThumb(preview3[0])} style={st.fullImg} contentFit="cover" onBrokenOriginal={() => markBroken(resolveThumb(preview3[0]))} /> : renderTactileFabricTile(preview3[0] || {
                    article: 'OBJECT',
                    comp: ed.filter_keyword
                  })}
                      {preview3[0]?.article && <View style={st.collageCodePill}>
                          <Text style={st.collageCodeTxt}>{cleanObjArticle(preview3[0].article)}</Text>
                        </View>}
                    </View>
                    <View style={{
                  flex: 1,
                  gap: 1.5
                }}>
                      {[preview3[1], preview3[2]].map((p, sIdx) => <View key={p?.article || sIdx} style={{
                    flex: 1,
                    backgroundColor: '#F3F4F6'
                  }}>
                          {resolveThumb(p) ? <FastThumb uri={resolveThumb(p)} style={st.fullImg} contentFit="cover" onBrokenOriginal={() => markBroken(resolveThumb(p))} /> : renderTactileFabricTile(p || {
                      article: 'SWATCH',
                      comp: ed.filter_keyword
                    })}
                        </View>)}
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity activeOpacity={0.86} style={st.commentaryBody} onPress={goMagazine}>
                    <View style={st.rowBetween}>
                      <View style={st.orangeSoftBadge}>
                        <Text style={st.orangeSoftBadgeTxt}>{badgeTxt}</Text>
                      </View>
                      <Text style={{
                    fontSize: 11,
                    color: '#6B7280',
                    fontWeight: '600'
                  }}>
                        큐레이션 {matched.length || 3}종
                      </Text>
                    </View>
                    <Text numberOfLines={2} lineBreakStrategyIOS="hangul-word" style={st.commentaryTitle}>
                      {String(ed.title || '').replace(/\n/g, ' ')}
                    </Text>
                    <Text numberOfLines={2} lineBreakStrategyIOS="hangul-word" style={st.commentaryDesc}>
                      {ed.editor_note || ed.subtitle}
                    </Text>
                  </TouchableOpacity>

                  {preview3.length > 0 && <View style={st.embeddedList}>
                      {preview3.map(prod => {
                  const thumb = resolveThumb(prod);
                  const codeClean = cleanObjArticle(prod.article);
                  const inCart = cart.some(c => cleanObjArticle(c.article || '').toUpperCase() === codeClean.toUpperCase() && (c.orderType || '스와치') === '스와치');
                  return <TouchableOpacity key={codeClean} style={st.embeddedRow} onPress={() => openQuickDetail(prod)}>
                            <View style={st.embeddedThumb}>
                              {thumb ? <FastThumb uri={thumb} style={st.fullImg} contentFit="cover" onBrokenOriginal={() => markBroken(thumb)} /> : renderTactileFabricTile(prod, false)}
                            </View>
                            <View style={{
                      flex: 1,
                      marginRight: 8
                    }}>
                              <Text numberOfLines={1} style={st.embeddedCode}>{codeClean}</Text>
                              <Text numberOfLines={1} style={st.embeddedSpec}>
                                {formatFabricMetaLine(prod, translateComp)}
                              </Text>
                            </View>
                            <TouchableOpacity style={[st.miniSwatchBtn, inCart && st.btnDarkOn]} onPress={() => handleToggleSwatch(prod)}>
                              <Text style={[st.miniSwatchBtnTxt, inCart && {
                        color: '#FFFFFF'
                      }]}>
                                {inCart ? '담김' : '+ 스와치'}
                              </Text>
                            </TouchableOpacity>
                          </TouchableOpacity>;
                })}
                    </View>}

                  <View style={st.commentaryFooter}>
                    <TouchableOpacity style={st.commentaryMoreBtn} onPress={goMagazine}>
                      <Text style={st.commentaryMoreTxt}>코멘터리 전문 읽기 ›</Text>
                    </TouchableOpacity>
                    {matched.length > 0 && <TouchableOpacity style={st.commentaryBatchBtn} onPress={() => handleBatchAddSwatches(matched, '코멘터리 원단')}>
                        <Text style={st.commentaryBatchTxt}>+ 전체 담기</Text>
                      </TouchableOpacity>}
                  </View>
                </View>;
          })}
          </ScrollView>
        </View>

        {/* 3.5 단추 · 부자재 모션 아카이브 (주문전용 표기 반영) */}
        {trimArchiveItems.length > 0 && <View style={st.sectionWrap}>
            <View style={st.sectionHeaderRow}>
              <View>
                <Text style={st.eyebrowTxt}>BUTTON & ACCESSORY</Text>
                <Text style={st.sectionTitle}>단추 · 부자재 모션 아카이브</Text>
              </View>
              <TouchableOpacity onPress={() => navigation.navigate('Search', {
            externalCategory: 'button'
          })}>
                <Text style={[st.moreLinkTxt, {
              color: '#EA580C',
              fontWeight: '700'
            }]}>전체 부자재 ›</Text>
              </TouchableOpacity>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{
          paddingHorizontal: SIDE_PAD,
          gap: 10
        }}>
              {trimArchiveItems.map(item => <TouchableOpacity key={`${item.item_category}-${item.id || item.article}`} activeOpacity={0.88} style={st.trimArchiveCard} onPress={() => openQuickDetail(item)}>
                  <TouchableOpacity activeOpacity={0.9} style={st.trimArchiveThumb} onPress={() => {
              Haptics.selectionAsync();
              setSliderItem(item);
            }}>
                    <FastThumb uri={item.thumb} style={st.fullImg} contentFit="cover" />
                    {item.video_url ? <View style={st.trimVideoBadge}>
                        <Ionicons name="play" size={9} color="#FFFFFF" />
                      </View> : null}
                  </TouchableOpacity>

                  <Text numberOfLines={1} style={{
              fontSize: 10,
              fontWeight: '800',
              color: '#EA580C',
              marginTop: 7
            }}>
                    {item.sub_category || (item.item_category === 'button' ? 'BUTTON' : 'ACCESSORY')}
                  </Text>
                  <Text numberOfLines={1} style={{
              fontSize: 14,
              fontWeight: '800',
              color: '#111827',
              marginTop: 1
            }}>
                    {cleanObjArticle(item.article)}
                  </Text>
                  <Text numberOfLines={1} style={{
              fontSize: 11,
              color: '#4B5563',
              marginTop: 2
            }}>
                    {formatButtonCardPrice(item) !== '단가 문의' ? formatButtonCardPrice(item) : '단가 문의'}
                  </Text>
                </TouchableOpacity>)}
            </ScrollView>
          </View>}

        {/* 4. 인기 원단 스캔 · 발주 순위 */}
        <View style={st.rankingWhiteHeader}>
          <View style={st.sectionHeaderRow}>
            <View>
              <Text style={st.eyebrowTxt}>TREND RANKING</Text>
              <Text style={st.sectionTitle}>인기 원단 스캔 · 발주 순위</Text>
            </View>
            <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8
          }}>
              {isRankFetching && <ActivityIndicator size="small" color="#EA580C" />}
              {textureKey ? <TouchableOpacity onPress={() => setTextureKey('')} style={st.orangeSoftBadge}>
                  <Text style={st.orangeSoftBadgeTxt}>초기화</Text>
                </TouchableOpacity> : null}
            </View>
          </View>

          <View style={st.periodSegWrap}>
            {[{
            key: '7d',
            m: 'all',
            label: '주간 인기'
          }, {
            key: '30d',
            m: 'all',
            label: '월간 인기'
          }, {
            key: '90d',
            m: 'all',
            label: '시즌 누적'
          }, {
            key: '30d',
            m: 'rising',
            label: '급상승 ▲'
          }].map(tab => {
            const active = period === tab.key && metric === tab.m;
            return <TouchableOpacity key={tab.label} style={[st.periodSegBtn, active && st.periodSegBtnOn]} onPress={() => {
              Haptics.selectionAsync();
              setPeriod(tab.key);
              setMetric(tab.m);
            }}>
                  <Text style={[st.periodSegTxt, tab.m === 'rising' && !active && {
                color: '#EA580C'
              }, active && st.periodSegTxtOn]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>;
          })}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{
          paddingHorizontal: SIDE_PAD,
          gap: 6,
          marginTop: 9,
          marginBottom: 12
        }}>
            {TEXTURE_CHIPS.map(tc => {
            const on = textureKey === tc.key;
            return <TouchableOpacity key={tc.label} style={[st.filterChip, on && st.btnDarkOn]} onPress={() => {
              Haptics.selectionAsync();
              setTextureKey(on && tc.key !== '' ? '' : tc.key);
            }}>
                  <Text style={[st.filterChipTxt, on && {
                color: '#FFFFFF'
              }]}>{tc.label}</Text>
                </TouchableOpacity>;
          })}
          </ScrollView>
        </View>

        <View style={{
        paddingHorizontal: SIDE_PAD,
        paddingTop: 12
      }}>
          {rankingRows.length === 0 ? <View style={{
          paddingVertical: 40,
          alignItems: 'center'
        }}>
              <ActivityIndicator color="#111827" />
            </View> : <>
              {top1 && (() => {
            const code1 = cleanObjArticle(top1.article);
            const prod = {
              ...top1.product,
              article: code1
            };
            const thumb = resolveThumb(prod);
            const fav = isFavorite?.(code1);
            const inCart = cart.some(c => cleanObjArticle(c.article || '').toUpperCase() === code1.toUpperCase() && (c.orderType || '스와치') === '스와치');
            return <TouchableOpacity style={st.top1Card} activeOpacity={0.88} onPress={() => openQuickDetail(top1)}>
                    <TouchableOpacity style={st.top1Thumb} activeOpacity={0.9} onPress={() => {
                Haptics.selectionAsync();
                setSliderItem(prod);
              }}>
                      {thumb ? <FastThumb uri={thumb} style={st.fullImg} contentFit="cover" onBrokenOriginal={() => markBroken(thumb)} /> : renderTactileFabricTile(prod, true)}
                      <View style={st.rank1Pill}>
                        <Text style={st.rank1PillTxt}>1위</Text>
                      </View>
                    </TouchableOpacity>

                    <View style={{
                flex: 1,
                justifyContent: 'space-between'
              }}>
                      <View>
                        <View style={st.rowBetween}>
                          <Text numberOfLines={1} style={st.supplierTxt}>
                            {cleanVal(prod.brand || prod.supplier) || 'OBJECT'}
                          </Text>
                          <TouchableOpacity onPress={() => toggleFavorite?.(prod)}>
                            <Ionicons name={fav ? 'heart' : 'heart-outline'} size={18} color={fav ? '#DC2626' : '#9CA3AF'} />
                          </TouchableOpacity>
                        </View>
                        <Text numberOfLines={1} style={st.top1Code}>{code1}</Text>
                        <Text numberOfLines={1} style={st.specMainTxt}>
                          {formatFabricMetaLine(prod, translateComp)}
                        </Text>
                      </View>

                      <View style={[st.rowBetween, {
                  marginTop: 8
                }]}>
                        <Text numberOfLines={1} style={st.statSubTxt}>{formatRankStats(top1)}</Text>
                        <TouchableOpacity style={[st.swatchBtn, inCart && st.btnDarkOn]} onPress={() => handleToggleSwatch(prod)}>
                          <Text style={[st.swatchBtnTxt, inCart && {
                      color: '#FFFFFF'
                    }]}>
                            {inCart ? '담김' : '+ 스와치'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </TouchableOpacity>;
          })()}

              {top2And3.length > 0 && <View style={st.dualRow}>
                  {top2And3.map(row => {
              const codeClean = cleanObjArticle(row.article);
              const prod = {
                ...row.product,
                article: codeClean
              };
              const thumb = resolveThumb(prod);
              const inCart = cart.some(c => cleanObjArticle(c.article || '').toUpperCase() === codeClean.toUpperCase() && (c.orderType || '스와치') === '스와치');
              return <TouchableOpacity key={`${row.rank_num}-${codeClean}`} style={st.dualCard} activeOpacity={0.88} onPress={() => openQuickDetail(row)}>
                        <TouchableOpacity activeOpacity={0.9} style={st.dualThumb} onPress={() => {
                  Haptics.selectionAsync();
                  setSliderItem(prod);
                }}>
                          {thumb ? <FastThumb uri={thumb} style={st.fullImg} contentFit="cover" onBrokenOriginal={() => markBroken(thumb)} /> : renderTactileFabricTile(prod, true)}
                          <View style={st.rankSubPill}>
                            <Text style={st.rankSubPillTxt}>{row.rank_num}위</Text>
                          </View>
                        </TouchableOpacity>

                        <Text numberOfLines={1} style={st.dualCode}>{codeClean}</Text>
                        <Text numberOfLines={1} style={st.specMainTxt}>
                          {formatFabricMetaLine(prod, translateComp)}
                        </Text>

                        <View style={[st.rowBetween, {
                  marginTop: 8
                }]}>
                          <Text numberOfLines={1} style={st.statSubTxt}>{formatRankStats(row, true)}</Text>
                          <TouchableOpacity style={[st.miniSwatchBtn, inCart && st.btnDarkOn]} onPress={() => handleToggleSwatch(prod)}>
                            <Text style={[st.miniSwatchBtnTxt, inCart && {
                      color: '#FFFFFF'
                    }]}>
                              {inCart ? '담김' : '+담기'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </TouchableOpacity>;
            })}
                </View>}

              {listRanks.map(row => {
            const codeClean = cleanObjArticle(row.article);
            const prod = {
              ...row.product,
              article: codeClean
            };
            const thumb = resolveThumb(prod);
            const inCart = cart.some(c => cleanObjArticle(c.article || '').toUpperCase() === codeClean.toUpperCase() && (c.orderType || '스와치') === '스와치');
            return <TouchableOpacity key={`${row.rank_num}-${codeClean}`} style={st.listCard} activeOpacity={0.88} onPress={() => openQuickDetail(row)}>
                    <Text style={st.listRankNum}>{row.rank_num}</Text>
                    <TouchableOpacity activeOpacity={0.9} style={st.listThumb} onPress={() => {
                Haptics.selectionAsync();
                setSliderItem(prod);
              }}>
                      {thumb ? <FastThumb uri={thumb} style={st.fullImg} contentFit="cover" onBrokenOriginal={() => markBroken(thumb)} /> : renderTactileFabricTile(prod, false)}
                    </TouchableOpacity>
                    <View style={{
                flex: 1,
                marginRight: 8
              }}>
                      <Text numberOfLines={1} style={st.listCode}>{codeClean}</Text>
                      <Text numberOfLines={1} style={st.specMainTxt}>
                        {formatFabricMetaLine(prod, translateComp)}
                      </Text>
                      <Text numberOfLines={1} style={st.statSubTxt}>{formatRankStats(row)}</Text>
                    </View>
                    <TouchableOpacity style={[st.swatchBtn, inCart && st.btnDarkOn]} onPress={() => handleToggleSwatch(prod)}>
                      <Text style={[st.swatchBtnTxt, inCart && {
                  color: '#FFFFFF'
                }]}>
                        {inCart ? '담김' : '+ 스와치'}
                      </Text>
                    </TouchableOpacity>
                  </TouchableOpacity>;
          })}

              {rankingRows.length > 10 && <TouchableOpacity style={st.expandBtn} onPress={() => {
            Haptics.selectionAsync();
            setShowAllRanks(!showAllRanks);
          }}>
                  <Text style={st.expandBtnTxt}>
                    {showAllRanks ? 'TOP 10만 접기' : `TOP ${rankingRows.length} 전체 순위 더보기`}
                  </Text>
                  <Ionicons name={showAllRanks ? 'chevron-up' : 'chevron-down'} size={15} color="#4B5563" />
                </TouchableOpacity>}
            </>}
        </View>
      </ScrollView>

      {/* @objectlab.kr 멀티 슬라이드 화보 + 전문 인앱 매거진 리더 */}
      <Modal visible={Boolean(activeArticle)} animationType="slide" onRequestClose={() => setActiveArticle(null)}>
        <SafeAreaView style={{
        flex: 1,
        backgroundColor: '#FFFFFF'
      }}>
          {activeArticle && <>
              <View style={st.readerTopBar}>
                <TouchableOpacity onPress={() => setActiveArticle(null)} style={{
              padding: 4
            }}>
                  <Ionicons name="chevron-back" size={24} color="#111827" />
                </TouchableOpacity>
                <Text numberOfLines={1} style={st.readerTopLabel}>
                  OBJECT LAB · {activeArticle.dateLabel}
                </Text>
                <View style={{
              width: 28
            }} />
              </View>

              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{
            paddingBottom: 48
          }}>
                <View style={{
              backgroundColor: '#F8F9FA',
              borderBottomWidth: 1,
              borderBottomColor: '#EAECEF'
            }}>
                  <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={e => {
                const nextIdx = Math.round(e.nativeEvent.contentOffset.x / SLIDE_W);
                setSlideIdx(nextIdx);
              }}>
                    {activeArticle.images.map((imgUri, idx) => <TouchableOpacity key={`${imgUri}-${idx}`} activeOpacity={0.94} style={{
                  width: SLIDE_W,
                  aspectRatio: slideAspect,
                  backgroundColor: '#F8F9FA'
                }} onPress={() => setZoomImage(imgUri)}>
                        <Image source={{
                    uri: imgUri
                  }} cachePolicy="memory-disk" style={st.fullImg} contentFit="contain" transition={80} onLoad={e => {
                    if (idx === 0 && e?.source?.width > 0 && e?.source?.height > 0) {
                      setSlideAspect(Math.min(1.45, Math.max(0.72, e.source.width / e.source.height)));
                    }
                  }} onError={() => markBroken(imgUri)} />
                      </TouchableOpacity>)}
                  </ScrollView>

                  {activeArticle.images.length > 1 && <View style={st.carouselCounterPill}>
                      <Text style={st.carouselCounterTxt}>
                        {slideIdx + 1} / {activeArticle.images.length}
                      </Text>
                    </View>}
                </View>

                {activeArticle.images.length > 1 && <View style={st.dotRow}>
                    {activeArticle.images.map((_, idx) => <View key={`dot-${idx}`} style={[st.dotItem, idx === slideIdx && st.dotItemActive]} />)}
                  </View>}

                <View style={{
              paddingHorizontal: 20,
              paddingTop: 20
            }}>
                  <View style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                marginBottom: 8
              }}>
                    <View style={st.orangeSoftBadge}>
                      <Text style={st.orangeSoftBadgeTxt}>OBJECT LAB</Text>
                    </View>
                    <Text style={{
                  fontSize: 11.5,
                  fontWeight: '600',
                  color: '#9CA3AF'
                }}>
                      {activeArticle.dateLabel}
                    </Text>
                  </View>

                  <Text style={st.readerMainTitle} lineBreakStrategyIOS="hangul-word">
                    {activeArticle.title}
                  </Text>

                  {activeArticle.paragraphs.length > 0 && <>
                      <View style={st.readerRule} />
                      {activeArticle.paragraphs.map((para, i) => <Text key={`p-${i}`} style={st.readerParagraph} lineBreakStrategyIOS="hangul-word">
                          {para}
                        </Text>)}
                    </>}

                  {activeArticle.hashtags.length > 0 && <View style={st.hashtagWrap}>
                      {activeArticle.hashtags.map(tag => <TouchableOpacity key={tag} style={st.hashtagChip} onPress={() => {
                  setActiveArticle(null);
                  navigation.navigate('Search', {
                    externalSearch: tag
                  });
                }}>
                          <Text style={st.hashtagChipTxt}>#{tag}</Text>
                        </TouchableOpacity>)}
                    </View>}

                  {articleMatchedFabrics.length > 0 && <View style={st.readerSwatchSection}>
                      <View style={st.rowBetween}>
                        <View>
                          <Text style={st.eyebrowTxt}>CURATED SWATCHES</Text>
                          <Text style={{
                      fontSize: 16,
                      fontWeight: '800',
                      color: '#111827',
                      marginTop: 2
                    }}>
                            아티클 연관 원단 바로 소싱하기
                          </Text>
                        </View>
                        <TouchableOpacity style={st.orangeSoftBadge} onPress={() => handleBatchAddSwatches(articleMatchedFabrics, '아티클 연관 원단')}>
                          <Text style={st.orangeSoftBadgeTxt}>+ 전체 담기</Text>
                        </TouchableOpacity>
                      </View>

                      <View style={{
                  marginTop: 12
                }}>
                        {articleMatchedFabrics.map(prod => {
                    const thumb = resolveThumb(prod);
                    const codeClean = cleanObjArticle(prod.article);
                    const inCart = cart.some(c => cleanObjArticle(c.article || '').toUpperCase() === codeClean.toUpperCase() && (c.orderType || '스와치') === '스와치');
                    return <TouchableOpacity key={codeClean} style={st.embeddedRow} onPress={() => {
                      setActiveArticle(null);
                      setTimeout(() => openQuickDetail(prod), 220);
                    }}>
                              <View style={st.embeddedThumb}>
                                {thumb ? <FastThumb uri={thumb} style={st.fullImg} contentFit="cover" onBrokenOriginal={() => markBroken(thumb)} /> : renderTactileFabricTile(prod, false)}
                              </View>
                              <View style={{
                        flex: 1,
                        marginRight: 8
                      }}>
                                <Text style={st.embeddedCode}>{codeClean}</Text>
                                <Text numberOfLines={1} style={st.embeddedSpec}>
                                  {formatFabricMetaLine(prod, translateComp)}
                                </Text>
                              </View>
                              <TouchableOpacity style={[st.miniSwatchBtn, inCart && st.btnDarkOn]} onPress={() => handleToggleSwatch(prod)}>
                                <Text style={[st.miniSwatchBtnTxt, inCart && {
                          color: '#FFFFFF'
                        }]}>
                                  {inCart ? '담김' : '+ 스와치'}
                                </Text>
                              </TouchableOpacity>
                            </TouchableOpacity>;
                  })}
                      </View>
                    </View>}
                </View>
              </ScrollView>

              <SmartZoomView visible={Boolean(zoomImage)} uri={zoomImage} title="슬라이드 확대" onClose={() => setZoomImage(null)} />
            </>}
        </SafeAreaView>
      </Modal>

      {/* 썸네일 터치 시 열리는 슬라이딩 미디어 뷰어 (단추·부자재는 스와치 버튼 제외) */}
      <MediaQuickSliderModal visible={Boolean(sliderItem)} item={sliderItem} onClose={() => setSliderItem(null)} onOpenDetail={it => openQuickDetail(it)} onAddSwatch={sliderItem && !isTrimProduct(sliderItem) ? it => handleToggleSwatch(it) : undefined} inCart={sliderItem && !isTrimProduct(sliderItem) ? cart.some(c => cleanObjArticle(c.article || '').toUpperCase() === cleanObjArticle(sliderItem.article || '').toUpperCase() && (c.orderType || '스와치') === '스와치') : false} />

      {/* 품번 터치 시 열리는 통합 상세 시트 (원단 vs 단추·부자재 주문전용 완벽 분리) */}
      <Modal visible={Boolean(quickItem)} animationType="slide" transparent onRequestClose={() => {
      if (inlineQuickZoom) setInlineQuickZoom(null);else setQuickItem(null);
    }}>
        <View style={st.modalBackdrop}>
          <TouchableOpacity style={{
          flex: 1
        }} activeOpacity={1} onPress={() => setQuickItem(null)} />
          {quickItem && (() => {
          const quickIsBtn = isButtonProduct(quickItem);
          const quickIsTrim = isTrimProduct(quickItem) || quickItemMedia?.category === 'button' || quickItemMedia?.category === 'accessory';
          const unitLabel = quickIsTrim ? 'PCS' : quickItem.unit || 'M';
          const {
            options: btnChoices,
            hasVariedPrices
          } = quickIsBtn ? getButtonMmChoices(quickItem, quickItemMedia) : {
            options: [],
            hasVariedPrices: false
          };
          const resolvedPrice = quickIsBtn ? resolvePriceForButtonMm(quickBtnMm, quickItem, quickItemMedia) : Number(quickItem.price || quickItemMedia?.price || 0);
          return <View style={[st.sheetWrap, {
            maxHeight: '90%'
          }]}>
                <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                  <View style={st.rowBetween}>
                    <View style={{
                  flex: 1
                }}>
                      <Text style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: '#EA580C'
                  }}>
                        {(quickItem.sub_category ? `[${quickItem.sub_category}] ` : quickIsTrim ? `[${quickIsBtn ? '단추 · 주문전용' : '부자재 · 주문전용'}] ` : '') + (cleanVal(quickItem.brand || quickItem.supplier) || (quickIsBtn ? 'MUKU' : 'OBJECT'))}
                      </Text>
                      <Text style={{
                    fontSize: 21,
                    fontWeight: '800',
                    color: '#111827',
                    marginTop: 2
                  }}>
                        {cleanObjArticle(quickItem.article)}
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => setQuickItem(null)} style={{
                  padding: 4
                }}>
                      <Ionicons name="close" size={24} color="#111827" />
                    </TouchableOpacity>
                  </View>

                  <FabricMediaGallery thumb={quickItemMedia?.thumb || resolveThumb(quickItem)} detailImages={quickItemMedia?.detailImages} videoUrl={quickItemMedia?.videoUrl} height={264} onPressZoom={uri => setInlineQuickZoom(uri)} />

                  <View style={st.quickSpecBox}>
                    <Text style={st.quickSpecLine}>
                      {quickIsTrim ? '소재 / 분류' : '스펙'}:{' '}
                      {formatFabricMetaLine({
                    ...quickItem,
                    comp: quickItem.comp || quickItemMedia?.comp,
                    weight: formatFabricWeight(quickItem.weight) || quickItemMedia?.weight,
                    width: quickItem.width || quickItemMedia?.width
                  }, translateComp)}
                    </Text>
                    <Text style={[st.quickSpecLine, {
                  color: '#EA580C',
                  fontWeight: '700'
                }]}>
                      단가:{' '}
                      {resolvedPrice > 0 ? `${quickItem.currency || 'KRW'} ${resolvedPrice.toLocaleString()} / ${unitLabel}` : quickIsTrim ? '단가 문의 (주문전용 품목)' : '단가 문의 (무료 스와치 가능)'}
                    </Text>
                    {quickItemMedia?.description ? <Text style={{
                  fontSize: 12,
                  color: '#4B5563',
                  lineHeight: 18,
                  marginTop: 4
                }}>
                        {quickItemMedia.description}
                      </Text> : null}
                  </View>

                  {quickIsTrim ? <View style={{
                marginVertical: 12
              }}>
                      {quickIsBtn && <View style={{
                  marginBottom: 10
                }}>
                          <Text style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: '#111827',
                    marginBottom: 6
                  }}>
                            희망 단추 규격(mm) 선택
                          </Text>
                          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{
                    gap: 6
                  }}>
                            {btnChoices.map(opt => {
                      const on = quickBtnMm === opt.size;
                      return <TouchableOpacity key={opt.size} style={[st.mmSelectChip, on && st.btnDarkOn]} onPress={() => {
                        Haptics.selectionAsync();
                        setQuickBtnMm(opt.size);
                      }}>
                                  <Text style={[st.mmSelectChipTxt, on && {
                          color: '#FFFFFF'
                        }]}>
                                    {hasVariedPrices && opt.price > 0 ? `${opt.size} · ₩${opt.price.toLocaleString()}` : opt.size}
                                  </Text>
                                </TouchableOpacity>;
                    })}
                          </ScrollView>
                        </View>}

                      <View style={st.rowBetween}>
                        <Text style={{
                    fontSize: 12.5,
                    fontWeight: '700',
                    color: '#111827'
                  }}>
                          주문 수량 ({unitLabel})
                        </Text>
                        <View style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10
                  }}>
                          <TouchableOpacity onPress={() => setQuickYards(Math.max(1, quickYards - (quickIsBtn ? 10 : 1)))} style={st.qtyBtn}>
                            <Text style={{
                        fontWeight: '800',
                        fontSize: 12,
                        color: '#111827'
                      }}>
                              {quickIsBtn ? '-10' : '-'}
                            </Text>
                          </TouchableOpacity>
                          <Text style={{
                      fontWeight: '800',
                      fontSize: 14.5
                    }}>
                            {quickYards} {unitLabel}
                          </Text>
                          <TouchableOpacity onPress={() => setQuickYards(quickYards + (quickIsBtn ? 10 : 1))} style={st.qtyBtn}>
                            <Text style={{
                        fontWeight: '800',
                        fontSize: 12,
                        color: '#111827'
                      }}>
                              {quickIsBtn ? '+10' : '+'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View> : <View style={[st.rowBetween, {
                marginVertical: 12
              }]}>
                      <View style={{
                  flexDirection: 'row',
                  backgroundColor: '#F3F4F6',
                  borderRadius: 9,
                  padding: 3
                }}>
                        {['스와치', '샘플', '메인'].map(tp => <TouchableOpacity key={tp} onPress={() => setQuickOrderType(tp)} style={{
                    paddingHorizontal: 13,
                    paddingVertical: 6,
                    borderRadius: 7,
                    backgroundColor: quickOrderType === tp ? '#111827' : 'transparent'
                  }}>
                            <Text style={{
                      fontSize: 12.5,
                      fontWeight: '700',
                      color: quickOrderType === tp ? '#FFFFFF' : '#6B7280'
                    }}>
                              {tp}
                            </Text>
                          </TouchableOpacity>)}
                      </View>

                      {quickOrderType !== '스와치' && <View style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10
                }}>
                          <TouchableOpacity onPress={() => setQuickYards(Math.max(1, quickYards - 1))} style={st.qtyBtn}>
                            <Ionicons name="remove" size={16} color="#111827" />
                          </TouchableOpacity>
                          <Text style={{
                    fontWeight: '700',
                    fontSize: 14.5
                  }}>
                            {quickYards} {quickItem.unit || 'M'}
                          </Text>
                          <TouchableOpacity onPress={() => setQuickYards(quickYards + 1)} style={st.qtyBtn}>
                            <Ionicons name="add" size={16} color="#111827" />
                          </TouchableOpacity>
                        </View>}
                    </View>}

                  <TextInput style={st.memoInput} placeholder={quickIsBtn ? '단추 컬러번호 · 2홀/4홀 · 각인 등 요청 메모' : '컬러 · 요청 메모 (선택)'} placeholderTextColor="#9CA3AF" value={quickMemo} onChangeText={setQuickMemo} />

                  <View style={{
                flexDirection: 'row',
                gap: 8,
                marginTop: 12
              }}>
                    <TouchableOpacity style={st.subGrayBtn} onPress={() => {
                  const code = cleanObjArticle(quickItem.article);
                  setQuickItem(null);
                  navigation.navigate('Search', {
                    externalSearch: code
                  });
                }}>
                      <Text style={{
                    fontSize: 12.5,
                    fontWeight: '700',
                    color: '#374151'
                  }}>카탈로그</Text>
                    </TouchableOpacity>
                    
                    <TouchableOpacity style={[st.primaryLargeBtn, {
                  flex: 1
                }]} onPress={() => {
                  updateCart([buildCartPayload(quickItem, quickIsTrim ? '주문' : quickOrderType, quickYards, quickMemo, quickBtnMm), ...cart]);
                  setQuickItem(null);
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                }}>
                      <Text style={{
                    fontSize: 14,
                    fontWeight: '700',
                    color: '#FFFFFF'
                  }}>
                        {quickIsTrim ? `${quickYards} ${unitLabel} 주문 담기` : `${quickOrderType} 담기`}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </ScrollView>

                {inlineQuickZoom && <View style={[StyleSheet.absoluteFillObject, {
              backgroundColor: 'rgba(11,15,25,0.96)',
              zIndex: 50
            }]}>
                    <SafeAreaView style={{
                flex: 1
              }}>
                      <View style={[st.rowBetween, {
                  paddingHorizontal: 16,
                  paddingVertical: 12
                }]}>
                        <Text style={{
                    color: '#FFFFFF',
                    fontSize: 13.5,
                    fontWeight: '700'
                  }}>
                          {cleanObjArticle(quickItem.article)} · 두 손가락으로 확대
                        </Text>
                        <TouchableOpacity onPress={() => setInlineQuickZoom(null)} style={{
                    padding: 4
                  }}>
                          <Ionicons name="close" size={26} color="#FFFFFF" />
                        </TouchableOpacity>
                      </View>
                      <ScrollView style={{
                  flex: 1
                }} contentContainerStyle={{
                  flexGrow: 1,
                  justifyContent: 'center',
                  alignItems: 'center'
                }} maximumZoomScale={4} minimumZoomScale={1} centerContent>
                        <Image source={{
                    uri: inlineQuickZoom
                  }} style={{
                    width: SCREEN_WIDTH,
                    height: SCREEN_WIDTH * 1.1
                  }} contentFit="contain" />
                      </ScrollView>
                    </SafeAreaView>
                  </View>}
              </View>;
        })()}
        </View>
      </Modal>

      <UnregisteredFabricModal visible={unregModalOpen} initialArticle="" onClose={() => setUnregModalOpen(false)} />

      {!activeArticle && <SmartZoomView visible={Boolean(zoomImage)} uri={zoomImage} title="원단 조직 확대" onClose={() => setZoomImage(null)} />}
    </View>;
}
const st = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  fullImg: {
    width: '100%',
    height: '100%'
  },
  btnDarkOn: {
    backgroundColor: '#111827',
    borderColor: '#111827'
  },
  slimTopWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SIDE_PAD,
    paddingTop: 10,
    gap: 6
  },
  slimSearchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#EAECEF',
    paddingHorizontal: 10,
    height: 39
  },
  slimSearchInput: {
    flex: 1,
    marginLeft: 6,
    fontSize: 12.5,
    color: '#111827',
    paddingVertical: 0
  },
  slimSearchBtn: {
    backgroundColor: '#111827',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6
  },
  slimIconPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 39,
    paddingHorizontal: 9,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  slimIconPillTxt: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#111827'
  },
  sectionWrap: {
    marginTop: 18
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingHorizontal: SIDE_PAD,
    marginBottom: 10
  },
  eyebrowTxt: {
    fontSize: 10,
    fontWeight: '700',
    color: '#9CA3AF',
    letterSpacing: 0.7
  },
  sectionTitle: {
    fontSize: __R.IS_MINI ? 16 : 17.5,
    fontWeight: '700',
    color: '#111827',
    marginTop: 2
  },
  moreLinkTxt: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280'
  },
  orangeSoftBadge: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 5
  },
  orangeSoftBadgeTxt: {
    color: '#EA580C',
    fontSize: 10,
    fontWeight: '700'
  },
  magEditorialCard: {
    width: MAG_CARD_W,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EAECEF',
    overflow: 'hidden'
  },
  magCoverWrap: {
    width: '100%',
    height: 206,
    backgroundColor: '#F3F4F6'
  },
  magTopBadgeRow: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    gap: 6
  },
  magSourcePill: {
    backgroundColor: 'rgba(17,24,39,0.76)',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 6
  },
  magSourceTxt: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.5
  },
  slideCountPill: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(17,24,39,0.68)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 10
  },
  slideCountTxt: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700'
  },
  magTextBody: {
    padding: 14
  },
  magCardTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: '#111827',
    lineHeight: 22
  },
  magCardExcerpt: {
    fontSize: 12.5,
    color: '#4B5563',
    lineHeight: 18.5,
    marginTop: 6
  },
  magCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  magReadTimeTxt: {
    fontSize: 11,
    fontWeight: '600',
    color: '#9CA3AF'
  },
  magReadCta: {
    fontSize: 12,
    fontWeight: '700',
    color: '#EA580C'
  },
  commentaryCard: {
    width: COMMENTARY_W,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EAECEF',
    overflow: 'hidden'
  },
  collageWrap: {
    flexDirection: 'row',
    height: 142,
    gap: 1.5,
    backgroundColor: '#EAECEF',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF'
  },
  collageCodePill: {
    position: 'absolute',
    bottom: 7,
    left: 7,
    backgroundColor: 'rgba(255,255,255,0.93)',
    paddingHorizontal: 6.5,
    paddingVertical: 2,
    borderRadius: 5
  },
  collageCodeTxt: {
    fontSize: 10,
    fontWeight: '700',
    color: '#111827'
  },
  commentaryBody: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10
  },
  commentaryTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: '#111827',
    lineHeight: 21,
    marginTop: 7
  },
  commentaryDesc: {
    fontSize: 12,
    color: '#4B5563',
    lineHeight: 17.5,
    marginTop: 4
  },
  embeddedList: {
    paddingHorizontal: 12,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  embeddedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  embeddedThumb: {
    width: 40,
    height: 44,
    borderRadius: 7,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#EAECEF',
    marginRight: 9
  },
  embeddedCode: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#111827'
  },
  embeddedSpec: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1.5
  },
  miniSwatchBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5.5,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF'
  },
  miniSwatchBtnTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: '#111827'
  },
  commentaryFooter: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FAFAFB'
  },
  commentaryMoreBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAECEF',
    alignItems: 'center'
  },
  commentaryMoreTxt: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#374151'
  },
  commentaryBatchBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#111827',
    alignItems: 'center'
  },
  commentaryBatchTxt: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF'
  },
  trimArchiveCard: {
    width: 146,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
    padding: 9
  },
  trimArchiveThumb: {
    width: '100%',
    height: 128,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6'
  },
  trimVideoBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(234,88,12,0.92)',
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 8
  },
  rankingWhiteHeader: {
    marginTop: 18,
    backgroundColor: '#FFFFFF',
    paddingTop: 15,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#EAECEF'
  },
  periodSegWrap: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    marginHorizontal: SIDE_PAD,
    borderRadius: 9,
    padding: 3
  },
  periodSegBtn: {
    flex: 1,
    paddingVertical: 6.5,
    alignItems: 'center',
    borderRadius: 7
  },
  periodSegBtnOn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  periodSegTxt: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280'
  },
  periodSegTxtOn: {
    color: '#111827',
    fontWeight: '700'
  },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  filterChipTxt: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#6B7280'
  },
  top1Card: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
    padding: 12,
    marginBottom: 10
  },
  top1Thumb: {
    width: 98,
    height: 118,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    marginRight: 12
  },
  rank1Pill: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5
  },
  rank1PillTxt: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#EA580C'
  },
  supplierTxt: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7280',
    flex: 1,
    marginRight: 6
  },
  top1Code: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
    marginTop: 2
  },
  specMainTxt: {
    fontSize: 11.5,
    color: '#4B5563',
    fontWeight: '500',
    marginTop: 2
  },
  statSubTxt: {
    fontSize: 11,
    color: '#9CA3AF',
    fontWeight: '600',
    flex: 1,
    marginRight: 6
  },
  swatchBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF'
  },
  swatchBtnTxt: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#111827'
  },
  dualRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10
  },
  dualCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
    padding: 10
  },
  dualThumb: {
    width: '100%',
    height: 112,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    marginBottom: 8
  },
  rankSubPill: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: 'rgba(255,255,255,0.93)',
    paddingHorizontal: 6.5,
    paddingVertical: 2,
    borderRadius: 5
  },
  rankSubPillTxt: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#111827'
  },
  dualCode: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#111827'
  },
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
    padding: 10,
    marginBottom: 8
  },
  listRankNum: {
    width: 26,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
    marginRight: 6
  },
  listThumb: {
    width: 48,
    height: 54,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    marginRight: 10
  },
  listCode: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#111827'
  },
  expandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  expandBtnTxt: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#4B5563'
  },
  tactileTile: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 8
  },
  weaveLineH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1
  },
  weaveLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1
  },
  tactileFiberTag: {
    fontSize: 8.5,
    fontWeight: '800',
    letterSpacing: 0.8,
    opacity: 0.65
  },
  tactileCodeTxt: {
    fontSize: 11.5,
    fontWeight: '800',
    marginTop: 2
  },
  readerTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF'
  },
  readerTopLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: '#111827',
    letterSpacing: 0.4
  },
  carouselCounterPill: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    backgroundColor: 'rgba(17,24,39,0.72)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12
  },
  carouselCounterTxt: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700'
  },
  dotRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 5,
    marginTop: 10
  },
  dotItem: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#D1D5DB'
  },
  dotItemActive: {
    width: 16,
    backgroundColor: '#111827'
  },
  readerMainTitle: {
    fontSize: 21,
    fontWeight: '800',
    color: '#111827',
    lineHeight: 29
  },
  readerRule: {
    height: 1,
    backgroundColor: '#EAECEF',
    marginVertical: 16
  },
  readerParagraph: {
    fontSize: 15,
    color: '#374151',
    lineHeight: 25.5,
    marginBottom: 14
  },
  hashtagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
    marginBottom: 6
  },
  hashtagChip: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14
  },
  hashtagChipTxt: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563'
  },
  readerSwatchSection: {
    marginTop: 22,
    padding: 15,
    backgroundColor: '#F8F9FA',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(17,24,39,0.45)',
    justifyContent: 'flex-end'
  },
  sheetWrap: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    paddingBottom: Platform.OS === 'ios' ? 30 : 20
  },
  quickSpecBox: {
    backgroundColor: '#F8F9FA',
    borderRadius: 10,
    padding: 12,
    marginTop: 12,
    gap: 5
  },
  quickSpecLine: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#374151'
  },
  mmSelectChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#D1D5DB'
  },
  mmSelectChipTxt: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#374151'
  },
  qtyBtn: {
    paddingHorizontal: 9,
    paddingVertical: 7,
    backgroundColor: '#F3F4F6',
    borderRadius: 8
  },
  memoInput: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 9,
    paddingHorizontal: 12,
    height: 40,
    fontSize: 13,
    color: '#111827'
  },
  primaryLargeBtn: {
    backgroundColor: '#111827',
    paddingVertical: 13.5,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  subGrayBtn: {
    paddingHorizontal: 14,
    paddingVertical: 13.5,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center'
  }
});