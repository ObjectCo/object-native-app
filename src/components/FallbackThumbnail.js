import React from 'react';
import { View, Text } from 'react-native';
import { theme } from '../theme';

const FallbackThumbnail = ({ size = 80 }) => (
  <View style={{ width: size, height: size, backgroundColor: theme.placeholder, borderRadius: 12, justifyContent: 'center', alignItems: 'center' }}>
    <Text style={{color: 'white', fontWeight: '900', fontSize: size/4}}>O.T</Text>
  </View>
);

export default FallbackThumbnail;