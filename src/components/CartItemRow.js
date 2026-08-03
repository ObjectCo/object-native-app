import React, { useState, useEffect } from 'react';
// 💡 Image는 expo-image에서 가져오기 위해 react-native 임포트에서 제거했습니다.
import { View, Text, TouchableOpacity, TextInput, ScrollView, Linking, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Swipeable } from 'react-native-gesture-handler';
import FallbackThumbnail from './FallbackThumbnail';
import { fetchThumbnailFromURL } from '../utils';

// 💡 [신규] 성능 최적화 라이브러리 추가
import { Image } from 'expo-image';

const CartItemRow = ({ item, index, cart, updateCart, handleDelete, toggleOption, setFolderMoveItem, setZoomImage }) => {
  const [localThumb, setLocalThumb] = useState(item.thumb);

  useEffect(() => {
    if (!localThumb && item.url) {
      fetchThumbnailFromURL(item.url).then(img => {
        if (img) setLocalThumb(img);
      });
    }
  }, [item.url, localThumb]); // 의존성 배열 보완

  const thumbToUse = localThumb || item.thumb;

  return (
    <Swipeable renderRightActions={() => (
      <TouchableOpacity style={styles.deleteBtn} onPress={() => handleDelete(index)}>
        <Ionicons name="trash-outline" size={24} color="white" />
        <Text style={styles.deleteBtnText}>삭제</Text>
      </TouchableOpacity>
    )}>
      <View style={styles.cartItem}>
        
        {/* 과거 신청 이력 배지 (B&W 톤으로 정제) */}
        {item.prevOrderDate && (
          <View style={styles.historyBadge}>
            <Ionicons name="time-outline" size={14} color="#000" style={{marginRight: 4}} />
            <Text style={styles.historyBadgeText}>과거 신청 이력 있음 ({item.prevOrderDate})</Text>
          </View>
        )}

        <View style={styles.topRow}>
          <TouchableOpacity onPress={() => thumbToUse && setZoomImage(thumbToUse)} style={styles.thumbWrapper} activeOpacity={0.8}>
            {thumbToUse ? (
              <View>
                {/* 💡 expo-image 적용 완료 (메모리 절약, 페이드인 효과) */}
                <Image source={{uri: thumbToUse}} style={styles.thumbImage} contentFit="cover" transition={200} />
                <View style={styles.zoomIcon}><Ionicons name="scan" size={12} color="white"/></View>
              </View>
            ) : (
              <FallbackThumbnail size={70} />
            )}
          </TouchableOpacity>

          <View style={styles.infoWrapper}>
            <TouchableOpacity onPress={() => setFolderMoveItem(index)} style={styles.folderBadge}>
              <Text style={styles.folderBadgeText}>{item.project || '기본 보관함'}</Text>
              <Ionicons name="chevron-down" size={12} color="#666" />
            </TouchableOpacity>
            
            <Text style={styles.itemTitle}>{item.article}</Text>
            {item.priceStr !== "" && <Text style={styles.itemPrice}>{item.priceStr}</Text>}
            
            {item.url ? (
              <TouchableOpacity style={styles.linkBtn} onPress={() => Linking.openURL(item.url)}>
                <Ionicons name="link" size={14} color="#666" />
                <Text style={styles.linkText}>웹사이트 상세 확인</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* Emojis를 Ionicons로 대체하여 깨짐 현상 완벽 해결 */}
        <View style={styles.pillContainer}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <TouchableOpacity style={[styles.pill, item.inqStock && styles.pillActive]} onPress={() => toggleOption(index, 'inqStock')}>
              <Ionicons name="cube-outline" size={14} color={item.inqStock ? '#fff' : '#666'} />
              <Text style={[styles.pillText, item.inqStock && styles.pillTextActive]}>재고 문의</Text>
            </TouchableOpacity>
            
            <TouchableOpacity style={[styles.pill, item.inqRestock && styles.pillActive]} onPress={() => toggleOption(index, 'inqRestock')}>
              <Ionicons name="calendar-outline" size={14} color={item.inqRestock ? '#fff' : '#666'} />
              <Text style={[styles.pillText, item.inqRestock && styles.pillTextActive]}>입고 일정</Text>
            </TouchableOpacity>
            
            <TouchableOpacity style={[styles.pill, item.inqMoq && styles.pillActive]} onPress={() => toggleOption(index, 'inqMoq')}>
              <Ionicons name="time-outline" size={14} color={item.inqMoq ? '#fff' : '#666'} />
              <Text style={[styles.pillText, item.inqMoq && styles.pillTextActive]}>MOQ / LT</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>

        {/* 예상 소요량 입력 영역 */}
        {item.priceNum > 0 && (
          <View style={styles.estimateBox}>
            <Text style={styles.estimateLabel}>예상 소요량 입력 (가견적)</Text>
            <View style={styles.estimateInputRow}>
              <TextInput 
                style={styles.yardInput} 
                keyboardType="number-pad" 
                placeholder="0" 
                placeholderTextColor="#999"
                value={item.estYards ? String(item.estYards) : ''} 
                onChangeText={(t) => {
                  const newCart = [...cart]; 
                  newCart[index].estYards = Number(t); 
                  updateCart(newCart);
                }} 
              />
              <Text style={styles.yardUnit}>Yds</Text>
              <Text style={styles.estimateTotal}>₩ {((item.priceNum * (item.estYards || 0))).toLocaleString()}</Text>
            </View>
          </View>
        )}
      </View>
    </Swipeable>
  );
};

const styles = StyleSheet.create({
  deleteBtn: { backgroundColor: '#ef4444', justifyContent: 'center', alignItems: 'center', width: 80, height: '100%' }, 
  deleteBtnText: { color: '#fff', fontSize: 12, fontWeight: '700', marginTop: 4 },
  
  cartItem: { backgroundColor: '#fff', width: '100%', marginBottom: 12 },
  
  historyBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8f8f8', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, marginBottom: 12, alignSelf: 'flex-start', borderWidth: 1, borderColor: '#e5e5e5' },
  historyBadgeText: { color: '#000', fontWeight: '700', fontSize: 11 },
  
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  thumbWrapper: { marginRight: 14 },
  thumbImage: { width: 72, height: 72, borderRadius: 10, backgroundColor: '#f5f5f5', borderWidth: 1, borderColor: '#f0f0f0' },
  zoomIcon: { position: 'absolute', bottom: 4, right: 4, backgroundColor: 'rgba(0,0,0,0.6)', padding: 4, borderRadius: 10 },
  
  infoWrapper: { flex: 1 },
  folderBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#f8f8f8', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, alignSelf: 'flex-start', marginBottom: 6 },
  folderBadgeText: { fontSize: 11, fontWeight: '800', color: '#333' },
  itemTitle: { fontSize: 16, fontWeight: '900', color: '#000', marginBottom: 2 },
  itemPrice: { fontSize: 14, fontWeight: '700', color: '#666' },
  
  linkBtn: { flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 4 },
  linkText: { fontSize: 12, color: '#666', textDecorationLine: 'underline', fontWeight: '500' },
  
  pillContainer: { marginTop: 16, marginBottom: 4 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#f8f8f8', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, marginRight: 8, borderWidth: 1, borderColor: '#e5e5e5' },
  pillActive: { backgroundColor: '#000', borderColor: '#000' },
  pillText: { fontSize: 13, fontWeight: '700', color: '#666' },
  pillTextActive: { color: '#fff' },
  
  estimateBox: { marginTop: 16, backgroundColor: '#f8f8f8', padding: 14, borderRadius: 10, borderWidth: 1, borderColor: '#f0f0f0' },
  estimateLabel: { fontWeight: '700', color: '#666', fontSize: 12 },
  estimateInputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  yardInput: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e5e5e5', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8, width: 80, fontSize: 15, fontWeight: '700', color: '#000', textAlign: 'center' },
  yardUnit: { fontWeight: '800', color: '#333', fontSize: 14 },
  estimateTotal: { flex: 1, textAlign: 'right', fontWeight: '900', color: '#000', fontSize: 18 }
});

export default CartItemRow;