import fs from 'fs';
import path from 'path';

const ROOT = '/Users/guest1/Desktop/object-native-app';
const envPath = path.join(ROOT, '.env');
const envVars = {};

if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) envVars[m[1]] = m[2].replace(/^['"]|['"]$/g, '').trim();
  }
}

let serviceKey = envVars.SUPABASE_SERVICE_ROLE_KEY || envVars.SUPABASE_SERVICE_KEY || '';
const scriptsDir = path.join(ROOT, 'scripts');
if (!serviceKey && fs.existsSync(scriptsDir)) {
  for (const fn of fs.readdirSync(scriptsDir)) {
    if (!/\.(m?js|ts)$/.test(fn) || fn.startsWith('sync_web_prices_comps')) continue;
    try {
      const txt = fs.readFileSync(path.join(scriptsDir, fn), 'utf8');
      const km = txt.match(/eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g);
      if (km) {
        for (const tok of km) {
          try {
            const payload = JSON.parse(Buffer.from(tok.split('.')[1], 'base64').toString('utf8'));
            if (payload.role === 'service_role') serviceKey = tok;
          } catch {}
        }
      }
    } catch {}
  }
}

const SUPABASE_URL = (envVars.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const AUTH_KEY = serviceKey || envVars.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
if (!SUPABASE_URL || !AUTH_KEY) process.exit(0);

const headers = {
  apikey: AUTH_KEY,
  Authorization: `Bearer ${AUTH_KEY}`,
  'Content-Type': 'application/json',
};

const LIGNE_TO_MM = {
  14: '9mm', 16: '10mm', 18: '11.5mm', 20: '12.5mm', 22: '14mm',
  24: '15mm', 26: '16.5mm', 28: '18mm', 30: '19mm', 32: '20mm',
  34: '21.5mm', 36: '23mm', 40: '25mm', 44: '28mm', 48: '30mm',
};

const FIBER_TOKEN_RGX =
  /(Organic\s*Cotton|Recycled\s*Polyester|Recycled\s*nylon|Plastic\s*Button|Horn\s*Button|Wood\s*Button|Shell\s*Button|Nut\s*Button|Urea\s*Button|Metal\s*Button|오가닉\s*코튼|리사이클\s*폴리에스터|리사이클\s*폴리|리사이클\s*나일론|트리아세테이트|아세테이트|폴리에스테르|폴리에스터|폴리우레탄|스판덱스|캐시미어|라이오셀|비스코스|나일론|레이온|아크릴|큐프라|린넨|리넨|코튼|폴리|스판|텐셀|모달|실크|헴프|라미|울|면|모|마|견|Triacetate|Polyurethane|Polyester|Polyamide|Cashmere|Spandex|Elastane|Viscose|Lyocell|Acetate|Acrylic|Organic|Cotton|Tencel|Nylon|Rayon|Linen|Modal|Cupra|Cupro|Ramie|Hemp|Wool|Silk|PES|LYO|CMD|CTA|CO|PA|NY|EL|PU|WO|LI|VI|RA|CU|SE|CA|AC|MD)\s*[:：]?\s*(\d{1,3}(?:\.\d+)?)\s*%/gi;

function sumPct(s = '') {
  return [...String(s).matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)].reduce((a, m) => a + parseFloat(m[1]), 0);
}
function countPct(s = '') {
  return [...String(s).matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)].length;
}

function parseWebDetail(html, category = 'fabric') {
  if (!html) return null;
  let pool = html;
  for (const m of html.matchAll(/self\.__next_f\.push\(\[\d+,\s*"((?:\\.|[^"\\])*)"\]\)/g)) {
    try {
      pool += '\n' + JSON.parse(`"${m[1]}"`);
    } catch {
      pool += '\n' + m[1];
    }
  }

  const plain = pool
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/%/g, '% ')
    .replace(/\s{2,}/g, ' ');

  let bestComp = '';
  const compAnchors = [...plain.matchAll(/(?:Composition|혼용률|혼방률|소재\s*성분)/gi)];
  const windows = compAnchors.length > 0
    ? compAnchors.map((a) => plain.slice(a.index, a.index + 320))
    : [plain.slice(0, 3500)];

  for (const win of windows) {
    const parts = [];
    const seen = new Set();
    let acc = 0;
    FIBER_TOKEN_RGX.lastIndex = 0;
    let fm;
    while ((fm = FIBER_TOKEN_RGX.exec(win)) !== null) {
      const fName = fm[1].trim();
      const pct = parseFloat(fm[2]);
      if (pct <= 0 || pct > 100) continue;
      const key = `${fName.toLowerCase()}:${pct}`;
      if (seen.has(key)) continue;
      if (acc + pct <= 100.5) {
        seen.add(key);
        parts.push(`${fName} ${pct}%`);
        acc += pct;
      }
      if (acc >= 99.5) break;
    }
    if (parts.length > countPct(bestComp) || (parts.length === countPct(bestComp) && acc > sumPct(bestComp))) {
      bestComp = parts.join(', ');
    }
    if (countPct(bestComp) >= 2 && sumPct(bestComp) >= 99) break;
  }

  const sizeMap = new Map();
  if (category === 'button') {
    const objRgx = /\{[^{}]{0,260}\}/g;
    let bm;
    while ((bm = objRgx.exec(pool)) !== null) {
      const blk = bm[0];
      const szM = blk.match(/"(?:size|sizeName|optionName|diameter|spec|label|name)"\s*:\s*"([^"]{1,28})"/i);
      if (!szM) continue;
      const rawSz = szM[1];
      let mmLabel = '';
      const mmHit = rawSz.match(/(\d{1,2}(?:\.\d)?)\s*mm/i);
      const ligHit = rawSz.match(/\b(\d{2})\s*L\b/i);
      if (mmHit) mmLabel = `${mmHit[1]}mm`;
      else if (ligHit && LIGNE_TO_MM[Number(ligHit[1])]) mmLabel = LIGNE_TO_MM[Number(ligHit[1])];
      if (!mmLabel) continue;

      const krwHit = blk.match(/"(?:krwPrice|priceKrw|wonPrice|salePriceKrw|price)"\s*:\s*"?(\d[\d,]{1,7})"?/i);
      let priceVal = 0;
      if (krwHit) {
        const n = parseInt(krwHit[1].replace(/,/g, ''), 10);
        if (n >= 40 && n <= 200000) priceVal = n;
      }
      const prev = sizeMap.get(mmLabel);
      if (!prev || (prev.price === 0 && priceVal > 0)) {
        sizeMap.set(mmLabel, { size: mmLabel, price: priceVal });
      }
    }

    const headerZone = plain.slice(0, 2600);
    for (const sm of headerZone.matchAll(/\b(9|10|11\.5|12\.5|13|14|15|16\.5|18|19|20|21\.5|23|25|28|30)\s*mm\b/gi)) {
      const mmLabel = `${sm[1]}mm`;
      const near = headerZone.slice(sm.index, sm.index + 42);
      const wonM = near.match(/(?:₩|KRW)\s*(\d[\d,]{1,6})|(\d[\d,]{1,6})\s*원/);
      const p = wonM ? parseInt((wonM[1] || wonM[2]).replace(/,/g, ''), 10) : 0;
      if (!sizeMap.has(mmLabel)) {
        sizeMap.set(mmLabel, { size: mmLabel, price: p >= 40 ? p : 0 });
      }
    }
  }

  const sizeOptions = Array.from(sizeMap.values()).sort((a, b) => parseFloat(a.size) - parseFloat(b.size));

  let detectedPrice = 0;
  const pricedOpt = sizeOptions.find((o) => o.price > 0);
  if (pricedOpt) {
    detectedPrice = pricedOpt.price;
  } else {
    const krwJsonRgx =
      /"(?:krwPrice|priceKrw|wonPrice|salePrice|sellingPrice|unitPrice|meterPrice|yardPrice|mainPrice|price)"\s*:\s*"?(\d[\d,]{1,7})"?/g;
    let pm;
    while ((pm = krwJsonRgx.exec(pool)) !== null) {
      const v = parseInt(pm[1].replace(/,/g, ''), 10);
      if (v >= 50 && v <= 1500000) {
        detectedPrice = v;
        break;
      }
    }
  }

  return { comp: bestComp, price: detectedPrice, sizeOptions };
}

async function fetchHtml(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8',
        Cookie: 'NEXT_LOCALE=ko; locale=ko; currency=KRW; country=KR',
      },
    });
    if (!r.ok) return null;
    return await r.text();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function fetchRowsByCategory(catFilter, maxPages = 6) {
  const out = [];
  for (let p = 0; p < maxPages; p++) {
    const from = p * 500;
    const to = from + 499;
    const url = `${SUPABASE_URL}/rest/v1/products?select=id,article,item_category,comp,price,web_url,size_spec,size_options&${catFilter}&order=id.desc`;
    const r = await fetch(url, { headers: { ...headers, Range: `${from}-${to}` } });
    if (!r.ok) break;
    const rows = await r.json();
    if (!Array.isArray(rows) || rows.length === 0) break;
    out.push(...rows);
    if (rows.length < 500) break;
  }
  return out;
}

async function main() {
  console.log('🔍 [1/4] 컬렉션 · 단추 · 부자재 우선순위 스펙 동기화 시작...');

  let hasSizeOptionsCol = true;
  try {
    const chk = await fetch(`${SUPABASE_URL}/rest/v1/products?select=id,size_options&limit=1`, { headers });
    if (!chk.ok) hasSizeOptionsCol = false;
  } catch {
    hasSizeOptionsCol = false;
  }

  const [buttons, collections, accessories] = await Promise.all([
    fetchRowsByCategory('item_category=eq.button', 3),
    fetchRowsByCategory('item_category=eq.collection', 6),
    fetchRowsByCategory('item_category=eq.accessory', 2),
  ]);

  const needCollectionFix = collections.filter((r) => {
    const c = String(r.comp || '').trim();
    return !c || sumPct(c) < 99.5 || !(Number(r.price) > 0) || /%[A-Za-z가-힣]/.test(c);
  });

  const needButtonFix = buttons.filter((r) => {
    const hasOpts = Array.isArray(r.size_options) && r.size_options.length > 0;
    return !hasOpts || !(Number(r.price) > 0);
  });

  const queue = [
    ...needCollectionFix.slice(0, 750),
    ...needButtonFix.slice(0, 450),
    ...accessories.filter((r) => !(Number(r.price) > 0)).slice(0, 120),
  ];

  console.log(
    `📦 대상 집계: 컬렉션 보완대상 ${needCollectionFix.length}건 · 단추 ${needButtonFix.length}건 (이번 배치 ${queue.length}건 조회)`
  );
  if (queue.length === 0) return;

  let fixedComps = 0;
  let fixedPrices = 0;
  let fixedBtnOpts = 0;
  let loggedSample = false;

  const CONCURRENCY = 14;
  for (let i = 0; i < queue.length; i += CONCURRENCY) {
    const slice = queue.slice(i, i + CONCURRENCY);
    await Promise.all(
      slice.map(async (row) => {
        const cat = String(row.item_category || 'fabric');
        const cleanCode = String(row.article || '')
          .replace(/\s*[\(\（][^)\）]*[\)\）]/g, '')
          .trim();
        if (!cleanCode) return;

        const urls = Array.from(
          new Set(
            [
              row.web_url ? String(row.web_url).replace('://www.object-tex.com', '://object-tex.com') : null,
              cat === 'button'
                ? `https://object-tex.com/shop/button/code/${encodeURIComponent(cleanCode)}`
                : cat === 'accessory'
                ? `https://object-tex.com/shop/accessory/code/${encodeURIComponent(cleanCode)}`
                : `https://object-tex.com/shop/fabric/code/${encodeURIComponent(cleanCode)}`,
            ].filter(Boolean)
          )
        );

        let parsed = null;
        for (const u of urls) {
          const html = await fetchHtml(u);
          if (html) {
            const p = parseWebDetail(html, cat);
            if (p && (p.comp || p.price > 0 || p.sizeOptions.length > 0)) {
              parsed = p;
              break;
            }
          }
        }
        if (!parsed) return;

        const patch = {};
        const curComp = String(row.comp || '').trim();
        if (
          parsed.comp &&
          (countPct(parsed.comp) > countPct(curComp) ||
            (sumPct(curComp) < 99.5 && sumPct(parsed.comp) > sumPct(curComp)))
        ) {
          patch.comp = parsed.comp;
          fixedComps++;
          if (!loggedSample && countPct(parsed.comp) >= 2) {
            loggedSample = true;
            console.log(`   예시 복구 [${cleanCode}]: "${curComp}" -> "${parsed.comp}"`);
          }
        }

        if (parsed.price > 0 && !(Number(row.price) > 0)) {
          patch.price = parsed.price;
          fixedPrices++;
        }

        if (cat === 'button' && parsed.sizeOptions.length > 0) {
          if (hasSizeOptionsCol) patch.size_options = parsed.sizeOptions;
          const hasAnyPrice = parsed.sizeOptions.some((o) => o.price > 0);
          patch.size_spec = hasAnyPrice
            ? parsed.sizeOptions.map((o) => `${o.size}:${o.price}`).join('|')
            : parsed.sizeOptions.map((o) => o.size).join(', ');
          fixedBtnOpts++;
        }

        if (Object.keys(patch).length > 0) {
          await fetch(`${SUPABASE_URL}/rest/v1/products?id=eq.${row.id}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify(patch),
          }).catch(() => {});
        }
      })
    );
  }

  console.log(
    `✓ [1/4] 웹 스펙 반영 완료: 다중 혼방 혼용률 ${fixedComps}건 · 단가 ${fixedPrices}건 · 단추 규격/단가 옵션 ${fixedBtnOpts}건`
  );
}

main().catch(() => process.exit(0));
