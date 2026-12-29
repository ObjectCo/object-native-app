import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, SafeAreaView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Updates from 'expo-updates';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMsg: error?.message || '일시적인 화면 렌더링 오류' };
  }

  handleRecover = async () => {
    this.setState({ hasError: false, errorMsg: '' });
    try {
      if (!__DEV__) await Updates.reloadAsync();
    } catch (e) {}
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <SafeAreaView style={st.wrap}>
        <View style={st.card}>
          <Ionicons name="shield-checkmark-outline" size={48} color="#EA580C" />
          <Text style={st.title}>화면을 안전하게 복구합니다</Text>
          <Text style={st.desc}>일시적인 데이터 충돌이 감지되었습니다. 장바구니와 스캔 기록은 안전하게 보관되어 있습니다.</Text>
          <Text style={st.errCode} numberOfLines={2}>{this.state.errorMsg}</Text>
          <TouchableOpacity style={st.btn} onPress={this.handleRecover}>
            <Text style={st.btnTxt}>앱 화면 즉시 복구하기</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }
}

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#F8F9FA', justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: { backgroundColor: '#fff', borderRadius: 24, padding: 28, alignItems: 'center', borderWidth: 1, borderColor: '#EAECEF', width: '100%' },
  title: { fontSize: 19, fontWeight: '900', color: '#111827', marginTop: 14 },
  desc: { fontSize: 13, color: '#6B7280', textAlign: 'center', marginTop: 8, lineHeight: 20, fontWeight: '600' },
  errCode: { fontSize: 11, color: '#9CA3AF', marginTop: 10, backgroundColor: '#F3F4F6', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  btn: { marginTop: 20, backgroundColor: '#111827', paddingVertical: 14, paddingHorizontal: 24, borderRadius: 14, width: '100%', alignItems: 'center' },
  btnTxt: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
