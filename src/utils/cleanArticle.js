export function cleanObjArticle(val = '') {
  const s = String(val ?? '').trim();
  if (!/^OBJ/i.test(s)) return s;
  return s
    .replace(/\s*[\(\（][^)\）]*[\)\）]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const FIBER_KO_DICT = [
  [/\borganic\s*cotton\b/gi, '오가닉 코튼'],
  [/\brecycled\s*polyester\b/gi, '리사이클 폴리에스터'],
  [/\brecycled\s*nylon\b/gi, '리사이클 나일론'],
  [/\btriacetate\b|\bcta\b/gi, '트리아세테이트'],
  [/\bacetate\b|\bca\b/gi, '아세테이트'],
  [/\bpolyurethane\b|\belastane\b|\bspandex\b|\bel\b|\bpu\b/gi, '폴리우레탄'],
  [/\bpolyester\b|\bpes\b|\bpe\b/gi, '폴리에스터'],
  [/\bcotton\b|\bco\b/gi, '면'],
  [/\bnylon\b|\bpolyamide\b|\bpa\b|\bny\b/gi, '나일론'],
  [/\brayon\b|\bviscose\b|\bvi\b|\bra\b/gi, '레이온'],
  [/\blyocell\b|\btencel\b|\blyo\b|\bcl\b/gi, '라이오셀(텐셀)'],
  [/\bmodal\b|\bcmd\b|\bmd\b/gi, '모달'],
  [/\bcupra\b|\bcupro\b|\bcu\b/gi, '큐프라'],
  [/\blinen\b|\bli\b/gi, '린넨'],
  [/\bramie\b/gi, '라미'],
  [/\bhemp\b|\bha\b/gi, '헴프'],
  [/\bcashmere\b|\bws\b/gi, '캐시미어'],
  [/\bwool\b|\bwo\b/gi, '울'],
  [/\bsilk\b|\bse\b/gi, '실크'],
  [/\bacrylic\b|\bac\b/gi, '아크릴'],
  [/\bhorn\s*button\b/gi, '천연 소뿔 단추'],
  [/\bwood\s*button\b/gi, '천연 우드 단추'],
  [/\bshell\s*button\b/gi, '천연 자개 단추'],
  [/\bnut\s*button\b/gi, '천연 너트 단추'],
  [/\burea\s*button\b/gi, '유레아 단추'],
  [/\bplastic\s*button\b|\bpoly(?:ester)?\s*button\b/gi, '폴리 단추'],
  [/\bmetal\s*button\b/gi, '금속 단추'],
];

export function normalizeBlendComp(comp = '') {
  if (!comp || typeof comp !== 'string') return comp || '';
  return comp
    .replace(/\r\n/g, '\n')
    .replace(/%\s*,?\s*(?=[A-Za-z가-힣])/g, '%, ')
    .split(/\n+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function translateFullBlendComp(comp = '', lang = 'KO') {
  const norm = normalizeBlendComp(comp);
  if (!norm) return '';
  if (String(lang || 'KO').toUpperCase() !== 'KO') return norm;

  return norm
    .split(/\s*,\s*|\s*\/\s*/)
    .map((segment) => {
      let s = segment.trim();
      if (!s) return '';
      s = s
        .replace(/^C\s*(\d{1,3}(?:\.\d+)?\s*%)$/i, '면 $1')
        .replace(/^P\s*(\d{1,3}(?:\.\d+)?\s*%)$/i, '폴리에스터 $1')
        .replace(/^N\s*(\d{1,3}(?:\.\d+)?\s*%)$/i, '나일론 $1')
        .replace(/^W\s*(\d{1,3}(?:\.\d+)?\s*%)$/i, '울 $1')
        .replace(/^L\s*(\d{1,3}(?:\.\d+)?\s*%)$/i, '린넨 $1')
        .replace(/^R\s*(\d{1,3}(?:\.\d+)?\s*%)$/i, '레이온 $1');

      for (const [rgx, koName] of FIBER_KO_DICT) {
        s = s.replace(rgx, koName);
      }
      return s.replace(/\s{2,}/g, ' ').trim();
    })
    .filter(Boolean)
    .join(', ');
}

export function formatFabricWeight(raw = '') {
  if (raw === null || raw === undefined) return '';
  const s = String(raw).trim();
  if (!s || s === '0') return '';
  if (s === '-') return '-';

  if (/g\s*\/\s*y(?:d|ard)?\b/i.test(s) || /\boz\b/i.test(s)) {
    return s.replace(/m2\b/gi, 'm²').replace(/㎡/g, 'm²');
  }

  if (/^\d+(?:\.\d+)?(?:\s*[~-]\s*\d+(?:\.\d+)?)?$/.test(s)) {
    return `${s.replace(/\s+/g, '')}g/m²`;
  }

  const m = s.match(
    /^(\d+(?:\.\d+)?(?:\s*[~-]\s*\d+(?:\.\d+)?)?)\s*(?:g\s*\/\s*m(?:2|²)|g\s*\/\s*㎡|gsm|g)\s*$/i
  );
  if (m) {
    return `${m[1].replace(/\s+/g, '')}g/m²`;
  }

  return s
    .replace(/(\d+(?:\.\d+)?)\s*(?:g\s*\/\s*m2|g\s*\/\s*㎡|gsm)\b/gi, '$1g/m²')
    .replace(/㎡/g, 'm²');
}

export function sanitizeObjRecord(item) {
  if (!item || typeof item !== 'object') return item;
  const next = { ...item };
  for (const key of ['article', 'article_number', 'articleNumber', 'obj_code', 'product_name', 'productName']) {
    if (typeof next[key] === 'string' && /^OBJ/i.test(next[key].trim())) {
      next[key] = cleanObjArticle(next[key]);
    }
  }
  if (typeof next.comp === 'string' && next.comp.trim()) {
    next.comp = normalizeBlendComp(next.comp);
  }
  if (next.weight !== undefined && next.weight !== null) {
    const cat = String(next.item_category || 'fabric').toLowerCase();
    if (cat !== 'button' && cat !== 'accessory') {
      next.weight = formatFabricWeight(next.weight);
    }
  }
  return next;
}
