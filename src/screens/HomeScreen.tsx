import React, { useContext } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, SafeAreaView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { AppContext } from '../contexts/AppContext';
import { theme, globalStyles as styles } from '../theme';
import ConciergeFAB from '../components/ConciergeFAB';

// 💡 홈 화면 전용 다국어 사전
const i18n = {
  KO: { welcome: '환영합니다!', sub: '프리미엄 원단 소싱을 지금 시작해보세요.', scan: '원단 QR 스캔하기', cart: '장바구니', history: '과거 내역', count: '건' },
  EN: { welcome: 'Welcome!', sub: 'Start your premium fabric sourcing now.', scan: 'Scan Fabric QR', cart: 'Cart', history: 'History', count: ' items' },
  JA: { welcome: '歓迎します!', sub: 'プレミアム生地の調達を今すぐ始めましょう。', scan: '生地QRスキャン', cart: 'カート', history: '過去の履歴', count: '件' },
  ZH: { welcome: '欢迎!', sub: '立即开始您的高级面料采购。', scan: '扫描面料二维码', cart: '购物车', history: '历史记录', count: '件' }
};

const HomeScreen = ({ navigation }) => {
  // 💡 글로벌 언어 상태 연동
  const { profile, cart, history, lang, setLang } = useContext(AppContext);
  const t = i18n[lang]; // 현재 언어 텍스트
  
  const user = profile?.name ? `${profile.company} ${profile.name}` : profile?.company;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#f8fafc' }}>
      
      {/* 💡 다국어 스위치 UI (우측 상단 고정) */}
      <View style={localStyles.langRow}>
        {['KO', 'EN', 'JA', 'ZH'].map(l => (
          <TouchableOpacity key={l} onPress={() => setLang(l)} style={[localStyles.langBtn, lang === l && localStyles.langBtnActive]}>
            <Text style={[localStyles.langText, lang === l && localStyles.langTextActive]}>{l}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={[styles.homeContainer, { paddingTop: 10 }]}>
        <Text style={styles.homeGreeting}>{user}님,{'\n'}{t.welcome}</Text>
        <Text style={styles.homeSub}>{t.sub}</Text>
        
        <TouchableOpacity style={styles.heroBtn} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); navigation.navigate('Scan'); }}>
          <Ionicons name="qr-code" size={50} color="white" />
          <Text style={{color:'white', fontSize: 22, fontWeight: '900', marginTop: 15}}>{t.scan}</Text>
        </TouchableOpacity>
        
        <View style={{flexDirection: 'row', gap: 15, marginTop: 15}}>
          <TouchableOpacity style={styles.statCard} onPress={() => navigation.navigate('Cart')}>
            <View style={styles.statIconBg}><Ionicons name="cart" size={24} color={theme.accent} /></View>
            <Text style={styles.statTitle}>{t.cart}</Text>
            <Text style={styles.statValue}>{cart.length}{t.count}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.statCard} onPress={() => navigation.navigate('History')}>
            <View style={[styles.statIconBg, {backgroundColor: '#fef3c7'}]}><Ionicons name="receipt" size={24} color={theme.warning} /></View>
            <Text style={styles.statTitle}>{t.history}</Text>
            <Text style={styles.statValue}>{history.length}{t.count}</Text>
          </TouchableOpacity>
        </View>
        <ConciergeFAB />
      </View>
    </SafeAreaView>
  );
};

const localStyles = StyleSheet.create({
  langRow: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 25, paddingTop: 10, gap: 8 },
  langBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: '#f1f5f9' },
  langBtnActive: { backgroundColor: '#0f172a' },
  langText: { fontSize: 12, fontWeight: '800', color: '#64748b' },
  langTextActive: { color: '#ffffff' },
});

export default HomeScreen;