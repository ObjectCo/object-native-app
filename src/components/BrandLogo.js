import React from 'react';
import { View, Text, Image, StyleSheet, Platform } from 'react-native';

const CUSTOM_LOGO_SOURCE = null;

export default function BrandLogo({ variant = 'header', isMini = false, style }) {
  const isHero = variant === 'hero';

  if (CUSTOM_LOGO_SOURCE) {
    const imgW = isHero ? (isMini ? 176 : 204) : (isMini ? 114 : 128);
    const imgH = isHero ? (isMini ? 48 : 56) : (isMini ? 26 : 30);
    return (
      <View style={[st.wrap, style]}>
        <Image source={CUSTOM_LOGO_SOURCE} style={{ width: imgW, height: imgH }} resizeMode="contain" />
      </View>
    );
  }

  return (
    <View style={[st.wrap, style]}>
      <Text
        numberOfLines={1}
        style={[
          st.wordmark,
          isHero
            ? {
                fontSize: isMini ? 30 : 34,
                letterSpacing: -1.2,
              }
            : {
                fontSize: isMini ? 19.5 : 21,
                letterSpacing: -0.8,
              },
        ]}
      >
        object<Text style={st.dot}>.</Text>tex
      </Text>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmark: {
    fontWeight: '900',
    color: '#000000',
    textAlign: 'center',
    includeFontPadding: false,
    fontFamily: Platform.select({ ios: 'System', android: 'sans-serif-black' }),
  },
  dot: {
    color: '#000000',
    fontWeight: '900',
  },
});
