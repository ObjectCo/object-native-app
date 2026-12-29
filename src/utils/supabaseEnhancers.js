import * as SupaMod from '../../supabase';
import { slimOrderItemsForSubmit, slimCartItemsForCloudSync } from './orderPayloadOptimizer';
import {
  normalizeObjScanCode, loadFullCatalogIndex, resolveTokenWithIndex,
  refineCameraScannedCodes, mapDeadstockRowToProduct,
} from './articleValidator';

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

export function installSupabaseEnhancers(client) {
  if (!client || client.__objEnhanced) return;
  client.__objEnhanced = true;
  const rawFrom = client.__rawFrom || client.from.bind(client);
  client.__rawFrom = rawFrom;

  setTimeout(() => { loadFullCatalogIndex(rawFrom).catch(() => {}); }, 1200);

  client.from = (table) => {
    const qb = rawFrom(table);
    if (table === 'orders' || table === 'order_queue') {
      const ins = qb.insert.bind(qb), upd = qb.update.bind(qb);
      qb.insert = (v, o) => ins(mapRows(v, slimOrderRow), o);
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
