import React, { useState, useContext } from 'react';
import { 
  View, 
  Text, 
  TextInput, 
  TouchableOpacity, 
  Alert, 
  ActivityIndicator, 
  StyleSheet, 
  Modal, 
  TouchableWithoutFeedback,
  Platform,
  Keyboard // 💡 빈 여백 터치 시 키보드를 내리기 위해 추가
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppContext } from '../contexts/AppContext';
import { theme, globalStyles as styles } from '../theme';

const i18n = {
  KO: {
    title: 'Object.tex',
    desc: '원단의 새로운 기준',
    email: '이메일 주소',
    emailPh: 'example@company.com',
    password: '비밀번호',
    pwdPh: '비밀번호를 입력하세요',
    loginBtn: '로그인',
    forgotPwd: '비밀번호 찾기',
    signUp: '아직 회원이 아니신가요? 회원가입',
    errInput: '이메일과 비밀번호를 모두 입력해 주세요.'
  },
  EN: {
    title: 'TEX LOUNGE',
    desc: 'The New Standard in Fabric Sourcing',
    email: 'Email Address',
    emailPh: 'example@company.com',
    password: 'Password',
    pwdPh: 'Enter your password',
    loginBtn: 'Sign In',
    forgotPwd: 'Forgot Password?',
    signUp: 'Don\'t have an account? Sign Up',
    errInput: 'Please enter both email and password.'
  },
  JP: {
    title: 'TEX LOUNGE',
    desc: '生地ソーシングの新しい基準',
    email: 'メールアドレス',
    emailPh: 'example@company.com',
    password: 'パスワード',
    pwdPh: 'パスワードを入力してください',
    loginBtn: 'ログイン',
    forgotPwd: 'パスワードをお忘れですか？',
    signUp: 'アカウントをお持ちでないですか？ 新規登録',
    errInput: 'メールアドレスとパスワードを入力してください。'
  },
  CN: {
    title: 'TEX LOUNGE',
    desc: '面料采购的新标准',
    email: '电子邮箱',
    emailPh: 'example@company.com',
    password: '密码',
    pwdPh: '请输入密码',
    loginBtn: '登录',
    forgotPwd: '忘记密码？',
    signUp: '还没有账号？ 立即注册',
    errInput: '请输入邮箱和密码。'
  }
};

const LANGUAGES = [
  { code: 'KO', label: '한국어 (KO)' },
  { code: 'EN', label: 'English (EN)' },
  { code: 'JP', label: '日本語 (JP)' },
  { code: 'CN', label: '中文 (CN)' },
];

export default function LoginScreen({ navigation }) {
  const { lang, setLang, login, loginWithKakao, loginWithApple } = useContext(AppContext);
  const texts = i18n[lang] || i18n.KO;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);

  const handleLogin = async () => {
    if (!email || !password) {
      return Alert.alert('알림', texts.errInput);
    }
    setIsLoading(true);
    await login(email, password);
    setIsLoading(false);
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* 💡 [핵심] 키보드가 열려있을 때 바깥 영역을 누르면 닫히도록 전체를 감쌉니다. */}
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <View style={{ flex: 1 }}>
          <View style={localStyles.langHeader}>
            <TouchableOpacity 
              style={localStyles.langBtn} 
              onPress={() => setIsLangMenuOpen(true)}
            >
              <Ionicons name="globe-outline" size={20} color="#000" />
              <Text style={localStyles.langBtnText}>{lang}</Text>
              <Ionicons name="chevron-down" size={16} color="#666" />
            </TouchableOpacity>
          </View>

          <View style={{ paddingHorizontal: 30, flex: 1, justifyContent: 'center' }}>
            <Text style={localStyles.brandTitle}>{texts.title}</Text>
            <Text style={[styles.loginDesc, { marginBottom: 40 }]}>{texts.desc}</Text>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>{texts.email}</Text>
              <TextInput 
                style={styles.input} 
                placeholder={texts.emailPh} 
                keyboardType="email-address" 
                autoCapitalize="none"
                value={email} 
                onChangeText={setEmail} 
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>{texts.password}</Text>
              <TextInput 
                style={styles.input} 
                placeholder={texts.pwdPh} 
                secureTextEntry 
                value={password} 
                onChangeText={setPassword} 
              />
            </View>

            <TouchableOpacity 
              style={[styles.btnLarge, { marginTop: 10 }]} 
              onPress={handleLogin} 
              disabled={isLoading}
            >
              {isLoading ? <ActivityIndicator color="white" /> : <Text style={styles.btnLargeText}>{texts.loginBtn}</Text>}
            </TouchableOpacity>

            {/* 💡 [핵심] 소셜 로그인 UI 개선: 너무 큰 노란 블록 대신 세련된 원형 아이콘과 라인 구분선 사용 */}
            <View style={localStyles.dividerRow}>
              <View style={localStyles.dividerLine} />
              <Text style={localStyles.dividerText}>소셜 계정으로 시작하기</Text>
              <View style={localStyles.dividerLine} />
            </View>

            <View style={localStyles.socialRow}>
              <TouchableOpacity 
                style={localStyles.kakaoCircleBtn} 
                onPress={loginWithKakao}
              >
                <Ionicons name="chatbubble-sharp" size={22} color="#000" />
              </TouchableOpacity>

              {Platform.OS === 'ios' && (
                <TouchableOpacity 
                  style={localStyles.appleCircleBtn} 
                  onPress={loginWithApple ? loginWithApple : () => Alert.alert('안내', '애플 로그인은 앱스토어 출시 준비 시 활성화됩니다.')}
                >
                  <Ionicons name="logo-apple" size={24} color="#ffffff" style={{ marginTop: -2 }} />
                </TouchableOpacity>
              )}
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 30 }}>
              <TouchableOpacity onPress={() => navigation.navigate('ResetPassword')}>
                <Text style={{ color: theme.textLight, fontWeight: '600' }}>{texts.forgotPwd}</Text>
              </TouchableOpacity>

              <TouchableOpacity onPress={() => navigation.navigate('SignUp')}>
                <Text style={{ color: theme.primary, fontWeight: '800' }}>{texts.signUp}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </TouchableWithoutFeedback>

      <Modal visible={isLangMenuOpen} transparent animationType="fade">
        <TouchableWithoutFeedback onPress={() => setIsLangMenuOpen(false)}>
          <View style={localStyles.modalOverlay}>
            <View style={localStyles.dropdownContainer}>
              {LANGUAGES.map((item) => (
                <TouchableOpacity
                  key={item.code}
                  style={[
                    localStyles.dropdownItem,
                    lang === item.code && localStyles.dropdownItemActive
                  ]}
                  onPress={() => {
                    setLang(item.code);
                    setIsLangMenuOpen(false);
                  }}
                >
                  <Text style={[
                    localStyles.dropdownText,
                    lang === item.code && localStyles.dropdownTextActive
                  ]}>
                    {item.label}
                  </Text>
                  {lang === item.code && <Ionicons name="checkmark" size={18} color="#000" />}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </SafeAreaView>
  );
}

const localStyles = StyleSheet.create({
  langHeader: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 20, paddingTop: 10 },
  langBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#f1f5f9', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  langBtnText: { fontWeight: '800', fontSize: 13, color: '#000' },
  brandTitle: { fontSize: 32, fontWeight: '900', color: '#000', letterSpacing: 1 },
  
  /* 💡 추가된 소셜 로그인 UI 스타일 */
  dividerRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 30 },
  dividerLine: { flex: 1, height: 1, backgroundColor: '#e2e8f0' },
  dividerText: { marginHorizontal: 14, color: '#94a3b8', fontSize: 13, fontWeight: '600' },
  socialRow: { flexDirection: 'row', justifyContent: 'center', gap: 16 },
  kakaoCircleBtn: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#FEE500', justifyContent: 'center', alignItems: 'center' },
  appleCircleBtn: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#000000', justifyContent: 'center', alignItems: 'center' },
  
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'flex-start', alignItems: 'flex-end', paddingTop: 90, paddingRight: 20 },
  dropdownContainer: { backgroundColor: '#fff', borderRadius: 12, width: 170, elevation: 5, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 10, paddingVertical: 6 },
  dropdownItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16 },
  dropdownItemActive: { backgroundColor: '#f8fafc' },
  dropdownText: { fontSize: 14, fontWeight: '600', color: '#666' },
  dropdownTextActive: { fontWeight: '900', color: '#000' },
});