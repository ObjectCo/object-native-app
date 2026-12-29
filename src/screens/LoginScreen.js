import React, { useState, useContext, useEffect, useRef } from 'react';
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
  ScrollView,
  Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppContext } from '../contexts/AppContext';
import BrandLogo from '../components/BrandLogo';
import { useResponsive, useKeyboardOverlap } from '../utils/responsive';

const SAVED_EMAIL_KEY = 'OT_SAVED_LOGIN_EMAIL';

const LANGUAGES = [
  { code: 'KO', label: '한국어 (KO)' },
  { code: 'EN', label: 'English (EN)' },
  { code: 'JP', label: '日本語 (JP)' },
  { code: 'CN', label: '中文 (CN)' },
];

const i18n = {
  KO: {
    badge: 'B2B DIGITAL SHOWROOM',
    desc: '원단 소싱의 새로운 기준, 오브젝트텍스',
    cardTitle: '계정 로그인',
    email: '이메일 아이디',
    emailPh: 'example@company.com',
    password: '비밀번호',
    pwdPh: '비밀번호 입력',
    saveEmail: '아이디 저장',
    forgotPwd: '비밀번호 찾기',
    loginBtn: '로그인',
    socialDivider: '간편 로그인',
    kakaoBtn: '카카오 계정으로 계속하기',
    appleBtn: 'Apple로 계속하기',
    newTitle: '신규 거래처이신가요?',
    newSub: '무료 스와치 배송 및 디지털 카탈로그 이용',
    signUpBtn: '회원가입 →',
    errInput: '이메일과 비밀번호를 모두 입력해 주세요.',
  },
  EN: {
    badge: 'B2B DIGITAL SHOWROOM',
    desc: 'The New Standard in Fabric Sourcing',
    cardTitle: 'Sign In',
    email: 'Email Address',
    emailPh: 'example@company.com',
    password: 'Password',
    pwdPh: 'Enter your password',
    saveEmail: 'Remember ID',
    forgotPwd: 'Forgot Password?',
    loginBtn: 'Sign In',
    socialDivider: 'Quick Sign In',
    kakaoBtn: 'Continue with Kakao',
    appleBtn: 'Continue with Apple',
    newTitle: 'New to object.tex?',
    newSub: 'Free swatch delivery & digital showroom access',
    signUpBtn: 'Sign Up →',
    errInput: 'Please enter both email and password.',
  },
  JP: {
    badge: 'B2B DIGITAL SHOWROOM',
    desc: '生地ソーシングの新しい基準、object.tex',
    cardTitle: 'アカウントログイン',
    email: 'メールアドレス',
    emailPh: 'example@company.com',
    password: 'パスワード',
    pwdPh: 'パスワードを入力',
    saveEmail: 'IDを保存',
    forgotPwd: 'パスワード再設定',
    loginBtn: 'ログイン',
    socialDivider: 'ソーシャルログイン',
    kakaoBtn: 'Kakaoアカウントで続ける',
    appleBtn: 'Appleで続ける',
    newTitle: 'はじめてご利用ですか？',
    newSub: '無料スワッチ配送およびデジタルカタログ利用',
    signUpBtn: '新規登録 →',
    errInput: 'メールアドレスとパスワードを入力してください。',
  },
  CN: {
    badge: 'B2B DIGITAL SHOWROOM',
    desc: '面料采购的新标准，object.tex',
    cardTitle: '账号登录',
    email: '电子邮箱',
    emailPh: 'example@company.com',
    password: '密码',
    pwdPh: '请输入密码',
    saveEmail: '记住账号',
    forgotPwd: '忘记密码？',
    loginBtn: '登录',
    socialDivider: '快捷登录',
    kakaoBtn: '使用 Kakao 账号继续',
    appleBtn: '通过 Apple 继续',
    newTitle: '还没有合作账号？',
    newSub: '免费色卡寄送与数字展厅服务',
    signUpBtn: '立即注册 →',
    errInput: '请输入邮箱和密码。',
  },
};

export default function LoginScreen({ navigation }) {
  const { lang, setLang, login, loginWithKakao, loginWithApple } = useContext(AppContext);
  const { isMini } = useResponsive();
  const { containerRef, kbOverlap, kbVisible } = useKeyboardOverlap();
  const texts = i18n[lang || 'KO'] || i18n.KO;

  const pwdInputRef = useRef(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [rememberEmail, setRememberEmail] = useState(true);
  const [focusedField, setFocusedField] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(SAVED_EMAIL_KEY)
      .then((saved) => {
        if (saved) {
          setEmail(saved);
          setRememberEmail(true);
        }
      })
      .catch(() => {});
  }, []);

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      return Alert.alert('알림', texts.errInput);
    }
    Keyboard.dismiss();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setIsLoading(true);
    try {
      if (rememberEmail) {
        await AsyncStorage.setItem(SAVED_EMAIL_KEY, email.trim()).catch(() => {});
      } else {
        await AsyncStorage.removeItem(SAVED_EMAIL_KEY).catch(() => {});
      }
      await login(email.trim(), password);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={st.safe}>
      <View
        ref={containerRef}
        collapsable={false}
        style={{ flex: 1, paddingBottom: kbOverlap }}
      >
        {/* 상단 헤더: 메인 앱과 동일한 다국어 캡슐 버튼 */}
        <View style={[st.topBar, isMini && { paddingHorizontal: 14, paddingVertical: 8 }]}>
          <View />
          <TouchableOpacity
            style={st.langBtn}
            onPress={() => {
              Haptics.selectionAsync();
              setIsLangMenuOpen(true);
            }}
          >
            <Ionicons name="globe-outline" size={15} color="#111827" />
            <Text style={st.langBtnText}>{lang || 'KO'}</Text>
            <Ionicons name="chevron-down" size={13} color="#6B7280" />
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={[
            st.scrollContent,
            isMini && { paddingHorizontal: 14, paddingVertical: 12 },
            kbVisible && { justifyContent: 'flex-start', paddingTop: 8 },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <View style={st.formWrap}>
            {/* 브랜드 타이틀 영역 */}
            <View style={[st.brandBlock, kbVisible ? { marginVertical: 10 } : { marginTop: isMini ? 6 : 12, marginBottom: isMini ? 20 : 26 }]}>
              <BrandLogo variant="hero" isMini={isMini} />
              {!kbVisible && <Text style={[st.brandDesc, { marginTop: 8 }]}>{texts.desc}</Text>}
            </View>

            {/* 메인 로그인 카드 */}
            <View style={[st.card, isMini && { padding: 15 }]}>
              <Text style={st.cardTitle}>{texts.cardTitle}</Text>

              <View style={st.fieldGroup}>
                <Text style={st.label}>{texts.email}</Text>
                <View
                  style={[
                    st.inputWrap,
                    isMini && { height: 42 },
                    focusedField === 'email' && st.inputWrapFocused,
                  ]}
                >
                  <Ionicons
                    name="mail-outline"
                    size={17}
                    color={focusedField === 'email' ? '#111827' : '#9CA3AF'}
                    style={{ marginRight: 8 }}
                  />
                  <TextInput
                    style={st.input}
                    placeholder={texts.emailPh}
                    placeholderTextColor="#9CA3AF"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    returnKeyType="next"
                    value={email}
                    onFocus={() => setFocusedField('email')}
                    onBlur={() => setFocusedField((f) => (f === 'email' ? '' : f))}
                    onChangeText={setEmail}
                    onSubmitEditing={() => pwdInputRef.current?.focus()}
                  />
                  {email.length > 0 && (
                    <TouchableOpacity
                      onPress={() => setEmail('')}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Ionicons name="close-circle" size={17} color="#D1D5DB" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              <View style={st.fieldGroup}>
                <Text style={st.label}>{texts.password}</Text>
                <View
                  style={[
                    st.inputWrap,
                    isMini && { height: 42 },
                    focusedField === 'password' && st.inputWrapFocused,
                  ]}
                >
                  <Ionicons
                    name="lock-closed-outline"
                    size={17}
                    color={focusedField === 'password' ? '#111827' : '#9CA3AF'}
                    style={{ marginRight: 8 }}
                  />
                  <TextInput
                    ref={pwdInputRef}
                    style={st.input}
                    placeholder={texts.pwdPh}
                    placeholderTextColor="#9CA3AF"
                    secureTextEntry={!showPwd}
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    returnKeyType="done"
                    value={password}
                    onFocus={() => setFocusedField('password')}
                    onBlur={() => setFocusedField((f) => (f === 'password' ? '' : f))}
                    onChangeText={setPassword}
                    onSubmitEditing={handleLogin}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPwd(!showPwd)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons
                      name={showPwd ? 'eye-off-outline' : 'eye-outline'}
                      size={19}
                      color="#6B7280"
                    />
                  </TouchableOpacity>
                </View>
              </View>

              {/* 아이디 저장 & 비밀번호 찾기 한 줄 배치 */}
              <View style={st.utilityRow}>
                <TouchableOpacity
                  style={st.rememberRow}
                  activeOpacity={0.75}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setRememberEmail(!rememberEmail);
                  }}
                >
                  <Ionicons
                    name={rememberEmail ? 'checkbox' : 'square-outline'}
                    size={18}
                    color={rememberEmail ? '#111827' : '#9CA3AF'}
                  />
                  <Text style={st.rememberText}>{texts.saveEmail}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    Keyboard.dismiss();
                    navigation.navigate('ResetPassword');
                  }}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Text style={st.forgotText}>{texts.forgotPwd}</Text>
                </TouchableOpacity>
              </View>

              {/* 메인 로그인 CTA 버튼 */}
              <TouchableOpacity
                style={[st.primaryBtn, isMini && { height: 44 }]}
                activeOpacity={0.85}
                onPress={handleLogin}
                disabled={isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={st.primaryBtnTxt}>{texts.loginBtn}</Text>
                )}
              </TouchableOpacity>

              {/* 간편 로그인 구분선 및 카드형 버튼 */}
              <View style={[st.dividerRow, isMini && { marginVertical: 14 }]}>
                <View style={st.dividerLine} />
                <Text style={st.dividerText}>{texts.socialDivider}</Text>
                <View style={st.dividerLine} />
              </View>

              <View style={{ gap: 8 }}>
                <TouchableOpacity
                  style={[st.kakaoBtn, isMini && { height: 42 }]}
                  activeOpacity={0.85}
                  onPress={loginWithKakao}
                >
                  <Ionicons name="chatbubble-sharp" size={16} color="#111827" />
                  <Text style={st.kakaoBtnTxt}>{texts.kakaoBtn}</Text>
                </TouchableOpacity>

                {Platform.OS === 'ios' && (
                  <TouchableOpacity
                    style={[st.appleBtn, isMini && { height: 42 }]}
                    activeOpacity={0.85}
                    onPress={loginWithApple}
                  >
                    <Ionicons name="logo-apple" size={18} color="#FFFFFF" style={{ marginTop: -1 }} />
                    <Text style={st.appleBtnTxt}>{texts.appleBtn}</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* 하단 신규 거래처 회원가입 카드 (메인 앱 배너·칩 톤앤매너 통일) */}
            <TouchableOpacity
              style={[st.signUpCard, isMini && { paddingHorizontal: 14, paddingVertical: 12 }]}
              activeOpacity={0.85}
              onPress={() => {
                Keyboard.dismiss();
                Haptics.selectionAsync();
                navigation.navigate('SignUp');
              }}
            >
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={st.signUpCardTitle}>{texts.newTitle}</Text>
                <Text style={st.signUpCardSub} numberOfLines={1}>
                  {texts.newSub}
                </Text>
              </View>
              <View style={st.signUpPill}>
                <Text style={st.signUpPillTxt}>{texts.signUpBtn}</Text>
              </View>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>

      {/* 언어 선택 모달 (SearchScreen 동일 스타일) */}
      <Modal
        visible={isLangMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsLangMenuOpen(false)}
      >
        <TouchableWithoutFeedback onPress={() => setIsLangMenuOpen(false)}>
          <View style={st.modalOverlay}>
            <View style={st.dropdownContainer}>
              {LANGUAGES.map((item) => (
                <TouchableOpacity
                  key={item.code}
                  style={st.dropdownItem}
                  onPress={() => {
                    setLang(item.code);
                    setIsLangMenuOpen(false);
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13.5,
                      fontWeight: lang === item.code ? '700' : '500',
                      color: '#111827',
                    }}
                  >
                    {item.label}
                  </Text>
                  {lang === item.code && <Ionicons name="checkmark" size={18} color="#EA580C" />}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8F9FA' },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  showroomPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAECEF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  orangeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#F97316' },
  showroomPillTxt: { fontSize: 10.5, fontWeight: '700', color: '#4B5563', letterSpacing: 0.3 },
  langBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAECEF',
    paddingHorizontal: 11,
    paddingVertical: 5.5,
    borderRadius: 16,
  },
  langBtnText: { fontWeight: '700', fontSize: 12, color: '#111827' },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  formWrap: { width: '100%', maxWidth: 420, alignSelf: 'center' },
  brandBlock: { alignItems: 'center', marginBottom: 18 },
  brandLogo: { fontSize: 30, fontWeight: '900', color: '#000000', letterSpacing: -0.6 },
  brandDesc: { fontSize: 13, fontWeight: '500', color: '#6B7280', marginTop: 4 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  cardTitle: { fontSize: 15.5, fontWeight: '700', color: '#111827', marginBottom: 14 },
  fieldGroup: { marginBottom: 12 },
  label: { fontSize: 12, fontWeight: '700', color: '#374151', marginBottom: 6 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 45,
  },
  inputWrapFocused: {
    backgroundColor: '#FFFFFF',
    borderColor: '#111827',
  },
  input: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
    color: '#111827',
    paddingVertical: 0,
  },
  utilityRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
    marginBottom: 16,
  },
  rememberRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rememberText: { fontSize: 12.5, fontWeight: '600', color: '#374151' },
  forgotText: { fontSize: 12.5, fontWeight: '600', color: '#6B7280' },
  primaryBtn: {
    height: 47,
    borderRadius: 10,
    backgroundColor: '#111827',
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryBtnTxt: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '700' },
  dividerRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 16 },
  dividerLine: { flex: 1, height: 1, backgroundColor: '#EAECEF' },
  dividerText: { marginHorizontal: 12, color: '#9CA3AF', fontSize: 11.5, fontWeight: '600' },
  kakaoBtn: {
    height: 45,
    borderRadius: 10,
    backgroundColor: '#FEE500',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  kakaoBtnTxt: { color: '#111827', fontSize: 13.5, fontWeight: '700' },
  appleBtn: {
    height: 45,
    borderRadius: 10,
    backgroundColor: '#000000',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  appleBtnTxt: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' },
  signUpCard: {
    marginTop: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: '#EAECEF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  signUpCardTitle: { fontSize: 13.5, fontWeight: '700', color: '#111827' },
  signUpCardSub: { fontSize: 11.5, fontWeight: '500', color: '#6B7280', marginTop: 2 },
  signUpPill: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },
  signUpPillTxt: { color: '#EA580C', fontSize: 12, fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(17,24,39,0.35)',
    alignItems: 'flex-end',
    paddingTop: 58,
    paddingRight: 18,
  },
  dropdownContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    width: 170,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  dropdownItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 15,
  },
});
