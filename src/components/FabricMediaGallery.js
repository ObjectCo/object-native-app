import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  SafeAreaView,
  Dimensions,
  ActivityIndicator,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../supabase';
import { cleanObjArticle } from '../utils/cleanArticle';
import { toFastThumbUrl } from '../utils/fastBoot';

let WebView = null;
try {
  WebView = require('react-native-webview').WebView;
} catch (e) {
  WebView = null;
}

const { width: SCREEN_W } = Dimensions.get('window');

const CATEGORY_LABELS = {
  fabric: 'FABRIC',
  collection: 'COLLECTION',
  button: 'BUTTON',
  accessory: 'ACCESSORY',
};

// 단추·악세사리 주문 전용 품목 여부 판별 (스와치 버튼 노출 원천 차단용)
export function isOrderOnlyProduct(item, categoryHint = '') {
  const cat = String(categoryHint || item?.item_category || '').toLowerCase();
  if (cat === 'button' || cat === 'accessory') return true;
  const art = String(item?.article || item?.articleNumber || '').trim().toUpperCase();
  if (/^MK(H|W|U|P|OP|M|S|L)\d+/i.test(art)) return true;
  return false;
}

// 옵션 배열에서 최저~최고 단가 요약 텍스트 생성 (예: "₩350 ~ ₩750 / PCS")
export function formatOptionPriceRange(basePrice, optionsJson = [], unit = 'PCS') {
  const prices = (Array.isArray(optionsJson) ? optionsJson : [])
    .map((o) => Number(o?.price || 0))
    .filter((p) => p > 0);
  if (prices.length > 0) {
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    if (minP !== maxP) {
      return `₩${minP.toLocaleString()} ~ ₩${maxP.toLocaleString()} / ${unit}`;
    }
    return `₩${minP.toLocaleString()} / ${unit}`;
  }
  if (Number(basePrice) > 0) return `₩${Number(basePrice).toLocaleString()} / ${unit}`;
  return '';
}

async function headMediaCheck(url, expectedType) {
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 2400);
    const res = await fetch(url, { method: 'HEAD', signal: ctrl.signal });
    clearTimeout(tid);
    if (!res.ok) return '';
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    return ct.includes(expectedType) ? url : '';
  } catch {
    return '';
  }
}

export function useEnrichedFabricMedia(targetItem) {
  const rawArt = cleanObjArticle(targetItem?.articleNumber || targetItem?.article || '');
  const beforeDot = rawArt.split('·')[0].trim();
  const baseCode = beforeDot
    .replace(/\s+(?:C\/#|D\/#|#)[A-Z0-9-]+$/i, '')
    .replace(/\s+\([^)]+\)$/, '')
    .trim();
  const supHint = String(targetItem?.supplier || targetItem?.brand || '')
    .toUpperCase()
    .replace(/SOJITZ|TEXTILE|\s+/g, '')
    .slice(0, 5);

  const { data } = useQuery({
    queryKey: ['enriched-fabric-media', baseCode, supHint, targetItem?.thumb || ''],
    enabled: Boolean(baseCode),
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const selCols =
        'article, brand, supplier, comp, weight, width, price, thumb, detail_images, video_url, item_category, sub_category, product_name, size_spec, options_json, tier_info, delivery_info, description';
      const queries = [
        supabase.from('products').select(selCols).ilike('article', baseCode).limit(10),
      ];
      if (beforeDot && beforeDot.toUpperCase() !== baseCode.toUpperCase()) {
        queries.push(supabase.from('products').select(selCols).ilike('article', beforeDot).limit(5));
      }

      const results = await Promise.all(queries);
      const rows = results.flatMap((r) => r.data || []);

      rows.sort((a, b) => {
        const score = (x) => {
          const xSup = String(x.supplier || x.brand || '').toUpperCase().replace(/\s+/g, '');
          const supMatch = supHint && supHint !== 'OBJEC' && xSup.includes(supHint) ? 10 : 0;
          const optScore = Array.isArray(x.options_json) && x.options_json.length > 0 ? 8 : 0;
          const vidScore = x.video_url ? 5 : 0;
          const imgScore = Math.min(5, Array.isArray(x.detail_images) ? x.detail_images.length : 0);
          return supMatch + optScore + vidScore + imgScore + (x.thumb ? 2 : 0);
        };
        return score(b) - score(a);
      });

      const photoSet = new Set();
      const addPhoto = (u) => {
        const clean = String(u || '').trim().replace(/\/resized\/width\d+-/i, '/');
        if (!clean || /\.(?:mp4|mov|webm|m3u8|svg)(?:\?|$)/i.test(clean)) return;
        if (clean.startsWith('http') || clean.startsWith('data:image/')) photoSet.add(clean);
      };

      if (targetItem?.thumb) addPhoto(targetItem.thumb);
      (targetItem?.detailImages || targetItem?.detail_images || []).forEach(addPhoto);

      let videoUrl = String(targetItem?.videoUrl || targetItem?.video_url || '').trim();
      let description = String(targetItem?.description || '').trim();
      let comp = String(targetItem?.comp || '').trim();
      let weight = String(targetItem?.weightGsm || targetItem?.weight || '').trim();
      let width = String(targetItem?.widthCm || targetItem?.width || '').trim();
      let price = Number(targetItem?.priceKrw || targetItem?.price || 0);
      let category = String(targetItem?.item_category || 'fabric');
      let subCategory = String(targetItem?.sub_category || '');
      let productName = String(targetItem?.product_name || '');
      let sizeSpec = String(targetItem?.size_spec || '');
      let tierInfo = String(targetItem?.tier_info || '');
      let deliveryInfo = String(targetItem?.delivery_info || '');
      let optionsJson = Array.isArray(targetItem?.options_json) ? targetItem.options_json : [];

      for (const r of rows) {
        if (r.thumb) addPhoto(r.thumb);
        if (Array.isArray(r.detail_images)) r.detail_images.forEach(addPhoto);
        if (!videoUrl && r.video_url) videoUrl = r.video_url;
        if (!description && r.description) description = r.description;
        if (!comp && r.comp) comp = r.comp;
        if (!weight && r.weight) weight = r.weight;
        if (!width && r.width) width = r.width;
        if (!price && Number(r.price) > 0) price = Number(r.price);
        if (r.item_category && r.item_category !== 'fabric') category = r.item_category;
        if (!subCategory && r.sub_category) subCategory = r.sub_category;
        if (!productName && r.product_name) productName = r.product_name;
        if (!sizeSpec && r.size_spec) sizeSpec = r.size_spec;
        if (!tierInfo && r.tier_info) tierInfo = r.tier_info;
        if (!deliveryInfo && r.delivery_info) deliveryInfo = r.delivery_info;
        if (optionsJson.length === 0 && Array.isArray(r.options_json) && r.options_json.length > 0) {
          optionsJson = r.options_json;
        }
      }

      const firstImg = Array.from(photoSet)[0] || '';
      if (photoSet.size <= 1 && !videoUrl && firstImg.includes('static.object-tex.com/')) {
        const m = decodeURIComponent(firstImg.split('?')[0]).match(
          /static\.object-tex\.com\/([a-z]+)-image\/(\d+)-1-(.+)\.(jpe?g|png|webp)$/i
        );
        if (m) {
          const [, prefix, supId, fCode, ext] = m;
          const encCode = encodeURIComponent(fCode);
          const [foundImgs, foundVids] = await Promise.all([
            Promise.all(
              [
                `https://static.object-tex.com/${prefix}-sub/${supId}-2-${encCode}.${ext}`,
                `https://static.object-tex.com/${prefix}-sub/${supId}-3-${encCode}.${ext}`,
                `https://static.object-tex.com/${prefix}-swatch/${supId}-3-${encCode}.${ext}`,
                `https://static.object-tex.com/${prefix}-swatch/${supId}-4-${encCode}.${ext}`,
              ].map((u) => headMediaCheck(u, 'image'))
            ),
            Promise.all(
              [
                `https://static.object-tex.com/${prefix}-video/${supId}-3-${encCode}.mp4`,
                `https://static.object-tex.com/${prefix}-video/${supId}-4-${encCode}.mp4`,
                `https://static.object-tex.com/${prefix}-video/${supId}-5-${encCode}.mp4`,
              ].map((u) => headMediaCheck(u, 'video'))
            ),
          ]);
          foundImgs.filter(Boolean).forEach(addPhoto);
          videoUrl = foundVids.find(Boolean) || '';
        }
      }

      const detailImages = Array.from(photoSet);
      return {
        thumb: detailImages[0] || targetItem?.thumb || null,
        detailImages,
        detail_images: detailImages,
        videoUrl,
        video_url: videoUrl,
        description,
        comp,
        weight,
        width,
        price,
        category,
        subCategory,
        productName,
        sizeSpec,
        tierInfo,
        deliveryInfo,
        optionsJson,
      };
    },
  });

  const fallbackImgs = targetItem?.detailImages || targetItem?.detail_images || [];
  const fallbackVid = targetItem?.videoUrl || targetItem?.video_url || '';

  return (
    data || {
      thumb: targetItem?.thumb || null,
      detailImages: fallbackImgs,
      detail_images: fallbackImgs,
      videoUrl: fallbackVid,
      video_url: fallbackVid,
      description: targetItem?.description || '',
      comp: targetItem?.comp || '',
      weight: targetItem?.weightGsm || targetItem?.weight || '',
      width: targetItem?.widthCm || targetItem?.width || '',
      price: Number(targetItem?.priceKrw || targetItem?.price || 0),
      category: targetItem?.item_category || 'fabric',
      subCategory: targetItem?.sub_category || '',
      productName: targetItem?.product_name || '',
      sizeSpec: targetItem?.size_spec || '',
      tierInfo: targetItem?.tier_info || '',
      deliveryInfo: targetItem?.delivery_info || '',
      optionsJson: Array.isArray(targetItem?.options_json) ? targetItem.options_json : [],
    }
  );
}

export function buildMediaSlides(thumb, detailImages = [], videoUrl = '') {
  const photos = [];
  const rawList = Array.isArray(detailImages) && detailImages.length > 0 ? detailImages : [thumb];
  rawList.forEach((u) => {
    const clean = String(u || '').trim();
    if (!clean || /\.(?:mp4|mov|webm|m3u8)(?:\?|$)/i.test(clean)) return;
    if ((clean.startsWith('http') || clean.startsWith('data:image/')) && !photos.includes(clean)) {
      photos.push(clean);
    }
  });

  const list = photos.map((uri) => ({
    type: 'image',
    uri,
    isSwatchCard: /swatch/i.test(uri),
  }));

  const cleanVid = String(videoUrl || '').trim();
  if (cleanVid && /^https?:\/\//i.test(cleanVid) && WebView) {
    const insertAt = Math.min(1, list.length);
    list.splice(insertAt, 0, {
      type: 'video',
      uri: cleanVid,
      poster: photos[0] || '',
    });
  }
  return list;
}

const buildInlineVideoHtml = (src, poster, darkBg = false) => {
  const bg = darkBg ? '#0B0F19' : '#F3F4F6';
  const fit = darkBg ? 'contain' : 'cover';
  const posterAttr = poster ? ' poster="' + poster + '"' : '';
  return (
    '<!DOCTYPE html><html><head>' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">' +
    '<style>html,body{margin:0;padding:0;width:100%;height:100%;background:' + bg + ';overflow:hidden;}' +
    'video{width:100%;height:100%;object-fit:' + fit + ';display:block;background:' + bg + ';}</style>' +
    '</head><body>' +
    '<video src="' + src + '"' + posterAttr + ' autoplay loop muted playsinline webkit-playsinline controls controlsList="nodownload"></video>' +
    '</body></html>'
  );
};

export default function FabricMediaGallery({
  thumb,
  detailImages = [],
  videoUrl = '',
  height = 264,
  onPressZoom,
}) {
  const slides = useMemo(() => buildMediaSlides(thumb, detailImages, videoUrl), [thumb, detailImages, videoUrl]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [boxW, setBoxW] = useState(SCREEN_W - 36);
  const pagerRef = useRef(null);

  useEffect(() => {
    setActiveIdx(0);
    pagerRef.current?.scrollTo({ x: 0, animated: false });
  }, [thumb, videoUrl]);

  if (slides.length === 0) return null;

  const safeIdx = Math.min(activeIdx, slides.length - 1);
  const activeSlide = slides[safeIdx] || slides[0];
  const videoSlideIdx = slides.findIndex((s) => s.type === 'video');

  const jumpToSlide = (idx) => {
    Haptics.selectionAsync();
    setActiveIdx(idx);
    pagerRef.current?.scrollTo({ x: idx * boxW, animated: true });
  };

  return (
    <View
      style={st.wrap}
      onLayout={(e) => {
        const w = Math.round(e.nativeEvent.layout.width);
        if (w > 0 && w !== boxW) setBoxW(w);
      }}
    >
      <View style={[st.viewerBox, { height }]}>
        <ScrollView
          ref={pagerRef}
          horizontal
          pagingEnabled
          nestedScrollEnabled
          directionalLockEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => {
            if (!boxW) return;
            const next = Math.round(e.nativeEvent.contentOffset.x / boxW);
            setActiveIdx(Math.max(0, Math.min(slides.length - 1, next)));
          }}
        >
          {slides.map((sl, idx) => (
            <View key={sl.type + '-' + sl.uri + '-' + idx} style={{ width: boxW, height }}>
              {sl.type === 'video' && WebView ? (
                idx === safeIdx ? (
                  <WebView
                    originWhitelist={['*']}
                    source={{ html: buildInlineVideoHtml(sl.uri, sl.poster, false) }}
                    style={{ flex: 1, backgroundColor: '#F3F4F6' }}
                    allowsInlineMediaPlayback={true}
                    mediaPlaybackRequiresUserAction={false}
                    androidLayerType="hardware"
                    scrollEnabled={false}
                    bounces={false}
                  />
                ) : (
                  <TouchableOpacity activeOpacity={0.9} style={{ flex: 1 }} onPress={() => jumpToSlide(idx)}>
                    <Image source={{ uri: sl.poster || thumb }} style={st.full} contentFit="cover" />
                    <View style={st.centerPlayCircle}>
                      <Ionicons name="play" size={26} color="#FFFFFF" />
                    </View>
                  </TouchableOpacity>
                )
              ) : (
                <TouchableOpacity
                  activeOpacity={0.92}
                  style={{ flex: 1, backgroundColor: sl.isSwatchCard ? '#FFFFFF' : '#F3F4F6' }}
                  onPress={() => onPressZoom?.(sl.uri)}
                >
                  <Image
                    source={{ uri: sl.uri }}
                    placeholder={{ uri: toFastThumbUrl(sl.uri) }}
                    placeholderContentFit={sl.isSwatchCard ? 'contain' : 'cover'}
                    cachePolicy="memory-disk"
                    style={st.full}
                    contentFit={sl.isSwatchCard ? 'contain' : 'cover'}
                    transition={120}
                  />
                </TouchableOpacity>
              )}
            </View>
          ))}
        </ScrollView>

        {slides.length > 1 && (
          <View style={st.pageCountPill} pointerEvents="none">
            <Text style={st.pageCountTxt}>
              {safeIdx + 1} / {slides.length}
              {activeSlide.type === 'video' ? ' · 15s VIDEO' : activeSlide.isSwatchCard ? ' · COLOR' : ''}
            </Text>
          </View>
        )}

        {videoSlideIdx !== -1 && activeSlide.type !== 'video' && (
          <TouchableOpacity style={st.videoJumpPill} onPress={() => jumpToSlide(videoSlideIdx)}>
            <Ionicons name="play" size={11} color="#FFFFFF" />
            <Text style={st.videoJumpTxt}>15초 모션 영상</Text>
          </TouchableOpacity>
        )}

        {activeSlide.type === 'image' && onPressZoom && (
          <TouchableOpacity style={st.zoomTagPill} onPress={() => onPressZoom(activeSlide.uri)}>
            <Ionicons name="expand-outline" size={12} color="#FFFFFF" />
            <Text style={st.zoomTagTxt}>{activeSlide.isSwatchCard ? '컬러카드 확대' : '핀치 확대'}</Text>
          </TouchableOpacity>
        )}
      </View>

      {slides.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.stripRow}>
          {slides.map((sl, idx) => {
            const on = idx === safeIdx;
            return (
              <TouchableOpacity
                key={'strip-' + idx}
                activeOpacity={0.85}
                style={[st.thumbBox, on && st.thumbBoxOn]}
                onPress={() => jumpToSlide(idx)}
              >
                <Image
                  source={{ uri: toFastThumbUrl(sl.type === 'video' ? sl.poster || thumb : sl.uri) }}
                  cachePolicy="memory-disk"
                  style={st.full}
                  contentFit="cover"
                />
                {sl.type === 'video' && (
                  <View style={st.videoOverlayIcon}>
                    <Ionicons name="play" size={14} color="#FFFFFF" />
                  </View>
                )}
                {sl.isSwatchCard && (
                  <View style={st.swatchCornerBadge}>
                    <Text style={st.swatchCornerTxt}>COLOR</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

export function MediaQuickSliderModal({
  visible,
  item,
  onClose,
  onOpenDetail,
  onAddSwatch,
  inCart = false,
}) {
  const enriched = useEnrichedFabricMedia(visible ? item : null);
  const slides = useMemo(
    () => buildMediaSlides(enriched.thumb, enriched.detailImages, enriched.videoUrl),
    [enriched.thumb, enriched.detailImages, enriched.videoUrl]
  );

  const [idx, setIdx] = useState(0);
  const sliderRef = useRef(null);

  useEffect(() => {
    if (visible) setIdx(0);
  }, [visible, item?.article, item?.articleNumber]);

  if (!visible || !item) return null;

  const orderOnly = isOrderOnlyProduct(item, enriched.category);
  const safeIdx = Math.min(idx, Math.max(0, slides.length - 1));
  const baseArt = cleanObjArticle(item.articleNumber || item.article || '');
  const titleCode = item.articleNumber && item.colorCode ? `${baseArt} · ${item.colorCode}` : baseArt;
  const supName = item.supplier || item.brand || (orderOnly ? 'MUKU' : 'OBJECT.TEX');
  const catLabel = enriched.subCategory || CATEGORY_LABELS[enriched.category] || 'FABRIC';
  const priceSummary = orderOnly
    ? formatOptionPriceRange(enriched.price, enriched.optionsJson, 'PCS')
    : enriched.price > 0
    ? `₩${Number(enriched.price).toLocaleString()} / M`
    : '';

  const jumpModalSlide = (next) => {
    Haptics.selectionAsync();
    setIdx(next);
    sliderRef.current?.scrollTo({ x: next * SCREEN_W, animated: true });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={st.modalDarkBg}>
        <SafeAreaView style={{ flex: 1 }}>
          <View style={st.quickModalTop}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={st.catDarkPill}>
                  <Text style={st.catDarkPillTxt}>{catLabel}</Text>
                </View>
                <Text numberOfLines={1} style={{ color: '#9CA3AF', fontSize: 12, fontWeight: '700' }}>
                  {supName}
                </Text>
              </View>
              <Text numberOfLines={1} style={st.quickModalCode}>{titleCode}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={st.closeCircleBtn}>
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={{ flex: 1, justifyContent: 'center' }}>
            {slides.length === 0 ? (
              <View style={{ alignItems: 'center', padding: 30 }}>
                <ActivityIndicator color="#FFFFFF" />
                <Text style={{ color: '#9CA3AF', fontSize: 13, marginTop: 10 }}>
                  미디어 정보를 불러오는 중입니다...
                </Text>
              </View>
            ) : (
              <ScrollView
                ref={sliderRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(e) => {
                  const next = Math.round(e.nativeEvent.contentOffset.x / SCREEN_W);
                  setIdx(Math.max(0, Math.min(slides.length - 1, next)));
                }}
              >
                {slides.map((sl, sIdx) => (
                  <View key={'qm-' + sIdx} style={{ width: SCREEN_W, justifyContent: 'center', alignItems: 'center' }}>
                    {sl.type === 'video' && WebView ? (
                      <View style={{ width: SCREEN_W, height: SCREEN_W * 1.05, backgroundColor: '#0B0F19' }}>
                        {sIdx === safeIdx ? (
                          <WebView
                            originWhitelist={['*']}
                            source={{ html: buildInlineVideoHtml(sl.uri, sl.poster, true) }}
                            style={{ flex: 1, backgroundColor: '#0B0F19' }}
                            allowsInlineMediaPlayback={true}
                            mediaPlaybackRequiresUserAction={false}
                            androidLayerType="hardware"
                            scrollEnabled={false}
                          />
                        ) : (
                          <Image source={{ uri: sl.poster }} style={st.full} contentFit="contain" />
                        )}
                      </View>
                    ) : (
                      <ScrollView
                        style={{ width: SCREEN_W }}
                        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center' }}
                        maximumZoomScale={3.5}
                        minimumZoomScale={1}
                        centerContent
                      >
                        <Image
                          source={{ uri: sl.uri }}
                          style={{ width: SCREEN_W, height: SCREEN_W * 1.05 }}
                          contentFit="contain"
                          transition={180}
                        />
                      </ScrollView>
                    )}
                  </View>
                ))}
              </ScrollView>
            )}
          </View>

          {slides.length > 1 && (
            <View style={{ alignItems: 'center', paddingVertical: 10 }}>
              <Text style={{ color: '#9CA3AF', fontSize: 11, fontWeight: '700', marginBottom: 8 }}>
                {safeIdx + 1} / {slides.length} · 좌우로 밀어서 비교 (두 손가락 확대)
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
                {slides.map((sl, sIdx) => {
                  const active = sIdx === safeIdx;
                  return (
                    <TouchableOpacity
                      key={'qstrip-' + sIdx}
                      onPress={() => jumpModalSlide(sIdx)}
                      style={[st.darkThumbBox, active && st.darkThumbBoxOn]}
                    >
                      <Image
                        source={{ uri: sl.type === 'video' ? sl.poster || enriched.thumb : sl.uri }}
                        style={st.full}
                        contentFit="cover"
                      />
                      {sl.type === 'video' && (
                        <View style={st.videoOverlayIcon}>
                          <Ionicons name="play" size={14} color="#FFFFFF" />
                        </View>
                      )}
                      {sl.isSwatchCard && (
                        <View style={st.swatchCornerBadge}>
                          <Text style={st.swatchCornerTxt}>COLOR</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}

          <View style={st.quickModalBottom}>
            <Text numberOfLines={1} style={{ color: '#D1D5DB', fontSize: 12, marginBottom: 10 }}>
              {[
                enriched.comp,
                enriched.sizeSpec || enriched.weight,
                !orderOnly && enriched.width
                  ? String(enriched.width).includes('폭')
                    ? enriched.width
                    : `폭 ${enriched.width}`
                  : '',
                priceSummary,
              ]
                .filter(Boolean)
                .join(' · ') || (orderOnly ? '옵션 · 사이즈별 가격 선택 후 주문 가능' : '상세 스펙 확인 가능')}
            </Text>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              {/* 단추·악세사리(orderOnly)일 때는 스와치 담기 버튼을 아예 렌더링하지 않음 */}
              {!orderOnly && onAddSwatch && (
                <TouchableOpacity
                  style={[st.quickModalSubBtn, inCart && { backgroundColor: '#374151' }]}
                  onPress={() => onAddSwatch(item)}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>
                    {inCart ? '스와치 담김 ✓' : '+ 스와치 담기'}
                  </Text>
                </TouchableOpacity>
              )}
              {onOpenDetail && (
                <TouchableOpacity
                  style={st.quickModalPrimaryBtn}
                  onPress={() => {
                    const target = item;
                    onClose?.();
                    setTimeout(() => onOpenDetail(target), 160);
                  }}
                >
                  <Text style={{ color: '#111827', fontSize: 13.5, fontWeight: '800' }}>
                    {orderOnly ? '옵션 · 사이즈별 가격 선택 및 주문 ›' : '상세 스펙 · 수량 선택 ›'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  full: { width: '100%', height: '100%' },
  wrap: { marginTop: 12 },
  viewerBox: {
    width: '100%',
    borderRadius: 13,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  centerPlayCircle: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -24,
    marginTop: -24,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(17,24,39,0.68)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pageCountPill: {
    position: 'absolute',
    left: 9,
    bottom: 9,
    backgroundColor: 'rgba(17,24,39,0.68)',
    paddingHorizontal: 8.5,
    paddingVertical: 4,
    borderRadius: 10,
  },
  pageCountTxt: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '700' },
  videoJumpPill: {
    position: 'absolute',
    top: 9,
    right: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(234,88,12,0.94)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  videoJumpTxt: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  zoomTagPill: {
    position: 'absolute',
    right: 9,
    bottom: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(17,24,39,0.68)',
    paddingHorizontal: 8.5,
    paddingVertical: 4,
    borderRadius: 7,
  },
  zoomTagTxt: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '700' },
  stripRow: { gap: 7, marginTop: 8, paddingHorizontal: 1 },
  thumbBox: {
    width: 50,
    height: 50,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
  },
  thumbBoxOn: { borderColor: '#111827', borderWidth: 2 },
  videoOverlayIcon: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(17,24,39,0.42)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  swatchCornerBadge: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(17,24,39,0.68)',
    paddingVertical: 1,
    alignItems: 'center',
  },
  swatchCornerTxt: { color: '#FFFFFF', fontSize: 7.5, fontWeight: '800', letterSpacing: 0.4 },

  modalDarkBg: { flex: 1, backgroundColor: 'rgba(11,15,25,0.96)' },
  quickModalTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  catDarkPill: {
    backgroundColor: '#EA580C',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  catDarkPillTxt: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800', letterSpacing: 0.5 },
  quickModalCode: { color: '#FFFFFF', fontSize: 19, fontWeight: '800', marginTop: 3 },
  closeCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.14)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  darkThumbBox: {
    width: 50,
    height: 50,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  darkThumbBoxOn: { borderColor: '#EA580C', borderWidth: 2 },
  quickModalBottom: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.1)',
  },
  quickModalSubBtn: {
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.16)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  quickModalPrimaryBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
});