import igOcrMap from '../data/igOcrMap.json';
import { useState, useEffect, useMemo } from 'react';
import * as SupaMod from '../../supabase';
import * as CleanMod from './cleanArticle';
import {
  loadFullCatalogIndex,
  normalizeObjScanCode,
  parseColorChipRange,
  isSpecOrNoiseToken,
} from './articleValidator';

const sanitizeRec =
  typeof CleanMod.sanitizeObjRecord === 'function' ? CleanMod.sanitizeObjRecord : (x) => x;

const DUMMY_FALLBACK_CODES = new Set(['017S0G90099', '08300EQ1014']);

function getRawFrom(client) {
  const c = client || SupaMod.supabase || SupaMod.default;
  if (!c) return null;
  return c.__rawFrom || c.from.bind(c);
}

export function verifyStrictProseToken(rawTok, index, allowNumericSet = null) {
  const norm = normalizeObjScanCode(rawTok);
  if (!norm || !index) return null;
  const up = norm.toUpperCase();

  if (up.length < 3 || up.length > 28) return null;
  if (!/\d/.test(up)) return null;
  if (/^\d+$/.test(up) && !(allowNumericSet && allowNumericSet.has(up))) return null;
  if (up.length === 3 && /^\d+[A-Z]$/.test(up)) return null;
  if (parseColorChipRange(up) || isSpecOrNoiseToken(up)) return null;

  if (index.exactMap.has(up)) {
    return sanitizeRec(index.exactMap.get(up));
  }

  if (up.length >= 5 && /[A-Z]/.test(up) && /\d/.test(up)) {
    const sk = up.replace(/[-_./\s]/g, '');
    const hits = index.skeletonSetMap?.get(sk);
    if (hits && hits.size === 1) {
      const rec = index.exactMap.get(Array.from(hits)[0]);
      if (rec) return sanitizeRec(rec);
    }
  }
  return null;
}

function stripProseNoise(rawText = '') {
  return String(rawText || '')
    .replace(/https?:\/\/[^\s"'<>)\]]+/gi, ' ')
    .replace(/www\.[^\s"'<>)\]]+/gi, ' ')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, ' ')
    .replace(/@[a-zA-Z0-9._]+/g, ' ')
    .replace(/\b[a-zA-Z0-9-]+\.(?:com|co\.kr|kr|net|org|io)\b/gi, ' ')
    .replace(/\b0\d{1,3}[.\-\s]\d{3,4}[.\-\s]\d{4}\b/g, ' ')
    .replace(/\b(?:19|20)\d{2}[.\-/]\d{1,2}(?:[.\-/]\d{1,2})?\b/g, ' ')
    .replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g, ' ')
    .replace(
      /\b\d+(?:\.\d+)?\s*(?:g\s*\/\s*(?:m2|m²|㎡|yd|y)|gsm|oz|cm|mm|inch|in|yds?|yards?|meters?|pcs|%)\b/gi,
      ' '
    );
}

function collectTextsAndExplicitCodes(inputs) {
  const texts = [];
  const explicitCodes = [];
  const visited = new Set();

  const walk = (val, depth) => {
    if (!val || depth > 3) return;
    if (typeof val === 'string') {
      const s = val.trim();
      if (!s || /^https?:\/\//i.test(s) || s.startsWith('data:image/')) return;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return;
      texts.push(s);
      return;
    }
    if (typeof val !== 'object') return;
    if (visited.has(val)) return;
    visited.add(val);

    if (val.$$typeof || typeof val.navigate === 'function') return;

    if (Array.isArray(val)) {
      if (val.length > 20 && val[0] && typeof val[0] === 'object' && ('article' in val[0] || 'comp' in val[0])) {
        return;
      }
      if (val.length <= 20) {
        val.forEach((v) => walk(v, depth + 1));
      }
      return;
    }

    for (const idCand of [val.id, val.ig_id, val.instagram_id, val.shortcode, val.permalink, val.url]) {
      if (typeof idCand === 'string' && idCand.trim() && igOcrMap && typeof igOcrMap === 'object') {
        const sc = idCand.match(/\/p\/([^/?#]+)/)?.[1];
        const hitEntry = igOcrMap[idCand.trim()] || (sc ? igOcrMap[sc] : null);
        const hitArr = Array.isArray(hitEntry) ? hitEntry : (hitEntry?.articles || hitEntry?.codes);
        if (Array.isArray(hitArr)) hitArr.forEach((c) => typeof c === 'string' && explicitCodes.push(c));
      }
    }
    for (const codeKey of ['related_articles', 'article_codes', 'fabric_codes', 'product_codes', 'codes']) {
      const rawList = val[codeKey];
      if (Array.isArray(rawList) && rawList.length > 0 && rawList.every((x) => typeof x === 'string')) {
        const upSet = new Set(rawList.map((x) => x.trim().toUpperCase()));
        const isDummy = Array.from(DUMMY_FALLBACK_CODES).every((d) => upSet.has(d));
        if (!isDummy) {
          rawList.forEach((c) => explicitCodes.push(c));
        }
      }
    }

    for (const tKey of [
      'title', 'subtitle', 'summary', 'content', 'body',
      'caption', 'description', 'text', 'article_text', 'markdown',
    ]) {
      if (typeof val[tKey] === 'string' && val[tKey].trim()) {
        texts.push(val[tKey]);
      }
    }

    for (const subKey of ['post', 'item', 'article', 'selectedPost', 'activePost', 'data']) {
      if (val[subKey] && typeof val[subKey] === 'object') {
        walk(val[subKey], depth + 1);
      }
    }
  };

  (Array.isArray(inputs) ? inputs : [inputs]).forEach((inp) => walk(inp, 0));
  return { combinedText: texts.join('\n'), explicitCodes };
}

export function extractVerifiedSwatchesFromInputs(inputs, index) {
  if (!index) return [];
  const { combinedText, explicitCodes } = collectTextsAndExplicitCodes(inputs);
  const seen = new Set();
  const matched = [];

  for (const rawCode of explicitCodes) {
    const hit = verifyStrictProseToken(rawCode, index, null);
    if (hit && hit.article && !seen.has(hit.article.toUpperCase())) {
      seen.add(hit.article.toUpperCase());
      matched.push(hit);
    }
  }

  if (combinedText.trim()) {
    const cleaned = stripProseNoise(combinedText);
    const allowNumeric = new Set();
    const labelRgx = /(?:품번|아티클|ART(?:ICLE)?|ITEM|CODE)\s*[:.#-]?\s*([0-9]{4,8})\b/gi;
    let lm;
    while ((lm = labelRgx.exec(cleaned)) !== null) {
      allowNumeric.add(lm[1]);
    }

    const tokens = cleaned.match(/[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*/g) || [];
    for (const tok of tokens) {
      const hit = verifyStrictProseToken(tok, index, allowNumeric);
      if (hit && hit.article) {
        const k = hit.article.toUpperCase();
        if (!seen.has(k)) {
          seen.add(k);
          matched.push(hit);
        }
      }
    }
  }

  return matched;
}

export function useStrictPostSwatches(inputs) {
  const { combinedText, explicitCodes } = useMemo(
    () => collectTextsAndExplicitCodes(inputs),
    [inputs]
  );
  const fingerprint = `${explicitCodes.join('|')}::${combinedText}`;
  const [swatches, setSwatches] = useState([]);

  useEffect(() => {
    if (!combinedText.trim() && explicitCodes.length === 0) {
      setSwatches([]);
      return;
    }
    let alive = true;
    const rawFrom = getRawFrom();
    if (!rawFrom) {
      setSwatches([]);
      return;
    }
    loadFullCatalogIndex(rawFrom)
      .then((idx) => {
        if (!alive) return;
        if (!idx) {
          setSwatches([]);
          return;
        }
        setSwatches(extractVerifiedSwatchesFromInputs([{ text: combinedText, codes: explicitCodes }], idx));
      })
      .catch(() => {
        if (alive) setSwatches([]);
      });
    return () => {
      alive = false;
    };
  }, [fingerprint]);

  return swatches;
}

function wrapArticleProductsQuery(builder, rawFrom) {
  const state = { candidateTokens: [], hasArticleFilter: false };

  const collectFromOr = (orStr) => {
    const parts = String(orStr || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const p of parts) {
      const m = p.match(/^article\.(?:eq|ilike)\.(.+)$/i);
      if (m) {
        const clean = m[1].replace(/^[%*"']+|[%*"']+$/g, '').trim();
        if (clean) {
          state.hasArticleFilter = true;
          state.candidateTokens.push(clean);
        }
      }
    }
  };

  const proxy = new Proxy(builder, {
    get(target, prop) {
      if (prop === 'then') {
        return (onFulfilled, onRejected) => {
          const run = async () => {
            if (!state.hasArticleFilter || state.candidateTokens.length === 0) {
              return { data: [], error: null, count: 0 };
            }
            const idx = await loadFullCatalogIndex(rawFrom);
            if (!idx) return { data: [], error: null, count: 0 };
            const seen = new Set();
            const out = [];
            for (const tok of state.candidateTokens) {
              const hit = verifyStrictProseToken(tok, idx, null);
              if (hit && hit.article && !seen.has(hit.article.toUpperCase())) {
                seen.add(hit.article.toUpperCase());
                out.push(hit);
              }
            }
            return { data: out, error: null, count: out.length };
          };
          return run().then(onFulfilled, onRejected);
        };
      }
      if (prop === 'catch') return (fn) => proxy.then(undefined, fn);
      if (prop === 'finally') {
        return (fn) =>
          proxy.then(
            (v) => Promise.resolve(fn?.()).then(() => v),
            (e) => Promise.resolve(fn?.()).then(() => { throw e; })
          );
      }

      const val = Reflect.get(target, prop, target);
      if (typeof val === 'function') {
        return (...args) => {
          if ((prop === 'eq' || prop === 'ilike') && args[0] === 'article' && typeof args[1] === 'string') {
            const clean = args[1].replace(/^[%*]+|[%*]+$/g, '').trim();
            if (clean) {
              state.hasArticleFilter = true;
              state.candidateTokens.push(clean);
            }
          } else if (prop === 'in' && args[0] === 'article' && Array.isArray(args[1])) {
            state.hasArticleFilter = true;
            args[1].forEach((v) => {
              if (typeof v === 'string' && v.trim()) state.candidateTokens.push(v.trim());
            });
          } else if (prop === 'or' && typeof args[0] === 'string') {
            collectFromOr(args[0]);
          }
          try {
            val.apply(target, args);
          } catch {}
          return proxy;
        };
      }
      return val;
    },
  });
  return proxy;
}

export function scopeSupabaseForArticles(baseClient) {
  if (!baseClient) return baseClient;
  const rawFrom = getRawFrom(baseClient);
  return new Proxy(baseClient, {
    get(target, prop) {
      if (prop === 'from') {
        return (table) => {
          if (table === 'products') {
            const qb = rawFrom('products');
            const origSelect = qb.select.bind(qb);
            qb.select = (...selArgs) => wrapArticleProductsQuery(origSelect(...selArgs), rawFrom);
            return qb;
          }
          return target.from(table);
        };
      }
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}
