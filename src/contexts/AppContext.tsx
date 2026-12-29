import { signInOrSignUpWithKakao, signInOrSignUpWithApple } from '../utils/socialAuth';
import React, { createContext, useState, useEffect, useMemo, useRef } from 'react';
import { Alert, Linking } from 'react-native';
import { supabase } from '../../supabase';
import * as AppleAuthentication from 'expo-apple-authentication';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as AuthSession from 'expo-auth-session';
import { CONFIG } from '../config';
import { formatFullAddress } from '../utils';

let Notifications: any = null;
try { Notifications = require('expo-notifications'); } catch (e) { Notifications = null; }

export const AppContext = createContext<any>(null);

const DEFAULT_FOLDERS = ['기본 보관함'];
const FOLDERS_KEY = 'USER_FOLDERS_V1';
const SCAN_BATCHES_KEY = 'SCAN_BATCHES_V1';
const RESERVATIONS_KEY = 'USER_RESERVATIONS_V1';
const FAVORITES_KEY = 'FAVORITE_FABRICS_V1';
const RECENTS_KEY = 'RECENT_FABRICS_V1';
const NOTIFS_KEY = 'OT_NOTIFICATIONS_V1';
const ORDER_STATUS_MAP_KEY = 'OT_ORDER_STATUS_MAP_V1';
const BLOCKED_USERS_KEY = 'OT_BLOCKED_USERS_V1';
const RECENT_SEARCHES_KEY = 'OT_RECENT_SEARCHES_V1';
const LANG_STORAGE_KEY = 'OT_USER_LANG_V1';
const ADDRESS_BOOK_KEY = 'OT_ADDRESS_BOOK_V1';
const MY_POST_IDS_KEY = 'OT_MY_POST_IDS_V1';

const UI_DICT: Record<string, Record<string, string>> = {
  KO: { search_placeholder: '품번, 혼용률, 용도 검색 (예: 면, 쭈리, 폴리)', all: '전체', empty: '조건에 맞는 원단이 없습니다.', compUnknown: '혼용률 정보 없음', filter: '상세 필터', supplier: '공급처 (브랜드)', season: '시즌', pattern: '패턴', usage: '용도', stretch: '스판', eco: '친환경', price: '단가 (KRW)', min: '최소', max: '최대', width: '폭', weight: '중량', reset: '초기화', apply: '적용하기' },
  EN: { search_placeholder: 'Search article, composition, brand...', all: 'ALL', empty: 'No matching fabrics found.', compUnknown: 'Composition N/A', filter: 'Filters', supplier: 'Supplier / Brand', season: 'Season', pattern: 'Pattern', usage: 'Usage', stretch: 'Stretch', eco: 'Eco', price: 'Price', min: 'Min', max: 'Max', width: 'Width', weight: 'Weight', reset: 'Reset', apply: 'Apply' },
  JP: { search_placeholder: '品番・混用率・ブランド検索', all: 'すべて', empty: '該当する生地がありません。', compUnknown: '混用率情報なし', filter: '詳細フィルター', supplier: 'サプライヤー', season: 'シーズン', pattern: 'パターン', usage: '用途', stretch: 'ストレッチ', eco: 'エコ', price: '価格', min: '最小', max: '最大', width: '生地幅', weight: '重量', reset: 'リセット', apply: '適用' },
  CN: { search_placeholder: '搜索品号、成分、品牌...', all: '全部', empty: '未找到匹配的面料。', compUnknown: '暂无成分信息', filter: '详细筛选', supplier: '供应商', season: '季节', pattern: '图案', usage: '用途', stretch: '弹力', eco: '环保', price: '价格', min: '最低', max: '最高', width: '门幅', weight: '克重', reset: '重置', apply: '应用' },
};

const COMP_RULES: Record<string, Array<[RegExp, string]>> = {
  KO: [[/\bPolyester\b/gi, '폴리에스터'], [/\bCotton\b/gi, '면'], [/\bNylon\b/gi, '나일론'], [/\bPolyurethane\b|\bSpandex\b|\bElastane\b/gi, '스판(PU)'], [/\bLinen\b/gi, '리넨'], [/\bWool\b/gi, '울'], [/\bSilk\b/gi, '실크'], [/\bRayon\b|\bViscose\b/gi, '레이온'], [/\bModal\b/gi, '모달'], [/\bTencel\b|\bLyocell\b/gi, '텐셀']],
  JP: [[/\bPolyester\b/gi, 'ポリエステル'], [/\bCotton\b/gi, 'コットン'], [/\bNylon\b/gi, 'ナイロン'], [/\bPolyurethane\b|\bSpandex\b|\bElastane\b/gi, 'ポリウレタン'], [/\bLinen\b/gi, 'リネン'], [/\bWool\b/gi, 'ウール'], [/\bSilk\b/gi, 'シルク'], [/\bRayon\b|\bViscose\b/gi, 'レーヨン']],
  CN: [[/\bPolyester\b/gi, '涤纶'], [/\bCotton\b/gi, '棉'], [/\bNylon\b/gi, '锦纶'], [/\bPolyurethane\b|\bSpandex\b|\bElastane\b/gi, '氨纶'], [/\bLinen\b/gi, '亚麻'], [/\bWool\b/gi, '羊毛'], [/\bSilk\b/gi, '真丝'], [/\bRayon\b|\bViscose\b/gi, '人造丝']],
};

const ensureCartId = (item: any, idx = 0) => ({
  ...item,
  cartId: item.cartId || `${item.article || 'ITEM'}-${item.orderType || '스와치'}-${item.project || '기본 보관함'}-${idx}`,
});

const slimProduct = (item: any) => ({
  id: item.id || item.article,
  article: item.article,
  brand: item.brand || '',
  supplier: item.supplier || item.brand || 'OBJECT',
  comp: item.comp || '',
  weight: item.weight || '',
  width: item.width || '',
  price: item.price ?? item.priceNum ?? 0,
  currency: item.currency || 'KRW',
  unit: item.unit || 'M',
  thumb: item.thumb || null,
  location: item.location || '',
});

export const AppProvider = ({ children }: { children: React.ReactNode }) => {
  const [profile, setProfile] = useState<any>(null);
  const [lang, setLangState] = useState<string>('KO');
  const setLang = async (nextLang: string) => {
    setLangState(nextLang);
    await AsyncStorage.setItem(LANG_STORAGE_KEY, nextLang).catch(() => {});
  };
  const [cart, setCart] = useState<any[]>([]);
  const [folders, setFoldersState] = useState<string[]>(DEFAULT_FOLDERS);
  const [orderHistory, setOrderHistory] = useState<any[]>([]);
  const [scanBatches, setScanBatches] = useState<any[]>([]);
  const [reservations, setReservations] = useState<any[]>([]);
  const [favorites, setFavorites] = useState<any[]>([]);
  const [recentProducts, setRecentProducts] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<string[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [shippingAddresses, setShippingAddresses] = useState<any[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('DEFAULT_PROFILE');
  const [myAuthoredPostIds, setMyAuthoredPostIds] = useState<any[]>([]);

  const notifsRef = useRef<any[]>([]);
  notifsRef.current = notifications;

  useEffect(() => {
    (async () => {
      try {
        const [sCart, sFolders, sBatches, sRes, sFavs, sRecents, sNotifs, sBlocked, sSearches, sLang, sAddrs, sMyPosts] = await Promise.all([
          AsyncStorage.getItem('CART_DATA'),
          AsyncStorage.getItem(FOLDERS_KEY),
          AsyncStorage.getItem(SCAN_BATCHES_KEY),
          AsyncStorage.getItem(RESERVATIONS_KEY),
          AsyncStorage.getItem(FAVORITES_KEY),
          AsyncStorage.getItem(RECENTS_KEY),
          AsyncStorage.getItem(NOTIFS_KEY),
          AsyncStorage.getItem(BLOCKED_USERS_KEY),
          AsyncStorage.getItem(RECENT_SEARCHES_KEY),
          AsyncStorage.getItem(LANG_STORAGE_KEY),
          AsyncStorage.getItem(ADDRESS_BOOK_KEY),
          AsyncStorage.getItem(MY_POST_IDS_KEY),
        ]);
        if (sCart) setCart(JSON.parse(sCart).map((it: any, i: number) => ensureCartId(it, i)));
        if (sFolders) {
          const pf = JSON.parse(sFolders);
          if (Array.isArray(pf) && pf.length) {
            const cleaned = pf.filter((f: string) => f !== 'SS26 메인' && f !== '급행 샘플');
            setFoldersState(cleaned.length ? cleaned : ['기본 보관함']);
          }
        }
        if (sBatches) setScanBatches(JSON.parse(sBatches));
        if (sRes) setReservations(JSON.parse(sRes));
        if (sFavs) setFavorites(JSON.parse(sFavs));
        if (sRecents) setRecentProducts(JSON.parse(sRecents));
        if (sNotifs) setNotifications(JSON.parse(sNotifs));
        if (sBlocked) setBlockedUsers(JSON.parse(sBlocked));
        if (sSearches) setRecentSearches(JSON.parse(sSearches));
        if (sLang) setLangState(sLang);
        if (sAddrs) setShippingAddresses(JSON.parse(sAddrs));
        if (sMyPosts) setMyAuthoredPostIds(JSON.parse(sMyPosts));
      } catch (e) {}
    })();
  }, []);

  // 카카오 등 OAuth 외부 브라우저 복귀 시 URL 토큰 세션 자동 복원
  useEffect(() => {
    const handleAuthDeepLink = async (url?: string | null) => {
      if (!url || (!url.includes('access_token=') && !url.includes('refresh_token='))) return;
      try {
        const hashPart = url.split('#')[1] || url.split('?')[1] || '';
        const params: Record<string, string> = {};
        hashPart.split('&').forEach((pair) => {
          const [k, v] = pair.split('=');
          if (k && v) params[decodeURIComponent(k)] = decodeURIComponent(v);
        });
        if (params.access_token && params.refresh_token) {
          await supabase.auth.setSession({ access_token: params.access_token, refresh_token: params.refresh_token });
        }
      } catch (e) {}
    };
    Linking.getInitialURL().then(handleAuthDeepLink).catch(() => {});
    const sub = Linking.addEventListener('url', (ev) => handleAuthDeepLink(ev.url));
    return () => sub.remove();
  }, []);

  const addNotification = async ({ title, body, type = 'INFO' }: { title: string; body: string; type?: string }) => {
    const item = { id: `N-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title, body, type, read: false, createdAt: new Date().toISOString() };
    const next = [item, ...notifsRef.current].slice(0, 40);
    setNotifications(next);
    await AsyncStorage.setItem(NOTIFS_KEY, JSON.stringify(next)).catch(() => {});
    if (Notifications?.scheduleNotificationAsync) {
      Notifications.scheduleNotificationAsync({ content: { title, body, sound: true }, trigger: null }).catch(() => {});
    }
  };

  const markAllNotifsRead = async () => {
    const next = notifications.map((n) => ({ ...n, read: true }));
    setNotifications(next);
    await AsyncStorage.setItem(NOTIFS_KEY, JSON.stringify(next)).catch(() => {});
  };

  const clearNotifications = async () => {
    setNotifications([]);
    await AsyncStorage.removeItem(NOTIFS_KEY).catch(() => {});
  };

  const unreadNotifCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const blockUser = async (targetName: string) => {
    if (!targetName || targetName === '익명') return;
    const next = Array.from(new Set([...blockedUsers, targetName]));
    setBlockedUsers(next);
    await AsyncStorage.setItem(BLOCKED_USERS_KEY, JSON.stringify(next)).catch(() => {});
  };

  const unblockUser = async (targetName: string) => {
    const next = blockedUsers.filter((u) => u !== targetName);
    setBlockedUsers(next);
    await AsyncStorage.setItem(BLOCKED_USERS_KEY, JSON.stringify(next)).catch(() => {});
  };

  const addRecentSearch = async (term: string) => {
    const clean = String(term || '').trim();
    if (!clean || clean.length < 2) return;
    const next = [clean, ...recentSearches.filter((s) => s.toLowerCase() !== clean.toLowerCase())].slice(0, 12);
    setRecentSearches(next);
    await AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)).catch(() => {});
  };

  const removeRecentSearch = async (term: string) => {
    const next = recentSearches.filter((s) => s !== term);
    setRecentSearches(next);
    await AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)).catch(() => {});
  };

  const clearRecentSearches = async () => {
    setRecentSearches([]);
    await AsyncStorage.removeItem(RECENT_SEARCHES_KEY).catch(() => {});
  };

  const toggleFavorite = async (item: any) => {
    if (!item?.article) return;
    const exists = favorites.some((f) => f.article === item.article);
    const next = exists ? favorites.filter((f) => f.article !== item.article) : [slimProduct(item), ...favorites];
    setFavorites(next);
    await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify(next)).catch(() => {});
  };

  const isFavorite = (article: string) => favorites.some((f) => f.article === article);

  const addRecentProduct = async (item: any) => {
    if (!item?.article) return;
    const next = [slimProduct(item), ...recentProducts.filter((r) => r.article !== item.article)].slice(0, 30);
    setRecentProducts(next);
    await AsyncStorage.setItem(RECENTS_KEY, JSON.stringify(next)).catch(() => {});
  };

  const setFolders = async (next: string[]) => {
    const unique = Array.from(new Set(['기본 보관함', ...next.filter(Boolean)]));
    setFoldersState(unique);
    await AsyncStorage.setItem(FOLDERS_KEY, JSON.stringify(unique)).catch(() => {});
  };

  const deleteFolder = async (folderName: string) => {
    if (folderName === '기본 보관함') return;
    await setFolders(folders.filter((f) => f !== folderName));
    await updateCart(cart.map((it) => (it.project === folderName ? { ...it, project: '기본 보관함' } : it)));
  };

  const persistBatches = async (next: any[]) => {
    const trimmed = next.slice(0, 25);
    setScanBatches(trimmed);
    await AsyncStorage.setItem(SCAN_BATCHES_KEY, JSON.stringify(trimmed)).catch(() => {});
  };

  const saveScanBatch = async (batch: any) => {
    const exists = scanBatches.some((b) => b.batchId === batch.batchId);
    await persistBatches(exists ? scanBatches.map((b) => (b.batchId === batch.batchId ? batch : b)) : [batch, ...scanBatches]);
  };

  const updateScanBatch = async (batchId: string, updater: (prev: any) => any) => {
    await persistBatches(scanBatches.map((b) => (b.batchId === batchId ? updater(b) : b)));
  };

  const deleteScanBatch = async (batchId: string) => {
    await persistBatches(scanBatches.filter((b) => b.batchId !== batchId));
  };

  const syncCartFromDB = async (userId: string) => {
    try {
      const { data } = await supabase.from('user_carts').select('items').eq('user_id', userId).single();
      const localStr = await AsyncStorage.getItem('CART_DATA');
      const localCart = localStr ? JSON.parse(localStr) : [];
      if (data && Array.isArray(data.items)) {
        const merged = [...localCart, ...data.items].map((it, i) => ensureCartId(it, i));
        const uniqueCart = Array.from(new Map(merged.map((it) => [it.cartId, it])).values());
        setCart(uniqueCart);
        await AsyncStorage.setItem('CART_DATA', JSON.stringify(uniqueCart));
        await supabase.from('user_carts').upsert({ user_id: userId, items: uniqueCart, updated_at: new Date().toISOString() });
      } else if (localCart.length > 0) {
        await supabase.from('user_carts').upsert({ user_id: userId, items: localCart, updated_at: new Date().toISOString() });
      }
    } catch (e) {}
  };

  const fetchProfile = async (userId: string) => {
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).single();
    if (data) setProfile(data);
  };

  const checkAndNotifyOrderChanges = async (ordersList: any[]) => {
    try {
      const prevRaw = await AsyncStorage.getItem(ORDER_STATUS_MAP_KEY);
      const prevMap: Record<string, string> = prevRaw ? JSON.parse(prevRaw) : {};
      const nextMap: Record<string, string> = {};
      const isFirstLoad = Object.keys(prevMap).length === 0;

      for (const ord of ordersList) {
        if (!ord?.id) continue;
        const curStatus = ord.status || '접수 대기';
        nextMap[ord.id] = curStatus;
        if (!isFirstLoad && prevMap[ord.id] && prevMap[ord.id] !== curStatus) {
          const items = typeof ord.items === 'string' ? JSON.parse(ord.items) : (ord.items || []);
          const titleArt = items[0]?.article || '원단';
          await addNotification({
            title: `발주 상태 변경: [${curStatus}]`,
            body: `${titleArt}${items.length > 1 ? ` 외 ${items.length - 1}건` : ''} 요청 건이 [${curStatus}] 상태로 업데이트되었습니다.`,
            type: 'ORDER',
          });
        }
      }
      await AsyncStorage.setItem(ORDER_STATUS_MAP_KEY, JSON.stringify(nextMap));
    } catch (e) {}
  };

  const fetchOrderHistory = async (userId: string) => {
    const { data } = await supabase.from('orders').select('id, items, created_at, status, total_estimate').eq('profile_id', userId).order('created_at', { ascending: false });
    if (data) {
      setOrderHistory(data);
      checkAndNotifyOrderChanges(data);
    }
  };

  useEffect(() => {
    let orderChannel: any = null;

    const bindUserRealtime = (userId: string) => {
      if (orderChannel) supabase.removeChannel(orderChannel);
      orderChannel = supabase
        .channel(`orders-watch-${userId}`)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders', filter: `profile_id=eq.${userId}` }, () => {
          fetchOrderHistory(userId);
        })
        .subscribe();
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        fetchProfile(session.user.id);
        fetchOrderHistory(session.user.id);
        syncCartFromDB(session.user.id);
        bindUserRealtime(session.user.id);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        fetchProfile(session.user.id);
        fetchOrderHistory(session.user.id);
        syncCartFromDB(session.user.id);
        bindUserRealtime(session.user.id);
      } else {
        setProfile(null);
        setOrderHistory([]);
        if (orderChannel) supabase.removeChannel(orderChannel);
      }
    });

    return () => {
      subscription.unsubscribe();
      if (orderChannel) supabase.removeChannel(orderChannel);
    };
  }, []);

  const login = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      Alert.alert('로그인 실패', '아이디 또는 비밀번호를 확인해주세요.');
      return false;
    }
    return true;
  };

  const loginWithKakao = async () => {
    const res: any = await signInOrSignUpWithKakao();
    if (res?.user?.id) {
      await fetchProfile(res.user.id);
    }
  };

  const loginWithApple = async () => {
    const res: any = await signInOrSignUpWithApple();
    if (res?.user?.id) {
      await fetchProfile(res.user.id);
    }
  };

  const signUp = async (formData: any) => {
    const { email, password, company, name, phone, address, detailAddress, manager } = formData;
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) { Alert.alert('회원가입 실패', error.message); return false; }
    if (data.user) {
      const { error: profileError } = await supabase.from('profiles').upsert([{ id: data.user.id, email, company, name, phone, address, detail_address: detailAddress, manager }]);
      if (profileError) { Alert.alert('프로필 저장 오류', '계정은 생성되었으나 정보 저장에 실패했습니다.'); return false; }
      await fetchProfile(data.user.id);
    }
    return true;
  };

  const logout = async () => { await supabase.auth.signOut(); };

  const updateCart = async (newCart: any[]) => {
    const normalized = newCart.map((it, idx) => ensureCartId(it, idx));
    setCart(normalized);
    try {
      await AsyncStorage.setItem('CART_DATA', JSON.stringify(normalized));
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        await supabase.from('user_carts').upsert({ user_id: session.user.id, items: normalized, updated_at: new Date().toISOString() });
      }
    } catch (e) {}
  };

  const normLang = lang === 'JA' ? 'JP' : lang === 'ZH' ? 'CN' : lang || 'KO';
  const t = (key: string) => UI_DICT[normLang]?.[key] || UI_DICT.KO[key] || null;
  const translateComp = (text: string) => {
    if (!text || normLang === 'EN') return text;
    const rules = COMP_RULES[normLang];
    return rules ? rules.reduce((acc, [rgx, rep]) => acc.replace(rgx, rep), text) : text;
  };

  const checkDuplicateArticle = (article: string) => {
    if (!article) return null;
    for (const order of orderHistory) {
      const items = typeof order.items === 'string' ? JSON.parse(order.items) : order.items;
      const found = Array.isArray(items) && items.find((i: any) => i.article?.toUpperCase() === article.toUpperCase() && i.orderType === '스와치');
      if (found) return new Date(order.created_at).toLocaleDateString('ko-KR');
    }
    return null;
  };

  const submitOrderToDB = async ({ items, totalEstimate, deliveryInfo, shippingOverride, customerOverride }: any) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const cleanVal = (v: any) => {
        const s = String(v ?? '').trim();
        if (!s || ['알 수 없음', '알수없음', 'EMPTY', 'NULL', 'UNDEFINED', '-'].includes(s.toUpperCase())) return '';
        return s;
      };
      const isStaffEmail = /@object-tex\.com$/i.test(String(session?.user?.email || profile?.email || '').trim());
      const effCompany = cleanVal(customerOverride?.company) || cleanVal(shippingOverride?.company) || cleanVal(profile?.company);
      const effName = cleanVal(customerOverride?.name) || cleanVal(profile?.name) || cleanVal(shippingOverride?.recipient);
      const effPhone = cleanVal(customerOverride?.phone) || cleanVal(profile?.phone) || cleanVal(shippingOverride?.phone);
      const effManager = cleanVal(customerOverride?.manager) || cleanVal(profile?.manager) || (isStaffEmail ? effName : '');

      if (!effCompany) {
        Alert.alert('상호(업체/브랜드명) 필수', '상호명이 등록되어 있지 않습니다. 발주 확인 화면 또는 마이페이지 프로필에서 상호명을 입력해 주세요.');
        return false;
      }
      if (!effManager) {
        Alert.alert('전담 매니저 선택 필수', '담당 매니저가 선택되지 않았습니다. 발주 확인 화면에서 전담 매니저를 선택해 주세요.');
        return false;
      }

      const uid = session?.user?.id || profile?.id;
      if (uid && (!cleanVal(profile?.company) || !cleanVal(profile?.manager))) {
        const profPatch = {
          company: effCompany,
          ...(effName ? { name: effName } : {}),
          ...(effPhone ? { phone: effPhone } : {}),
          manager: effManager,
        };
        try { await supabase.from('profiles').update(profPatch).eq('id', uid); } catch {}
        setProfile((prev: any) => ({ ...(prev || {}), id: uid, ...profPatch }));
      }

      const parsedItems = typeof items === 'string' ? JSON.parse(items) : items;
      const payload = {
        profile_id: uid,
        items: parsedItems,
        status: '접수 대기',
        total_estimate: totalEstimate || 0,
        created_at: new Date().toISOString(),
      };
      const { error } = await supabase.from('orders').insert([payload]);
      if (error) throw new Error(error.message);

      try {
        const fullAddr = shippingOverride ? `[${shippingOverride.label}] ${formatFullAddress(shippingOverride)}` : (formatFullAddress(profile) || '알 수 없음');
        await fetch(CONFIG.ORDER_SCRIPT_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            created_at: payload.created_at,
            company: effCompany,
            name: effName || '담당자',
            phone: effPhone || '',
            address: fullAddr,
            manager: effManager,
            deliveryInfo,
            total_estimate: payload.total_estimate,
            items: (Array.isArray(payload.items) ? payload.items : []).map((it: any) => ({
              ...it,
              thumb: typeof it?.thumb === 'string' && it.thumb.startsWith('data:') ? '' : (it?.thumb || ''),
              labelPhoto: undefined,
              hasLabelPhoto: Boolean(it?.labelPhoto),
              itemMemo: [
                it?.isUnregistered ? '[DB미등록 신규]' : '',
                it?.itemMemo || '',
                it?.labelPhoto ? '(앱 스와치 사진 첨부)' : '',
              ].filter(Boolean).join(' '),
            })),
          }),
        });
      } catch (sheetErr) {}

      await addNotification({
        title: '발주·스와치 접수 완료',
        body: `${parsedItems[0]?.article || '원단'}${parsedItems.length > 1 ? ` 외 ${parsedItems.length - 1}건` : ''} 신청이 담당 매니저에게 전달되었습니다.`,
        type: 'ORDER',
      });

      if (session?.user) fetchOrderHistory(session.user.id);
      return true;
    } catch (error: any) {
      Alert.alert('발주 실패', error.message);
      return false;
    }
  };

  const addReservationRecord = async (booking: any) => {
    const next = [{ id: `RES-${Date.now()}`, ...booking, createdAt: new Date().toISOString() }, ...reservations].slice(0, 20);
    setReservations(next);
    await AsyncStorage.setItem(RESERVATIONS_KEY, JSON.stringify(next)).catch(() => {});
    await addNotification({
      title: '쇼룸 미팅룸 예약 확정',
      body: `${booking.date} ${booking.startTime} (${booking.manager} 매니저) 미팅이 확정되었습니다.`,
      type: 'MEETING',
    });
  };

  const removeReservationRecord = async (resId: string) => {
    const next = reservations.filter((r) => r.id !== resId);
    setReservations(next);
    await AsyncStorage.setItem(RESERVATIONS_KEY, JSON.stringify(next)).catch(() => {});
  };

  const deleteAccount = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await supabase.from('user_carts').delete().eq('user_id', user.id);
        await supabase.from('profiles').delete().eq('id', user.id);
      }
      await AsyncStorage.multiRemove(['CART_DATA', FOLDERS_KEY, SCAN_BATCHES_KEY, RESERVATIONS_KEY, FAVORITES_KEY, RECENTS_KEY, NOTIFS_KEY, ORDER_STATUS_MAP_KEY]);
      setCart([]); setScanBatches([]); setReservations([]); setFavorites([]); setRecentProducts([]); setNotifications([]);
      await supabase.auth.signOut();
      Alert.alert('탈퇴 완료', '계정 및 보관 데이터가 삭제되었습니다.');
    } catch (e: any) {
      Alert.alert('탈퇴 처리 오류', e.message);
    }
  };

  
  const addShippingAddress = async (addrObj: any) => {
    const newEntry = {
      id: `ADDR-${Date.now()}`,
      label: addrObj.label || '샘플실/공장',
      recipient: addrObj.recipient || profile?.name || '',
      phone: addrObj.phone || profile?.phone || '',
      address: addrObj.address || '',
      detail_address: addrObj.detail_address || '',
    };
    const next = [newEntry, ...shippingAddresses];
    setShippingAddresses(next);
    setSelectedAddressId(newEntry.id);
    await AsyncStorage.setItem(ADDRESS_BOOK_KEY, JSON.stringify(next)).catch(() => {});
    return newEntry;
  };

  
  const updateDefaultAddress = async ({ address, detail_address, recipient, phone }: any) => {
    const cleanAddr = String(address || '').trim();
    const cleanDetail = String(detail_address || '').trim();
    const cleanName = String(recipient || profile?.name || '').trim();
    const cleanPhone = String(phone || profile?.phone || '').trim();

    const nextProfile = {
      ...profile,
      address: cleanAddr,
      detail_address: cleanDetail,
      ...(cleanName ? { name: cleanName } : {}),
      ...(cleanPhone ? { phone: cleanPhone } : {}),
    };
    setProfile(nextProfile);
    setSelectedAddressId('DEFAULT_PROFILE');

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await supabase.from('profiles').upsert({
          id: user.id,
          email: user.email || profile?.email,
          company: profile?.company || '',
          name: cleanName || profile?.name || '',
          phone: cleanPhone || profile?.phone || '',
          address: cleanAddr,
          detail_address: cleanDetail,
          manager: profile?.manager || '',
        }, { onConflict: 'id' });
      }
    } catch (e) {}
    return true;
  };

  const updateShippingAddress = async (addrId: string, patch: any) => {
    const next = shippingAddresses.map((a) => (a.id === addrId ? { ...a, ...patch } : a));
    setShippingAddresses(next);
    setSelectedAddressId(addrId);
    await AsyncStorage.setItem(ADDRESS_BOOK_KEY, JSON.stringify(next)).catch(() => {});
  };

  const clearMissingInScanBatches = async () => {
    const cleaned = scanBatches
      .map((b) => {
        const validPhotos = (b.photos || []).filter((p: any) => (p.items?.length || 0) > 0);
        return {
          ...b,
          photos: validPhotos,
          missingCount: 0,
          totalDetected: validPhotos.reduce((s: number, p: any) => s + (p.items?.length || 0), 0),
        };
      })
      .filter((b) => (b.photos?.length || 0) > 0);
    await persistBatches(cleaned);
  };

  const removeShippingAddress = async (addrId: string) => {
    const next = shippingAddresses.filter((a) => a.id !== addrId);
    setShippingAddresses(next);
    if (selectedAddressId === addrId) setSelectedAddressId('DEFAULT_PROFILE');
    await AsyncStorage.setItem(ADDRESS_BOOK_KEY, JSON.stringify(next)).catch(() => {});
  };

  const activeShippingDestination = useMemo(() => {
    const found = shippingAddresses.find((a) => a.id === selectedAddressId);
    if (found) return found;
    return {
      id: 'DEFAULT_PROFILE',
      label: '기본 배송지 (본사)',
      recipient: profile?.name || '',
      phone: profile?.phone || '',
      address: profile?.address || '',
      detail_address: profile?.detail_address || '',
    };
  }, [shippingAddresses, selectedAddressId, profile]);

  const recordMyAuthoredPostId = async (postId: any) => {
    if (!postId) return;
    const next = Array.from(new Set([postId, ...myAuthoredPostIds])).slice(0, 100);
    setMyAuthoredPostIds(next);
    await AsyncStorage.setItem(MY_POST_IDS_KEY, JSON.stringify(next)).catch(() => {});
  };

  const userStats = useMemo(() => {
    const points = 10 + orderHistory.length * 25 + scanBatches.length * 5 + favorites.length * 2;
    const level = Math.floor(points / 100) + 1;
    const title = level >= 5 ? 'DIRECTOR' : level >= 3 ? 'PARTNER' : 'MEMBER';
    return { points, level, title };
  }, [orderHistory.length, scanBatches.length, favorites.length]);

  return (
    <AppContext.Provider
      value={{
        profile, setProfile, login, loginWithKakao, loginWithApple, signUp, logout,
        lang: normLang, setLang, cart, updateCart, t, translateComp,
        folders, setFolders, deleteFolder, checkDuplicateArticle, submitOrderToDB,
        orderHistory, fetchOrderHistory, userStats,
        scanBatches, saveScanBatch, updateScanBatch, deleteScanBatch,
        reservations, addReservationRecord, removeReservationRecord, deleteAccount,
        favorites, toggleFavorite, isFavorite, recentProducts, addRecentProduct,
        notifications, unreadNotifCount, markAllNotifsRead, clearNotifications, addNotification,
        blockedUsers, blockUser, unblockUser,
        recentSearches, addRecentSearch, removeRecentSearch, clearRecentSearches,
        shippingAddresses, selectedAddressId, setSelectedAddressId, addShippingAddress, updateShippingAddress, removeShippingAddress, updateDefaultAddress, activeShippingDestination, clearMissingInScanBatches,
        myAuthoredPostIds, recordMyAuthoredPostId,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};
