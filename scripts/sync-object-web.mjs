import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright-core';

const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const STAFF_PIN = '1004';
const BASE_WEB = 'https://object-tex.com';
const CACHE_FILE = path.resolve(process.cwd(), 'scripts/.web-sync-cache.json');

const TINY_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

const WEB_SECTIONS = [
  { category: 'fabric', url: `${BASE_WEB}/shop/fabric` },
  { category: 'collection', url: `${BASE_WEB}/story/exhibition/collection` },
  { category: 'button', url: `${BASE_WEB}/shop/button` },
  { category: 'accessory', url: `${BASE_WEB}/shop/accessory` },
];

const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
];

function findChromePath() {
  for (const p of CHROME_PATHS) if (fs.existsSync(p)) return p;
  return undefined;
}

function loadCache(reset = false) {
  if (reset || !fs.existsSync(CACHE_FILE)) return { doneKeys: {} };
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    return { doneKeys: {} };
  }
}

function saveCache(cache) {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache), 'utf8');
  } catch {}
}

function extractCdnFileCode(url) {
  try {
    const cleanPath = decodeURIComponent(String(url || '').split('?')[0]);
    const m = cleanPath.match(/\/(\d+)-\d+-(.+)\.[a-z0-9]+$/i);
    if (!m) return null;
    return { supId: m[1], code: m[2].trim().toUpperCase() };
  } catch {
    return null;
  }
}

function normalizeProductImgUrl(raw) {
  if (!raw) return '';
  let u = String(raw).replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/&amp;/g, '&').trim();
  const nextM = u.match(/[?&]url=([^&]+)/);
  if (nextM) {
    try { u = decodeURIComponent(nextM[1]); } catch {}
  }
  if (u.startsWith('//')) u = 'https:' + u;
  else if (u.startsWith('/')) u = BASE_WEB + u;
  else if (/^(?:product|button|accessory)-(?:image|sub|swatch)\//i.test(u)) {
    u = `https://static.object-tex.com/${u}`;
  }
  if (!/^https?:\/\//i.test(u)) return '';
  if (/\/(?:product-video|video|vod)\/|\.(?:mp4|mov|webm|m3u8|svg|pdf|ico)(?:\?|$)/i.test(u)) return '';
  if (!/^https?:\/\/static\.object-tex\.com\/.+\.(?:jpe?g|png|webp)(?:\?|$)/i.test(u)) return '';
  if (/logo|icon|flag|badge|avatar|banner|empty|placeholder|magazine/i.test(u)) return '';
  return u.replace(/\/resized\/width\d+-/i, '/');
}

function normalizeVideoUrl(raw) {
  if (!raw) return '';
  let u = String(raw).replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/&amp;/g, '&').trim();
  if (u.startsWith('//')) u = 'https:' + u;
  else if (u.startsWith('/')) u = BASE_WEB + u;
  else if (/^product-video\//i.test(u)) u = `https://static.object-tex.com/${u}`;
  if (!/^https?:\/\//i.test(u)) return '';
  if (!/\.(?:mp4|mov|webm|m3u8)(?:\?|$)/i.test(u) && !/product-video/i.test(u)) return '';
  return u;
}

// 옵션 텍스트(예: "#01 Black / 15mm - 450원" 또는 "18mm (+120원)")를 구조화된 객체로 정규화
function parseOptionEntry(rawLabel, explicitPrice = 0, basePrice = 0, extraObj = {}) {
  const clean = String(rawLabel || '').replace(/\s+/g, ' ').trim();
  if (!clean || /옵션을\s*선택|선택해주세요|^옵션\s*\(\d+\)$/i.test(clean)) return null;

  const sizeM =
    String(extraObj.size || '').match(/\d{1,3}(?:\.\d+)?\s*(?:mm|cm|L)\b/i) ||
    clean.match(/\b(\d{1,2}(?:\.\d+)?\s*mm|\d{2,3}\s*cm(?:\s*x\s*\d{2,3}\s*cm)?)\b/i);
  const size = sizeM ? sizeM[0].trim() : String(extraObj.size || '').trim();

  let price = Number(explicitPrice || 0);
  if (!price) {
    // "+ 150원" 형태(추가금) vs "450원" 형태(절대 단가) 구분
    const deltaM = clean.match(/([+-])\s*[₩￦]?\s*([0-9,]{2,8})\s*원?/);
    const absM = clean.match(/[₩￦]\s*([0-9,]{2,9})|([0-9,]{2,9})\s*원/);
    if (deltaM && basePrice > 0) {
      const d = parseInt(deltaM[2].replace(/,/g, ''), 10) || 0;
      price = deltaM[1] === '-' ? Math.max(0, basePrice - d) : basePrice + d;
    } else if (absM) {
      price = parseInt((absM[1] || absM[2]).replace(/,/g, ''), 10) || 0;
    }
  }
  if (!price && basePrice > 0) price = basePrice;

  // 라벨에서 가격 꼬리표 제거해 깔끔한 옵션명 추출
  let label = clean
    .replace(/\(\s*[+-]?\s*[₩￦]?[0-9,]+\s*원?\s*\)/g, '')
    .replace(/[-|·:]?\s*[₩￦]\s*[0-9,]+(?:\s*\/\s*[a-z가-힣]+)?$/i, '')
    .replace(/[-|·:]?\s*[0-9,]+\s*원(?:\s*\/\s*[a-z가-힣]+)?$/i, '')
    .trim();
  if (!label) label = size || clean;

  let color = String(extraObj.color || '').trim();
  if (!color && size && label !== size) {
    color = label.replace(size, '').replace(/^[\s/|·,-]+|[\s/|·,-]+$/g, '').trim();
  }

  return {
    label,
    size,
    color,
    price,
    moq: Number(extraObj.moq || 0) || undefined,
    soldOut: /품절|sold\s*out/i.test(clean) || Boolean(extraObj.soldOut),
  };
}

// API JSON 응답 내부에서 options / productOptions / variants 배열 자동 수집
function extractOptionsFromJsonNode(node, basePrice = 0, outList = []) {
  if (!node || typeof node !== 'object') return outList;
  if (Array.isArray(node)) {
    for (const el of node) extractOptionsFromJsonNode(el, basePrice, outList);
    return outList;
  }

  for (const [k, val] of Object.entries(node)) {
    if (
      /^(options|productOptions|optionList|optionItems|variants|skus|sizes|buttonOptions)$/i.test(k) &&
      Array.isArray(val) &&
      val.length > 0
    ) {
      for (const opt of val) {
        if (!opt || typeof opt !== 'object') continue;
        const nameParts = [
          opt.colorName || opt.color || opt.option1 || '',
          opt.sizeName || opt.size || opt.diameter || opt.mm || opt.option2 || '',
          opt.name || opt.optionName || opt.title || opt.label || opt.value || '',
        ]
          .map((x) => String(x || '').trim())
          .filter(Boolean);
        const uniqParts = Array.from(new Set(nameParts));
        if (uniqParts.length === 0) continue;

        const rawPrice =
          opt.price ?? opt.salePrice ?? opt.unitPrice ?? opt.optionPrice ?? 0;
        const addPrice = opt.addPrice ?? opt.additionalPrice ?? 0;
        const computedPrice =
          Number(rawPrice) > 0
            ? Number(rawPrice)
            : basePrice > 0 && Number(addPrice)
            ? basePrice + Number(addPrice)
            : 0;

        const parsed = parseOptionEntry(uniqParts.join(' / '), computedPrice, basePrice, {
          size: opt.size || opt.sizeName || opt.diameter || opt.mm || '',
          color: opt.color || opt.colorName || '',
          moq: opt.moq || opt.minOrderQty || 0,
          soldOut: opt.isSoldOut || opt.soldOut || opt.stock === 0,
        });
        if (parsed && !outList.some((x) => x.label === parsed.label && x.size === parsed.size)) {
          outList.push(parsed);
        }
      }
    } else if (val && typeof val === 'object') {
      extractOptionsFromJsonNode(val, basePrice, outList);
    }
  }
  return outList;
}

function harvestProductsFromJson(node, defaultCategory, bucketMap) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) harvestProductsFromJson(item, defaultCategory, bucketMap);
    return;
  }

  const strDump = JSON.stringify(node);
  if (strDump.includes('static.object-tex.com/') || (node.code && (node.supplier || node.supplierName))) {
    const rawCode = node.code || node.productCode || node.article || node.articleNumber || node.itemCode || '';
    const rawSup =
      (typeof node.supplier === 'string' ? node.supplier : node.supplier?.name) ||
      node.supplierName ||
      node.brandName ||
      '';

    const imgs = [];
    const vids = [];
    const mediaMatches = strDump.match(/https?:\/\/static\.object-tex\.com\/[^"'\s\\]+/gi) || [];
    for (const mUrl of mediaMatches) {
      const cleanVid = normalizeVideoUrl(mUrl);
      if (cleanVid && !vids.includes(cleanVid)) {
        vids.push(cleanVid);
        continue;
      }
      const cleanImg = normalizeProductImgUrl(mUrl);
      if (cleanImg && !imgs.includes(cleanImg)) imgs.push(cleanImg);
    }

    let code = String(rawCode || '').trim();
    if (!code && imgs[0]) {
      const parsed = extractCdnFileCode(imgs[0]);
      if (parsed) code = parsed.code;
    }

    if (code && (imgs.length > 0 || vids.length > 0)) {
      const codeUpper = code.toUpperCase();
      const filteredImgs = imgs.filter((u) => {
        const fc = extractCdnFileCode(u);
        return !fc || fc.code === codeUpper;
      });
      const finalImgs = filteredImgs.length > 0 ? filteredImgs : imgs;
      const baseP = Number(node.price || node.unitPrice || 0);
      const jsonOpts = extractOptionsFromJsonNode(node, baseP, []);

      const id = node.id || node.productId || '';
      const sec = defaultCategory === 'collection' ? 'fabric' : defaultCategory;
      const webUrl = id
        ? `${BASE_WEB}/shop/${sec}/product/${id}`
        : `${BASE_WEB}/shop/${sec}/code/${encodeURIComponent(code)}`;
      const key = `${defaultCategory}::${String(rawSup).toUpperCase()}::${codeUpper}::${id}`;
      const prev = bucketMap.get(key) || {};

      bucketMap.set(key, {
        article: code,
        supplier: String(rawSup || prev.supplier || '').trim(),
        item_category: defaultCategory,
        sub_category: String(node.categoryName || node.subCategory || prev.sub_category || '').trim(),
        product_name: String(node.name || node.productName || prev.product_name || '').trim(),
        comp: String(node.composition || node.comp || node.material || prev.comp || '').trim(),
        weight: String(node.weight || node.gsm || prev.weight || '').trim(),
        width: String(node.width || prev.width || '').trim(),
        price: baseP || prev.price || 0,
        options_json: jsonOpts.length > 0 ? jsonOpts : prev.options_json || [],
        description: String(node.description || node.productDescription || prev.description || '').trim(),
        thumb: finalImgs[0] || prev.thumb || '',
        detail_images: finalImgs.length >= (prev.detail_images?.length || 0) ? finalImgs : prev.detail_images || [],
        video_url: vids[0] || prev.video_url || '',
        web_url: prev.web_url || webUrl,
      });
    }
  }

  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') harvestProductsFromJson(val, defaultCategory, bucketMap);
  }
}

async function supabaseGetAll(table, selectCols) {
  const all = [];
  const step = 1000;
  for (let from = 0; from < 50000; from += step) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=${encodeURIComponent(selectCols)}`, {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        Range: `${from}-${from + step - 1}`,
      },
    });
    if (!res.ok) break;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) break;
    all.push(...rows);
    if (rows.length < step) break;
  }
  return all;
}

async function pushMediaBatch(items, insertMissing = true) {
  if (!items.length) return;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/upsert_web_catalog_media`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
    },
    body: JSON.stringify({
      p_pin: STAFF_PIN,
      p_items: items,
      p_insert_missing: insertMissing,
    }),
  });
  const txt = await res.text();
  if (!res.ok) console.error('⚠️ DB 반영 오류:', txt);
  else console.log(`💾 DB 저장 완료 (${items.length}건):`, txt);
}

// 실제 브라우저 DOM에서 '옵션을 선택해주세요' 드롭다운을 클릭해 미리수(mm)·컬러별 단가를 추출
async function extractDomOptionsInteractive(page, basePrice = 0) {
  try {
    // 1) 기본 <select> 태그가 있는 경우 먼저 확인
    const selectOpts = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll('select option').forEach((opt) => {
        const t = (opt.innerText || opt.textContent || '').trim();
        if (t && !/선택해\s*주세요|select/i.test(t)) out.push(t);
      });
      return out;
    });
    if (selectOpts.length > 0) {
      return selectOpts.map((t) => parseOptionEntry(t, 0, basePrice)).filter(Boolean);
    }

    // 2) 커스텀 드롭다운('옵션을 선택해주세요') 트리거 위치 탐색 및 클릭
    const triggerBox = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('button, div, span, p')).filter((el) => {
        const t = (el.innerText || '').trim();
        if (!/^옵션을\s*선택해\s*주세요$/i.test(t) && !/^옵션\s*선택$/i.test(t)) return false;
        const r = el.getBoundingClientRect();
        return r.width > 80 && r.height > 14 && r.top > 100 && r.top < 800;
      });
      // 가장 안쪽(클릭 가능한 박스) 선택
      const target = els[els.length - 1];
      if (!target) return null;
      const box = target.closest('button, [role="button"], [role="combobox"]') || target.parentElement || target;
      const r = box.getBoundingClientRect();
      box.click();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, bottom: r.bottom, width: r.width };
    });

    if (!triggerBox) return [];
    await page.waitForTimeout(450);

    // 클릭으로 열리지 않았을 경우 좌표로 실제 마우스 클릭 한 번 더 수행
    let rawOptionLines = await page.evaluate((tb) => {
      const collectItems = () => {
        const ariaOpts = Array.from(document.querySelectorAll('[role="option"], [role="listbox"] li, ul li')).filter(
          (el) => {
            const r = el.getBoundingClientRect();
            return (
              r.width > 80 &&
              r.height >= 20 &&
              r.height <= 90 &&
              r.top >= tb.bottom - 12 &&
              r.top <= tb.bottom + 460 &&
              Math.abs(r.left - tb.left) < 120
            );
          }
        );
        if (ariaOpts.length > 0) {
          return ariaOpts.map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim());
        }

        // 일반 div 기반 커스텀 드롭다운 리스트 탐색 (트리거 바로 아래에 열린 동일 폭 메뉴 행들)
        const divRows = Array.from(document.querySelectorAll('div, button, li')).filter((el) => {
          if (el.children.length > 4) return false;
          const r = el.getBoundingClientRect();
          const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
          if (!txt || txt.length > 90 || /옵션을\s*선택|구간별\s*가격|커팅비|배송\s*수단|장바구니/i.test(txt)) {
            return false;
          }
          return (
            r.width >= tb.width * 0.7 &&
            r.width <= tb.width * 1.15 &&
            r.height >= 22 &&
            r.height <= 76 &&
            r.top >= tb.bottom - 6 &&
            r.top <= tb.bottom + 420 &&
            Math.abs(r.left - tb.left) < 60
          );
        });

        // 부모-자식 중복 제거 (가장 구체적인 행만 유지)
        const leafRows = divRows.filter((el) => !divRows.some((other) => other !== el && el.contains(other)));
        return leafRows.map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim());
      };
      return collectItems();
    }, triggerBox);

    if (rawOptionLines.length === 0) {
      await page.mouse.click(triggerBox.x, triggerBox.y);
      await page.waitForTimeout(450);
      rawOptionLines = await page.evaluate((tb) => {
        const rows = Array.from(document.querySelectorAll('[role="option"], li, div, button')).filter((el) => {
          if (el.children.length > 4) return false;
          const r = el.getBoundingClientRect();
          const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
          if (!txt || txt.length > 90 || /옵션을\s*선택|구간별\s*가격|커팅비|배송\s*수단|장바구니/i.test(txt)) return false;
          return (
            r.width >= tb.width * 0.7 &&
            r.width <= tb.width * 1.15 &&
            r.height >= 22 &&
            r.height <= 76 &&
            r.top >= tb.bottom - 6 &&
            r.top <= tb.bottom + 420 &&
            Math.abs(r.left - tb.left) < 60
          );
        });
        const leafs = rows.filter((el) => !rows.some((other) => other !== el && el.contains(other)));
        return leafs.map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim());
      }, triggerBox);
    }

    const uniqLines = Array.from(new Set(rawOptionLines));
    const parsedOpts = uniqLines.map((line) => parseOptionEntry(line, 0, basePrice)).filter(Boolean);

    // 만약 드롭다운 항목 텍스트에 가격이 안 적혀 있고 선택 시에만 가격이 뜨는 구조라면 상위 10개까지 클릭해 단가 확인
    const hasInlinePrice = uniqLines.some((l) => /[0-9,]+\s*원|[₩￦]\s*[0-9,]+/.test(l));
    if (!hasInlinePrice && parsedOpts.length > 0 && parsedOpts.length <= 12) {
      for (let i = 0; i < parsedOpts.length; i++) {
        const targetLabel = uniqLines[i];
        if (i > 0) {
          await page.mouse.click(triggerBox.x, triggerBox.y);
          await page.waitForTimeout(250);
        }
        const pickedPrice = await page.evaluate(
          ({ tb, lbl }) => {
            const rows = Array.from(document.querySelectorAll('[role="option"], li, div, button')).filter((el) => {
              const r = el.getBoundingClientRect();
              return (
                r.top >= tb.bottom - 6 &&
                r.top <= tb.bottom + 420 &&
                (el.innerText || '').replace(/\s+/g, ' ').trim() === lbl
              );
            });
            const row = rows[rows.length - 1];
            if (row) row.click();
            return true;
          },
          { tb: triggerBox, lbl: targetLabel }
        );
        if (pickedPrice) {
          await page.waitForTimeout(200);
          const afterPrice = await page.evaluate((lbl) => {
            const body = document.body?.innerText || '';
            const idx = body.lastIndexOf(lbl);
            if (idx !== -1) {
              const slice = body.slice(idx, idx + 140);
              const pm = slice.match(/[₩￦]\s*([0-9,]{2,9})|([0-9,]{2,9})\s*원/);
              if (pm) return parseInt((pm[1] || pm[2]).replace(/,/g, ''), 10) || 0;
            }
            return 0;
          }, parsedOpts[i].label);
          if (afterPrice > 0) parsedOpts[i].price = afterPrice;
        }
      }
    }

    return parsedOpts;
  } catch {
    return [];
  }
}

async function scrapeDetailWithPage(page, target) {
  const capturedVideos = new Set();
  const capturedJsonItems = new Map();
  const capturedRawJsonOptions = [];

  const onRequest = (req) => {
    const cleanVid = normalizeVideoUrl(req.url());
    if (cleanVid) capturedVideos.add(cleanVid);
  };

  const onResponse = async (res) => {
    const ct = res.headers()['content-type'] || '';
    if (ct.includes('application/json')) {
      try {
        const json = await res.json();
        harvestProductsFromJson(json, target.item_category || 'fabric', capturedJsonItems);
        extractOptionsFromJsonNode(json, target.price || 0, capturedRawJsonOptions);
      } catch {}
    }
  };

  page.on('request', onRequest);
  page.on('response', onResponse);

  try {
    await page.goto(target.web_url, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForTimeout(1300);

    const subDetailHref = await page.evaluate((supHint) => {
      const hasGallery =
        document.querySelectorAll('video').length > 0 ||
        /옵션\s*\(\d+\)|옵션을\s*선택/.test(document.body?.innerText || '') ||
        Array.from(document.querySelectorAll('img')).some((im) =>
          /-(?:sub|swatch)\//i.test(im.src || im.getAttribute('src') || '')
        );
      if (hasGallery) return null;

      const links = Array.from(document.querySelectorAll('a[href*="/shop/"], a[href*="/story/"]')).filter((a) => {
        const h = a.getAttribute('href') || '';
        return /\/(product|detail|code)\//i.test(h) && a.querySelector('img');
      });
      if (links.length === 0) return null;

      const cleanSup = String(supHint || '').toUpperCase().replace(/TEXTILE|\s+/g, '');
      if (cleanSup) {
        const matched = links.find((a) =>
          (a.innerText || '').toUpperCase().replace(/\s+/g, '').includes(cleanSup)
        );
        if (matched) return matched.href;
      }
      return links[0]?.href || null;
    }, target.supplier || '');

    if (subDetailHref && subDetailHref !== page.url()) {
      await page.goto(subDetailHref, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.waitForTimeout(1300);
    }

    const domData = await page.evaluate(() => {
      const imgs = [];
      const vids = [];

      document.querySelectorAll('video, video source').forEach((el) => {
        const s = el.currentSrc || el.src || el.getAttribute('src') || '';
        if (s && !s.startsWith('blob:')) vids.push(s);
      });

      const tabDivider = Array.from(document.querySelectorAll('div, button, span, h2, h3')).find((el) =>
        /^(상세정보|상품정보|관련\s*상품|추천\s*상품)$/i.test((el.innerText || '').trim())
      );
      const galleryMaxY = tabDivider ? tabDivider.getBoundingClientRect().top + 120 : 1200;

      document.querySelectorAll('img').forEach((img) => {
        if (img.closest('a[href*="/shop/"], a[href*="/story/"]')) return;
        const r = img.getBoundingClientRect();
        if (r.top > galleryMaxY) return;
        const alt = img.getAttribute('alt') || '';
        if (/item_img|logo/i.test(alt)) return;
        const raw = img.getAttribute('src') || img.src || '';
        if (raw) imgs.push(raw);
      });

      const bodyText = document.body?.innerText || '';
      const priceM =
        bodyText.match(/[₩￦]\s*([0-9,]{2,10})\s*(?:\/\s*(?:meter|m|yd|개|pcs|piece|ea))?/i) ||
        bodyText.match(/([0-9,]{2,10})\s*원\s*\/\s*(?:meter|m|yd|개|pcs|piece)/i);

      let supplier = '';
      const supEl = Array.from(document.querySelectorAll('a, span, div, p')).find((el) => {
        const t = (el.innerText || '').trim();
        const rect = el.getBoundingClientRect();
        return (
          rect.top > 70 &&
          rect.top < 360 &&
          t.length >= 3 &&
          t.length <= 42 &&
          (/^[A-Z0-9\s.&()-]+\s*>$/.test(t) ||
            /TEXTILE|MILL|WEAVING|SPINNING|VANCET|SUNWELL|STYLEM|TAKISADA|COSMO|SHIBAYA|TIPICO|OHARA|KUWAMURA|HOKKOH|MUKU|JOSHUA\s*ELLIS|ABRAHAM\s*MOON/i.test(
              t
            ))
        );
      });
      if (supEl) supplier = (supEl.innerText || '').replace(/\s*>$/, '').trim();

      const tagChips = Array.from(document.querySelectorAll('span, div, li'))
        .map((el) => (el.innerText || '').trim())
        .filter(
          (t) =>
            /^(?:Cotton|Polyester|Nylon|Wool|Linen|Rayon|Lyocell|Silk|Hemp|Acrylic|Spandex|Cashmere|Alpaca|Mohair|Horn\s*Button|Nut\s*Button|Wood\s*Button|Plastic\s*Button|Shell\s*Button|Metal\s*Button|Urea|PU|CO|PE|NY|WO|LI)\s*\d*%?/i.test(
              t
            ) && t.length <= 60
        );

      const catM = bodyText.match(/Category\s*\n+\s*([A-Za-z가-힣\s/&-]{3,32})/i);
      const weightM = bodyText.match(/(?:중량|무게|Weight)\s*[:|]?\s*([0-9.]+\s*(?:g\/m²|g\/㎡|gsm|g))/i);
      const widthM = bodyText.match(/(?:폭|Width)\s*[:|]?\s*([0-9.]+\s*(?:cm|inch))/i);
      const dimM = bodyText.match(/\b\d{2,3}\s*cm\s*x\s*\d{2,3}\s*cm\b/i);

      // 원단 샘플 단가 · 롤 길이 · 배송 소요일 추출
      const sampleM = bodyText.match(/Sample\s*\([^)]+\)\s*:\s*[0-9,]+\s*원\/[a-z]+/i);
      const rollM = bodyText.match(/1롤\s*단위\s*[0-9]+m/i);
      const delivM = bodyText.match(/(?:해외배송|국내배송)[\s\S]{0,80}?평균\s*배송\s*소요일\s*[0-9~-]+\s*일(?:\s*소요)?/i);

      return {
        imgs,
        vids,
        supplier,
        pageUrl: location.href,
        price: priceM ? parseInt((priceM[1] || '0').replace(/,/g, ''), 10) : 0,
        comp: tagChips[0] || '',
        subCategory: catM ? catM[1].split('\n')[0].trim() : '',
        weight: weightM ? weightM[1].trim() : '',
        width: widthM ? widthM[1].trim() : '',
        dimSpec: dimM ? dimM[0].trim() : '',
        tierInfo: [sampleM?.[0], rollM?.[0]].filter(Boolean).join(' · '),
        deliveryInfo: delivM ? delivM[0].replace(/\s+/g, ' ').trim() : '',
      };
    });

    const effectiveBasePrice = target.price || domData.price || 0;

    // JSON에서 옵션이 안 잡혔으면 실제 드롭다운 클릭으로 옵션·미리수별 단가 추출!
    let optionsJson = capturedRawJsonOptions;
    if (optionsJson.length === 0) {
      optionsJson = await extractDomOptionsInteractive(page, effectiveBasePrice);
    }

    // 옵션에서 추출된 mm 사이즈 요약 문자열 자동 생성 (예: "15mm, 18mm, 20mm")
    const uniqSizes = Array.from(new Set(optionsJson.map((o) => o.size).filter(Boolean)));
    const sizeSpec = domData.dimSpec || uniqSizes.join(', ') || target.size_spec || '';

    // 대표 단가가 0원이고 옵션별 가격이 있으면 최저 옵션 단가를 기본 표시가로 세팅
    const optPrices = optionsJson.map((o) => Number(o.price || 0)).filter((p) => p > 0);
    const minOptPrice = optPrices.length > 0 ? Math.min(...optPrices) : 0;
    const finalPrice = effectiveBasePrice || minOptPrice || 0;

    const rawCandidateImgs = [];
    const pushCandidateImg = (u) => {
      const clean = normalizeProductImgUrl(u);
      if (clean && !rawCandidateImgs.includes(clean)) rawCandidateImgs.push(clean);
    };

    if (target.thumb) pushCandidateImg(target.thumb);
    (target.detail_images || []).forEach(pushCandidateImg);
    domData.imgs.forEach(pushCandidateImg);

    const baseTargetCode = String(target.article || '')
      .replace(/\s+(?:C\/#|D\/#|#)[A-Z0-9-]+$/i, '')
      .trim()
      .toUpperCase();

    for (const jItem of capturedJsonItems.values()) {
      if (jItem.article.toUpperCase() === baseTargetCode) {
        (jItem.detail_images || []).forEach(pushCandidateImg);
        if (jItem.video_url) capturedVideos.add(jItem.video_url);
        if (optionsJson.length === 0 && jItem.options_json?.length > 0) {
          optionsJson = jItem.options_json;
        }
      }
    }

    const anchorImg =
      rawCandidateImgs.find((u) => extractCdnFileCode(u)?.code === baseTargetCode) ||
      rawCandidateImgs[0] ||
      '';
    const anchorMeta = extractCdnFileCode(anchorImg);

    const mergedImgs = anchorMeta
      ? rawCandidateImgs.filter((u) => {
          const fc = extractCdnFileCode(u);
          return !fc || fc.code === anchorMeta.code;
        })
      : rawCandidateImgs;

    mergedImgs.sort((a, b) => {
      const rank = (x) => (/-image\//i.test(x) ? 1 : /-sub\//i.test(x) ? 2 : /-swatch\//i.test(x) ? 3 : 4);
      return rank(a) - rank(b);
    });

    domData.vids.forEach((v) => {
      const cv = normalizeVideoUrl(v);
      if (cv) capturedVideos.add(cv);
    });

    const finalVideos = Array.from(capturedVideos).filter((v) => {
      if (!anchorMeta) return true;
      const fc = extractCdnFileCode(v);
      return !fc || fc.code === anchorMeta.code;
    });

    if (mergedImgs.length === 0 && finalVideos.length === 0) return null;

    return {
      article: target.article,
      supplier: target.supplier || domData.supplier || '',
      item_category: target.item_category || 'fabric',
      sub_category: domData.subCategory || target.sub_category || '',
      product_name: target.product_name || '',
      size_spec: sizeSpec,
      options_json: optionsJson,
      tier_info: domData.tierInfo || '',
      delivery_info: domData.deliveryInfo || '',
      comp: target.comp || domData.comp || '',
      weight: target.weight || domData.weight || '',
      width: target.width || domData.width || sizeSpec || '',
      price: finalPrice,
      description: target.description || '',
      thumb: mergedImgs[0] || '',
      detail_images: mergedImgs.slice(0, 8),
      video_url: finalVideos[0] || '',
      web_url: domData.pageUrl || target.web_url,
    };
  } catch {
    return null;
  } finally {
    page.off('request', onRequest);
    page.off('response', onResponse);
  }
}

async function crawlSectionCatalog(context, section, maxPages = 200) {
  const page = await context.newPage();
  const discovered = new Map();

  page.on('response', async (res) => {
    const ct = res.headers()['content-type'] || '';
    if (ct.includes('application/json')) {
      try {
        const json = await res.json();
        harvestProductsFromJson(json, section.category, discovered);
      } catch {}
    }
  });

  console.log(`\n📂 [${section.category.toUpperCase()}] 목록 스캔 시작: ${section.url}`);
  try {
    await page.goto(section.url, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForTimeout(1800);

    const expectedTotal = await page.evaluate(() => {
      const m = (document.body?.innerText || '').match(/총\s*([0-9,]+)\s*개/);
      return m ? parseInt(m[1].replace(/,/g, ''), 10) : 0;
    });
    if (expectedTotal) console.log(`   감지된 웹 총 상품 수: ${expectedTotal.toLocaleString()}개`);

    const harvestCurrentDomCards = async () => {
      const cards = await page.evaluate((baseWeb) => {
        const out = [];
        const imgs = Array.from(document.querySelectorAll('img'));
        for (const img of imgs) {
          const rawSrc = img.getAttribute('src') || img.src || '';
          if (!/static\.object-tex\.com\//i.test(rawSrc)) continue;

          const cardEl = img.closest('a[href]') || img.parentElement?.parentElement?.parentElement;
          if (!cardEl) continue;
          const href = cardEl.tagName === 'A' ? cardEl.href : cardEl.querySelector('a[href]')?.href || '';
          const text = (cardEl.innerText || '').trim();
          const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);

          let code = '';
          let prodName = '';
          const bracketM = text.match(/\[([^\]]{2,40})\]\s*([^\n]*)/);
          if (bracketM) {
            code = bracketM[1].trim();
            prodName = (bracketM[2] || '').trim();
          }
          if (!code) {
            const dec = decodeURIComponent(rawSrc);
            const fm = dec.match(/\/\d+-\d+-(.+)\.[a-z0-9]+(?:\?|$)/i);
            if (fm) code = fm[1].trim();
          }
          if (!code) continue;

          const priceM = text.match(/([0-9,]{2,10})\s*원/);
          const compLine = lines.find((l) => /%|Button|Cashmere|Wool|Horn|Wood|Nut/i.test(l) && !l.includes('[')) || '';
          const codeLineIdx = lines.findIndex((l) => l.includes(code));
          const supplierLine =
            codeLineIdx > 0 && !/%/.test(lines[codeLineIdx - 1]) ? lines[codeLineIdx - 1] : '';

          out.push({
            code,
            prodName: prodName !== code ? prodName : '',
            supplier: supplierLine,
            comp: compLine,
            price: priceM ? parseInt(priceM[1].replace(/,/g, ''), 10) : 0,
            rawImg: rawSrc,
            href,
          });
        }
        return out;
      }, BASE_WEB);

      const secPath = section.category === 'collection' ? 'fabric' : section.category;
      for (const c of cards) {
        const thumb = normalizeProductImgUrl(c.rawImg);
        if (!thumb) continue;
        const href = c.href || `${BASE_WEB}/shop/${secPath}/code/${encodeURIComponent(c.code)}`;
        const key = `${section.category}::${c.supplier.toUpperCase()}::${c.code.toUpperCase()}::${href}`;
        if (!discovered.has(key)) {
          discovered.set(key, {
            article: c.code,
            product_name: c.prodName,
            supplier: c.supplier,
            item_category: section.category,
            comp: c.comp,
            weight: '',
            width: '',
            price: c.price,
            options_json: [],
            description: '',
            thumb,
            detail_images: [thumb],
            video_url: '',
            web_url: href,
          });
        }
      }
    };

    await harvestCurrentDomCards();
    let staleCount = 0;

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const beforeSize = discovered.size;
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(1000);
      await harvestCurrentDomCards();

      if (discovered.size > beforeSize) {
        staleCount = 0;
        if (expectedTotal && discovered.size >= expectedTotal) break;
        continue;
      }

      const clickedNext = await page.evaluate((nextNum) => {
        const totalEl = Array.from(document.querySelectorAll('div, span, p')).find(
          (el) => /총\s*[0-9,]+\s*개/.test(el.innerText || '') && (el.innerText || '').length < 30
        );
        const minTop = totalEl ? totalEl.getBoundingClientRect().bottom + 40 : 250;
        const candidates = Array.from(document.querySelectorAll('button, a, li')).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.top > minTop && r.width > 0 && r.height > 0 && !el.disabled;
        });

        const exactNumBtn = candidates.find((el) => (el.innerText || '').trim() === String(nextNum));
        if (exactNumBtn) { exactNumBtn.click(); return 'NUM_' + nextNum; }

        const moreBtn = candidates.find((el) => /^(더\s*보기|load\s*more|more)$/i.test((el.innerText || '').trim()));
        if (moreBtn) { moreBtn.click(); return 'LOAD_MORE'; }

        const curBtn = candidates.find((el) => (el.innerText || '').trim() === String(nextNum - 1));
        if (curBtn && curBtn.nextElementSibling && !curBtn.nextElementSibling.disabled) {
          curBtn.nextElementSibling.click();
          return 'NEXT_ARROW';
        }
        return null;
      }, pageNum + 1);

      if (!clickedNext) break;
      await page.waitForTimeout(1400);
      await harvestCurrentDomCards();

      if (discovered.size === beforeSize) {
        staleCount++;
        if (staleCount >= 2) break;
      } else {
        staleCount = 0;
      }
      if (expectedTotal && discovered.size >= expectedTotal) break;
    }
  } catch (e) {
    console.warn(`   [${section.category}] 목록 스캔 경고:`, e.message);
  } finally {
    await page.close();
  }

  const items = Array.from(discovered.values());
  console.log(`✅ [${section.category.toUpperCase()}] 목록 확보: 총 ${items.length}개`);
  return items;
}

async function run() {
  const args = process.argv.slice(2);
  const testIdx = args.indexOf('--test');
  const trimsOnly = args.includes('--trims-only');
  const resetCache = args.includes('--reset');

  const executablePath = findChromePath();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
    locale: 'ko-KR',
    viewport: { width: 1440, height: 960 },
  });

  await context.route('**/*', (route) => {
    const req = route.request();
    const rt = req.resourceType();
    const u = req.url();
    if (rt === 'font' || /google-analytics|googletagmanager|facebook|hotjar|channel\.io|sentry/i.test(u)) {
      return route.abort();
    }
    if (rt === 'media' || /\.(?:mp4|mov|webm)(?:\?|$)/i.test(u)) return route.abort();
    if (rt === 'image') return route.fulfill({ status: 200, contentType: 'image/gif', body: TINY_GIF });
    return route.continue();
  });

  try {
    // 단일 품목 테스트: node scripts/sync-object-web.mjs --test MKH95 button
    if (testIdx !== -1) {
      const code = args[testIdx + 1] || 'MKH95';
      const sec = args[testIdx + 2] || (/^MK/i.test(code) ? 'button' : 'fabric');
      const page = await context.newPage();
      const res = await scrapeDetailWithPage(page, {
        article: code,
        item_category: sec,
        web_url: `${BASE_WEB}/shop/${sec}/code/${encodeURIComponent(code)}`,
      });
      console.log(JSON.stringify(res, null, 2));
      await page.close();
      return;
    }

    const cache = loadCache(resetCache);
    const masterQueue = new Map();
    const activeSections = trimsOnly
      ? WEB_SECTIONS.filter((s) => s.category === 'button' || s.category === 'accessory')
      : WEB_SECTIONS;

    for (const sec of activeSections) {
      const secItems = await crawlSectionCatalog(context, sec);
      for (let i = 0; i < secItems.length; i += 50) {
        await pushMediaBatch(secItems.slice(i, i + 50), true);
      }
      for (const it of secItems) {
        const qKey = `${it.item_category}::${it.supplier.toUpperCase()}::${it.article.toUpperCase()}`;
        if (trimsOnly) delete cache.doneKeys[qKey]; // 단추·악세사리 옵션 강제 재수집
        if (!masterQueue.has(qKey)) masterQueue.set(qKey, it);
      }
    }

    if (!trimsOnly) {
      const spotRows = await supabaseGetAll('deadstock_rolls', 'article_number,supplier');
      const prodRows = await supabaseGetAll('products', 'article,brand,supplier');
      const addDbFallback = (rawCode, rawSup) => {
        const code = String(rawCode || '').trim();
        if (!code) return;
        const baseCode = code.replace(/\s+(?:C\/#|D\/#|#)[A-Z0-9-]+$/i, '').trim();
        const covered = Array.from(masterQueue.values()).some(
          (m) => m.article.toUpperCase() === code.toUpperCase() || m.article.toUpperCase() === baseCode.toUpperCase()
        );
        if (!covered) {
          const qKey = `db::${String(rawSup || '').toUpperCase()}::${baseCode.toUpperCase()}`;
          if (!masterQueue.has(qKey)) {
            masterQueue.set(qKey, {
              article: code,
              supplier: rawSup || '',
              item_category: /^MK(H|W|U|P|OP)/i.test(baseCode) ? 'button' : 'fabric',
              web_url: `${BASE_WEB}/shop/${/^MK(H|W|U|P|OP)/i.test(baseCode) ? 'button' : 'fabric'}/code/${encodeURIComponent(baseCode)}`,
            });
          }
        }
      };
      spotRows.forEach((r) => addDbFallback(r.article_number, r.supplier));
      prodRows.forEach((p) => addDbFallback(p.article, p.supplier || p.brand));
    }

    const pendingTargets = Array.from(masterQueue.entries()).filter(([k]) => !cache.doneKeys[k]);
    console.log(`\n🎬 총 ${pendingTargets.length}개 품목의 옵션(mm 단가)·멀티컷·동영상 정밀 수집 시작...`);

    const TAB_COUNT = 5;
    const pages = await Promise.all(Array.from({ length: TAB_COUNT }, () => context.newPage()));
    const outBuffer = [];
    let cursor = 0;

    const worker = async (page) => {
      while (cursor < pendingTargets.length) {
        const idx = cursor++;
        const [qKey, target] = pendingTargets[idx];
        const enriched = await scrapeDetailWithPage(page, target);

        cache.doneKeys[qKey] = 1;
        if (enriched && (enriched.thumb || enriched.video_url)) {
          outBuffer.push(enriched);
          console.log(
            `✓ [${idx + 1}/${pendingTargets.length}] [${enriched.item_category}] ${enriched.article} -> 사진 ${
              enriched.detail_images.length
            }장 / 옵션 ${enriched.options_json?.length || 0}개${enriched.video_url ? ' + 15s 영상' : ''}`
          );
        }

        if (outBuffer.length >= 25) {
          await pushMediaBatch(outBuffer.splice(0, outBuffer.length), true);
          saveCache(cache);
        }
      }
    };

    await Promise.all(pages.map((p) => worker(p)));
    if (outBuffer.length > 0) {
      await pushMediaBatch(outBuffer, true);
      saveCache(cache);
    }
    await Promise.all(pages.map((p) => p.close()));
    console.log('\n🎉 옵션·미리수별 가격 및 미디어 DB 동기화 완료!');
  } finally {
    await browser.close();
  }
}

run();