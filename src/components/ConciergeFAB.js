import React, { useState, useContext } from 'react';
import { View, Text, TouchableOpacity, Modal, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { AppContext } from '../contexts/AppContext';
import { theme, globalStyles as styles } from '../theme';
import { supabase } from '../../supabase';

const ConciergeFAB = () => {
  const [modalVisible, setModalVisible] = useState(false);
  const { profile } = useContext(AppContext);

  const callStaff = async (type) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setModalVisible(false);
    if(!profile) return;
    const { error } = await supabase.from('concierge_requests').insert([{ profile_id: profile.id, request_type: type }]);
    if(!error) Alert.alert('호출 완료', `PC 현황판에 [${type}] 요청이 전달되었습니다!`);
  };

  return (
    <>
      <TouchableOpacity style={styles.fab} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setModalVisible(true); }}>
        <Ionicons name="notifications" size={26} color="white" />
      </TouchableOpacity>
      <Modal visible={modalVisible} transparent animationType="fade">
        <View style={styles.modalBg}>
          <View style={styles.conciergeSheet}>
            <Text style={styles.sheetTitle}>🛎️ 영업팀 즉시 호출</Text>
            <Text style={{color: theme.textLight, marginBottom: 25, textAlign: 'center', fontWeight:'600'}}>쇼룸 이용 중 필요한 서비스를 선택해주세요.</Text>
            <View style={{flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between'}}>
              <TouchableOpacity style={styles.callBtn} onPress={() => callStaff('원단 상세 상담')}><Text style={{fontSize: 32, marginBottom: 8}}>💬</Text><Text style={styles.callBtnText}>원단 상담</Text></TouchableOpacity>
              <TouchableOpacity style={styles.callBtn} onPress={() => callStaff('대형 롤 확인')}><Text style={{fontSize: 32, marginBottom: 8}}>🧻</Text><Text style={styles.callBtnText}>롤 확인</Text></TouchableOpacity>
              <TouchableOpacity style={styles.callBtn} onPress={() => callStaff('스와치 컷팅')}><Text style={{fontSize: 32, marginBottom: 8}}>✂️</Text><Text style={styles.callBtnText}>스와치 컷팅</Text></TouchableOpacity>
              <TouchableOpacity style={styles.callBtn} onPress={() => callStaff('음료/다과 요청')}><Text style={{fontSize: 32, marginBottom: 8}}>☕</Text><Text style={styles.callBtnText}>음료 요청</Text></TouchableOpacity>
            </View>
            <TouchableOpacity style={[styles.btnLarge, {backgroundColor: theme.bg, marginTop: 10, elevation:0}]} onPress={() => setModalVisible(false)}><Text style={{color: theme.text, fontWeight: '800'}}>닫기</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
};

export default ConciergeFAB;