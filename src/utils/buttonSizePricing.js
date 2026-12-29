export const DEFAULT_BUTTON_MM_OPTIONS = [
  '11.5mm',
  '12.5mm',
  '15mm',
  '18mm',
  '20mm',
  '23mm',
  '25mm',
];

export function stripButtonSizeFromMemo(rawMemo = '') {
  return String(rawMemo || '')
    .replace(/\[단추규격:[^\]]*\]\s*/g, '')
    .replace(/\[규격:\s*\d{1,2}(?:\.\d)?\s*mm[^\]]*\]\s*/gi, '')
    .replace(/^\[단추(?:규격)?[^\]]*$/g, '')
    .trim();
}

export function parseButtonSizeOptions(item, meta) {
  const rawOpts = item?.size_options ?? meta?.size_options;
  let arr = [];

  if (Array.isArray(rawOpts)) {
    arr = rawOpts;
  } else if (typeof rawOpts === 'string' && rawOpts.trim().startsWith('[')) {
    try {
      arr = JSON.parse(rawOpts);
    } catch {
      arr = [];
    }
  }

  if (arr.length === 0) {
    const specStr = String(item?.size_spec || meta?.size_spec || '');
    if (specStr.includes(':')) {
      specStr.split('|').forEach((pair) => {
        const [sz, pr] = pair.split(':');
        const mmMatch = String(sz || '').match(/(\d{1,2}(?:\.\d)?)/);
        const numP = parseInt(String(pr || '').replace(/[^0-9]/g, ''), 10);
        if (mmMatch) {
          arr.push({ size: `${mmMatch[1]}mm`, price: Number.isFinite(numP) ? numP : 0 });
        }
      });
    }
  }

  const map = new Map();
  arr.forEach((o) => {
    const rawLabel = String(o?.size || o?.label || o?.name || '').trim();
    const mmMatch = rawLabel.match(/(\d{1,2}(?:\.\d)?)/);
    if (!mmMatch) return;
    const sizeKey = `${mmMatch[1]}mm`;
    const priceVal = Number(String(o?.price ?? o?.unitPrice ?? 0).replace(/[^0-9.]/g, '')) || 0;
    const prev = map.get(sizeKey);
    if (!prev || (prev.price === 0 && priceVal > 0)) {
      map.set(sizeKey, {
        size: sizeKey,
        numMm: parseFloat(mmMatch[1]),
        price: Math.round(priceVal),
      });
    }
  });

  return Array.from(map.values()).sort((a, b) => a.numMm - b.numMm);
}

export function getButtonMmChoices(item, meta) {
  const parsed = parseButtonSizeOptions(item, meta);
  if (parsed.length > 0) {
    const prices = parsed.map((p) => p.price).filter((p) => p > 0);
    const hasVariedPrices = new Set(prices).size > 1;
    return { options: parsed, hasVariedPrices };
  }
  const basePrice = Number(item?.priceNum || item?.price || meta?.price || 0);
  return {
    options: DEFAULT_BUTTON_MM_OPTIONS.map((sz) => ({
      size: sz,
      numMm: parseFloat(sz),
      price: basePrice,
    })),
    hasVariedPrices: false,
  };
}

export function resolvePriceForButtonMm(mm, item, meta) {
  const parsed = parseButtonSizeOptions(item, meta);
  if (parsed.length > 0 && mm) {
    const targetNum = parseFloat(String(mm));
    const exact = parsed.find((o) => o.numMm === targetNum);
    if (exact && exact.price > 0) return exact.price;
    const firstPriced = parsed.find((o) => o.price > 0);
    if (firstPriced) return firstPriced.price;
  }
  return Number(item?.priceNum || item?.price || meta?.price || 0);
}

export function formatButtonCardPrice(item) {
  const parsed = parseButtonSizeOptions(item, null);
  const prices = parsed.map((o) => o.price).filter((p) => p > 0);
  if (prices.length > 0) {
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    return minP !== maxP
      ? `₩${minP.toLocaleString()}~ / PCS`
      : `₩${minP.toLocaleString()} / PCS`;
  }
  const base = Number(item?.price || item?.priceNum || 0);
  return base > 0 ? `₩${base.toLocaleString()} / PCS` : '단가 문의';
}
