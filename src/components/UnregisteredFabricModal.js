import React, { useState, useContext, useEffect, useRef } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';

import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import { useResponsive } from '../utils/responsive';
import FallbackThumbnail from './FallbackThumbnail';
import { cleanObjArticle, sanitizeObjRecord } from '../utils/cleanArticle';
import { FastThumb } from '../utils/fastBoot';
import { getAppSettingsSnapshot } from '../utils/appSettingsStore';

const BUTTON_MM_OPTIONS = ['11.5mm', '12.5mm', '15mm', '18mm', '20mm', '23mm', '25mm'];
const QUICK_MEMO_CHIPS = ['컬러카드 동봉 요청', '단가·MOQ 확인', '스팟 잔여량 확인', '유사 조직 함께 추천'];

const isButtonCodeOrProd = (prodOrCode) => {
  const cat = String(prodOrCode?.item_category || '').toLowerCase();
  const art = String(typeof prodOrCode === 'string' ? prodOrCode : prodOrCode?.article || '')
    .trim()
    .toUpperCase();
  return cat === 'button' || /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(art);
};

const isTrimCodeOrProd = (prodOrCode) => {
  const cat = String(prodOrCode?.item_category || '').toLowerCase();
  return isButtonCodeOrProd(prodOrCode) || cat === 'accessory';
};

export async function captureOrPickLabelImage(source = 'CAMERA') {
  try {
    if (source === 'CAMERA') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('카메라 권한 안내', '설정에서 카메라 권한을 허용하거나 앨범 선택을 이용해 주세요.');
        return null;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.28,
        base64: true,
      });
      if (!res.canceled && res.assets?.[0]?.base64) {
        return `data:image/jpeg;base64,${res.assets[0].base64}`;
      }
      return null;
    }

    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.28,
      base64: true,
    });
    if (!res.canceled && res.assets?.[0]?.base64) {
      return `data:image/jpeg;base64,${res.assets[0].base64}`;
    }
    return null;
  } catch (e) {
    Alert.alert('사진 첨부 오류', '카메라를 열 수 없어 앨범에서 사진을 선택해 주세요.');
    return null;
  }
}

export function promptLabelPhotoPicker(onPicked) {
  Alert.alert(
    '스와치 · 원단 사진 첨부',
    '스와치 품번이나 원단 조직이 보이게 첨부해 주시면 담당 매니저가 빠르고 정확하게 확인합니다.',
    [
      {
        text: '카메라로 스와치 촬영',
        onPress: async () => {
          const uri = await captureOrPickLabelImage('CAMERA');
          if (uri) onPicked(uri);
        },
      },
      {
        text: '앨범에서 선택',
        onPress: async () => {
          const uri = await captureOrPickLabelImage('LIBRARY');
          if (uri) onPicked(uri);
        },
      },
      { text: '취소', style: 'cancel' },
    ]
  );
}

export default function UnregisteredFabricModal({ visible, initialArticle = '', onClose, onAdded }) {
  const { cart = [], updateCart, folders = ['기본 보관함'] } = useContext(AppContext);
  const { isMini } = useResponsive();
  const scrollRef = useRef(null);

  const [article, setArticle] = useState('');
  const [matchedCatalogItems, setMatchedCatalogItems] = useState([]);
  const [pickedRegisteredProd, setPickedRegisteredProd] = useState(null);

  const [orderType, setOrderType] = useState('스와치');
  const [yards, setYards] = useState(1);
  const [unit, setUnit] = useState('M');
  const [selectedBtnMm, setSelectedBtnMm] = useState('18mm');
  const [folder, setFolder] = useState('기본 보관함');
  const [memo, setMemo] = useState('');
  const [labelPhoto, setLabelPhoto] = useState(null);

  useEffect(() => {
    if (visible) {
      const seed = initialArticle ? cleanObjArticle(String(initialArticle).trim()).toUpperCase() : '';
      const seedIsBtn = isButtonCodeOrProd(seed);
      setArticle(seed);
      setPickedRegisteredProd(null);
      setMatchedCatalogItems([]);
      setOrderType(seedIsBtn ? '주문' : '스와치');
      setYards(seedIsBtn ? 30 : 1);
      setUnit(seedIsBtn ? 'PCS' : getAppSettingsSnapshot().defaultFabricUnit || 'M');
      setSelectedBtnMm('18mm');
      setFolder(folders[0] || '기본 보관함');
      setMemo('');
      setLabelPhoto(null);
    }
  }, [visible, initialArticle]);

  // 품번 입력 시 카탈로그(products) 및 쇼룸 스팟(deadstock_rolls) 기등록 품목 실시간 매칭
  useEffect(() => {
    const q = cleanObjArticle(article).trim();
    if (!visible || q.length < 2 || q.startsWith('NEW-')) {
      setMatchedCatalogItems([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const [prodRes, spotRes] = await Promise.all([
          supabase
            .from('products')
            .select('*')
            .ilike('article', `%${q}%`)
            .order('media_rank', { ascending: false })
            .limit(4),
          /^OBJ/i.test(q)
            ? supabase
                .from('deadstock_rolls')
                .select('article_number, obj_code, sku_code, supplier, comp, stock_m, price_krw, thumb')
                .not('status', 'in', '("SOLD","HIDDEN")')
                .or(`obj_code.ilike.%${q}%,article_number.ilike.%${q}%`)
                .limit(3)
            : Promise.resolve({ data: [] }),
        ]);

        const list = [];
        const seen = new Set();

        (spotRes.data || []).forEach((sp) => {
          const cleanCode = cleanObjArticle(sp.article_number || sp.obj_code);
          const k = cleanCode.toUpperCase();
          if (cleanCode && !seen.has(k)) {
            seen.add(k);
            list.push({
              article: cleanCode,
              supplier: sp.supplier || 'OBJECT',
              comp: `${sp.comp || '스팟 원단'} · 잔여 ${sp.stock_m}M`,
              price: sp.price_krw || 0,
              unit: 'M',
              thumb: sp.thumb || null,
              item_category: 'fabric',
              _isSpotArchive: true,
            });
          }
        });

        (prodRes.data || []).map(sanitizeObjRecord).forEach((p) => {
          const cleanCode = cleanObjArticle(p.article);
          const k = cleanCode.toUpperCase();
          if (cleanCode && !seen.has(k)) {
            seen.add(k);
            list.push({ ...p, article: cleanCode });
          }
        });

        setMatchedCatalogItems(list.slice(0, 4));
      } catch {
        setMatchedCatalogItems([]);
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [visible, article]);

  const activeTrimMode = pickedRegisteredProd
    ? isTrimCodeOrProd(pickedRegisteredProd)
    : isTrimCodeOrProd(article);
  const activeBtnMode = pickedRegisteredProd
    ? isButtonCodeOrProd(pickedRegisteredProd)
    : isButtonCodeOrProd(article);

  useEffect(() => {
    if (activeTrimMode) {
      setOrderType('주문');
      setUnit('PCS');
      if (yards < 10 && activeBtnMode) setYards(30);
    } else if (unit === 'PCS') {
      setUnit('M');
      setOrderType('스와치');
      setYards(1);
    }
  }, [activeTrimMode, activeBtnMode]);

  const fillTempCode = () => {
    const now = new Date();
    const mmdd = `${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const seq = String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0');
    setPickedRegisteredProd(null);
    setArticle(`NEW-${mmdd}-${seq}`);
  };

  const handleSelectMatchedProd = (prod) => {
    Keyboard.dismiss();
    Haptics.selectionAsync();
    const cleanCode = cleanObjArticle(prod.article);
    const trim = isTrimCodeOrProd(prod);
    const isBtn = isButtonCodeOrProd(prod);
    setPickedRegisteredProd(prod);
    setArticle(cleanCode);
    setOrderType(trim ? '주문' : '스와치');
    setUnit(trim ? 'PCS' : prod.unit || 'M');
    setYards(isBtn ? 30 : 1);
  };

  const handleSave = async () => {
    const cleanCode = cleanObjArticle(article).trim().toUpperCase();
    if (!cleanCode) {
      return Alert.alert('품번 입력 필요', '스와치에 적힌 품번을 입력하거나 [임시코드 생성]을 눌러주세요.');
    }
    if (cleanCode.startsWith('NEW-') && !labelPhoto && !memo.trim()) {
      return Alert.alert('식별 정보 필요', '임시 코드로 신청할 경우 스와치 사진을 첨부하거나 특징 메모를 남겨주세요.');
    }

    const effectiveType = activeTrimMode ? '주문' : orderType;
    const effectiveUnit = activeTrimMode ? 'PCS' : unit;
    const finalMemo = memo.trim();

    // 카탈로그/스팟 기등록 품목으로 전환 선택된 경우 정식 스펙·썸네일로 저장
    const newItem = pickedRegisteredProd
      ? {
          ...sanitizeObjRecord(pickedRegisteredProd),
          cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          article: cleanCode,
          priceNum: Number(pickedRegisteredProd.price || 0),
          unit: effectiveUnit,
          thumb: labelPhoto || pickedRegisteredProd.thumb || null,
          isUnregistered: false,
          orderType: effectiveType,
          estYards: effectiveType === '스와치' ? 1 : Math.max(1, yards),
          selectedSize: activeBtnMode ? selectedBtnMm : undefined,
          project: folder,
          itemMemo: finalMemo,
          inqPrice: !(Number(pickedRegisteredProd.price) > 0),
          inqStock: Boolean(pickedRegisteredProd._isSpotArchive),
        }
      : {
          id: `UNREG-${Date.now()}`,
          cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          article: cleanCode,
          item_category: activeBtnMode ? 'button' : 'fabric',
          brand: '미등록 신규',
          supplier: '미등록 신규',
          comp: '매니저 확인 예정 (DB 미등록)',
          weight: '-',
          width: '-',
          price: 0,
          priceNum: 0,
          currency: 'KRW',
          unit: effectiveUnit,
          thumb: labelPhoto || null,
          labelPhoto: labelPhoto || null,
          isUnregistered: true,
          orderType: effectiveType,
          estYards: effectiveType === '스와치' ? 1 : Math.max(1, yards),
          selectedSize: activeBtnMode ? selectedBtnMm : undefined,
          project: folder,
          itemMemo: finalMemo,
          inqPrice: true,
          inqStock: true,
          inqRestock: false,
          inqMoq: false,
        };

    await updateCart([newItem, ...cart]);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (onAdded) onAdded(newItem);
    onClose();
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={st.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
        <View style={[st.sheet, isMini && { padding: 15 }]}>
          <View style={st.header}>
            <View style={{ flex: 1 }}>
              <View style={st.badgeRow}>
                <View style={[st.newBadge, pickedRegisteredProd && { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                  <Text style={[st.newBadgeTxt, pickedRegisteredProd && { color: '#059669' }]}>
                    {pickedRegisteredProd ? '카탈로그 매칭됨' : '쇼룸 스와치 · 신규'}
                  </Text>
                </View>
                <Text style={st.subHint}>
                  {pickedRegisteredProd ? '정식 스펙·썸네일이 자동 연결됩니다' : 'QR 부착 전 스와치 촬영 신청'}
                </Text>
              </View>
              <Text style={[st.title, isMini && { fontSize: 16 }]}>
                {activeTrimMode ? '단추 · 부자재 품번 주문 담기' : '스와치 촬영 · 직접 입력해 담기'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <Ionicons name="close" size={24} color="#6B7280" />
            </TouchableOpacity>
          </View>

          <ScrollView
            ref={scrollRef}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 18 }}
          >
            <View style={st.rowBetween}>
              <Text style={st.label}>1. 품번 (또는 행거 · 북 번호) *</Text>
              <TouchableOpacity onPress={fillTempCode}>
                <Text style={st.tempCodeLink}>품번 미기재 시 임시코드 생성</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={st.input}
              placeholder="예: TRD-8821, OBJ039"
              placeholderTextColor="#9CA3AF"
              autoCapitalize="characters"
              autoCorrect={false}
              spellCheck={false}
              value={article}
              onChangeText={(txt) => {
                setArticle(txt);
                if (pickedRegisteredProd && cleanObjArticle(txt).toUpperCase() !== pickedRegisteredProd.article.toUpperCase()) {
                  setPickedRegisteredProd(null);
                }
              }}
            />

            {/* 기등록 카탈로그 · 쇼룸 스팟 매칭 안내 보드 */}
            {matchedCatalogItems.length > 0 && !pickedRegisteredProd && (
              <View style={st.matchedBox}>
                <Text style={st.matchedBoxTitle}>
                  카탈로그에 등록된 품목이 있습니다 (터치 시 정식 스펙 연결)
                </Text>
                {matchedCatalogItems.map((mItem) => {
                  const trim = isTrimCodeOrProd(mItem);
                  return (
                    <TouchableOpacity
                      key={`m-${mItem.article}`}
                      style={st.matchedRow}
                      onPress={() => handleSelectMatchedProd(mItem)}
                    >
                      <View style={st.matchedThumb}>
                        {mItem.thumb ? (
                          <FastThumb uri={mItem.thumb} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                        ) : (
                          <FallbackThumbnail size={36} />
                        )}
                      </View>
                      <View style={{ flex: 1, marginLeft: 8 }}>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: '#111827' }}>
                          {mItem.article}
                        </Text>
                        <Text numberOfLines={1} style={{ fontSize: 11, color: '#6B7280' }}>
                          {mItem._isSpotArchive
                            ? `⚡쇼룸 스팟 · ${mItem.comp}`
                            : trim
                            ? `${mItem.sub_category || '부자재'} · 주문전용`
                            : mItem.comp || mItem.supplier}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#EA580C' }}>선택 ›</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <Text style={[st.label, { marginTop: 14 }]}>2. 실물 스와치 사진 첨부 (권장)</Text>
            {labelPhoto ? (
              <View style={st.photoPreviewCard}>
                <Image source={{ uri: labelPhoto }} style={st.photoThumb} contentFit="cover" />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#059669' }}>
                    실물 사진 첨부 완료
                  </Text>
                  <Text style={{ fontSize: 11.5, color: '#6B7280', marginTop: 2 }}>
                    발주 접수 시 담당 매니저에게 사진이 함께 전달됩니다.
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                    <TouchableOpacity style={st.smallBtn} onPress={() => promptLabelPhotoPicker(setLabelPhoto)}>
                      <Text style={st.smallBtnTxt}>다시 촬영/선택</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[st.smallBtn, { borderColor: '#FECACA', backgroundColor: '#FEF2F2' }]}
                      onPress={() => setLabelPhoto(null)}
                    >
                      <Text style={[st.smallBtnTxt, { color: '#DC2626' }]}>삭제</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ) : (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  style={st.photoActionBtn}
                  onPress={async () => {
                    const uri = await captureOrPickLabelImage('CAMERA');
                    if (uri) setLabelPhoto(uri);
                  }}
                >
                  <Ionicons name="camera-outline" size={18} color="#EA580C" />
                  <Text style={st.photoActionTxt}>카메라로 스와치 촬영</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[st.photoActionBtn, { backgroundColor: '#F8F9FA', borderColor: '#E5E7EB' }]}
                  onPress={async () => {
                    const uri = await captureOrPickLabelImage('LIBRARY');
                    if (uri) setLabelPhoto(uri);
                  }}
                >
                  <Ionicons name="images-outline" size={18} color="#374151" />
                  <Text style={[st.photoActionTxt, { color: '#374151' }]}>앨범에서 선택</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* 3. 원단(스와치/샘플/메인) vs 단추·부자재(주문전용 mm·PCS) 자동 분기 */}
            <Text style={[st.label, { marginTop: 14 }]}>
              {activeTrimMode ? '3. 부자재 주문 옵션 (주문전용 품목)' : '3. 신청 구분 및 수량'}
            </Text>

            {activeTrimMode ? (
              <View style={{ marginBottom: 10 }}>
                {activeBtnMode && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6, marginBottom: 10 }}
                  >
                    {BUTTON_MM_OPTIONS.map((mm) => {
                      const on = selectedBtnMm === mm;
                      return (
                        <TouchableOpacity
                          key={mm}
                          style={[st.mmChip, on && st.segBtnOn]}
                          onPress={() => {
                            Haptics.selectionAsync();
                            setSelectedBtnMm(mm);
                          }}
                        >
                          <Text style={[st.mmChipTxt, on && { color: '#FFFFFF' }]}>{mm}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}

                <View style={st.rowBetween}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#374151' }}>주문 수량 (PCS)</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                    <TouchableOpacity
                      style={st.stepBtn}
                      onPress={() => setYards(Math.max(1, yards - (activeBtnMode ? 10 : 1)))}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#111827' }}>
                        {activeBtnMode ? '-10' : '-'}
                      </Text>
                    </TouchableOpacity>
                    <TextInput
                      style={st.qtyInput}
                      keyboardType="number-pad"
                      value={String(yards)}
                      onChangeText={(v) =>
                        setYards(Math.max(1, parseInt(v.replace(/[^0-9]/g, '') || '1', 10)))
                      }
                    />
                    <TouchableOpacity
                      style={st.stepBtn}
                      onPress={() => setYards(yards + (activeBtnMode ? 10 : 1))}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#111827' }}>
                        {activeBtnMode ? '+10' : '+'}
                      </Text>
                    </TouchableOpacity>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#6B7280' }}>PCS</Text>
                  </View>
                </View>
              </View>
            ) : (
              <View style={[st.rowBetween, { marginBottom: 10 }]}>
                <View style={st.segWrap}>
                  {['스와치', '샘플', '메인'].map((tp) => (
                    <TouchableOpacity
                      key={tp}
                      onPress={() => {
                        setOrderType(tp);
                        if (tp !== '스와치' && yards < 3) setYards(3);
                      }}
                      style={[st.segBtn, orderType === tp && st.segBtnOn]}
                    >
                      <Text style={[st.segTxt, orderType === tp && { color: '#FFFFFF' }]}>{tp}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {orderType !== '스와치' && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <TouchableOpacity
                      style={st.stepBtn}
                      onPress={() => setYards(Math.max(1, yards - 1))}
                    >
                      <Ionicons name="remove" size={15} color="#111827" />
                    </TouchableOpacity>
                    <TextInput
                      style={st.qtyInput}
                      keyboardType="number-pad"
                      value={String(yards)}
                      onChangeText={(v) =>
                        setYards(Math.max(1, parseInt(v.replace(/[^0-9]/g, '') || '1', 10)))
                      }
                    />
                    <TouchableOpacity style={st.stepBtn} onPress={() => setYards(yards + 1)}>
                      <Ionicons name="add" size={15} color="#111827" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={st.unitBtn}
                      onPress={() => setUnit(unit === 'M' ? 'YD' : 'M')}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#111827' }}>{unit}</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}

            {folders.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                {folders.map((f) => (
                  <TouchableOpacity
                    key={f}
                    onPress={() => setFolder(f)}
                    style={[st.folderChip, folder === f && { backgroundColor: '#111827' }]}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '600',
                        color: folder === f ? '#FFFFFF' : '#4B5563',
                      }}
                    >
                      {f}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            <Text style={st.label}>4. 컬러 · 행거 특징 · 요청 메모</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, marginBottom: 7 }}
            >
              {QUICK_MEMO_CHIPS.map((chip) => (
                <TouchableOpacity
                  key={chip}
                  style={st.quickMemoChip}
                  onPress={() => {
                    Haptics.selectionAsync();
                    if (!memo.includes(chip)) {
                      setMemo((prev) => (prev ? `${prev} · ${chip}` : chip));
                    }
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#4B5563' }}>+ {chip}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TextInput
              style={st.input}
              placeholder="예: Black 컬러 / 쇼룸 아우터 행거 / 단가 함께 확인 요청"
              placeholderTextColor="#9CA3AF"
              value={memo}
              onFocus={() => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120)}
              onChangeText={setMemo}
            />

            <TouchableOpacity style={st.submitBtn} onPress={handleSave}>
              <Text style={st.submitBtnTxt}>
                {activeTrimMode ? `${yards} PCS 주문 장바구니 담기` : `${orderType} 장바구니에 담기`}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(17,24,39,0.48)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    maxHeight: '90%',
    borderTopWidth: 1,
    borderColor: '#EAECEF',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingBottom: 12,
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  newBadge: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  newBadgeTxt: { fontSize: 10.5, fontWeight: '700', color: '#EA580C' },
  subHint: { fontSize: 11.5, fontWeight: '600', color: '#6B7280' },
  title: { fontSize: 17, fontWeight: '800', color: '#111827' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 12, fontWeight: '700', color: '#374151', marginBottom: 6 },
  tempCodeLink: { fontSize: 11.5, fontWeight: '700', color: '#EA580C', marginBottom: 6 },
  input: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 9,
    paddingHorizontal: 12,
    height: 42,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#111827',
  },

  matchedBox: {
    marginTop: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    gap: 6,
  },
  matchedBoxTitle: { fontSize: 11, fontWeight: '800', color: '#9A3412' },
  matchedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  matchedThumb: { width: 36, height: 36, borderRadius: 6, overflow: 'hidden', backgroundColor: '#F3F4F6' },

  photoActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  photoActionTxt: { fontSize: 12.5, fontWeight: '700', color: '#EA580C' },
  photoPreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  photoThumb: { width: 64, height: 76, borderRadius: 8, backgroundColor: '#E5E7EB' },
  smallBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
  },
  smallBtnTxt: { fontSize: 11.5, fontWeight: '600', color: '#374151' },

  segWrap: { flexDirection: 'row', backgroundColor: '#F3F4F6', borderRadius: 9, padding: 3 },
  segBtn: { paddingHorizontal: 13, paddingVertical: 6, borderRadius: 7 },
  segBtnOn: { backgroundColor: '#111827', borderColor: '#111827' },
  segTxt: { fontSize: 12.5, fontWeight: '700', color: '#6B7280' },
  mmChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },
  mmChipTxt: { fontSize: 11.5, fontWeight: '700', color: '#374151' },
  stepBtn: { paddingHorizontal: 9, paddingVertical: 7, backgroundColor: '#F3F4F6', borderRadius: 7 },
  qtyInput: {
    width: 46,
    height: 32,
    textAlign: 'center',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 7,
    fontWeight: '700',
    color: '#111827',
  },
  unitBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },
  folderChip: {
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    marginRight: 7,
  },
  quickMemoChip: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 9.5,
    paddingVertical: 5,
    borderRadius: 8,
  },
  submitBtn: {
    marginTop: 16,
    height: 46,
    borderRadius: 10,
    backgroundColor: '#111827',
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitBtnTxt: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
});
