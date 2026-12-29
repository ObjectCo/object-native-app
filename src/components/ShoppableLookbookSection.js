import React, { useState, useContext, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  SafeAreaView,
  TextInput,
  Dimensions,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import { FastThumb } from '../utils/fastBoot';
import { cleanObjArticle, sanitizeObjRecord } from '../utils/cleanArticle';
import * as __R from '../utils/responsive';

let ImagePicker = null;
try {
  ImagePicker = require('expo-image-picker');
} catch (e) {
  ImagePicker = null;
}

const { width: SCREEN_W } = Dimensions.get('window');
const SIDE_PAD = __R.IS_MINI ? 12 : 16;
const LOOK_CARD_W = Math.round(SCREEN_W * 0.86);
const STAFF_PIN = '1004';

const STYLE_TAGS = ['전체', '셔츠 · 블라우스', '자켓 · 슬랙스', '코트 · 아우터', '리조트 · 내추럴'];

const QUICK_NAV_ITEMS = [
  { key: 'shirt', label: '셔츠·블라우스', icon: 'shirt-outline', tint: '#2563EB', bg: '#EFF6FF', search: 'Cotton' },
  { key: 'suit', label: '자켓·슬랙스', icon: 'briefcase-outline', tint: '#1F2937', bg: '#F3F4F6', search: 'Poly' },
  { key: 'coat', label: '코트·아우터', icon: 'layers-outline', tint: '#7C3AED', bg: '#F5F3FF', search: 'Wool' },
  { key: 'linen', label: '리넨·친환경', icon: 'leaf-outline', tint: '#059669', bg: '#ECFDF5', search: '친환경' },
  { key: 'video', label: '15초 모션원단', icon: 'play-circle-outline', tint: '#EA580C', bg: '#FFF4ED', cat: 'video' },
  { key: 'button', label: '천연·소뿔단추', icon: 'radio-button-on-outline', tint: '#92400E', bg: '#FEF3C7', cat: 'button' },
  { key: 'acc', label: '스카프·부자재', icon: 'ribbon-outline', tint: '#BE185D', bg: '#FDF2F8', cat: 'accessory' },
  { key: 'spot', label: '스팟 즉시출고', icon: 'flash-outline', tint: '#065F46', bg: '#D1FAE5', spot: true },
];

const isTrimItem = (prod) => {
  const cat = String(prod?.item_category || '').toLowerCase();
  const art = String(prod?.article || '').toUpperCase();
  return cat === 'button' || cat === 'accessory' || /^MK(H|W|U|P|OP|M|S|L)\d+/.test(art);
};

function base64ToUint8Array(base64) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = String(base64 || '').replace(/^data:[^;]+;base64,/, '').replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length * 0.75 - (clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0);
  const bytes = new Uint8Array(Math.max(0, Math.floor(len)));
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const e1 = chars.indexOf(clean[i]);
    const e2 = chars.indexOf(clean[i + 1]);
    const e3 = chars.indexOf(clean[i + 2]);
    const e4 = chars.indexOf(clean[i + 3]);
    bytes[p++] = (e1 << 2) | (e2 >> 4);
    if (clean[i + 2] !== '=' && p < bytes.length) bytes[p++] = ((e2 & 15) << 4) | (e3 >> 2);
    if (clean[i + 3] !== '=' && p < bytes.length) bytes[p++] = ((e3 & 3) << 6) | (e4 & 63);
  }
  return bytes;
}

export function QuickSourcingGrid({ navigation, onOpenSpotVault }) {
  return (
    <View style={st.quickGridCard}>
      <View style={st.quickGridWrap}>
        {QUICK_NAV_ITEMS.map((it) => (
          <TouchableOpacity
            key={it.key}
            activeOpacity={0.82}
            style={st.quickGridCell}
            onPress={() => {
              Haptics.selectionAsync();
              if (it.spot) {
                onOpenSpotVault?.();
              } else if (it.cat) {
                navigation.navigate('Search', { externalCategory: it.cat });
              } else if (it.search) {
                navigation.navigate('Search', { externalSearch: it.search });
              }
            }}
          >
            <View style={[st.quickIconBox, { backgroundColor: it.bg }]}>
              <Ionicons name={it.icon} size={21} color={it.tint} />
            </View>
            <Text numberOfLines={1} style={st.quickGridLabel}>
              {it.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

export default function ShoppableLookbookSection({
  navigation,
  onOpenProductDetail,
  onToggleSwatch,
}) {
  const { cart = [], translateComp } = useContext(AppContext) || {};
  const queryClient = useQueryClient();

  const [activeTag, setActiveTag] = useState('전체');
  const [selectedPinMap, setSelectedPinMap] = useState({});
  const [hidePinsMap, setHidePinsMap] = useState({});
  const [allModalOpen, setAllModalOpen] = useState(false);

  const [studioOpen, setStudioOpen] = useState(false);
  const [staffUnlocked, setStaffUnlocked] = useState(false);
  const [pinCodeInput, setPinCodeInput] = useState('');
  const [draftPhotoUri, setDraftPhotoUri] = useState('');
  const [draftPhotoBase64, setDraftPhotoBase64] = useState('');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftSubtitle, setDraftSubtitle] = useState('');
  const [draftStyleTag, setDraftStyleTag] = useState('자켓 · 슬랙스');
  const [draftPins, setDraftPins] = useState([]);
  const [pendingCoords, setPendingCoords] = useState(null);
  const [codeSearchInput, setCodeSearchInput] = useState('');
  const [roleInput, setRoleInput] = useState('');
  const [canvasSize, setCanvasSize] = useState({ w: SCREEN_W - 32, h: SCREEN_W - 32 });
  const [isPublishing, setIsPublishing] = useState(false);

  // 룩북 + 핀 연결 상품을 1회 RPC로 묶어 조회 (SQL 미적용 시 자동 폴백)
  const { data: fastLbBundle } = useQuery({
    queryKey: ['shoppable-lookbooks-bundle'],
    staleTime: 1000 * 60 * 15,
    queryFn: async () => {
      const rpc = await supabase.rpc('get_fast_lookbooks', { p_limit: 20 });
      if (!rpc.error && rpc.data?.lookbooks) {
        const rawMap = rpc.data.products_map || {};
        const cleanMap = {};
        Object.entries(rawMap).forEach(([k, v]) => {
          cleanMap[cleanObjArticle(k).toUpperCase()] = sanitizeObjRecord(v);
        });
        return {
          lookbooks: rpc.data.lookbooks || [],
          productsMap: cleanMap,
        };
      }

      const { data: lbs } = await supabase
        .from('lookbook_posts')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false })
        .limit(20);

      const list = lbs || [];
      const codes = Array.from(
        new Set(
          list
            .flatMap((l) =>
              (Array.isArray(l.pins) ? l.pins : []).map((p) =>
                cleanObjArticle(p?.article || '').toUpperCase()
              )
            )
            .filter(Boolean)
        )
      );

      const map = {};
      if (codes.length > 0) {
        const { data: prods } = await supabase.from('products').select('*').in('article', codes);
        (prods || []).forEach((rawP) => {
          const p = sanitizeObjRecord(rawP);
          const k = String(p.article || '').trim().toUpperCase();
          if (!map[k] || (!map[k].thumb && p.thumb)) map[k] = p;
        });
      }
      return { lookbooks: list, productsMap: map };
    },
  });

  const lookbooks = fastLbBundle?.lookbooks || [];
  const pinnedProductsMap = fastLbBundle?.productsMap || {};

  // 스튜디오 품번 자동완성 검색
  const { data: searchSuggestions = [] } = useQuery({
    queryKey: ['lookbook-pin-autocomplete', codeSearchInput],
    enabled: studioOpen && codeSearchInput.trim().length >= 2,
    queryFn: async () => {
      const q = codeSearchInput.trim();
      const { data } = await supabase
        .from('products')
        .select('article, supplier, brand, comp, price, thumb, item_category, sub_category')
        .ilike('article', `%${q}%`)
        .order('thumb', { ascending: false, nullsFirst: false })
        .limit(6);
      return (data || []).map(sanitizeObjRecord);
    },
  });

  const filteredLookbooks = useMemo(() => {
    if (activeTag === '전체') return lookbooks;
    return lookbooks.filter((lb) => lb.style_tag === activeTag);
  }, [lookbooks, activeTag]);

  if (lookbooks.length === 0) return null;

  const handleProductPress = (prod, fallbackCode) => {
    Haptics.selectionAsync();
    if (prod && onOpenProductDetail) {
      onOpenProductDetail(prod);
      return;
    }
    navigation.navigate('Search', { externalSearch: cleanObjArticle(prod?.article || fallbackCode) });
  };

  const pickLookbookImage = async (fromCamera = false) => {
    if (!ImagePicker) {
      Alert.alert('안내', '이미지 선택 모듈을 불러올 수 없습니다.');
      return;
    }
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('권한 필요', '카메라 또는 사진첩 권한을 허용해 주세요.');
      return;
    }
    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({ allowsEditing: true, aspect: [4, 5], quality: 0.6, base64: true })
      : await ImagePicker.launchImageLibraryAsync({ allowsEditing: true, aspect: [4, 5], quality: 0.6, base64: true });

    if (!res.canceled && res.assets?.[0]) {
      setDraftPhotoUri(res.assets[0].uri);
      setDraftPhotoBase64(res.assets[0].base64 || '');
      setDraftPins([]);
      setPendingCoords(null);
    }
  };

  const handlePublishLookbook = async () => {
    if (!draftTitle.trim()) {
      Alert.alert('제목 입력', '룩북 제목을 입력해 주세요. (예: 헤링본 코트 & 소뿔 단추 매칭)');
      return;
    }
    if (draftPins.length === 0) {
      Alert.alert('품번 핀 추가', '사진 위를 터치해 최소 1개 이상의 원단·단추 품번 핀을 꽂아주세요.');
      return;
    }

    setIsPublishing(true);
    try {
      let uploadedUrl = '';
      if (draftPhotoBase64) {
        const path = `posts/lb-${Date.now()}.jpg`;
        const bytes = base64ToUint8Array(draftPhotoBase64);
        const up = await supabase.storage
          .from('lookbook-photos')
          .upload(path, bytes.buffer, { contentType: 'image/jpeg', upsert: true });
        if (!up.error) {
          uploadedUrl = supabase.storage.from('lookbook-photos').getPublicUrl(path)?.data?.publicUrl || '';
        } else {
          uploadedUrl = `data:image/jpeg;base64,${draftPhotoBase64}`;
        }
      }

      const { error } = await supabase.rpc('manage_lookbook_post', {
        p_pin: STAFF_PIN,
        p_action: 'CREATE',
        p_title: draftTitle.trim(),
        p_subtitle: draftSubtitle.trim(),
        p_style_tag: draftStyleTag,
        p_cover_image: uploadedUrl || null,
        p_pins: draftPins,
      });
      if (error) throw error;

      await queryClient.invalidateQueries({ queryKey: ['shoppable-lookbooks-bundle'] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStudioOpen(false);
      setDraftTitle('');
      setDraftSubtitle('');
      setDraftPhotoUri('');
      setDraftPhotoBase64('');
      setDraftPins([]);
      Alert.alert('룩북 게시 완료', '홈 매거진 룩북에 핀 태그 콘텐츠가 등록되었습니다.');
    } catch (e) {
      Alert.alert('등록 오류', e?.message || '저장 중 문제가 발생했습니다.');
    } finally {
      setIsPublishing(false);
    }
  };

  const renderLookbookCard = (lb, cardWidth = LOOK_CARD_W) => {
    const cardHeight = Math.round(cardWidth * 0.94);
    const pins = Array.isArray(lb.pins) ? lb.pins : [];
    const enrichedPins = pins.map((p, idx) => {
      const code = cleanObjArticle(p?.article || '').toUpperCase();
      return {
        ...p,
        idx,
        code,
        prod: pinnedProductsMap[code] || null,
      };
    });

    const activePinIdx = selectedPinMap[lb.id] ?? 0;
    const pinsHidden = Boolean(hidePinsMap[lb.id]);
    const activePin = enrichedPins[activePinIdx] || enrichedPins[0] || null;

    const primaryProd = enrichedPins[0]?.prod;
    const secondaryProd = enrichedPins[1]?.prod;
    const subDetailImg =
      primaryProd?.detail_images?.[1] ||
      primaryProd?.detail_images?.[2] ||
      secondaryProd?.detail_images?.[1] ||
      primaryProd?.thumb;

    return (
      <View key={lb.id} style={[st.lookCard, { width: cardWidth }]}>
        <TouchableOpacity
          activeOpacity={0.96}
          style={[st.visualBox, { width: cardWidth, height: cardHeight }]}
          onPress={() =>
            setSelectedPinMap((prev) => ({
              ...prev,
              [lb.id]: prev[lb.id] !== undefined ? undefined : 0,
            }))
          }
        >
          {lb.cover_image ? (
            <FastThumb uri={lb.cover_image} style={st.full} contentFit="cover" />
          ) : (
            <View style={st.splitMoodboard}>
              <View style={st.splitLeftMain}>
                {primaryProd?.thumb ? (
                  <FastThumb uri={primaryProd.thumb} style={st.full} contentFit="cover" />
                ) : (
                  <View style={[st.full, { backgroundColor: '#EAE6DF' }]} />
                )}
              </View>
              <View style={st.splitRightCol}>
                <View style={st.splitRightCell}>
                  {secondaryProd?.thumb ? (
                    <FastThumb uri={secondaryProd.thumb} style={st.full} contentFit="cover" />
                  ) : (
                    <View style={[st.full, { backgroundColor: '#E5E7EB' }]} />
                  )}
                </View>
                <View style={st.splitRightCell}>
                  {subDetailImg ? (
                    <FastThumb uri={subDetailImg} style={st.full} contentFit="cover" />
                  ) : (
                    <View style={[st.full, { backgroundColor: '#F3EFE9' }]} />
                  )}
                </View>
              </View>
            </View>
          )}

          <View style={st.styleTagBadge}>
            <Text style={st.styleTagTxt}>{lb.style_tag || 'STYLING'}</Text>
          </View>

          <TouchableOpacity
            style={st.pinEyeBtn}
            onPress={() => {
              Haptics.selectionAsync();
              setHidePinsMap((p) => ({ ...p, [lb.id]: !p[lb.id] }));
            }}
          >
            <Ionicons name={pinsHidden ? 'eye-off-outline' : 'pricetag'} size={13} color="#FFFFFF" />
            <Text style={st.pinEyeTxt}>{pinsHidden ? '태그 보기' : `태그 ${enrichedPins.length}`}</Text>
          </TouchableOpacity>

          {!pinsHidden &&
            enrichedPins.map((pin) => {
              const isSelected = activePin?.idx === pin.idx && selectedPinMap[lb.id] !== undefined;
              const leftPx = Math.round((Math.min(90, Math.max(10, Number(pin.x) || 40)) / 100) * cardWidth) - 15;
              const topPx = Math.round((Math.min(88, Math.max(12, Number(pin.y) || 50)) / 100) * cardHeight) - 15;

              return (
                <TouchableOpacity
                  key={`${lb.id}-pin-${pin.idx}`}
                  activeOpacity={0.85}
                  style={[st.pinDot, isSelected && st.pinDotActive, { left: leftPx, top: topPx }]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setSelectedPinMap((prev) => ({
                      ...prev,
                      [lb.id]: isSelected ? undefined : pin.idx,
                    }));
                  }}
                >
                  <Ionicons name={isSelected ? 'close' : 'add'} size={16} color="#FFFFFF" />
                </TouchableOpacity>
              );
            })}

          {!pinsHidden && activePin && selectedPinMap[lb.id] !== undefined && (() => {
            const p = activePin.prod;
            const trim = isTrimItem(p || { article: activePin.code });
            const pinX = (Math.min(90, Math.max(10, Number(activePin.x) || 40)) / 100) * cardWidth;
            const pinY = (Math.min(88, Math.max(12, Number(activePin.y) || 50)) / 100) * cardHeight;
            const bubbleW = 216;
            const bubbleLeft = Math.max(10, Math.min(cardWidth - bubbleW - 10, Math.round(pinX - bubbleW / 2)));
            const bubbleTop = pinY > cardHeight * 0.56 ? Math.max(10, Math.round(pinY - 76)) : Math.round(pinY + 22);

            return (
              <TouchableOpacity
                activeOpacity={0.94}
                style={[st.floatingBubble, { width: bubbleW, left: bubbleLeft, top: bubbleTop }]}
                onPress={() => handleProductPress(p, activePin.code)}
              >
                {p?.thumb ? (
                  <FastThumb uri={p.thumb} style={st.bubbleThumb} contentFit="cover" />
                ) : null}
                <View style={{ flex: 1, marginRight: 4 }}>
                  <Text numberOfLines={1} style={st.bubbleRoleTxt}>
                    {activePin.role || (trim ? p?.sub_category || '매칭 부자재' : '메인 원단')}
                  </Text>
                  <Text numberOfLines={1} style={st.bubbleCodeTxt}>
                    {activePin.code}
                  </Text>
                  <Text numberOfLines={1} style={st.bubbleMetaTxt}>
                    {p?.price > 0
                      ? `₩${Number(p.price).toLocaleString()} / ${trim ? 'PCS' : 'M'}`
                      : activePin.note || (p?.comp ? (translateComp ? translateComp(p.comp) : p.comp) : '상세 스펙 보기')}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#111827" />
              </TouchableOpacity>
            );
          })()}
        </TouchableOpacity>

        <View style={st.lookBody}>
          <Text numberOfLines={1} style={st.lookTitle}>
            {lb.title}
          </Text>
          {lb.subtitle ? (
            <Text numberOfLines={2} style={st.lookSub}>
              {lb.subtitle}
            </Text>
          ) : null}

          <View style={st.taggedListWrap}>
            {enrichedPins.map((pin) => {
              const p = pin.prod;
              const trim = isTrimItem(p || { article: pin.code });
              const inSwatchCart =
                !trim &&
                cart.some(
                  (c) =>
                    cleanObjArticle(c.article || '').toUpperCase() === pin.code &&
                    (c.orderType || '스와치') === '스와치'
                );

              return (
                <TouchableOpacity
                  key={`${lb.id}-row-${pin.idx}`}
                  activeOpacity={0.86}
                  style={st.taggedRow}
                  onPress={() => handleProductPress(p, pin.code)}
                >
                  <View style={st.taggedThumbBox}>
                    {p?.thumb ? (
                      <FastThumb uri={p.thumb} style={st.full} contentFit="cover" />
                    ) : (
                      <View style={[st.full, { backgroundColor: '#F3F4F6', justifyContent: 'center', alignItems: 'center' }]}>
                        <Ionicons name="pricetag-outline" size={14} color="#9CA3AF" />
                      </View>
                    )}
                  </View>

                  <View style={{ flex: 1, marginRight: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Text style={[st.roleMiniBadge, trim && { color: '#92400E', backgroundColor: '#FEF3C7' }]}>
                        {pin.role || (trim ? '매칭 단추' : '원단')}
                      </Text>
                      <Text numberOfLines={1} style={st.taggedCode}>
                        {pin.code}
                      </Text>
                    </View>
                    <Text numberOfLines={1} style={st.taggedSpec}>
                      {p?.sub_category ||
                        (p?.comp ? (translateComp ? translateComp(p.comp) : p.comp) : pin.note || '터치하여 상세 보기')}
                    </Text>
                  </View>

                  {trim ? (
                    <TouchableOpacity
                      style={st.trimOrderBtn}
                      onPress={() => handleProductPress(p, pin.code)}
                    >
                      <Text style={st.trimOrderBtnTxt}>옵션·주문 ›</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[st.fabricSwatchBtn, inSwatchCart && st.fabricSwatchBtnOn]}
                      onPress={() => {
                        if (p && onToggleSwatch) onToggleSwatch(p);
                        else handleProductPress(p, pin.code);
                      }}
                    >
                      <Text style={[st.fabricSwatchBtnTxt, inSwatchCart && { color: '#FFFFFF' }]}>
                        {inSwatchCart ? '담김 ✓' : '+ 스와치'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={st.sectionWrap}>
      <View style={st.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={st.eyebrow}>STYLE & PAIRING LOOKBOOK</Text>
          <Text style={st.sectionTitle}>원단 × 부자재 매칭 룩북</Text>
          <Text style={st.sectionSub}>사진 위 + 핀을 눌러 원단과 어울리는 단추 조합을 확인하세요</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TouchableOpacity
            style={st.staffPlusBtn}
            onPress={() => {
              Haptics.selectionAsync();
              setStudioOpen(true);
            }}
          >
            <Ionicons name="add" size={14} color="#EA580C" />
            <Text style={st.staffPlusTxt}>룩북 등록</Text>
          </TouchableOpacity>
          {lookbooks.length > 2 && (
            <TouchableOpacity onPress={() => setAllModalOpen(true)}>
              <Text style={st.moreTxt}>전체 ›</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: SIDE_PAD, gap: 6, marginBottom: 11 }}
      >
        {STYLE_TAGS.map((tg) => {
          const on = activeTag === tg;
          return (
            <TouchableOpacity
              key={tg}
              style={[st.tagChip, on && st.tagChipOn]}
              onPress={() => {
                Haptics.selectionAsync();
                setActiveTag(tg);
              }}
            >
              <Text style={[st.tagChipTxt, on && { color: '#FFFFFF' }]}>{tg}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={LOOK_CARD_W + 12}
        contentContainerStyle={{ paddingHorizontal: SIDE_PAD, gap: 12 }}
      >
        {filteredLookbooks.map((lb) => renderLookbookCard(lb, LOOK_CARD_W))}
      </ScrollView>

      <Modal visible={allModalOpen} animationType="slide" onRequestClose={() => setAllModalOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#F8F9FA' }}>
          <View style={st.modalTopBar}>
            <Text style={st.modalTopTitle}>원단 × 부자재 매칭 룩북 ({lookbooks.length})</Text>
            <TouchableOpacity onPress={() => setAllModalOpen(false)} style={{ padding: 4 }}>
              <Ionicons name="close" size={24} color="#111827" />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 16, alignItems: 'center' }}>
            {lookbooks.map((lb) => renderLookbookCard(lb, SCREEN_W - 32))}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      <Modal visible={studioOpen} animationType="slide" onRequestClose={() => setStudioOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
            <View style={st.modalTopBar}>
              <Text style={st.modalTopTitle}>샵퍼블 룩북 · 핀(+) 태그 등록</Text>
              <TouchableOpacity onPress={() => setStudioOpen(false)} style={{ padding: 4 }}>
                <Ionicons name="close" size={24} color="#111827" />
              </TouchableOpacity>
            </View>

            {!staffUnlocked ? (
              <View style={{ padding: 24, gap: 12 }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: '#111827' }}>
                  쇼룸 매니저 PIN 인증
                </Text>
                <Text style={{ fontSize: 12.5, color: '#6B7280', lineHeight: 18 }}>
                  쇼룸에서 원단 위에 단추를 올려 촬영하거나 의류 샘플 사진을 올린 뒤, 화면을 터치해 품번 핀(+)을 꽂을 수 있습니다.
                </Text>
                <TextInput
                  style={st.inputBox}
                  placeholder="매니저 PIN 입력"
                  placeholderTextColor="#9CA3AF"
                  secureTextEntry
                  keyboardType="number-pad"
                  value={pinCodeInput}
                  onChangeText={setPinCodeInput}
                />
                <TouchableOpacity
                  style={st.primaryBtn}
                  onPress={() => {
                    if (pinCodeInput.trim() === STAFF_PIN) {
                      setStaffUnlocked(true);
                      setPinCodeInput('');
                      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    } else {
                      Alert.alert('PIN 확인', '매니저 PIN 번호가 일치하지 않습니다.');
                    }
                  }}
                >
                  <Text style={st.primaryBtnTxt}>스튜디오 열기</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                  <TouchableOpacity style={st.photoPickBtn} onPress={() => pickLookbookImage(true)}>
                    <Ionicons name="camera-outline" size={17} color="#111827" />
                    <Text style={st.photoPickTxt}>카메라로 조합 촬영</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={st.photoPickBtn} onPress={() => pickLookbookImage(false)}>
                    <Ionicons name="images-outline" size={17} color="#111827" />
                    <Text style={st.photoPickTxt}>앨범에서 선택</Text>
                  </TouchableOpacity>
                </View>

                {draftPhotoUri ? (
                  <View>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#EA580C', marginBottom: 6 }}>
                      사진 위의 원단이나 단추 위치를 손가락으로 터치해 핀(+)을 꽂아주세요
                    </Text>
                    <TouchableOpacity
                      activeOpacity={0.95}
                      style={st.studioCanvas}
                      onLayout={(e) => {
                        const { width, height } = e.nativeEvent.layout;
                        if (width > 0 && height > 0) setCanvasSize({ w: width, h: height });
                      }}
                      onPress={(e) => {
                        const { locationX, locationY } = e.nativeEvent;
                        const xPct = Math.round((locationX / canvasSize.w) * 100);
                        const yPct = Math.round((locationY / canvasSize.h) * 100);
                        Haptics.selectionAsync();
                        setPendingCoords({ x: Math.max(8, Math.min(92, xPct)), y: Math.max(8, Math.min(92, yPct)) });
                      }}
                    >
                      <Image source={{ uri: draftPhotoUri }} style={st.full} contentFit="cover" />
                      {draftPins.map((dp, i) => (
                        <View
                          key={`dp-${i}`}
                          style={[
                            st.pinDot,
                            {
                              left: (dp.x / 100) * canvasSize.w - 15,
                              top: (dp.y / 100) * canvasSize.h - 15,
                            },
                          ]}
                        >
                          <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>{i + 1}</Text>
                        </View>
                      ))}
                      {pendingCoords && (
                        <View
                          style={[
                            st.pinDot,
                            st.pinDotActive,
                            {
                              left: (pendingCoords.x / 100) * canvasSize.w - 15,
                              top: (pendingCoords.y / 100) * canvasSize.h - 15,
                            },
                          ]}
                        >
                          <Ionicons name="add" size={16} color="#FFFFFF" />
                        </View>
                      )}
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={st.emptyCanvasGuide}>
                    <Ionicons name="sparkles-outline" size={24} color="#9CA3AF" />
                    <Text style={{ fontSize: 12, color: '#6B7280', marginTop: 6, textAlign: 'center' }}>
                      사진 없이 아래에서 원단+단추 품번만 추가해도{'\n'}자동 분할 무드보드로 생성됩니다.
                    </Text>
                  </View>
                )}

                <View style={st.pinEditorBox}>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#111827', marginBottom: 6 }}>
                    {pendingCoords
                      ? `선택된 위치(${pendingCoords.x}%, ${pendingCoords.y}%)에 연결할 품번`
                      : '태그할 원단 또는 단추 품번 추가'}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <TextInput
                      style={[st.inputBox, { flex: 1.3 }]}
                      placeholder="품번 검색 (예: KT-3101, MKH95)"
                      placeholderTextColor="#9CA3AF"
                      autoCapitalize="characters"
                      value={codeSearchInput}
                      onChangeText={setCodeSearchInput}
                    />
                    <TextInput
                      style={[st.inputBox, { flex: 1 }]}
                      placeholder="역할 (예: 코트 원단, 20mm 단추)"
                      placeholderTextColor="#9CA3AF"
                      value={roleInput}
                      onChangeText={setRoleInput}
                    />
                  </View>

                  {searchSuggestions.length > 0 && (
                    <View style={{ marginTop: 8, gap: 5 }}>
                      {searchSuggestions.map((sug) => (
                        <TouchableOpacity
                          key={`${sug.item_category}-${sug.article}`}
                          style={st.sugRow}
                          onPress={() => {
                            const coords =
                              pendingCoords ||
                              (draftPins.length === 0 ? { x: 32, y: 50 } : { x: 80, y: 30 + draftPins.length * 18 });
                            setDraftPins((prev) => [
                              ...prev,
                              {
                                x: coords.x,
                                y: coords.y,
                                article: cleanObjArticle(sug.article),
                                role: roleInput.trim() || (isTrimItem(sug) ? sug.sub_category || '매칭 단추' : '메인 원단'),
                              },
                            ]);
                            setCodeSearchInput('');
                            setRoleInput('');
                            setPendingCoords(null);
                            Haptics.selectionAsync();
                          }}
                        >
                          {sug.thumb ? (
                            <FastThumb uri={sug.thumb} style={{ width: 32, height: 32, borderRadius: 6 }} />
                          ) : null}
                          <Text style={{ fontSize: 13, fontWeight: '700', color: '#111827', marginLeft: 8 }}>
                            {sug.article}
                          </Text>
                          <Text numberOfLines={1} style={{ fontSize: 11.5, color: '#6B7280', marginLeft: 6, flex: 1 }}>
                            {sug.sub_category || sug.comp || sug.supplier}
                          </Text>
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#EA580C' }}>+ 핀 연결</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  {draftPins.length > 0 && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                      {draftPins.map((dp, idx) => (
                        <View key={`chip-${idx}`} style={st.addedPinChip}>
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#111827' }}>
                            #{idx + 1} {dp.article} ({dp.role})
                          </Text>
                          <TouchableOpacity onPress={() => setDraftPins((p) => p.filter((_, i) => i !== idx))}>
                            <Ionicons name="close-circle" size={16} color="#9CA3AF" />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}
                </View>

                <Text style={st.fieldLabel}>스타일 카테고리</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {STYLE_TAGS.filter((t) => t !== '전체').map((tg) => (
                    <TouchableOpacity
                      key={tg}
                      style={[st.tagChip, draftStyleTag === tg && st.tagChipOn]}
                      onPress={() => setDraftStyleTag(tg)}
                    >
                      <Text style={[st.tagChipTxt, draftStyleTag === tg && { color: '#FFFFFF' }]}>{tg}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <Text style={st.fieldLabel}>룩북 제목</Text>
                <TextInput
                  style={st.inputBox}
                  placeholder="예: 워시드 코튼 트윌 팬츠 & 유레아 단추 조합"
                  placeholderTextColor="#9CA3AF"
                  value={draftTitle}
                  onChangeText={setDraftTitle}
                />

                <Text style={st.fieldLabel}>코멘트 (선택)</Text>
                <TextInput
                  style={[st.inputBox, { height: 66, textAlignVertical: 'top', paddingTop: 10 }]}
                  multiline
                  placeholder="소재 궁합이나 권장 단추 호수(mm) 팁을 적어주세요"
                  placeholderTextColor="#9CA3AF"
                  value={draftSubtitle}
                  onChangeText={setDraftSubtitle}
                />

                <TouchableOpacity
                  style={[st.primaryBtn, { marginTop: 18 }]}
                  disabled={isPublishing}
                  onPress={handlePublishLookbook}
                >
                  {isPublishing ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={st.primaryBtnTxt}>룩북 게시하기</Text>
                  )}
                </TouchableOpacity>
              </ScrollView>
            )}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  full: { width: '100%', height: '100%' },

  quickGridCard: {
    marginHorizontal: SIDE_PAD,
    marginTop: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EAECEF',
    paddingVertical: 12,
    paddingHorizontal: 8,
  },
  quickGridWrap: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  quickGridCell: { width: '25%', alignItems: 'center' },
  quickIconBox: { width: 44, height: 44, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  quickGridLabel: { fontSize: 11.5, fontWeight: '700', color: '#374151', marginTop: 5 },

  sectionWrap: { marginTop: 18 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingHorizontal: SIDE_PAD,
    marginBottom: 10,
  },
  eyebrow: { fontSize: 10, fontWeight: '800', color: '#EA580C', letterSpacing: 0.7 },
  sectionTitle: { fontSize: __R.IS_MINI ? 16.5 : 18, fontWeight: '800', color: '#111827', marginTop: 2 },
  sectionSub: { fontSize: 11.5, color: '#6B7280', marginTop: 2 },
  moreTxt: { fontSize: 12.5, fontWeight: '700', color: '#374151' },

  staffPlusBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 8.5,
    paddingVertical: 5,
    borderRadius: 8,
  },
  staffPlusTxt: { fontSize: 11, fontWeight: '700', color: '#EA580C' },

  tagChip: {
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  tagChipOn: { backgroundColor: '#111827', borderColor: '#111827' },
  tagChipTxt: { fontSize: 12, fontWeight: '700', color: '#4B5563' },

  lookCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#EAECEF',
    overflow: 'hidden',
  },
  visualBox: { backgroundColor: '#F3F4F6', position: 'relative' },
  splitMoodboard: { flex: 1, flexDirection: 'row', gap: 2, backgroundColor: '#FFFFFF' },
  splitLeftMain: { flex: 1.65, backgroundColor: '#F3F4F6' },
  splitRightCol: { flex: 1, gap: 2 },
  splitRightCell: { flex: 1, backgroundColor: '#F3F4F6' },

  styleTagBadge: {
    position: 'absolute',
    top: 11,
    left: 11,
    backgroundColor: 'rgba(17,24,39,0.75)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
  },
  styleTagTxt: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '700' },

  pinEyeBtn: {
    position: 'absolute',
    top: 11,
    right: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(17,24,39,0.68)',
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 12,
  },
  pinEyeTxt: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '700' },

  pinDot: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(17,24,39,0.86)',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 4,
  },
  pinDotActive: { backgroundColor: '#EA580C', transform: [{ scale: 1.08 }] },

  floatingBubble: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.97)',
    borderRadius: 11,
    padding: 8.5,
    borderWidth: 1,
    borderColor: '#EAECEF',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  bubbleThumb: { width: 40, height: 40, borderRadius: 7, marginRight: 8, backgroundColor: '#F3F4F6' },
  bubbleRoleTxt: { fontSize: 9.5, fontWeight: '800', color: '#EA580C' },
  bubbleCodeTxt: { fontSize: 13.5, fontWeight: '800', color: '#111827' },
  bubbleMetaTxt: { fontSize: 10.5, fontWeight: '600', color: '#6B7280', marginTop: 1 },

  lookBody: { padding: 14 },
  lookTitle: { fontSize: 16, fontWeight: '800', color: '#111827' },
  lookSub: { fontSize: 12, color: '#4B5563', lineHeight: 17.5, marginTop: 4 },

  taggedListWrap: { marginTop: 11, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#F3F4F6' },
  taggedRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7 },
  taggedThumbBox: {
    width: 40,
    height: 42,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#EAECEF',
    marginRight: 9,
  },
  roleMiniBadge: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#EA580C',
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 5.5,
    paddingVertical: 1.5,
    borderRadius: 4,
    overflow: 'hidden',
  },
  taggedCode: { fontSize: 13.5, fontWeight: '800', color: '#111827' },
  taggedSpec: { fontSize: 11, color: '#6B7280', marginTop: 2 },

  fabricSwatchBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
  },
  fabricSwatchBtnOn: { backgroundColor: '#111827', borderColor: '#111827' },
  fabricSwatchBtnTxt: { fontSize: 11, fontWeight: '700', color: '#111827' },

  trimOrderBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#F3F4F6' },
  trimOrderBtnTxt: { fontSize: 11, fontWeight: '700', color: '#374151' },

  modalTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
    backgroundColor: '#FFFFFF',
  },
  modalTopTitle: { fontSize: 16.5, fontWeight: '800', color: '#111827' },

  photoPickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  photoPickTxt: { fontSize: 12.5, fontWeight: '700', color: '#111827' },
  studioCanvas: {
    width: '100%',
    aspectRatio: 0.85,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    marginBottom: 12,
  },
  emptyCanvasGuide: {
    padding: 18,
    borderRadius: 12,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
    alignItems: 'center',
    marginBottom: 12,
  },
  pinEditorBox: {
    padding: 12,
    borderRadius: 11,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  sugRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  addedPinChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
  },
  fieldLabel: { fontSize: 12.5, fontWeight: '800', color: '#111827', marginTop: 14, marginBottom: 6 },
  inputBox: {
    height: 40,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 9,
    paddingHorizontal: 11,
    fontSize: 13,
    color: '#111827',
  },
  primaryBtn: {
    backgroundColor: '#111827',
    paddingVertical: 13.5,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnTxt: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
});
