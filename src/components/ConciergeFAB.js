import React, { useContext, useState, useEffect } from 'react';
import { TouchableOpacity, View, Text, StyleSheet, Keyboard, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { ConciergeContext } from './ConciergeSystem';
import { useResponsive } from '../utils/responsive';

export default function ConciergeFAB() {
  const concierge = useContext(ConciergeContext);
  const { isMini } = useResponsive();
  const [kbVisible, setKbVisible] = useState(false);

  useEffect(() => {
    const showEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEv, () => setKbVisible(true));
    const s2 = Keyboard.addListener(hideEv, () => setKbVisible(false));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  if (!concierge || concierge.myActiveCall || kbVisible) return null;

  return (
    <TouchableOpacity
      style={[
        st.pillFab,
        isMini && { bottom: 14, right: 12, paddingHorizontal: 12, paddingVertical: 9 },
      ]}
      activeOpacity={0.86}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        concierge.openCallModal('');
      }}
    >
      <View style={st.orangeDot} />
      <Ionicons name="notifications-outline" size={isMini ? 15 : 16} color="#FFFFFF" />
      <Text style={[st.fabLabel, isMini && { fontSize: 12 }]}>매니저 호출</Text>
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  pillFab: {
    position: 'absolute',
    bottom: 18,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#111827',
    paddingHorizontal: 14,
    paddingVertical: 10.5,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#374151',
    elevation: 5,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    zIndex: 120,
  },
  orangeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#F97316',
  },
  fabLabel: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
});
