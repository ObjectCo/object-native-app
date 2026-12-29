import React, { useState, useContext, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  Modal,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  Alert,
  TouchableWithoutFeedback,
  Linking,
  Share,
  Keyboard,
  Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppContext } from '../contexts/AppContext';
import { supabase } from '../../supabase';
import SkeletonCard from '../components/SkeletonCard';
import UnregisteredFabricModal from '../components/UnregisteredFabricModal';
import FabricMediaGallery, {
  MediaQuickSliderModal,
  useEnrichedFabricMedia,
} from '../components/FabricMediaGallery';
import { useTabScrollToTop } from '../utils/useTabScrollToTop';
import * as __R from '../utils/responsive';
import { sanitizeObjRecord, formatFabricWeight } from '../utils/cleanArticle';
import { FastThumb, CATALOG_PAGE_SIZE, fetchFastCatalogPage, getInstantCatalogPlaceholder } from '../utils/fastBoot';
import { getButtonMmChoices, resolvePriceForButtonMm, formatButtonCardPrice, stripButtonSizeFromMemo } from '../utils/buttonSizePricing';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const LANGUAGES = [
  { code: 'KO', label: '한국어 (KO)' },
  { code: 'EN', label: 'English (EN)' },
  { code: 'JP', label: '日本語 (JP)' },
  { code: 'CN', label: '中文 (CN)' },
];

const ITEM_TYPE_TABS = [
  { key: 'ALL', label: '전체' },
  { key: 'fabric', label: '원단' },
  { key: 'collection', label: '컬렉션' },
  { key: 'button', label: '단추' },
  { key: 'accessory', label: '악세사리' },
  { key: 'video', label: '▶ 모션영상' },
];

// object-tex.com 실제 단추 분류 체계 반영
const BUTTON_SUB_CHIPS = [
  { key: 'ALL', label: '전체 단추' },
  { key: 'Horn', label: '소뿔 (Horn)', prefix: 'MKH' },
  { key: 'Nut', label: '너트·코코넛 (Nut)', prefix: 'NUT' },
  { key: 'Wood', label: '우드 (Wood)', prefix: 'MKW' },
  { key: 'Urea', label: '유레아 (Urea)', prefix: 'MKU' },
  { key: 'Shell', label: '자개·쉘 (Shell)', prefix: 'MKOP' },
  { key: 'Poly', label: '폴리·수지 (Poly)', prefix: 'MKP' },
  { key: 'Metal', label: '메탈·스냅', prefix: 'MKM' },
];

const ACCESSORY_SUB_CHIPS = [
  { key: 'ALL', label: '전체 악세사리' },
  { key: 'Scarf', label: '스카프·머플러' },
  { key: 'Gloves', label: '장갑 (Gloves)' },
  { key: 'Cashmere', label: '캐시미어·울' },
];

const COLLECTION_SUB_CHIPS = [
  { key: 'ALL', label: '전체 컬렉션' },
  { key: 'OBJ27', label: 'OBJ27 에코·코튼' },
  { key: 'OBJ11', label: 'OBJ11 시그니처' },
  { key: 'OBJ85', label: 'OBJ85 프리미엄' },
];

const BUTTON_SIZE_PRESETS = [
  { mm: '11.5mm (18L)', use: '셔츠·블라우스' },
  { mm: '12.5mm (20L)', use: '가디건·소매' },
  { mm: '15mm (24L)', use: '베스트·자켓소매' },
  { mm: '18mm (28L)', use: '팬츠·싱글자켓' },
  { mm: '20mm (32L)', use: '자켓 메인' },
  { mm: '23~25mm (36~40L)', use: '코트·아우터' },
];

const ITEM_CAT_BADGE = {
  collection: 'COLLECTION',
  button: 'BUTTON',
  accessory: 'ACCESSORY',
};

const CATEGORIES = ['ALL', 'Cotton', 'Poly', 'Nylon', 'Linen', 'Silk', 'Wool', 'Rayon', 'Blended'];
const SEASONS = ['All Season', 'S/S', 'F/W'];
const PATTERNS = ['Solid', 'Stripe', 'Check', 'Print', 'Jacquard', 'Lace', 'Embroidery'];
const USAGES = ['Top / Shirts', 'Bottom / Pants', 'Outer / Jacket', 'Dress', 'Lining'];
const STRETCHES = ['Non-Stretch', '2-Way', '4-Way'];
const ECO_FEATURES = ['Recycled', 'Organic', 'OEKO-TEX', 'GRS'];
const PAGE_SIZE = CATALOG_PAGE_SIZE;

const TEXTILE_SYNONYMS = {
  면: ['Cotton'],
  코튼: ['Cotton'],
  폴리: ['Poly', 'Polyester'],
  나일론: ['Nylon'],
  스판: ['Polyurethane', 'PU', 'Spandex', 'Stretch', 'Elastane'],
  텐션: ['Polyurethane', 'Stretch'],
  마: ['Linen', 'Hemp', 'Ramie'],
  리넨: ['Linen'],
  린넨: ['Linen'],
  모: ['Wool', 'Cashmere'],
  울: ['Wool'],
  캐시미어: ['Cashmere'],
  트위드: ['Tweed', 'Wool'],
  코듀로이: ['Corduroy'],
  실크: ['Silk'],
  혼방: ['Blended', 'T/C', 'CVC', 'Poly/Cotton'],
  다이마루: ['Knit', 'Jersey'],
  쭈리: ['Terry', 'French Terry'],
  시보리: ['Rib'],
  우븐: ['Woven'],
  소뿔: ['Horn', 'MKH'],
  혼단추: ['Horn', 'MKH'],
  너트: ['Nut', 'Coconut'],
  코코넛: ['Nut', 'Coconut'],
  우드: ['Wood', 'MKW'],
  나무단추: ['Wood', 'MKW'],
  유레아: ['Urea', 'MKU'],
  자개: ['Shell', 'MKOP'],
  스카프: ['Scarf'],
  머플러: ['Scarf'],
  장갑: ['Gloves'],
  단추: ['Button', 'Horn', 'Nut', 'Wood', 'Urea', 'Shell'],
  부자재: ['Button', 'Accessory'],
  친환경: ['Eco', 'Recycled', 'Organic', 'GRS', 'OEKO-TEX'],
};

// 품번/혼용률 기반 단추 세부 카테고리 실시간 추론 헬퍼 (SQL 실행 전에도 앱에서 즉시 표시)
function inferSubCategoryLabel(item) {
  if (item?.sub_category) return item.sub_category;
  const art = String(item?.article || '').toUpperCase();
  const comp = String(item?.comp || '').toLowerCase();
  if (item?.item_category === 'button' || /^MK(H|W|U|P|OP)/.test(art)) {
    if (comp.includes('horn') || art.startsWith('MKH')) return '소뿔 (Horn)';
    if (comp.includes('shell') || art.startsWith('MKOP')) return '자개·폴리 (Shell)';
    if (comp.includes('nut') || comp.includes('coconut') || /^MKW0*[1-3]\d$/.test(art)) return '너트·코코넛 (Nut)';
    if (comp.includes('wood') || art.startsWith('MKW')) return '우드 (Wood)';
    if (comp.includes('urea') || art.startsWith('MKU')) return '유레아 (Urea)';
    if (comp.includes('metal') || art.startsWith('MKM')) return '메탈·스냅';
    if (art.startsWith('MKP') || comp.includes('plastic')) return '폴리·수지 (Poly)';
    return '프리미엄 단추';
  }
  if (item?.item_category === 'accessory') {
    if (/glove|장갑/i.test(item?.description || '') || art.includes('-G')) return '장갑 (Gloves)';
    return '스카프·악세사리';
  }
  return '';
}

const getSwatchTone = (comp = '') => {
  const s = String(comp).toLowerCase();
  if (/horn|소뿔/.test(s)) return { bg: '#38332E', txt: '#F5F5F4', tag: 'HORN' };
  if (/wood|nut|우드|너트/.test(s)) return { bg: '#D6C7B2', txt: '#3E342B', tag: 'NATURAL' };
  if (/wool|wo\s*\d|울|cashmere/.test(s)) return { bg: '#EAE6DF', txt: '#3F3D39', tag: 'WOOL' };
  if (/nylon|ny\s*\d|나일론/.test(s)) return { bg: '#E8EEF4', txt: '#334155', tag: 'NYLON' };
  if (/linen|li\s*\d|리넨|organic/.test(s)) return { bg: '#EFECE3', txt: '#4A453B', tag: 'NATURAL' };
  if (/poly|pe\s*\d|폴리/.test(s)) return { bg: '#ECEEF2', txt: '#374151', tag: 'POLY' };
  return { bg: '#F3EFE9', txt: '#44403C', tag: 'SWATCH' };
};

export default function SearchScreen({ navigation, route }) {
  const {
    lang,
    setLang,
    t,
    translateComp,
    cart,
    updateCart,
    folders = ['기본 보관함'],
    checkDuplicateArticle,
    favorites = [],
    toggleFavorite,
    isFavorite,
    recentProducts = [],
    addRecentProduct,
    recentSearches = [],
    addRecentSearch,
    removeRecentSearch,
  } = useContext(AppContext);

  const queryClient = useQueryClient();
  const { containerRef, kbOverlap, kbVisible } = __R.useKeyboardOverlap();
  const catalogListRef = useRef(null);
  const catalogOffsetRef = useRef(0);
  useTabScrollToTop(navigation, catalogListRef, catalogOffsetRef);

  const [viewTab, setViewTab] = useState('CATALOG');
  const [layoutMode, setLayoutMode] = useState('LIST');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeItemType, setActiveItemType] = useState('ALL');
  const [activeSubCat, setActiveSubCat] = useState('ALL');
  const [activeCategory, setActiveCategory] = useState('ALL');
  const [sortOrder, setSortOrder] = useState('default');
  const [isFilterVisible, setFilterVisible] = useState(false);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
  const [brokenThumbs, setBrokenThumbs] = useState({});

  const [supplier, setSupplier] = useState('');
  const [activeSeason, setActiveSeason] = useState('');
  const [activePattern, setActivePattern] = useState('');
  const [activeUsage, setActiveUsage] = useState('');
  const [activeStretch, setActiveStretch] = useState('');
  const [activeEco, setActiveEco] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [targetWidth, setTargetWidth] = useState('');
  const [targetWeight, setTargetWeight] = useState('');

  const [queryFilters, setQueryFilters] = useState({
    search: '',
    itemType: 'ALL',
    subCat: 'ALL',
    category: 'ALL',
    supplier: '',
    season: '',
    pattern: '',
    usage: '',
    stretch: '',
    eco: '',
    minPrice: '',
    maxPrice: '',
    width: '',
    weight: '',
  });

  const [sliderItem, setSliderItem] = useState(null);

  const [detailItem, setDetailItem] = useState(null);
  const [inlineDetailZoom, setInlineDetailZoom] = useState(null);
  const detailMedia = useEnrichedFabricMedia(detailItem);

  const [similarFabrics, setSimilarFabrics] = useState([]);
  const [matchingButtons, setMatchingButtons] = useState([]);
  const [selectedBtnSize, setSelectedBtnSize] = useState('');

  const [detailType, setDetailType] = useState('스와치');
  const [detailYards, setDetailYards] = useState(1);
  const [detailFolder, setDetailFolder] = useState('기본 보관함');
  const [detailMemo, setDetailMemo] = useState('');
  const [showCalc, setShowCalc] = useState(false);
  const [calcInputM, setCalcInputM] = useState('100');
  const [calcGsm, setCalcGsm] = useState('220');
  const [garmentPieces, setGarmentPieces] = useState('50');
  const [garmentBaseYd, setGarmentBaseYd] = useState(1.6);

  const [compareList, setCompareList] = useState([]);
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [multiSelectedArticles, setMultiSelectedArticles] = useState([]);
  const [batchFolder, setBatchFolder] = useState('기본 보관함');

  const [unregModalOpen, setUnregModalOpen] = useState(false);
  const [unregSeed, setUnregSeed] = useState('');

  // 쇼룸 스팟 아카이브 즉시출고 가능 품번 맵 (카탈로그 검색 시 스팟 보유 여부 실시간 표시)
  const { data: spotStockMap = {} } = useQuery({
    queryKey: ['search-spot-bridge'],
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const { data } = await supabase
        .from('deadstock_rolls')
        .select('article_number, stock_m, price_krw, roll_discount_pct, status')
        .not('status', 'in', '("SOLD","HIDDEN")');
      const map = {};
      (data || []).forEach((r) => {
        const base = String(r.article_number || '')
          .replace(/\s+(?:C\/#|D\/#|#)[A-Z0-9-]+$/i, '')
          .trim()
          .toUpperCase();
        if (!base) return;
        if (!map[base]) map[base] = { meters: 0, rolls: 0, price: r.price_krw || 0, disc: r.roll_discount_pct || 10 };
        map[base].meters = Number((map[base].meters + Number(r.stock_m || 0)).toFixed(1));
        map[base].rolls += 1;
      });
      return map;
    },
  });

  const openUnregModal = (seed = '') => {
    Keyboard.dismiss();
    setUnregSeed(seed);
    setUnregModalOpen(true);
  };

  useEffect(() => {
    if (route?.params?.externalSearch) {
      const ext = route.params.externalSearch;
      setViewTab('CATALOG');
      setSearchQuery(ext);
      setActiveItemType('ALL');
      setActiveSubCat('ALL');
      setActiveCategory('ALL');
      setQueryFilters((prev) => ({ ...prev, search: ext, itemType: 'ALL', subCat: 'ALL', category: 'ALL' }));
    }
    if (route?.params?.externalCategory) {
      const extCat = route.params.externalCategory;
      setViewTab('CATALOG');
      setActiveItemType(extCat);
      setActiveSubCat('ALL');
      setActiveCategory('ALL');
      setQueryFilters((prev) => ({ ...prev, itemType: extCat, subCat: 'ALL', category: 'ALL' }));
    }
    if (route?.params?.openTab) {
      setViewTab(route.params.openTab);
    }
  }, [route?.params?.externalSearch, route?.params?.externalCategory, route?.params?.openTab]);

  // 상세 시트 오픈 시: ① 유사 품목 + ② 원단일 경우 어울리는 매칭 단추(Cross-Sourcing) 자동 추천!
  useEffect(() => {
    if (!detailItem?.article) {
      setSimilarFabrics([]);
      setMatchingButtons([]);
      return;
    }
    const parsedGsm = parseInt(String(formatFabricWeight(detailItem.weight) || '220').replace(/[^0-9]/g, ''), 10);
    if (parsedGsm > 20 && parsedGsm < 1200) setCalcGsm(String(parsedGsm));

    (async () => {
      try {
        const curCat = detailItem.item_category || 'fabric';
        let qb = supabase
          .from('products')
          .select('*')
          .neq('article', detailItem.article)
          .eq('item_category', curCat)
          .not('thumb', 'is', null)
          .limit(6);

        if (curCat === 'button' && detailItem.sub_category) {
          qb = qb.eq('sub_category', detailItem.sub_category);
        } else if (curCat === 'fabric' || curCat === 'collection') {
          const fiberMatch = ['Cotton', 'Poly', 'Nylon', 'Wool', 'Linen', 'Silk', 'Rayon'].find((f) =>
            String(detailItem.comp || '').toLowerCase().includes(f.toLowerCase())
          );
          if (fiberMatch) qb = qb.ilike('comp', `%${fiberMatch}%`);
        }
        const { data } = await qb;
        setSimilarFabrics(data || []);

        // 원단/컬렉션 열람 시 소재 무드에 어울리는 단추 6종 자동 큐레이션
        if (curCat === 'fabric' || curCat === 'collection') {
          const compLower = String(detailItem.comp || '').toLowerCase();
          let btnPrefix = 'MKU'; // 기본 유레아 테일러링 단추
          if (/wool|울|cashmere|tweed/.test(compLower)) btnPrefix = 'MKH'; // 울·코트 -> 천연 소뿔(Horn)
          else if (/linen|리넨|hemp|organic/.test(compLower)) btnPrefix = 'MKW'; // 리넨·내추럴 -> 우드/너트
          else if (/silk|rayon|cotton|코튼|면/.test(compLower) && parsedGsm < 160) btnPrefix = 'MKOP'; // 셔츠·블라우스 -> 자개/폴리

          const { data: btns } = await supabase
            .from('products')
            .select('*')
            .eq('item_category', 'button')
            .not('thumb', 'is', null)
            .ilike('article', `${btnPrefix}%`)
            .order('video_url', { ascending: false, nullsFirst: false })
            .limit(6);

          if (btns && btns.length >= 2) {
            setMatchingButtons(btns);
          } else {
            const { data: anyBtns } = await supabase
              .from('products')
              .select('*')
              .eq('item_category', 'button')
              .not('thumb', 'is', null)
              .limit(6);
            setMatchingButtons(anyBtns || []);
          }
        } else {
          setMatchingButtons([]);
        }
      } catch (e) {
        setSimilarFabrics([]);
        setMatchingButtons([]);
      }
    })();
  }, [detailItem?.article]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerLeft: () => (
        <TouchableOpacity
          style={[st.langBtn, { marginLeft: 14 }]}
          onPress={() => setIsLangMenuOpen(true)}
        >
          <Ionicons name="globe-outline" size={15} color="#111827" />
          <Text style={st.langBtnText}>{lang || 'KO'}</Text>
        </TouchableOpacity>
      ),
      headerRight: () => (
        <TouchableOpacity style={st.headerCartBtn} onPress={() => navigation.navigate('Cart')}>
          <Ionicons name="cart-outline" size={23} color="#111827" />
          {cart.length > 0 && (
            <View style={st.badge}>
              <Text style={st.badgeText}>{cart.length}</Text>
            </View>
          )}
        </TouchableOpacity>
      ),
      headerTitle: '디지털 카탈로그',
    });
  }, [navigation, cart.length, lang]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQueryFilters((prev) => ({ ...prev, search: searchQuery }));
      if (searchQuery.trim().length >= 2) addRecentSearch?.(searchQuery.trim());
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleSelectItemType = (typeKey) => {
    Haptics.selectionAsync();
    setActiveItemType(typeKey);
    setActiveSubCat('ALL');
    const resetFiber = typeKey === 'button' || typeKey === 'accessory' || typeKey === 'collection';
    if (resetFiber) setActiveCategory('ALL');
    setQueryFilters((prev) => ({
      ...prev,
      itemType: typeKey,
      subCat: 'ALL',
      category: resetFiber ? 'ALL' : prev.category,
    }));
    catalogListRef.current?.scrollToOffset?.({ offset: 0, animated: false });
  };

  const handleSelectSubCat = (subKey) => {
    Haptics.selectionAsync();
    setActiveSubCat(subKey);
    setQueryFilters((prev) => ({ ...prev, subCat: subKey }));
    catalogListRef.current?.scrollToOffset?.({ offset: 0, animated: false });
  };

  const fetchProducts = ({ pageParam = 0 }) =>
    fetchFastCatalogPage(queryFilters, sortOrder, pageParam, TEXTILE_SYNONYMS);

  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, status } = useInfiniteQuery({
    queryKey: ['products', queryFilters, sortOrder],
    initialPageParam: 0,
    staleTime: 1000 * 60 * 10,
    placeholderData: (prevData) =>
      getInstantCatalogPlaceholder(queryClient, queryFilters, sortOrder) ||
      (!queryFilters.search ? prevData : undefined),
    queryFn: fetchProducts,
    getNextPageParam: (lastPage) => lastPage.nextPage,
  });

  // 클라이언트 단에서도 동일 품번 중복 노출이 없도록 깔끔하게 정리
  const catalogProducts = useMemo(() => {
    const raw = (data ? data.pages.flatMap((page) => page.data) : []).map(sanitizeObjRecord);
    const seen = new Set();
    return raw.filter((it) => {
      const k = `${it.item_category || 'fabric'}::${String(it.article || '').toUpperCase()}::${String(
        it.supplier || it.brand || ''
      ).toUpperCase()}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [data]);

  const localSource = (viewTab === 'FAV' ? favorites : recentProducts).map(sanitizeObjRecord);
  const displayedProducts =
    viewTab === 'CATALOG'
      ? catalogProducts
      : localSource.filter(
          (it) =>
            !searchQuery.trim() ||
            it.article?.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
            it.comp?.toLowerCase().includes(searchQuery.trim().toLowerCase())
        );

  const isFilterActive =
    supplier ||
    activeSeason ||
    activePattern ||
    activeUsage ||
    activeStretch ||
    activeEco ||
    minPrice ||
    maxPrice ||
    targetWidth ||
    targetWeight;

  const openMediaSliderForProduct = (item) => {
    if (isMultiSelectMode) {
      handleCardPress(item);
      return;
    }
    Keyboard.dismiss();
    Haptics.selectionAsync();
    setSliderItem(item);
  };

  const toggleCompareItem = (item) => {
    Haptics.selectionAsync();
    if (compareList.some((c) => c.article === item.article)) {
      setCompareList(compareList.filter((c) => c.article !== item.article));
    } else {
      if (compareList.length >= 3) {
        return Alert.alert('비교함 안내', '품목 비교는 최대 3개까지 가능합니다.');
      }
      setCompareList([...compareList, item]);
    }
  };

  const pushToCart = (item, orderType = '스와치', yards = 1, project = '기본 보관함', memo = '') => {
    const isBtn = item.item_category === 'button' || /^MK(H|W|U|P|OP)/i.test(item.article || '');
    updateCart([
      {
        ...item,
        unit: isBtn ? 'PCS' : item.unit || 'M',
        thumb: item.thumb || detailMedia?.thumb || null,
        cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        priceNum: item.price || item.priceNum || detailMedia?.price || 0,
        orderType,
        estYards: orderType === '스와치' ? 1 : yards,
        project,
        itemMemo: memo.trim(),
        inqPrice: !(Number(item.price || item.priceNum || detailMedia?.price) > 0),
        inqStock: false,
      },
      ...cart,
    ]);
  };

  const handleToggleQuickSwatch = (item) => {
    const inCart = cart.some((c) => c.article === item.article && (c.orderType || '스와치') === '스와치');
    if (inCart) {
      Haptics.selectionAsync();
      updateCart(
        cart.filter((c) => !(c.article === item.article && (c.orderType || '스와치') === '스와치'))
      );
      return;
    }
    const prevDate = checkDuplicateArticle(item.article);
    if (prevDate) {
      Alert.alert('과거 스와치 신청 이력', `${prevDate}에 신청하셨던 품번입니다. 다시 담을까요?`, [
        { text: '취소', style: 'cancel' },
        { text: '담기', onPress: () => pushToCart(item) },
      ]);
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      pushToCart(item);
    }
  };

  const handleCardPress = (item) => {
    if (isMultiSelectMode) {
      Haptics.selectionAsync();
      setMultiSelectedArticles((prev) =>
        prev.some((x) => x.article === item.article)
          ? prev.filter((x) => x.article !== item.article)
          : [...prev, item]
      );
      return;
    }
    Keyboard.dismiss();
    Haptics.selectionAsync();
    addRecentProduct(item);
    setInlineDetailZoom(null);
    setDetailItem(item);
    setSelectedBtnSize(item.size_spec || '');
    setDetailType('스와치');
    setDetailYards(item.item_category === 'button' ? 30 : 1);
    setDetailMemo('');
    setShowCalc(false);
  };

  const renderFallbackTile = (item) => {
    const pal = getSwatchTone(item?.comp);
    const catTag = ITEM_CAT_BADGE[item?.item_category] || pal.tag;
    return (
      <View style={[st.tactileFallback, { backgroundColor: pal.bg }]}>
        <Text style={[st.tactileTagTxt, { color: pal.txt }]}>{catTag}</Text>
        <Text numberOfLines={1} style={[st.tactileCodeTxt, { color: pal.txt }]}>
          {item?.article}
        </Text>
      </View>
    );
  };

  const isZeroResultWithKeyboard =
    kbVisible && searchQuery.trim().length > 0 && displayedProducts.length === 0 && status !== 'pending';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#F8F9FA' }}>
      <View ref={containerRef} collapsable={false} style={{ flex: 1, paddingBottom: kbOverlap }}>
        <View style={st.modeTabsRow}>
          {[
            { key: 'CATALOG', label: '카탈로그' },
            { key: 'FAV', label: `관심 (${favorites.length})` },
            { key: 'RECENT', label: `최근 (${recentProducts.length})` },
          ].map((tab) => (
            <TouchableOpacity
              key={tab.key}
              style={[st.modeTabBtn, viewTab === tab.key && st.modeTabBtnOn]}
              onPress={() => {
                Haptics.selectionAsync();
                setViewTab(tab.key);
              }}
            >
              <Text style={[st.modeTabTxt, viewTab === tab.key && { color: '#FFFFFF' }]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}

          <TouchableOpacity
            style={[
              st.multiToggleBtn,
              { marginLeft: 'auto', marginRight: 4, borderColor: '#FED7AA', backgroundColor: '#FFF4ED' },
            ]}
            onPress={() => openUnregModal(searchQuery.trim())}
          >
            <Text style={{ color: '#EA580C', fontSize: 11, fontWeight: '700' }}>+ 스와치 신청</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              st.multiToggleBtn,
              { marginLeft: 0 },
              isMultiSelectMode && { backgroundColor: '#EA580C', borderColor: '#EA580C' },
            ]}
            onPress={() => {
              setIsMultiSelectMode(!isMultiSelectMode);
              setMultiSelectedArticles([]);
            }}
          >
            <Text style={{ color: isMultiSelectMode ? '#FFFFFF' : '#374151', fontSize: 11, fontWeight: '700' }}>
              {isMultiSelectMode ? '선택 해제' : '다중 선택'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={st.searchContainer}>
          <View style={st.searchBar}>
            <Ionicons name="search" size={18} color="#9CA3AF" />
            <TextInput
              style={st.searchInput}
              placeholder={
                activeItemType === 'button'
                  ? '단추 품번(MKH107) · 소재(소뿔, 너트, 유레아, 자개) 검색'
                  : activeItemType === 'accessory'
                  ? '스카프 · 장갑 · 캐시미어 악세사리 검색'
                  : t('search_placeholder') || '품번, 혼용률, 단추(소뿔·너트), 서플라이어 검색'
              }
              placeholderTextColor="#9CA3AF"
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCorrect={false}
              spellCheck={false}
              autoCapitalize="none"
              returnKeyType="search"
              onSubmitEditing={() => Keyboard.dismiss()}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Ionicons name="close-circle" size={18} color="#D1D5DB" />
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={st.filterToggleBtn}
            onPress={() => {
              Haptics.selectionAsync();
              setLayoutMode(layoutMode === 'LIST' ? 'GRID' : 'LIST');
            }}
          >
            <Ionicons name={layoutMode === 'LIST' ? 'grid-outline' : 'list-outline'} size={19} color="#111827" />
          </TouchableOpacity>

          {kbVisible ? (
            <TouchableOpacity
              style={[
                st.filterToggleBtn,
                { width: 'auto', paddingHorizontal: 11, backgroundColor: '#111827', borderColor: '#111827' },
              ]}
              onPress={() => Keyboard.dismiss()}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>완료</Text>
            </TouchableOpacity>
          ) : viewTab === 'CATALOG' ? (
            <TouchableOpacity style={st.filterToggleBtn} onPress={() => setFilterVisible(true)}>
              <Ionicons name="options-outline" size={20} color="#111827" />
              {isFilterActive ? <View style={st.filterActiveBadge} /> : null}
            </TouchableOpacity>
          ) : null}
        </View>

        {/* 1단 카테고리: 전체 / 원단 / 컬렉션 / 단추 / 악세사리 / ▶ 모션영상 */}
        {viewTab === 'CATALOG' && !isZeroResultWithKeyboard && (
          <View style={{ backgroundColor: '#FFFFFF', paddingBottom: 7 }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: __R.IS_MINI ? 11 : 16, gap: 6 }}
            >
              {ITEM_TYPE_TABS.map((tab) => {
                const on = activeItemType === tab.key;
                const isVid = tab.key === 'video';
                return (
                  <TouchableOpacity
                    key={tab.key}
                    style={[
                      st.typeTabPill,
                      isVid && !on && { backgroundColor: '#FFF4ED', borderColor: '#FED7AA' },
                      on && (isVid ? { backgroundColor: '#EA580C', borderColor: '#EA580C' } : st.typeTabPillOn),
                    ]}
                    onPress={() => handleSelectItemType(tab.key)}
                  >
                    <Text
                      style={[
                        st.typeTabTxt,
                        isVid && !on && { color: '#EA580C', fontWeight: '800' },
                        on && { color: '#FFFFFF', fontWeight: '800' },
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}

              {recentSearches.slice(0, 3).map((rsItem) => (
                <View key={rsItem} style={st.recentChip}>
                  <TouchableOpacity onPress={() => setSearchQuery(rsItem)}>
                    <Text style={{ fontSize: 11, fontWeight: '600', color: '#4B5563' }}>{rsItem}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => removeRecentSearch?.(rsItem)}>
                    <Ionicons name="close" size={12} color="#9CA3AF" />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          </View>
        )}

        {/* 2단 스마트 서브 필터: 단추 탭 -> 소뿔/너트/우드/유레아/자개 | 악세사리 -> 스카프/장갑 | 원단 -> 혼용률 */}
        {viewTab === 'CATALOG' && !isZeroResultWithKeyboard && (
          <View style={st.filterScrollWrapper}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={st.filterScroll}
            >
              {activeItemType === 'button' ? (
                BUTTON_SUB_CHIPS.map((sub) => {
                  const on = activeSubCat === sub.key;
                  return (
                    <TouchableOpacity
                      key={sub.key}
                      style={[st.filterChip, on && st.filterChipActive]}
                      onPress={() => handleSelectSubCat(sub.key)}
                    >
                      <Text style={[st.filterChipText, on && { color: '#FFFFFF' }]}>{sub.label}</Text>
                    </TouchableOpacity>
                  );
                })
              ) : activeItemType === 'accessory' ? (
                ACCESSORY_SUB_CHIPS.map((sub) => {
                  const on = activeSubCat === sub.key;
                  return (
                    <TouchableOpacity
                      key={sub.key}
                      style={[st.filterChip, on && st.filterChipActive]}
                      onPress={() => handleSelectSubCat(sub.key)}
                    >
                      <Text style={[st.filterChipText, on && { color: '#FFFFFF' }]}>{sub.label}</Text>
                    </TouchableOpacity>
                  );
                })
              ) : activeItemType === 'collection' ? (
                COLLECTION_SUB_CHIPS.map((sub) => {
                  const on = activeSubCat === sub.key;
                  return (
                    <TouchableOpacity
                      key={sub.key}
                      style={[st.filterChip, on && st.filterChipActive]}
                      onPress={() => handleSelectSubCat(sub.key)}
                    >
                      <Text style={[st.filterChipText, on && { color: '#FFFFFF' }]}>{sub.label}</Text>
                    </TouchableOpacity>
                  );
                })
              ) : (
                <>
                  {[
                    { k: 'default', l: '미디어·추천순' },
                    { k: 'asc', l: '낮은단가↑' },
                    { k: 'desc', l: '높은단가↓' },
                  ].map((so) => (
                    <TouchableOpacity
                      key={so.k}
                      style={[
                        st.filterChip,
                        sortOrder === so.k && { backgroundColor: '#FFF4ED', borderColor: '#FED7AA' },
                      ]}
                      onPress={() => setSortOrder(so.k)}
                    >
                      <Text style={[st.filterChipText, sortOrder === so.k && { color: '#EA580C' }]}>
                        {so.l}
                      </Text>
                    </TouchableOpacity>
                  ))}
                  {CATEGORIES.map((cat) => (
                    <TouchableOpacity
                      key={cat}
                      style={[st.filterChip, activeCategory === cat && st.filterChipActive]}
                      onPress={() => {
                        setActiveCategory(cat);
                        setQueryFilters((p) => ({ ...p, category: cat }));
                      }}
                    >
                      <Text style={[st.filterChipText, activeCategory === cat && { color: '#FFFFFF' }]}>
                        {cat === 'ALL' ? t('all') || '전체 소재' : cat}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </>
              )}
            </ScrollView>
          </View>
        )}

        {viewTab === 'CATALOG' && status === 'pending' ? (
          <View style={{ padding: 16 }}>
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </View>
        ) : displayedProducts.length === 0 ? (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={[
              st.emptyContainer,
              kbVisible && {
                flexGrow: 0,
                justifyContent: 'flex-start',
                paddingTop: 14,
                paddingBottom: 24,
                paddingHorizontal: 16,
              },
            ]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
          >
            {!kbVisible && (
              <Ionicons name="search-outline" size={42} color="#D1D5DB" style={{ marginBottom: 8 }} />
            )}
            <Text style={st.emptyText}>
              {searchQuery.trim()
                ? `'${searchQuery.trim().toUpperCase()}' 품번이 현재 분류에 없습니다.`
                : t('empty') || '조건에 맞는 품목이 없습니다.'}
            </Text>

            <View
              style={{
                marginTop: kbVisible ? 10 : 16,
                width: '100%',
                maxWidth: 350,
                backgroundColor: '#FFFFFF',
                borderRadius: 12,
                padding: kbVisible ? 13 : 16,
                borderWidth: 1,
                borderColor: '#FED7AA',
                alignItems: 'center',
              }}
            >
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#111827', textAlign: 'center' }}>
                카탈로그 등록 전인 쇼룸 스와치인가요?
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  color: '#6B7280',
                  textAlign: 'center',
                  marginTop: 4,
                  lineHeight: 17,
                }}
              >
                스와치 품번을 적고 카메라로 스와치를 촬영해 바로 신청할 수 있습니다.
              </Text>
              <TouchableOpacity
                style={{
                  marginTop: 11,
                  backgroundColor: '#111827',
                  paddingHorizontal: 16,
                  paddingVertical: 11,
                  borderRadius: 9,
                  width: '100%',
                  alignItems: 'center',
                }}
                onPress={() => openUnregModal(searchQuery.trim())}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>
                  {searchQuery.trim()
                    ? `'${searchQuery.trim().toUpperCase()}' 스와치 신청하기`
                    : '+ 미등록 스와치 신청하기'}
                </Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        ) : (
          <FlatList
            ref={catalogListRef}
            onScroll={(e) => {
              catalogOffsetRef.current = e.nativeEvent.contentOffset.y;
            }}
            scrollEventThrottle={16}
            initialNumToRender={8}
            maxToRenderPerBatch={8}
            windowSize={5}
            removeClippedSubviews={Platform.OS === 'android'}
            key={layoutMode}
            numColumns={layoutMode === 'GRID' ? 2 : 1}
            columnWrapperStyle={layoutMode === 'GRID' ? { gap: 10 } : undefined}
            data={displayedProducts}
            extraData={[cart, favorites, compareList, multiSelectedArticles, isMultiSelectMode, brokenThumbs, spotStockMap]}
            keyExtractor={(item, idx) => `${item.id || item.article}-${idx}`}
            contentContainerStyle={{
              paddingHorizontal: __R.IS_MINI ? 11 : 14,
              paddingBottom: kbVisible ? 24 : 110,
              paddingTop: 10,
            }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            onEndReached={() => {
              if (viewTab === 'CATALOG' && hasNextPage) fetchNextPage();
            }}
            onEndReachedThreshold={0.5}
            ListFooterComponent={
              isFetchingNextPage ? (
                <ActivityIndicator color="#111827" style={{ marginVertical: 16 }} />
              ) : null
            }
            renderItem={({ item }) => {
              const isAdded = cart.some((c) => c.article === item.article);
              const fav = isFavorite(item.article);
              const inCompare = compareList.some((c) => c.article === item.article);
              const multiSel = multiSelectedArticles.some((x) => x.article === item.article);
              const unitPrice = item.price ?? item.priceNum ?? 0;
              const hasValidThumb = item.thumb && !brokenThumbs[item.thumb];
              const hasVideo = Boolean(item.video_url);
              const photoCount = Array.isArray(item.detail_images) ? item.detail_images.length : 0;
              const subCatLabel = inferSubCategoryLabel(item);
              const catBadge = subCatLabel || ITEM_CAT_BADGE[item.item_category] || '';
              const isBtn = item.item_category === 'button' || /^MK(H|W|U|P|OP)/i.test(item.article || '');
              const unitLabel = isBtn || item.item_category === 'accessory' ? 'PCS' : item.unit || 'M';
              const spotMatch = spotStockMap[String(item.article || '').trim().toUpperCase()];

              if (layoutMode === 'GRID') {
                return (
                  <View
                    style={[
                      st.gridCard,
                      (inCompare || multiSel) && { borderColor: '#EA580C', borderWidth: 1.5 },
                    ]}
                  >
                    <View style={{ position: 'relative' }}>
                      <TouchableOpacity
                        activeOpacity={0.88}
                        style={st.gridThumbBox}
                        onPress={() => openMediaSliderForProduct(item)}
                      >
                        {hasValidThumb ? (
                          <FastThumb uri={item.thumb} style={st.thumb} contentFit="cover" onBrokenOriginal={() => setBrokenThumbs((p) => ({ ...p, [item.thumb]: true }))} />
                        ) : (
                          renderFallbackTile(item)
                        )}

                        {hasVideo && (
                          <View style={st.videoBadgeTopLeft}>
                            <Ionicons name="play" size={9} color="#FFFFFF" />
                          </View>
                        )}

                        <View style={st.zoomIconOverlay}>
                          {photoCount > 1 ? (
                            <Text style={st.multiCountTxt}>+{photoCount}</Text>
                          ) : (
                            <Ionicons name="albums-outline" size={11} color="#FFFFFF" />
                          )}
                        </View>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={st.gridFavBtn}
                        onPress={() => {
                          Haptics.selectionAsync();
                          toggleFavorite(item);
                        }}
                      >
                        <Ionicons
                          name={fav ? 'heart' : 'heart-outline'}
                          size={15}
                          color={fav ? '#DC2626' : '#FFFFFF'}
                        />
                      </TouchableOpacity>
                    </View>

                    <TouchableOpacity activeOpacity={0.85} onPress={() => handleCardPress(item)}>
                      {catBadge ? <Text numberOfLines={1} style={st.catMiniLabel}>{catBadge}</Text> : null}
                      <Text
                        style={{ fontSize: 14.5, fontWeight: '700', color: '#111827', marginTop: catBadge ? 2 : 7 }}
                        numberOfLines={1}
                      >
                        {item.article}
                      </Text>
                      <Text style={{ fontSize: 11, color: '#6B7280', marginTop: 2 }} numberOfLines={1}>
                        {item.product_name || (item.comp ? translateComp(item.comp) : item.supplier || item.brand || '-')}
                      </Text>
                    </TouchableOpacity>

                    <View style={[st.rowBetween, { marginTop: 8 }]}>
                      <TouchableOpacity onPress={() => handleCardPress(item)} style={{ flex: 1, marginRight: 4 }}>
                        <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '700', color: '#111827' }}>
                          {unitPrice > 0
                            ? `₩${Number(unitPrice).toLocaleString()}`
                            : spotMatch?.meters > 0
                            ? `⚡스팟 ${spotMatch.meters}M`
                            : '단가 문의'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          st.gridAddBtn,
                          isAdded && { backgroundColor: '#111827', borderColor: '#111827' },
                        ]}
                        onPress={() => handleToggleQuickSwatch(item)}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: isAdded ? '#FFFFFF' : '#111827',
                          }}
                        >
                          {isAdded ? '담김' : '+담기'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              }

              return (
                <TouchableOpacity
                  style={[st.card, (inCompare || multiSel) && { borderColor: '#EA580C', borderWidth: 1.5 }]}
                  activeOpacity={0.88}
                  onPress={() => handleCardPress(item)}
                >
                  <TouchableOpacity
                    style={st.thumbWrapper}
                    activeOpacity={0.86}
                    onPress={() => openMediaSliderForProduct(item)}
                  >
                    {hasValidThumb ? (
                      <FastThumb uri={item.thumb} style={st.thumb} contentFit="cover" onBrokenOriginal={() => setBrokenThumbs((p) => ({ ...p, [item.thumb]: true }))} />
                    ) : (
                      renderFallbackTile(item)
                    )}

                    {hasVideo && (
                      <View style={st.videoBadgeTopLeft}>
                        <Ionicons name="play" size={9} color="#FFFFFF" />
                      </View>
                    )}

                    <View style={st.zoomIconOverlay}>
                      {photoCount > 1 ? (
                        <Text style={st.multiCountTxt}>+{photoCount}</Text>
                      ) : (
                        <Ionicons name="albums-outline" size={11} color="#FFFFFF" />
                      )}
                    </View>
                  </TouchableOpacity>

                  <View style={st.infoWrapper}>
                    <View style={st.cardHeader}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1, marginRight: 6 }}>
                        {catBadge ? (
                          <View style={st.inlineCatPill}>
                            <Text style={st.inlineCatPillTxt}>{catBadge}</Text>
                          </View>
                        ) : null}
                        <Text style={st.supplierText} numberOfLines={1}>
                          {item.brand || item.supplier || (isBtn ? 'MUKU' : 'OBJECT')}
                        </Text>
                      </View>

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <TouchableOpacity
                          onPress={() => toggleCompareItem(item)}
                          style={[st.miniActionChip, inCompare && { backgroundColor: '#FFF4ED' }]}
                        >
                          <Text
                            style={{
                              fontSize: 10,
                              fontWeight: '700',
                              color: inCompare ? '#EA580C' : '#6B7280',
                            }}
                          >
                            비교
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            Haptics.selectionAsync();
                            toggleFavorite(item);
                          }}
                        >
                          <Ionicons
                            name={fav ? 'heart' : 'heart-outline'}
                            size={19}
                            color={fav ? '#DC2626' : '#9CA3AF'}
                          />
                        </TouchableOpacity>
                      </View>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      {isMultiSelectMode && (
                        <Ionicons
                          name={multiSel ? 'checkbox' : 'square-outline'}
                          size={19}
                          color="#EA580C"
                        />
                      )}
                      <Text style={st.article} numberOfLines={1}>
                        {item.article}
                      </Text>
                      {spotMatch?.meters > 0 && (
                        <View style={st.spotReadyBadge}>
                          <Text style={st.spotReadyTxt}>⚡쇼룸 스팟 {spotMatch.meters}M</Text>
                        </View>
                      )}
                    </View>

                    <Text style={st.spec} numberOfLines={1}>
                      {item.product_name
                        ? `${item.product_name}${item.comp ? ` · ${translateComp(item.comp)}` : ''}`
                        : item.comp
                        ? translateComp(item.comp)
                        : subCatLabel || '샘플 · 스와치 확인 가능'}
                    </Text>

                    {(item.size_spec || formatFabricWeight(item.weight) || item.width) ? (
                      <Text style={st.specSub}>
                        {[
                          item.size_spec,
                          formatFabricWeight(item.weight),
                          item.width
                            ? isBtn || item.item_category === 'accessory' || String(item.width).includes('폭') || String(item.width).includes('mm')
                              ? item.width
                              : `폭 ${item.width}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' | ')}
                      </Text>
                    ) : (
                      <View style={{ height: 6 }} />
                    )}

                    <Text style={st.price} numberOfLines={1}>
                      {unitPrice > 0
                        ? `${item.currency || 'KRW'} ${Number(unitPrice).toLocaleString()} / ${unitLabel}`
                        : spotMatch?.price > 0
                        ? `스팟가 ₩${Number(spotMatch.price).toLocaleString()} / M`
                        : isBtn
                        ? '샘플 카드 · 단가 문의'
                        : '단가 문의'}
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={[st.addBtn, isAdded && st.addBtnActive]}
                    onPress={() => handleToggleQuickSwatch(item)}
                  >
                    <Ionicons
                      name={isAdded ? 'checkmark' : 'cart-outline'}
                      size={14}
                      color={isAdded ? '#FFFFFF' : '#111827'}
                    />
                    <Text style={[st.addBtnText, isAdded && { color: '#FFFFFF' }]}>
                      {isAdded ? '담김' : isBtn ? '샘플' : '스와치'}
                    </Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            }}
          />
        )}

        {!kbVisible && isMultiSelectMode && multiSelectedArticles.length > 0 && (
          <View style={st.compareFloatBar}>
            <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
              선택 품목 {multiSelectedArticles.length}종
            </Text>
            <TouchableOpacity
              style={st.compareGoBtn}
              onPress={() => {
                const items = multiSelectedArticles.map((it) => ({
                  ...it,
                  cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  priceNum: it.price || it.priceNum || 0,
                  orderType: '스와치',
                  estYards: 1,
                  project: batchFolder || '기본 보관함',
                }));
                updateCart([...items, ...cart]);
                setMultiSelectedArticles([]);
                setIsMultiSelectMode(false);
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                Alert.alert('일괄 담기 완료', `장바구니에 ${items.length}건을 담았습니다.`);
              }}
            >
              <Text style={{ color: '#111827', fontSize: 12, fontWeight: '700' }}>
                선택 품목 일괄 담기 →
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {!kbVisible && compareList.length > 0 && (
          <View style={st.compareFloatBar}>
            <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
              비교함 {compareList.length}/3개
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity
                onPress={() => setCompareList([])}
                style={{ paddingHorizontal: 8, paddingVertical: 6 }}
              >
                <Text style={{ color: '#D1D5DB', fontSize: 12, fontWeight: '600' }}>비우기</Text>
              </TouchableOpacity>
              <TouchableOpacity style={st.compareGoBtn} onPress={() => setIsCompareOpen(true)}>
                <Text style={{ color: '#111827', fontSize: 12, fontWeight: '700' }}>스펙 비교 →</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      {/* [1] 썸네일 터치 시 즉시 열리는 풀스크린 좌우 슬라이딩 + 15초 모션 뷰어 */}
      <MediaQuickSliderModal
        visible={Boolean(sliderItem)}
        item={sliderItem}
        onClose={() => setSliderItem(null)}
        onOpenDetail={(it) => handleCardPress(it)}
        onAddSwatch={(it) => handleToggleQuickSwatch(it)}
        inCart={
          sliderItem
            ? cart.some((c) => c.article === sliderItem.article && (c.orderType || '스와치') === '스와치')
            : false
        }
      />

      {/* [2] 품번·본문 터치 시 열리는 통합 상세 시트 */}
      <Modal
        visible={!!detailItem}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (inlineDetailZoom) setInlineDetailZoom(null);
          else setDetailItem(null);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={st.modalBackdrop}
        >
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setDetailItem(null)} />
          {detailItem ? (() => {
            const isBtnItem =
              detailItem.item_category === 'button' || /^MK(H|W|U|P|OP)/i.test(detailItem.article || '');
            const effectiveCat = isBtnItem ? 'button' : detailMedia?.category || detailItem.item_category || 'fabric';
            const isTrimDetail = effectiveCat === 'button' || effectiveCat === 'accessory';
            const subCatBadge = inferSubCategoryLabel(detailItem);
            const effectiveComp = detailItem.comp || detailMedia?.comp || '';
            const effectiveWeight = formatFabricWeight(detailItem.weight) || detailMedia?.weight || '';
            const effectiveWidth = detailItem.size_spec || detailItem.width || detailMedia?.width || '';
            const effectivePrice = detailItem.price || detailItem.priceNum || detailMedia?.price || 0;
            const effectiveDesc = detailItem.description || detailMedia?.description || '';
            const effectiveUnit = isTrimDetail ? 'PCS' : detailItem.unit || 'M';
            const spotInfo = spotStockMap[String(detailItem.article || '').trim().toUpperCase()];

            return (
              <View style={[st.detailSheet, { maxHeight: '92%' }]}>
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ paddingBottom: 24 }}
                >
                  <View style={st.rowBetween}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        {(subCatBadge || ITEM_CAT_BADGE[effectiveCat]) ? (
                          <View style={st.inlineCatPill}>
                            <Text style={st.inlineCatPillTxt}>
                              {subCatBadge || ITEM_CAT_BADGE[effectiveCat]}
                            </Text>
                          </View>
                        ) : null}
                        <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '700', color: '#EA580C', flex: 1 }}>
                          {detailItem.brand || detailItem.supplier || (isBtnItem ? 'MUKU' : 'OBJECT')}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 21, fontWeight: '800', color: '#111827', marginTop: 3 }}>
                        {detailItem.article}
                      </Text>
                      {detailItem.product_name ? (
                        <Text style={{ fontSize: 12, color: '#6B7280', marginTop: 1 }}>
                          {detailItem.product_name}
                        </Text>
                      ) : null}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <TouchableOpacity
                        onPress={() =>
                          Share.share({
                            message: `[Object.tex 소싱 공유]\n품번: ${detailItem.article}${
                              subCatBadge ? ` (${subCatBadge})` : ''
                            }\n소재: ${effectiveComp || '-'}\n규격: ${effectiveWidth || '-'}`,
                          })
                        }
                      >
                        <Ionicons name="share-social-outline" size={21} color="#4B5563" />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => setDetailItem(null)}>
                        <Ionicons name="close" size={25} color="#111827" />
                      </TouchableOpacity>
                    </View>
                  </View>

                  <FabricMediaGallery
                    thumb={detailMedia?.thumb || detailItem.thumb}
                    detailImages={detailMedia?.detailImages}
                    videoUrl={detailMedia?.videoUrl}
                    height={264}
                    onPressZoom={(uri) => setInlineDetailZoom(uri)}
                  />

                  {/* 쇼룸 스팟 재고가 있는 품번일 경우 즉시출고 안내 배너 */}
                  {spotInfo?.meters > 0 && (
                    <View style={st.spotAlertBanner}>
                      <Ionicons name="flash" size={15} color="#EA580C" />
                      <Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: '#9A3412', marginLeft: 6 }}>
                        서울 쇼룸 스팟 아카이브 잔여 {spotInfo.meters}M ({spotInfo.rolls}롤) 보유 · 즉시 출고 가능
                      </Text>
                    </View>
                  )}

                  <View style={st.specTable}>
                    {subCatBadge ? (
                      <Text style={st.specLine}>카테고리: {subCatBadge}</Text>
                    ) : null}
                    <Text style={st.specLine}>
                      {isTrimDetail ? '소재 / 원료' : '혼용률'}:{' '}
                      {effectiveComp ? translateComp(effectiveComp) : subCatBadge || '실물 샘플 확인 가능'}
                    </Text>
                    {(effectiveWeight || effectiveWidth) ? (
                      <Text style={st.specLine}>
                        규격:{' '}
                        {[
                          effectiveWeight,
                          effectiveWidth
                            ? isTrimDetail || String(effectiveWidth).includes('폭') || String(effectiveWidth).includes('mm')
                              ? effectiveWidth
                              : `폭 ${effectiveWidth}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' | ')}
                      </Text>
                    ) : null}
                    <Text style={[st.specLine, { color: '#EA580C', fontWeight: '700' }]}>
                      단가:{' '}
                      {effectivePrice > 0
                        ? `${detailItem.currency || 'KRW'} ${Number(effectivePrice).toLocaleString()} / ${effectiveUnit}`
                        : isBtnItem
                        ? '단가 문의 (샘플 카드 신청 가능)'
                        : '단가 문의 (무료 스와치 가능)'}
                    </Text>
                    {effectiveDesc ? (
                      <Text style={{ fontSize: 12, color: '#4B5563', lineHeight: 18, marginTop: 4 }}>
                        {effectiveDesc}
                      </Text>
                    ) : null}
                  </View>

                  {/* [단추 전용] 희망 직경(mm / L 호수) 원클릭 선택기 */}
                  {isBtnItem && (
                    <View style={st.btnSizePickerBox}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#111827', marginBottom: 7 }}>
                        희망 단추 규격 선택 (mm · L 호수)
                      </Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                        {BUTTON_SIZE_PRESETS.map((sz) => {
                          const active = selectedBtnSize === sz.mm;
                          return (
                            <TouchableOpacity
                              key={sz.mm}
                              style={[st.btnSizeChip, active && st.btnSizeChipOn]}
                              onPress={() => {
                                Haptics.selectionAsync();
                                setSelectedBtnSize(active ? '' : sz.mm);
                              }}
                            >
                              <Text style={[st.btnSizeTitle, active && { color: '#FFFFFF' }]}>{sz.mm}</Text>
                              <Text style={[st.btnSizeUse, active && { color: '#D1D5DB' }]}>{sz.use}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>
                  )}

                  {/* [원단 전용] 요척·중량 계산기 */}
                  {!isTrimDetail && (
                    <>
                      <TouchableOpacity style={st.calcToggleRow} onPress={() => setShowCalc(!showCalc)}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#111827' }}>
                          길이(M↔YD) · 중량(GSM↔g/yd) · 벌수 요척 계산기
                        </Text>
                        <Ionicons name={showCalc ? 'chevron-up' : 'chevron-down'} size={16} color="#4B5563" />
                      </TouchableOpacity>

                      {showCalc &&
                        (() => {
                          const wIn =
                            parseInt(String(effectiveWidth || '58').replace(/[^0-9]/g, ''), 10) || 58;
                          const gsmNum = parseFloat(calcGsm) || 0;
                          const gPerYd = (gsmNum * wIn * 0.02322576).toFixed(0);
                          const ozPerYd2 = (gsmNum / 33.906).toFixed(1);
                          const pcs = parseInt(garmentPieces || '0', 10) || 0;
                          const estTotalYd = Math.ceil(pcs * garmentBaseYd * (wIn < 52 ? 1.18 : 1.0));

                          return (
                            <View style={st.calcBox}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                                <TextInput
                                  style={st.calcInput}
                                  keyboardType="numeric"
                                  value={calcInputM}
                                  onChangeText={setCalcInputM}
                                />
                                <Text style={{ fontSize: 11, fontWeight: '600', color: '#374151', flex: 1 }}>
                                  {calcInputM || 0} M ={' '}
                                  <Text style={{ color: '#EA580C', fontWeight: '700' }}>
                                    {((parseFloat(calcInputM) || 0) * 1.0936).toFixed(1)} YD
                                  </Text>{' '}
                                  | {calcInputM || 0} YD ={' '}
                                  <Text style={{ color: '#059669', fontWeight: '700' }}>
                                    {((parseFloat(calcInputM) || 0) * 0.9144).toFixed(1)} M
                                  </Text>
                                </Text>
                              </View>
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 8,
                                  paddingVertical: 8,
                                  borderTopWidth: 1,
                                  borderTopColor: '#FED7AA',
                                }}
                              >
                                <TextInput
                                  style={st.calcInput}
                                  keyboardType="numeric"
                                  value={calcGsm}
                                  onChangeText={setCalcGsm}
                                />
                                <Text style={{ fontSize: 11, fontWeight: '600', color: '#374151', flex: 1 }}>
                                  GSM → 폭 {wIn}" 기준{' '}
                                  <Text style={{ color: '#EA580C', fontWeight: '700' }}>{gPerYd} g/yd</Text> |{' '}
                                  <Text style={{ fontWeight: '700' }}>{ozPerYd2} oz</Text>
                                </Text>
                              </View>
                              <View style={{ borderTopWidth: 1, borderTopColor: '#FED7AA', paddingTop: 8 }}>
                                <View style={{ flexDirection: 'row', gap: 5, marginBottom: 8 }}>
                                  {[
                                    ['셔츠/탑', 1.6],
                                    ['팬츠', 1.5],
                                    ['자켓/코트', 2.8],
                                    ['원피스', 2.5],
                                  ].map(([gName, yd]) => (
                                    <TouchableOpacity
                                      key={gName}
                                      onPress={() => setGarmentBaseYd(yd)}
                                      style={{
                                        flex: 1,
                                        paddingVertical: 5,
                                        borderRadius: 7,
                                        backgroundColor: garmentBaseYd === yd ? '#111827' : '#FFFFFF',
                                        alignItems: 'center',
                                        borderWidth: 1,
                                        borderColor: '#E5E7EB',
                                      }}
                                    >
                                      <Text
                                        style={{
                                          fontSize: 10.5,
                                          fontWeight: '700',
                                          color: garmentBaseYd === yd ? '#FFFFFF' : '#374151',
                                        }}
                                      >
                                        {gName}
                                      </Text>
                                    </TouchableOpacity>
                                  ))}
                                </View>
                                <View style={st.rowBetween}>
                                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <TextInput
                                      style={[st.calcInput, { width: 56, height: 34 }]}
                                      keyboardType="numeric"
                                      value={garmentPieces}
                                      onChangeText={setGarmentPieces}
                                    />
                                    <Text style={{ fontSize: 11, fontWeight: '600', color: '#374151' }}>
                                      벌 생산 → 약{' '}
                                      <Text style={{ color: '#EA580C', fontWeight: '700' }}>{estTotalYd} YD</Text>
                                    </Text>
                                  </View>
                                  <TouchableOpacity
                                    style={{
                                      backgroundColor: '#111827',
                                      paddingHorizontal: 10,
                                      paddingVertical: 6,
                                      borderRadius: 7,
                                    }}
                                    onPress={() => {
                                      setDetailType(estTotalYd >= 20 ? '메인' : '샘플');
                                      setDetailYards(Math.max(1, estTotalYd));
                                    }}
                                  >
                                    <Text style={{ color: '#FFFFFF', fontSize: 10.5, fontWeight: '700' }}>
                                      수량 적용
                                    </Text>
                                  </TouchableOpacity>
                                </View>
                              </View>
                            </View>
                          );
                        })()}
                    </>
                  )}

                  <View style={{ height: 12 }} />

                  <View style={[st.rowBetween, { marginBottom: 10 }]}>
                    <View style={{ flexDirection: 'row', backgroundColor: '#F3F4F6', borderRadius: 9, padding: 3 }}>
                      {['스와치', '샘플', '메인'].map((tp) => {
                        const displayTp = isBtnItem && tp === '스와치' ? '샘플카드' : tp;
                        return (
                          <TouchableOpacity
                            key={tp}
                            onPress={() => {
                              setDetailType(tp);
                              if (isBtnItem && tp !== '스와치' && detailYards < 10) setDetailYards(50);
                            }}
                            style={{
                              paddingHorizontal: 13,
                              paddingVertical: 6,
                              borderRadius: 7,
                              backgroundColor: detailType === tp ? '#111827' : 'transparent',
                            }}
                          >
                            <Text
                              style={{
                                fontWeight: '700',
                                fontSize: 12.5,
                                color: detailType === tp ? '#FFFFFF' : '#6B7280',
                              }}
                            >
                              {displayTp}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    {detailType !== '스와치' && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <TouchableOpacity
                          onPress={() => setDetailYards(Math.max(1, detailYards - (isBtnItem ? 10 : 1)))}
                          style={st.qtyStep}
                        >
                          <Ionicons name="remove" size={16} color="#111827" />
                        </TouchableOpacity>
                        <Text style={{ fontWeight: '700', fontSize: 14.5 }}>
                          {detailYards} {effectiveUnit}
                        </Text>
                        <TouchableOpacity
                          onPress={() => setDetailYards(detailYards + (isBtnItem ? 10 : 1))}
                          style={st.qtyStep}
                        >
                          <Ionicons name="add" size={16} color="#111827" />
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>

                  <TextInput
                    style={st.memoInput}
                    placeholder={
                      isBtnItem
                        ? '컬러 번호 · 홀(2홀/4홀) · 각인 등 요청 메모'
                        : '컬러 지정 / 요청 메모 (예: Black, 컬러카드 동봉)'
                    }
                    placeholderTextColor="#9CA3AF"
                    value={detailMemo}
                    onChangeText={setDetailMemo}
                  />

                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                    <TouchableOpacity
                      style={st.subActionBtn}
                      onPress={() => {
                        const sec =
                          effectiveCat === 'button' || effectiveCat === 'accessory'
                            ? effectiveCat
                            : 'fabric';
                        const targetUrl =
                          detailItem.web_url ||
                          `https://object-tex.com/shop/${sec}/code/${encodeURIComponent(detailItem.article)}`;
                        Linking.openURL(targetUrl);
                      }}
                    >
                      <Text style={{ fontWeight: '700', color: '#374151', fontSize: 13 }}>웹 상세</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={st.mainCartBtn}
                      onPress={() => {
                        const finalMemo = [
                          isBtnItem && selectedBtnSize ? `[단추규격: ${selectedBtnSize}]` : '',
                          subCatBadge ? `[${subCatBadge}]` : '',
                          detailMemo.trim(),
                        ]
                          .filter(Boolean)
                          .join(' ');
                        pushToCart(detailItem, detailType, detailYards, detailFolder, finalMemo);
                        setDetailItem(null);
                        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                      }}
                    >
                      <Text style={{ fontWeight: '700', color: '#FFFFFF', fontSize: 14 }}>
                        {isBtnItem && detailType === '스와치' ? '단추 샘플카드' : detailType} 장바구니 담기
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* [신규 디벨롭] 원단 상세에서 어울리는 매칭 단추(Cross-Sourcing) 바로 비교·담기 */}
                  {matchingButtons.length > 0 && (
                    <View style={{ marginTop: 18, paddingTop: 14, borderTopWidth: 1, borderTopColor: '#F3F4F6' }}>
                      <View style={[st.rowBetween, { marginBottom: 8 }]}>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: '#111827' }}>
                          이 원단과 잘 어울리는 매칭 단추 추천
                        </Text>
                        <TouchableOpacity
                          onPress={() => {
                            setDetailItem(null);
                            handleSelectItemType('button');
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#EA580C' }}>단추 전체 ›</Text>
                        </TouchableOpacity>
                      </View>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        {matchingButtons.map((btn) => {
                          const btnSub = inferSubCategoryLabel(btn);
                          return (
                            <TouchableOpacity
                              key={`mbtn-${btn.id || btn.article}`}
                              style={st.simCard}
                              onPress={() => {
                                Haptics.selectionAsync();
                                setInlineDetailZoom(null);
                                setSelectedBtnSize(btn.size_spec || '');
                                setDetailItem(btn);
                              }}
                            >
                              <View style={st.simThumbBox}>
                                <Image source={{ uri: btn.thumb }} style={st.thumb} contentFit="cover" />
                                {btn.video_url ? (
                                  <View style={st.videoBadgeTopLeft}>
                                    <Ionicons name="play" size={8} color="#FFFFFF" />
                                  </View>
                                ) : null}
                              </View>
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#EA580C', marginTop: 5 }} numberOfLines={1}>
                                {btnSub || 'BUTTON'}
                              </Text>
                              <Text style={{ fontSize: 13, fontWeight: '700', color: '#111827', marginTop: 1 }} numberOfLines={1}>
                                {btn.article}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>
                  )}

                  {similarFabrics.length > 0 && (
                    <View style={{ marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#F3F4F6' }}>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#111827', marginBottom: 8 }}>
                        함께 비교하면 좋은 유사 {isBtnItem ? '단추' : '품목'}
                      </Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        {similarFabrics.map((sim) => (
                          <TouchableOpacity
                            key={sim.id || sim.article}
                            style={st.simCard}
                            onPress={() => {
                              Haptics.selectionAsync();
                              setInlineDetailZoom(null);
                              setDetailItem(sim);
                            }}
                          >
                            <View style={st.simThumbBox}>
                              {sim.thumb ? (
                                <Image source={{ uri: sim.thumb }} style={st.thumb} contentFit="cover" />
                              ) : (
                                renderFallbackTile(sim)
                              )}
                            </View>
                            <Text style={{ fontSize: 13, fontWeight: '700', color: '#111827', marginTop: 6 }} numberOfLines={1}>
                              {sim.article}
                            </Text>
                            <Text style={{ fontSize: 10.5, color: '#6B7280', marginTop: 2 }} numberOfLines={1}>
                              {inferSubCategoryLabel(sim) || sim.comp || '-'}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>
                  )}
                </ScrollView>

                {inlineDetailZoom && (
                  <View style={[StyleSheet.absoluteFillObject, st.inlineZoomDark]}>
                    <SafeAreaView style={{ flex: 1 }}>
                      <View style={[st.rowBetween, { paddingHorizontal: 16, paddingVertical: 12 }]}>
                        <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '700' }}>
                          {detailItem.article} · 두 손가락으로 확대
                        </Text>
                        <TouchableOpacity onPress={() => setInlineDetailZoom(null)} style={{ padding: 4 }}>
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
                          source={{ uri: inlineDetailZoom }}
                          style={{ width: SCREEN_WIDTH, height: SCREEN_WIDTH * 1.1 }}
                          contentFit="contain"
                        />
                      </ScrollView>
                    </SafeAreaView>
                  </View>
                )}
              </View>
            );
          })() : null}
        </KeyboardAvoidingView>
      </Modal>

      {/* 3종 스펙 비교 모달 */}
      <Modal
        visible={isCompareOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsCompareOpen(false)}
      >
        <View style={st.modalBackdrop}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setIsCompareOpen(false)} />
          <View style={[st.detailSheet, { maxHeight: '86%' }]}>
            <View style={[st.rowBetween, { marginBottom: 14 }]}>
              <Text style={{ fontSize: 16.5, fontWeight: '700', color: '#111827' }}>
                스펙 · 조직 비교 ({compareList.length}종)
              </Text>
              <TouchableOpacity onPress={() => setIsCompareOpen(false)}>
                <Ionicons name="close" size={24} color="#111827" />
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {compareList.map((c) => {
                  const p = c.price ?? c.priceNum ?? 0;
                  return (
                    <View key={c.article} style={st.compareCol}>
                      <TouchableOpacity
                        activeOpacity={0.88}
                        style={st.compareThumbBox}
                        onPress={() => {
                          setIsCompareOpen(false);
                          setTimeout(() => setSliderItem(c), 180);
                        }}
                      >
                        {c.thumb ? (
                          <Image source={{ uri: c.thumb }} style={st.thumb} contentFit="cover" />
                        ) : (
                          renderFallbackTile(c)
                        )}
                      </TouchableOpacity>
                      <Text style={{ fontSize: 15.5, fontWeight: '700', color: '#111827', marginBottom: 5 }}>
                        {c.article}
                      </Text>
                      <Text style={st.cmpRow}>분류: {inferSubCategoryLabel(c) || c.item_category || '원단'}</Text>
                      <Text style={st.cmpRow}>공급처: {c.brand || c.supplier || 'OBJECT'}</Text>
                      <Text style={st.cmpRow}>소재: {c.comp ? translateComp(c.comp) : '-'}</Text>
                      <Text style={st.cmpRow}>규격: {[c.weight, c.width].filter(Boolean).join(' / ') || '-'}</Text>
                      <Text style={[st.cmpRow, { color: '#EA580C', fontWeight: '700' }]}>
                        단가: {p > 0 ? `₩${Number(p).toLocaleString()}` : '문의'}
                      </Text>
                      <TouchableOpacity
                        style={{
                          marginTop: 10,
                          backgroundColor: '#111827',
                          paddingVertical: 8,
                          borderRadius: 8,
                          alignItems: 'center',
                        }}
                        onPress={() => {
                          pushToCart(c);
                          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                        }}
                      >
                        <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>+ 샘플 담기</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={isLangMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsLangMenuOpen(false)}
      >
        <TouchableWithoutFeedback onPress={() => setIsLangMenuOpen(false)}>
          <View style={st.langModalOverlay}>
            <View style={st.langDropdown}>
              {LANGUAGES.map((item) => (
                <TouchableOpacity
                  key={item.code}
                  style={st.langItem}
                  onPress={() => {
                    setLang(item.code);
                    setIsLangMenuOpen(false);
                  }}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: lang === item.code ? '700' : '500',
                      color: '#111827',
                    }}
                  >
                    {item.label}
                  </Text>
                  {lang === item.code && <Ionicons name="checkmark" size={18} color="#EA580C" />}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* 상세 스펙 필터 모달 */}
      <Modal
        animationType="slide"
        transparent
        visible={isFilterVisible}
        onRequestClose={() => setFilterVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={st.modalBackdrop}
        >
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setFilterVisible(false)} />
          <View style={[st.detailSheet, { height: '84%' }]}>
            <View style={st.rowBetween}>
              <Text style={{ fontSize: 16.5, fontWeight: '700', color: '#111827' }}>
                {t('filter') || '상세 스펙 필터'}
              </Text>
              <TouchableOpacity onPress={() => setFilterVisible(false)}>
                <Ionicons name="close" size={24} color="#111827" />
              </TouchableOpacity>
            </View>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={{ marginTop: 10 }}
            >
              <Text style={st.fLabel}>공급처 (서플라이어)</Text>
              <TextInput
                style={st.fInput}
                value={supplier}
                onChangeText={setSupplier}
                placeholder="예: STYLEM, SUNWELL, MUKU, JOSHUA ELLIS"
                placeholderTextColor="#9CA3AF"
              />
              {[
                ['시즌', SEASONS, activeSeason, setActiveSeason],
                ['패턴', PATTERNS, activePattern, setActivePattern],
                ['용도', USAGES, activeUsage, setActiveUsage],
                ['신축성', STRETCHES, activeStretch, setActiveStretch],
                ['친환경', ECO_FEATURES, activeEco, setActiveEco],
              ].map(([title, arr, cur, setter]) => (
                <View key={title}>
                  <Text style={st.fLabel}>{title}</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    {arr.map((v) => (
                      <TouchableOpacity
                        key={v}
                        onPress={() => setter(cur === v ? '' : v)}
                        style={[st.subChip, cur === v && { backgroundColor: '#111827' }]}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '600',
                            color: cur === v ? '#FFFFFF' : '#4B5563',
                          }}
                        >
                          {v}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              ))}
              <Text style={st.fLabel}>단가 범위</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TextInput
                  style={[st.fInput, { flex: 1 }]}
                  keyboardType="numeric"
                  placeholder="최소"
                  placeholderTextColor="#9CA3AF"
                  value={minPrice}
                  onChangeText={setMinPrice}
                />
                <TextInput
                  style={[st.fInput, { flex: 1 }]}
                  keyboardType="numeric"
                  placeholder="최대"
                  placeholderTextColor="#9CA3AF"
                  value={maxPrice}
                  onChangeText={setMaxPrice}
                />
              </View>
              <Text style={st.fLabel}>규격 (폭 cm · 단추 mm) / 중량</Text>
              <View style={{ flexDirection: 'row', gap: 10, marginBottom: 24 }}>
                <TextInput
                  style={[st.fInput, { flex: 1 }]}
                  placeholder="규격 (예: 145 또는 15mm)"
                  placeholderTextColor="#9CA3AF"
                  value={targetWidth}
                  onChangeText={setTargetWidth}
                />
                <TextInput
                  style={[st.fInput, { flex: 1 }]}
                  placeholder="중량 (예: 220)"
                  placeholderTextColor="#9CA3AF"
                  value={targetWeight}
                  onChangeText={setTargetWeight}
                />
              </View>
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 10, paddingTop: 12 }}>
              <TouchableOpacity
                style={{
                  flex: 1,
                  paddingVertical: 13,
                  borderRadius: 10,
                  backgroundColor: '#F3F4F6',
                  alignItems: 'center',
                }}
                onPress={() => {
                  setSupplier('');
                  setActiveSeason('');
                  setActivePattern('');
                  setActiveUsage('');
                  setActiveStretch('');
                  setActiveEco('');
                  setMinPrice('');
                  setMaxPrice('');
                  setTargetWidth('');
                  setTargetWeight('');
                }}
              >
                <Text style={{ fontWeight: '700', color: '#4B5563' }}>초기화</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{
                  flex: 2,
                  paddingVertical: 13,
                  borderRadius: 10,
                  backgroundColor: '#111827',
                  alignItems: 'center',
                }}
                onPress={() => {
                  setFilterVisible(false);
                  setQueryFilters({
                    search: searchQuery,
                    itemType: activeItemType,
                    subCat: activeSubCat,
                    category: activeCategory,
                    supplier,
                    season: activeSeason,
                    pattern: activePattern,
                    usage: activeUsage,
                    stretch: activeStretch,
                    eco: activeEco,
                    minPrice,
                    maxPrice,
                    width: targetWidth,
                    weight: targetWeight,
                  });
                }}
              >
                <Text style={{ fontWeight: '700', color: '#FFFFFF' }}>적용하기</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <UnregisteredFabricModal
        visible={unregModalOpen}
        initialArticle={unregSeed}
        onClose={() => setUnregModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  langBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 5.5,
    borderRadius: 16,
    gap: 5,
  },
  langBtnText: { fontWeight: '700', fontSize: 12, color: '#111827' },
  headerCartBtn: { padding: 8, marginRight: 10 },
  badge: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: '#EA580C',
    width: 17,
    height: 17,
    borderRadius: 8.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '700' },
  modeTabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: __R.IS_MINI ? 11 : 16,
    paddingTop: 8,
    paddingBottom: 4,
    backgroundColor: '#FFFFFF',
    gap: __R.IS_MINI ? 5 : 6,
  },
  modeTabBtn: {
    paddingHorizontal: __R.IS_MINI ? 9 : 12,
    paddingVertical: __R.IS_MINI ? 5.5 : 7,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
  },
  modeTabBtnOn: { backgroundColor: '#111827' },
  modeTabTxt: { fontSize: __R.IS_MINI ? 11.5 : 12, fontWeight: '600', color: '#4B5563' },
  multiToggleBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  searchContainer: {
    flexDirection: 'row',
    paddingHorizontal: __R.IS_MINI ? 11 : 16,
    paddingVertical: __R.IS_MINI ? 7 : 10,
    gap: __R.IS_MINI ? 6 : 8,
    backgroundColor: '#FFFFFF',
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: __R.IS_MINI ? 38 : 43,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  searchInput: { flex: 1, marginLeft: 7, fontSize: 13, color: '#111827', fontWeight: '500' },
  filterToggleBtn: {
    width: __R.IS_MINI ? 38 : 43,
    height: __R.IS_MINI ? 38 : 43,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  filterActiveBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#F97316',
  },
  typeTabPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  typeTabPillOn: { backgroundColor: '#111827', borderColor: '#111827' },
  typeTabTxt: { fontSize: 12, fontWeight: '700', color: '#4B5563' },

  recentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EAECEF',
    gap: 4,
  },
  filterScrollWrapper: {
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
    backgroundColor: '#FFFFFF',
    paddingBottom: 9,
  },
  filterScroll: { paddingHorizontal: __R.IS_MINI ? 11 : 16, gap: 6 },
  filterChip: {
    paddingHorizontal: __R.IS_MINI ? 11 : 13,
    paddingVertical: __R.IS_MINI ? 6 : 7,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  filterChipActive: { backgroundColor: '#111827', borderColor: '#111827' },
  filterChipText: { fontSize: 12, fontWeight: '600', color: '#6B7280' },
  emptyContainer: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  emptyText: { fontSize: 13.5, color: '#6B7280', fontWeight: '600', textAlign: 'center' },

  card: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: __R.IS_MINI ? 10 : 13,
    marginBottom: __R.IS_MINI ? 8 : 11,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  gridCard: {
    flex: 1,
    maxWidth: '48.8%',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  gridThumbBox: {
    width: '100%',
    height: __R.IS_MINI ? 118 : 136,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  gridFavBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(17,24,39,0.5)',
    padding: 5,
    borderRadius: 12,
  },
  gridAddBtn: { paddingHorizontal: 8, paddingVertical: 4.5, borderRadius: 7, borderWidth: 1, borderColor: '#D1D5DB' },

  thumbWrapper: {
    width: __R.IS_MINI ? 74 : 88,
    height: __R.IS_MINI ? 94 : 110,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    marginRight: __R.IS_MINI ? 10 : 13,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#F3F4F6',
  },
  thumb: { width: '100%', height: '100%' },
  tactileFallback: { flex: 1, width: '100%', justifyContent: 'center', alignItems: 'center', padding: 6 },
  tactileTagTxt: { fontSize: 8.5, fontWeight: '800', letterSpacing: 0.6, opacity: 0.65 },
  tactileCodeTxt: { fontSize: 11, fontWeight: '800', marginTop: 2 },

  videoBadgeTopLeft: {
    position: 'absolute',
    top: 5,
    left: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2.5,
    backgroundColor: 'rgba(234,88,12,0.92)',
    paddingHorizontal: 5.5,
    paddingVertical: 2,
    borderRadius: 6,
  },
  videoBadgeTxt: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '800' },
  zoomIconOverlay: {
    position: 'absolute',
    bottom: 5,
    right: 5,
    backgroundColor: 'rgba(17,24,39,0.66)',
    paddingHorizontal: 5,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  multiCountTxt: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },

  catMiniLabel: { fontSize: 9.5, fontWeight: '800', color: '#EA580C', marginTop: 6, letterSpacing: 0.3 },
  inlineCatPill: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  inlineCatPillTxt: { color: '#EA580C', fontSize: 9, fontWeight: '800', letterSpacing: 0.2 },

  spotReadyBadge: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  spotReadyTxt: { fontSize: 9.5, fontWeight: '800', color: '#065F46' },
  spotAlertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 9,
    paddingHorizontal: 11,
    paddingVertical: 9,
    marginTop: 10,
  },

  btnSizePickerBox: {
    marginTop: 10,
    backgroundColor: '#F8F9FA',
    borderRadius: 10,
    padding: 11,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  btnSizeChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },
  btnSizeChipOn: { backgroundColor: '#111827', borderColor: '#111827' },
  btnSizeTitle: { fontSize: 11.5, fontWeight: '800', color: '#111827' },
  btnSizeUse: { fontSize: 9.5, fontWeight: '600', color: '#6B7280', marginTop: 1 },

  infoWrapper: { flex: 1, justifyContent: 'center', paddingBottom: 4 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
  supplierText: { fontSize: 11, color: '#6B7280', fontWeight: '600', flex: 1 },
  miniActionChip: { backgroundColor: '#F3F4F6', paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 6 },
  article: { fontSize: __R.IS_MINI ? 16.5 : 18, fontWeight: '700', color: '#111827', marginBottom: 2 },
  spec: { fontSize: 12, color: '#4B5563', fontWeight: '500' },
  specSub: { fontSize: 11, color: '#9CA3AF', marginTop: 2, marginBottom: 7 },
  price: {
    fontSize: __R.IS_MINI ? 13 : 14,
    fontWeight: '700',
    color: '#111827',
    paddingRight: __R.IS_MINI ? 68 : 76,
  },
  addBtn: {
    position: 'absolute',
    bottom: __R.IS_MINI ? 10 : 12,
    right: __R.IS_MINI ? 10 : 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: __R.IS_MINI ? 8.5 : 10.5,
    paddingVertical: __R.IS_MINI ? 5.5 : 6.5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    gap: 3,
  },
  addBtnActive: { backgroundColor: '#111827', borderColor: '#111827' },
  addBtnText: { fontSize: 11.5, fontWeight: '700', color: '#111827' },

  compareFloatBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 14,
    backgroundColor: '#111827',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    elevation: 6,
  },
  compareGoBtn: { backgroundColor: '#FFFFFF', paddingHorizontal: 11, paddingVertical: 6.5, borderRadius: 8 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(17,24,39,0.48)', justifyContent: 'flex-end' },
  detailSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
  },
  inlineZoomDark: { backgroundColor: 'rgba(11,15,25,0.96)', zIndex: 60 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  specTable: { backgroundColor: '#F8F9FA', borderRadius: 10, padding: 12, marginTop: 12, gap: 4 },
  specLine: { fontSize: 12.5, fontWeight: '600', color: '#374151' },
  calcToggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
    marginTop: 10,
  },
  calcBox: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 9,
    padding: 10,
    marginTop: 6,
  },
  calcInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    width: 68,
    height: 36,
    textAlign: 'center',
    fontWeight: '700',
    color: '#111827',
  },
  qtyStep: { padding: 7, backgroundColor: '#F3F4F6', borderRadius: 8 },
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
  subActionBtn: {
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainCartBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 10,
    backgroundColor: '#111827',
    alignItems: 'center',
    justifyContent: 'center',
  },
  simCard: {
    width: 128,
    backgroundColor: '#F8F9FA',
    borderRadius: 10,
    padding: 8,
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  simThumbBox: {
    width: '100%',
    height: 82,
    borderRadius: 7,
    overflow: 'hidden',
    backgroundColor: '#EAECEF',
  },
  compareCol: {
    width: 176,
    backgroundColor: '#F8F9FA',
    borderRadius: 12,
    padding: 11,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  compareThumbBox: {
    width: '100%',
    height: 104,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#EAECEF',
    marginBottom: 8,
  },
  cmpRow: { fontSize: 12, color: '#374151', fontWeight: '600', marginVertical: 2.5 },
  langModalOverlay: { flex: 1, backgroundColor: 'rgba(17,24,39,0.35)', paddingTop: 60, paddingLeft: 16 },
  langDropdown: { backgroundColor: '#FFFFFF', borderRadius: 12, width: 170, paddingVertical: 6, borderWidth: 1, borderColor: '#EAECEF' },
  langItem: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 11, paddingHorizontal: 16 },
  fLabel: { fontSize: 12.5, fontWeight: '700', color: '#111827', marginTop: 14, marginBottom: 7 },
  fInput: {
    backgroundColor: '#F8F9FA',
    borderRadius: 9,
    padding: 11,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#111827',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  subChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: '#F3F4F6', marginRight: 7 },
});