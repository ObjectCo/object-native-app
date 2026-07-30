import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert, ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../supabase'; // 💡 최상단 supabase.js 경로
import { theme, globalStyles as styles } from '../theme';

export default function ResetPasswordScreen({ navigation }) {
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleResetPassword = async () => {
    if (!email.trim()) {
      return Alert.alert('알림', '가입하신 이메일 주소를 입력해주세요.');
    }

    setIsLoading(true);
    try {
      // 💡 Supabase의 비밀번호 재설정 이메일 발송 함수
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      
      if (error) throw error;

      Alert.alert(
        '이메일 발송 완료', 
        '비밀번호 재설정 링크가 포함된 이메일이 발송되었습니다. 메일함을 확인해주세요.'
      );
      navigation.goBack(); // 발송 성공 시 로그인 화면으로 복귀

    } catch (error) {
      Alert.alert('발송 실패', error.message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 10 }}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={28} color="#000" />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: '800', marginLeft: 15 }}>비밀번호 찾기</Text>
      </View>

      <View style={{ padding: 30, marginTop: 20 }}>
        <Text style={[styles.loginDesc, { marginBottom: 30 }]}>
          가입 시 사용하신 이메일 주소를 입력하시면,{'\n'}비밀번호를 재설정할 수 있는 링크를 보내드립니다.
        </Text>

        <View style={styles.inputGroup}>
          <Text style={styles.label}>이메일 주소</Text>
          <TextInput 
            style={styles.input} 
            placeholder="예: admin@company.com" 
            keyboardType="email-address" 
            autoCapitalize="none"
            value={email} 
            onChangeText={setEmail} 
          />
        </View>

        <TouchableOpacity 
          style={[styles.btnLarge, { marginTop: 20 }]} 
          onPress={handleResetPassword} 
          disabled={isLoading}
        >
          {isLoading ? (
            <ActivityIndicator color="white" />
          ) : (
            <Text style={styles.btnLargeText}>재설정 링크 받기</Text>
          )}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}