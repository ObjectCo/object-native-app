import React, { useEffect, useState } from 'react';
import { InteractionManager } from 'react-native';
import { Image } from 'expo-image';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../supabase';
import { cleanObjArticle, sanitizeObjRecord } from './cleanArticle';

const HOME_CACHE_KEY = '@object_home_bootstrap_v4';
const ARTICLES_CACHE_KEY = '@object_articles_fast_v4';
const CATALOG_CACHE_KEY = '@object_catalog_bootstrap_v4';
const FAILED_RESIZED_URLS = new Set();
export const CATALOG_PAGE_SIZE = 24;

export const DEFAULT_CATALOG_FILTERS = {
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
};

let MEM_HOME_BOOTSTRAP = null;
let MEM_ARTICLES_LIST = null;
let MEM_CATALOG_MAP = null;
let MEM_ALL_WARM_ITEMS = [];

export function getMemHomeBootstrap() {
  return MEM_HOME_BOOTSTRAP;
}

export function getMemArticlesList() {
  return MEM_ARTICLES_LIST;
}

export function toFastThumbUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl || null;
  const u = rawUrl.trim();
  if (!u.startsWith('https://static.object-tex.com/')) return u;
  if (u.includes('/resized/') || FAILED_RESIZED_URLS.has(u)) return u;
  const m = u.match(
    /^(https:\/\/static\.object-tex\.com\/(?:product-image|product-swatch))\/([^/?#]+\.(?:jpe?g|png|webp))(\?.*)?$/i
  );
  if (!m) return u;
  return `${m[1]}/resized/width400-${m[2]}${m[3] || ''}`;
}

export function FastThumb({
  uri,
  style,
  contentFit = 'cover',
  transition = 60,
  priority = 'normal',
  onBrokenOriginal,
}) {
  const cleanOrig = typeof uri === 'string' ? uri.trim() : '';
  const fastUri = toFastThumbUrl(cleanOrig);
  const [fallbackToOrig, setFallbackToOrig] = useState(false);

  useEffect(() => {
    setFallbackToOrig(false);
  }, [cleanOrig]);

  if (!cleanOrig) return null;
  const targetUri = !fallbackToOrig && fastUri ? fastUri : cleanOrig;

  return (
    <Image
      source={{ uri: targetUri }}
      recyclingKey={targetUri}
      cachePolicy="memory-disk"
      priority={priority}
      style={style}
      contentFit={contentFit}
      transition={transition}
      onError={() => {
        if (!fallbackToOrig && fastUri && fastUri !== cleanOrig) {
          FAILED_RESIZED_URLS.add(cleanOrig);
          setFallbackToOrig(true);
        } else {
          onBrokenOriginal?.(cleanOrig);
        }
      }}
    />
  );
}

function prefetchThumbBitmaps(urls = [], maxCount = 14) {
  if (!Image?.prefetch) return;
  const targets = Array.from(
    new Set(
      urls
        .filter((u) => typeof u === 'string' && u.startsWith('http'))
        .slice(0, maxCount)
        .map((u) => toFastThumbUrl(u))
        .filter(Boolean)
    )
  );
  if (targets.length > 0) {
    Image.prefetch(targets, 'memory-disk').catch(() => {});
  }
}

// 아티클 배열 정규화: 표지 1장은 Base64여도 보존하고, 다중 Base64 슬라이드만 슬림화하여 디스크 캐시 손실 원천 차단
export function normalizeArticlesForFeed(rawList = []) {
  if (!Array.isArray(rawList)) return [];
  const out = [];

  for (const post of rawList) {
    if (!post) continue;
    let imgs = [];
    if (Array.isArray(post.images)) {
      imgs = post.images;
    } else if (typeof post.images === 'string') {
      const s = post.images.trim();
      if (s.startsWith('[')) {
        try {
          imgs = JSON.parse(s);
        } catch {
          imgs = [];
        }
      } else if (s.startsWith('http') || s.startsWith('data:image/')) {
        imgs = [s];
      }
    }

    const valid = imgs
      .map((u) => String(u || '').trim())
      .filter((u) => u.startsWith('http') || u.startsWith('data:image/'));
    if (valid.length === 0) continue;

    const totalSlides = Math.max(valid.length, Number(post.slide_count || valid.length));
    const hasHeavySlides = valid.some((u) => u.startsWith('data:image/'));

    out.push({
      ...post,
      slide_count: totalSlides,
      images: hasHeavySlides ? [valid[0]] : valid,
    });
    if (out.length >= 12) break;
  }
  return out;
}

// Android AsyncStorage 2MB CursorWindow 한도를 넘지 않도록 안전하게 직렬화
function saveArticlesToDiskSafe(articles = []) {
  if (!Array.isArray(articles) || articles.length === 0) return;
  let budget = 0;
  const diskSafe = [];

  for (const art of articles) {
    const strLen = JSON.stringify(art).length;
    if (budget + strLen > 950000) {
      // 용량 한도에 근접하면 HTTP 표지를 가진 아티클만 추가 보관
      if (art.images?.[0]?.startsWith('http')) {
        diskSafe.push(art);
        budget += strLen;
      }
      continue;
    }
    diskSafe.push(art);
    budget += strLen;
  }

  if (diskSafe.length > 0) {
    AsyncStorage.setItem(ARTICLES_CACHE_KEY, JSON.stringify(diskSafe)).catch(() => {});
  }
}

export function seedArticlesIntoQueryClient(queryClient, rawArticles) {
  const cleanArticles = normalizeArticlesForFeed(rawArticles);
  if (cleanArticles.length === 0) return [];
  MEM_ARTICLES_LIST = cleanArticles;
  if (queryClient) {
    queryClient.setQueryData(['showcase-objectlab-articles'], cleanArticles, {
      updatedAt: Date.now(),
    });
  }
  // 아티클 표지 이미지를 다른 섹션보다 먼저 최우선 프리패치
  prefetchThumbBitmaps(
    cleanArticles.slice(0, 6).map((a) => a.images?.[0]),
    6
  );
  return cleanArticles;
}

export async function fetchFastObjectLabArticles(queryClient) {
  // 1순위: 표지 전용 초경량 SQL RPC 호출
  const rpc = await supabase.rpc('get_fast_objectlab_articles', { p_limit: 12 });
  if (!rpc.error && Array.isArray(rpc.data) && rpc.data.length > 0) {
    const seeded = seedArticlesIntoQueryClient(queryClient, rpc.data);
    saveArticlesToDiskSafe(seeded);
    return seeded;
  }

  // 2순위: SQL 미실행 환경 폴백 (불필요한 40건 재조회 제거, 12건 직접 조회)
  const { data } = await supabase
    .from('community_posts')
    .select('id, author_name, content, category, threads_handle, images, created_at, likes, comments')
    .or('category.eq.인스타그램,threads_handle.ilike.ig:%,author_name.ilike.%object%')
    .order('created_at', { ascending: false })
    .limit(12);

  const seeded = seedArticlesIntoQueryClient(queryClient, data || []);
  saveArticlesToDiskSafe(seeded);
  return seeded;
}

function normalizeHomePayload(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const lbRaw = raw.lookbooks_bundle || { lookbooks: [], products_map: {} };
  const cleanProdMap = {};
  Object.entries(lbRaw.products_map || lbRaw.productsMap || {}).forEach(([k, v]) => {
    cleanProdMap[cleanObjArticle(k).toUpperCase()] = sanitizeObjRecord(v);
  });

  const cleanDecks = {};
  Object.entries(raw.commentary_decks || {}).forEach(([k, arr]) => {
    cleanDecks[k] = (Array.isArray(arr) ? arr : []).map(sanitizeObjRecord);
  });

  const cleanRankings = (Array.isArray(raw.rankings) ? raw.rankings : []).map((r, i) => ({
    ...r,
    rank_num: r.rank_num || i + 1,
    article: cleanObjArticle(r.article || r.product?.article || ''),
    product: sanitizeObjRecord(r.product || {}),
  }));

  const normArticles = normalizeArticlesForFeed(raw.articles || []);

  return {
    lookbooks_bundle: {
      lookbooks: Array.isArray(lbRaw.lookbooks) ? lbRaw.lookbooks : [],
      productsMap: cleanProdMap,
    },
    articles: normArticles,
    editorials: Array.isArray(raw.editorials) ? raw.editorials : [],
    commentary_decks: cleanDecks,
    trims: (Array.isArray(raw.trims) ? raw.trims : []).map(sanitizeObjRecord),
    rankings: cleanRankings,
    deadstock_rolls: Array.isArray(raw.deadstock_rolls) ? raw.deadstock_rolls : [],
  };
}

export function seedHomeCacheIntoQueryClient(queryClient, normalized) {
  if (!queryClient || !normalized) return;
  MEM_HOME_BOOTSTRAP = normalized;
  const now = Date.now();

  if (normalized.articles?.length > 0) {
    seedArticlesIntoQueryClient(queryClient, normalized.articles);
  }
  queryClient.setQueryData(['home-showcase-bootstrap'], normalized, { updatedAt: now });

  if (normalized.lookbooks_bundle.lookbooks.length > 0) {
    queryClient.setQueryData(['shoppable-lookbooks-bundle'], normalized.lookbooks_bundle, { updatedAt: now });
  }
  if (normalized.editorials.length > 0) {
    queryClient.setQueryData(['editorial-collections'], normalized.editorials, { updatedAt: now });
  }
  if (Object.keys(normalized.commentary_decks).length > 0) {
    queryClient.setQueryData(['commentary-balanced-decks'], normalized.commentary_decks, { updatedAt: now });
  }
  if (normalized.trims.length > 0) {
    queryClient.setQueryData(['showcase-trims-archive'], normalized.trims, { updatedAt: now });
  }
  if (normalized.rankings.length > 0) {
    queryClient.setQueryData(['fabric-rankings', '30d', 'all', ''], normalized.rankings, { updatedAt: now });
  }
  if (normalized.deadstock_rolls.length > 0) {
    queryClient.setQueryData(['deadstock-rolls'], normalized.deadstock_rolls, { updatedAt: now });
  }

  const heroImgs = [
    ...Object.values(normalized.lookbooks_bundle.productsMap).slice(0, 4).map((p) => p?.thumb),
    ...normalized.rankings.slice(0, 5).map((r) => r?.product?.thumb),
    ...normalized.trims.slice(0, 4).map((t) => t?.thumb),
  ];
  prefetchThumbBitmaps(heroImgs, 14);
}

function rebuildWarmItemsPool(catMap) {
  if (!catMap || typeof catMap !== 'object') return;
  const seen = new Set();
  const pool = [];
  Object.values(catMap).forEach((arr) => {
    (Array.isArray(arr) ? arr : []).forEach((raw) => {
      const it = sanitizeObjRecord(raw);
      const k = `${it.item_category || 'fabric'}::${String(it.article || '').toUpperCase()}`;
      if (it.article && !seen.has(k)) {
        seen.add(k);
        pool.push(it);
      }
    });
  });
  MEM_ALL_WARM_ITEMS = pool;
}

export function seedCatalogCacheIntoQueryClient(queryClient, rawCatMap) {
  if (!queryClient || !rawCatMap || typeof rawCatMap !== 'object') return;
  const cleanMap = {};
  const now = Date.now();
  const thumbPool = [];

  for (const key of ['ALL', 'fabric', 'collection', 'button', 'accessory', 'video']) {
    const rows = (Array.isArray(rawCatMap[key]) ? rawCatMap[key] : []).map(sanitizeObjRecord);
    if (rows.length === 0) continue;
    cleanMap[key] = rows;
    rows.slice(0, 6).forEach((r) => r?.thumb && thumbPool.push(r.thumb));

    const filters = { ...DEFAULT_CATALOG_FILTERS, itemType: key };
    queryClient.setQueryData(
      ['products', filters, 'default'],
      {
        pages: [{ data: rows, nextPage: rows.length >= CATALOG_PAGE_SIZE ? 1 : undefined }],
        pageParams: [0],
      },
      { updatedAt: now }
    );
  }

  MEM_CATALOG_MAP = cleanMap;
  rebuildWarmItemsPool(cleanMap);
  prefetchThumbBitmaps(thumbPool, 18);
}

export function getInstantCatalogPlaceholder(queryClient, filters, sortOrder = 'default') {
  const f = filters || DEFAULT_CATALOG_FILTERS;
  let pool = [...MEM_ALL_WARM_ITEMS];

  if (pool.length === 0 && queryClient) {
    const seen = new Set();
    queryClient
      .getQueryCache()
      .findAll({ queryKey: ['products'] })
      .forEach((q) => {
        (q.state.data?.pages || []).forEach((pg) => {
          (pg?.data || []).forEach((it) => {
            const k = `${it.item_category || 'fabric'}::${String(it.article || '').toUpperCase()}`;
            if (!seen.has(k)) {
              seen.add(k);
              pool.push(it);
            }
          });
        });
      });
  }

  if (pool.length === 0) return undefined;

  let list = pool.filter((it) => {
    const cat = String(it.item_category || 'fabric');
    const art = String(it.article || '').toUpperCase();
    const comp = String(it.comp || '').toLowerCase();
    const sub = String(it.sub_category || '').toLowerCase();
    const desc = String(it.description || '').toLowerCase();

    if (f.itemType === 'video') {
      if (!it.video_url) return false;
    } else if (f.itemType && f.itemType !== 'ALL') {
      if (cat !== f.itemType) return false;
    }

    if (f.subCat && f.subCat !== 'ALL') {
      const sc = f.subCat;
      if (f.itemType === 'button') {
        if (sc === 'Horn' && !(sub.includes('horn') || comp.includes('horn') || art.startsWith('MKH'))) return false;
        if (sc === 'Nut' && !(sub.includes('nut') || comp.includes('nut') || comp.includes('coconut'))) return false;
        if (sc === 'Wood' && !(sub.includes('wood') || comp.includes('wood') || art.startsWith('MKW'))) return false;
        if (sc === 'Urea' && !(sub.includes('urea') || comp.includes('urea') || art.startsWith('MKU'))) return false;
        if (sc === 'Shell' && !(sub.includes('shell') || comp.includes('shell') || art.startsWith('MKOP'))) return false;
        if (sc === 'Poly' && !(sub.includes('poly') || comp.includes('plastic') || art.startsWith('MKP'))) return false;
        if (sc === 'Metal' && !(sub.includes('metal') || comp.includes('metal') || art.startsWith('MKM'))) return false;
      } else if (f.itemType === 'accessory') {
        const sLow = sc.toLowerCase();
        if (!(sub.includes(sLow) || comp.includes(sLow) || desc.includes(sLow))) return false;
      } else if (f.itemType === 'collection') {
        if (!(sub.includes(sc.toLowerCase()) || art.startsWith(sc.toUpperCase()))) return false;
      }
    }

    if (f.category && f.category !== 'ALL') {
      if (!comp.includes(f.category.toLowerCase())) return false;
    }

    if (f.search && f.search.trim()) {
      const q = f.search.trim().toLowerCase();
      const hay = `${art} ${comp} ${sub} ${it.supplier || ''} ${it.brand || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  if (sortOrder === 'asc') {
    list = list.filter((x) => Number(x.price) > 0).sort((a, b) => Number(a.price) - Number(b.price));
  } else if (sortOrder === 'desc') {
    list = [...list].sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
  }

  if (list.length === 0) return undefined;
  return {
    pages: [{ data: list.slice(0, CATALOG_PAGE_SIZE), nextPage: undefined }],
    pageParams: [0],
  };
}

function slimHomeWithoutArticles(obj, depth = 0) {
  if (depth > 6 || obj == null) return obj;
  if (typeof obj === 'string') {
    return obj.startsWith('data:image/') && obj.length > 45000 ? '' : obj;
  }
  if (Array.isArray(obj)) {
    return obj.slice(0, 180).map((v) => slimHomeWithoutArticles(v, depth + 1));
  }
  if (typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (depth === 0 && k === 'articles') continue; // 아티클은 전용 키(ARTICLES_CACHE_KEY)에 표지 원본 그대로 별도 보관!
      out[k] = slimHomeWithoutArticles(v, depth + 1);
    }
    return out;
  }
  return obj;
}

// 앱 JS 로드 즉시 3개 전용 스냅샷 병렬 복원 (아티클 표지 최우선 복원)
const bootDiskReadPromise = Promise.all([
  AsyncStorage.getItem(ARTICLES_CACHE_KEY).then((r) => (r ? JSON.parse(r) : null)).catch(() => null),
  AsyncStorage.getItem(HOME_CACHE_KEY).then((r) => (r ? JSON.parse(r) : null)).catch(() => null),
  AsyncStorage.getItem(CATALOG_CACHE_KEY).then((r) => (r ? JSON.parse(r) : null)).catch(() => null),
]).then(([artRaw, homeRaw, catRaw]) => {
  if (Array.isArray(artRaw) && artRaw.length > 0) {
    MEM_ARTICLES_LIST = normalizeArticlesForFeed(artRaw);
    prefetchThumbBitmaps(
      MEM_ARTICLES_LIST.slice(0, 6).map((a) => a.images?.[0]),
      6
    );
  }
  if (homeRaw) {
    MEM_HOME_BOOTSTRAP = normalizeHomePayload({
      ...homeRaw,
      articles: MEM_ARTICLES_LIST || homeRaw.articles || [],
    });
  }
  if (catRaw) {
    MEM_CATALOG_MAP = catRaw;
    rebuildWarmItemsPool(catRaw);
  }
  return { articles: MEM_ARTICLES_LIST, home: MEM_HOME_BOOTSTRAP, cat: catRaw };
});

export async function fetchAndSeedHomeBootstrap(queryClient) {
  const { data, error } = await supabase.rpc('get_home_showcase_bootstrap', {
    p_period: '30d',
    p_metric: 'all',
  });
  if (error || !data) throw error || new Error('bootstrap_unavailable');

  const normalized = normalizeHomePayload(data);
  if (normalized) {
    seedHomeCacheIntoQueryClient(queryClient, normalized);
    if (normalized.articles?.length > 0) {
      saveArticlesToDiskSafe(normalized.articles);
    }
    AsyncStorage.setItem(HOME_CACHE_KEY, JSON.stringify(slimHomeWithoutArticles(data))).catch(() => {});
  }
  return normalized;
}

export async function fetchAndSeedCatalogBootstrap(queryClient) {
  const { data, error } = await supabase.rpc('get_catalog_bootstrap', {
    p_limit: CATALOG_PAGE_SIZE,
  });
  if (!error && data && typeof data === 'object') {
    seedCatalogCacheIntoQueryClient(queryClient, data);
    AsyncStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(slimHomeWithoutArticles(data))).catch(() => {});
    return data;
  }

  const warmTypes = ['ALL', 'fabric', 'collection', 'button', 'accessory', 'video'];
  const fallbackMap = {};
  await Promise.all(
    warmTypes.map(async (itemType) => {
      try {
        const pg = await fetchFastCatalogPage({ ...DEFAULT_CATALOG_FILTERS, itemType }, 'default', 0);
        if (pg?.data?.length) fallbackMap[itemType] = pg.data;
      } catch {}
    })
  );
  if (Object.keys(fallbackMap).length > 0) {
    seedCatalogCacheIntoQueryClient(queryClient, fallbackMap);
    AsyncStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(slimHomeWithoutArticles(fallbackMap))).catch(() => {});
  }
  return fallbackMap;
}

export async function fetchFastCatalogPage(filters, sortOrder = 'default', pageParam = 0, synonyms = {}) {
  const buildBaseQuery = (useMediaRank = true) => {
    let qb = supabase.from('products').select('*');
    const f = filters || DEFAULT_CATALOG_FILTERS;

    if (f.itemType === 'video') {
      qb = qb.not('video_url', 'is', null).neq('video_url', '');
    } else if (f.itemType && f.itemType !== 'ALL') {
      qb = qb.eq('item_category', f.itemType);
    }

    if (f.subCat && f.subCat !== 'ALL') {
      if (f.itemType === 'button') {
        const mapRule = {
          Horn: 'sub_category.ilike.%Horn%,comp.ilike.%Horn%,article.ilike.MKH%',
          Nut: 'sub_category.ilike.%Nut%,comp.ilike.%Nut%,comp.ilike.%Coconut%',
          Wood: 'sub_category.ilike.%Wood%,comp.ilike.%Wood%,article.ilike.MKW%',
          Urea: 'sub_category.ilike.%Urea%,comp.ilike.%Urea%,article.ilike.MKU%',
          Shell: 'sub_category.ilike.%Shell%,comp.ilike.%Shell%,article.ilike.MKOP%',
          Poly: 'sub_category.ilike.%Poly%,comp.ilike.%Plastic%,article.ilike.MKP%',
          Metal: 'sub_category.ilike.%Metal%,comp.ilike.%Metal%,article.ilike.MKM%',
        };
        if (mapRule[f.subCat]) qb = qb.or(mapRule[f.subCat]);
      } else if (f.itemType === 'accessory') {
        qb = qb.or(`sub_category.ilike.%${f.subCat}%,comp.ilike.%${f.subCat}%,description.ilike.%${f.subCat}%`);
      } else if (f.itemType === 'collection') {
        qb = qb.or(`sub_category.ilike.%${f.subCat}%,article.ilike.${f.subCat}%`);
      }
    }

    if (f.search && f.search.trim()) {
      const cleanTerm = f.search.trim();
      let keywords = [cleanTerm];
      for (const [key, eqs] of Object.entries(synonyms)) {
        if (cleanTerm.includes(key) || key.includes(cleanTerm)) keywords = [...keywords, ...eqs];
      }
      keywords = [...new Set(keywords)];
      qb = qb.or(
        keywords
          .map(
            (k) =>
              `article.ilike.%${k}%,comp.ilike.%${k}%,supplier.ilike.%${k}%,brand.ilike.%${k}%,sub_category.ilike.%${k}%`
          )
          .join(',')
      );
    }

    if (f.category && f.category !== 'ALL') qb = qb.ilike('comp', `%${f.category}%`);
    if (f.supplier) qb = qb.ilike('supplier', `%${f.supplier}%`);
    if (f.season) qb = qb.ilike('season', `%${f.season}%`);
    if (f.pattern) qb = qb.ilike('pattern', `%${f.pattern}%`);
    if (f.usage) qb = qb.ilike('usage', `%${f.usage}%`);
    if (f.stretch) qb = qb.ilike('stretch', `%${f.stretch}%`);
    if (f.eco) qb = qb.ilike('eco', `%${f.eco}%`);
    if (f.minPrice) qb = qb.gte('price', parseInt(String(f.minPrice).replace(/[^0-9]/g, ''), 10));
    if (f.maxPrice) qb = qb.lte('price', parseInt(String(f.maxPrice).replace(/[^0-9]/g, ''), 10));
    if (f.width) qb = qb.ilike('width', `%${f.width}%`);
    if (f.weight) qb = qb.ilike('weight', `%${f.weight}%`);

    if (sortOrder === 'asc') {
      qb = qb.gt('price', 0).order('price', { ascending: true });
    } else if (sortOrder === 'desc') {
      qb = qb.order('price', { ascending: false, nullsFirst: false });
    } else if (useMediaRank) {
      qb = qb.order('media_rank', { ascending: false }).order('article', { ascending: true });
    } else {
      qb = qb
        .order('video_url', { ascending: false, nullsFirst: false })
        .order('thumb', { ascending: false, nullsFirst: false });
    }
    return qb;
  };

  const from = pageParam * CATALOG_PAGE_SIZE;
  const to = from + CATALOG_PAGE_SIZE - 1;

  let { data, error } = await buildBaseQuery(true).range(from, to);
  if (error && String(error.message || '').includes('media_rank')) {
    const retry = await buildBaseQuery(false).range(from, to);
    data = retry.data;
    error = retry.error;
  }
  if (error) throw new Error(error.message);

  const cleanRows = (data || []).map(sanitizeObjRecord);
  return {
    data: cleanRows,
    nextPage: cleanRows.length === CATALOG_PAGE_SIZE ? pageParam + 1 : undefined,
  };
}

export async function fetchFastLoungePage(limit = 8, offset = 0) {
  const rpc = await supabase.rpc('get_fast_lounge_posts', { p_limit: limit, p_offset: offset });
  if (!rpc.error && Array.isArray(rpc.data)) {
    return rpc.data;
  }
  const { data, error } = await supabase
    .from('community_posts')
    .select('id, author_name, author_company, content, category, threads_handle, images, created_at, likes, comments')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw new Error(error.message);
  return data || [];
}

async function fetchFastLoungeFirstPage(queryClient) {
  try {
    const rows = await fetchFastLoungePage(8, 0);
    if (rows.length > 0 && queryClient && !queryClient.getQueryData(['posts', 'infinite'])) {
      queryClient.setQueryData(
        ['posts', 'infinite'],
        {
          pages: [{ rows, nextPage: rows.length === 8 ? 1 : undefined }],
          pageParams: [0],
        },
        { updatedAt: Date.now() }
      );
      AsyncStorage.setItem('@object_lounge_feed_v1', JSON.stringify(rows.slice(0, 8))).catch(() => {});
    }
  } catch {}
}

let bootStarted = false;

export default function FastBootManager() {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (MEM_ARTICLES_LIST) seedArticlesIntoQueryClient(queryClient, MEM_ARTICLES_LIST);
    if (MEM_HOME_BOOTSTRAP) seedHomeCacheIntoQueryClient(queryClient, MEM_HOME_BOOTSTRAP);
    if (MEM_CATALOG_MAP) seedCatalogCacheIntoQueryClient(queryClient, MEM_CATALOG_MAP);

    let idleTask = null;
    let catTimer = null;

    bootDiskReadPromise.then(({ articles, home, cat }) => {
      if (articles) seedArticlesIntoQueryClient(queryClient, articles);
      if (home) seedHomeCacheIntoQueryClient(queryClient, home);
      if (cat) seedCatalogCacheIntoQueryClient(queryClient, cat);

      if (!bootStarted) {
        bootStarted = true;
        // 아티클 캐시가 비어 있으면 최우선 단독 호출로 즉시 확보하고, 홈 통합 부트스트랩을 병행
        if (!articles || articles.length === 0) {
          fetchFastObjectLabArticles(queryClient).catch(() => {});
        }
        fetchAndSeedHomeBootstrap(queryClient).catch(() => {
          fetchFastObjectLabArticles(queryClient).catch(() => {});
        });

        idleTask = InteractionManager.runAfterInteractions(() => {
          catTimer = setTimeout(() => {
            fetchAndSeedCatalogBootstrap(queryClient)
              .catch(() => {})
              .finally(() => {
                setTimeout(() => fetchFastLoungeFirstPage(queryClient), 350);
              });
          }, 240);
        });
      }
    });

    return () => {
      if (catTimer) clearTimeout(catTimer);
      idleTask?.cancel?.();
    };
  }, [queryClient]);

  return null;
}
