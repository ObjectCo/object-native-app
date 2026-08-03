import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated } from 'react-native';

export default function SkeletonCard() {
  const opacity = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 600, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.3, duration: 600, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return (
    <Animated.View style={[styles.card, { opacity }]}>
      <View style={styles.headerRow}>
        <View style={styles.avatarSkeleton} />
        <View style={styles.textColumn}>
          <View style={styles.titleSkeleton} />
          <View style={styles.subTitleSkeleton} />
        </View>
      </View>
      <View style={styles.contentSkeleton} />
      <View style={styles.contentSkeletonShort} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#f0f0f0',
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  avatarSkeleton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#e2e8f0',
  },
  textColumn: {
    marginLeft: 12,
    flex: 1,
  },
  titleSkeleton: {
    width: '40%',
    height: 14,
    backgroundColor: '#e2e8f0',
    borderRadius: 4,
    marginBottom: 6,
  },
  subTitleSkeleton: {
    width: '25%',
    height: 10,
    backgroundColor: '#f1f5f9',
    borderRadius: 4,
  },
  contentSkeleton: {
    width: '100%',
    height: 16,
    backgroundColor: '#f1f5f9',
    borderRadius: 4,
    marginBottom: 8,
  },
  contentSkeletonShort: {
    width: '60%',
    height: 16,
    backgroundColor: '#f1f5f9',
    borderRadius: 4,
  },
});