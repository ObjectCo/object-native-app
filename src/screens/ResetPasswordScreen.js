import React, { useState, useContext } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import { useResponsive, useKeyboardOverlap } from '../utils/responsive';

const i18n = {
  KO: {
    title: '비밀번호 재설정',
    step1Badge: 'STEP 1 · 이메일 인증',
    step2Badge: 'STEP 2 · 새 비밀번호 설정',
    step1Desc: '가입하신 이메일 주소를 입력하시면 비밀번호 재설정 인증코드를 발송해 드립니다.',
    step2Desc: '메일로 수신한 인증코드와 새로 사용할 비밀번호를 입력해 주세요.',
    emailLabel: '가입 이메일 주소',
    emailPh: 'buyer@company.com',
    sendBtn: '인증코드 메일 받기',
    haveCodeLink: '이미 인증코드를 받으셨나요? 바로 입력하기 →',
    otpLabel: '이메일 인증코드',
    otpPh: '수신한 인증코드 입력',
    newPwdLabel: '새 비밀번호 (6자 이상)',
    newPwdPh: '새 비밀번호 입력',
    confirmPwdLabel: '새 비밀번호 확인',
    confirmPwdPh: '새 비밀번호 재입력',
    changeBtn: '새 비밀번호로 변경 완료',
    resendLink: '이메일 다시 입력 / 인증코드 재발송',
    errEmail: '가입하신 이메일 주소를 입력해 주세요.',
    sentTitle: '발송 완료',
    sentBody: '이메일로 발송된 인증코드를 입력해 새 비밀번호를 설정해 주세요.',
    errOtpReq: '인증코드와 새 비밀번호를 모두 입력해 주세요.',
    errPwdLen: '비밀번호는 6자 이상이어야 합니다.',
    errPwdMatch: '새 비밀번호가 일치하지 않습니다.',
    doneTitle: '변경 완료',
    doneBody: '새 비밀번호가 적용되어 자동 로그인됩니다.',
    errVerify: '인증코드가 만료되었거나 올바르지 않습니다. 다시 발송 후 시도해 주세요.',
  },
  EN: {
    title: 'Reset Password',
    step1Badge: 'STEP 1 · EMAIL VERIFICATION',
    step2Badge: 'STEP 2 · SET NEW PASSWORD',
    step1Desc: 'Enter your registered email address to receive a password recovery code.',
    step2Desc: 'Enter the verification code sent to your email and set a new password.',
    emailLabel: 'Registered Email Address',
    emailPh: 'buyer@company.com',
    sendBtn: 'Send Verification Code',
    haveCodeLink: 'Already have a code? Enter code →',
    otpLabel: 'Verification Code',
    otpPh: 'Enter code from email',
    newPwdLabel: 'New Password (6+ chars)',
    newPwdPh: 'Enter new password',
    confirmPwdLabel: 'Confirm New Password',
    confirmPwdPh: 'Re-enter new password',
    changeBtn: 'Update Password',
    resendLink: 'Change email / Resend code',
    errEmail: 'Please enter your email address.',
    sentTitle: 'Code Sent',
    sentBody: 'Please check your inbox and enter the verification code.',
    errOtpReq: 'Please enter both the code and your new password.',
    errPwdLen: 'Password must be at least 6 characters.',
    errPwdMatch: 'Passwords do not match.',
    doneTitle: 'Password Updated',
    doneBody: 'Your password has been updated.',
    errVerify: 'Invalid or expired verification code. Please request a new code.',
  },
  JP: {
    title: 'パスワード再設定',
    step1Badge: 'STEP 1 · メール認証',
    step2Badge: 'STEP 2 · 新しいパスワード設定',
    step1Desc: 'ご登録のメールアドレスを入力すると、認証コードをお送りします。',
    step2Desc: 'メールに届いた認証コードと新しいパスワードを入力してください。',
    emailLabel: '登録メールアドレス',
    emailPh: 'buyer@company.com',
    sendBtn: '認証コードを受け取る',
    haveCodeLink: 'すでにコードをお持ちですか？ コード入力へ →',
    otpLabel: 'メール認証コード',
    otpPh: 'メール記載のコードを入力',
    newPwdLabel: '新しいパスワード (6文字以上)',
    newPwdPh: '新しいパスワードを入力',
    confirmPwdLabel: '新しいパスワード確認',
    confirmPwdPh: '新しいパスワードを再入力',
    changeBtn: 'パスワード変更を完了する',
    resendLink: 'メールアドレス変更 / コード再送信',
    errEmail: 'メールアドレスを入力してください。',
    sentTitle: '送信完了',
    sentBody: 'メールで届いた認証コードを入力してください。',
    errOtpReq: '認証コードと新しいパスワードを入力してください。',
    errPwdLen: 'パスワードは6文字以上である必要があります。',
    errPwdMatch: 'パスワードが一致しません。',
    doneTitle: '変更完了',
    doneBody: '新しいパスワードが適用されました。',
    errVerify: 'コードが期限切れか正しくありません。再送信してお試しください。',
  },
  CN: {
    title: '重置密码',
    step1Badge: 'STEP 1 · 邮箱验证',
    step2Badge: 'STEP 2 · 设置新密码',
    step1Desc: '请输入您注册的电子邮箱，我们将发送密码重置验证码。',
    step2Desc: '请输入邮件中收到的验证码以及新密码。',
    emailLabel: '注册电子邮箱',
    emailPh: 'buyer@company.com',
    sendBtn: '发送验证码邮件',
    haveCodeLink: '已收到验证码？直接输入 →',
    otpLabel: '邮箱验证码',
    otpPh: '输入邮件中的验证码',
    newPwdLabel: '新密码 (至少6位)',
    newPwdPh: '请输入新密码',
    confirmPwdLabel: '确认新密码',
    confirmPwdPh: '请再次输入新密码',
    changeBtn: '确认修改密码',
    resendLink: '重新输入邮箱 / 重新发送',
    errEmail: '请输入您注册的电子邮箱。',
    sentTitle: '发送成功',
    sentBody: '请查收邮件并输入验证码。',
    errOtpReq: '请输入验证码和新密码。',
    errPwdLen: '密码长度至少为6位。',
    errPwdMatch: '两次输入的密码不一致。',
    doneTitle: '修改成功',
    doneBody: '新密码已生效并自动登录。',
    errVerify: '验证码已过期或不正确，请重新发送后再试。',
  },
};

export default function ResetPasswordScreen({ navigation }) {
  const { lang } = useContext(AppContext);
  const { isMini } = useResponsive();
  const { containerRef, kbOverlap } = useKeyboardOverlap();
  const t = i18n[lang || 'KO'] || i18n.KO;

  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [focusedField, setFocusedField] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSendEmail = async () => {
    if (!email.trim()) return Alert.alert('알림', t.errEmail);
    Keyboard.dismiss();
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
      if (error) throw error;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStep(2);
      Alert.alert(t.sentTitle, t.sentBody);
    } catch (error) {
      Alert.alert('오류', error.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyAndChange = async () => {
    if (!otpCode.trim() || !newPassword) {
      return Alert.alert('알림', t.errOtpReq);
    }
    if (newPassword.length < 6) {
      return Alert.alert('알림', t.errPwdLen);
    }
    if (newPassword !== confirmPassword) {
      return Alert.alert('알림', t.errPwdMatch);
    }

    Keyboard.dismiss();
    setIsLoading(true);
    try {
      const { error: otpErr } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: otpCode.trim(),
        type: 'recovery',
      });
      if (otpErr) throw otpErr;

      const { error: updErr } = await supabase.auth.updateUser({ password: newPassword });
      if (updErr) throw updErr;

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(t.doneTitle, t.doneBody);
    } catch (error) {
      Alert.alert('인증 오류', t.errVerify);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={st.safe}>
      <View style={st.navHeader}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={{ width: 40, justifyContent: 'center' }}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="chevron-back" size={25} color="#111827" />
        </TouchableOpacity>
        <Text style={st.navTitle}>{t.title}</Text>
        <View style={{ width: 40 }} />
      </View>

      <View
        ref={containerRef}
        collapsable={false}
        style={{ flex: 1, paddingBottom: kbOverlap }}
      >
        <ScrollView
          contentContainerStyle={[st.scrollContent, isMini && { paddingHorizontal: 14 }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <View style={st.card}>
            <View style={st.stepPill}>
              <Text style={st.stepPillTxt}>{step === 1 ? t.step1Badge : t.step2Badge}</Text>
            </View>
            <Text style={st.descText}>{step === 1 ? t.step1Desc : t.step2Desc}</Text>

            <View style={st.fieldGroup}>
              <Text style={st.label}>{t.emailLabel}</Text>
              <View
                style={[
                  st.inputWrap,
                  step === 2 && { backgroundColor: '#F3F4F6' },
                  focusedField === 'email' && st.inputWrapFocused,
                ]}
              >
                <Ionicons name="mail-outline" size={17} color="#9CA3AF" style={{ marginRight: 8 }} />
                <TextInput
                  style={[st.input, step === 2 && { color: '#6B7280' }]}
                  placeholder={t.emailPh}
                  placeholderTextColor="#9CA3AF"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  editable={step === 1}
                  value={email}
                  onFocus={() => setFocusedField('email')}
                  onBlur={() => setFocusedField('')}
                  onChangeText={setEmail}
                  onSubmitEditing={() => {
                    if (step === 1) handleSendEmail();
                  }}
                />
              </View>
            </View>

            {step === 1 ? (
              <>
                <TouchableOpacity
                  style={st.primaryBtn}
                  onPress={handleSendEmail}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={st.primaryBtnTxt}>{t.sendBtn}</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={st.subActionLink}
                  onPress={() => {
                    if (!email.trim()) return Alert.alert('알림', t.errEmail);
                    setStep(2);
                  }}
                >
                  <Text style={st.accentLinkTxt}>{t.haveCodeLink}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View style={st.fieldGroup}>
                  <Text style={st.label}>{t.otpLabel}</Text>
                  <View
                    style={[
                      st.inputWrap,
                      focusedField === 'otp' && st.inputWrapFocused,
                    ]}
                  >
                    <Ionicons name="key-outline" size={17} color="#9CA3AF" style={{ marginRight: 8 }} />
                    <TextInput
                      style={st.input}
                      placeholder={t.otpPh}
                      placeholderTextColor="#9CA3AF"
                      autoCapitalize="none"
                      autoCorrect={false}
                      spellCheck={false}
                      value={otpCode}
                      onFocus={() => setFocusedField('otp')}
                      onBlur={() => setFocusedField('')}
                      onChangeText={setOtpCode}
                    />
                  </View>
                </View>

                <View style={st.fieldGroup}>
                  <Text style={st.label}>{t.newPwdLabel}</Text>
                  <View
                    style={[
                      st.inputWrap,
                      focusedField === 'newPwd' && st.inputWrapFocused,
                    ]}
                  >
                    <Ionicons name="lock-closed-outline" size={17} color="#9CA3AF" style={{ marginRight: 8 }} />
                    <TextInput
                      style={st.input}
                      placeholder={t.newPwdPh}
                      placeholderTextColor="#9CA3AF"
                      secureTextEntry={!showPwd}
                      autoCapitalize="none"
                      autoCorrect={false}
                      spellCheck={false}
                      value={newPassword}
                      onFocus={() => setFocusedField('newPwd')}
                      onBlur={() => setFocusedField('')}
                      onChangeText={setNewPassword}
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

                <View style={st.fieldGroup}>
                  <Text style={st.label}>{t.confirmPwdLabel}</Text>
                  <View
                    style={[
                      st.inputWrap,
                      focusedField === 'confirmPwd' && st.inputWrapFocused,
                    ]}
                  >
                    <Ionicons name="checkmark-circle-outline" size={17} color="#9CA3AF" style={{ marginRight: 8 }} />
                    <TextInput
                      style={st.input}
                      placeholder={t.confirmPwdPh}
                      placeholderTextColor="#9CA3AF"
                      secureTextEntry={!showPwd}
                      autoCapitalize="none"
                      autoCorrect={false}
                      spellCheck={false}
                      value={confirmPassword}
                      onFocus={() => setFocusedField('confirmPwd')}
                      onBlur={() => setFocusedField('')}
                      onChangeText={setConfirmPassword}
                      onSubmitEditing={handleVerifyAndChange}
                    />
                  </View>
                </View>

                <TouchableOpacity
                  style={st.primaryBtn}
                  onPress={handleVerifyAndChange}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={st.primaryBtnTxt}>{t.changeBtn}</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity style={st.subActionLink} onPress={() => setStep(1)}>
                  <Text style={st.mutedLinkTxt}>{t.resendLink}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </ScrollView>
      </View>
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
  navTitle: { fontSize: 16.5, fontWeight: '700', color: '#111827' },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  stepPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 6,
    marginBottom: 10,
  },
  stepPillTxt: { fontSize: 11, fontWeight: '700', color: '#EA580C' },
  descText: { fontSize: 13, color: '#4B5563', lineHeight: 19, marginBottom: 16, fontWeight: '500' },
  fieldGroup: { marginBottom: 13 },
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
  primaryBtn: {
    marginTop: 6,
    height: 47,
    borderRadius: 10,
    backgroundColor: '#111827',
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryBtnTxt: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '700' },
  subActionLink: { alignSelf: 'center', marginTop: 15, paddingVertical: 4 },
  accentLinkTxt: { color: '#EA580C', fontSize: 12.5, fontWeight: '700' },
  mutedLinkTxt: { color: '#6B7280', fontSize: 12.5, fontWeight: '600' },
});
