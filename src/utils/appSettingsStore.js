import { useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';

export const APP_SETTINGS_KEY = '@object_app_settings_v1';

export const DEFAULT_APP_SETTINGS = {
  pushMaster: true,
  pushOrderStatus: true,
  pushSpotHold: true,
  pushMeetingReminder: true,
  pushLoungeReply: true,
  pushMarketing: false,
  marketingUpdatedAt: '',
  quietHoursEnabled: false,
  quietStartHour: 21,
  quietEndHour: 8,
  defaultFabricUnit: 'M',
  defaultIncludeVat: true,
  compDisplayMode: 'KO',
  videoAutoPlay: 'ALWAYS',
  hapticEnabled: true,
};

let memSettings = { ...DEFAULT_APP_SETTINGS };
let hydrated = false;
const listeners = new Set();

const origHaptics = {
  selectionAsync: Haptics?.selectionAsync?.bind(Haptics),
  impactAsync: Haptics?.impactAsync?.bind(Haptics),
  notificationAsync: Haptics?.notificationAsync?.bind(Haptics),
};

function installGlobalHapticGuard() {
  try {
    if (origHaptics.selectionAsync) {
      Haptics.selectionAsync = (...args) =>
        memSettings.hapticEnabled ? origHaptics.selectionAsync(...args) : Promise.resolve();
    }
    if (origHaptics.impactAsync) {
      Haptics.impactAsync = (...args) =>
        memSettings.hapticEnabled ? origHaptics.impactAsync(...args) : Promise.resolve();
    }
    if (origHaptics.notificationAsync) {
      Haptics.notificationAsync = (...args) =>
        memSettings.hapticEnabled ? origHaptics.notificationAsync(...args) : Promise.resolve();
    }
  } catch {}
}

installGlobalHapticGuard();

function emit() {
  listeners.forEach((fn) => {
    try { fn(); } catch {}
  });
}

export async function hydrateAppSettings() {
  if (hydrated) return memSettings;
  hydrated = true;
  try {
    const raw = await AsyncStorage.getItem(APP_SETTINGS_KEY);
    if (raw) {
      memSettings = { ...DEFAULT_APP_SETTINGS, ...(JSON.parse(raw) || {}) };
      emit();
    }
  } catch {}
  return memSettings;
}

hydrateAppSettings();

export function getAppSettingsSnapshot() {
  return memSettings;
}

export function subscribeAppSettings(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function shouldAllowNotificationBySettings(notifType = 'ORDER') {
  const s = memSettings;
  if (!s.pushMaster) return false;

  if (s.quietHoursEnabled) {
    const hr = new Date().getHours();
    const inQuiet =
      s.quietStartHour > s.quietEndHour
        ? hr >= s.quietStartHour || hr < s.quietEndHour
        : hr >= s.quietStartHour && hr < s.quietEndHour;
    if (inQuiet) return false;
  }

  const tp = String(notifType || '').toUpperCase();
  if (tp === 'ORDER' || tp === 'STAFF_ORDER') return Boolean(s.pushOrderStatus);
  if (tp === 'HOLD' || tp === 'SPOT') return Boolean(s.pushSpotHold);
  if (tp === 'MEETING' || tp === 'RESERVATION') return Boolean(s.pushMeetingReminder);
  if (tp === 'COMMENT' || tp === 'REPLY' || tp === 'LOUNGE' || tp === 'POST') return Boolean(s.pushLoungeReply);
  if (tp === 'MARKETING' || tp === 'TREND') return Boolean(s.pushMarketing);
  return true;
}

export function triggerAppHaptic(type = 'selection') {
  if (!memSettings.hapticEnabled) return;
  if (type === 'success' && origHaptics.notificationAsync) {
    origHaptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  } else if (type === 'light' && origHaptics.impactAsync) {
    origHaptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  } else if (origHaptics.selectionAsync) {
    origHaptics.selectionAsync().catch(() => {});
  }
}

export async function updateAppSettings(patch = {}) {
  await hydrateAppSettings();
  memSettings = { ...memSettings, ...patch };
  emit();
  await AsyncStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(memSettings)).catch(() => {});
  return memSettings;
}

export async function resetAppSettings() {
  memSettings = { ...DEFAULT_APP_SETTINGS };
  emit();
  await AsyncStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(memSettings)).catch(() => {});
  return memSettings;
}

export function useAppSettings() {
  const [, setTick] = useState(0);
  useEffect(() => {
    hydrateAppSettings();
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);

  return {
    settings: memSettings,
    updateAppSettings,
    resetAppSettings,
  };
}
