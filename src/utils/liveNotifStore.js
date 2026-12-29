import { useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const LIVE_NOTIF_KEY = '@object_live_notifs_v1';
let memNotifs = [];
let loaded = false;
const subs = new Set();

function notifySubs() {
  subs.forEach((cb) => {
    try { cb(); } catch {}
  });
}

export async function hydrateLiveNotifs() {
  if (loaded) return memNotifs;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(LIVE_NOTIF_KEY);
    if (raw) memNotifs = JSON.parse(raw) || [];
    notifySubs();
  } catch {}
  return memNotifs;
}

hydrateLiveNotifs();

export async function pushLiveNotification(notif) {
  await hydrateLiveNotifs();
  if (!notif?.id || memNotifs.some((n) => n.id === String(notif.id))) return;

  const entry = {
    id: String(notif.id),
    type: notif.type || 'ORDER',
    title: notif.title || '오브젝트텍스 알림',
    body: notif.body || '',
    article: notif.article || '',
    read: false,
    createdAt: notif.createdAt || new Date().toISOString(),
  };

  memNotifs = [entry, ...memNotifs].slice(0, 60);
  notifySubs();
  await AsyncStorage.setItem(LIVE_NOTIF_KEY, JSON.stringify(memNotifs)).catch(() => {});
}

export async function markAllLiveNotifsRead() {
  await hydrateLiveNotifs();
  if (!memNotifs.some((n) => !n.read)) return;
  memNotifs = memNotifs.map((n) => ({ ...n, read: true }));
  notifySubs();
  await AsyncStorage.setItem(LIVE_NOTIF_KEY, JSON.stringify(memNotifs)).catch(() => {});
}

export async function clearLiveNotifications() {
  memNotifs = [];
  notifySubs();
  await AsyncStorage.setItem(LIVE_NOTIF_KEY, JSON.stringify([])).catch(() => {});
}

export function useLiveNotifications() {
  const [, setVer] = useState(0);
  useEffect(() => {
    hydrateLiveNotifs();
    const cb = () => setVer((v) => v + 1);
    subs.add(cb);
    return () => subs.delete(cb);
  }, []);

  return {
    liveNotifs: memNotifs,
    unreadLiveCount: memNotifs.filter((n) => !n.read).length,
    pushLiveNotification,
    markAllLiveNotifsRead,
    clearLiveNotifications,
  };
}
