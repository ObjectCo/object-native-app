import React, { useState, useContext, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  TextInput,
  SafeAreaView,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';

import { AppContext } from '../contexts/AppContext';
import SmartZoomView from './SmartZoomView';
import FallbackThumbnail from './FallbackThumbnail';
import { MediaQuickSliderModal } from './FabricMediaGallery';
import { lookupSpotRollForScanner } from './DeadstockVaultSection';
import { useResponsive } from '../utils/responsive';
import { supabase } from '../../supabase';
import { cleanObjArticle, sanitizeObjRecord } from '../utils/cleanArticle';
import { FastThumb } from '../utils/fastBoot';

const isButtonProduct = (prod) => {
  const cat = String(prod?.item_category || '').toLowerCase();
  const art = String(prod?.article || '').trim().toUpperCase();
  return cat === 'button' || /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(art);
};

const isTrimProduct = (prod) => {
  const cat = String(prod?.item_category || '').toLowerCase();
  return isButtonProduct(prod) || cat === 'accessory' || String(prod?.unit || '').toUpperCase() === 'PCS';
};

export default function ScanArchiveModal({
  visible,
  onClose,
  defaultProject = '기본 보관함',
}) {
  const {
    scanBatches = [],
    updateScanBatch,
    deleteScanBatch,
    clearMissingInScanBatches,
    cart = [],
    updateCart,
    translateComp,
  } = useContext(AppContext);
  const { isMini } = useResponsive();

  const [batchIdx, setBatchIdx] = useState(0);
  const [zoomPhotoId, setZoomPhotoId] = useState(null);
  const [inlinePhotoId, setInlinePhotoId] = useState(null);
  const [codeInput, setCodeInput] = useState('');
  const [suggests, setSuggests] = useState([]);
  const [sliderTarget, setSliderTarget] = useState(null);

  const activeBatch = scanBatches[batchIdx] || scanBatches[0] || null;
  const photos = activeBatch?.photos || [];
  const zoomPhoto = photos.find((p) => p.photoId === zoomPhotoId) || null;

  useEffect(() => {
    const q = cleanObjArticle(codeInput).trim();
    if (!q || (!zoomPhotoId && !inlinePhotoId)) {
      setSuggests([]);
      return;
    }
    const tm = setTimeout(async () => {
      try {
        const { data } = await supabase
          .from('products')
          .select('*')
          .ilike('article', `%${q}%`)
          .order('media_rank', { ascending: false })
          .limit(8);
        setSuggests((data || []).map(sanitizeObjRecord));
      } catch {
        setSuggests([]);
      }
    }, 180);
    return () => clearTimeout(tm);
  }, [codeInput, zoomPhotoId, inlinePhotoId]);

  const buildCartItemFromRecord = (prod, fallbackCode, projectFolder) => {
    const cleanCode = cleanObjArticle(prod?.article || fallbackCode).toUpperCase();
    const trim = isTrimProduct(prod || { article: cleanCode });
    const isBtn = isButtonProduct(prod || { article: cleanCode });
    const unit = trim ? 'PCS' : prod?.unit || 'M';
    const priceNum = Number(prod?.price || prod?.priceNum || 0);
    const sec = isBtn ? 'button' : prod?.item_category === 'accessory' ? 'accessory' : 'fabric';

    return {
      ...(prod ? sanitizeObjRecord(prod) : {}),
      cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      article: cleanCode,
      item_category: prod?.item_category || (isBtn ? 'button' : 'fabric'),
      sub_category: prod?.sub_category || '',
      brand: prod?.brand || '',
      supplier: prod ? prod.supplier || prod.brand || (isBtn ? 'MUKU' : 'OBJECT') : '미등록 신규',
      isUnregistered: !prod,
      project: projectFolder,
      url: prod?.web_url || `https://object-tex.com/shop/${sec}/code/${encodeURIComponent(cleanCode)}`,
      thumb: prod?.thumb || null,
      detail_images: prod?.detail_images || (prod?.thumb ? [prod.thumb] : []),
      video_url: prod?.video_url || '',
      priceNum,
      priceStr: priceNum > 0 ? `${prod?.currency || 'KRW'} ${priceNum.toLocaleString()} / ${unit}` : '',
      comp: prod ? prod.comp || prod.sub_category || '' : '매니저 확인 예정 (DB 미등록)',
      weight: prod?.weight || '',
      width: prod?.size_spec || prod?.width || '',
      unit,
      currency: prod?.currency || 'KRW',
      orderType: trim ? '주문' : '스와치',
      estYards: trim ? (isBtn ? 30 : 1) : 1,
      selectedSize: isBtn ? '18mm' : undefined,
      itemMemo: '',
    };
  };

  const quickAddCode = async (photoId, prodOrCode) => {
    const isObj = typeof prodOrCode === 'object' && prodOrCode !== null;
    const rawCode = isObj ? prodOrCode.article : String(prodOrCode || '').trim();
    const code = cleanObjArticle(rawCode).toUpperCase();
    if (!code || !activeBatch) return;

    Keyboard.dismiss();
    let prod = isObj ? sanitizeObjRecord(prodOrCode) : null;
    if (!prod) {
      const { data } = await supabase
        .from('products')
        .select('*')
        .ilike('article', code)
        .order('media_rank', { ascending: false })
        .limit(1);
      prod = data?.[0] ? sanitizeObjRecord(data[0]) : null;
    }
    if (!prod) {
      prod = await lookupSpotRollForScanner(code);
    }

    const project = activeBatch.project || defaultProject;
    const newItem = buildCartItemFromRecord(prod, code, project);

    await updateCart([newItem, ...cart]);
    updateScanBatch(activeBatch.batchId, (prev) => {
      const nextPhotos = (prev.photos || []).map((p) => {
        if (p.photoId !== photoId) return p;
        const exists = (p.items || []).some(
          (x) => cleanObjArticle(x.article).toUpperCase() === newItem.article.toUpperCase()
        );
        return exists ? p : { ...p, items: [...(p.items || []), newItem] };
      });
      return {
        ...prev,
        photos: nextPhotos,
        totalDetected: nextPhotos.reduce((s, p) => s + (p.items?.length || 0), 0),
        missingCount: nextPhotos.filter((p) => !(p.items?.length > 0)).length,
      };
    });

    setCodeInput('');
    setSuggests([]);
    setInlinePhotoId(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleReaddSingleItem = async (rawIt) => {
    const cleanCode = cleanObjArticle(rawIt?.article || '');
    if (!cleanCode) return;
    const project = activeBatch?.project || defaultProject;
    const newItem = buildCartItemFromRecord(rawIt, cleanCode, project);
    await updateCart([newItem, ...cart]);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleReaddWholeBatch = async () => {
    if (!activeBatch) return;
    const project = activeBatch.project || defaultProject;
    const map = new Map();
    (activeBatch.photos || []).forEach((p) => {
      (p.items || []).forEach((it) => {
        const cleanCode = cleanObjArticle(it?.article || '').toUpperCase();
        if (cleanCode && !map.has(cleanCode)) {
          map.set(cleanCode, buildCartItemFromRecord(it, cleanCode, project));
        }
      });
    });

    const missing = Array.from(map.values()).filter(
      (cand) =>
        !cart.some((c) => cleanObjArticle(c.article).toUpperCase() === cand.article.toUpperCase())
    );
    if (missing.length === 0) {
      return Alert.alert('안내', '이 스캔 기록의 품목들이 이미 모두 장바구니에 담겨 있습니다.');
    }

    await updateCart([...missing, ...cart]);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert('일괄 담기 완료', `장바구니에 ${missing.length}건을 다시 담았습니다.`);
  };

  if (!visible) return null;

  const activeBatchItemsCount = photos.reduce((s, p) => s + (p.items?.length || 0), 0);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={st.container}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={st.header}>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <Ionicons name="close" size={24} color="#111827" />
            </TouchableOpacity>
            <Text style={st.headerTitle}>스캔 촬영 사진 & 인식 내역</Text>
            {activeBatch ? (
              <TouchableOpacity
                onPress={() =>
                  Alert.alert('기록 삭제', '이 스캔 기록을 삭제할까요?', [
                    { text: '취소', style: 'cancel' },
                    {
                      text: '삭제',
                      style: 'destructive',
                      onPress: () => {
                        deleteScanBatch(activeBatch.batchId);
                        setBatchIdx(0);
                      },
                    },
                  ])
                }
                style={{ padding: 4 }}
              >
                <Ionicons name="trash-outline" size={20} color="#DC2626" />
              </TouchableOpacity>
            ) : (
              <View style={{ width: 28 }} />
            )}
          </View>

          {scanBatches.length === 0 ? (
            <View style={st.emptyBox}>
              <Ionicons name="images-outline" size={48} color="#D1D5DB" />
              <Text style={st.emptyTitle}>저장된 스캔 사진 기록이 없습니다.</Text>
            </View>
          ) : (
            <>
              {scanBatches.some((b) => (b.missingCount || 0) > 0) && (
                <TouchableOpacity
                  style={st.cleanBanner}
                  onPress={() =>
                    Alert.alert(
                      '미인식 기록 정리',
                      '인식된 품번은 유지하고 빈 미인식 사진 경고만 정리할까요?',
                      [
                        { text: '취소', style: 'cancel' },
                        {
                          text: '일괄 정리',
                          onPress: () => {
                            clearMissingInScanBatches?.();
                            setBatchIdx(0);
                          },
                        },
                      ]
                    )
                  }
                >
                  <Text style={{ fontSize: 12, fontWeight: '600', color: '#9A3412' }}>
                    미인식 사진 기록 일괄 정리하기
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#EA580C' }}>정리 ›</Text>
                </TouchableOpacity>
              )}

              <View style={st.batchBar}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 14, gap: 8 }}
                >
                  {scanBatches.map((b, idx) => {
                    const active = idx === batchIdx;
                    const d = new Date(b.createdAt);
                    const label = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(
                      2,
                      '0'
                    )}:${String(d.getMinutes()).padStart(2, '0')}`;
                    return (
                      <TouchableOpacity
                        key={b.batchId}
                        style={[st.batchChip, active && st.batchChipOn]}
                        onPress={() => setBatchIdx(idx)}
                      >
                        <Text style={[st.batchTxt, active && { color: '#FFFFFF' }]}>
                          {label} · 인식 {b.totalDetected || 0}건{' '}
                          {b.missingCount > 0 ? `(미인식 ${b.missingCount})` : ''}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {activeBatchItemsCount > 0 && (
                  <View style={st.batchSummaryRow}>
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#6B7280' }}>
                      인식된 품목 {activeBatchItemsCount}건 (터치하여 영상·조직 확인)
                    </Text>
                    <TouchableOpacity style={st.readdAllBtn} onPress={handleReaddWholeBatch}>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#EA580C' }}>
                        + 이 기록 전체 담기
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              <ScrollView
                contentContainerStyle={{ padding: isMini ? 11 : 14, paddingBottom: 40 }}
                keyboardShouldPersistTaps="handled"
              >
                {photos.map((p, idx) => {
                  const items = p.items || [];
                  const isInputOpen = inlinePhotoId === p.photoId;
                  return (
                    <View
                      key={p.photoId || idx}
                      style={[st.card, items.length === 0 && { borderColor: '#FCA5A5' }]}
                    >
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        {p.uri && (
                          <TouchableOpacity
                            style={[st.thumbBox, isMini && { width: 78, height: 94 }]}
                            onPress={() => {
                              setCodeInput('');
                              setSuggests([]);
                              setZoomPhotoId(p.photoId);
                            }}
                          >
                            <Image
                              source={{ uri: p.uri }}
                              style={{ width: '100%', height: '100%' }}
                              contentFit="cover"
                            />
                            <View style={st.zoomTag}>
                              <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '700' }}>
                                확대
                              </Text>
                            </View>
                          </TouchableOpacity>
                        )}

                        <View style={{ flex: 1 }}>
                          <View
                            style={{
                              flexDirection: 'row',
                              justifyContent: 'space-between',
                              marginBottom: 6,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 12.5,
                                fontWeight: '700',
                                color: items.length > 0 ? '#059669' : '#DC2626',
                              }}
                            >
                              사진 #{p.indexLabel || idx + 1} ·{' '}
                              {items.length > 0 ? `${items.length}개 인식` : '미인식'}
                            </Text>
                            <TouchableOpacity
                              onPress={() => {
                                setCodeInput('');
                                setSuggests([]);
                                setInlinePhotoId(isInputOpen ? null : p.photoId);
                              }}
                            >
                              <Text style={{ fontSize: 12, fontWeight: '700', color: '#EA580C' }}>
                                {isInputOpen ? '닫기' : '+ 직접입력'}
                              </Text>
                            </TouchableOpacity>
                          </View>

                          {items.map((it, k) => {
                            const cleanArt = cleanObjArticle(it.article);
                            const trim = isTrimProduct(it);
                            const inCart = cart.some(
                              (c) => cleanObjArticle(c.article).toUpperCase() === cleanArt.toUpperCase()
                            );

                            return (
                              <View key={`${cleanArt}-${k}`} style={st.itemRow}>
                                <TouchableOpacity
                                  style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 6 }}
                                  onPress={() => {
                                    if (it.thumb || it.video_url) {
                                      Haptics.selectionAsync();
                                      setSliderTarget({ ...it, article: cleanArt });
                                    }
                                  }}
                                >
                                  {it.thumb ? (
                                    <FastThumb uri={it.thumb} style={st.miniItemThumb} contentFit="cover" />
                                  ) : null}
                                  <View style={{ flex: 1 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                      <Text
                                        numberOfLines={1}
                                        style={{
                                          fontSize: isMini ? 13.5 : 14.5,
                                          fontWeight: '800',
                                          color: '#111827',
                                        }}
                                      >
                                        {cleanArt}
                                      </Text>
                                      {trim && (
                                        <View style={st.trimBadge}>
                                          <Text style={st.trimBadgeTxt}>주문전용</Text>
                                        </View>
                                      )}
                                    </View>
                                    {it.comp && it.comp !== '-' ? (
                                      <Text numberOfLines={1} style={{ fontSize: 11, color: '#6B7280' }}>
                                        {translateComp ? translateComp(it.comp) : it.comp}
                                      </Text>
                                    ) : null}
                                  </View>
                                </TouchableOpacity>

                                <TouchableOpacity
                                  disabled={inCart}
                                  style={[st.miniReaddBtn, inCart && { backgroundColor: '#F3F4F6', borderColor: '#E5E7EB' }]}
                                  onPress={() => handleReaddSingleItem(it)}
                                >
                                  <Text
                                    style={{
                                      fontSize: 10.5,
                                      fontWeight: '700',
                                      color: inCart ? '#9CA3AF' : '#111827',
                                    }}
                                  >
                                    {inCart ? '담김' : trim ? '+ 주문' : '+ 담기'}
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            );
                          })}
                        </View>
                      </View>

                      {/* 카드 하단 인라인 입력창 + 누락되어 있던 자동완성 드롭다운 수리 */}
                      {isInputOpen && (
                        <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F3F4F6' }}>
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TextInput
                              style={st.input}
                              placeholder="품번·스팟(OBJ039)·단추(MKH95) 입력..."
                              placeholderTextColor="#9CA3AF"
                              autoCapitalize="characters"
                              autoCorrect={false}
                              spellCheck={false}
                              autoFocus
                              value={codeInput}
                              onChangeText={setCodeInput}
                              onSubmitEditing={() => quickAddCode(p.photoId, codeInput)}
                            />
                            <TouchableOpacity
                              style={[st.addBtn, !codeInput.trim() && { opacity: 0.4 }]}
                              disabled={!codeInput.trim()}
                              onPress={() => quickAddCode(p.photoId, codeInput)}
                            >
                              <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' }}>
                                담기
                              </Text>
                            </TouchableOpacity>
                          </View>

                          {suggests.length > 0 && (
                            <View style={st.inlineSugBox}>
                              {suggests.map((prod) => {
                                const cleanProdCode = cleanObjArticle(prod.article);
                                const trim = isTrimProduct(prod);
                                return (
                                  <TouchableOpacity
                                    key={prod.id || cleanProdCode}
                                    style={st.inlineSugRow}
                                    onPress={() => quickAddCode(p.photoId, prod)}
                                  >
                                    {prod.thumb ? (
                                      <FastThumb uri={prod.thumb} style={st.inlineSugThumb} contentFit="cover" />
                                    ) : (
                                      <FallbackThumbnail size={32} />
                                    )}
                                    <View style={{ flex: 1, marginLeft: 8 }}>
                                      <Text style={{ fontSize: 13, fontWeight: '800', color: '#111827' }}>
                                        {cleanProdCode}
                                      </Text>
                                      <Text numberOfLines={1} style={{ fontSize: 11, color: '#6B7280' }}>
                                        {trim
                                          ? `${prod.sub_category || '부자재'} · 주문전용`
                                          : prod.comp || prod.supplier || '원단'}
                                      </Text>
                                    </View>
                                    <Ionicons name="add-circle" size={21} color="#EA580C" />
                                  </TouchableOpacity>
                                );
                              })}
                            </View>
                          )}
                        </View>
                      )}
                    </View>
                  );
                })}
              </ScrollView>
            </>
          )}
        </KeyboardAvoidingView>

        <MediaQuickSliderModal
          visible={Boolean(sliderTarget)}
          item={sliderTarget}
          onClose={() => setSliderTarget(null)}
        />

        <SmartZoomView
          visible={!!zoomPhoto}
          uri={zoomPhoto?.uri}
          title={
            zoomPhoto
              ? `사진 #${zoomPhoto.indexLabel || 1} (인식 ${(zoomPhoto.items || []).length}건)`
              : ''
          }
          onClose={() => {
            setZoomPhotoId(null);
            setCodeInput('');
            setSuggests([]);
          }}
          footer={
            zoomPhoto && (
              <View>
                {(zoomPhoto.items || []).length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="always"
                    style={{ marginBottom: 6 }}
                  >
                    {(zoomPhoto.items || []).map((it, idx) => (
                      <View key={idx} style={st.addedChip}>
                        <Text style={st.addedChipTxt}>✓ {cleanObjArticle(it.article)}</Text>
                      </View>
                    ))}
                  </ScrollView>
                )}
                {suggests.length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="always"
                    style={{ marginBottom: 8 }}
                  >
                    {suggests.map((prod) => (
                      <TouchableOpacity
                        key={prod.id || prod.article}
                        style={st.suggestChip}
                        onPress={() => quickAddCode(zoomPhoto.photoId, prod)}
                      >
                        <Text style={st.suggestChipTxt}>
                          + {cleanObjArticle(prod.article)} ({prod.sub_category || prod.comp || '자재'})
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    style={st.input}
                    placeholder="사진을 확대·이동하며 품번 입력..."
                    placeholderTextColor="#9CA3AF"
                    autoCapitalize="characters"
                    autoCorrect={false}
                    spellCheck={false}
                    value={codeInput}
                    onChangeText={setCodeInput}
                    onSubmitEditing={() => quickAddCode(zoomPhoto.photoId, codeInput)}
                  />
                  <TouchableOpacity
                    style={[st.addBtn, !codeInput.trim() && { opacity: 0.4 }]}
                    disabled={!codeInput.trim()}
                    onPress={() => quickAddCode(zoomPhoto.photoId, codeInput)}
                  >
                    <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>+ 담기</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )
          }
        />
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  headerTitle: { fontSize: 15.5, fontWeight: '800', color: '#111827' },
  cleanBanner: {
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#FED7AA',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  emptyBox: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyTitle: { fontSize: 14, fontWeight: '600', color: '#6B7280', marginTop: 10 },
  batchBar: {
    backgroundColor: '#FFFFFF',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  batchChip: { backgroundColor: '#F3F4F6', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  batchChipOn: { backgroundColor: '#111827' },
  batchTxt: { fontSize: 12, fontWeight: '600', color: '#4B5563' },
  batchSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingTop: 9,
  },
  readdAllBtn: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 7,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  thumbBox: { width: 90, height: 108, borderRadius: 10, overflow: 'hidden', backgroundColor: '#F3F4F6' },
  zoomTag: {
    position: 'absolute',
    bottom: 5,
    right: 5,
    backgroundColor: 'rgba(17,24,39,0.78)',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderTopWidth: 1,
    borderTopColor: '#F8F9FA',
  },
  miniItemThumb: {
    width: 30,
    height: 32,
    borderRadius: 5,
    backgroundColor: '#F3F4F6',
    marginRight: 7,
  },
  trimBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  trimBadgeTxt: { fontSize: 9, fontWeight: '800', color: '#92400E' },
  miniReaddBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
  },
  input: {
    flex: 1,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 9,
    paddingHorizontal: 12,
    height: 40,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#111827',
  },
  addBtn: { backgroundColor: '#111827', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 9 },
  inlineSugBox: {
    marginTop: 8,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#EAECEF',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  inlineSugRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  inlineSugThumb: { width: 32, height: 32, borderRadius: 6, backgroundColor: '#F3F4F6' },
  addedChip: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    marginRight: 6,
  },
  addedChipTxt: { color: '#059669', fontSize: 11.5, fontWeight: '700' },
  suggestChip: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    marginRight: 6,
  },
  suggestChipTxt: { color: '#EA580C', fontSize: 12, fontWeight: '700' },
});
