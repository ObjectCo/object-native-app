import React, { useContext, useEffect, useState, useCallback, useLayoutEffect, useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView, RefreshControl, TextInput, Alert, SafeAreaView, Share, ActivityIndicator, TouchableWithoutFeedback } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import { useFocusEffect } from '@react-navigation/native';
import { AppContext } from '../contexts/AppContext';
import FallbackThumbnail from '../components/FallbackThumbnail';
import ScanArchiveModal from '../components/ScanArchiveModal';
import AddressBookModal from '../components/AddressBookModal';
import ConciergeFAB from '../components/ConciergeFAB';
import NotificationCenterModal from '../components/NotificationCenterModal';
import { MediaQuickSliderModal } from '../components/FabricMediaGallery';
import MyActiveSpotHoldsBanner from '../components/MyActiveSpotHoldsBanner';
import { supabase } from '../../supabase';
import { CONFIG } from '../config';
import { formatFullAddress } from '../utils';
import * as __R from '../utils/responsive';
import { cleanObjArticle, sanitizeObjRecord } from '../utils/cleanArticle';
import { FastThumb } from '../utils/fastBoot';
import { formatButtonCardPrice, stripButtonSizeFromMemo } from '../utils/buttonSizePricing';
import { useMoodboardStore } from '../utils/moodboardStore';
import { useLiveNotifications } from '../utils/liveNotifStore';
import { useAppSettings } from '../utils/appSettingsStore';
const i18n = {
  KO: {
    tabHistory: '발주·홀딩',
    tabScrap: '스크랩북',
    tabActivity: '내 활동',
    tabProfile: '프로필·배송지',
    company: '업체명 (Company)',
    name: '고객사 담당자명 (Name)',
    phone: '연락처 (Phone)',
    address: '기본 수령 주소지 (Address)',
    manager: '오브젝트 담당 매니저',
    searchAddr: '주소 검색',
    saveBtn: '프로필 · 기본 배송지 저장',
    reqDetail: '발주 · 요청 상세 내역'
  },
  EN: {
    tabHistory: 'Orders',
    tabScrap: 'Scrapbook',
    tabActivity: 'Activity',
    tabProfile: 'Profile',
    company: 'Company',
    name: 'Name',
    phone: 'Phone',
    address: 'Shipping Address',
    manager: 'Object Manager',
    searchAddr: 'Search',
    saveBtn: 'Save Profile',
    reqDetail: 'Order Details'
  },
  JP: {
    tabHistory: '発注履歴',
    tabScrap: 'スクラップ',
    tabActivity: '活動記録',
    tabProfile: 'プロフィール',
    company: '会社名',
    name: '担当者名',
    phone: '連絡先',
    address: '配送先住所',
    manager: '担当マネージャー',
    searchAddr: '検索',
    saveBtn: 'プロフィール保存',
    reqDetail: '注文詳細'
  },
  CN: {
    tabHistory: '订单记录',
    tabScrap: '收藏夹',
    tabActivity: '我的动态',
    tabProfile: '个人资料',
    company: '公司名称',
    name: '联系人',
    phone: '联系电话',
    address: '收货地址',
    manager: '负责经理',
    searchAddr: '搜索',
    saveBtn: '保存个人资料',
    reqDetail: '订单详情'
  }
};
const LANGUAGES = [{
  code: 'KO',
  label: '한국어 (KO)'
}, {
  code: 'EN',
  label: 'English (EN)'
}, {
  code: 'JP',
  label: '日本語 (JP)'
}, {
  code: 'CN',
  label: '中文 (CN)'
}];
const ORDER_STATUS_FILTERS = ['전체', '접수 대기', '처리 중', '발송 완료', '취소/거절'];
const isButtonProduct = prod => {
  const cat = String(prod?.item_category || '').toLowerCase();
  const art = String(prod?.article || '').trim().toUpperCase();
  return cat === 'button' || /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(art);
};
const isTrimProduct = prod => {
  const cat = String(prod?.item_category || '').toLowerCase();
  return isButtonProduct(prod) || cat === 'accessory' || String(prod?.unit || '').toUpperCase() === 'PCS';
};
const stripMaterialTags = (text = '') => String(text || '').replace(/\n?\[(?:원단|자재|단추|부자재):\s*[A-Za-z0-9_#/-]+\s*\]/g, '').trim();
const getTimeAgo = dateString => {
  if (!dateString) return '';
  const diffMin = Math.floor((Date.now() - new Date(dateString).getTime()) / 60000);
  if (diffMin < 1) return '방금';
  if (diffMin < 60) return `${diffMin}분`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}시간`;
  const diffDay = Math.floor(diffHour / 24);
  return diffDay < 7 ? `${diffDay}일` : new Date(dateString).toLocaleDateString('ko-KR');
};
export default function HistoryScreen({
  navigation,
  route
}) {
  const {
    profile,
    lang,
    setLang,
    translateComp,
    userStats,
    setProfile,
    scanBatches = [],
    cart = [],
    updateCart,
    reservations = [],
    unreadNotifCount = 0,
    favorites = [],
    toggleFavorite,
    recentProducts = [],
    checkDuplicateArticle,
    myAuthoredPostIds = [],
    shippingAddresses = [],
    addShippingAddress,
    removeShippingAddress
  } = useContext(AppContext);
  const {
    customPinned,
    isPinned: isPinnedInBoard,
    togglePinInMoodboard
  } = useMoodboardStore();
  const {
    unreadLiveCount = 0
  } = useLiveNotifications();
  const {
    settings
  } = useAppSettings();
  const totalUnreadNotifs = (unreadNotifCount || 0) + (unreadLiveCount || 0);
  const t = i18n[lang || 'KO'] || i18n.KO;
  const {
    containerRef,
    kbOverlap
  } = __R.useKeyboardOverlap();
  const [activeTab, setActiveTab] = useState('HISTORY');
  const [scrapSubFilter, setScrapSubFilter] = useState('ALL');
  const [refreshing, setRefreshing] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [sliderTarget, setSliderTarget] = useState(null);
  const [orderStatusFilter, setOrderStatusFilter] = useState('전체');
  const [orderSearchTerm, setOrderSearchTerm] = useState('');
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [addrBookOpen, setAddrBookOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [bookmarkedPostIds, setBookmarkedPostIds] = useState([]);
  const [spotUserKey, setSpotUserKey] = useState('');
  const [subAddrLabel, setSubAddrLabel] = useState('샘플실');
  const [subAddrText, setSubAddrText] = useState('');
  const [subAddrDetail, setSubAddrDetail] = useState('');
  const [editCompany, setEditCompany] = useState('');
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editDetailAddress, setEditDetailAddress] = useState('');
  const [editManager, setEditManager] = useState('');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [displayCompany, setDisplayCompany] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [avatarUri, setAvatarUri] = useState(null);
  const [isUpdating, setIsUpdating] = useState(false);
  useEffect(() => {
    if (route?.params?.openTab) {
      setActiveTab(route.params.openTab);
    }
  }, [route?.params?.openTab]);

  // 오늘의집 스타일 상단 헤더: 좌측 언어 · 중앙 타이틀 · 우측 🔔 알림 센터 + ⚙️ 설정
  useLayoutEffect(() => {
    navigation.setOptions({
      headerLeft: () => <TouchableOpacity style={[styles.langBtn, {
        marginLeft: 16
      }]} onPress={() => setIsLangMenuOpen(true)}>
          <Ionicons name="globe-outline" size={15} color="#111827" />
          <Text style={styles.langBtnText}>{lang || 'KO'}</Text>
          <Ionicons name="chevron-down" size={11} color="#6B7280" />
        </TouchableOpacity>,
      headerRight: () => <View style={{
        flexDirection: 'row',
        alignItems: 'center',
        marginRight: 10
      }}>
          <TouchableOpacity style={{
          padding: 8,
          position: 'relative'
        }} onPress={() => setNotifOpen(true)}>
            <Ionicons name="notifications-outline" size={22} color="#111827" />
            {totalUnreadNotifs > 0 && <View style={styles.notifDot}>
                <Text style={{
              color: '#fff',
              fontSize: 9,
              fontWeight: '700'
            }}>
                  {totalUnreadNotifs > 99 ? '99+' : totalUnreadNotifs}
                </Text>
              </View>}
          </TouchableOpacity>
          <TouchableOpacity style={{
          padding: 8
        }} onPress={() => {
          Haptics.selectionAsync();
          navigation.navigate('AppSettings');
        }}>
            <Ionicons name="settings-outline" size={22} color="#111827" />
          </TouchableOpacity>
        </View>,
      headerTitle: '마이 라운지',
      headerStyle: {
        shadowOpacity: 0,
        elevation: 0,
        borderBottomWidth: 1,
        borderBottomColor: '#F3F4F6',
        backgroundColor: '#fff'
      },
      headerTitleStyle: {
        fontSize: 17.5,
        fontWeight: '800',
        color: '#111827'
      }
    });
  }, [navigation, lang, totalUnreadNotifs]);
  const syncLocalKeys = useCallback(async () => {
    try {
      const [rawBm, savedSpotKey, sessionRes] = await Promise.all([AsyncStorage.getItem('BOOKMARKED_POSTS'), AsyncStorage.getItem('@object_spot_user_key'), supabase.auth.getSession()]);
      if (rawBm) setBookmarkedPostIds(JSON.parse(rawBm) || []);else setBookmarkedPostIds([]);
      const authUid = sessionRes?.data?.session?.user?.id || sessionRes?.data?.session?.user?.email || '';
      setSpotUserKey(authUid || savedSpotKey || '');
    } catch {}
  }, []);
  const {
    data: myPosts = [],
    isLoading: loadingPosts,
    refetch: refetchPosts
  } = useQuery({
    queryKey: ['myPosts', profile?.name, myAuthoredPostIds.join(',')],
    enabled: Boolean(profile?.name || myAuthoredPostIds.length > 0),
    queryFn: async () => {
      const filters = [];
      if (profile?.name) filters.push(`author_name.eq.${profile.name}`);
      if (myAuthoredPostIds.length > 0) {
        filters.push(`id.in.(${myAuthoredPostIds.slice(0, 30).join(',')})`);
      }
      if (filters.length === 0) return [];
      const {
        data,
        error
      } = await supabase.from('community_posts').select('*').or(filters.join(',')).order('created_at', {
        ascending: false
      });
      if (error) return [];
      return data || [];
    }
  });
  const {
    data: bookmarkedPosts = [],
    refetch: refetchBookmarks
  } = useQuery({
    queryKey: ['bookmarked-lounge-posts', bookmarkedPostIds.join(',')],
    enabled: bookmarkedPostIds.length > 0,
    queryFn: async () => {
      const {
        data
      } = await supabase.from('community_posts').select('*').in('id', bookmarkedPostIds.slice(0, 40)).order('created_at', {
        ascending: false
      });
      return data || [];
    }
  });
  const {
    data: historyData = [],
    isLoading: loadingHistory,
    refetch: refetchHistory,
    error: historyError
  } = useQuery({
    queryKey: ['history', profile?.id],
    queryFn: async () => {
      if (!profile?.id) return [];
      const {
        data,
        error
      } = await supabase.from('orders').select('*').eq('profile_id', profile.id).order('created_at', {
        ascending: false
      });
      if (error) throw new Error(error.message);
      return data || [];
    },
    enabled: !!profile?.id,
    retry: false
  });
  const {
    data: myActiveHolds = [],
    refetch: refetchMyHolds
  } = useQuery({
    queryKey: ['my-active-spot-holds-banner', spotUserKey, profile?.company],
    enabled: Boolean(spotUserKey || profile?.company),
    queryFn: async () => {
      const {
        data
      } = await supabase.from('deadstock_rolls').select('*').eq('status', 'HOLDING').order('hold_until', {
        ascending: true
      });
      const now = Date.now();
      return (data || []).filter(r => {
        const notExpired = !r.hold_until || new Date(r.hold_until).getTime() > now;
        if (!notExpired) return false;
        const matchKey = spotUserKey && r.hold_user_key === spotUserKey;
        const matchComp = profile?.company && r.hold_company && String(r.hold_company).trim().toLowerCase() === String(profile.company).trim().toLowerCase();
        return matchKey || matchComp;
      });
    }
  });
  const allReferencedCodes = useMemo(() => {
    const s = new Set();
    favorites.forEach(f => f?.article && s.add(cleanObjArticle(String(f.article).split('·')[0].trim())));
    recentProducts.forEach(r => r?.article && s.add(cleanObjArticle(String(r.article).split('·')[0].trim())));
    (historyData || []).slice(0, 20).forEach(ord => {
      let arr = [];
      try {
        arr = typeof ord?.items === 'string' ? JSON.parse(ord.items) : ord?.items || [];
      } catch {}
      (Array.isArray(arr) ? arr : []).forEach(it => {
        const base = cleanObjArticle(String(it?.article || '').split('·')[0].trim());
        if (base && !it?.isUnregistered) s.add(base);
      });
    });
    return Array.from(s).slice(0, 80);
  }, [favorites, recentProducts, historyData]);
  const {
    data: catalogMediaMap = {}
  } = useQuery({
    queryKey: ['history-catalog-media', allReferencedCodes.join(',')],
    enabled: allReferencedCodes.length > 0,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const {
        data
      } = await supabase.from('products').select('*').in('article', allReferencedCodes);
      const map = {};
      (data || []).map(sanitizeObjRecord).forEach(p => {
        const k = cleanObjArticle(p.article || '').toUpperCase();
        if (!map[k] || !map[k].video_url && p.video_url || !map[k].thumb && p.thumb) {
          map[k] = p;
        }
      });
      return map;
    }
  });
  const getEnrichedProduct = rawInput => {
    const rawItem = sanitizeObjRecord(rawInput);
    const cleanCode = cleanObjArticle(String(rawItem?.article || '').split('·')[0].trim());
    const base = cleanCode.toUpperCase();
    const meta = catalogMediaMap[base];
    if (!meta) return {
      ...rawItem,
      article: cleanCode || rawItem?.article
    };
    return {
      ...meta,
      ...rawItem,
      article: cleanCode || rawItem?.article,
      item_category: rawItem?.item_category || meta.item_category,
      sub_category: rawItem?.sub_category || meta.sub_category,
      thumb: rawItem?.labelPhoto || rawItem?.thumb || meta.thumb || null,
      detail_images: rawItem?.detail_images || meta.detail_images || [],
      video_url: rawItem?.video_url || meta.video_url || '',
      comp: rawItem?.comp || meta.comp || '',
      price: rawItem?.price || rawItem?.priceNum || meta.price || 0,
      size_spec: rawItem?.size_spec || meta.size_spec || '',
      size_options: rawItem?.size_options || meta.size_options || []
    };
  };
  useEffect(() => {
    if (profile) {
      setDisplayCompany(profile.company || '');
      setDisplayName(profile.name || '');
      setEditCompany(profile.company || '');
      setEditName(profile.name || '');
      setEditPhone(profile.phone || '');
      setEditAddress(profile.address || '');
      setEditDetailAddress(profile.detail_address || '');
      setEditManager(profile.manager || '');
      setAvatarUri(profile.avatar_url || null);
      if (!profile.company || !profile.name) {
        setActiveTab('PROFILE');
      }
    }
  }, [profile]);
  useFocusEffect(useCallback(() => {
    syncLocalKeys();
    if (profile?.id) refetchHistory();
    if (profile?.name || myAuthoredPostIds.length) refetchPosts();
    refetchMyHolds();
  }, [profile?.id, profile?.name, myAuthoredPostIds.length]));
  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([syncLocalKeys(), refetchPosts(), refetchHistory(), refetchMyHolds(), bookmarkedPostIds.length ? refetchBookmarks() : Promise.resolve()]);
    setRefreshing(false);
  };
  const handlePickAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.1,
      base64: true
    });
    if (!result.canceled && result.assets && result.assets[0].base64) {
      const base64Img = `data:image/jpeg;base64,${result.assets[0].base64}`;
      setAvatarUri(base64Img);
      try {
        const {
          data: {
            user
          }
        } = await supabase.auth.getUser();
        if (user) {
          await supabase.from('profiles').update({
            avatar_url: base64Img
          }).eq('id', user.id);
        }
      } catch {}
    }
  };
  const handleSaveProfile = async () => {
    if (!editCompany.trim() || !editName.trim()) {
      return Alert.alert('알림', '업체명과 담당자명을 입력해 주세요.');
    }
    setIsUpdating(true);
    try {
      const {
        data: {
          user
        },
        error: authError
      } = await supabase.auth.getUser();
      if (authError || !user) throw new Error('로그인 세션을 찾을 수 없습니다.');
      const payload = {
        id: user.id,
        email: user.email,
        company: editCompany.trim(),
        name: editName.trim(),
        phone: editPhone.trim(),
        address: editAddress.trim(),
        detail_address: editDetailAddress.trim(),
        manager: editManager
      };
      const {
        error
      } = await supabase.from('profiles').upsert(payload, {
        onConflict: 'id'
      });
      if (error) throw error;
      setDisplayCompany(payload.company);
      setDisplayName(payload.name);
      setProfile(prev => ({
        ...prev,
        ...payload
      }));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('완료', '프로필 및 기본 배송지 정보가 저장되었습니다.');
    } catch (error) {
      Alert.alert('업데이트 실패', error.message);
    } finally {
      setIsUpdating(false);
    }
  };
  const handleSearchAddress = async () => {
    if (!searchKeyword.trim()) return;
    setIsSearching(true);
    try {
      const response = await fetch(`https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(searchKeyword)}`, {
        headers: {
          Authorization: `KakaoAK ${CONFIG.KAKAO_REST_API_KEY}`
        }
      });
      const data = await response.json();
      setSearchResults(data.documents || []);
    } catch {
      Alert.alert('오류', '주소 검색 중 문제가 발생했습니다.');
    } finally {
      setIsSearching(false);
    }
  };
  const handleShareProfile = async () => {
    try {
      await Share.share({
        message: `[Object.tex 고객사 정보]\n업체명: ${displayCompany}\n담당자: ${displayName}\n연락처: ${editPhone}\n배송지: ${formatFullAddress(profile)}`
      });
    } catch {}
  };
  const handleToggleSwatchFromScrap = rawProd => {
    const prod = getEnrichedProduct(rawProd);
    if (!prod?.article || isTrimProduct(prod)) return;
    const codeUpper = cleanObjArticle(prod.article).toUpperCase();
    const inCart = cart.some(c => cleanObjArticle(c.article || '').toUpperCase() === codeUpper && (c.orderType || '스와치') === '스와치');
    if (inCart) {
      Haptics.selectionAsync();
      updateCart(cart.filter(c => !(cleanObjArticle(c.article || '').toUpperCase() === codeUpper && (c.orderType || '스와치') === '스와치')));
      return;
    }
    const pushSwatch = () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      updateCart([{
        ...prod,
        article: cleanObjArticle(prod.article),
        cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        priceNum: prod.price || prod.priceNum || 0,
        unit: prod.unit || settings.defaultFabricUnit || 'M',
        orderType: '스와치',
        estYards: 1,
        project: '기본 보관함'
      }, ...cart]);
    };
    const prevDate = checkDuplicateArticle?.(prod.article);
    if (prevDate) {
      Alert.alert('과거 스와치 신청 이력', `${prevDate}에 신청하셨던 품번입니다. 다시 담을까요?`, [{
        text: '취소',
        style: 'cancel'
      }, {
        text: '담기',
        onPress: pushSwatch
      }]);
    } else {
      pushSwatch();
    }
  };
  const handleBatchAddScrapSwatches = () => {
    const fabricScraps = favorites.map(getEnrichedProduct).filter(p => p?.article && !isTrimProduct(p));
    const missing = fabricScraps.filter(p => !cart.some(c => cleanObjArticle(c.article || '').toUpperCase() === cleanObjArticle(p.article).toUpperCase() && (c.orderType || '스와치') === '스와치'));
    if (missing.length === 0) {
      return Alert.alert('안내', '스크랩북의 원단들이 이미 모두 장바구니에 담겨 있습니다.');
    }
    const clones = missing.map(p => ({
      ...p,
      article: cleanObjArticle(p.article),
      cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      priceNum: p.price || p.priceNum || 0,
      unit: p.unit || settings.defaultFabricUnit || 'M',
      orderType: '스와치',
      estYards: 1,
      project: '기본 보관함'
    }));
    updateCart([...clones, ...cart]);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert('일괄 담기 완료', `관심 원단 ${clones.length}종을 장바구니에 담았습니다.`, [{
      text: '닫기',
      style: 'cancel'
    }, {
      text: '장바구니 보기',
      onPress: () => navigation.navigate('Cart')
    }]);
  };
  const removeBookmarkedPost = async postId => {
    Haptics.selectionAsync();
    const next = bookmarkedPostIds.filter(id => id !== postId);
    setBookmarkedPostIds(next);
    await AsyncStorage.setItem('BOOKMARKED_POSTS', JSON.stringify(next)).catch(() => {});
  };
  const getStatusInfo = status => {
    if (status === '발송 완료') return {
      bg: '#dcfce7',
      text: '#166534',
      icon: 'checkmark-circle',
      step: 3
    };
    if (status === '취소/거절') return {
      bg: '#fee2e2',
      text: '#b91c1c',
      icon: 'close-circle',
      step: 0
    };
    if (status === '처리 중' || status === '접수 완료') {
      return {
        bg: '#EFF6FF',
        text: '#1D4ED8',
        icon: 'cube-outline',
        step: 2
      };
    }
    return {
      bg: '#FFF4ED',
      text: '#EA580C',
      icon: 'time-outline',
      step: 1
    };
  };
  const orderPipelineCounts = useMemo(() => {
    const counts = {
      waiting: 0,
      processing: 0,
      shipped: 0
    };
    (historyData || []).forEach(o => {
      const st = o?.status || '접수 대기';
      if (st === '발송 완료') counts.shipped++;else if (st === '처리 중' || st === '접수 완료') counts.processing++;else if (st !== '취소/거절') counts.waiting++;
    });
    return counts;
  }, [historyData]);
  const filteredOrders = useMemo(() => {
    return (historyData || []).filter(ord => {
      const st = ord?.status || '접수 대기';
      if (orderStatusFilter !== '전체' && st !== orderStatusFilter) return false;
      if (!orderSearchTerm.trim()) return true;
      let arr = [];
      try {
        arr = typeof ord?.items === 'string' ? JSON.parse(ord.items) : ord?.items || [];
      } catch {}
      const q = orderSearchTerm.trim().toLowerCase();
      return Array.isArray(arr) && arr.some(x => x?.article && cleanObjArticle(x.article).toLowerCase().includes(q));
    });
  }, [historyData, orderStatusFilter, orderSearchTerm]);
  const selectedOrderItems = useMemo(() => {
    if (!selectedOrder) return [];
    let raw = [];
    try {
      raw = typeof selectedOrder.items === 'string' ? JSON.parse(selectedOrder.items) : selectedOrder.items;
    } catch {}
    return (Array.isArray(raw) ? raw : []).map(getEnrichedProduct);
  }, [selectedOrder, catalogMediaMap]);
  const selectedOrderMemo = selectedOrderItems[0]?.orderMemo || '';
  const summarizeOrderQuantities = (items = []) => {
    let swatchCnt = 0;
    let fabricMeters = 0;
    let trimPcs = 0;
    items.forEach(raw => {
      const cur = getEnrichedProduct(raw);
      const trim = isTrimProduct(cur);
      if (trim) {
        trimPcs += Number(cur.estYards || 1);
      } else if ((cur.orderType || '스와치') === '스와치') {
        swatchCnt += 1;
      } else {
        fabricMeters += Number(cur.estYards || 1);
      }
    });
    const parts = [];
    if (fabricMeters > 0) parts.push(`원단 ${Number(fabricMeters.toFixed(1))}${settings.defaultFabricUnit || 'M'}`);
    if (trimPcs > 0) parts.push(`부자재 ${trimPcs}PCS`);
    if (swatchCnt > 0) parts.push(`무료 스와치 ${swatchCnt}종`);
    return parts.join(' · ') || '접수 내역';
  };
  const handleShareOrderReceipt = () => {
    if (!selectedOrder) return;
    const lines = selectedOrderItems.map((it, i) => {
      const trim = isTrimProduct(it);
      const isSw = !trim && (it.orderType || '스와치') === '스와치';
      const qtyTxt = isSw ? '무료 스와치 1장' : trim ? `주문 ${it.estYards || 1} PCS${it.selectedSize ? ` (${it.selectedSize})` : ''}` : `${it.orderType} ${it.estYards || 1} ${it.unit || 'M'}`;
      const cleanMemo = stripButtonSizeFromMemo(it.itemMemo || '');
      const memo = cleanMemo ? ` [${cleanMemo}]` : '';
      return `${i + 1}. ${cleanObjArticle(it.article)} (${qtyTxt})${memo}`;
    });
    Share.share({
      message: `[Object.tex 발주 명세서]\n` + `발주일시: ${new Date(selectedOrder.created_at).toLocaleString('ko-KR')}\n` + `진행상태: ${selectedOrder.status || '접수 대기'}` + (selectedOrder.admin_memo ? `\n출고·송장안내: ${selectedOrder.admin_memo}` : '') + `\n\n${lines.join('\n')}` + (selectedOrderMemo ? `\n\n전체 요청사항: ${selectedOrderMemo}` : '')
    });
  };
  const handleCancelPendingOrder = () => {
    if (!selectedOrder?.id) return;
    Alert.alert('발주 취소 요청', '접수 대기 중인 이 발주 건을 취소 처리할까요?', [{
      text: '유지',
      style: 'cancel'
    }, {
      text: '취소 요청',
      style: 'destructive',
      onPress: async () => {
        const {
          error
        } = await supabase.from('orders').update({
          status: '취소/거절'
        }).eq('id', selectedOrder.id);
        if (!error) {
          setSelectedOrder(null);
          refetchHistory();
          Alert.alert('취소 완료', '발주 건이 취소 처리되었습니다.');
        } else {
          Alert.alert('안내', '담당 매니저가 이미 처리 중인 발주입니다. 매니저에게 직접 변경을 요청해 주세요.');
        }
      }
    }]);
  };
  const formatItemForReorder = it => {
    const trim = isTrimProduct(it);
    const isBtn = isButtonProduct(it);
    return {
      ...it,
      article: cleanObjArticle(it.article),
      cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      orderType: trim ? '주문' : it.orderType || '스와치',
      unit: trim ? 'PCS' : it.unit || settings.defaultFabricUnit || 'M',
      estYards: trim ? Number(it.estYards) || (isBtn ? 30 : 1) : Number(it.estYards) || 1,
      priceNum: Number(it.priceNum || it.price || 0),
      itemMemo: trim ? stripButtonSizeFromMemo(it.itemMemo || '') : it.itemMemo || ''
    };
  };
  const handleReorderToCart = () => {
    if (!selectedOrderItems.length) return;
    const clones = selectedOrderItems.map(formatItemForReorder);
    updateCart([...clones, ...cart]);
    setSelectedOrder(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    navigation.navigate('Cart');
  };
  const handleReorderSingleItem = item => {
    const clone = formatItemForReorder(item);
    updateCart([clone, ...cart]);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert('담기 완료', `[${cleanObjArticle(item.article)}] 품목을 장바구니에 담았습니다.`);
  };
  const enrichedFavorites = useMemo(() => favorites.map(getEnrichedProduct), [favorites, catalogMediaMap]);
  const enrichedRecents = useMemo(() => recentProducts.map(getEnrichedProduct), [recentProducts, catalogMediaMap]);
  const totalScrapCount = favorites.length + bookmarkedPostIds.length;
  const isProfileIncomplete = !profile?.company || !profile?.address;
  return <SafeAreaView style={{
    flex: 1,
    backgroundColor: '#F8F9FA'
  }}>
      <View ref={containerRef} collapsable={false} style={{
      flex: 1,
      paddingBottom: kbOverlap
    }}>
        <ScrollView style={{
        flex: 1
      }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
          {/* 1. 오늘의집 스타일 브랜드 프로필 & 5대 소싱 요약 대시보드 */}
          <View style={styles.topDashboardCard}>
            <View style={styles.profileHeaderRow}>
              <TouchableOpacity style={styles.mainAvatarBox} onPress={handlePickAvatar} activeOpacity={0.85}>
                <View style={styles.mainAvatar}>
                  {avatarUri ? <Image source={{
                  uri: avatarUri
                }} style={styles.avatarImage} contentFit="cover" transition={200} /> : <Text style={styles.mainAvatarText}>
                      {displayCompany ? displayCompany.charAt(0).toUpperCase() : 'O'}
                    </Text>}
                </View>
                <View style={styles.avatarBadge}>
                  <Ionicons name="camera" size={11} color="#fff" />
                </View>
              </TouchableOpacity>

              <View style={{
              flex: 1,
              marginLeft: 13
            }}>
                <View style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                flexWrap: 'wrap'
              }}>
                  <Text style={styles.companyName} numberOfLines={1}>
                    {displayCompany || '고객사 미등록'}
                  </Text>
                  <View style={styles.lvMiniPill}>
                    <Text style={styles.lvMiniTxt}>
                      Lv.{userStats?.level || 1} {userStats?.title || 'MEMBER'}
                    </Text>
                  </View>
                </View>
                <Text style={styles.userName} numberOfLines={1}>
                  {displayName || '담당자 정보 입력 필요'}
                  {profile?.manager ? ` · 담당 ${profile.manager} 매니저` : ''}
                </Text>
              </View>

              <TouchableOpacity style={styles.editMiniBtn} onPress={() => {
              Haptics.selectionAsync();
              setActiveTab('PROFILE');
            }}>
                <Text style={styles.editMiniBtnTxt}>프로필</Text>
              </TouchableOpacity>
            </View>

            {isProfileIncomplete && <TouchableOpacity style={styles.incompleteAlertBar} onPress={() => setActiveTab('PROFILE')}>
                <Ionicons name="alert-circle" size={15} color="#EA580C" />
                <Text style={styles.incompleteAlertTxt}>
                  무료 스와치 수령을 위해 업체명과 기본 배송지를 완성해 주세요
                </Text>
                <Ionicons name="chevron-forward" size={14} color="#EA580C" />
              </TouchableOpacity>}

            {/* 5대 소싱 KPI 바로가기 */}
            <View style={styles.kpiRowBox}>
              <TouchableOpacity style={styles.kpiCell} onPress={() => {
              Haptics.selectionAsync();
              setActiveTab('SCRAP');
            }}>
                <Text style={[styles.kpiNum, activeTab === 'SCRAP' && {
                color: '#EA580C'
              }]}>
                  {totalScrapCount}
                </Text>
                <Text style={styles.kpiLabel}>스크랩</Text>
              </TouchableOpacity>

              <View style={styles.kpiDivider} />

              

              <View style={styles.kpiDivider} />

              <TouchableOpacity style={styles.kpiCell} onPress={() => navigation.navigate('Cart')}>
                <Text style={styles.kpiNum}>{cart.length}</Text>
                <Text style={styles.kpiLabel}>장바구니</Text>
              </TouchableOpacity>

              <View style={styles.kpiDivider} />

              <TouchableOpacity style={styles.kpiCell} onPress={() => {
              Haptics.selectionAsync();
              setActiveTab('HISTORY');
            }}>
                <Text style={[styles.kpiNum, activeTab === 'HISTORY' && {
                color: '#EA580C'
              }]}>
                  {(historyData?.length || 0) + myActiveHolds.length}
                </Text>
                <Text style={styles.kpiLabel}>발주·홀딩</Text>
              </TouchableOpacity>

              <View style={styles.kpiDivider} />

              <TouchableOpacity style={styles.kpiCell} onPress={() => navigation.navigate('Reservation')}>
                <Text style={styles.kpiNum}>{reservations.length}</Text>
                <Text style={styles.kpiLabel}>쇼룸예약</Text>
              </TouchableOpacity>
            </View>

            {/* 퀵 유틸리티 필 바 */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{
            gap: 7,
            marginTop: 12
          }}>
              <TouchableOpacity style={[styles.quickUtilChip, {
              backgroundColor: '#111827',
              borderColor: '#111827'
            }]} onPress={() => navigation.navigate('Reservation')}>
                <Ionicons name="calendar-outline" size={13} color="#FFFFFF" />
                <Text style={[styles.quickUtilTxt, {
                color: '#FFFFFF'
              }]}>쇼룸 방문 예약</Text>
              </TouchableOpacity>

              <TouchableOpacity style={[styles.quickUtilChip, {
              backgroundColor: '#FFF4ED',
              borderColor: '#FED7AA'
            }]} onPress={() => setArchiveOpen(true)}>
                <Ionicons name="images-outline" size={13} color="#EA580C" />
                <Text style={[styles.quickUtilTxt, {
                color: '#EA580C'
              }]}>
                  촬영 스와치 기록 ({scanBatches.length})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.quickUtilChip} onPress={() => setAddrBookOpen(true)}>
                <Ionicons name="location-outline" size={13} color="#374151" />
                <Text style={styles.quickUtilTxt}>배송지 주소록</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.quickUtilChip} onPress={() => navigation.navigate('AppSettings')}>
                <Ionicons name="settings-outline" size={13} color="#374151" />
                <Text style={styles.quickUtilTxt}>알림 · 앱 설정</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.quickUtilChip} onPress={handleShareProfile}>
                <Ionicons name="share-social-outline" size={13} color="#374151" />
                <Text style={styles.quickUtilTxt}>수령지 공유</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>

          {/* 2. 메인 4개 섹션 탭 바 */}
          <View style={styles.tabContainer}>
            {[{
            key: 'HISTORY',
            label: t.tabHistory
          }, {
            key: 'SCRAP',
            label: `${t.tabScrap} (${totalScrapCount})`
          }, {
            key: 'ACTIVITY',
            label: t.tabActivity
          }, {
            key: 'PROFILE',
            label: t.tabProfile
          }].map(tab => <TouchableOpacity key={tab.key} style={[styles.tabBtn, activeTab === tab.key && styles.tabBtnActive]} onPress={() => {
            Haptics.selectionAsync();
            setActiveTab(tab.key);
          }}>
                <Text style={[styles.tabText, activeTab === tab.key && styles.tabTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>)}
          </View>

          {/* ==================== 탭 1: 발주 · 24H 스팟 홀딩 내역 ==================== */}
          {activeTab === 'HISTORY' && <View style={styles.tabContent}>
              {/* 내 24시간 쇼룸 스팟 홀딩 원탭 액션 배너 (발주 담기 / 쇼룸 예약 / 해제) */}
              <MyActiveSpotHoldsBanner navigation={navigation} compact />

              {/* 진행 단계 파이프라인 요약 바 */}
              {historyData.length > 0 && <View style={styles.pipelineCard}>
                  {[{
              label: '접수 대기',
              cnt: orderPipelineCounts.waiting,
              filter: '접수 대기',
              activeColor: '#EA580C'
            }, {
              label: '자재 준비 중',
              cnt: orderPipelineCounts.processing,
              filter: '처리 중',
              activeColor: '#2563EB'
            }, {
              label: '발송 완료',
              cnt: orderPipelineCounts.shipped,
              filter: '발송 완료',
              activeColor: '#16A34A'
            }].map((step, i) => <React.Fragment key={step.label}>
                      {i > 0 && <Ionicons name="chevron-forward" size={14} color="#D1D5DB" />}
                      <TouchableOpacity style={styles.pipelineStep} onPress={() => setOrderStatusFilter(prev => prev === step.filter ? '전체' : step.filter)}>
                        <Text style={[styles.pipelineCnt, step.cnt > 0 && {
                  color: step.activeColor
                }]}>
                          {step.cnt}
                        </Text>
                        <Text style={styles.pipelineLbl}>{step.label}</Text>
                      </TouchableOpacity>
                    </React.Fragment>)}
                </View>}

              {historyError ? <View style={styles.emptyContent}>
                  <Ionicons name="alert-circle-outline" size={40} color="#ef4444" style={{
              marginBottom: 12
            }} />
                  <Text style={[styles.emptyText, {
              color: '#ef4444'
            }]}>데이터 조회 중 오류가 발생했습니다.</Text>
                </View> : loadingHistory ? <ActivityIndicator size="large" color="#111827" style={{
            marginTop: 50
          }} /> : !historyData || historyData.length === 0 ? <View style={styles.emptyContent}>
                  <View style={styles.emptyIconBox}>
                    <Ionicons name="receipt-outline" size={30} color="#9CA3AF" />
                  </View>
                  <Text style={styles.emptyText}>아직 접수된 발주·스와치 내역이 없습니다.</Text>
                  <TouchableOpacity style={styles.emptyActionBtn} onPress={() => navigation.navigate('Search')}>
                    <Text style={styles.emptyActionBtnTxt}>디지털 카탈로그 둘러보기</Text>
                  </TouchableOpacity>
                </View> : <>
                  <View style={{
              marginBottom: 12
            }}>
                    <TextInput style={styles.orderSearchInput} placeholder="발주했던 원단 · 단추 품번 검색..." autoCorrect={false} spellCheck={false} returnKeyType="search" placeholderTextColor="#9CA3AF" value={orderSearchTerm} onChangeText={setOrderSearchTerm} />
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      {ORDER_STATUS_FILTERS.map(stName => {
                  const on = orderStatusFilter === stName;
                  return <TouchableOpacity key={stName} onPress={() => setOrderStatusFilter(stName)} style={[styles.statusFilterChip, on && styles.statusFilterChipOn]}>
                            <Text style={[styles.statusFilterTxt, on && {
                      color: '#fff'
                    }]}>{stName}</Text>
                          </TouchableOpacity>;
                })}
                    </ScrollView>
                  </View>

                  {filteredOrders.length === 0 ? <View style={{
              paddingVertical: 40,
              alignItems: 'center'
            }}>
                      <Text style={{
                color: '#9CA3AF',
                fontWeight: '700',
                fontSize: 14
              }}>
                        조건에 맞는 발주 내역이 없습니다.
                      </Text>
                    </View> : filteredOrders.map((item, idx) => {
              let rawList = [];
              try {
                rawList = typeof item?.items === 'string' ? JSON.parse(item.items) : item?.items || [];
              } catch {}
              const itemsList = (Array.isArray(rawList) ? rawList : []).map(getEnrichedProduct);
              const statusInfo = getStatusInfo(item?.status || '접수 대기');
              const orderMetaText = summarizeOrderQuantities(itemsList);
              const previewItems = itemsList.slice(0, 4);
              const remainingCount = itemsList.length - 4;
              return <TouchableOpacity key={item.id || idx} style={styles.orderCard} onPress={() => setSelectedOrder(item)} activeOpacity={0.86}>
                          <View style={styles.orderCardHeader}>
                            <Text style={styles.orderDate}>
                              {item?.created_at ? new Date(item.created_at).toLocaleDateString('ko-KR') : ''}
                            </Text>
                            <View style={[styles.statusBadge, {
                    backgroundColor: statusInfo.bg
                  }]}>
                              <Ionicons name={statusInfo.icon} size={12} color={statusInfo.text} />
                              <Text style={[styles.statusText, {
                      color: statusInfo.text
                    }]}>
                                {item?.status || '접수 대기'}
                              </Text>
                            </View>
                          </View>

                          {/* 매니저 출고 · 송장 안내 메모 실시간 표시 */}
                          {item?.admin_memo ? <View style={styles.dispatchNoticeBanner}>
                              <Ionicons name="bicycle-outline" size={14} color="#059669" />
                              <Text numberOfLines={2} style={styles.dispatchNoticeTxt}>
                                출고 · 송장 안내: {item.admin_memo}
                              </Text>
                            </View> : null}

                          <View style={styles.orderCardBody}>
                            <View style={styles.orderCardContent}>
                              <Text style={styles.orderSummary} numberOfLines={1}>
                                {cleanObjArticle(itemsList[0]?.article || '품목')}{' '}
                                {itemsList.length > 1 ? `외 ${itemsList.length - 1}건` : ''}
                              </Text>
                              <Text style={styles.orderMeta}>{orderMetaText}</Text>

                              <View style={styles.orderThumbStrip}>
                                {previewItems.map((prod, i) => {
                        const photo = prod.labelPhoto || prod.thumb || null;
                        return <View key={i} style={styles.orderMiniItemBox}>
                                      <View style={styles.orderMiniThumb}>
                                        {photo ? photo.startsWith('http') ? <FastThumb uri={photo} style={{
                              width: '100%',
                              height: '100%'
                            }} contentFit="cover" /> : <Image source={{
                              uri: photo
                            }} style={{
                              width: '100%',
                              height: '100%'
                            }} contentFit="cover" /> : <FallbackThumbnail size={44} />}
                                      </View>
                                      <Text numberOfLines={1} style={styles.orderMiniCodeTxt}>
                                        {cleanObjArticle(prod.article)}
                                      </Text>
                                    </View>;
                      })}
                                {remainingCount > 0 && <View style={styles.orderMoreCircle}>
                                    <Text style={styles.articleChipMoreText}>+{remainingCount}</Text>
                                  </View>}
                              </View>
                            </View>
                            <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
                          </View>
                        </TouchableOpacity>;
            })}
                </>}
            </View>}

          {/* ==================== 탭 2: 비주얼 스크랩북 (무드보드 연동) ==================== */}
          {activeTab === 'SCRAP' && <View style={styles.tabContent}>
              <View style={styles.rowBetween}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{
              gap: 6,
              paddingVertical: 2
            }}>
                  {[{
                k: 'ALL',
                l: `전체 자재 (${enrichedFavorites.length})`
              }, {
                k: 'FABRIC',
                l: `원단 (${enrichedFavorites.filter(x => !isTrimProduct(x)).length})`
              }, {
                k: 'TRIM',
                l: `단추·부자재 (${enrichedFavorites.filter(x => isTrimProduct(x)).length})`
              }, {
                k: 'POSTS',
                l: `저장한 글 (${bookmarkedPosts.length})`
              }, {
                k: 'RECENT',
                l: `최근 본 (${enrichedRecents.length})`
              }].map(sf => {
                const on = scrapSubFilter === sf.k;
                return <TouchableOpacity key={sf.k} style={[styles.statusFilterChip, on && styles.statusFilterChipOn]} onPress={() => {
                  Haptics.selectionAsync();
                  setScrapSubFilter(sf.k);
                }}>
                        <Text style={[styles.statusFilterTxt, on && {
                    color: '#FFFFFF'
                  }]}>{sf.l}</Text>
                      </TouchableOpacity>;
              })}
                </ScrollView>
              </View>

              {scrapSubFilter !== 'POSTS' && scrapSubFilter !== 'TRIM' && enrichedFavorites.some(x => !isTrimProduct(x)) && <TouchableOpacity style={styles.batchScrapBar} onPress={handleBatchAddScrapSwatches}>
                  <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6
            }}>
                    <Ionicons name="layers-outline" size={16} color="#EA580C" />
                    <Text style={{
                fontSize: 12.5,
                fontWeight: '800',
                color: '#9A3412'
              }}>
                      스크랩북의 관심 원단 무료 스와치 한 번에 담기
                    </Text>
                  </View>
                  <Text style={{
              fontSize: 12,
              fontWeight: '800',
              color: '#EA580C'
            }}>일괄 담기 →</Text>
                </TouchableOpacity>}

              {scrapSubFilter === 'POSTS' ? bookmarkedPosts.length === 0 ? <View style={styles.emptyContent}>
                    <View style={styles.emptyIconBox}>
                      <Ionicons name="bookmark-outline" size={30} color="#9CA3AF" />
                    </View>
                    <Text style={styles.emptyText}>텍스 라운지에서 스크랩한 글이 없습니다.</Text>
                  </View> : <View style={{
            marginTop: 12
          }}>
                    {bookmarkedPosts.map(bp => <TouchableOpacity key={bp.id} style={styles.activityCard} activeOpacity={0.86} onPress={() => navigation.navigate('PostDetail', {
              post: bp
            })}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.activityCategory}>
                            {bp.category || '라운지'} · {bp.author_name}
                          </Text>
                          <TouchableOpacity onPress={() => removeBookmarkedPost(bp.id)}>
                            <Ionicons name="bookmark" size={18} color="#EA580C" />
                          </TouchableOpacity>
                        </View>
                        <View style={{
                flexDirection: 'row',
                gap: 10,
                marginTop: 8,
                alignItems: 'center'
              }}>
                          {bp.images?.[0] && <Image source={{
                  uri: bp.images[0]
                }} style={{
                  width: 54,
                  height: 54,
                  borderRadius: 8,
                  backgroundColor: '#F3F4F6'
                }} contentFit="cover" />}
                          <Text style={[styles.activityContent, {
                  flex: 1
                }]} numberOfLines={2}>
                            {stripMaterialTags(bp.content)}
                          </Text>
                        </View>
                      </TouchableOpacity>)}
                  </View> : (() => {
            const sourceItems = scrapSubFilter === 'RECENT' ? enrichedRecents : scrapSubFilter === 'FABRIC' ? enrichedFavorites.filter(x => !isTrimProduct(x)) : scrapSubFilter === 'TRIM' ? enrichedFavorites.filter(x => isTrimProduct(x)) : enrichedFavorites;
            if (sourceItems.length === 0) {
              return <View style={styles.emptyContent}>
                      <View style={styles.emptyIconBox}>
                        <Ionicons name="heart-outline" size={30} color="#9CA3AF" />
                      </View>
                      <Text style={styles.emptyText}>스크랩한 원단 · 부자재가 없습니다.</Text>
                      <TouchableOpacity style={styles.emptyActionBtn} onPress={() => navigation.navigate('Search')}>
                        <Text style={styles.emptyActionBtnTxt}>카탈로그에서 자재 스크랩하기</Text>
                      </TouchableOpacity>
                    </View>;
            }
            return <View style={styles.scrapGridWrap}>
                    {sourceItems.map((item, idx) => {
                const trim = isTrimProduct(item);
                const isBtn = isButtonProduct(item);
                const cleanArt = cleanObjArticle(item.article);
                const inBoard = isPinnedInBoard(cleanArt);
                const inSwatchCart = !trim && cart.some(c => cleanObjArticle(c.article || '').toUpperCase() === cleanArt.toUpperCase() && (c.orderType || '스와치') === '스와치');
                return <View key={`${cleanArt}-${idx}`} style={styles.scrapTile}>
                          <TouchableOpacity activeOpacity={0.9} style={styles.scrapThumbBox} onPress={() => {
                    Haptics.selectionAsync();
                    if (item.thumb || item.video_url) setSliderTarget(item);else navigation.navigate('Search', {
                      externalSearch: cleanArt
                    });
                  }}>
                            {item.thumb ? <FastThumb uri={item.thumb} style={{
                      width: '100%',
                      height: '100%',
                      transform: [{
                        scale: isBtn ? 1.5 : 1.0
                      }]
                    }} contentFit="cover" /> : <FallbackThumbnail size={146} />}

                            {item.video_url ? <View style={styles.scrapVidPill}>
                                <Ionicons name="play" size={8} color="#FFFFFF" />
                              </View> : null}

                            {scrapSubFilter !== 'RECENT' && toggleFavorite && <TouchableOpacity style={styles.scrapHeartBtn} onPress={() => {
                      Haptics.selectionAsync();
                      toggleFavorite(item);
                    }}>
                                <Ionicons name="heart" size={15} color="#DC2626" />
                              </TouchableOpacity>}
                          </TouchableOpacity>

                          <View style={{
                    padding: 10
                  }}>
                            <View style={styles.rowBetween}>
                              <Text numberOfLines={1} style={{
                        fontSize: 9.5,
                        fontWeight: '800',
                        color: trim ? '#92400E' : '#EA580C',
                        flex: 1
                      }}>
                                {trim ? item.sub_category || '단추 · 주문전용' : item.supplier || 'FABRIC'}
                              </Text>
                              
                            </View>

                            <TouchableOpacity onPress={() => navigation.navigate('Search', {
                      externalSearch: cleanArt
                    })}>
                              <Text numberOfLines={1} style={{
                        fontSize: 14.5,
                        fontWeight: '800',
                        color: '#111827',
                        marginTop: 2
                      }}>
                                {cleanArt}
                              </Text>
                              <Text numberOfLines={1} style={{
                        fontSize: 11,
                        color: '#6B7280',
                        marginTop: 2
                      }}>
                                {item.comp ? translateComp ? translateComp(item.comp) : item.comp : '상세 스펙 보기'}
                              </Text>
                            </TouchableOpacity>

                            <View style={[styles.rowBetween, {
                      marginTop: 8
                    }]}>
                              <Text numberOfLines={1} style={{
                        fontSize: 11.5,
                        fontWeight: '800',
                        color: '#111827',
                        flex: 1
                      }}>
                                {trim ? formatButtonCardPrice(item) : item.price > 0 ? `₩${Number(item.price).toLocaleString()}` : '단가 문의'}
                              </Text>
                              {trim ? <TouchableOpacity style={styles.scrapTrimBtn} onPress={() => navigation.navigate('Search', {
                        externalSearch: cleanArt
                      })}>
                                  <Text style={styles.scrapTrimBtnTxt}>옵션·주문 ›</Text>
                                </TouchableOpacity> : <TouchableOpacity style={[styles.scrapSwatchBtn, inSwatchCart && styles.scrapSwatchBtnOn]} onPress={() => handleToggleSwatchFromScrap(item)}>
                                  <Text style={[styles.scrapSwatchBtnTxt, inSwatchCart && {
                          color: '#FFFFFF'
                        }]}>
                                    {inSwatchCart ? '담김 ✓' : '+ 스와치'}
                                  </Text>
                                </TouchableOpacity>}
                            </View>
                          </View>
                        </View>;
              })}
                  </View>;
          })()}
            </View>}

          {/* ==================== 탭 3: 내 라운지 활동 기록 ==================== */}
          {activeTab === 'ACTIVITY' && <View style={styles.tabContent}>
              {loadingPosts ? <ActivityIndicator size="large" color="#111827" style={{
            marginTop: 50
          }} /> : !myPosts || myPosts.length === 0 ? <View style={styles.emptyContent}>
                  <View style={styles.emptyIconBox}>
                    <Ionicons name="chatbubbles-outline" size={30} color="#9CA3AF" />
                  </View>
                  <Text style={styles.emptyText}>작성하신 수배글 · 레퍼런스가 없습니다.</Text>
                </View> : myPosts.map(post => <TouchableOpacity key={post.id} style={styles.activityCard} onPress={() => navigation.navigate('PostDetail', {
            post
          })} activeOpacity={0.85}>
                    <View style={styles.activityHeader}>
                      <Text style={styles.activityCategory}>{post.category || '라운지'}</Text>
                      <Text style={styles.activityDate}>
                        {getTimeAgo(post.created_at)} · 답변 {post.comments || 0}
                      </Text>
                    </View>
                    <View style={{
              flexDirection: 'row',
              gap: 10,
              alignItems: 'center'
            }}>
                      {post.images?.[0] && <Image source={{
                uri: post.images[0]
              }} style={{
                width: 52,
                height: 52,
                borderRadius: 8,
                backgroundColor: '#F3F4F6'
              }} contentFit="cover" />}
                      <Text style={[styles.activityContent, {
                flex: 1
              }]} numberOfLines={2}>
                        {stripMaterialTags(post.content)}
                      </Text>
                    </View>
                  </TouchableOpacity>)}
            </View>}

          {/* ==================== 탭 4: 프로필 · 배송지 및 앱 설정 연동 ==================== */}
          {activeTab === 'PROFILE' && <View style={styles.formContainer}>
              {/* 오늘의집 스타일 앱 환경 · 알림 설정 허브 바로가기 카드 */}
              <TouchableOpacity style={styles.settingsBridgeCard} activeOpacity={0.88} onPress={() => navigation.navigate('AppSettings')}>
                <View style={styles.settingsBridgeIcon}>
                  <Ionicons name="options-outline" size={20} color="#EA580C" />
                </View>
                <View style={{
              flex: 1,
              marginHorizontal: 11
            }}>
                  <Text style={{
                fontSize: 14,
                fontWeight: '800',
                color: '#111827'
              }}>
                    알림 · 소싱 단위 · 앱 환경설정
                  </Text>
                  <Text numberOfLines={1} style={{
                fontSize: 11.5,
                color: '#6B7280',
                marginTop: 2
              }}>
                    푸시 {settings.pushMaster ? '켜짐' : '꺼짐'} · 기본 단위 {settings.defaultFabricUnit} · VAT{' '}
                    {settings.defaultIncludeVat ? '포함' : '별도'} · 혼용률{' '}
                    {settings.compDisplayMode === 'KO' ? '한글' : '원문'}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
              </TouchableOpacity>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t.company}</Text>
                <TextInput style={styles.input} value={editCompany} onChangeText={setEditCompany} placeholder="회사명 또는 브랜드명을 입력하세요" placeholderTextColor="#9CA3AF" />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t.name}</Text>
                <TextInput style={styles.input} value={editName} onChangeText={setEditName} placeholder="담당자명을 입력하세요" placeholderTextColor="#9CA3AF" />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t.manager}</Text>
                <View style={styles.managerGrid}>
                  {CONFIG.MANAGERS.map(m => {
                const isSelected = editManager === m;
                return <TouchableOpacity key={m} style={[styles.managerChip, isSelected && styles.managerChipActive]} onPress={() => setEditManager(m)}>
                        <Ionicons name={isSelected ? 'checkmark-circle' : 'person-circle-outline'} size={16} color={isSelected ? '#fff' : '#6B7280'} />
                        <Text style={[styles.managerChipText, isSelected && styles.managerChipTextActive]}>
                          {m}
                        </Text>
                      </TouchableOpacity>;
              })}
                </View>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t.phone}</Text>
                <TextInput style={styles.input} value={editPhone} onChangeText={setEditPhone} placeholder="연락처를 입력하세요" keyboardType="phone-pad" placeholderTextColor="#9CA3AF" />
              </View>

              <View style={styles.inputGroup}>
                <View style={[styles.rowBetween, {
              marginBottom: 6
            }]}>
                  <Text style={[styles.inputLabel, {
                marginBottom: 0
              }]}>{t.address}</Text>
                  <TouchableOpacity onPress={() => setAddrBookOpen(true)}>
                    <Text style={{
                  fontSize: 12,
                  fontWeight: '700',
                  color: '#EA580C'
                }}>
                      배송지 주소록 통합관리 →
                    </Text>
                  </TouchableOpacity>
                </View>
                <View style={{
              flexDirection: 'row',
              gap: 10,
              marginBottom: 10
            }}>
                  <TextInput style={[styles.input, {
                flex: 1
              }]} value={searchKeyword} onChangeText={setSearchKeyword} onSubmitEditing={handleSearchAddress} placeholder="동/도로명 등 주소 검색 키워드" placeholderTextColor="#9CA3AF" />
                  <TouchableOpacity style={styles.addrSearchBtn} onPress={handleSearchAddress}>
                    <Text style={{
                  color: '#fff',
                  fontWeight: '800'
                }}>{t.searchAddr || '검색'}</Text>
                  </TouchableOpacity>
                </View>

                {searchKeyword.length > 0 && <TouchableOpacity style={styles.directAddrBtn} onPress={() => {
              setEditAddress(searchKeyword);
              setSearchResults([]);
              setSearchKeyword('');
            }}>
                    <Text style={{
                color: '#4B5563',
                fontSize: 13,
                fontWeight: '700'
              }}>
                      검색이 안 되나요? '{searchKeyword}'(으)로 직접 입력하기
                    </Text>
                  </TouchableOpacity>}

                {isSearching && <ActivityIndicator style={{
              marginVertical: 10
            }} color="#111827" />}

                {searchResults.length > 0 && <View style={styles.addrResultBox}>
                    {searchResults.slice(0, 5).map((item, idx) => <TouchableOpacity key={idx} style={{
                padding: 14,
                borderBottomWidth: idx === Math.min(searchResults.length, 5) - 1 ? 0 : 1,
                borderBottomColor: '#F3F4F6'
              }} onPress={() => {
                setEditAddress(item.road_address_name || item.address_name);
                setSearchResults([]);
                setSearchKeyword('');
              }}>
                        <Text style={{
                  fontWeight: '800',
                  color: '#111827',
                  fontSize: 14
                }}>
                          {item.place_name || item.address_name}
                        </Text>
                        {item.road_address_name ? <Text style={{
                  color: '#6B7280',
                  fontSize: 12,
                  marginTop: 3
                }}>
                            {item.road_address_name}
                          </Text> : null}
                      </TouchableOpacity>)}
                  </View>}

                <TextInput style={[styles.input, {
              height: 64,
              textAlignVertical: 'top',
              paddingTop: 14
            }]} value={editAddress} onChangeText={setEditAddress} placeholder="기본 도로명/지번 주소" multiline placeholderTextColor="#9CA3AF" />
                <TextInput style={[styles.input, {
              marginTop: 8
            }]} value={editDetailAddress} onChangeText={setEditDetailAddress} placeholder="상세 주소 (건물명, 층, 호수 - 스와치 수령 필수)" placeholderTextColor="#9CA3AF" />
              </View>

              <TouchableOpacity style={styles.saveBtn} onPress={handleSaveProfile} disabled={isUpdating}>
                {isUpdating ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.saveBtnText}>{t.saveBtn}</Text>}
              </TouchableOpacity>

              {/* 샘플실 · 봉제공장 추가 배송지 주소록 */}
              <View style={styles.subSettingsBox}>
                <Text style={{
              fontSize: 14,
              fontWeight: '700',
              color: '#111827',
              marginBottom: 8
            }}>
                  추가 배송지 빠른 등록 (샘플실 · 봉제공장)
                </Text>
                {shippingAddresses.map(ad => <View key={ad.id} style={styles.subAddrRow}>
                    <View style={{
                flex: 1,
                marginRight: 8
              }}>
                      <Text style={{
                  fontSize: 13,
                  fontWeight: '700',
                  color: '#111827'
                }}>{ad.label}</Text>
                      <Text style={{
                  fontSize: 12,
                  color: '#6B7280'
                }}>{formatFullAddress(ad)}</Text>
                    </View>
                    <TouchableOpacity onPress={() => removeShippingAddress(ad.id)}>
                      <Ionicons name="trash-outline" size={18} color="#ef4444" />
                    </TouchableOpacity>
                  </View>)}

                <View style={{
              flexDirection: 'row',
              gap: 6,
              marginVertical: 8
            }}>
                  {['샘플실', '메인 봉제공장', '물류창고'].map(lb => <TouchableOpacity key={lb} onPress={() => setSubAddrLabel(lb)} style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 10,
                backgroundColor: subAddrLabel === lb ? '#111827' : '#F3F4F6'
              }}>
                      <Text style={{
                  fontSize: 11,
                  fontWeight: '800',
                  color: subAddrLabel === lb ? '#fff' : '#4B5563'
                }}>
                        {lb}
                      </Text>
                    </TouchableOpacity>)}
                </View>

                <TextInput style={[styles.input, {
              height: 42,
              marginBottom: 6
            }]} placeholder="추가 주소 입력 (예: 성동구 성수이로...)" placeholderTextColor="#9CA3AF" value={subAddrText} onChangeText={setSubAddrText} />
                <View style={{
              flexDirection: 'row',
              gap: 8
            }}>
                  <TextInput style={[styles.input, {
                flex: 1,
                height: 42
              }]} placeholder="상세주소 (층/공장명)" placeholderTextColor="#9CA3AF" value={subAddrDetail} onChangeText={setSubAddrDetail} />
                  <TouchableOpacity style={{
                backgroundColor: '#EA580C',
                justifyContent: 'center',
                paddingHorizontal: 14,
                borderRadius: 12
              }} onPress={async () => {
                if (!subAddrText.trim()) return Alert.alert('알림', '추가할 주소를 입력해 주세요.');
                await addShippingAddress({
                  label: subAddrLabel,
                  address: subAddrText.trim(),
                  detail_address: subAddrDetail.trim()
                });
                setSubAddrText('');
                setSubAddrDetail('');
                Alert.alert('등록 완료', `[${subAddrLabel}] 배송지가 주소록에 추가되었습니다.`);
              }}>
                    <Text style={{
                  color: '#fff',
                  fontWeight: '800',
                  fontSize: 13
                }}>+ 추가</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <TouchableOpacity style={styles.moreSettingsFooterBtn} onPress={() => navigation.navigate('AppSettings')}>
                <Text style={{
              fontSize: 13,
              fontWeight: '700',
              color: '#4B5563'
            }}>
                  비밀번호 변경 · 캐시 정리 · 약관 · 로그아웃 설정 열기
                </Text>
                <Ionicons name="chevron-forward" size={16} color="#6B7280" />
              </TouchableOpacity>
              <View style={{
            height: 60
          }} />
            </View>}
        </ScrollView>
      </View>

      {/* 언어 선택 드롭다운 */}
      <Modal visible={!!isLangMenuOpen} transparent animationType="fade">
        <TouchableWithoutFeedback onPress={() => setIsLangMenuOpen(false)}>
          <View style={styles.modalOverlayLang}>
            <View style={styles.dropdownContainer}>
              {LANGUAGES.map(item => <TouchableOpacity key={item.code} style={[styles.dropdownItem, lang === item.code && styles.dropdownItemActive]} onPress={() => {
              setLang(item.code);
              setIsLangMenuOpen(false);
            }}>
                  <Text style={[styles.dropdownText, lang === item.code && styles.dropdownTextActive]}>
                    {item.label}
                  </Text>
                  {lang === item.code && <Ionicons name="checkmark" size={18} color="#111827" />}
                </TouchableOpacity>)}
            </View>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* 발주 상세 & 출고/송장 안내 & 개별/전체 재발주 모달 */}
      <Modal visible={!!selectedOrder} animationType="slide" transparent onRequestClose={() => setSelectedOrder(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>{t.reqDetail}</Text>
                <Text style={styles.modalDate}>
                  {selectedOrder?.created_at ? new Date(selectedOrder.created_at).toLocaleString('ko-KR') : ''}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedOrder(null)} style={styles.closeCircleBtn}>
                <Ionicons name="close" size={22} color="#111827" />
              </TouchableOpacity>
            </View>

            {selectedOrder && (() => {
            const step = getStatusInfo(selectedOrder.status || '접수 대기').step;
            if (step === 0) return null;
            return <View style={styles.modalStepBar}>
                  {['1. 접수 대기', '2. 자재 준비 중', '3. 발송 완료'].map((lbl, sIdx) => {
                const active = step >= sIdx + 1;
                return <View key={lbl} style={[styles.modalStepPill, active && {
                  backgroundColor: '#111827',
                  borderColor: '#111827'
                }]}>
                        <Text style={[styles.modalStepTxt, active && {
                    color: '#FFFFFF',
                    fontWeight: '800'
                  }]}>
                          {lbl}
                        </Text>
                      </View>;
              })}
                </View>;
          })()}

            <ScrollView showsVerticalScrollIndicator={false} style={styles.detailScroll} contentContainerStyle={{
            paddingBottom: 30
          }}>
              {/* 매니저 출고 · 송장 안내 카드 */}
              {selectedOrder?.admin_memo ? <TouchableOpacity style={styles.modalAdminMemoCard} onPress={() => Share.share({
              message: `[Object.tex 출고·송장 안내]\n${selectedOrder.admin_memo}`
            }).catch(() => {})}>
                  <View style={{
                flex: 1
              }}>
                    <Text style={{
                  fontSize: 11,
                  fontWeight: '800',
                  color: '#059669'
                }}>
                      매니저 출고 · 송장 안내
                    </Text>
                    <Text style={{
                  fontSize: 13.5,
                  fontWeight: '800',
                  color: '#065F46',
                  marginTop: 2
                }}>
                      {selectedOrder.admin_memo}
                    </Text>
                  </View>
                  <Ionicons name="share-outline" size={18} color="#059669" />
                </TouchableOpacity> : null}

              {selectedOrder?.delivery_info ? <View style={styles.modalDeliveryBox}>
                  <Text style={{
                fontSize: 11.5,
                color: '#4B5563',
                lineHeight: 17
              }}>
                    {selectedOrder.delivery_info}
                  </Text>
                </View> : null}

              {selectedOrderMemo ? <View style={styles.orderMemoBox}>
                  <Text style={{
                fontSize: 12,
                fontWeight: '800',
                color: '#92400e'
              }}>
                    전체 요청사항: {selectedOrderMemo}
                  </Text>
                </View> : null}

              {selectedOrderItems.map((prod, idx) => {
              const trim = isTrimProduct(prod);
              const isSw = !trim && (prod?.orderType || '스와치') === '스와치';
              const displayPrice = Number(prod?.priceNum || prod?.price || 0);
              const unitStr = trim ? 'PCS' : prod?.unit || 'M';
              const typeBadgeLabel = trim ? `부자재 주문${prod?.selectedSize ? ` · ${prod.selectedSize}` : ''}` : prod?.orderType || '스와치';
              const cleanItemMemo = stripButtonSizeFromMemo(prod?.itemMemo || '');
              const photo = prod?.labelPhoto || prod?.thumb || null;
              return <View key={idx} style={styles.detailItemCard}>
                    <TouchableOpacity activeOpacity={0.88} style={styles.detailThumbWrapper} onPress={() => {
                  if (photo || prod?.video_url) {
                    setSliderTarget(prod);
                  }
                }}>
                      {photo ? photo.startsWith('http') ? <FastThumb uri={photo} style={styles.thumbImage} contentFit="cover" /> : <Image source={{
                    uri: photo
                  }} style={styles.thumbImage} contentFit="cover" /> : <FallbackThumbnail size={66} />}
                    </TouchableOpacity>

                    <View style={styles.detailInfo}>
                      <View style={styles.detailMetaRow}>
                        <Text style={styles.detailSupplier}>{prod?.supplier || 'OBJECT'}</Text>
                        <Text style={[styles.detailTypeBadge, trim && {
                      backgroundColor: '#FEF3C7',
                      color: '#92400E'
                    }]}>
                          {typeBadgeLabel}
                        </Text>
                      </View>
                      <Text style={styles.detailArticle} numberOfLines={1}>
                        {cleanObjArticle(prod?.article)}
                      </Text>
                      <Text style={styles.detailSpec} numberOfLines={1}>
                        {prod?.sub_category || (prod?.comp ? translateComp ? translateComp(prod.comp) : prod.comp : '-')}
                      </Text>
                      {cleanItemMemo ? <Text style={{
                    fontSize: 11,
                    fontWeight: '800',
                    color: '#EA580C',
                    marginTop: 2
                  }}>
                          요청: {cleanItemMemo}
                        </Text> : null}
                      <View style={[styles.detailPriceRow, {
                    marginTop: 3
                  }]}>
                        {isSw ? <Text style={[styles.detailPrice, {
                      color: '#059669',
                      fontSize: 12.5
                    }]}>
                            무료 스와치
                          </Text> : displayPrice > 0 ? <>
                            <Text style={styles.detailCurrencyText}>{prod?.currency || 'KRW'} </Text>
                            <Text style={styles.detailPrice}>{displayPrice.toLocaleString()}</Text>
                            <Text style={styles.detailUnitText}> / {unitStr}</Text>
                          </> : <Text style={[styles.detailPrice, {
                      fontSize: 12.5,
                      color: '#6B7280'
                    }]}>
                            단가 문의
                          </Text>}
                      </View>
                    </View>

                    <View style={{
                  alignItems: 'flex-end',
                  gap: 6,
                  marginLeft: 8
                }}>
                      <View style={styles.detailQty}>
                        <Text style={styles.detailQtyText}>
                          {isSw ? '1 장' : `${prod?.estYards || 1} ${unitStr}`}
                        </Text>
                      </View>
                      <TouchableOpacity style={styles.singleReaddBtn} onPress={() => handleReorderSingleItem(prod)}>
                        <Text style={styles.singleReaddTxt}>+ 다시 담기</Text>
                      </TouchableOpacity>
                    </View>
                  </View>;
            })}
            </ScrollView>

            {selectedOrder && <View style={styles.detailFooter}>
                <View style={{
              flexDirection: 'row',
              gap: 8
            }}>
                  <TouchableOpacity style={styles.receiptShareBtn} onPress={handleShareOrderReceipt}>
                    <Text style={{
                  color: '#111827',
                  fontWeight: '800',
                  fontSize: 13
                }}>명세서 공유</Text>
                  </TouchableOpacity>
                  {(selectedOrder.status || '접수 대기') === '접수 대기' && selectedOrder.id && <TouchableOpacity style={styles.cancelOrderBtn} onPress={handleCancelPendingOrder}>
                      <Text style={{
                  color: '#ef4444',
                  fontWeight: '800',
                  fontSize: 13
                }}>발주 취소</Text>
                    </TouchableOpacity>}
                </View>
                <TouchableOpacity style={styles.reorderBtn} onPress={handleReorderToCart}>
                  <Text style={{
                color: '#fff',
                fontWeight: '800',
                fontSize: 14.5
              }}>
                    전체 품목 장바구니에 다시 담기
                  </Text>
                </TouchableOpacity>
              </View>}
          </View>
        </View>
      </Modal>

      <MediaQuickSliderModal visible={Boolean(sliderTarget)} item={sliderTarget} onClose={() => setSliderTarget(null)} onOpenDetail={it => {
      setSelectedOrder(null);
      navigation.navigate('Search', {
        externalSearch: cleanObjArticle(it.article)
      });
    }} onAddSwatch={sliderTarget && !isTrimProduct(sliderTarget) ? it => handleToggleSwatchFromScrap(it) : undefined} inCart={sliderTarget && !isTrimProduct(sliderTarget) ? cart.some(c => cleanObjArticle(c.article || '').toUpperCase() === cleanObjArticle(sliderTarget.article || '').toUpperCase() && (c.orderType || '스와치') === '스와치') : false} />

      <AddressBookModal visible={addrBookOpen} onClose={() => setAddrBookOpen(false)} />
      <ScanArchiveModal visible={archiveOpen} onClose={() => setArchiveOpen(false)} />
      <NotificationCenterModal visible={notifOpen} onClose={() => setNotifOpen(false)} navigation={navigation} />
      <ConciergeFAB />
    </SafeAreaView>;
}
const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  langBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 11,
    paddingVertical: 5.5,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#EAECEF',
    gap: 5
  },
  langBtnText: {
    fontWeight: '800',
    fontSize: 12.5,
    color: '#111827'
  },
  notifDot: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: '#ef4444',
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 2
  },
  topDashboardCard: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: __R.IS_MINI ? 12 : 16,
    marginTop: 12,
    marginBottom: 12,
    padding: 15,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  profileHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  mainAvatarBox: {
    position: 'relative'
  },
  mainAvatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  avatarImage: {
    width: '100%',
    height: '100%'
  },
  mainAvatarText: {
    fontSize: 22,
    fontWeight: '800',
    color: '#9CA3AF'
  },
  avatarBadge: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    backgroundColor: '#111827',
    width: 20,
    height: 20,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#fff'
  },
  companyName: {
    fontSize: 17,
    fontWeight: '800',
    color: '#111827'
  },
  lvMiniPill: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 6.5,
    paddingVertical: 1.5,
    borderRadius: 5
  },
  lvMiniTxt: {
    fontSize: 10,
    fontWeight: '800',
    color: '#EA580C'
  },
  userName: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 3,
    fontWeight: '600'
  },
  editMiniBtn: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 6.5,
    borderRadius: 8
  },
  editMiniBtnTxt: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151'
  },
  incompleteAlertBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 11
  },
  incompleteAlertTxt: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#9A3412'
  },
  kpiRowBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderRadius: 11,
    paddingVertical: 11,
    marginTop: 13,
    borderWidth: 1,
    borderColor: '#F3F4F6'
  },
  kpiCell: {
    flex: 1,
    alignItems: 'center'
  },
  kpiNum: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#111827'
  },
  kpiLabel: {
    fontSize: 10.5,
    color: '#6B7280',
    fontWeight: '700',
    marginTop: 2
  },
  kpiDivider: {
    width: 1,
    height: 22,
    backgroundColor: '#E5E7EB'
  },
  quickUtilChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  quickUtilTxt: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#374151'
  },
  tabContainer: {
    flexDirection: 'row',
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
    marginBottom: 14,
    backgroundColor: '#fff'
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 13,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    marginBottom: -1
  },
  tabBtnActive: {
    borderBottomColor: '#111827'
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#9CA3AF'
  },
  tabTextActive: {
    color: '#111827',
    fontWeight: '800'
  },
  tabContent: {
    paddingHorizontal: __R.IS_MINI ? 12 : 16,
    paddingBottom: 60
  },
  pipelineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
    paddingVertical: 11,
    marginBottom: 12
  },
  pipelineStep: {
    alignItems: 'center',
    paddingHorizontal: 10
  },
  pipelineCnt: {
    fontSize: 17,
    fontWeight: '800',
    color: '#9CA3AF'
  },
  pipelineLbl: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4B5563',
    marginTop: 2
  },
  emptyContent: {
    paddingVertical: 56,
    alignItems: 'center'
  },
  emptyIconBox: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12
  },
  emptyText: {
    fontSize: 14,
    color: '#6B7280',
    fontWeight: '700'
  },
  emptyActionBtn: {
    marginTop: 14,
    backgroundColor: '#111827',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 9
  },
  emptyActionBtnTxt: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700'
  },
  orderSearchInput: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#EAECEF',
    borderRadius: 11,
    paddingHorizontal: 13,
    height: 41,
    fontSize: 13,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 8
  },
  statusFilterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: 15,
    marginRight: 6,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  statusFilterChipOn: {
    backgroundColor: '#111827',
    borderColor: '#111827'
  },
  statusFilterTxt: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6B7280'
  },
  orderCard: {
    backgroundColor: '#FFFFFF',
    padding: __R.IS_MINI ? 13 : 15,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#EAECEF',
    marginBottom: 11
  },
  orderCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 9
  },
  orderDate: {
    fontSize: 12.5,
    color: '#6B7280',
    fontWeight: '700'
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
    gap: 4
  },
  statusText: {
    fontSize: 11.5,
    fontWeight: '800'
  },
  dispatchNoticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 9
  },
  dispatchNoticeTxt: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '800',
    color: '#065F46'
  },
  orderCardBody: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  orderCardContent: {
    flex: 1,
    paddingRight: 8
  },
  orderSummary: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111827',
    marginBottom: 2
  },
  orderMeta: {
    fontSize: 12.5,
    color: '#4B5563',
    fontWeight: '600'
  },
  orderThumbStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10
  },
  orderMiniItemBox: {
    width: 52,
    alignItems: 'center'
  },
  orderMiniThumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  orderMiniCodeTxt: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#4B5563',
    marginTop: 3
  },
  orderMoreCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center'
  },
  articleChipMoreText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#6B7280'
  },
  batchScrapBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 10
  },
  scrapGridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginTop: 12
  },
  scrapTile: {
    width: '48.6%',
    backgroundColor: '#FFFFFF',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#EAECEF',
    overflow: 'hidden',
    marginBottom: 10
  },
  scrapThumbBox: {
    width: '100%',
    height: 146,
    backgroundColor: '#F3F4F6',
    overflow: 'hidden'
  },
  scrapVidPill: {
    position: 'absolute',
    top: 7,
    left: 7,
    backgroundColor: 'rgba(234,88,12,0.92)',
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 6
  },
  scrapHeartBtn: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.9)',
    justifyContent: 'center',
    alignItems: 'center'
  },
  miniBoardPinBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: '#F3F4F6'
  },
  miniBoardPinBtnOn: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA'
  },
  scrapSwatchBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF'
  },
  scrapSwatchBtnOn: {
    backgroundColor: '#111827',
    borderColor: '#111827'
  },
  scrapSwatchBtnTxt: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#111827'
  },
  scrapTrimBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: '#F3F4F6'
  },
  scrapTrimBtnTxt: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#374151'
  },
  activityCard: {
    backgroundColor: '#fff',
    padding: 14,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#EAECEF',
    marginBottom: 10
  },
  activityHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6
  },
  activityCategory: {
    fontSize: 12.5,
    color: '#EA580C',
    fontWeight: '800'
  },
  activityDate: {
    fontSize: 11.5,
    color: '#9CA3AF',
    fontWeight: '600'
  },
  activityContent: {
    fontSize: 14,
    color: '#111827',
    lineHeight: 20
  },
  formContainer: {
    paddingHorizontal: 16,
    paddingBottom: 20
  },
  settingsBridgeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 13,
    padding: 14,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: '#FED7AA'
  },
  settingsBridgeIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#FFF4ED',
    justifyContent: 'center',
    alignItems: 'center'
  },
  inputGroup: {
    marginBottom: 16
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: '#111827',
    marginBottom: 8
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 13,
    height: __R.IS_MINI ? 42 : 48,
    fontSize: __R.IS_MINI ? 13.5 : 14,
    fontWeight: '600',
    color: '#111827',
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  addrSearchBtn: {
    backgroundColor: '#111827',
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderRadius: 12
  },
  directAddrBtn: {
    padding: 12,
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    marginBottom: 10,
    alignItems: 'center'
  },
  addrResultBox: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#EAECEF',
    borderRadius: 12,
    marginBottom: 12,
    overflow: 'hidden'
  },
  managerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4
  },
  managerChip: {
    flexBasis: '31%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
    paddingHorizontal: 8
  },
  managerChipActive: {
    backgroundColor: '#111827',
    borderColor: '#111827'
  },
  managerChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6B7280'
  },
  managerChipTextActive: {
    color: '#fff'
  },
  saveBtn: {
    backgroundColor: '#111827',
    height: __R.IS_MINI ? 45 : 52,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8
  },
  saveBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700'
  },
  subSettingsBox: {
    marginTop: 22,
    padding: 16,
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  subAddrRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  moreSettingsFooterBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    paddingHorizontal: 15,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  modalOverlayLang: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.4)',
    paddingTop: 60,
    paddingLeft: 16
  },
  dropdownContainer: {
    backgroundColor: '#fff',
    borderRadius: 16,
    width: 170,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  dropdownItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16
  },
  dropdownItemActive: {
    backgroundColor: '#F8F9FA'
  },
  dropdownText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280'
  },
  dropdownTextActive: {
    fontWeight: '700',
    color: '#111827'
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.6)',
    justifyContent: 'flex-end'
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '88%'
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 18,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  modalTitle: {
    fontSize: 17.5,
    fontWeight: '800',
    color: '#111827',
    marginBottom: 2
  },
  modalDate: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280'
  },
  closeCircleBtn: {
    padding: 6,
    backgroundColor: '#F8F9FA',
    borderRadius: 20
  },
  modalStepBar: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF'
  },
  modalStepPill: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center'
  },
  modalStepTxt: {
    fontSize: 11,
    fontWeight: '600',
    color: '#9CA3AF'
  },
  detailScroll: {
    paddingHorizontal: 18,
    paddingTop: 12
  },
  modalAdminMemoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 11,
    padding: 12,
    marginBottom: 8
  },
  modalDeliveryBox: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
    borderRadius: 9,
    padding: 10,
    marginBottom: 8
  },
  orderMemoBox: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 10,
    padding: 10,
    marginBottom: 8
  },
  detailItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  detailThumbWrapper: {
    width: 66,
    height: 82,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    marginRight: 12,
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  thumbImage: {
    width: '100%',
    height: '100%'
  },
  detailInfo: {
    flex: 1
  },
  detailMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 3,
    gap: 6,
    flexWrap: 'wrap'
  },
  detailSupplier: {
    fontSize: 10,
    fontWeight: '800',
    color: '#9CA3AF'
  },
  detailTypeBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: '#111827',
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4
  },
  detailArticle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#111827',
    marginBottom: 2
  },
  detailSpec: {
    fontSize: 12,
    color: '#4B5563',
    fontWeight: '600'
  },
  detailPriceRow: {
    flexDirection: 'row',
    alignItems: 'baseline'
  },
  detailPrice: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#111827'
  },
  detailCurrencyText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6B7280'
  },
  detailUnitText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#9CA3AF'
  },
  detailQty: {
    backgroundColor: '#F8F9FA',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EAECEF'
  },
  detailQtyText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#111827'
  },
  singleReaddBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA'
  },
  singleReaddTxt: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#EA580C'
  },
  detailFooter: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    gap: 8
  },
  receiptShareBtn: {
    flex: 1,
    backgroundColor: '#F3F4F6',
    paddingVertical: 12.5,
    borderRadius: 11,
    alignItems: 'center'
  },
  cancelOrderBtn: {
    flex: 1,
    backgroundColor: '#fef2f2',
    paddingVertical: 12.5,
    borderRadius: 11,
    alignItems: 'center'
  },
  reorderBtn: {
    backgroundColor: '#111827',
    paddingVertical: 14.5,
    borderRadius: 12,
    alignItems: 'center'
  }
});