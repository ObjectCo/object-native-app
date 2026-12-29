import React, { useContext, useState, useMemo } from 'react';
import {
  View, Text, Modal, TouchableOpacity, ScrollView, StyleSheet, SafeAreaView, Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { AppContext } from '../contexts/AppContext';
import { cleanObjArticle } from '../utils/cleanArticle';
import { useLiveNotifications } from '../utils/liveNotifStore';

const stripLeadingEmoji = (s) => String(s || '').replace(/^[^\w가-힣A-Za-z0-9\[]+\s*/, '').trim();

const sanitizeNotifText = (raw = '') =>
  String(raw || '')
    .replace(/\b(OBJ[A-Z0-9-]*)\s*[\(\（][^)\）]*[\)\）]/gi, (_, code) => cleanObjArticle(code))
    .replace(/\[(?:원단|자재|단추):\s*([A-Za-z0-9_#/-]+)\s*\]/g, (_, code) => cleanObjArticle(code))
    .trim();

const formatNotifTime = (dateInput) => {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  const datePart = d.toLocaleDateString('ko-KR');
  if (diffMin < 1) return `방금 전 · ${datePart}`;
  if (diffMin < 60) return `${diffMin}분 전 · ${datePart}`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}시간 전 · ${datePart}`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}일 전 · ${datePart}`;
  return d.toLocaleString('ko-KR');
};

const FILTER_TABS = [
  { key: 'ALL', label: '전체' },
  { key: 'UNREAD', label: '안 읽음' },
  { key: 'ORDER', label: '발주·스팟' },
  { key: 'MEETING', label: '쇼룸예약' },
  { key: 'LOUNGE', label: '라운지' },
];

export default function NotificationCenterModal({ visible, onClose, navigation }) {
  const { notifications = [], markAllNotifsRead, clearNotifications } = useContext(AppContext);
  const { liveNotifs = [], markAllLiveNotifsRead, clearLiveNotifications } = useLiveNotifications();
  const [activeFilter, setActiveFilter] = useState('ALL');

  const mergedNotifications = useMemo(() => {
    const map = new Map();
    [...liveNotifs, ...notifications].forEach((n) => {
      if (n?.id && !map.has(String(n.id))) map.set(String(n.id), n);
    });
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
  }, [liveNotifs, notifications]);

  const filteredNotifs = useMemo(() => {
    return mergedNotifications.filter((n) => {
      const tp = String(n?.type || '').toUpperCase();
      if (activeFilter === 'UNREAD') return !n?.read;
      if (activeFilter === 'ORDER') return tp === 'ORDER' || tp === 'SPOT' || tp === 'HOLD';
      if (activeFilter === 'MEETING') return tp === 'MEETING' || tp === 'RESERVATION';
      if (activeFilter === 'LOUNGE') return tp === 'COMMENT' || tp === 'REPLY' || tp === 'LOUNGE' || tp === 'POST';
      return true;
    });
  }, [mergedNotifications, activeFilter]);

  if (!visible) return null;

  const markBothRead = () => {
    markAllNotifsRead?.();
    markAllLiveNotifsRead?.();
  };

  const getIcon = (rawType) => {
    const type = String(rawType || '').toUpperCase();
    if (type === 'SPOT' || type === 'HOLD') return { name: 'flash-outline', color: '#059669', bg: '#ECFDF5' };
    if (type === 'ORDER') return { name: 'cube-outline', color: '#EA580C', bg: '#FFF4ED' };
    if (type === 'MEETING' || type === 'RESERVATION') return { name: 'calendar-outline', color: '#059669', bg: '#ECFDF5' };
    if (type === 'COMMENT' || type === 'REPLY' || type === 'LOUNGE' || type === 'POST') {
      return { name: 'chatbubble-ellipses-outline', color: '#2563EB', bg: '#EFF6FF' };
    }
    return { name: 'notifications-outline', color: '#374151', bg: '#F3F4F6' };
  };

  const handlePressNotif = (n) => {
    Haptics.selectionAsync();
    markBothRead();
    onClose();
    if (!navigation) return;

    const tp = String(n?.type || '').toUpperCase();
    if (tp === 'ORDER') navigation.navigate('History');
    else if (tp === 'MEETING' || tp === 'RESERVATION') navigation.navigate('Reservation');
    else if (tp === 'CART') navigation.navigate('Cart');
    else if ((tp === 'SPOT' || tp === 'HOLD' || tp === 'PRODUCT') && n?.article) {
      navigation.navigate('Search', { externalSearch: cleanObjArticle(n.article) });
    } else if (n?.post) {
      navigation.navigate('PostDetail', { post: n.post });
    }
  };

  const unreadCnt = mergedNotifications.filter((n) => !n.read).length;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={st.container}>
        <View style={st.header}>
          <TouchableOpacity onPress={() => { markBothRead(); onClose(); }} style={{ padding: 4 }}>
            <Ionicons name="close" size={24} color="#111827" />
          </TouchableOpacity>
          <Text style={st.headerTitle}>알림 센터 {unreadCnt > 0 ? `(${unreadCnt})` : ''}</Text>
          {mergedNotifications.length > 0 ? (
            <TouchableOpacity
              onPress={() =>
                Alert.alert('알림 전체 삭제', '수신된 모든 알림 기록을 삭제할까요?', [
                  { text: '취소', style: 'cancel' },
                  {
                    text: '전체 삭제',
                    style: 'destructive',
                    onPress: () => {
                      clearNotifications?.();
                      clearLiveNotifications?.();
                    },
                  },
                ])
              }
              style={{ padding: 4 }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#6B7280' }}>전체 삭제</Text>
            </TouchableOpacity>
          ) : (
            <View style={{ width: 52 }} />
          )}
        </View>

        {mergedNotifications.length > 0 && (
          <View style={st.filterBar}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 6 }}>
              {FILTER_TABS.map((tab) => {
                const on = activeFilter === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    style={[st.filterChip, on && st.filterChipOn]}
                    onPress={() => { Haptics.selectionAsync(); setActiveFilter(tab.key); }}
                  >
                    <Text style={[st.filterChipTxt, on && { color: '#FFFFFF' }]}>
                      {tab.key === 'UNREAD' && unreadCnt > 0 ? `안 읽음 (${unreadCnt})` : tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {filteredNotifs.length === 0 ? (
          <View style={st.emptyBox}>
            <Ionicons name="notifications-off-outline" size={44} color="#D1D5DB" />
            <Text style={st.emptyTitle}>
              {activeFilter === 'ALL' ? '수신된 알림이 없습니다' : '해당 분류의 알림이 없습니다'}
            </Text>
            <Text style={st.emptySub}>발주 출고·송장 안내, 24H 스팟 홀딩 만료, 쇼룸 미팅 알림이 이곳에 기록됩니다.</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
            {filteredNotifs.map((n) => {
              const ic = getIcon(n.type);
              const cleanTitle = sanitizeNotifText(stripLeadingEmoji(n.title));
              const cleanBody = sanitizeNotifText(n.body);
              const timeStr = formatNotifTime(n.createdAt);

              return (
                <TouchableOpacity
                  key={n.id}
                  style={[st.card, !n.read && st.cardUnread]}
                  activeOpacity={0.85}
                  onPress={() => handlePressNotif(n)}
                >
                  <View style={[st.iconCircle, { backgroundColor: ic.bg }]}>
                    <Ionicons name={ic.name} size={18} color={ic.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={st.title}>{cleanTitle}</Text>
                      {!n.read && <View style={st.dot} />}
                    </View>
                    {cleanBody ? <Text style={st.body}>{cleanBody}</Text> : null}
                    {timeStr ? <Text style={st.time}>{timeStr}</Text> : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#EAECEF' },
  headerTitle: { fontSize: 15.5, fontWeight: '800', color: '#111827' },
  filterBar: { backgroundColor: '#FFFFFF', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#EAECEF' },
  filterChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 15, backgroundColor: '#F3F4F6' },
  filterChipOn: { backgroundColor: '#111827' },
  filterChipTxt: { fontSize: 12, fontWeight: '700', color: '#4B5563' },
  emptyBox: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#374151', marginTop: 12 },
  emptySub: { fontSize: 12.5, color: '#6B7280', textAlign: 'center', marginTop: 6, lineHeight: 19 },
  card: { flexDirection: 'row', backgroundColor: '#FFFFFF', borderRadius: 12, padding: 14, marginBottom: 8, borderWidth: 1, borderColor: '#EAECEF', gap: 12 },
  cardUnread: { borderColor: '#FED7AA', backgroundColor: '#FFFBF7' },
  iconCircle: { width: 38, height: 38, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  title: { fontSize: 13.5, fontWeight: '700', color: '#111827', flex: 1, marginRight: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#F97316' },
  body: { fontSize: 12.5, color: '#4B5563', marginTop: 3, lineHeight: 18 },
  time: { fontSize: 11, color: '#9CA3AF', marginTop: 6 },
});
