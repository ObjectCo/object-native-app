import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchThumbnailFromURL } from '../utils';

const THUMB_CACHE_KEY = 'OT_THUMB_URL_CACHE_V1';
const LOUNGE_SNAPSHOT_KEY = 'OT_LOUNGE_SNAPSHOT_V1';

const memThumbs = new Map();
const inflightThumbs = new Map();
let isHydrated = false;
let persistTimer = null;

export async function hydrateThumbCache() {
  if (isHydrated) return;
  isHydrated = true;
  try {
    const raw = await AsyncStorage.getItem(THUMB_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    Object.entries(parsed || {}).forEach(([code, url]) => {
      if (typeof url === 'string' && url.startsWith('http')) {
        memThumbs.set(code, url);
      }
    });
  } catch (e) {}
}

function scheduleThumbPersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(async () => {
    persistTimer = null;
    try {
      const obj = {};
      let count = 0;
      for (const [k, v] of memThumbs.entries()) {
        if (v && v.startsWith('http')) {
          obj[k] = v;
          count += 1;
          if (count >= 450) break;
        }
      }
      await AsyncStorage.setItem(THUMB_CACHE_KEY, JSON.stringify(obj));
    } catch (e) {}
  }, 1500);
}

export function getCachedThumbSync(article) {
  const code = String(article || '').trim().toUpperCase();
  if (!code) return null;
  const val = memThumbs.get(code);
  return val && val.startsWith('http') ? val : null;
}

let activeJobs = 0;
const jobQueue = [];

async function runThrottled(task) {
  if (activeJobs >= 3) {
    await new Promise((resolve) => jobQueue.push(resolve));
  }
  activeJobs += 1;
  try {
    return await task();
  } finally {
    activeJobs -= 1;
    const next = jobQueue.shift();
    if (next) next();
  }
}

export async function fetchThumbCached(article) {
  await hydrateThumbCache();
  const code = String(article || '').trim().toUpperCase();
  if (!code) return null;

  if (memThumbs.has(code)) {
    const cached = memThumbs.get(code);
    return cached || null;
  }

  if (inflightThumbs.has(code)) {
    return inflightThumbs.get(code);
  }

  const promise = runThrottled(async () => {
    try {
      const url = `https://object-tex.com/shop/fabric/code/${encodeURIComponent(code)}`;
      const fetched = await fetchThumbnailFromURL(url);
      if (fetched && typeof fetched === 'string' && fetched.startsWith('http')) {
        memThumbs.set(code, fetched);
        scheduleThumbPersist();
        return fetched;
      }
      memThumbs.set(code, '');
      return null;
    } catch (e) {
      return null;
    } finally {
      inflightThumbs.delete(code);
    }
  });

  inflightThumbs.set(code, promise);
  return promise;
}

// 대용량 Base64 이미지를 제외한 경량 첫 페이지 스냅샷 저장 (Android 용량 한도 안전 보호)
export async function saveLoungeSnapshot(posts = []) {
  try {
    const slim = (posts || []).slice(0, 12).map((p) => {
      const safeImgs = Array.isArray(p.images)
        ? p.images.filter((img) => typeof img === 'string' && !img.startsWith('data:'))
        : [];
      return { ...p, images: safeImgs };
    });
    await AsyncStorage.setItem(LOUNGE_SNAPSHOT_KEY, JSON.stringify(slim));
  } catch (e) {}
}

export async function loadLoungeSnapshot() {
  try {
    const raw = await AsyncStorage.getItem(LOUNGE_SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}