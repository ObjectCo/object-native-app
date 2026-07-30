import React, { useState, useEffect, useContext, useLayoutEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, FlatList, Alert, Modal, TextInput, SafeAreaView, KeyboardAvoidingView, Platform, Share, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppContext } from '../contexts/AppContext';
import * as Haptics from 'expo-haptics';

import { Image } from 'expo-image';
import { useQueryClient } from '@tanstack/react-query';

export default function CartScreen({ navigation }) {
  const { cart, updateCart, profile, submitOrderToDB, folders, setFolders } = useContext(AppContext);
  const queryClient = useQueryClient();

  useEffect(() => {
    const uniqueCart = [];
    const seenArticles = new Set();
    let hasDuplicates = false;

    cart.forEach(item => {
      if (!seenArticles.has(item.article)) {
        seenArticles.add(item.article);
        uniqueCart.push(item);
      } else {
        hasDuplicates = true;
      }
    });

    if (hasDuplicates) {
      updateCart(uniqueCart);
    }
  }, [cart, updateCart]);

  const clearCart = () => {
    Alert.alert('전체 삭제', '장바구니를 모두 비우시겠습니까?', [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => {
        updateCart([]);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }}
    ]);
  };

  // 💡 [수정] 네비게이션 헤더 우측으로 '전체 삭제' 버튼 이동 (중복 헤더 해결)
  useLayoutEffect(() => {
    if (cart.length > 0) {
      navigation.setOptions({
        headerRight: () => (
          <TouchableOpacity onPress={clearCart} style={styles.headerClearBtn}>
            <Text style={styles.headerClearBtnText}>전체 삭제</Text>
          </TouchableOpacity>
        ),
      });
    } else {
      navigation.setOptions({ headerRight: null });
    }
  }, [navigation, cart]);

  const [folderModalVisible, setFolderModalVisible] = useState(false);
  const [selectedCartIndex, setSelectedCartIndex] = useState(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [zoomImage, setZoomImage] = useState(null);

  const openFolderModal = (index) => {
    setSelectedCartIndex(index);
    setFolderModalVisible(true);
  };

  const handleAssignFolder = (folderName) => {
    if (selectedCartIndex === null) return;
    const newCart = [...cart];
    newCart[selectedCartIndex] = { ...newCart[selectedCartIndex], project: folderName };
    updateCart(newCart);
    setFolderModalVisible(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleCreateFolder = () => {
    if (!newFolderName.trim()) return;
    if (folders.includes(newFolderName.trim())) {
      Alert.alert('알림', '이미 존재하는 보관함 이름입니다.');
      return;
    }
    const newFolder = newFolderName.trim();
    setFolders([newFolder, ...folders]); 
    handleAssignFolder(newFolder);       
    setNewFolderName('');
  };

  const handleDelete = (index) => {
    const newCart = [...cart];
    newCart.splice(index, 1);
    updateCart(newCart);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const toggleOption = (index, field) => {
    const newCart = [...cart];
    newCart[index] = { ...newCart[index], [field]: !newCart[index][field] };
    updateCart(newCart);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const updateOrderType = (index, type) => {
    const newCart = [...cart];
    newCart[index].orderType = type;
    if (type === '스와치') newCart[index].estYards = 1; 
    updateCart(newCart);
    Haptics.selectionAsync();
  };

  const updateYards = (index, delta) => {
    const newCart = [...cart];
    const current = newCart[index].estYards || 1;
    const next = Math.max(1, current + delta);
    newCart[index].estYards = next;
    updateCart(newCart);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const handleCheckout = () => {
    if (cart.length === 0) return Alert.alert('알림', '장바구니가 비어 있습니다.');
    
    Alert.alert('발주 신청', '장바구니의 품목들을 일괄 신청하시겠습니까?', [
      { text: '취소', style: 'cancel' },
      { text: '신청하기', onPress: async () => {
        try {
          const totalEstimate = cart.reduce((sum, item) => sum + ((item.priceNum || 0) * (item.estYards || 0)), 0);
          
          if (typeof submitOrderToDB !== 'function') {
            Alert.alert('오류', 'Context에 submitOrderToDB 함수가 연결되지 않았습니다. AppContext.js 파일을 확인해 주세요.');
            return;
          }

          const success = await submitOrderToDB({ items: cart, totalEstimate });

          if (success) {
            updateCart([]);
            queryClient.invalidateQueries({ queryKey: ['history'] });
            navigation.navigate('History'); 
            Alert.alert('완료', '발주 신청이 성공적으로 접수되었습니다.');
          }
        } catch (error) {
          Alert.alert('오류', '접수 중 에러가 발생했습니다: ' + error.message);
        }
      }}
    ]);
  };

  const renderCartItem = ({ item, index }) => {
    const orderType = item.orderType || '스와치';
    const hasPrice = item.priceNum && item.priceNum > 0;

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <TouchableOpacity style={styles.folderChip} onPress={() => openFolderModal(index)}>
            <Ionicons name="folder-outline" size={12} color="#475569" />
            <Text style={styles.folderChipText}>{item.project || '기본 보관함'}</Text>
            <Ionicons name="chevron-down" size={12} color="#94a3b8" />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => handleDelete(index)} style={{ padding: 4 }}>
            <Ionicons name="close" size={20} color="#cbd5e1" />
          </TouchableOpacity>
        </View>

        <View style={styles.cardBody}>
          <TouchableOpacity style={styles.thumbWrapper} activeOpacity={0.85} onPress={() => setZoomImage(item.thumb)}>
            {item.thumb ? (
              <Image source={{ uri: item.thumb }} style={styles.thumb} contentFit="cover" transition={200} />
            ) : (
              <View style={styles.fallbackThumb}>
                <Text style={styles.fallbackThumbText}>{item.supplier ? item.supplier.substring(0, 2).toUpperCase() : 'O.T'}</Text>
              </View>
            )}
            <View style={styles.zoomIconOverlay}><Ionicons name="expand-outline" size={12} color="#fff" /></View>
          </TouchableOpacity>

          <View style={styles.infoWrapper}>
            <Text style={styles.supplierText} numberOfLines={1}>{item.supplier || '오브젝트컴퍼니'}</Text>
            <Text style={styles.article} numberOfLines={1}>{item.article}</Text>
            
            <Text style={styles.spec} numberOfLines={1}>{item.comp || '혼용률 정보 없음'}</Text>
            <Text style={styles.specSub}>{item.weight || '-'}  |  Width {item.width || '-'}</Text>

            <View style={styles.priceRow}>
              {hasPrice ? (
                <>
                  <Text style={styles.currencyText}>{item.currency || 'KRW'} </Text>
                  <Text style={styles.price}>{item.priceNum.toLocaleString()}</Text>
                  <Text style={styles.unitText}> / {item.unit || 'M'}</Text>
                </>
              ) : (
                <Text style={styles.price}>-</Text>
              )}
            </View>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <View style={styles.orderTypeContainer}>
            {['스와치', '샘플', '메인'].map(type => (
              <TouchableOpacity 
                key={type} 
                style={[styles.typeBtn, orderType === type && styles.typeBtnActive]}
                onPress={() => updateOrderType(index, type)}
              >
                <Text style={[styles.typeBtnText, orderType === type && styles.typeBtnTextActive]}>{type}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {orderType !== '스와치' && (
            <View style={styles.quantityControl}>
              <TouchableOpacity style={styles.qtyBtn} onPress={() => updateYards(index, -1)}>
                <Ionicons name="remove" size={16} color="#0f172a" />
              </TouchableOpacity>
              <Text style={styles.qtyText}>{item.estYards || 1}</Text>
              <TouchableOpacity style={styles.qtyBtn} onPress={() => updateYards(index, 1)}>
                <Ionicons name="add" size={16} color="#0f172a" />
              </TouchableOpacity>
              <Text style={styles.qtyUnit}>{item.unit || 'y'}</Text>
            </View>
          )}
        </View>

        <View style={styles.inquiryRow}>
          {!hasPrice && (
            <TouchableOpacity style={[styles.inquiryChip, item.inqPrice && styles.inquiryChipActive]} onPress={() => toggleOption(index, 'inqPrice')}>
              <Ionicons name={item.inqPrice ? "checkmark-circle" : "cash-outline"} size={13} color={item.inqPrice ? "#fff" : "#64748b"} />
              <Text style={[styles.inquiryText, item.inqPrice && styles.inquiryTextActive]}>가격 문의</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={[styles.inquiryChip, item.inqStock && styles.inquiryChipActive]} onPress={() => toggleOption(index, 'inqStock')}>
            <Ionicons name={item.inqStock ? "checkmark-circle" : "cube-outline"} size={13} color={item.inqStock ? "#fff" : "#64748b"} />
            <Text style={[styles.inquiryText, item.inqStock && styles.inquiryTextActive]}>재고 문의</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.inquiryChip, item.inqRestock && styles.inquiryChipActive]} onPress={() => toggleOption(index, 'inqRestock')}>
            <Ionicons name={item.inqRestock ? "checkmark-circle" : "calendar-outline"} size={13} color={item.inqRestock ? "#fff" : "#64748b"} />
            <Text style={[styles.inquiryText, item.inqRestock && styles.inquiryTextActive]}>재입고 일정</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.inquiryChip, item.inqMoq && styles.inquiryChipActive]} onPress={() => toggleOption(index, 'inqMoq')}>
            <Ionicons name={item.inqMoq ? "checkmark-circle" : "time-outline"} size={13} color={item.inqMoq ? "#fff" : "#64748b"} />
            <Text style={[styles.inquiryText, item.inqMoq && styles.inquiryTextActive]}>MOQ / LT</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#f8fafc' }}>
      
      {/* 💡 중복 헤더 코드 완전히 삭제, 안내 문구 여백 추가 */}
      <View style={styles.infoBanner}>
        <Ionicons name="information-circle" size={18} color="#3b82f6" />
        <Text style={styles.infoText}>아이템별 상세 스펙을 확인하고 발주 목적을 선택해 주세요.</Text>
      </View>

      {cart.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="cart-outline" size={64} color="#cbd5e1" style={{marginBottom: 16}} />
          <Text style={styles.emptyText}>장바구니가 비어 있습니다.</Text>
        </View>
      ) : (
        <FlatList
          data={cart}
          extraData={cart}
          keyExtractor={(item, index) => `${item.article}-${index}`}
          contentContainerStyle={{ padding: 16, paddingBottom: 140 }}
          showsVerticalScrollIndicator={false}
          renderItem={renderCartItem}
        />
      )}

      {cart.length > 0 && (
        <View style={styles.bottomBar}>
          <View style={styles.addressBox}>
            <Ionicons name="location" size={16} color="#0f172a" />
            <Text style={styles.addressText} numberOfLines={1}>배송지: {profile?.address || '설정에서 주소를 등록해주세요'}</Text>
          </View>
          <View style={styles.actionRow}>
            <TouchableOpacity style={styles.shareBtn} onPress={() => Share.share({ message: '장바구니 내역을 공유합니다.' })}>
              <Ionicons name="share-outline" size={24} color="#0f172a" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.submitBtn} onPress={handleCheckout}>
              <Text style={styles.submitBtnText}>총 {cart.length}건 일괄 신청하기</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <Modal visible={folderModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>보관함 선택 및 생성</Text>
              <TouchableOpacity onPress={() => setFolderModalVisible(false)} style={styles.closeBtn}>
                <Ionicons name="close" size={24} color="#0f172a" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.folderList}>
              {folders.map(folder => (
                <TouchableOpacity key={folder} style={styles.folderRow} onPress={() => handleAssignFolder(folder)}>
                  <Ionicons name="folder-outline" size={20} color="#0f172a" />
                  <Text style={styles.folderNameText}>{folder}</Text>
                  {cart[selectedCartIndex]?.project === folder && <Ionicons name="checkmark-circle" size={22} color="#0f172a" />}
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View style={styles.createFolderBox}>
              <TextInput 
                style={styles.folderInput} 
                placeholder="새로운 보관함 이름 입력..." 
                placeholderTextColor="#94a3b8"
                value={newFolderName} 
                onChangeText={setNewFolderName} 
                maxLength={15}
              />
              <TouchableOpacity style={[styles.createFolderBtn, !newFolderName.trim() && {opacity: 0.5}]} onPress={handleCreateFolder} disabled={!newFolderName.trim()}>
                <Text style={styles.createFolderBtnText}>생성 및 이동</Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <Modal visible={!!zoomImage} transparent animationType="fade">
        <TouchableOpacity style={styles.fullImageContainer} onPress={() => setZoomImage(null)} activeOpacity={1}>
          <TouchableOpacity style={styles.closeFullImageBtn} onPress={() => setZoomImage(null)}>
            <Ionicons name="close" size={32} color="#fff" />
          </TouchableOpacity>
          {zoomImage && <Image source={{uri: zoomImage}} style={styles.fullImage} contentFit="contain" transition={200} />}
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  headerClearBtn: { paddingVertical: 6, paddingHorizontal: 12, backgroundColor: '#f1f5f9', borderRadius: 8, marginRight: 16 },
  headerClearBtnText: { fontSize: 13, color: '#64748b', fontWeight: '700' },
  
  infoBanner: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#eff6ff', paddingHorizontal: 20, paddingVertical: 12, marginTop: 12 },
  infoText: { fontSize: 13, color: '#1d4ed8', marginLeft: 8, fontWeight: '600' },

  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingBottom: 100 },
  emptyText: { fontSize: 16, color: '#94a3b8', fontWeight: '700' },

  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: '#e2e8f0', shadowColor: '#64748b', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.04, shadowRadius: 10, elevation: 2 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  folderChip: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: '#f1f5f9', gap: 6 },
  folderChipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  
  cardBody: { flexDirection: 'row', marginBottom: 16 },
  thumbWrapper: { width: 84, height: 110, borderRadius: 12, overflow: 'hidden', backgroundColor: '#f1f5f9', marginRight: 14, justifyContent: 'center', alignItems: 'center' },
  thumb: { width: '100%', height: '100%' },
  fallbackThumb: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  fallbackThumbText: { fontSize: 20, fontWeight: '900', color: '#cbd5e1' },
  zoomIconOverlay: { position: 'absolute', bottom: 6, right: 6, backgroundColor: 'rgba(0,0,0,0.3)', padding: 4, borderRadius: 6 },
  
  infoWrapper: { flex: 1, justifyContent: 'center' },
  supplierText: { fontSize: 11, color: '#94a3b8', fontWeight: '800', textTransform: 'uppercase', marginBottom: 2 },
  article: { fontSize: 20, fontWeight: '900', color: '#0f172a', marginBottom: 4 },
  spec: { fontSize: 13, color: '#475569', fontWeight: '700', marginBottom: 2 },
  specSub: { fontSize: 12, color: '#94a3b8', fontWeight: '500', marginBottom: 8 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline' },
  price: { fontSize: 16, fontWeight: '900', color: '#0f172a' },
  currencyText: { fontSize: 11, fontWeight: '700', color: '#64748b' },
  unitText: { fontSize: 12, fontWeight: '500', color: '#94a3b8' },

  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#f1f5f9', paddingTop: 12, marginBottom: 12 },
  orderTypeContainer: { flexDirection: 'row', backgroundColor: '#f1f5f9', borderRadius: 8, padding: 4 },
  typeBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  typeBtnActive: { backgroundColor: '#fff', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 2, elevation: 1 },
  typeBtnText: { fontSize: 13, fontWeight: '600', color: '#64748b' },
  typeBtnTextActive: { fontWeight: '800', color: '#0f172a' },
  
  quantityControl: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, paddingHorizontal: 4 },
  qtyBtn: { padding: 6 },
  qtyText: { fontSize: 14, fontWeight: '800', color: '#0f172a', minWidth: 24, textAlign: 'center' },
  qtyUnit: { fontSize: 12, fontWeight: '600', color: '#64748b', marginRight: 8 },

  inquiryRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  inquiryChip: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8fafc', paddingVertical: 10, paddingHorizontal: 6, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0', gap: 4 },
  inquiryChipActive: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  inquiryText: { fontSize: 11, fontWeight: '700', color: '#64748b' },
  inquiryTextActive: { color: '#fff' },

  bottomBar: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingHorizontal: 20, paddingTop: 16, paddingBottom: Platform.OS === 'ios' ? 34 : 20, shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.05, shadowRadius: 10, elevation: 10 },
  addressBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', padding: 12, borderRadius: 12, marginBottom: 12, borderWidth: 1, borderColor: '#f1f5f9' },
  addressText: { fontSize: 13, fontWeight: '700', color: '#475569', marginLeft: 8, flex: 1 },
  actionRow: { flexDirection: 'row', gap: 12 },
  shareBtn: { width: 56, height: 56, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', justifyContent: 'center', alignItems: 'center', backgroundColor: '#fff' },
  submitBtn: { flex: 1, height: 56, backgroundColor: '#0f172a', borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  submitBtnText: { color: '#fff', fontSize: 16, fontWeight: '800' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: Platform.OS === 'ios' ? 34 : 24 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 24, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  modalTitle: { fontSize: 18, fontWeight: '900', color: '#0f172a' },
  closeBtn: { padding: 6, backgroundColor: '#f8fafc', borderRadius: 20 },
  folderList: { maxHeight: 300, paddingHorizontal: 24 },
  folderRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: '#f8fafc', gap: 12 },
  folderNameText: { fontSize: 15, fontWeight: '600', color: '#0f172a', flex: 1 },
  
  createFolderBox: { flexDirection: 'row', padding: 24, borderTopWidth: 1, borderTopColor: '#f1f5f9', gap: 12, backgroundColor: '#fafafa' },
  folderInput: { flex: 1, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, paddingHorizontal: 16, height: 50, fontSize: 14, fontWeight: '600', color: '#0f172a' },
  createFolderBtn: { backgroundColor: '#0f172a', justifyContent: 'center', paddingHorizontal: 20, borderRadius: 12 },
  createFolderBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },

  fullImageContainer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'center', alignItems: 'center' },
  closeFullImageBtn: { position: 'absolute', top: Platform.OS === 'ios' ? 60 : 30, right: 20, zIndex: 10, padding: 10, backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 20 },
  fullImage: { width: '100%', height: '70%' }
});