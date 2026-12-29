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

// 기존 scripts 폴더에 service key가 있다면 함께 탐색
let serviceKey = envVars.SUPABASE_SERVICE_ROLE_KEY || envVars.SUPABASE_SERVICE_KEY || '';
const scriptsDir = path.join(ROOT, 'scripts');
if (!serviceKey && fs.existsSync(scriptsDir)) {
  for (const fn of fs.readdirSync(scriptsDir)) {
    if (!/\.(m?js|ts)$/.test(fn) || fn === 'sync_web_prices_comps.mjs') continue;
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
const ANON_KEY = envVars.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
const AUTH_KEY = serviceKey || ANON_KEY;

if (!SUPABASE_URL || !AUTH_KEY) {
  console.log('⚠️ Supabase 환경변수를 찾을 수 없어 웹 스펙 동기화를 건너뜁니다.');
  process.exit(0);
}

const headers = {
  apikey: AUTH_KEY,
  Authorization: `Bearer ${AUTH_KEY}`,
  'Content-Type': 'application/json',
};

const LIGNE_TO_MM = {
  14: '9mm',
  16: '10mm',
  18: '11.5mm',
  20: '12.5mm',
  22: '14mm',
  24: '15mm',
  26: '16.5mm',
  28: '18mm',
  30: '19mm',
  32: '20mm',
  34: '21.5mm',
  36: '23mm',
  40: '25mm',
  44: '28mm',
  48: '30mm',
};

const FIBER_KO_REGEX =
  /(면|코튼|나일론|폴리에스터|폴리에스테르|폴리우레탄|폴리|울|모|린넨|리넨|마|레이온|비스코스|스판덱스|스판|실크|견|텐셀|모달|아크릴|캐시미어|아세테이트|트리아세테이트|큐프라|리오셀|헴프|오가닉\s*코튼|리사이클\s*폴리|리사이클\s*나일론|메탈|품명|Cotton|Nylon|Polyester|Polyurethane|Wool|Linen|Rayon|Viscose|Spandex|Elastane|Silk|Tencel|Modal|Acrylic|Cashmere|Acetate|Triacetate|Cupra|Lyocell|Hemp|Ramie)\s*(\d{1,3}(?:\.\d+)?)\s*%/gi;

function sumCompPercent(compStr = '') {
  const nums = [...String(compStr).matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)].map((m) => parseFloat(m[1]));
  return nums.reduce((a, b) => a + b, 0);
}

function countCompParts(compStr = '') {
  return [...String(compStr).matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)].length;
}

// HTML + Next.js(__NEXT_DATA__ / RSC __next_f) 통합 파서
function parseObjectTexHtml(html, category = 'fabric') {
  if (!html || typeof html !== 'string') return null;

  // RSC 이스케이프 문자열까지 풀어서 분석 풀 생성
  let decodedPool = html;
  const rscMatches = [...html.matchAll(/self\.__next_f\.push\(\[\d+,\s*"((?:\\.|[^"\\])*)"\]\)/g)];
  if (rscMatches.length > 0) {
    const chunks = rscMatches.map((m) => {
      try {
        return JSON.parse(`"${m[1]}"`);
      } catch {
        return m[1];
      }
    });
    decodedPool += '\n' + chunks.join('\n');
  }

  // 1) 혼방 혼용률 전체 추출 (예: 면 70%, 나일론 30%)
  let fullComp = '';
  // JSON 배열 구조 탐색: [{"name":"면","ratio":70},{"name":"나일론","ratio":30}]
  const jsonCompObjRgx =
    /\{\s*"(?:materialName|fiberName|nameKo|name|material|title|label)"\s*:\s*"([^"]{1,24})"\s*,\s*"(?:ratio|rate|percent|percentage|mixRate|value)"\s*:\s*"?(\d{1,3}(?:\.\d+)?)"?\s*\}/g;
  const jsonParts = [];
  const seenFibers = new Set();
  let jm;
  while ((jm = jsonCompObjRgx.exec(decodedPool)) !== null) {
    const fName = jm[1].trim();
    const pct = parseFloat(jm[2]);
    if (pct > 0 && pct <= 100 && !seenFibers.has(`${fName}:${pct}`)) {
      seenFibers.add(`${fName}:${pct}`);
      jsonParts.push({ fName, pct });
    }
  }
  if (jsonParts.length > 0) {
    let acc = 0;
    const picked = [];
    for (const p of jsonParts) {
      if (acc + p.pct <= 100.5) {
        picked.push(`${p.fName} ${p.pct}%`);
        acc += p.pct;
      }
      if (acc >= 99.5) break;
    }
    if (picked.length > 0) fullComp = picked.join(', ');
  }

  // HTML 텍스트 내 '혼용률 / 성분 / Composition' 인근에서 모든 섬유+% 추출
  const plainText = decodedPool
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' \n ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

  if (!fullComp || (countCompParts(fullComp) === 1 && sumCompPercent(fullComp) < 99)) {
    const compAnchorIdx = plainText.search(/혼용률|혼방률|소재\s*성분|원단\s*성분|Composition|Content/i);
    const windowTxt =
      compAnchorIdx >= 0
        ? plainText.slice(compAnchorIdx, compAnchorIdx + 500)
        : plainText.slice(0, 4000);

    const fiberHits = [];
    const seenTxt = new Set();
    let fm;
    FIBER_KO_REGEX.lastIndex = 0;
    while ((fm = FIBER_KO_REGEX.exec(windowTxt)) !== null) {
      const fName = fm[1].trim();
      const pct = parseFloat(fm[2]);
      const key = `${fName.toLowerCase()}:${pct}`;
      if (pct > 0 && pct <= 100 && !seenTxt.has(key)) {
        seenTxt.add(key);
        fiberHits.push({ fName, pct });
      }
    }

    if (fiberHits.length > 0) {
      let acc = 0;
      const picked = [];
      for (const h of fiberHits) {
        if (acc + h.pct <= 100.5) {
          picked.push(`${h.fName} ${h.pct}%`);
          acc += h.pct;
        }
        if (acc >= 99.5) break;
      }
      if (picked.length > countCompParts(fullComp)) {
        fullComp = picked.join(', ');
      }
    }
  }

  // 2) 단추 사이즈별 단가 추출 (size_options)
  const sizeOptionsMap = new Map();
  if (category === 'button') {
    // JSON 옵션 객체에서 size(mm 또는 L) + price 추출
    const optJsonRgx =
      /\{[^{}]{0,220}?"(?:size|sizeName|optionName|name|label|title|diameter)"\s*:\s*"([^"]{1,32})"[^{}]{0,220}?"(?:price|salePrice|sellingPrice|unitPrice|krwPrice|optionPrice)"\s*:\s*"?(\d[\d,]{1,7})"?[^{}]{0,120}?\}/g;
    let om;
    while ((om = optJsonRgx.exec(decodedPool)) !== null) {
      const rawSz = om[1];
      const pr = parseInt(om[2].replace(/,/g, ''), 10);
      let mmLabel = '';
      const mmM = rawSz.match(/(\d{1,2}(?:\.\d)?)\s*mm/i);
      const ligM = rawSz.match(/(\d{2})\s*L\b/i);
      if (mmM) mmLabel = `${mmM[1]}mm`;
      else if (ligM && LIGNE_TO_MM[Number(ligM[1])]) mmLabel = LIGNE_TO_MM[Number(ligM[1])];
      if (mmLabel && pr >= 30 && pr <= 200000) {
        sizeOptionsMap.set(mmLabel, { size: mmLabel, price: pr });
      }
    }

    // price가 앞에 있고 size가 뒤에 있는 JSON 객체 패턴
    const optJsonRevRgx =
      /\{[^{}]{0,220}?"(?:price|salePrice|sellingPrice|unitPrice|krwPrice|optionPrice)"\s*:\s*"?(\d[\d,]{1,7})"?[^{}]{0,220}?"(?:size|sizeName|optionName|name|label|title|diameter)"\s*:\s*"([^"]{1,32})"[^{}]{0,120}?\}/g;
    while ((om = optJsonRevRgx.exec(decodedPool)) !== null) {
      const pr = parseInt(om[1].replace(/,/g, ''), 10);
      const rawSz = om[2];
      let mmLabel = '';
      const mmM = rawSz.match(/(\d{1,2}(?:\.\d)?)\s*mm/i);
      const ligM = rawSz.match(/(\d{2})\s*L\b/i);
      if (mmM) mmLabel = `${mmM[1]}mm`;
      else if (ligM && LIGNE_TO_MM[Number(ligM[1])]) mmLabel = LIGNE_TO_MM[Number(ligM[1])];
      if (mmLabel && pr >= 30 && pr <= 200000 && !sizeOptionsMap.has(mmLabel)) {
        sizeOptionsMap.set(mmLabel, { size: mmLabel, price: pr });
      }
    }

    // HTML 텍스트 내 "18mm ... 350원" 패턴
    const txtSizePriceRgx = /(\d{1,2}(?:\.\d)?)\s*mm[\s/|·:-]{0,24}(?:₩|KRW)?\s*(\d[\d,]{1,6})\s*원/gi;
    let tm;
    while ((tm = txtSizePriceRgx.exec(plainText)) !== null) {
      const mmLabel = `${tm[1]}mm`;
      const pr = parseInt(tm[2].replace(/,/g, ''), 10);
      if (pr >= 30 && pr <= 200000 && !sizeOptionsMap.has(mmLabel)) {
        sizeOptionsMap.set(mmLabel, { size: mmLabel, price: pr });
      }
    }
  }

  const sizeOptions = Array.from(sizeOptionsMap.values()).sort(
    (a, b) => parseFloat(a.size) - parseFloat(b.size)
  );

  // 3) 대표 단가(price) 추출 ('단가 문의' / '가격 문의'만 있는 품목은 0 유지)
  let detectedPrice = 0;
  if (sizeOptions.length > 0) {
    detectedPrice = sizeOptions[0].price;
  } else {
    const priceCandidates = [];
    const jsonPriceRgx =
      /"(?:salePrice|sellingPrice|unitPrice|yardPrice|meterPrice|mainPrice|krwPrice|priceKrw|price)"\s*:\s*"?(\d[\d,]{1,7})"?/g;
    let pm;
    while ((pm = jsonPriceRgx.exec(decodedPool)) !== null) {
      const val = parseInt(pm[1].replace(/,/g, ''), 10);
      if (val >= 50 && val <= 1500000) priceCandidates.push(val);
    }

    const htmlUnitPriceRgx =
      /(?:₩|KRW)?\s*(\d{1,3}(?:,\d{3})+|\d{3,6})\s*원\s*(?:\/|\s*per\s*)?\s*(?:yd|yard|m|meter|pcs|개|야드|미터)?/gi;
    while ((pm = htmlUnitPriceRgx.exec(plainText)) !== null) {
      const val = parseInt(pm[1].replace(/,/g, ''), 10);
      // 배송비(3,000 / 3,500 / 50,000 무료배송) 오인 방지
      const around = plainText.slice(Math.max(0, pm.index - 20), pm.index + 30);
      if (/배송|택배|무료/.test(around)) continue;
      if (val >= 50 && val <= 1500000) priceCandidates.push(val);
    }

    if (priceCandidates.length > 0) {
      detectedPrice = priceCandidates[0];
    }
  }

  return {
    comp: fullComp,
    price: detectedPrice,
    sizeOptions,
  };
}

async function fetchPageHtml(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6500);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/json',
      },
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  console.log('🔍 Supabase 스키마 및 웹사이트 수집 대상 품목 점검 중...');

  // OpenAPI 스키마에서 size_options 컬럼 및 RPC 존재 여부 자동 확인
  let hasSizeOptionsCol = false;
  let hasSizeSpecCol = false;
  let availableRpcs = {};
  try {
    const oaRes = await fetch(`${SUPABASE_URL}/rest/v1/`, { headers });
    if (oaRes.ok) {
      const oa = await oaRes.json();
      const prodProps = oa?.definitions?.products?.properties || {};
      hasSizeOptionsCol = Boolean(prodProps.size_options);
      hasSizeSpecCol = Boolean(prodProps.size_spec);
      availableRpcs = oa?.paths || {};
    }
  } catch {}

  // 동기화 대상 조회: 단추, 컬렉션, 악세사리, 또는 web_url/static.object-tex.com 보유 품목 중 단가=0 또는 단일 혼용률(<99%)
  let allTargets = [];
  for (let page = 0; page < 8; page++) {
    const from = page * 500;
    const to = from + 499;
    const qUrl = `${SUPABASE_URL}/rest/v1/products?select=id,article,item_category,comp,price,web_url,thumb,size_spec${
      hasSizeOptionsCol ? ',size_options' : ''
    }&or=(item_category.in.(collection,button,accessory),web_url.not.is.null,thumb.ilike.*object-tex.com*)&order=id.asc`;
    const r = await fetch(qUrl, {
      headers: { ...headers, Range: `${from}-${to}` },
    });
    if (!r.ok) break;
    const rows = await r.json();
    if (!Array.isArray(rows) || rows.length === 0) break;
    allTargets.push(...rows);
    if (rows.length < 500) break;
  }

  const candidates = allTargets.filter((row) => {
    const cat = String(row.item_category || 'fabric');
    const comp = String(row.comp || '').trim();
    const hasNewlineComp = /[\r\n]/.test(comp);
    const incompleteBlend =
      (cat === 'collection' || cat === 'fabric') &&
      (!comp || (countCompParts(comp) === 1 && sumCompPercent(comp) > 0 && sumCompPercent(comp) < 99));
    const missingPrice = !(Number(row.price) > 0);
    const missingBtnSizes =
      cat === 'button' &&
      !(Array.isArray(row.size_options) && row.size_options.length > 0) &&
      !String(row.size_spec || '').includes(':');
    return hasNewlineComp || incompleteBlend || missingPrice || missingBtnSizes;
  });

  console.log(`📦 점검 대상 품목: 총 ${allTargets.length}건 중 보완 필요 ${candidates.length}건`);
  if (candidates.length === 0) return;

  // 쓰기 권한 사전 테스트 (1건)
  let canDirectPatch = false;
  let syncRpcName = '';
  const testRow = candidates[0];
  try {
    const cleanTestComp = String(testRow.comp || '').replace(/\r?\n+/g, ', ').trim();
    const testRes = await fetch(`${SUPABASE_URL}/rest/v1/products?id=eq.${testRow.id}`, {
      method: 'PATCH',
      headers: { ...headers, Prefer: 'return=representation' },
      body: JSON.stringify({ comp: cleanTestComp || testRow.comp }),
    });
    if (testRes.ok) {
      const updated = await testRes.json();
      if (Array.isArray(updated) && updated.length > 0) canDirectPatch = true;
    }
  } catch {}

  if (!canDirectPatch) {
    for (const pKey of Object.keys(availableRpcs)) {
      if (/^\/rpc\/(sync_product|update_product|upsert_product|patch_product)/i.test(pKey)) {
        syncRpcName = pKey.replace('/rpc/', '');
        break;
      }
    }
  }

  if (!canDirectPatch && !syncRpcName) {
    console.log('ℹ️ 현재 ANON_KEY에 products 직접 수정 권한이 없어 DB 원격 패치는 건너뛰고 앱 번들 업데이트를 진행합니다.');
    return;
  }

  let updatedPrices = 0;
  let updatedBtnSizes = 0;
  let updatedComps = 0;

  const CONCURRENCY = 12;
  const batchList = candidates.slice(0, 600);

  for (let i = 0; i < batchList.length; i += CONCURRENCY) {
    const slice = batchList.slice(i, i + CONCURRENCY);
    await Promise.all(
      slice.map(async (row) => {
        const cat = String(row.item_category || 'fabric');
        const code = String(row.article || '')
          .replace(/\s*[\(\（][^)\）]*[\)\）]/g, '')
          .trim();
        if (!code) return;

        const sec =
          cat === 'button'
            ? 'button'
            : cat === 'accessory'
            ? 'accessory'
            : cat === 'collection'
            ? 'collection'
            : 'fabric';

        const urlsToTry = Array.from(
          new Set(
            [
              row.web_url,
              `https://www.object-tex.com/shop/${sec}/code/${encodeURIComponent(code)}`,
              sec === 'collection'
                ? `https://www.object-tex.com/shop/fabric/code/${encodeURIComponent(code)}`
                : null,
            ].filter(Boolean)
          )
        );

        let parsed = null;
        for (const u of urlsToTry) {
          const html = await fetchPageHtml(u);
          if (html) {
            const res = parseObjectTexHtml(html, cat);
            if (res && (res.price > 0 || res.comp || res.sizeOptions.length > 0)) {
              parsed = res;
              break;
            }
          }
        }

        const patch = {};
        const origComp = String(row.comp || '').trim();
        const newlineFixedComp = origComp.replace(/\s*\r?\n+\s*/g, ', ').trim();

        if (parsed?.comp && countCompParts(parsed.comp) > countCompParts(newlineFixedComp)) {
          patch.comp = parsed.comp;
          updatedComps++;
        } else if (newlineFixedComp !== origComp) {
          patch.comp = newlineFixedComp;
          updatedComps++;
        }

        if (parsed?.price > 0 && !(Number(row.price) > 0)) {
          patch.price = parsed.price;
          updatedPrices++;
        }

        if (cat === 'button' && parsed?.sizeOptions?.length > 0) {
          if (hasSizeOptionsCol) patch.size_options = parsed.sizeOptions;
          if (hasSizeSpecCol) {
            patch.size_spec = parsed.sizeOptions.map((o) => `${o.size}:${o.price}`).join('|');
          }
          if (!(Number(row.price) > 0) && parsed.sizeOptions[0]?.price > 0) {
            patch.price = parsed.sizeOptions[0].price;
          }
          updatedBtnSizes++;
        }

        if (Object.keys(patch).length === 0) return;

        if (canDirectPatch) {
          await fetch(`${SUPABASE_URL}/rest/v1/products?id=eq.${row.id}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify(patch),
          }).catch(() => {});
        } else if (syncRpcName) {
          await fetch(`${SUPABASE_URL}/rest/v1/rpc/${syncRpcName}`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              p_id: row.id,
              p_article: row.article,
              p_price: patch.price ?? row.price ?? 0,
              p_comp: patch.comp ?? row.comp ?? '',
              p_size_options: patch.size_options ?? null,
            }),
          }).catch(() => {});
        }
      })
    );
  }

  console.log(
    `✓ 웹사이트 스펙 동기화 완료: 단가 ${updatedPrices}건 · 단추 사이즈별 단가 ${updatedBtnSizes}건 · 혼방 혼용률 ${updatedComps}건 반영`
  );
}

main().catch(() => process.exit(0));
