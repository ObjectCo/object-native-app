import React, { useState, useContext, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Alert,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  Modal,
  TouchableWithoutFeedback,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { AppContext } from '../contexts/AppContext';
import { CONFIG } from '../config';
import { TERMS_SUMMARY_TEXT, searchKakaoAddress } from '../utils';
import { useResponsive, useKeyboardOverlap } from '../utils/responsive';

const LANGUAGES = [
  { code: 'KO', label: '한국어 (KO)' },
  { code: 'EN', label: 'English (EN)' },
  { code: 'JP', label: '日本語 (JP)' },
  { code: 'CN', label: '中文 (CN)' },
];

const i18n = {
  KO: {
    title: '회원가입',
    bannerBadge: 'B2B 파트너 가입',
    bannerDesc: '무료 스와치 수령 및 전담 매니저 배정을 위해 거래처 정보를 등록해 주세요.',
    sec1: '1. 로그인 계정 정보',
    sec2: '2. 고객사 및 담당자 정보',
    sec3: '3. 오브젝트 전담 매니저 선택',
    sec4: '4. 무료 스와치 수령 배송지',
    email: '이메일 (로그인 ID) *',
    emailPh: 'buyer@company.com',
    password: '비밀번호 (6자 이상) *',
    pwdPh: '비밀번호 입력',
    pwdConfirm: '비밀번호 확인 *',
    pwdConfirmPh: '비밀번호 재입력',
    pwdMatchOk: '비밀번호가 일치합니다',
    pwdMatchNo: '비밀번호가 일치하지 않습니다',
    company: '고객사 업체명 (상호명) *',
    companyPh: '예: 오브젝트어패럴 / OO디자인',
    name: '담당자 성함 *',
    namePh: '예: 김디자이너',
    phone: '연락처 (휴대폰) *',
    phonePh: '010-0000-0000',
    mgrHint: '기존 담당자가 없으면 첫 번째 매니저를 선택해 주세요 (가입 후 변경 가능)',
    address: '기본 수령 주소 *',
    addrBtnPh: '도로명 · 건물명으로 주소 검색하기',
    changeBtn: '변경',
    detailLabel: '상세 주소 (선택)',
    detailPh: '층 · 호수 · 샘플실/부서명 입력',
    agreeTerms: '서비스 이용약관 및 개인정보처리방침 동의 (필수)',
    viewTerms: '전문보기',
    signUpBtn: '회원가입 완료하기',
    modalAddrTitle: '수령 배송지 검색',
    modalAddrPh: '도로명, 지번 또는 건물명 입력 (예: 성수일로 8길)',
    searchBtn: '검색',
    directUse: '입력한 주소로 직접 등록하기 →',
    termsTitle: '이용약관 및 개인정보처리방침',
    agreeAndClose: '동의하고 닫기',
    errAgree: '이용약관 및 개인정보처리방침에 동의해 주세요.',
    errReq: '필수 항목(*)을 모두 입력해 주세요.',
    errPwdLen: '비밀번호는 6자 이상으로 설정해 주세요.',
    errPwdMatch: '비밀번호가 일치하지 않습니다.',
    errManager: '오브젝트 전담 매니저를 선택해 주세요.',
    errAddress: '스와치 수령 주소를 등록해 주세요.',
  },
  EN: {
    title: 'Sign Up',
    bannerBadge: 'B2B PARTNER',
    bannerDesc: 'Register your company details for free swatch shipping and dedicated manager support.',
    sec1: '1. Account Credentials',
    sec2: '2. Company & Contact Info',
    sec3: '3. Select Object.tex Manager',
    sec4: '4. Swatch Shipping Address',
    email: 'Email (Login ID) *',
    emailPh: 'buyer@company.com',
    password: 'Password (6+ chars) *',
    pwdPh: 'Enter password',
    pwdConfirm: 'Confirm Password *',
    pwdConfirmPh: 'Re-enter password',
    pwdMatchOk: 'Passwords match',
    pwdMatchNo: 'Passwords do not match',
    company: 'Company / Brand Name *',
    companyPh: 'e.g. Object Studio',
    name: 'Contact Person *',
    namePh: 'Full Name',
    phone: 'Mobile Phone *',
    phonePh: '+82 10-0000-0000',
    mgrHint: 'If unsure, select the first manager (can be updated anytime in My Lounge).',
    address: 'Shipping Address *',
    addrBtnPh: 'Search or enter street / building address',
    changeBtn: 'Change',
    detailLabel: 'Suite / Floor / Detail',
    detailPh: 'Floor, Suite, Sample Room',
    agreeTerms: 'Agree to Terms & Privacy Policy (Required)',
    viewTerms: 'Read',
    signUpBtn: 'Create Account',
    modalAddrTitle: 'Search Shipping Address',
    modalAddrPh: 'Enter street, building, or full address',
    searchBtn: 'Search',
    directUse: 'Use typed address directly →',
    termsTitle: 'Terms & Privacy Policy',
    agreeAndClose: 'Agree & Close',
    errAgree: 'Please agree to the Terms & Privacy Policy.',
    errReq: 'Please fill in all required fields (*).',
    errPwdLen: 'Password must be at least 6 characters.',
    errPwdMatch: 'Passwords do not match.',
    errManager: 'Please select an Object.tex manager.',
    errAddress: 'Please enter a shipping address.',
  },
  JP: {
    title: '新規会員登録',
    bannerBadge: 'B2Bパートナー登録',
    bannerDesc: '無料スワッチ配送および専任マネージャー割り当てのため情報をご入力ください。',
    sec1: '1. ログインアカウント情報',
    sec2: '2. 会社・担当者情報',
    sec3: '3. 専任マネージャー選択',
    sec4: '4. スワッチ配送先住所',
    email: 'メールアドレス (ログインID) *',
    emailPh: 'buyer@company.com',
    password: 'パスワード (6文字以上) *',
    pwdPh: 'パスワードを入力',
    pwdConfirm: 'パスワード確認 *',
    pwdConfirmPh: 'パスワードを再入力',
    pwdMatchOk: 'パスワードが一致しています',
    pwdMatchNo: 'パスワードが一致しません',
    company: '会社名・ブランド名 *',
    companyPh: '例: オブジェクトアパレル',
    name: '担当者名 *',
    namePh: '氏名を入力',
    phone: '電話番号 *',
    phonePh: '010-0000-0000',
    mgrHint: '担当者が不明な場合は最初のマネージャーを選択してください（後で変更可能）',
    address: '配送先住所 *',
    addrBtnPh: '住所・建物名を検索または直接入力',
    changeBtn: '変更',
    detailLabel: '詳細住所 (任意)',
    detailPh: '建物名・階数・部署名',
    agreeTerms: '利用規約および個人情報処理方針に同意 (必須)',
    viewTerms: '規約表示',
    signUpBtn: '会員登録を完了する',
    modalAddrTitle: '配送先住所の検索',
    modalAddrPh: '道路名・建物名または住所を入力',
    searchBtn: '検索',
    directUse: '入力した住所をそのまま使用する →',
    termsTitle: '利用規約・個人情報処理方針',
    agreeAndClose: '同意して閉じる',
    errAgree: '利用規約に同意してください。',
    errReq: '必須項目(*)をすべて入力してください。',
    errPwdLen: 'パスワードは6文字以上で入力してください。',
    errPwdMatch: 'パスワードが一致しません。',
    errManager: '担当マネージャーを選択してください。',
    errAddress: '配送先住所を登録してください。',
  },
  CN: {
    title: '注册账号',
    bannerBadge: 'B2B 合作伙伴注册',
    bannerDesc: '请填写企业与收货信息，以便寄送免费色卡并分配专属经理。',
    sec1: '1. 登录账号信息',
    sec2: '2. 公司与联系人信息',
    sec3: '3. 选择专属客户经理',
    sec4: '4. 色卡收货地址',
    email: '电子邮箱 (登录ID) *',
    emailPh: 'buyer@company.com',
    password: '密码 (至少6位) *',
    pwdPh: '请输入密码',
    pwdConfirm: '确认密码 *',
    pwdConfirmPh: '请再次输入密码',
    pwdMatchOk: '密码一致',
    pwdMatchNo: '两次输入的密码不一致',
    company: '公司 / 品牌名称 *',
    companyPh: '例如: OBJECT服饰',
    name: '联系人姓名 *',
    namePh: '请输入姓名',
    phone: '联系电话 *',
    phonePh: '010-0000-0000',
    mgrHint: '若不确定负责人，可先选择第一位经理（注册后可随时更改）',
    address: '收货地址 *',
    addrBtnPh: '搜索或直接输入收货地址',
    changeBtn: '更改',
    detailLabel: '详细地址 (选填)',
    detailPh: '楼层、门牌号、版房名称',
    agreeTerms: '同意服务条款与隐私政策 (必选)',
    viewTerms: '查看条款',
    signUpBtn: '完成注册',
    modalAddrTitle: '搜索收货地址',
    modalAddrPh: '输入道路名、建筑名或完整地址',
    searchBtn: '搜索',
    directUse: '直接使用当前输入的地址 →',
    termsTitle: '服务条款与隐私政策',
    agreeAndClose: '同意并关闭',
    errAgree: '请先同意服务条款与隐私政策。',
    errReq: '请填写所有必填项(*)。',
    errPwdLen: '密码长度至少为6位。',
    errPwdMatch: '两次输入的密码不一致。',
    errManager: '请选择负责经理。',
    errAddress: '请填写收货地址。',
  },
};

const formatPhoneSmart = (val) => {
  const trimmed = String(val || '');
  if (trimmed.startsWith('+')) return trimmed;
  const digits = trimmed.replace(/[^0-9]/g, '');
  if (!digits.startsWith('01') && !digits.startsWith('02')) return trimmed;
  if (digits.length <= 3) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7, 11)}`;
};

export default function SignUpScreen({ navigation }) {
  const { lang, setLang, signUp, loginWithKakao, loginWithApple } = useContext(AppContext);
  const { isMini } = useResponsive();
  const { containerRef, kbOverlap } = useKeyboardOverlap();
  const t = i18n[lang || 'KO'] || i18n.KO;

  const scrollRef = useRef(null);
  const pwdRef = useRef(null);
  const pwdConfirmRef = useRef(null);
  const companyRef = useRef(null);
  const nameRef = useRef(null);
  const phoneRef = useRef(null);

  const [form, setForm] = useState({
    email: '',
    password: '',
    pwdConfirm: '',
    company: '',
    name: '',
    phone: '',
    address: '',
    detailAddress: '',
    manager: '',
  });

  const [focusedField, setFocusedField] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [showPwdConfirm, setShowPwdConfirm] = useState(false);
  const [isAgreed, setIsAgreed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
  const [addrModalOpen, setAddrModalOpen] = useState(false);
  const [termsModalOpen, setTermsModalOpen] = useState(false);

  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearchedOnce, setHasSearchedOnce] = useState(false);

  const handleSearchAddress = async () => {
    const q = searchKeyword.trim();
    if (!q) return;
    setIsSearching(true);
    setHasSearchedOnce(true);
    const docs = await searchKakaoAddress(q);
    setSearchResults(docs.slice(0, 10));
    setIsSearching(false);
  };

  const selectAddressFromModal = (addrStr) => {
    if (!addrStr) return;
    Haptics.selectionAsync();
    setForm((prev) => ({ ...prev, address: addrStr.trim() }));
    setAddrModalOpen(false);
    setSearchResults([]);
    setSearchKeyword('');
    setHasSearchedOnce(false);
  };

  const isFormComplete =
    Boolean(form.email.trim()) &&
    form.password.length >= 6 &&
    form.password === form.pwdConfirm &&
    Boolean(form.company.trim()) &&
    Boolean(form.name.trim()) &&
    Boolean(form.phone.trim()) &&
    Boolean(form.manager) &&
    Boolean(form.address.trim()) &&
    isAgreed;

  const handleSignUp = async () => {
    Keyboard.dismiss();
    if (!form.email.trim() || !form.password || !form.company.trim() || !form.name.trim() || !form.phone.trim()) {
      return Alert.alert('알림', t.errReq);
    }
    if (form.password.length < 6) {
      return Alert.alert('알림', t.errPwdLen);
    }
    if (form.password !== form.pwdConfirm) {
      return Alert.alert('알림', t.errPwdMatch);
    }
    if (!form.manager) {
      return Alert.alert('알림', t.errManager);
    }
    if (!form.address.trim()) {
      return Alert.alert('알림', t.errAddress);
    }
    if (!isAgreed) {
      return Alert.alert('알림', t.errAgree);
    }

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setIsSubmitting(true);
    try {
      const success = await signUp({
        ...form,
        email: form.email.trim(),
        company: form.company.trim(),
        name: form.name.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        detailAddress: form.detailAddress.trim(),
      });
      if (success) {
        Alert.alert('가입 완료', '오브젝트텍스 회원가입이 완료되었습니다.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const pwdMismatch = form.pwdConfirm.length > 0 && form.password !== form.pwdConfirm;
  const pwdMatched = form.pwdConfirm.length > 0 && form.password === form.pwdConfirm;

  return (
    <SafeAreaView style={st.safe}>
      {/* 상단 네비게이션 헤더 (PostDetail · Reservation · Search 화면 규격 통일) */}
      <View style={st.navHeader}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={st.backBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="chevron-back" size={25} color="#111827" />
        </TouchableOpacity>
        <Text style={st.navTitle}>{t.title}</Text>
        <TouchableOpacity
          style={st.langBtn}
          onPress={() => {
            Haptics.selectionAsync();
            setIsLangMenuOpen(true);
          }}
        >
          <Ionicons name="globe-outline" size={14} color="#111827" />
          <Text style={st.langBtnText}>{lang || 'KO'}</Text>
        </TouchableOpacity>
      </View>

      <View
        ref={containerRef}
        collapsable={false}
        style={{ flex: 1, paddingBottom: kbOverlap }}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            st.scrollContent,
            isMini && { paddingHorizontal: 12, paddingTop: 10 },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {/* 상단 안내 배너 */}
          <View style={[st.introBanner, isMini && { padding: 12 }]}>
            <View style={st.badgePill}>
              <Text style={st.badgePillTxt}>{t.bannerBadge}</Text>
            </View>
            <Text style={st.introDesc}>{t.bannerDesc}</Text>
          </View>

          {/* 간편 소셜 회원가입 */}
          <View style={[st.sectionCard, isMini && { padding: 14 }]}>
            <Text style={[st.sectionTitle, { marginBottom: 10 }]}>간편 소셜 회원가입</Text>
            <View style={{ gap: 8 }}>
              <TouchableOpacity
                style={{ height: 43, borderRadius: 10, backgroundColor: '#FEE500', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 }}
                activeOpacity={0.85}
                onPress={loginWithKakao}
              >
                <Ionicons name="chatbubble-sharp" size={16} color="#111827" />
                <Text style={{ color: '#111827', fontSize: 13.5, fontWeight: '700' }}>카카오로 3초 회원가입</Text>
              </TouchableOpacity>
              {Platform.OS === 'ios' && (
                <TouchableOpacity
                  style={{ height: 43, borderRadius: 10, backgroundColor: '#000000', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 }}
                  activeOpacity={0.85}
                  onPress={loginWithApple}
                >
                  <Ionicons name="logo-apple" size={18} color="#FFFFFF" style={{ marginTop: -1 }} />
                  <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' }}>Apple로 간편 회원가입</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* 1. 로그인 계정 정보 */}
          <View style={[st.sectionCard, isMini && { padding: 14 }]}>
            <Text style={st.sectionTitle}>{t.sec1}</Text>

            <View style={st.fieldGroup}>
              <Text style={st.label}>{t.email}</Text>
              <View
                style={[
                  st.inputWrap,
                  isMini && { height: 42 },
                  focusedField === 'email' && st.inputWrapFocused,
                ]}
              >
                <TextInput
                  style={st.input}
                  placeholder={t.emailPh}
                  placeholderTextColor="#9CA3AF"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  returnKeyType="next"
                  value={form.email}
                  onFocus={() => setFocusedField('email')}
                  onBlur={() => setFocusedField((f) => (f === 'email' ? '' : f))}
                  onChangeText={(v) => setForm({ ...form, email: v })}
                  onSubmitEditing={() => pwdRef.current?.focus()}
                />
                {form.email.length > 0 && (
                  <TouchableOpacity onPress={() => setForm({ ...form, email: '' })}>
                    <Ionicons name="close-circle" size={17} color="#D1D5DB" />
                  </TouchableOpacity>
                )}
              </View>
            </View>

            <View style={st.fieldGroup}>
              <Text style={st.label}>{t.password}</Text>
              <View
                style={[
                  st.inputWrap,
                  isMini && { height: 42 },
                  focusedField === 'password' && st.inputWrapFocused,
                ]}
              >
                <TextInput
                  ref={pwdRef}
                  style={st.input}
                  placeholder={t.pwdPh}
                  placeholderTextColor="#9CA3AF"
                  secureTextEntry={!showPwd}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  returnKeyType="next"
                  value={form.password}
                  onFocus={() => setFocusedField('password')}
                  onBlur={() => setFocusedField((f) => (f === 'password' ? '' : f))}
                  onChangeText={(v) => setForm({ ...form, password: v })}
                  onSubmitEditing={() => pwdConfirmRef.current?.focus()}
                />
                <TouchableOpacity onPress={() => setShowPwd(!showPwd)}>
                  <Ionicons
                    name={showPwd ? 'eye-off-outline' : 'eye-outline'}
                    size={19}
                    color="#6B7280"
                  />
                </TouchableOpacity>
              </View>
            </View>

            <View style={[st.fieldGroup, { marginBottom: 0 }]}>
              <View style={st.rowBetween}>
                <Text style={st.label}>{t.pwdConfirm}</Text>
                {pwdMatched && <Text style={st.matchOkTxt}>✓ {t.pwdMatchOk}</Text>}
                {pwdMismatch && <Text style={st.matchNoTxt}>{t.pwdMatchNo}</Text>}
              </View>
              <View
                style={[
                  st.inputWrap,
                  isMini && { height: 42 },
                  focusedField === 'pwdConfirm' && st.inputWrapFocused,
                  pwdMismatch && { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' },
                ]}
              >
                <TextInput
                  ref={pwdConfirmRef}
                  style={st.input}
                  placeholder={t.pwdConfirmPh}
                  placeholderTextColor="#9CA3AF"
                  secureTextEntry={!showPwdConfirm}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  returnKeyType="next"
                  value={form.pwdConfirm}
                  onFocus={() => setFocusedField('pwdConfirm')}
                  onBlur={() => setFocusedField((f) => (f === 'pwdConfirm' ? '' : f))}
                  onChangeText={(v) => setForm({ ...form, pwdConfirm: v })}
                  onSubmitEditing={() => companyRef.current?.focus()}
                />
                <TouchableOpacity onPress={() => setShowPwdConfirm(!showPwdConfirm)}>
                  <Ionicons
                    name={showPwdConfirm ? 'eye-off-outline' : 'eye-outline'}
                    size={19}
                    color="#6B7280"
                  />
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* 2. 고객사 및 담당자 정보 */}
          <View style={[st.sectionCard, isMini && { padding: 14 }]}>
            <Text style={st.sectionTitle}>{t.sec2}</Text>

            <View style={st.fieldGroup}>
              <Text style={st.label}>{t.company}</Text>
              <View
                style={[
                  st.inputWrap,
                  isMini && { height: 42 },
                  focusedField === 'company' && st.inputWrapFocused,
                ]}
              >
                <TextInput
                  ref={companyRef}
                  style={st.input}
                  placeholder={t.companyPh}
                  placeholderTextColor="#9CA3AF"
                  autoCorrect={false}
                  returnKeyType="next"
                  value={form.company}
                  onFocus={() => setFocusedField('company')}
                  onBlur={() => setFocusedField((f) => (f === 'company' ? '' : f))}
                  onChangeText={(v) => setForm({ ...form, company: v })}
                  onSubmitEditing={() => nameRef.current?.focus()}
                />
              </View>
            </View>

            <View style={st.fieldGroup}>
              <Text style={st.label}>{t.name}</Text>
              <View
                style={[
                  st.inputWrap,
                  isMini && { height: 42 },
                  focusedField === 'name' && st.inputWrapFocused,
                ]}
              >
                <TextInput
                  ref={nameRef}
                  style={st.input}
                  placeholder={t.namePh}
                  placeholderTextColor="#9CA3AF"
                  autoCorrect={false}
                  returnKeyType="next"
                  value={form.name}
                  onFocus={() => setFocusedField('name')}
                  onBlur={() => setFocusedField((f) => (f === 'name' ? '' : f))}
                  onChangeText={(v) => setForm({ ...form, name: v })}
                  onSubmitEditing={() => phoneRef.current?.focus()}
                />
              </View>
            </View>

            <View style={[st.fieldGroup, { marginBottom: 0 }]}>
              <Text style={st.label}>{t.phone}</Text>
              <View
                style={[
                  st.inputWrap,
                  isMini && { height: 42 },
                  focusedField === 'phone' && st.inputWrapFocused,
                ]}
              >
                <TextInput
                  ref={phoneRef}
                  style={st.input}
                  placeholder={t.phonePh}
                  placeholderTextColor="#9CA3AF"
                  keyboardType="phone-pad"
                  returnKeyType="done"
                  value={form.phone}
                  onFocus={() => setFocusedField('phone')}
                  onBlur={() => setFocusedField((f) => (f === 'phone' ? '' : f))}
                  onChangeText={(v) => setForm({ ...form, phone: formatPhoneSmart(v) })}
                  onSubmitEditing={() => Keyboard.dismiss()}
                />
              </View>
            </View>
          </View>

          {/* 3. 전담 매니저 선택 (ReservationScreen 동일 칩 그리드) */}
          <View style={[st.sectionCard, isMini && { padding: 14 }]}>
            <Text style={[st.sectionTitle, { marginBottom: 4 }]}>{t.sec3}</Text>
            <Text style={st.sectionHint}>{t.mgrHint}</Text>

            <View style={st.managerGrid}>
              {(CONFIG.MANAGERS || ['배진경', '김종후', '김지원', '류섭규', '이문예']).map((m) => {
                const isSelected = form.manager === m;
                return (
                  <TouchableOpacity
                    key={m}
                    style={[
                      st.managerChip,
                      isMini && { paddingVertical: 9 },
                      isSelected && st.managerChipActive,
                    ]}
                    activeOpacity={0.82}
                    onPress={() => {
                      Haptics.selectionAsync();
                      Keyboard.dismiss();
                      setForm({ ...form, manager: m });
                    }}
                  >
                    <Text style={[st.managerChipText, isSelected && st.managerChipTextActive]}>
                      {m}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* 4. 무료 스와치 수령 배송지 */}
          <View style={[st.sectionCard, isMini && { padding: 14 }]}>
            <Text style={st.sectionTitle}>{t.sec4}</Text>

            <Text style={st.label}>{t.address}</Text>
            {!form.address ? (
              <TouchableOpacity
                style={[st.addrTriggerBox, isMini && { height: 42 }]}
                activeOpacity={0.82}
                onPress={() => {
                  Keyboard.dismiss();
                  setAddrModalOpen(true);
                }}
              >
                <Ionicons name="search-outline" size={17} color="#EA580C" />
                <Text style={st.addrTriggerTxt}>{t.addrBtnPh}</Text>
                <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />
              </TouchableOpacity>
            ) : (
              <View style={st.selectedAddrCard}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={st.selectedAddrText}>{form.address}</Text>
                </View>
                <TouchableOpacity
                  style={st.changeAddrBtn}
                  onPress={() => {
                    Keyboard.dismiss();
                    setAddrModalOpen(true);
                  }}
                >
                  <Text style={st.changeAddrTxt}>{t.changeBtn}</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={{ marginTop: 12 }}>
              <Text style={st.label}>{t.detailLabel}</Text>
              <View
                style={[
                  st.inputWrap,
                  isMini && { height: 42 },
                  focusedField === 'detailAddress' && st.inputWrapFocused,
                ]}
              >
                <TextInput
                  style={st.input}
                  placeholder={t.detailPh}
                  placeholderTextColor="#9CA3AF"
                  autoCorrect={false}
                  returnKeyType="done"
                  value={form.detailAddress}
                  onFocus={() => {
                    setFocusedField('detailAddress');
                    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 140);
                  }}
                  onBlur={() => setFocusedField((f) => (f === 'detailAddress' ? '' : f))}
                  onChangeText={(v) => setForm({ ...form, detailAddress: v })}
                />
              </View>
            </View>
          </View>

          {/* 약관 동의 및 가입 완료 영역 */}
          <View style={[st.agreeCard, isMini && { padding: 13 }]}>
            <TouchableOpacity
              style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}
              activeOpacity={0.75}
              onPress={() => {
                Haptics.selectionAsync();
                setIsAgreed(!isAgreed);
              }}
            >
              <Ionicons
                name={isAgreed ? 'checkbox' : 'square-outline'}
                size={21}
                color={isAgreed ? '#111827' : '#9CA3AF'}
              />
              <Text style={st.agreeTxt}>{t.agreeTerms}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={st.termsChip}
              onPress={() => {
                Keyboard.dismiss();
                setTermsModalOpen(true);
              }}
            >
              <Text style={st.termsChipTxt}>{t.viewTerms}</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[
              st.submitBtn,
              isMini && { height: 46 },
              !isFormComplete && { backgroundColor: '#6B7280' },
            ]}
            activeOpacity={0.85}
            onPress={handleSignUp}
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={st.submitBtnTxt}>{t.signUpBtn}</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </View>

      {/* 주소 검색 바텀시트 모달 (키보드 가림 없는 전용 시트) */}
      <Modal
        visible={addrModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAddrModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={st.modalBackdrop}
        >
          <TouchableOpacity
            style={{ flex: 1 }}
            activeOpacity={1}
            onPress={() => setAddrModalOpen(false)}
          />
          <View style={[st.sheetBox, { maxHeight: '84%' }]}>
            <View style={st.sheetHeader}>
              <Text style={st.sheetTitle}>{t.modalAddrTitle}</Text>
              <TouchableOpacity onPress={() => setAddrModalOpen(false)} style={{ padding: 4 }}>
                <Ionicons name="close" size={23} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <View style={st.modalSearchRow}>
              <View style={[st.inputWrap, { flex: 1, height: 42, backgroundColor: '#F8F9FA' }]}>
                <Ionicons name="search" size={17} color="#9CA3AF" style={{ marginRight: 7 }} />
                <TextInput
                  style={st.input}
                  placeholder={t.modalAddrPh}
                  placeholderTextColor="#9CA3AF"
                  autoFocus
                  autoCorrect={false}
                  spellCheck={false}
                  returnKeyType="search"
                  value={searchKeyword}
                  onChangeText={setSearchKeyword}
                  onSubmitEditing={handleSearchAddress}
                />
                {searchKeyword.length > 0 && (
                  <TouchableOpacity onPress={() => setSearchKeyword('')}>
                    <Ionicons name="close-circle" size={17} color="#D1D5DB" />
                  </TouchableOpacity>
                )}
              </View>
              <TouchableOpacity style={st.modalSearchBtn} onPress={handleSearchAddress}>
                <Text style={st.modalSearchBtnTxt}>{t.searchBtn}</Text>
              </TouchableOpacity>
            </View>

            {searchKeyword.trim().length > 1 && (
              <TouchableOpacity
                style={st.directAddrBar}
                onPress={() => selectAddressFromModal(searchKeyword.trim())}
              >
                <Text style={st.directAddrTxt} numberOfLines={1}>
                  '{searchKeyword.trim()}' {t.directUse}
                </Text>
              </TouchableOpacity>
            )}

            <ScrollView
              style={{ marginTop: 8, minHeight: 160 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {isSearching ? (
                <ActivityIndicator style={{ marginVertical: 26 }} color="#111827" />
              ) : searchResults.length > 0 ? (
                searchResults.map((item, idx) => {
                  const roadAddr = item.road_address_name || item.address_name;
                  return (
                    <TouchableOpacity
                      key={`${roadAddr}-${idx}`}
                      style={st.addrResultItem}
                      onPress={() => selectAddressFromModal(roadAddr)}
                    >
                      <Text style={st.addrPlaceTitle}>{item.place_name || roadAddr}</Text>
                      {item.road_address_name ? (
                        <Text style={st.addrRoadSub}>{item.road_address_name}</Text>
                      ) : null}
                      {item.address_name && item.address_name !== item.road_address_name ? (
                        <Text style={st.addrJibunSub}>지번: {item.address_name}</Text>
                      ) : null}
                    </TouchableOpacity>
                  );
                })
              ) : (
                <View style={{ paddingVertical: 32, alignItems: 'center' }}>
                  <Ionicons name="location-outline" size={32} color="#D1D5DB" />
                  <Text style={{ fontSize: 12.5, color: '#9CA3AF', marginTop: 8, textAlign: 'center' }}>
                    {hasSearchedOnce
                      ? '검색 결과가 없습니다. 위 [직접 등록하기] 버튼을 눌러 입력하실 수 있습니다.'
                      : '도로명, 건물명 또는 회사 주소를 검색해 주세요.'}
                  </Text>
                </View>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 이용약관 및 개인정보처리방침 바텀시트 모달 */}
      <Modal
        visible={termsModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTermsModalOpen(false)}
      >
        <View style={st.modalBackdrop}>
          <TouchableOpacity
            style={{ flex: 1 }}
            activeOpacity={1}
            onPress={() => setTermsModalOpen(false)}
          />
          <View style={[st.sheetBox, { maxHeight: '76%' }]}>
            <View style={st.sheetHeader}>
              <Text style={st.sheetTitle}>{t.termsTitle}</Text>
              <TouchableOpacity onPress={() => setTermsModalOpen(false)} style={{ padding: 4 }}>
                <Ionicons name="close" size={23} color="#6B7280" />
              </TouchableOpacity>
            </View>
            <ScrollView
              style={{ backgroundColor: '#F8F9FA', borderRadius: 10, padding: 14, marginBottom: 14 }}
              showsVerticalScrollIndicator={false}
            >
              <Text style={{ fontSize: 13, color: '#374151', lineHeight: 21 }}>
                {TERMS_SUMMARY_TEXT}
              </Text>
            </ScrollView>
            <TouchableOpacity
              style={st.termsAgreeBtn}
              onPress={() => {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                setIsAgreed(true);
                setTermsModalOpen(false);
              }}
            >
              <Text style={st.submitBtnTxt}>{t.agreeAndClose}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* 다국어 선택 모달 */}
      <Modal
        visible={isLangMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsLangMenuOpen(false)}
      >
        <TouchableWithoutFeedback onPress={() => setIsLangMenuOpen(false)}>
          <View style={st.langModalOverlay}>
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
  navHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  backBtn: { width: 40, alignItems: 'flex-start', justifyContent: 'center' },
  navTitle: { fontSize: 16.5, fontWeight: '700', color: '#111827' },
  langBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  langBtnText: { fontSize: 11.5, fontWeight: '700', color: '#111827' },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 36,
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
  },
  introBanner: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  badgePill: {
    alignSelf: 'flex-start',
    backgroundColor: '#EA580C',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
    marginBottom: 6,
  },
  badgePillTxt: { color: '#FFFFFF', fontSize: 10, fontWeight: '700', letterSpacing: 0.3 },
  introDesc: { fontSize: 12.5, fontWeight: '600', color: '#9A3412', lineHeight: 18 },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#EAECEF',
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: '#111827', marginBottom: 12 },
  sectionHint: { fontSize: 11.5, fontWeight: '500', color: '#6B7280', marginBottom: 11, lineHeight: 16 },
  fieldGroup: { marginBottom: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 12, fontWeight: '700', color: '#374151', marginBottom: 6 },
  matchOkTxt: { fontSize: 11, fontWeight: '700', color: '#059669', marginBottom: 6 },
  matchNoTxt: { fontSize: 11, fontWeight: '700', color: '#DC2626', marginBottom: 6 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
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
  managerGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  managerChip: {
    minWidth: '30%',
    flexGrow: 1,
    paddingVertical: 10.5,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#EAECEF',
    backgroundColor: '#F8F9FA',
    alignItems: 'center',
  },
  managerChipActive: { backgroundColor: '#111827', borderColor: '#111827' },
  managerChipText: { fontSize: 13, fontWeight: '600', color: '#4B5563' },
  managerChipTextActive: { color: '#FFFFFF', fontWeight: '700' },
  addrTriggerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  addrTriggerTxt: { flex: 1, fontSize: 13, fontWeight: '600', color: '#9A3412' },
  selectedAddrCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  selectedAddrText: { fontSize: 13, fontWeight: '600', color: '#111827', lineHeight: 18 },
  changeAddrBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 10,
    paddingVertical: 5.5,
    borderRadius: 7,
  },
  changeAddrTxt: { fontSize: 11.5, fontWeight: '700', color: '#374151' },
  agreeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#EAECEF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  agreeTxt: { marginLeft: 8, fontSize: 12.5, fontWeight: '600', color: '#111827', flex: 1 },
  termsChip: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
  },
  termsChipTxt: { fontSize: 11.5, fontWeight: '700', color: '#EA580C' },
  submitBtn: {
    height: 48,
    borderRadius: 10,
    backgroundColor: '#111827',
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitBtnTxt: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(17,24,39,0.48)',
    justifyContent: 'flex-end',
  },
  sheetBox: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    borderTopWidth: 1,
    borderColor: '#EAECEF',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  sheetTitle: { fontSize: 16, fontWeight: '700', color: '#111827' },
  modalSearchRow: { flexDirection: 'row', gap: 8 },
  modalSearchBtn: {
    backgroundColor: '#111827',
    paddingHorizontal: 16,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalSearchBtnTxt: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  directAddrBar: {
    marginTop: 8,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  directAddrTxt: { fontSize: 12.5, fontWeight: '700', color: '#EA580C' },
  addrResultItem: {
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  addrPlaceTitle: { fontSize: 13.5, fontWeight: '700', color: '#111827' },
  addrRoadSub: { fontSize: 12, color: '#4B5563', marginTop: 2 },
  addrJibunSub: { fontSize: 11.5, color: '#9CA3AF', marginTop: 1 },
  termsAgreeBtn: {
    height: 46,
    borderRadius: 10,
    backgroundColor: '#111827',
    justifyContent: 'center',
    alignItems: 'center',
  },
  langModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(17,24,39,0.35)',
    alignItems: 'flex-end',
    paddingTop: 56,
    paddingRight: 16,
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
