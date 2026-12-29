const CACHE_TTL_MS = 1000 * 60 * 10;
let catalogCache = null;
let catalogLoadedAt = 0;
let catalogInflight = null;

const STOPWORDS = new Set([
  'WIDTH', 'WEIGHT', 'COMP', 'COMPOSITION', 'CONTENT', 'SPEC', 'QUALITY',
  'COTTON', 'POLYESTER', 'NYLON', 'POLYAMIDE', 'RAYON', 'VISCOSE', 'WOOL',
  'LINEN', 'SILK', 'ACRYLIC', 'SPANDEX', 'POLYURETHANE', 'ELASTANE',
  'TENCEL', 'LYOCELL', 'MODAL', 'CUPRA', 'CUPRO', 'ACETATE', 'TRIACETATE',
  'CASHMERE', 'RAMIE', 'HEMP', 'ORGANIC', 'RECYCLED', 'BUTTON', 'HORN',
  'COLOR', 'COL', 'COLORS', 'COLOUR', 'SHADE', 'LOT', 'DYE', 'PATTERN',
  'ARTICLE', 'ART', 'ITEM', 'CODE', 'STYLE', 'SWATCH', 'SAMPLE', 'MAIN',
  'FABRIC', 'TEXTILE', 'PRICE', 'STOCK', 'TOTAL', 'ORDER', 'CHECK',
  'OBJECT', 'OBJECTTEX', 'MADE', 'KOREA', 'JAPAN', 'CHINA', 'ITALY',
  'FRANCE', 'TURKEY', 'INDIA', 'ORIGIN', 'SUPPLIER', 'BRAND', 'KRW', 'USD',
  'VAT', 'MOQ', 'PCS', 'YDS', 'YARD', 'METER', 'ROLL', 'BLACK', 'WHITE',
  'IVORY', 'BEIGE', 'NAVY', 'GRAY', 'GREY', 'BROWN', 'KHAKI', 'NONE', 'NULL',
]);

const OCR_SWAPS = {
  '0': ['O'], 'O': ['0'], '1': ['I', 'L'], 'I': ['1'], 'L': ['1'],
  '5': ['S'], 'S': ['5'], '8': ['B'], 'B': ['8'], '2': ['Z'], 'Z': ['2'],
};

export function normalizeObjScanCode(raw = '') {
  let s = String(raw ?? '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) {
    const u = s.split('?')[0].split('#')[0].replace(/\/$/, '');
    s = u.split('/').pop() || s;
    try { s = decodeURIComponent(s); } catch {}
  }
  s = s.replace(/^\d+-(?=OBJ)/i, '').trim();
  if (/^OBJ/i.test(s)) {
    s = s.replace(/\s*[\(\（][^)\）]*[\)\）]/g, '').replace(/\s{2,}/g, ' ').trim();
  }
  return s;
}

export function cleanCandidateToken(raw = '') {
  let s = normalizeObjScanCode(raw);
  if (!s) return '';
  return s
    .replace(/^(?:ART(?:ICLE)?|ITEM|CODE|STYLE|NO|품번)\s*[.:#-]?\s*/i, '')
    .replace(/^[#*"'([\s]+|[*"'\])\s,;]+$/g, '')
    .trim();
}

const toSkel = (c = '') => String(c).toUpperCase().replace(/[-_./\s]/g, '');

export function parseColorChipRange(token = '') {
  const m = String(token || '').trim().toUpperCase().match(/^([A-Z]{0,4})#?(\d{3,5})\s*[-~]\s*#?(\d{3,5})$/);
  if (!m || m[2].length !== m[3].length) return null;
  const n1 = parseInt(m[2], 10);
  const n2 = parseInt(m[3], 10);
  return n2 > n1 && n2 - n1 <= 80 ? { prefix: m[1], start: n1, end: n2 } : null;
}

export function isSpecOrNoiseToken(token = '') {
  const s = String(token || '').trim();
  if (!s || s.length < 3 || s.length > 32) return true;
  const up = s.toUpperCase();
  if (STOPWORDS.has(up) || /^[가-힣\s]+$/.test(up) || /^\d{1,6}$/.test(up)) return true;
  if (/^(?:19|20)\d{2}(?:[-./]\d{1,2})?$/.test(up)) return true;
  if (/^(?:2[0-9])?\s*(?:SS|FW|AW|S\/S|F\/W)$/i.test(up)) return true;
  if (/^0\d{1,2}-\d{3,4}-\d{4}$/.test(up)) return true;
  if (/^\d+(?:\.\d+)?\s*(?:CM|MM|INCH|IN|G|GSM|OZ|YD|YDS|M|PCS|%)S?$/i.test(up)) return true;
  if (/^\d{2,3}\s*\/\s*\d{2,3}(?:["”]|IN|CM)?$/i.test(up)) return true;
  if (/^\d+(?:\.\d+)?\s*G\s*\/\s*(?:M2|M²|㎡|YD|Y)$/i.test(up)) return true;
  const blend = up.match(/^([CPNWLRSVA])\s*-?\s*(\d{1,3})%?$/);
  if (blend && Number(blend[2]) > 0 && Number(blend[2]) <= 100) return true;
  return false;
}

export function mapDeadstockRowToProduct(r) {
  if (!r || typeof r !== 'object') return null;
  const code = normalizeObjScanCode(r.obj_code || r.article_number || r.article || '');
  if (!code) return null;
  return {
    id: r.id ? `spot-${r.id}` : code,
    article: code,
    supplier: r.supplier || 'OBJECT',
    brand: r.brand || 'OBJECT',
    comp: r.comp || (r.stock_m ? `쇼룸 스팟 · 잔여 ${r.stock_m}M` : '쇼룸 스팟 원단'),
    width: r.width || null,
    weight: r.weight || null,
    price: Number(r.price_krw || r.price || 0) || 0,
    currency: 'KRW',
    unit: 'M',
    stock: Number(r.stock_m || r.stock || 0) || 0,
    thumb: r.thumb || r.image_url || null,
    detail_images: r.detail_images || (r.thumb ? [r.thumb] : []),
    item_category: 'fabric',
    _isSpotArchive: true,
    spot_roll_id: r.id || undefined,
  };
}

export async function loadFullCatalogIndex(rawFrom) {
  if (!rawFrom) return null;
  if (catalogCache && Date.now() - catalogLoadedAt < CACHE_TTL_MS) return catalogCache;
  if (catalogInflight) return catalogInflight;

  catalogInflight = (async () => {
    const exactMap = new Map();
    const skeletonSetMap = new Map();
    const reg = (rec) => {
      if (!rec?.article) return;
      const art = normalizeObjScanCode(rec.article);
      if (!art) return;
      const up = art.toUpperCase();
      const prev = exactMap.get(up);
      if (!prev || (!prev.thumb && rec.thumb) || (!prev.price && rec.price)) {
        exactMap.set(up, { ...rec, article: art });
      }
      const sk = toSkel(up);
      if (sk.length >= 3) {
        if (!skeletonSetMap.has(sk)) skeletonSetMap.set(sk, new Set());
        skeletonSetMap.get(sk).add(up);
      }
    };
    try {
      for (let p = 0; p < 25; p++) {
        const { data, error } = await rawFrom('products')
          .select('id, article, supplier, brand, comp, width, weight, price, currency, unit, thumb, video_url, item_category, sub_category, size_spec, size_options')
          .range(p * 1000, p * 1000 + 999);
        if (error || !Array.isArray(data) || !data.length) break;
        data.forEach(reg);
        if (data.length < 1000) break;
      }
    } catch {}
    try {
      const { data: spots } = await rawFrom('deadstock_rolls').select('*').limit(2000);
      (spots || []).forEach((r) => {
        const m = mapDeadstockRowToProduct(r);
        if (m) reg(m);
        if (r.article_number && r.obj_code && r.article_number !== r.obj_code) {
          const alt = mapDeadstockRowToProduct({ ...r, obj_code: r.article_number });
          if (alt) reg(alt);
        }
      });
    } catch {}
    if (exactMap.size > 0) {
      catalogCache = { exactMap, skeletonSetMap };
      catalogLoadedAt = Date.now();
    }
    catalogInflight = null;
    return catalogCache;
  })();
  return catalogInflight;
}

export function resolveTokenWithIndex(rawToken, index, { allowOcr1Char = true } = {}) {
  const cleaned = cleanCandidateToken(rawToken);
  if (!cleaned || !index) return null;
  const up = cleaned.toUpperCase();
  if (index.exactMap.has(up)) return index.exactMap.get(up);
  if (parseColorChipRange(up) || isSpecOrNoiseToken(up)) return null;

  const sk = toSkel(up);
  const mixed = /[A-Z]/.test(sk) && /\d/.test(sk);
  if (sk.length >= 4 && (mixed || /^\d{2}-\d{3,5}$/.test(up))) {
    const hits = index.skeletonSetMap.get(sk);
    if (hits && hits.size === 1) return index.exactMap.get(Array.from(hits)[0]) || null;
  }
  if (allowOcr1Char && sk.length >= 5 && mixed) {
    const found = new Set();
    for (let i = 0; i < sk.length; i++) {
      for (const alt of OCR_SWAPS[sk[i]] || []) {
        const hits = index.skeletonSetMap.get(sk.slice(0, i) + alt + sk.slice(i + 1));
        if (hits) hits.forEach((k) => found.add(k));
      }
    }
    if (found.size === 1) return index.exactMap.get(Array.from(found)[0]) || null;
  }
  return null;
}

export async function refineCameraScannedCodes(rawItems, rawFrom) {
  if (!Array.isArray(rawItems) || !rawItems.length) return [];
  const index = rawFrom ? await loadFullCatalogIndex(rawFrom) : null;
  const rejectedRanges = [];
  const cardPrefixes = new Set();
  const dbPrefixes = new Set();

  const entries = rawItems.map((entry) => {
    const isObj = entry && typeof entry === 'object';
    const rawStr = isObj ? String(entry.article ?? entry.code ?? entry.article_number ?? '') : String(entry ?? '');
    const cleaned = cleanCandidateToken(rawStr);
    const rangeInfo = parseColorChipRange(cleaned);
    if (rangeInfo && !(index && index.exactMap.has(cleaned.toUpperCase()))) {
      rejectedRanges.push(rangeInfo);
      if (rangeInfo.prefix) cardPrefixes.add(rangeInfo.prefix);
    }
    const dbRecord = index ? resolveTokenWithIndex(cleaned, index, { allowOcr1Char: true }) : null;
    if (dbRecord) {
      const pfx = dbRecord.article.toUpperCase().match(/^([A-Z]{2,4})/)?.[1];
      if (pfx) dbPrefixes.add(pfx);
    }
    return { isObj, entry, cleaned, rangeInfo, dbRecord };
  });

  const out = [];
  const seen = new Set();
  for (const { isObj, entry, cleaned, rangeInfo, dbRecord } of entries) {
    if (!cleaned) continue;
    if (dbRecord) {
      const k = dbRecord.article.toUpperCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(isObj ? {
        ...entry,
        article: dbRecord.article,
        code: entry.code !== undefined ? dbRecord.article : undefined,
        supplier: dbRecord.supplier || entry.supplier,
        brand: dbRecord.brand || entry.brand,
        comp: dbRecord.comp || entry.comp,
        price: dbRecord.price ?? entry.price,
        thumb: dbRecord.thumb || entry.thumb,
        isUnregistered: false,
      } : dbRecord.article);
      continue;
    }
    const up = cleaned.toUpperCase();
    if (rangeInfo || isSpecOrNoiseToken(up) || up.length < 4) continue;
    if (!/[A-Z]/.test(up) || !/\d/.test(up)) continue;
    const sub = up.match(/^([A-Z]{1,4})[-_]?(\d{3,4})$/);
    if (sub) {
      const [, pfx, numStr] = sub;
      const n = parseInt(numStr, 10);
      if (rejectedRanges.some((rg) => (!rg.prefix || rg.prefix === pfx) && n >= rg.start && n <= rg.end)) continue;
      if (dbPrefixes.has(pfx) || cardPrefixes.has(pfx)) continue;
    }
    if (seen.has(up)) continue;
    seen.add(up);
    out.push(isObj ? { ...entry, article: cleaned } : cleaned);
  }
  return out;
}
