import React from 'react';
import { View, Text } from 'react-native';

const FallbackThumbnail = ({ size = 80 }) => (
  <View style={{ width: size, height: size, backgroundColor: '#F3F4F6', borderRadius: 10, borderWidth: 1, borderColor: '#EAECEF', justifyContent: 'center', alignItems: 'center' }}>
    <Text style={{ color: '#9CA3AF', fontWeight: '700', fontSize: Math.max(11, Math.round(size / 4.5)) }}>object</Text>
  </View>
);

export default FallbackThumbnail;
