import { useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { cleanObjArticle, sanitizeObjRecord } from './cleanArticle';

export const CUSTOM_BOARD_KEY = '@object_custom_moodboard_v2';
const LEGACY_BOARD_KEY = '@object_custom_moodboard_v1';
const BOARD_SEEDED_KEY = '@object_moodboard_seeded_v2';
export const SAVED_PAIRINGS_KEY = '@object_saved_pairings_v1';

let memPinned = [];
let memPairings = [];
let memSeeded = false;
let hydrated = false;
const listeners = new Set();

function emit() {
  listeners.forEach((fn) => {
    try { fn(); } catch {}
  });
}

export async function hydrateMoodboardStore() {
  if (hydrated) return { pinned: memPinned, pairings: memPairings, seeded: memSeeded };
  hydrated = true;
  try {
    const [rawV2, rawLegacy, rawPair, rawSeeded] = await Promise.all([
      AsyncStorage.getItem(CUSTOM_BOARD_KEY),
      AsyncStorage.getItem(LEGACY_BOARD_KEY),
      AsyncStorage.getItem(SAVED_PAIRINGS_KEY),
      AsyncStorage.getItem(BOARD_SEEDED_KEY),
    ]);
    if (rawV2) {
      memPinned = JSON.parse(rawV2) || [];
    } else if (rawLegacy) {
      memPinned = JSON.parse(rawLegacy) || [];
      await AsyncStorage.setItem(CUSTOM_BOARD_KEY, JSON.stringify(memPinned)).catch(() => {});
    }
    if (rawPair) memPairings = JSON.parse(rawPair) || [];
    memSeeded = rawSeeded === '1' || memPinned.length > 0;
    emit();
  } catch {}
  return { pinned: memPinned, pairings: memPairings, seeded: memSeeded };
}

hydrateMoodboardStore();

export async function seedBoardOnceFromCartAndFavs(cart = [], favorites = []) {
  await hydrateMoodboardStore();
  if (memSeeded) return memPinned;
  memSeeded = true;
  await AsyncStorage.setItem(BOARD_SEEDED_KEY, '1').catch(() => {});

  if (memPinned.length > 0) return memPinned;
  const seedMap = new Map();
  [...(Array.isArray(cart) ? cart : []), ...(Array.isArray(favorites) ? favorites : [])].forEach((raw) => {
    const clean = sanitizeObjRecord(raw);
    const code = cleanObjArticle(clean?.article || '').toUpperCase();
    if (code && !seedMap.has(code)) {
      seedMap.set(code, {
        ...clean,
        article: code,
        project: clean?.project || '기본 보관함',
        pinnedAt: new Date().toISOString(),
      });
    }
  });
  if (seedMap.size > 0) {
    memPinned = Array.from(seedMap.values()).slice(0, 50);
    emit();
    await AsyncStorage.setItem(CUSTOM_BOARD_KEY, JSON.stringify(memPinned)).catch(() => {});
  }
  return memPinned;
}

export async function pinItemToMoodboard(rawProd, folderName = '기본 보관함') {
  await hydrateMoodboardStore();
  const clean = sanitizeObjRecord(rawProd);
  const code = cleanObjArticle(clean?.article || '').toUpperCase();
  if (!code) return memPinned;

  memSeeded = true;
  memPinned = [
    { ...clean, article: code, project: clean?.project || folderName, pinnedAt: new Date().toISOString() },
    ...memPinned.filter((x) => cleanObjArticle(x?.article || '').toUpperCase() !== code),
  ].slice(0, 60);

  emit();
  await Promise.all([
    AsyncStorage.setItem(CUSTOM_BOARD_KEY, JSON.stringify(memPinned)),
    AsyncStorage.setItem(BOARD_SEEDED_KEY, '1'),
  ]).catch(() => {});
  return memPinned;
}

export async function unpinItemFromMoodboard(articleCode) {
  await hydrateMoodboardStore();
  const code = cleanObjArticle(articleCode || '').toUpperCase();
  memSeeded = true;
  memPinned = memPinned.filter((x) => cleanObjArticle(x?.article || '').toUpperCase() !== code);
  emit();
  await Promise.all([
    AsyncStorage.setItem(CUSTOM_BOARD_KEY, JSON.stringify(memPinned)),
    AsyncStorage.setItem(BOARD_SEEDED_KEY, '1'),
  ]).catch(() => {});
  return memPinned;
}

export async function removeMultipleFromMoodboard(codes = []) {
  await hydrateMoodboardStore();
  const removeSet = new Set(codes.map((c) => cleanObjArticle(c || '').toUpperCase()));
  memSeeded = true;
  memPinned = memPinned.filter((x) => !removeSet.has(cleanObjArticle(x?.article || '').toUpperCase()));
  emit();
  await Promise.all([
    AsyncStorage.setItem(CUSTOM_BOARD_KEY, JSON.stringify(memPinned)),
    AsyncStorage.setItem(BOARD_SEEDED_KEY, '1'),
  ]).catch(() => {});
  return memPinned;
}

export async function clearAllMoodboardItems() {
  await hydrateMoodboardStore();
  memSeeded = true;
  memPinned = [];
  emit();
  await Promise.all([
    AsyncStorage.setItem(CUSTOM_BOARD_KEY, JSON.stringify([])),
    AsyncStorage.setItem(BOARD_SEEDED_KEY, '1'),
  ]).catch(() => {});
  return [];
}

export async function togglePinInMoodboard(rawProd, folderName = '기본 보관함') {
  await hydrateMoodboardStore();
  const code = cleanObjArticle(rawProd?.article || '').toUpperCase();
  if (!code) return false;
  const exists = memPinned.some((x) => cleanObjArticle(x?.article || '').toUpperCase() === code);
  if (exists) {
    await unpinItemFromMoodboard(code);
    return false;
  }
  await pinItemToMoodboard(rawProd, folderName);
  return true;
}

export async function savePairingRecipe({
  fabric,
  trim,
  garmentTag = '셔츠·블라우스',
  buttonMm = '18mm',
  fabricZoom = 1,
}) {
  await hydrateMoodboardStore();
  if (!fabric && !trim) return memPairings;
  const fab = fabric ? { ...sanitizeObjRecord(fabric), article: cleanObjArticle(fabric.article).toUpperCase() } : null;
  const trm = trim ? { ...sanitizeObjRecord(trim), article: cleanObjArticle(trim.article).toUpperCase() } : null;
  const pairKey = `${fab?.article || 'NONE'}__${trm?.article || 'NONE'}__${garmentTag}`;

  const recipe = {
    id: `PAIR-${Date.now()}`,
    pairKey,
    garmentTag,
    buttonMm,
    fabricZoom,
    fabric: fab
      ? {
          article: fab.article,
          thumb: fab.thumb || fab.labelPhoto || null,
          comp: fab.comp || '',
          price: Number(fab.price || fab.priceNum || 0),
          supplier: fab.supplier || 'OBJECT',
          item_category: fab.item_category || 'fabric',
        }
      : null,
    trim: trm
      ? {
          article: trm.article,
          thumb: trm.thumb || trm.labelPhoto || null,
          sub_category: trm.sub_category || '',
          comp: trm.comp || '',
          price: Number(trm.price || trm.priceNum || 0),
          size_spec: trm.size_spec || '',
          size_options: trm.size_options || [],
          item_category: trm.item_category || 'button',
        }
      : null,
    createdAt: new Date().toISOString(),
  };

  memPairings = [recipe, ...memPairings.filter((p) => p.pairKey !== pairKey)].slice(0, 25);
  emit();
  await AsyncStorage.setItem(SAVED_PAIRINGS_KEY, JSON.stringify(memPairings)).catch(() => {});
  return memPairings;
}

export async function removePairingRecipe(recipeId) {
  await hydrateMoodboardStore();
  memPairings = memPairings.filter((p) => p.id !== recipeId);
  emit();
  await AsyncStorage.setItem(SAVED_PAIRINGS_KEY, JSON.stringify(memPairings)).catch(() => {});
  return memPairings;
}

export function useMoodboardStore() {
  const [, setTick] = useState(0);
  useEffect(() => {
    hydrateMoodboardStore();
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);

  const isPinned = (articleCode) => {
    const code = cleanObjArticle(articleCode || '').toUpperCase();
    return Boolean(code) && memPinned.some((x) => cleanObjArticle(x?.article || '').toUpperCase() === code);
  };

  return {
    customPinned: memPinned,
    savedPairings: memPairings,
    isPinned,
    seedBoardOnceFromCartAndFavs,
    pinItemToMoodboard,
    unpinItemFromMoodboard,
    removeMultipleFromMoodboard,
    clearAllMoodboardItems,
    togglePinInMoodboard,
    savePairingRecipe,
    removePairingRecipe,
  };
}
