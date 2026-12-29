import * as SupaMod from '../../supabase';
import { slimOrderItemsForSubmit, slimCartItemsForCloudSync } from './orderPayloadOptimizer';
import {
  normalizeObjScanCode, loadFullCatalogIndex, resolveTokenWithIndex,
  refineCameraScannedCodes, mapDeadstockRowToProduct,
} from './articleValidator';

let cachedProfile = null;

function isMissingCompany(val) {
  if (val === null || val === undefined) return true;
  const s = String(val).trim();
  if (!s) return true;
  return ['알 수 없음', '알수없음', 'EMPTY', 'NULL', 'UNDEFINED', '-'].includes(s.toUpperCase());
}

function extractCompanyFromProfile(prof) {
  if (!prof || typeof prof !== 'object') return '';
  if (!isMissingCompany(prof.company)) return String(prof.company).trim();
  for (const key of ['delivery_addresses', 'addresses', 'shipping_addresses', 'address_book']) {
    let list = prof[key];
    if (typeof list === 'string') {
      try { list = JSON.parse(list); } catch { list = null; }
    }
    if (Array.isArray(list)) {
      const def = list.find((a) => a?.isDefault && !isMissingCompany(a?.company)) ||
                  list.find((a) => !isMissingCompany(a?.company));
      if (def) return String(def.company).trim();
    }
  }
  return '';
}

function makeBlockedBuilder(message) {
  const errRes = { data: null, error: { message, code: 'COMPANY_REQUIRED' } };
  const proxy = new Proxy({}, {
    get(_, prop) {
      if (prop === 'then') return (ok, fail) => Promise.resolve(errRes).then(ok, fail);
      if (prop === 'catch') return (fail) => Promise.resolve(errRes).catch(fail);
      if (prop === 'finally') return (fn) => Promise.resolve(errRes).finally(fn);
      return () => proxy;
    },
  });
  return proxy;
}

function enrichAndCheckOrderRow(rawRow, rawFrom) {
  const n = slimOrderRow(rawRow);
  if (!n || typeof n !== 'object') return { row: n, missingCompany: false };

  let comp =
    n.company ||
    n.customer_company ||
    n.meta_data?.company ||
    n.payload?.company ||
    n.payload?.meta_data?.company ||
    '';

  if (isMissingCompany(comp)) {
    const fromProf = extractCompanyFromProfile(cachedProfile);
    if (fromProf) {
      comp = fromProf;
      if (cachedProfile?.id && isMissingCompany(cachedProfile.company) && rawFrom) {
        cachedProfile = { ...cachedProfile, company: fromProf };
        rawFrom('profiles').update({ company: fromProf }).eq('id', cachedProfile.id).then(() => {}).catch(() => {});
      }
    }
  }

  if (isMissingCompany(comp)) {
    return { row: n, missingCompany: true };
  }

  const cleanComp = String(comp).trim();
  const cleanMgr =
    !isMissingCompany(n.manager || n.meta_data?.manager || n.payload?.meta_data?.manager)
      ? String(n.manager || n.meta_data?.manager || n.payload?.meta_data?.manager).trim()
      : !isMissingCompany(cachedProfile?.manager)
      ? String(cachedProfile.manager).trim()
      : '';

  if ('company' in n) n.company = cleanComp;
  if ('customer_company' in n) n.customer_company = cleanComp;
  if (cleanMgr && 'manager' in n) n.manager = cleanMgr;

  if (n.meta_data && typeof n.meta_data === 'object') {
    n.meta_data = { ...n.meta_data, company: cleanComp };
    if (cleanMgr && !n.meta_data.manager) n.meta_data.manager = cleanMgr;
  }
  if (n.payload && typeof n.payload === 'object') {
    n.payload = { ...n.payload, company: cleanComp };
    if (cleanMgr && !n.payload.manager) n.payload.manager = cleanMgr;
    if (n.payload.meta_data && typeof n.payload.meta_data === 'object') {
      n.payload.meta_data = { ...n.payload.meta_data, company: cleanComp };
      if (cleanMgr && !n.payload.meta_data.manager) n.payload.meta_data.manager = cleanMgr;
    }
  }

  return { row: n, missingCompany: false };
}

function wrapBuilder(builder, onCall, onResult) {
  if (!builder || typeof builder !== 'object') return builder;
  const proxy = new Proxy(builder, {
    get(t, prop) {
      if (prop === 'then') {
        if (typeof t.then !== 'function') return undefined;
        return (ok, fail) => t.then(async (r) => { try { return await onResult(r); } catch { return r; } }).then(ok, fail);
      }
      if (prop === 'catch') return (fail) => proxy.then(undefined, fail);
      if (prop === 'finally') return (fn) => proxy.then((v) => Promise.resolve(fn?.()).then(() => v), (e) => Promise.resolve(fn?.()).then(() => { throw e; }));
      const v = Reflect.get(t, prop, t);
      if (typeof v === 'function') {
        return (...args) => {
          try { onCall?.(prop, args); } catch {}
          const out = v.apply(t, args);
          if (out === t) return proxy;
          return out && typeof out.then === 'function' ? wrapBuilder(out, onCall, onResult) : out;
        };
      }
      return v;
    },
  });
  return proxy;
}

const mapRows = (vals, fn) => (Array.isArray(vals) ? vals.map(fn) : fn(vals));

const slimOrderRow = (row) => {
  if (!row || typeof row !== 'object') return row;
  const n = { ...row };
  if (n.items !== undefined) n.items = slimOrderItemsForSubmit(n.items);
  if (n.payload?.items !== undefined) n.payload = { ...n.payload, items: slimOrderItemsForSubmit(n.payload.items) };
  return n;
};

const slimCartRow = (row) => {
  if (!row || typeof row !== 'object') return row;
  const n = { ...row };
  for (const k of ['items', 'cart', 'cart_items', 'cart_data']) {
    if (Array.isArray(n[k])) n[k] = slimCartItemsForCloudSync(n[k]);
  }
  return n;
};

const cleanScanRow = (row) => {
  if (!row || typeof row !== 'object') return row;
  const n = { ...row };
  for (const k of ['article', 'article_code', 'code', 'product_code']) {
    if (typeof n[k] === 'string' && n[k].trim()) n[k] = normalizeObjScanCode(n[k]);
  }
  return n;
};

const VISION_RULE = '\n\n[중요 규칙] 실제 인쇄된 대표 원단 품번만 정확히 추출하고 없는 품번을 추측해 조합하지 마세요. 컬러칩 범위(8001-8006, 1023-1035 등), 혼용률, 폭, 중량, 단가는 제외하세요.';

async function filterVisionJsonText(rawText, rawFrom) {
  if (typeof rawText !== 'string' || !rawText.trim()) return rawText;
  const fm = rawText.match(/^(\s*```(?:json)?\s*)([\s\S]*?)(\s*```\s*)$/i);
  const inner = fm ? fm[2].trim() : rawText.trim();
  if (!inner.startsWith('[') && !inner.startsWith('{')) return rawText;
  try {
    const parsed = JSON.parse(inner);
    let next = parsed;
    if (Array.isArray(parsed)) {
      next = await refineCameraScannedCodes(parsed, rawFrom);
    } else if (parsed && typeof parsed === 'object') {
      next = { ...parsed };
      for (const k of ['articles', 'codes', 'items', 'results', 'products', 'fabrics']) {
        if (Array.isArray(next[k])) next[k] = await refineCameraScannedCodes(next[k], rawFrom);
      }
      for (const k of ['article', 'code', 'article_number']) {
        if (typeof next[k] === 'string' && next[k].trim()) {
          const r = await refineCameraScannedCodes([next[k]], rawFrom);
          next[k] = r[0] || '';
        }
      }
    }
    const s = JSON.stringify(next);
    return fm ? `${fm[1]}${s}${fm[3]}` : s;
  } catch {
    return rawText;
  }
}

function installVisionAndSheetGuard(rawFrom) {
  if (typeof global === 'undefined' || typeof global.fetch !== 'function' || global.__objVisionGuardedV2) return;
  global.__objVisionGuardedV2 = true;
  const origFetch = global.fetch.bind(global);

  global.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input?.url || '';

    if (url.includes('script.google.com/macros/') && typeof init?.body === 'string') {
      try {
        const b = JSON.parse(init.body);
        const fallbackComp = extractCompanyFromProfile(cachedProfile);
        if (fallbackComp) {
          if (isMissingCompany(b.company)) b.company = fallbackComp;
          if (b.meta_data && isMissingCompany(b.meta_data.company)) b.meta_data.company = fallbackComp;
        }
        return origFetch(input, { ...init, body: JSON.stringify(b) });
      } catch {}
    }

    const isGem = url.includes('generativelanguage.googleapis.com');
    const isOai = url.includes('api.openai.com/v1/chat/completions');
    if (!isGem && !isOai) return origFetch(input, init);

    let nextInit = init;
    try {
      if (typeof init?.body === 'string' && /품번|article|swatch|스와치|라벨|원단/i.test(init.body)) {
        const b = JSON.parse(init.body);
        if (isGem && Array.isArray(b?.contents)) {
          const tp = b.contents[0]?.parts?.find((p) => typeof p?.text === 'string');
          if (tp && !tp.text.includes('[중요 규칙]')) tp.text += VISION_RULE;
        } else if (isOai && Array.isArray(b?.messages)) {
          for (const m of b.messages) {
            if (typeof m?.content === 'string' && !m.content.includes('[중요 규칙]')) { m.content += VISION_RULE; break; }
          }
        }
        nextInit = { ...init, body: JSON.stringify(b) };
      }
    } catch {}

    const res = await origFetch(input, nextInit);
    if (!res?.ok) return res;
    try {
      const origTxt = await res.text();
      const json = JSON.parse(origTxt);
      if (isGem && Array.isArray(json?.candidates)) {
        for (const c of json.candidates) {
          for (const p of c?.content?.parts || []) {
            if (typeof p?.text === 'string') p.text = await filterVisionJsonText(p.text, rawFrom);
          }
        }
      } else if (isOai && Array.isArray(json?.choices)) {
        for (const c of json.choices) {
          if (typeof c?.message?.content === 'string') c.message.content = await filterVisionJsonText(c.message.content, rawFrom);
        }
      }
      const finalTxt = JSON.stringify(json);
      return new Proxy(res, {
        get(t, p) {
          if (p === 'json') return async () => JSON.parse(finalTxt);
          if (p === 'text') return async () => finalTxt;
          const v = Reflect.get(t, p, t);
          return typeof v === 'function' ? v.bind(t) : v;
        },
      });
    } catch {
      return res;
    }
  };
}

export function installSupabaseEnhancers(client) {
  if (!client || client.__objEnhancedV2) return;
  client.__objEnhancedV2 = true;
  const rawFrom = client.__rawFrom || client.from.bind(client);
  client.__rawFrom = rawFrom;

  const refreshProfileCache = async () => {
    try {
      const { data } = await client.auth.getUser();
      const uid = data?.user?.id;
      if (!uid) { cachedProfile = null; return; }
      const { data: prof } = await rawFrom('profiles').select('*').eq('id', uid).maybeSingle();
      if (prof) cachedProfile = prof;
    } catch {}
  };

  setTimeout(() => {
    loadFullCatalogIndex(rawFrom).catch(() => {});
    refreshProfileCache();
  }, 800);

  client.auth?.onAuthStateChange?.(() => {
    refreshProfileCache();
  });

  installVisionAndSheetGuard(rawFrom);

  client.from = (table) => {
    const qb = rawFrom(table);

    if (table === 'profiles') {
      const sel = qb.select.bind(qb);
      const upd = qb.update.bind(qb);
      const ups = qb.upsert?.bind(qb);
      qb.select = (...a) => wrapBuilder(sel(...a), null, async (r) => {
        if (r && !r.error && r.data) {
          if (Array.isArray(r.data) && r.data.length === 1) cachedProfile = { ...cachedProfile, ...r.data[0] };
          else if (!Array.isArray(r.data) && typeof r.data === 'object') cachedProfile = { ...cachedProfile, ...r.data };
        }
        return r;
      });
      qb.update = (v, o) => {
        if (v && typeof v === 'object' && !Array.isArray(v)) cachedProfile = { ...cachedProfile, ...v };
        return upd(v, o);
      };
      if (ups) {
        qb.upsert = (v, o) => {
          if (v && typeof v === 'object' && !Array.isArray(v)) cachedProfile = { ...cachedProfile, ...v };
          return ups(v, o);
        };
      }
      return qb;
    }

    if (table === 'orders' || table === 'order_queue') {
      const ins = qb.insert.bind(qb), upd = qb.update.bind(qb);
      qb.insert = (vals, opts) => {
        const list = Array.isArray(vals) ? vals : [vals];
        const processed = list.map((r) => enrichAndCheckOrderRow(r, rawFrom));
        if (processed.some((p) => p.missingCompany)) {
          return makeBlockedBuilder(
            '상호(회사/브랜드명)가 등록되어 있지 않습니다.\n상단 [배송지 변경] 또는 [마이 - 프로필]에서 상호명을 입력한 뒤 다시 신청해 주세요.'
          );
        }
        const finalRows = processed.map((p) => p.row);
        return ins(Array.isArray(vals) ? finalRows : finalRows[0], opts);
      };
      qb.update = (v, o) => upd(mapRows(v, slimOrderRow), o);
      return qb;
    }

    if (table === 'user_carts') {
      for (const m of ['upsert', 'insert', 'update']) {
        if (qb[m]) { const fn = qb[m].bind(qb); qb[m] = (v, o) => fn(mapRows(v, slimCartRow), o); }
      }
      return qb;
    }

    if (table === 'fabric_scan_logs') {
      const ins = qb.insert.bind(qb), sel = qb.select.bind(qb);
      qb.insert = (v, o) => ins(mapRows(v, cleanScanRow), o);
      qb.select = (...a) => wrapBuilder(sel(...a), null, async (r) =>
        r && !r.error && Array.isArray(r.data) ? { ...r, data: r.data.map(cleanScanRow) } : r
      );
      return qb;
    }

    if (table === 'products') {
      const sel = qb.select.bind(qb);
      qb.select = (...a) => {
        const st = { inCodes: null, multiTokens: null };
        return wrapBuilder(
          sel(...a),
          (m, args) => {
            if (m === 'in' && args[0] === 'article' && Array.isArray(args[1])) {
              const set = new Set();
              args[1].forEach((v) => {
                if (typeof v === 'string' && v.trim()) {
                  set.add(v.trim());
                  const norm = normalizeObjScanCode(v);
                  if (norm) set.add(norm);
                }
              });
              args[1] = Array.from(set);
              st.inCodes = args[1];
            } else if (m === 'or' && typeof args[0] === 'string') {
              const parts = args[0].split(',').map((c) => c.trim()).filter(Boolean);
              if (parts.length >= 2 && parts.every((c) => /^article\.ilike\./i.test(c))) {
                st.multiTokens = parts.map((c) => c.replace(/^article\.ilike\./i, '').replace(/^[%*]+|[%*]+$/g, '').trim()).filter(Boolean);
                args[0] = 'id.eq.-999999';
              }
            }
          },
          async (res) => {
            if (!res) return res;
            if (st.multiTokens) {
              const idx = await loadFullCatalogIndex(rawFrom);
              if (!idx) return { ...res, data: [], error: null };
              const seen = new Set(), out = [];
              for (const tok of st.multiTokens) {
                const hit = resolveTokenWithIndex(tok, idx, { allowOcr1Char: false });
                if (hit && !seen.has(hit.article.toUpperCase())) {
                  seen.add(hit.article.toUpperCase());
                  out.push(hit);
                }
              }
              return { ...res, data: out, error: null };
            }
            if (!res.error && Array.isArray(res.data) && st.inCodes) {
              const found = new Set(res.data.map((r) => normalizeObjScanCode(r?.article || '').toUpperCase()).filter(Boolean));
              const miss = st.inCodes.filter((c) => !found.has(normalizeObjScanCode(c).toUpperCase()));
              if (miss.length) {
                const extra = [], objMiss = [];
                const idx = await loadFullCatalogIndex(rawFrom);
                for (const mc of miss) {
                  const hit = idx ? resolveTokenWithIndex(mc, idx, { allowOcr1Char: true }) : null;
                  if (hit && !found.has(hit.article.toUpperCase())) {
                    found.add(hit.article.toUpperCase());
                    extra.push(hit);
                  } else if (/^OBJ/i.test(normalizeObjScanCode(mc))) {
                    objMiss.push(normalizeObjScanCode(mc));
                  }
                }
                if (objMiss.length) {
                  const uniq = Array.from(new Set(objMiss)).slice(0, 50);
                  const [b1, b2] = await Promise.all([
                    rawFrom('deadstock_rolls').select('*').in('obj_code', uniq),
                    rawFrom('deadstock_rolls').select('*').in('article_number', uniq),
                  ]);
                  for (const r of [...(b1?.data || []), ...(b2?.data || [])]) {
                    const p = mapDeadstockRowToProduct(r);
                    if (p?.article && !found.has(p.article.toUpperCase())) {
                      found.add(p.article.toUpperCase());
                      extra.push(p);
                    }
                  }
                }
                if (extra.length) return { ...res, data: [...res.data, ...extra] };
              }
            }
            return res;
          }
        );
      };
      return qb;
    }
    return qb;
  };
}

const defaultClient = SupaMod.supabase || SupaMod.default;
if (defaultClient) installSupabaseEnhancers(defaultClient);
