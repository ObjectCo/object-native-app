import { supabase } from '../../supabase';

const recentLoggedMap = new Map();
const DEDUPE_MS = 1000 * 60 * 10;

const BLOCKED_ARTICLE_REGEX =
  /(^WWW|HTTP|HTTPS|LOCALHOST|SUPABASE|OBJECT[-_]?TEX|TAKISADA|COSMO[-_]?TEX|COSMOTEX|NAGOYA|OSAKA|TOKYO|STYLEM|SUNWELL|SHIBAYA|SECTION|_SEC\d*$|UNDEFINED|NULL|\.(COM|CO|KR|JP|NET|ORG|IO|SHOP|BIZ|INFO|CN|HK|HTML?|PHP)\b)/i;

export function isValidFabricArticle(raw) {
  const v = String(raw || '').trim().toUpperCase();
  if (v.length < 3 || v.length > 20) return false;
  if (!/\d/.test(v)) return false;
  if (/[\s./\\:?#&=@가-힣ㄱ-ㅎㅏ-ㅣ]/.test(v)) return false;
  if (!/^[A-Z0-9][A-Z0-9_-]*[A-Z0-9]$/.test(v)) return false;
  if (/^[A-Z]{6,}_/.test(v)) return false;
  if (BLOCKED_ARTICLE_REGEX.test(v)) return false;
  return true;
}

export function recordFabricScan(article, source = 'qr_single') {
  try {
    const clean = String(article || '').trim().toUpperCase();
    if (!isValidFabricArticle(clean)) return;

    const key = `${source}:${clean}`;
    const now = Date.now();
    const last = recentLoggedMap.get(key) || 0;
    if (now - last < DEDUPE_MS) return;

    recentLoggedMap.set(key, now);
    supabase.rpc('log_fabric_scan', { p_article: clean, p_source: source }).catch(() => {});
  } catch (e) {}
}

export function recordFabricScanBatch(articles = [], source = 'photo_batch') {
  if (!Array.isArray(articles)) return;
  const unique = Array.from(new Set(articles.filter(Boolean)));
  unique.forEach((art) => recordFabricScan(art, source));
}