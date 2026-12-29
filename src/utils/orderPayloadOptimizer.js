import { normalizeObjScanCode } from './articleValidator';

function cleanTxt(v, max = 300) {
  if (v === null || v === undefined) return undefined;
  const s = String(v).trim();
  if (!s || s.startsWith('data:image/')) return undefined;
  return s.length > max ? s.slice(0, max) : s;
}

export function slimSingleOrderItem(raw, idx = 0) {
  if (!raw || typeof raw !== 'object') return raw;
  const out = {
    cartId: cleanTxt(raw.cartId, 80) || `item-${idx}-${Date.now()}`,
    article: normalizeObjScanCode(raw.article || raw.obj_code || raw.article_number || ''),
    orderType: cleanTxt(raw.orderType, 30) || '스와치',
    unit: cleanTxt(raw.unit, 20) || 'M',
    estYards: Math.max(1, Number(raw.estYards || raw.qty || 1) || 1),
    priceNum: Number(raw.priceNum ?? raw.price ?? 0) || 0,
    currency: cleanTxt(raw.currency, 12) || 'KRW',
  };
  if (raw.id !== undefined && raw.id !== null && String(raw.id).length <= 80) out.id = raw.id;
  for (const [k, len] of [
    ['supplier', 120], ['brand', 120], ['comp', 300], ['width', 80], ['weight', 80],
    ['selectedSize', 40], ['item_category', 40], ['sub_category', 100], ['project', 100],
    ['itemMemo', 500], ['orderMemo', 500], ['inquiries', 240],
  ]) {
    const v = cleanTxt(raw[k], len);
    if (v !== undefined) out[k] = v;
  }
  if (Number(raw.price) > 0) out.price = Number(raw.price);
  for (const f of ['isUnregistered', '_isSpotArchive', 'inqPrice', 'inqStock', 'inqRestock', 'inqMoq']) {
    if (raw[f]) out[f] = true;
  }
  if (raw.spot_roll_id) out.spot_roll_id = raw.spot_roll_id;
  if (raw.deadstock_id) out.deadstock_id = raw.deadstock_id;
  if (typeof raw.thumb === 'string' && /^https?:\/\//i.test(raw.thumb.trim()) && raw.thumb.trim().length <= 1024) {
    out.thumb = raw.thumb.trim();
  }
  return out;
}

export function slimOrderItemsForSubmit(items) {
  let arr = items;
  if (typeof arr === 'string') {
    try { arr = JSON.parse(arr); } catch { return items; }
  }
  return Array.isArray(arr) ? arr.map((it, i) => slimSingleOrderItem(it, i)) : items;
}

export function slimCartItemsForCloudSync(items) {
  if (!Array.isArray(items)) return items;
  return items.map((it) => {
    if (!it || typeof it !== 'object') return it;
    const c = { ...it };
    for (const k of ['detail_images', 'base64', 'imageBase64', 'photoBase64', 'raw_html']) delete c[k];
    if (typeof c.labelPhoto === 'string' && c.labelPhoto.startsWith('data:image/')) delete c.labelPhoto;
    if (typeof c.thumb === 'string' && c.thumb.startsWith('data:image/')) delete c.thumb;
    for (const k of Object.keys(c)) {
      if (typeof c[k] === 'string' && c[k].length > 2048) delete c[k];
    }
    return c;
  });
}
