import React, { useState, useContext } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert, ScrollView, ActivityIndicator, StyleSheet, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppContext } from '../contexts/AppContext';
import { theme, globalStyles as styles } from '../theme';

const KAKAO_REST_API_KEY = "e38b153202419306bf10309b8e9a78d3"; 

const i18n = {
  KO: {
    title: '회원가입', desc: '최고의 B2B 원단 소싱 경험을 위해 정보를 입력해주세요.',
    email: '이메일 (로그인 ID) *', password: '비밀번호 *', pwdConfirm: '비밀번호 확인 *',
    company: '업체명 (상호명) *', name: '담당자 성함 (직급)', phone: '연락처 (핸드폰) *',
    address: '배송 주소 검색 *', searchBtn: '검색', detailPh: '상세 주소를 입력해주세요',
    manager: '담당 영업사원 (선택)', signUpBtn: '가입하기',
    errReq: '필수 항목을 모두 입력해주세요.', errPwdMatch: '비밀번호가 일치하지 않습니다.',
    agreeTerms: '이용약관 및 개인정보처리방침에 동의합니다 (필수)', errAgree: '이용약관에 동의해 주세요.'
  },
  EN: {
    title: 'Sign Up', desc: 'Enter your information for the best B2B fabric sourcing experience.',
    email: 'Email (Login ID) *', password: 'Password *', pwdConfirm: 'Confirm Password *',
    company: 'Company Name *', name: 'Manager Name (Position)', phone: 'Phone Number *',
    address: 'Search Shipping Address *', searchBtn: 'Search', detailPh: 'Enter detailed address',
    manager: 'Sales Representative (Optional)', signUpBtn: 'Sign Up',
    errReq: 'Please fill out all required fields.', errPwdMatch: 'Passwords do not match.',
    agreeTerms: 'I agree to the Terms of Service and Privacy Policy (Required)', errAgree: 'Please agree to the terms.'
  },
  JP: {
    title: '新規登録', desc: '最高のB2B生地ソーシング体験のために情報を入力してください。',
    email: 'メール (ログインID) *', password: 'パスワード *', pwdConfirm: 'パスワード確認 *',
    company: '会社名 *', name: '担当者名 (役職)', phone: '連絡先 (携帯) *',
    address: '配送先住所検索 *', searchBtn: '検索', detailPh: '詳細住所を入力してください',
    manager: '担当営業 (選択)', signUpBtn: '登録する',
    errReq: '必須項目をすべて入力してください。', errPwdMatch: 'パスワードが一致しません。',
    agreeTerms: '利用規約およびプライバシーポリシーに同意します (必須)', errAgree: '利用規約に同意してください。'
  },
  CN: {
    title: '注册', desc: '请输入您的信息以获得最佳的B2B面料采购体验。',
    email: '电子邮箱 (登录ID) *', password: '密码 *', pwdConfirm: '确认密码 *',
    company: '公司名称 *', name: '联系人姓名 (职位)', phone: '联系电话 *',
    address: '搜索收货地址 *', searchBtn: '搜索', detailPh: '请输入详细地址',
    manager: '销售代表 (选填)', signUpBtn: '注册',
    errReq: '请填写所有必填项。', errPwdMatch: '密码不一致。',
    agreeTerms: '我同意服务条款和隐私政策 (必填)', errAgree: '请同意条款。'
  }
};

export default function SignUpScreen({ navigation }) {
  const { lang, signUp } = useContext(AppContext);
  const t = i18n[lang || 'KO'] || i18n.KO; 

  const [form, setForm] = useState({ email: '', password: '', pwdConfirm: '', company: '', name: '', phone: '', address: '', detailAddress: '', manager: '' });
  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  // 💡 [신규 추가] 약관 동의 체크 상태
  const [isAgreed, setIsAgreed] = useState(false);

  const handleSearchAddress = async () => {
    if (!searchKeyword.trim()) return;
    setIsSearching(true);
    try {
      const response = await fetch(`https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(searchKeyword)}`, {
        headers: { Authorization: `KakaoAK ${KAKAO_REST_API_KEY}` }
      });
      const data = await response.json();
      setSearchResults(data.documents || []);
    } catch (error) {
      Alert.alert('오류', '주소 검색 중 문제가 발생했습니다.');
    } finally {
      setIsSearching(false);
    }
  };

  const handleSignUp = async () => {
    // 💡 1. 약관 동의 여부 체크
    if (!isAgreed) {
      return Alert.alert('알림', t.errAgree);
    }
    if (!form.email || !form.password || !form.company || !form.phone || !form.address) {
      return Alert.alert('알림', t.errReq); 
    }
    if (form.password !== form.pwdConfirm) {
      return Alert.alert('알림', t.errPwdMatch);
    }
    
    setIsSubmitting(true);
    
    const success = await signUp({ ...form, detailAddress: form.detailAddress });
    
    if (success) {
      Alert.alert('환영합니다!', '회원가입이 완료되었습니다.');
    }
    
    setIsSubmitting(false);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: '#ffffff', flex: 1 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 10 }}>
        <TouchableOpacity onPress={() => navigation.goBack()}><Ionicons name="arrow-back" size={28} color="#000" /></TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: '800', marginLeft: 15 }}>{t.title}</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: 25 }} keyboardShouldPersistTaps="handled">
        <Text style={[styles.loginDesc, { marginBottom: 30 }]}>{t.desc}</Text>

        <View style={styles.inputGroup}><Text style={styles.label}>{t.email}</Text><TextInput style={styles.input} keyboardType="email-address" autoCapitalize="none" value={form.email} onChangeText={v => setForm({...form, email: v})} /></View>
        <View style={styles.inputGroup}><Text style={styles.label}>{t.password}</Text><TextInput style={styles.input} secureTextEntry value={form.password} onChangeText={v => setForm({...form, password: v})} /></View>
        <View style={styles.inputGroup}><Text style={styles.label}>{t.pwdConfirm}</Text><TextInput style={styles.input} secureTextEntry value={form.pwdConfirm} onChangeText={v => setForm({...form, pwdConfirm: v})} /></View>

        <View style={styles.inputGroup}><Text style={styles.label}>{t.company}</Text><TextInput style={styles.input} value={form.company} onChangeText={v => setForm({...form, company: v})} /></View>
        <View style={styles.inputGroup}><Text style={styles.label}>{t.name}</Text><TextInput style={styles.input} value={form.name} onChangeText={v => setForm({...form, name: v})} /></View>
        <View style={styles.inputGroup}><Text style={styles.label}>{t.phone}</Text><TextInput style={styles.input} keyboardType="phone-pad" value={form.phone} onChangeText={v => setForm({...form, phone: v})} /></View>
        
        <View style={styles.inputGroup}>
          <Text style={styles.label}>{t.address}</Text>
          {!form.address ? (
            <View style={{flexDirection: 'row', gap: 10, marginBottom: 10}}>
              <TextInput style={[styles.input, {flex: 1}]} value={searchKeyword} onChangeText={setSearchKeyword} onSubmitEditing={handleSearchAddress}/>
              <TouchableOpacity style={{backgroundColor: theme.accent, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 12}} onPress={handleSearchAddress}>
                <Text style={{color: 'white', fontWeight: 'bold'}}>{t.searchBtn}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#f8fafc', padding: 16, borderRadius: 12, marginBottom: 10, borderWidth: 1, borderColor: '#e2e8f0'}}>
              <Text style={{color: '#000', fontWeight: '700', flex: 1}}>{form.address}</Text>
              <TouchableOpacity onPress={() => setForm({...form, address: ''})}><Ionicons name="close-circle" size={24} color="#ccc"/></TouchableOpacity>
            </View>
          )}

          {isSearching && <ActivityIndicator style={{marginVertical: 10}} color="#000" />}

          {searchResults.length > 0 && (
            <View style={{maxHeight: 250, backgroundColor: 'white', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, marginBottom: 15, elevation: 3}}>
              <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
                {searchResults.map((item, idx) => (
                  <TouchableOpacity key={idx} style={{padding: 16, borderBottomWidth: 1, borderBottomColor: '#f1f5f9'}} onPress={() => { setForm({...form, address: item.road_address_name || item.address_name}); setSearchResults([]); }}>
                    <Text style={{fontWeight: '800', color: '#000', fontSize: 15}}>{item.place_name || item.address_name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}
          <TextInput style={styles.input} placeholder={t.detailPh} value={form.detailAddress} onChangeText={v => setForm({...form, detailAddress: v})} />
        </View>

        {/* 💡 [신규 추가] 약관 동의 체크박스 영역 */}
        <TouchableOpacity 
          style={{ flexDirection: 'row', alignItems: 'center', marginTop: 15, marginBottom: 5 }} 
          onPress={() => setIsAgreed(!isAgreed)}
          activeOpacity={0.7}
        >
          <Ionicons name={isAgreed ? "checkbox" : "square-outline"} size={24} color={isAgreed ? "#000" : "#ccc"} />
          <Text style={{ marginLeft: 10, fontSize: 14, fontWeight: '600', color: '#333' }}>
            {t.agreeTerms}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.btnLarge, {marginTop: 20, backgroundColor: isAgreed ? '#000' : '#ccc'}]} onPress={handleSignUp} disabled={isSubmitting}>
          {isSubmitting ? <ActivityIndicator color="white" /> : <Text style={styles.btnLargeText}>{t.signUpBtn}</Text>}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}