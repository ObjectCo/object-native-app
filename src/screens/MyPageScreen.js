import React, { useContext } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppContext } from '../contexts/AppContext';

export default function MyPageScreen({ navigation }) {
  const { profile, logout } = useContext(AppContext);

  const menuSections = [
    {
      title: '활동',
      items: ['채팅 내역', 'AI 채팅', '즐겨찾기 매장', '스크랩 아이템', '내 활동', '이벤트']
    },
    {
      title: '설정',
      items: ['배송지 관리', '브랜드 정보 관리', '계좌 정보 관리', '설정']
    },
    {
      title: '앱',
      items: ['개인정보 보호방침', '이용약관']
    }
  ];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#ffffff' }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 50 }}>
        
        {/* 상단 타이틀 */}
        <View style={styles.header}>
          <Text style={styles.mainTitle}>My</Text>
          <Text style={styles.subTitle}>마이페이지</Text>
        </View>

        {/* 프로필 섹션 */}
        <View style={styles.profileSection}>
          <View style={styles.profileInfo}>
            <View style={styles.avatar}><Text style={styles.avatarText}>{profile?.name ? profile.name.charAt(0) : 'C'}</Text></View>
            <View>
              <Text style={styles.profileName}>{profile?.name || '사용자'}</Text>
              <Text style={styles.profileId}>{profile?.phone || '010-0000-0000'}</Text>
            </View>
          </View>
          <TouchableOpacity style={styles.editBtn}>
            <Text style={styles.editBtnText}>프로필 수정</Text>
          </TouchableOpacity>
        </View>

        {/* 레벨 & 포인트 박스 */}
        <View style={styles.levelBox}>
          <View style={styles.levelHeader}>
            <Text style={styles.levelTitle}>🧶 실뭉치</Text>
            <Text style={styles.levelValue}>Lv.1</Text>
          </View>
          <View style={styles.progressBarBg}>
            <View style={[styles.progressBarFill, { width: '20%' }]} />
          </View>
          <View style={styles.pointRow}>
            <Text style={styles.pointText}>4 🥝</Text>
            <Text style={styles.pointText}>다음 80 🥝</Text>
          </View>
        </View>

        {/* 활동 통계 블랙 박스 */}
        <View style={styles.statsBox}>
          <View style={styles.statItem}>
            <Text style={styles.statNum}>0</Text>
            <Text style={styles.statLabel}>찜</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statNum}>0</Text>
            <Text style={styles.statLabel}>게시글</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statNum}>0</Text>
            <Text style={styles.statLabel}>매장</Text>
          </View>
        </View>

        {/* 하단 메뉴 리스트 */}
        {menuSections.map((section, idx) => (
          <View key={idx} style={styles.menuSection}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            {section.items.map((item, itemIdx) => (
              <TouchableOpacity key={itemIdx} style={styles.menuItem}>
                <Text style={styles.menuItemText}>{item}</Text>
                <Ionicons name="chevron-forward" size={18} color="#cbd5e1" />
              </TouchableOpacity>
            ))}
          </View>
        ))}

        {/* 로그아웃 버튼 */}
        <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
          <Text style={styles.logoutBtnText}>로그아웃</Text>
        </TouchableOpacity>

      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 25, paddingTop: 10, marginBottom: 20 },
  mainTitle: { fontSize: 32, fontWeight: '900', fontStyle: 'italic', color: '#0f172a' },
  subTitle: { fontSize: 13, color: '#94a3b8' },
  
  profileSection: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 25, marginBottom: 25 },
  profileInfo: { flexDirection: 'row', alignItems: 'center', gap: 15 },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#0f172a', justifyContent: 'center', alignItems: 'center' },
  avatarText: { color: '#fff', fontSize: 24, fontWeight: 'bold' },
  profileName: { fontSize: 20, fontWeight: '900', color: '#0f172a' },
  profileId: { fontSize: 13, color: '#64748b', marginTop: 2 },
  editBtn: { borderWidth: 1, borderColor: '#0f172a', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 4 },
  editBtnText: { fontSize: 12, fontWeight: '800', color: '#0f172a' },

  levelBox: { backgroundColor: '#f8fafc', marginHorizontal: 25, padding: 20, borderRadius: 12, marginBottom: 15 },
  levelHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  levelTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  levelValue: { fontSize: 14, fontWeight: '700', color: '#64748b' },
  progressBarBg: { height: 6, backgroundColor: '#e2e8f0', borderRadius: 3, marginBottom: 8 },
  progressBarFill: { height: '100%', backgroundColor: '#0f172a', borderRadius: 3 },
  pointRow: { flexDirection: 'row', justifyContent: 'space-between' },
  pointText: { fontSize: 12, color: '#64748b', fontWeight: '600' },

  statsBox: { backgroundColor: '#0f172a', marginHorizontal: 25, paddingVertical: 24, borderRadius: 12, flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center', marginBottom: 30 },
  statItem: { alignItems: 'center', flex: 1 },
  statNum: { fontSize: 20, fontWeight: '900', color: '#fff', marginBottom: 4 },
  statLabel: { fontSize: 12, color: '#94a3b8' },
  statDivider: { width: 1, height: 30, backgroundColor: '#334155' },

  menuSection: { marginBottom: 20 },
  sectionTitle: { fontSize: 12, fontWeight: '700', color: '#64748b', paddingHorizontal: 25, marginBottom: 10 },
  menuItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16, paddingHorizontal: 25, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  menuItemText: { fontSize: 15, fontWeight: '600', color: '#1e293b' },
  
  logoutBtn: { marginHorizontal: 25, marginTop: 20, paddingVertical: 16, backgroundColor: '#f1f5f9', borderRadius: 12, alignItems: 'center' },
  logoutBtnText: { color: '#64748b', fontSize: 15, fontWeight: '700' }
});