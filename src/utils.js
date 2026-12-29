import AsyncStorage from '@react-native-async-storage/async-storage';
import { theme } from './theme';
import { CONFIG } from './config';
import { supabase } from '../supabase';

const THUMB_STORAGE_KEY = 'OT_THUMB_CACHE_V1';
const memoryThumbCache = new Map();
let cacheLoaded = false;

// 대량 스캔(6장 이상, 예: 100장) 활성 구간 동안 느린 웹 HTML 썸네일 스크래핑을 자동 생략
let bulkScanUntilTs = 0;
export const activateBulkScanFastMode = (photoCount = 0) => {
  if (photoCount >= 6) {
    bulkScanUntilTs = Date.now() + Math.min(180000, photoCount * 1200 + 15000);
  } else {
    bulkScanUntilTs = 0;
  }
};
export const clearBulkScanFastMode = () => {
  bulkScanUntilTs = 0;
};
export const isBulkScanFastMode = () => Date.now() < bulkScanUntilTs;

// 품번 마스터 메모리 캐시 + 동시 요청 마이크로 배칭(100건 개별 쿼리를 소수의 일괄 쿼리로 자동 병합)
const productMemoryCache = new Map();
let pendingCodeQueue = new Map(); // upperCode -> Array<resolve>
let batchTimer = null;

const flushProductBatchQueue = async () => {
  const currentMap = pendingCodeQueue;
  pendingCodeQueue = new Map();
  batchTimer = null;

  const allCodes = Array.from(currentMap.keys());
  if (allCodes.length === 0) return;

  const CHUNK = 35;
  for (let i = 0; i < allCodes.length; i += CHUNK) {
    const slice = allCodes.slice(i, i + CHUNK);
    const resolvedInSlice = new Map();
    try {
      const orFilter = slice
        .map((c) => `article.ilike.${c.replace(/[,%()]/g, '')}`)
        .join(',');
      const dbPromise = supabase.from('products').select('*').or(orFilter).limit(slice.length * 2);
      const timeoutPromise = new Promise((_, rej) => setTimeout(() => rej(new Error('TIMEOUT')), 4500));
      const { data } = await Promise.race([dbPromise, timeoutPromise]);

      if (Array.isArray(data)) {
        data.forEach((row) => {
          const k = String(row?.article || '').trim().toUpperCase();
          if (k && !resolvedInSlice.has(k)) {
            resolvedInSlice.set(k, row);
            productMemoryCache.set(k, row);
          }
        });
      }
    } catch (e) {}

    slice.forEach((upperKey) => {
      const hit = resolvedInSlice.get(upperKey) || null;
      const waiters = currentMap.get(upperKey) || [];
      waiters.forEach((fn) => fn(hit));
    });
  }
};

export const lookupProductFast = async (rawCode, fallbackUrl = '') => {
  const clean = String(rawCode || '').trim();
  const upper = clean.toUpperCase();
  if (!upper) return { prod: null, thumb: null };

  let prod = productMemoryCache.has(upper) ? productMemoryCache.get(upper) : undefined;
  if (prod === undefined) {
    prod = await new Promise((resolve) => {
      const list = pendingCodeQueue.get(upper) || [];
      list.push(resolve);
      pendingCodeQueue.set(upper, list);
      if (!batchTimer) {
        batchTimer = setTimeout(flushProductBatchQueue, 24);
      }
    });
  }

  let thumb = prod?.thumb || null;
  if (!thumb && fallbackUrl && !isBulkScanFastMode()) {
    thumb = await fetchThumbnailFromURL(fallbackUrl);
  }
  return { prod: prod || null, thumb };
};

export const mapWithConcurrency = async (items, limit = 4, worker) => {
  const arr = Array.isArray(items) ? items : [];
  const results = new Array(arr.length);
  let nextIdx = 0;

  const runWorker = async () => {
    while (nextIdx < arr.length) {
      const cur = nextIdx++;
      try {
        results[cur] = await worker(arr[cur], cur);
      } catch (e) {
        results[cur] = null;
      }
    }
  };

  const workers = Array.from({ length: Math.min(limit, Math.max(1, arr.length)) }, () => runWorker());
  await Promise.all(workers);
  return results;
};

const ensureCacheLoaded = async () => {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    const raw = await AsyncStorage.getItem(THUMB_STORAGE_KEY);
    if (raw) {
      const obj = JSON.parse(raw);
      Object.entries(obj).forEach(([k, v]) => memoryThumbCache.set(k, v));
    }
  } catch (e) {}
};

const persistThumbCache = () => {
  try {
    const entries = Array.from(memoryThumbCache.entries()).slice(-400);
    AsyncStorage.setItem(THUMB_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries))).catch(() => {});
  } catch (e) {}
};

export const fetchThumbnailFromURL = async (url) => {
  if (!url) return null;
  await ensureCacheLoaded();
  if (memoryThumbCache.has(url)) return memoryThumbCache.get(url);
  if (isBulkScanFastMode()) return null;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);
    if (!response.ok) return null;

    const html = await response.text();
    const match =
      html.match(/<meta[^>]*property="og:image"[^>]*content="([^"]*)"[^>]*>/i) ||
      html.match(/<meta[^>]*content="([^"]*)"[^>]*property="og:image"[^>]*>/i);
    const found = match ? match[1] : null;
    if (found) {
      memoryThumbCache.set(url, found);
      persistThumbCache();
    }
    return found;
  } catch (e) {
    return null;
  }
};

export const searchKakaoAddress = async (keyword) => {
  const q = String(keyword || '').trim();
  if (!q) return [];
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(q)}`,
      {
        headers: { Authorization: `KakaoAK ${CONFIG.KAKAO_REST_API_KEY}` },
        signal: controller.signal,
      }
    );
    clearTimeout(tid);
    const data = await res.json();
    return Array.isArray(data?.documents) ? data.documents : [];
  } catch (e) {
    clearTimeout(tid);
    return [];
  }
};

export const resolveUserDisplayName = (profile) => {
  const n = String(profile?.name || '').trim();
  if (n) return n;
  if (profile?.email) return String(profile.email).split('@')[0];
  return '회원';
};

export const formatFullAddress = (profileOrAddr) => {
  if (!profileOrAddr?.address) return '';
  const base = String(profileOrAddr.address).trim();
  const detail = String(profileOrAddr.detail_address || '').trim();
  if (!detail || base.includes(detail)) return base;
  return `${base} ${detail}`;
};

export const TERMS_SUMMARY_TEXT =
  '[오브젝트텍스 서비스 이용약관 및 개인정보처리방침]\n\n' +
  '1. 수집 항목: 업체명, 담당자명, 연락처, 이메일, 스와치·원단 수령 주소지\n' +
  '2. 이용 목적: B2B 원단 스와치/샘플/메인 발주 접수, 배송 처리, 쇼룸 미팅 예약 및 담당 매니저 배정\n' +
  '3. 보유 기간: 회원 탈퇴 시 즉시 파기 (단, 관계 법령에 따른 거래 기록은 법정 기간 보관)\n' +
  '4. 회원은 언제든지 앱 내 [마이 라운지 > 정보 설정 > 회원 탈퇴]를 통해 계정과 개인정보를 즉시 삭제할 수 있습니다.';

export const getStatusBadgeStyle = (status) => {
  switch (status) {
    case '발송 완료':
      return { bg: '#DCFCE7', text: theme.success, border: '#86EFAC' };
    case '처리 중':
      return { bg: '#FFF4ED', text: theme.accent, border: '#FED7AA' };
    case '접수 완료':
      return { bg: '#FEF3C7', text: theme.warning, border: '#FCD34D' };
    case '취소/거절':
      return { bg: '#FEE2E2', text: theme.danger, border: '#FCA5A5' };
    default:
      return { bg: theme.bg, text: theme.textLight, border: theme.border };
  }
};
