import React, { useState, useEffect, useContext, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Alert,
  ScrollView,
  Animated,
  Dimensions,
  StyleSheet,
  ActivityIndicator,
  TextInput,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
} from 'react-native';
import * as ExpoCameraModule from 'expo-camera';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import BarcodeScanning from '@react-native-ml-kit/barcode-scanning';

import { AppContext } from '../contexts/AppContext';
import { globalStyles as styles } from '../theme';
import FallbackThumbnail from '../components/FallbackThumbnail';
import ScanArchiveModal from '../components/ScanArchiveModal';
import UnregisteredFabricModal, { promptLabelPhotoPicker } from '../components/UnregisteredFabricModal';
import QrVisionEngine from '../components/QrVisionEngine';
import SmartZoomView from '../components/SmartZoomView';
import { MediaQuickSliderModal } from '../components/FabricMediaGallery';
import { lookupSpotRollForScanner } from '../components/DeadstockVaultSection';
import { fetchThumbnailFromURL } from '../utils';
import { supabase } from '../../supabase';
import { recordFabricScan } from '../utils/scanTracker';
import * as __R from '../utils/responsive';
import { cleanObjArticle } from '../utils/cleanArticle';

let SafeFS = null;
try {
  SafeFS = require('expo-file-system/legacy');
} catch (e) {}
if (!SafeFS || !SafeFS.readAsStringAsync) {
  try {
    SafeFS = require('expo-file-system');
  } catch (e) {
    SafeFS = null;
  }
}

const { height } = Dimensions.get('window');

const BUTTON_MM_OPTIONS = ['11.5mm', '12.5mm', '15mm', '18mm', '20mm', '23mm', '25mm'];

const isButtonProduct = (prod) => {
  const cat = String(prod?.item_category || '').toLowerCase();
  const art = String(prod?.article || '').trim().toUpperCase();
  return cat === 'button' || /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(art);
};

const isTrimProduct = (prod) => {
  const cat = String(prod?.item_category || '').toLowerCase();
  return isButtonProduct(prod) || cat === 'accessory';
};

const isSwatchQR = (format, rawText) => {
  const txt = String(rawText || '').trim();
  if (!txt) return false;
  if (format === 256 || format === 16 || format === 4096) return true;
  if (typeof format === 'string') {
    const f = format.toLowerCase();
    if (f.includes('qr') || f.includes('matrix') || f.includes('256')) return true;
  }
  if (
    txt.includes('object-tex') ||
    txt.includes('|') ||
    txt.startsWith('http') ||
    /OBJ\d{2,4}/i.test(txt) ||
    /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(txt)
  ) {
    return true;
  }
  return false;
};

const parseQR = (raw) => {
  const s = String(raw || '').trim();
  const pricePart = s.includes('|') ? (s.split('|')[3] || '').trim() : '';
  let url = s.startsWith('http') ? s : '';
  let art = s.includes('|') ? s.split('|')[2] || s : s;
  const clean = art.split('?')[0].split('#')[0].replace(/\/$/, '').trim();
  const extractedCode = decodeURIComponent(clean.split('/').pop() || clean).trim().toUpperCase();
  const numPrice = Number(pricePart.replace(/[^0-9]/g, ''));
  if (!url && extractedCode) {
    const sec = /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(extractedCode) ? 'button' : 'fabric';
    url = `https://object-tex.com/shop/${sec}/code/${encodeURIComponent(extractedCode)}`;
  }
  return { extractedCode, url, numPrice };
};

const scanNativeAppleVision = async (uri) => {
  try {
    const fn = ExpoCameraModule.scanFromURLAsync || ExpoCameraModule.Camera?.scanFromURLAsync;
    if (typeof fn === 'function') {
      const res = await fn(uri, ['qr']);
      return Array.isArray(res) ? res : [];
    }
  } catch (e) {}
  return [];
};

const readSingleAssetAsDataUrl = async (uri) => {
  if (!uri) return null;
  if (SafeFS?.readAsStringAsync) {
    try {
      const b64 = await SafeFS.readAsStringAsync(uri, { encoding: 'base64' });
      if (b64) return `data:image/jpeg;base64,${b64}`;
    } catch (e) {}
  }
  try {
    const res = await fetch(uri);
    const blob = await res.blob();
    const raw = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const idx = raw.indexOf(',');
    if (idx > -1) return `data:image/jpeg;base64,${raw.slice(idx + 1)}`;
  } catch (e) {}
  return null;
};

// 카탈로그 DB(고화질·15초 영상 우선) -> 쇼룸 스팟 아카이브(OBJ 롤) -> 웹 썸네일 순 통합 조회
async function resolveProductOrSpot(rawCode, fallbackUrl = '', preloaded = null) {
  const cleanCode = cleanObjArticle(rawCode || '').toUpperCase();
  let prod = preloaded || null;

  if (!prod && cleanCode) {
    const { data } = await supabase
      .from('products')
      .select('*')
      .ilike('article', cleanCode)
      .order('video_url', { ascending: false, nullsFirst: false })
      .order('thumb', { ascending: false, nullsFirst: false })
      .limit(1);
    prod = data?.[0] || null;
  }

  if (!prod && cleanCode) {
    prod = await lookupSpotRollForScanner(cleanCode);
  }

  const article = cleanObjArticle(prod?.article || cleanCode);
  const trim = isTrimProduct(prod || { article });
  const isBtn = isButtonProduct(prod || { article });
  const sec = isBtn ? 'button' : prod?.item_category === 'accessory' ? 'accessory' : 'fabric';
  const url =
    prod?.web_url ||
    fallbackUrl ||
    `https://object-tex.com/shop/${sec}/code/${encodeURIComponent(article)}`;
  const thumb = prod?.thumb || (await fetchThumbnailFromURL(url));

  return { prod, article, url, thumb, trim, isBtn };
}

export default function ScanScreen({ navigation }) {
  const [permission, requestPermission] = useCameraPermissions();
  const {
    cart = [],
    updateCart,
    folders = ['기본 보관함'],
    checkDuplicateArticle,
    scanBatches = [],
    saveScanBatch,
    toggleFavorite,
    isFavorite,
    addRecentProduct,
    translateComp,
  } = useContext(AppContext);

  const cameraRef = useRef(null);
  const visionRef = useRef(null);
  const slideAnim = useRef(new Animated.Value(height)).current;
  const liveSeenRef = useRef(new Set());

  const [scanMode, setScanMode] = useState('single');
  const [zoomPreset, setZoomPreset] = useState('1x');
  const [torchOn, setTorchOn] = useState(false);

  const camZoom =
    zoomPreset === '2x'
      ? Platform.OS === 'ios'
        ? 0.16
        : 0.4
      : zoomPreset === '1.5x'
      ? Platform.OS === 'ios'
        ? 0.07
        : 0.2
      : 0;

  const [scannedData, setScannedData] = useState(null);
  const [sliderTarget, setSliderTarget] = useState(null);
  const [isScanning, setIsScanning] = useState(true);
  const [selectedProject, setSelectedProject] = useState('기본 보관함');
  const [prevOrderDate, setPrevOrderDate] = useState(null);
  const [singleOrderType, setSingleOrderType] = useState('스와치');
  const [singleYards, setSingleYards] = useState(1);
  const [selectedBtnMm, setSelectedBtnMm] = useState('18mm');
  const [singleMemo, setSingleMemo] = useState('');
  const [kbHeight, setKbHeight] = useState(0);

  useEffect(() => {
    const sEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const sub1 = Keyboard.addListener(sEv, (e) =>
      setKbHeight(Math.max(0, (e.endCoordinates?.height || 0) - (Platform.OS === 'ios' ? 75 : 0)))
    );
    const sub2 = Keyboard.addListener(hEv, () => setKbHeight(0));
    return () => {
      sub1.remove();
      sub2.remove();
    };
  }, []);

  const [continuousQueue, setContinuousQueue] = useState([]);
  const [capturedPhotos, setCapturedPhotos] = useState([]);
  const [isTakingPhoto, setIsTakingPhoto] = useState(false);

  const [batchProgress, setBatchProgress] = useState({
    visible: false,
    current: 0,
    total: 0,
    found: 0,
    stage: '',
  });

  const [currentBatchId, setCurrentBatchId] = useState(null);
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [photoResults, setPhotoResults] = useState([]);
  const [resultTab, setResultTab] = useState('ALL');
  const [selectedKeys, setSelectedKeys] = useState(new Set());

  const [inlineInputPhotoId, setInlineInputPhotoId] = useState(null);
  const [zoomTargetPhotoId, setZoomTargetPhotoId] = useState(null);

  const [manualQuery, setManualQuery] = useState('');
  const [manualResults, setManualResults] = useState([]);
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  const [unregOpen, setUnregOpen] = useState(false);
  const [unregCodeSeed, setUnregCodeSeed] = useState('');
  const [quickCodeOpen, setQuickCodeOpen] = useState(false);
  const [quickCodeText, setQuickCodeText] = useState('');
  const [quickCodeList, setQuickCodeList] = useState([]);
  const [scanToast, setScanToast] = useState('');

  const showToast = (msg, ms = 1700) => {
    setScanToast(msg);
    setTimeout(() => setScanToast((cur) => (cur === msg ? '' : cur)), ms);
  };

  useEffect(() => {
    if (!quickCodeOpen || !quickCodeText.trim()) {
      setQuickCodeList([]);
      return;
    }
    const tm = setTimeout(async () => {
      const q = quickCodeText.trim();
      const { data } = await supabase
        .from('products')
        .select('*')
        .ilike('article', `%${q}%`)
        .order('thumb', { ascending: false, nullsFirst: false })
        .limit(8);
      setQuickCodeList(data || []);
    }, 180);
    return () => clearTimeout(tm);
  }, [quickCodeText, quickCodeOpen]);

  const buildScannedSheetPayload = ({ prod, article, url, thumb, trim, isBtn, fallbackPrice = 0, isBarcode = false }) => {
    const unit = trim ? 'PCS' : prod?.unit || 'M';
    const priceNum = Number(prod?.price || fallbackPrice || 0);
    return {
      ...(prod || {}),
      article,
      item_category: prod?.item_category || (isBtn ? 'button' : 'fabric'),
      sub_category: prod?.sub_category || '',
      brand: isBarcode ? 'REGARDS' : prod?.brand || '',
      supplier: isBarcode
        ? 'REGARDS'
        : prod
        ? prod.supplier || prod.brand || (isBtn ? 'MUKU' : 'OBJECT')
        : '미등록 신규',
      isUnregistered: !prod && !isBarcode,
      thumb,
      detail_images: prod?.detail_images || (thumb ? [thumb] : []),
      video_url: prod?.video_url || '',
      url,
      priceNum,
      priceStr:
        priceNum > 0
          ? `${prod?.currency || 'KRW'} ${priceNum.toLocaleString()} / ${unit}`
          : trim
          ? '단가 문의 (주문전용)'
          : '단가 문의 (무료 스와치 가능)',
      comp: prod
        ? prod.comp || prod.sub_category || '-'
        : '매니저 확인 예정 (DB 미등록)',
      weight: prod?.weight || '-',
      width: prod?.size_spec || prod?.width || '-',
      unit,
      currency: prod?.currency || 'KRW',
      isBarcode,
      _isTrim: trim,
      _isBtn: isBtn,
      _isSpotArchive: Boolean(prod?._isSpotArchive),
    };
  };

  const openQuickArticleSheet = async (prodOrCode) => {
    const isObj = typeof prodOrCode === 'object' && prodOrCode !== null;
    const code = isObj ? prodOrCode.article : String(prodOrCode || '').trim().toUpperCase();
    if (!code) return;
    Keyboard.dismiss();
    setQuickCodeOpen(false);
    setQuickCodeText('');
    setQuickCodeList([]);
    setIsScanning(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    const resolved = await resolveProductOrSpot(code, '', isObj ? prodOrCode : null);
    recordFabricScan(resolved.article, 'manual_code');
    if (resolved.prod) addRecentProduct?.(resolved.prod);

    setPrevOrderDate(!resolved.trim && checkDuplicateArticle ? checkDuplicateArticle(resolved.article) : null);
    setSingleOrderType(resolved.trim ? '주문' : '스와치');
    setSingleYards(resolved.isBtn ? 30 : 1);
    setSelectedBtnMm(resolved.prod?.size_spec || '18mm');

    setScannedData(buildScannedSheetPayload(resolved));
    Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true }).start();
  };

  const closeSheet = () => {
    Animated.timing(slideAnim, { toValue: height, duration: 220, useNativeDriver: true }).start(() => {
      setScannedData(null);
      setPrevOrderDate(null);
      setSingleOrderType('스와치');
      setSingleYards(1);
      setSelectedBtnMm('18mm');
      setSingleMemo('');
      setIsScanning(true);
    });
  };

  useEffect(
    () =>
      navigation.addListener('blur', () => {
        closeSheet();
        setTorchOn(false);
      }),
    [navigation]
  );

  const activeInputPhotoId = zoomTargetPhotoId || inlineInputPhotoId;

  useEffect(() => {
    if (!activeInputPhotoId || !manualQuery.trim()) {
      setManualResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      const { data } = await supabase
        .from('products')
        .select('*')
        .ilike('article', `%${manualQuery.trim()}%`)
        .order('thumb', { ascending: false, nullsFirst: false })
        .limit(8);
      setManualResults(data || []);
    }, 180);
    return () => clearTimeout(timer);
  }, [manualQuery, activeInputPhotoId]);

  if (!permission) return <View />;
  if (!permission.granted) {
    return (
      <View style={styles.center}>
        <TouchableOpacity style={styles.btnLarge} onPress={requestPermission}>
          <Text style={styles.btnLargeText}>카메라 권한 허용</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const syncArchive = (batchId, list) => {
    if (!batchId || !saveScanBatch) return;
    saveScanBatch({
      batchId,
      createdAt: new Date().toISOString(),
      project: selectedProject,
      totalDetected: list.reduce((s, p) => s + p.items.length, 0),
      missingCount: list.filter((p) => p.items.length === 0).length,
      photos: list.map((p) => ({
        photoId: p.photoId,
        indexLabel: p.indexLabel,
        uri: p.uri,
        items: p.items,
      })),
    });
  };

  const enrichSingleRawItem = async (raw, sourceTag = 'photo_batch') => {
    const resolved = await resolveProductOrSpot(raw.extractedCode, raw.url, raw.preloaded || null);
    const { prod, article, url, thumb, trim, isBtn } = resolved;
    recordFabricScan(article, sourceTag);
    const unit = trim ? 'PCS' : prod?.unit || 'M';
    const priceNum = Number(prod?.price || raw.numPrice || 0);

    return {
      ...(prod || {}),
      reviewKey: raw.reviewKey || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${article}`,
      article,
      item_category: prod?.item_category || (isBtn ? 'button' : 'fabric'),
      sub_category: prod?.sub_category || '',
      brand: prod?.brand || '',
      supplier: prod?.supplier || prod?.brand || (isBtn ? 'MUKU' : 'OBJECT'),
      url,
      thumb,
      detail_images: prod?.detail_images || (thumb ? [thumb] : []),
      video_url: prod?.video_url || '',
      priceNum,
      priceStr:
        priceNum > 0
          ? `${prod?.currency || 'KRW'} ${priceNum.toLocaleString()} / ${unit}`
          : '-',
      comp: prod?.comp || prod?.sub_category || '-',
      weight: prod?.weight || '-',
      width: prod?.size_spec || prod?.width || '-',
      unit,
      currency: prod?.currency || 'KRW',
      _isTrim: trim,
      _isBtn: isBtn,
      _isSpotArchive: Boolean(prod?._isSpotArchive),
      alreadyInCart: cart.some((c) => c.article === article),
      prevOrderDate: !trim && checkDuplicateArticle ? checkDuplicateArticle(article) : null,
      loading: false,
    };
  };

  const enrichItems = async (rawList) =>
    Promise.all(
      rawList.map((raw) =>
        raw.loading === false && raw.article ? Promise.resolve(raw) : enrichSingleRawItem(raw, 'photo_batch')
      )
    );

  const collectHits = (arr, foundMap) => {
    if (!Array.isArray(arr)) return;
    for (const b of arr) {
      const txt = String(b?.data || b?.value || b?.rawValue || b?.raw || '').trim();
      const fmt = b?.type ?? b?.format;
      if (!isSwatchQR(fmt, txt)) continue;
      const parsed = parseQR(txt);
      if (parsed.extractedCode && !foundMap.has(parsed.extractedCode)) {
        foundMap.set(parsed.extractedCode, parsed);
      }
    }
  };

  const scanCroppedTilesNatively = async (mlTiles, foundMap, wideMode) => {
    if (!mlTiles?.length || !SafeFS?.writeAsStringAsync || !SafeFS?.cacheDirectory) return;
    for (let i = 0; i < mlTiles.length; i++) {
      if (!wideMode && foundMap.size > 0 && i >= 5) break;
      const b64 = mlTiles[i].split(',')[1];
      if (!b64) continue;
      const tmp = `${SafeFS.cacheDirectory}ot_crop_${Date.now()}_${i}.jpg`;
      try {
        await SafeFS.writeAsStringAsync(tmp, b64, { encoding: 'base64' });
        const [vHits, mHits] = await Promise.all([
          scanNativeAppleVision(tmp),
          BarcodeScanning.scan(tmp).catch(() => []),
        ]);
        collectHits(vHits, foundMap);
        collectHits(mHits, foundMap);
      } catch (e) {
      } finally {
        SafeFS.deleteAsync?.(tmp, { idempotent: true }).catch(() => {});
      }
    }
  };

  const scanOnePhotoDeep = async (uri, forceRescue = false, isWide = false) => {
    const foundMap = new Map();
    const [vFull, mFull] = await Promise.all([
      scanNativeAppleVision(uri),
      BarcodeScanning.scan(uri).catch(() => []),
    ]);
    collectHits(vFull, foundMap);
    collectHits(mFull, foundMap);

    if (foundMap.size === 0 || isWide || forceRescue || foundMap.size >= 2) {
      const dataUrl = await readSingleAssetAsDataUrl(uri);
      if (dataUrl && visionRef.current) {
        const out = await visionRef.current.scanDataUrl(dataUrl, {
          wide: isWide || foundMap.size >= 2,
          rescue: foundMap.size === 0 || forceRescue,
        });
        for (const val of out.values || []) {
          const parsed = parseQR(val);
          if (parsed.extractedCode && !foundMap.has(parsed.extractedCode)) {
            foundMap.set(parsed.extractedCode, parsed);
          }
        }
        if ((foundMap.size === 0 || isWide || forceRescue) && out.mlTiles?.length) {
          await scanCroppedTilesNatively(out.mlTiles, foundMap, isWide);
        }
      }
    }

    return Array.from(foundMap.values());
  };

  const runBatchAnalysis = async (assets) => {
    if (!assets?.length) return;
    const batchId = `BATCH-${Date.now()}`;
    setCurrentBatchId(batchId);
    setBatchProgress({
      visible: true,
      current: 1,
      total: assets.length,
      found: 0,
      stage: '3200px 초정밀 스캔 준비 중...',
    });

    const isWide = assets.length <= 4;
    const results = [];
    let accFound = 0;

    for (let i = 0; i < assets.length; i++) {
      setBatchProgress({
        visible: true,
        current: i + 1,
        total: assets.length,
        found: accFound,
        stage: `사진 ${i + 1} / ${assets.length}장 정밀 판독 중...`,
      });

      const rawItems = await scanOnePhotoDeep(assets[i].uri, false, isWide);
      accFound += rawItems.length;
      const items = await enrichItems(rawItems);

      results.push({
        photoId: `p-${Date.now()}-${i}`,
        indexLabel: i + 1,
        uri: assets[i].uri,
        items,
        rescanning: false,
      });
    }

    setBatchProgress((p) => ({ ...p, visible: false }));

    const seen = new Set();
    const initKeys = new Set();
    results.forEach((p) =>
      p.items.forEach((it) => {
        if (!seen.has(it.article)) {
          seen.add(it.article);
          if (!it.alreadyInCart) initKeys.add(it.reviewKey);
        }
      })
    );

    const sortedResults = [...results].sort(
      (a, b) => (a.items.length === 0 ? -1 : 1) - (b.items.length === 0 ? -1 : 1)
    );
    setPhotoResults(sortedResults);
    setSelectedKeys(initKeys);
    setResultTab('ALL');
    setInlineInputPhotoId(null);
    setZoomTargetPhotoId(null);
    setIsReviewOpen(true);
    syncArchive(batchId, results);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const pickImagesAndScan = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 0,
      quality: 0.85,
      base64: false,
      exif: false,
    });
    if (!res.canceled && res.assets?.length) {
      runBatchAnalysis(res.assets);
    }
  };

  const takeWidePhoto = async () => {
    if (!cameraRef.current || isTakingPhoto) return;
    setIsTakingPhoto(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.92 });
      if (photo?.uri) setCapturedPhotos((prev) => [...prev, photo]);
    } finally {
      setIsTakingPhoto(false);
    }
  };

  const handleRescueRescan = async (photoId) => {
    const target = photoResults.find((p) => p.photoId === photoId);
    if (!target?.uri || target.rescanning) return;

    setPhotoResults((prev) => prev.map((p) => (p.photoId === photoId ? { ...p, rescanning: true } : p)));
    const rawItems = await scanOnePhotoDeep(target.uri, true, true);
    const exist = new Set(target.items.map((x) => x.article.toUpperCase()));
    const newRaws = rawItems.filter((r) => !exist.has(r.extractedCode.toUpperCase()));

    if (newRaws.length > 0) {
      const added = await enrichItems(newRaws);
      setPhotoResults((prev) => {
        const next = prev.map((p) =>
          p.photoId === photoId ? { ...p, items: [...p.items, ...added], rescanning: false } : p
        );
        syncArchive(currentBatchId, next);
        return next;
      });
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        added.forEach((a) => !a.alreadyInCart && next.add(a.reviewKey));
        return next;
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('추가 인식 성공', `${added.length}개의 QR을 새로 찾았습니다.`);
    } else {
      setPhotoResults((prev) => prev.map((p) => (p.photoId === photoId ? { ...p, rescanning: false } : p)));
      setInlineInputPhotoId(photoId);
      Alert.alert(
        '자동 인식 불가',
        'QR 일부가 가려졌거나 흐립니다. 사진을 눌러 확대한 뒤 아래 입력칸에 품번을 바로 적어주세요.'
      );
    }
  };

  const addManualArticleToPhoto = async (photoId, prodOrCode) => {
    const isObj = typeof prodOrCode === 'object' && prodOrCode !== null;
    const code = isObj ? prodOrCode.article : String(prodOrCode || '').trim().toUpperCase();
    if (!code || !photoId) return;

    const enriched = await enrichSingleRawItem(
      { extractedCode: code, numPrice: isObj ? prodOrCode.price : 0, preloaded: isObj ? prodOrCode : null },
      'manual_photo_fix'
    );

    setPhotoResults((prev) => {
      const next = prev.map((p) => {
        if (p.photoId !== photoId) return p;
        if (p.items.some((it) => it.article === enriched.article)) return p;
        return { ...p, items: [...p.items, enriched] };
      });
      syncArchive(currentBatchId, next);
      return next;
    });

    setSelectedKeys((prev) => new Set(prev).add(enriched.reviewKey));
    setManualQuery('');
    setManualResults([]);
    setInlineInputPhotoId(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  // 실시간 카메라 스캔 (단일 모드 + 비주얼 연속 스캔 트레이 모드)
  const handleLiveScan = async (result) => {
    if (scanMode === 'capture' || isReviewOpen || batchProgress.visible) return;

    if (scanMode === 'continuous') {
      if (!isSwatchQR(result.type, result.data)) return;
      const parsed = parseQR(result.data);
      if (!parsed.extractedCode || liveSeenRef.current.has(parsed.extractedCode)) return;
      liveSeenRef.current.add(parsed.extractedCode);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

      const reviewKey = `cont-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${parsed.extractedCode}`;
      const placeholder = {
        ...parsed,
        reviewKey,
        article: parsed.extractedCode,
        comp: '스펙 조회 중...',
        loading: true,
      };
      setContinuousQueue((prev) => [placeholder, ...prev]);
      showToast(`✓ ${parsed.extractedCode} 스캔 완료`);

      // 백그라운드 즉시 실물 썸네일·단추여부·스팟재고 매칭
      enrichSingleRawItem({ ...parsed, reviewKey }, 'qr_continuous')
        .then((enriched) => {
          setContinuousQueue((prev) =>
            prev.map((q) => (q.reviewKey === reviewKey ? enriched : q))
          );
        })
        .catch(() => {});
      return;
    }

    if (!isScanning) return;
    setIsScanning(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const isQRType =
      result.type === 'qr' || result.type === 256 || String(result.type).toLowerCase().includes('qr');
    const isBarcode = !isQRType;
    const { extractedCode, url, numPrice } = parseQR(result.data);
    const preIsBtn = /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(extractedCode);

    setPrevOrderDate(!preIsBtn && checkDuplicateArticle ? checkDuplicateArticle(extractedCode) : null);
    setSingleOrderType(preIsBtn ? '주문' : '스와치');
    setSingleYards(preIsBtn ? 30 : 1);
    setSelectedBtnMm('18mm');

    setScannedData({
      article: extractedCode,
      priceNum: numPrice,
      priceStr: '조회 중...',
      url,
      thumb: null,
      comp: '조회 중...',
      weight: '-',
      width: '-',
      unit: preIsBtn ? 'PCS' : 'M',
      currency: 'KRW',
      isBarcode,
      _isTrim: preIsBtn,
      _isBtn: preIsBtn,
    });
    Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true }).start();

    const resolved = await resolveProductOrSpot(extractedCode, url, null);
    recordFabricScan(resolved.article, 'qr_single');
    if (resolved.prod) addRecentProduct?.(resolved.prod);

    if (resolved.trim) {
      setPrevOrderDate(null);
      setSingleOrderType('주문');
      setSingleYards(resolved.isBtn ? 30 : 1);
      if (resolved.prod?.size_spec) setSelectedBtnMm(resolved.prod.size_spec);
    }

    setScannedData((prev) =>
      !prev
        ? null
        : buildScannedSheetPayload({
            ...resolved,
            fallbackPrice: prev.priceNum,
            isBarcode,
          })
    );
  };

  const removeContinuousItem = (item) => {
    Haptics.selectionAsync();
    const rawCode = String(item.extractedCode || item.article || '').toUpperCase();
    liveSeenRef.current.delete(rawCode);
    liveSeenRef.current.delete(String(item.article || '').toUpperCase());
    setContinuousQueue((prev) => prev.filter((q) => q.reviewKey !== item.reviewKey));
  };

  // 품목 성격(원단=스와치 vs 단추·악세사리=본주문 PCS)에 맞춰 장바구니 객체 생성
  const formatScannedForCart = (it, extraMeta = {}) => {
    const trim = Boolean(it._isTrim || isTrimProduct(it));
    const isBtn = Boolean(it._isBtn || isButtonProduct(it));
    return {
      ...it,
      ...extraMeta,
      cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      project: selectedProject,
      orderType: trim ? '주문' : '스와치',
      unit: trim ? 'PCS' : it.unit || 'M',
      estYards: trim ? (isBtn ? 30 : 1) : 1,
      selectedSize: isBtn ? '18mm' : undefined,
      itemMemo: '',
      priceStr: it.priceStr === '-' ? '' : it.priceStr,
      comp: it.comp === '-' ? '' : it.comp,
    };
  };

  // 연속 스캔 트레이에서 화면 전환 없이 1초 만에 바로 장바구니에 담기
  const commitContinuousTrayDirect = async () => {
    if (!continuousQueue.length) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const enrichedList = await enrichItems(continuousQueue);
    const unique = Array.from(new Map(enrichedList.map((i) => [i.article, i])).values()).map((it) =>
      formatScannedForCart(it)
    );
    await updateCart([...unique, ...cart]);
    setContinuousQueue([]);
    liveSeenRef.current.clear();
    showToast(`✓ ${unique.length}건 [${selectedProject}]에 즉시 담김!`, 2200);
  };

  const commitBatchToCart = async () => {
    syncArchive(currentBatchId, photoResults);
    const chosen = [];
    photoResults.forEach((p) =>
      p.items.forEach((it) => {
        if (selectedKeys.has(it.reviewKey)) {
          chosen.push({ ...it, scanBatchId: currentBatchId, scanPhotoIndex: p.indexLabel });
        }
      })
    );
    if (!chosen.length) return Alert.alert('알림', '장바구니에 담을 품목을 선택해 주세요.');

    const unique = Array.from(new Map(chosen.map((i) => [i.article, i])).values()).map((it) =>
      formatScannedForCart(it)
    );

    await updateCart([...unique, ...cart]);
    setIsReviewOpen(false);
    setContinuousQueue([]);
    liveSeenRef.current.clear();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert('장바구니 담기 완료', `[${selectedProject}] 폴더에 ${unique.length}건을 담았습니다.`, [
      { text: '계속 스캔', style: 'cancel' },
      { text: '장바구니 이동', onPress: () => navigation.navigate('Cart') },
    ]);
  };

  const totalFound = photoResults.reduce((s, p) => s + p.items.length, 0);
  const failedPhotos = photoResults.filter((p) => p.items.length === 0);
  const displayedPhotos = resultTab === 'FAILED' ? failedPhotos : photoResults;
  const zoomTargetPhoto = photoResults.find((p) => p.photoId === zoomTargetPhotoId) || null;

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <QrVisionEngine ref={visionRef} />

      {!isReviewOpen && (
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFillObject}
          facing="back"
          autofocus="on"
          zoom={camZoom}
          enableTorch={torchOn}
          barcodeScannerSettings={{
            barcodeTypes:
              scanMode === 'continuous'
                ? ['qr', 'datamatrix']
                : ['qr', 'datamatrix', 'code128', 'code39', 'ean13', 'ean8'],
          }}
          onBarcodeScanned={scanMode === 'capture' ? undefined : handleLiveScan}
        />
      )}

      {/* 상단 모드 탭 + 기록 & 장바구니 바로가기 */}
      <SafeAreaView style={ls.topWrap}>
        <View style={ls.modeBar}>
          {[
            { k: 'single', l: '단일' },
            { k: 'continuous', l: '연속스캔' },
            { k: 'capture', l: '여러장촬영' },
          ].map((m) => (
            <TouchableOpacity
              key={m.k}
              style={[ls.modeBtn, scanMode === m.k && ls.modeBtnOn]}
              onPress={() => {
                closeSheet();
                setScanMode(m.k);
              }}
            >
              <Text style={[ls.modeTxt, scanMode === m.k && ls.modeTxtOn]}>{m.l}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <TouchableOpacity style={ls.archiveTopBtn} onPress={() => setIsArchiveOpen(true)}>
            <Ionicons name="images-outline" size={14} color="#fff" />
            <Text style={ls.archiveTopTxt}>기록 {scanBatches.length}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[ls.archiveTopBtn, cart.length > 0 && { backgroundColor: '#EA580C' }]}
            onPress={() => navigation.navigate('Cart')}
          >
            <Ionicons name="cart-outline" size={15} color="#fff" />
            <Text style={ls.archiveTopTxt}>{cart.length}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      {/* 중앙 스캔 가이드 & 카메라 배율/플래시/품번검색 */}
      <View style={styles.scanOverlay} pointerEvents="box-none">
        <View
          style={[
            styles.scanBox,
            scanMode === 'capture' && { width: '86%', height: '48%' },
            scanMode === 'continuous' && { height: '38%', marginBottom: 40 },
          ]}
          pointerEvents="none"
        />
        <Text style={styles.scanOverlayText} pointerEvents="none">
          {scanMode === 'capture'
            ? '여러 스와치를 촬영한 뒤 우측 하단 [스캔 분석]을 눌러주세요'
            : scanMode === 'continuous'
            ? '멈추지 않고 연속으로 QR을 비추면 하단 트레이에 실시간으로 쌓입니다'
            : '원단·단추·스팟(OBJ) QR을 비추거나 작은 QR은 [1.5x / 2x]를 눌러보세요'}
        </Text>
        <View style={ls.camControls}>
          {['1x', '1.5x', '2x'].map((z) => (
            <TouchableOpacity
              key={z}
              style={[ls.zoomBtn, zoomPreset === z && ls.zoomBtnOn]}
              onPress={() => {
                Haptics.selectionAsync();
                setZoomPreset(z);
              }}
            >
              <Text style={[ls.zoomTxt, zoomPreset === z && ls.zoomTxtOn]}>{z}</Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            style={[ls.zoomBtn, torchOn && { backgroundColor: '#facc15' }]}
            onPress={() => setTorchOn(!torchOn)}
          >
            <Ionicons name={torchOn ? 'flash' : 'flash-outline'} size={15} color={torchOn ? '#111827' : '#fff'} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[ls.zoomBtn, quickCodeOpen && { backgroundColor: '#EA580C' }]}
            onPress={() => setQuickCodeOpen(!quickCodeOpen)}
          >
            <Ionicons name="keypad-outline" size={15} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>

      {scanToast !== '' && (
        <View style={ls.toastPill}>
          <Text style={{ color: '#fff', fontWeight: '900', fontSize: 13 }}>{scanToast}</Text>
        </View>
      )}

      {/* 상단 빠른 품번 검색 드롭다운 (썸네일·단추 분류 미리보기 지원) */}
      {quickCodeOpen && (
        <View style={ls.quickCodeModalCard}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <TextInput
              style={ls.quickCodeInput}
              placeholder="품번·스팟(OBJ039)·단추(MKH95) 직접 입력..."
              placeholderTextColor="#9CA3AF"
              autoCapitalize="characters"
              autoCorrect={false}
              spellCheck={false}
              autoFocus
              value={quickCodeText}
              onChangeText={setQuickCodeText}
              onSubmitEditing={() => openQuickArticleSheet(quickCodeText)}
            />
            <TouchableOpacity
              style={ls.quickCodeSearchBtn}
              onPress={() => openQuickArticleSheet(quickCodeText)}
            >
              <Text style={{ color: '#fff', fontWeight: '900', fontSize: 13 }}>조회</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setQuickCodeOpen(false);
                setQuickCodeText('');
              }}
              style={{ padding: 4 }}
            >
              <Ionicons name="close" size={22} color="#6B7280" />
            </TouchableOpacity>
          </View>

          {quickCodeText.trim().length > 0 && quickCodeList.length === 0 && (
            <TouchableOpacity
              style={ls.unregFallbackBox}
              onPress={() => {
                const seed = quickCodeText.trim().toUpperCase();
                setQuickCodeOpen(false);
                setQuickCodeText('');
                setUnregCodeSeed(seed);
                setUnregOpen(true);
              }}
            >
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#9A3412' }}>
                  '{quickCodeText.trim().toUpperCase()}' 스팟 조회 또는 미등록 스와치 신청
                </Text>
                <Text style={{ fontSize: 11, color: '#C2410C', marginTop: 2 }}>
                  카메라로 스와치를 촬영해 바로 신청할 수 있습니다
                </Text>
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#EA580C' }}>신청 →</Text>
            </TouchableOpacity>
          )}

          {quickCodeList.length > 0 && (
            <ScrollView style={{ maxHeight: 210, marginTop: 8 }} keyboardShouldPersistTaps="handled">
              {quickCodeList.map((p) => {
                const trim = isTrimProduct(p);
                return (
                  <TouchableOpacity
                    key={p.id || p.article}
                    style={ls.quickSugRow}
                    onPress={() => openQuickArticleSheet(p)}
                  >
                    {p.thumb ? (
                      <Image source={{ uri: p.thumb }} style={ls.quickSugThumb} contentFit="cover" />
                    ) : (
                      <View style={[ls.quickSugThumb, { justifyContent: 'center', alignItems: 'center' }]}>
                        <Ionicons name="cube-outline" size={14} color="#9CA3AF" />
                      </View>
                    )}
                    <View style={{ flex: 1, marginLeft: 9 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        {trim && (
                          <View style={ls.trimMiniTag}>
                            <Text style={ls.trimMiniTagTxt}>{p.sub_category || '부자재'}</Text>
                          </View>
                        )}
                        <Text style={{ fontWeight: '900', color: '#111827', fontSize: 14 }}>{p.article}</Text>
                      </View>
                      <Text numberOfLines={1} style={{ fontSize: 11.5, color: '#6B7280', marginTop: 1 }}>
                        {p.comp || p.supplier || '-'}
                      </Text>
                    </View>
                    <Ionicons name="arrow-forward-circle" size={20} color="#EA580C" />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </View>
      )}

      {/* 단일 모드 하단 버튼 */}
      {!scannedData && scanMode === 'single' && (
        <View style={ls.singleBottomRow}>
          <TouchableOpacity
            style={ls.codePillBtn}
            onPress={() => setQuickCodeOpen(!quickCodeOpen)}
          >
            <Ionicons name="keypad-outline" size={18} color="#111827" />
            <Text style={{ color: '#111827', fontWeight: '900', fontSize: 13 }}>품번 바로입력</Text>
          </TouchableOpacity>
          <TouchableOpacity style={ls.albumPillBtn} onPress={pickImagesAndScan}>
            <Ionicons name="images-outline" size={20} color="#fff" />
            <Text style={ls.galleryTxt}>앨범 다중 스캔</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* 연속 스캔 모드: 실시간 실물 썸네일 비주얼 트레이 & 무중단 즉시 담기 */}
      {scanMode === 'continuous' && (
        <View style={ls.tray}>
          <View style={ls.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={ls.trayTitle}>
                연속 스캔 트레이 <Text style={{ color: '#EA580C' }}>{continuousQueue.length}</Text>
              </Text>
              {folders.length > 1 && (
                <TouchableOpacity
                  style={ls.trayFolderPill}
                  onPress={() => {
                    const idx = folders.indexOf(selectedProject);
                    setSelectedProject(folders[(idx + 1) % folders.length]);
                  }}
                >
                  <Ionicons name="folder-outline" size={11} color="#374151" />
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#374151' }}>{selectedProject}</Text>
                </TouchableOpacity>
              )}
            </View>
            {continuousQueue.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  setContinuousQueue([]);
                  liveSeenRef.current.clear();
                }}
              >
                <Text style={{ color: '#ef4444', fontWeight: '800', fontSize: 12 }}>전체 비우기</Text>
              </TouchableOpacity>
            )}
          </View>

          {continuousQueue.length === 0 ? (
            <View style={ls.emptyTrayHint}>
              <Text style={{ fontSize: 12, color: '#6B7280', fontWeight: '600' }}>
                카메라를 스와치·단추 QR에 차례대로 비추면 실물 사진과 함께 이곳에 담깁니다
              </Text>
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingVertical: 10 }}
            >
              {continuousQueue.map((q) => {
                const trim = Boolean(q._isTrim || isTrimProduct(q));
                return (
                  <View key={q.reviewKey} style={ls.trayRichCard}>
                    <TouchableOpacity
                      activeOpacity={0.88}
                      style={ls.trayThumbBox}
                      onPress={() => {
                        if (q.thumb || q.video_url) setSliderTarget(q);
                      }}
                    >
                      {q.thumb ? (
                        <Image source={{ uri: q.thumb }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                      ) : q.loading ? (
                        <ActivityIndicator size="small" color="#9CA3AF" />
                      ) : (
                        <FallbackThumbnail size={44} />
                      )}
                    </TouchableOpacity>

                    <View style={{ flex: 1, marginRight: 4 }}>
                      <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '900', color: '#111827' }}>
                        {q.article || q.extractedCode}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 10.5,
                          fontWeight: '700',
                          color: trim ? '#92400E' : q._isSpotArchive ? '#059669' : '#6B7280',
                          marginTop: 1,
                        }}
                      >
                        {trim
                          ? `${q.sub_category || '단추'} · 주문`
                          : q._isSpotArchive
                          ? '⚡쇼룸 스팟'
                          : q.comp && q.comp !== '-'
                          ? q.comp
                          : '무료 스와치'}
                      </Text>
                    </View>

                    <TouchableOpacity
                      onPress={() => removeContinuousItem(q)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Ionicons name="close-circle" size={18} color="#9CA3AF" />
                    </TouchableOpacity>
                  </View>
                );
              })}
            </ScrollView>
          )}

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity
              style={[ls.traySubReviewBtn, !continuousQueue.length && { opacity: 0.45 }]}
              disabled={!continuousQueue.length}
              onPress={async () => {
                const items = await enrichItems(continuousQueue);
                setPhotoResults([{ photoId: `live-${Date.now()}`, indexLabel: 1, uri: null, items }]);
                setSelectedKeys(new Set(items.filter((x) => !x.alreadyInCart).map((x) => x.reviewKey)));
                setIsReviewOpen(true);
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#374151' }}>검토·선택</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[ls.primaryBtn, { flex: 1 }, !continuousQueue.length && { backgroundColor: '#9CA3AF' }]}
              disabled={!continuousQueue.length}
              onPress={commitContinuousTrayDirect}
            >
              <Text style={ls.primaryBtnTxt}>⚡ {continuousQueue.length}건 즉시 담기</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 여러장 촬영 모드: 촬영 썸네일 미리보기 스트립 + 셔터 바 */}
      {scanMode === 'capture' && (
        <View style={ls.captureWrap}>
          {capturedPhotos.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingBottom: 12, paddingHorizontal: 4 }}
            >
              {capturedPhotos.map((ph, idx) => (
                <View key={`${ph.uri}-${idx}`} style={ls.capturedMiniBox}>
                  <Image source={{ uri: ph.uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                  <View style={ls.capturedIdxBadge}>
                    <Text style={{ color: '#fff', fontSize: 9, fontWeight: '800' }}>#{idx + 1}</Text>
                  </View>
                  <TouchableOpacity
                    style={ls.capturedDelBtn}
                    onPress={() => setCapturedPhotos((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Ionicons name="close" size={11} color="#fff" />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          )}

          <View style={ls.captureBarRow}>
            <TouchableOpacity style={ls.capSubBtn} onPress={pickImagesAndScan}>
              <Ionicons name="images-outline" size={20} color="#fff" />
              <Text style={ls.capSubTxt}>앨범 선택</Text>
            </TouchableOpacity>
            <TouchableOpacity style={ls.shutterOut} onPress={takeWidePhoto}>
              {isTakingPhoto ? <ActivityIndicator color="#111827" /> : <View style={ls.shutterIn} />}
            </TouchableOpacity>
            <TouchableOpacity
              style={[ls.capGoBtn, !capturedPhotos.length && { opacity: 0.4 }]}
              disabled={!capturedPhotos.length}
              onPress={() => {
                const arr = [...capturedPhotos];
                setCapturedPhotos([]);
                runBatchAnalysis(arr);
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '900', fontSize: 15 }}>{capturedPhotos.length}장</Text>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>스캔 분석 →</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 단일 스캔 바텀시트 (원단=스와치/샘플/메인 vs 단추·악세사리=직경mm·PCS 주문전용 완벽 분리) */}
      <Animated.View style={[ls.sheet, { bottom: kbHeight, transform: [{ translateY: slideAnim }] }]}>
        {scannedData && (() => {
          const trim = Boolean(scannedData._isTrim || isTrimProduct(scannedData));
          const isBtn = Boolean(scannedData._isBtn || isButtonProduct(scannedData));
          const fav = isFavorite?.(scannedData.article);
          const hasRichMedia =
            Boolean(scannedData.video_url) ||
            (Array.isArray(scannedData.detail_images) && scannedData.detail_images.length > 1) ||
            Boolean(scannedData.thumb);

          return (
            <View>
              {!trim && prevOrderDate && (
                <Text style={ls.warnBanner}>{prevOrderDate}에 신청 이력이 있는 스와치입니다.</Text>
              )}

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13, marginBottom: 14 }}>
                <TouchableOpacity
                  activeOpacity={0.88}
                  style={ls.sheetThumbBox}
                  onPress={() => {
                    if (hasRichMedia) setSliderTarget(scannedData);
                  }}
                >
                  {scannedData.thumb ? (
                    <Image
                      source={{ uri: scannedData.thumb }}
                      style={{ width: '100%', height: '100%' }}
                      contentFit="cover"
                    />
                  ) : (
                    <FallbackThumbnail size={82} />
                  )}
                  {scannedData.video_url ? (
                    <View style={ls.sheetVidBadge}>
                      <Ionicons name="play" size={8} color="#FFFFFF" />
                    </View>
                  ) : hasRichMedia ? (
                    <View style={ls.sheetZoomHint}>
                      <Ionicons name="albums-outline" size={11} color="#FFFFFF" />
                    </View>
                  ) : null}
                </TouchableOpacity>

                <View style={{ flex: 1 }}>
                  <View style={ls.rowBetween}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                      {trim ? (
                        <View style={ls.trimMiniTag}>
                          <Text style={ls.trimMiniTagTxt}>
                            {scannedData.sub_category || (isBtn ? '단추 · 주문전용' : '부자재 · 주문전용')}
                          </Text>
                        </View>
                      ) : scannedData._isSpotArchive ? (
                        <View style={ls.spotMiniTag}>
                          <Text style={ls.spotMiniTagTxt}>⚡쇼룸 스팟 즉시출고</Text>
                        </View>
                      ) : null}
                      <Text numberOfLines={1} style={{ fontSize: 11.5, fontWeight: '700', color: '#6B7280', flex: 1 }}>
                        {scannedData.supplier}
                      </Text>
                    </View>

                    {!scannedData.isUnregistered && toggleFavorite && (
                      <TouchableOpacity
                        onPress={() => {
                          Haptics.selectionAsync();
                          toggleFavorite(scannedData);
                        }}
                        style={{ padding: 4 }}
                      >
                        <Ionicons
                          name={fav ? 'heart' : 'heart-outline'}
                          size={21}
                          color={fav ? '#DC2626' : '#9CA3AF'}
                        />
                      </TouchableOpacity>
                    )}
                  </View>

                  <Text numberOfLines={1} style={{ fontSize: 22, fontWeight: '900', color: '#111827', marginTop: 1 }}>
                    {scannedData.article}
                  </Text>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: '#EA580C', marginTop: 3 }}>
                    {scannedData.priceStr}
                  </Text>
                  <Text numberOfLines={1} style={{ fontSize: 11.5, color: '#6B7280', marginTop: 2 }}>
                    {translateComp && scannedData.comp !== '-'
                      ? translateComp(scannedData.comp)
                      : scannedData.comp}{' '}
                    {scannedData.weight !== '-' ? `· ${scannedData.weight}` : ''}{' '}
                    {scannedData.width !== '-' ? `· ${scannedData.width}` : ''}
                  </Text>
                </View>
              </View>

              {/* [단추·부자재 주문전용 UI] vs [원단 스와치/샘플/메인 UI] */}
              {trim ? (
                <View style={{ marginBottom: 12 }}>
                  {isBtn && (
                    <View style={{ marginBottom: 10 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#374151', marginBottom: 6 }}>
                        단추 직경(mm) 선택
                      </Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                        {BUTTON_MM_OPTIONS.map((mm) => {
                          const on = selectedBtnMm === mm;
                          return (
                            <TouchableOpacity
                              key={mm}
                              style={[ls.mmPickChip, on && ls.mmPickChipOn]}
                              onPress={() => {
                                Haptics.selectionAsync();
                                setSelectedBtnMm(mm);
                              }}
                            >
                              <Text style={[ls.mmPickChipTxt, on && { color: '#FFFFFF' }]}>{mm}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>
                  )}

                  <View style={ls.rowBetween}>
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#111827' }}>주문 수량 (PCS)</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TouchableOpacity
                        onPress={() => setSingleYards(Math.max(1, singleYards - (isBtn ? 10 : 1)))}
                        style={ls.stepBtn}
                      >
                        <Text style={{ fontWeight: '800', fontSize: 12, color: '#111827' }}>
                          {isBtn ? '-10' : '-'}
                        </Text>
                      </TouchableOpacity>
                      <Text style={{ fontWeight: '900', fontSize: 14.5, color: '#111827', minWidth: 58, textAlign: 'center' }}>
                        {singleYards} PCS
                      </Text>
                      <TouchableOpacity
                        onPress={() => setSingleYards(singleYards + (isBtn ? 10 : 1))}
                        style={ls.stepBtn}
                      >
                        <Text style={{ fontWeight: '800', fontSize: 12, color: '#111827' }}>
                          {isBtn ? '+10' : '+'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              ) : (
                <View style={[ls.rowBetween, { marginBottom: 10 }]}>
                  <View style={{ flexDirection: 'row', backgroundColor: '#F3F4F6', borderRadius: 10, padding: 3 }}>
                    {['스와치', '샘플', '메인'].map((tp) => (
                      <TouchableOpacity
                        key={tp}
                        onPress={() => {
                          setSingleOrderType(tp);
                          if (tp !== '스와치' && singleYards < 3) setSingleYards(3);
                        }}
                        style={{
                          paddingHorizontal: 13,
                          paddingVertical: 6,
                          borderRadius: 8,
                          backgroundColor: singleOrderType === tp ? '#111827' : 'transparent',
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '800',
                            color: singleOrderType === tp ? '#fff' : '#6B7280',
                          }}
                        >
                          {tp}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  {singleOrderType !== '스와치' && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TouchableOpacity
                        onPress={() => setSingleYards(Math.max(1, singleYards - 1))}
                        style={ls.stepBtn}
                      >
                        <Ionicons name="remove" size={15} color="#111827" />
                      </TouchableOpacity>
                      <Text style={{ fontWeight: '900', fontSize: 14, color: '#111827' }}>
                        {singleYards} {scannedData.unit || 'M'}
                      </Text>
                      <TouchableOpacity onPress={() => setSingleYards(singleYards + 1)} style={ls.stepBtn}>
                        <Ionicons name="add" size={15} color="#111827" />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}

              {scannedData?.isUnregistered && (
                <TouchableOpacity
                  style={ls.unregAttachBtn}
                  onPress={() =>
                    promptLabelPhotoPicker((uri) =>
                      setScannedData((prev) => (prev ? { ...prev, labelPhoto: uri, thumb: uri } : prev))
                    )
                  }
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#9A3412' }}>
                    {scannedData.labelPhoto
                      ? '✓ 스와치 사진 첨부 완료 (변경하려면 터치)'
                      : '+ 미등록 스와치 · 카메라로 스와치 촬영하기'}
                  </Text>
                  <Ionicons name="camera-outline" size={17} color="#EA580C" />
                </TouchableOpacity>
              )}

              <TextInput
                style={ls.sheetMemoInput}
                placeholder={
                  isBtn
                    ? '단추 컬러번호 · 2홀/4홀 · 각인 등 요청 메모'
                    : '컬러 / 요청 메모 (예: Black 3M, 컬러카드 요청)'
                }
                placeholderTextColor="#9CA3AF"
                value={singleMemo}
                onChangeText={setSingleMemo}
              />

              {folders.length > 1 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                  {folders.map((f) => (
                    <TouchableOpacity
                      key={f}
                      onPress={() => setSelectedProject(f)}
                      style={[ls.folderChip, selectedProject === f && { backgroundColor: '#111827' }]}
                    >
                      <Text style={[ls.folderTxt, selectedProject === f && { color: '#fff' }]}>{f}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity style={ls.cancelBtn} onPress={closeSheet}>
                  <Text style={{ fontWeight: '800', color: '#4B5563' }}>닫기</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[ls.primaryBtn, { flex: 2 }]}
                  onPress={() => {
                    const effectiveType = trim ? '주문' : singleOrderType;
                    if (
                      !trim &&
                      !scannedData.isBarcode &&
                      effectiveType === '스와치' &&
                      cart.some(
                        (i) =>
                          i.article === scannedData.article &&
                          i.project === selectedProject &&
                          (i.orderType || '스와치') === '스와치'
                      )
                    ) {
                      return Alert.alert('알림', `이미 [${selectedProject}]에 담긴 스와치입니다.`);
                    }

                    const finalMemo = singleMemo.trim();

                    updateCart([
                      {
                        ...scannedData,
                        cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                        project: selectedProject,
                        orderType: effectiveType,
                        unit: trim ? 'PCS' : scannedData.unit || 'M',
                        estYards: effectiveType === '스와치' ? 1 : singleYards,
                        selectedSize: isBtn ? selectedBtnMm : undefined,
                        itemMemo: finalMemo,
                        prevOrderDate,
                      },
                      ...cart,
                    ]);
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    closeSheet();
                    showToast(`✓ ${scannedData.article} 장바구니에 담김`);
                  }}
                >
                  <Text style={ls.primaryBtnTxt}>
                    {trim ? `${singleYards} PCS 주문 담기` : `${singleOrderType} 담기`}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })()}
      </Animated.View>

      {/* 다량 스캔 로딩 오버레이 */}
      {batchProgress.visible && (
        <View style={ls.fullLoadingOverlay}>
          <View style={ls.loadCard}>
            <ActivityIndicator size="large" color="#111827" />
            <Text style={{ fontSize: 17, fontWeight: '900', marginTop: 14, color: '#111827' }}>
              {batchProgress.stage}
            </Text>
            <Text style={{ fontSize: 12, color: '#6B7280', marginTop: 6, textAlign: 'center' }}>
              3200px 구석 확대 · 초점 선명화 · 빛반사 제거 4중 엔진 판독 중
            </Text>
            <View style={{ marginTop: 14, backgroundColor: '#FFF4ED', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10 }}>
              <Text style={{ fontSize: 13, color: '#EA580C', fontWeight: '900' }}>
                현재 인식된 품목: {batchProgress.found}건
              </Text>
            </View>
          </View>
        </View>
      )}

      {/* 풀스크린 스캔 결과 확인 레이어 */}
      {isReviewOpen && (
        <SafeAreaView style={ls.fullReviewLayer}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
            <View style={ls.revHeader}>
              <TouchableOpacity onPress={() => setIsReviewOpen(false)} style={{ padding: 6 }}>
                <Ionicons name="close" size={26} color="#111827" />
              </TouchableOpacity>
              <Text style={{ fontSize: 17, fontWeight: '900', color: '#111827' }}>스캔 결과 확인</Text>
              <TouchableOpacity
                onPress={() => {
                  const all = photoResults.flatMap((p) => p.items.map((i) => i.reviewKey));
                  setSelectedKeys(selectedKeys.size === all.length ? new Set() : new Set(all));
                }}
              >
                <Text style={{ color: '#EA580C', fontWeight: '800', fontSize: 13 }}>
                  {selectedKeys.size === totalFound && totalFound > 0 ? '전체해제' : '전체선택'}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={ls.filterBar}>
              <TouchableOpacity
                style={[ls.tabPill, resultTab === 'ALL' && ls.tabPillOn]}
                onPress={() => setResultTab('ALL')}
              >
                <Text style={[ls.tabPillTxt, resultTab === 'ALL' && { color: '#fff' }]}>
                  전체 {photoResults.length}건 (인식 {totalFound}개)
                </Text>
              </TouchableOpacity>
              {failedPhotos.length > 0 && (
                <TouchableOpacity
                  style={[ls.tabPill, { backgroundColor: resultTab === 'FAILED' ? '#dc2626' : '#fef2f2' }]}
                  onPress={() => setResultTab('FAILED')}
                >
                  <Text style={[ls.tabPillTxt, { color: resultTab === 'FAILED' ? '#fff' : '#dc2626' }]}>
                    미인식 {failedPhotos.length}장
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
              {displayedPhotos.map((p) => {
                const hasItems = p.items.length > 0;
                const isInlineOpen = inlineInputPhotoId === p.photoId;

                return (
                  <View
                    key={p.photoId}
                    style={[ls.photoCard, !hasItems && { borderColor: '#fca5a5', backgroundColor: '#fffafa' }]}
                  >
                    <View style={{ flexDirection: 'row', gap: 12 }}>
                      {p.uri && (
                        <TouchableOpacity
                          style={ls.cleanThumbWrap}
                          activeOpacity={0.75}
                          onPress={() => {
                            Haptics.selectionAsync();
                            setManualQuery('');
                            setManualResults([]);
                            setZoomTargetPhotoId(p.photoId);
                          }}
                        >
                          <Image source={{ uri: p.uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                          <View style={ls.photoNumTag}>
                            <Text style={{ color: '#fff', fontSize: 10, fontWeight: '900' }}>#{p.indexLabel}</Text>
                          </View>
                          <View style={ls.zoomHintTag}>
                            <Ionicons name="search" size={12} color="#fff" />
                            <Text style={{ color: '#fff', fontSize: 10, fontWeight: '900' }}>확대</Text>
                          </View>
                        </TouchableOpacity>
                      )}

                      <View style={{ flex: 1, justifyContent: 'center' }}>
                        {hasItems ? (
                          <>
                            <View style={[ls.rowBetween, { marginBottom: 6 }]}>
                              <View style={ls.okBadge}>
                                <Text style={ls.okBadgeTxt}>✓ {p.items.length}개 인식 완료</Text>
                              </View>
                              <TouchableOpacity
                                style={{ paddingVertical: 4, paddingHorizontal: 6 }}
                                onPress={() => {
                                  Haptics.selectionAsync();
                                  setManualQuery('');
                                  setManualResults([]);
                                  setInlineInputPhotoId(isInlineOpen ? null : p.photoId);
                                }}
                              >
                                <Text style={{ fontSize: 12, fontWeight: '900', color: '#EA580C' }}>
                                  {isInlineOpen ? '입력 닫기' : '+ 품번 추가'}
                                </Text>
                              </TouchableOpacity>
                            </View>

                            {p.items.map((it) => {
                              const on = selectedKeys.has(it.reviewKey);
                              const trim = Boolean(it._isTrim || isTrimProduct(it));
                              return (
                                <TouchableOpacity
                                  key={it.reviewKey}
                                  style={ls.detectedRow}
                                  onPress={() => {
                                    const n = new Set(selectedKeys);
                                    on ? n.delete(it.reviewKey) : n.add(it.reviewKey);
                                    setSelectedKeys(n);
                                  }}
                                >
                                  <Ionicons
                                    name={on ? 'checkmark-circle' : 'ellipse-outline'}
                                    size={21}
                                    color={on ? '#111827' : '#D1D5DB'}
                                  />
                                  {it.thumb ? (
                                    <Image
                                      source={{ uri: it.thumb }}
                                      style={{ width: 34, height: 34, borderRadius: 6, marginLeft: 8 }}
                                      contentFit="cover"
                                    />
                                  ) : null}
                                  <View style={{ flex: 1, marginLeft: 8 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                      <Text style={{ fontSize: 15.5, fontWeight: '900', color: '#111827' }} numberOfLines={1}>
                                        {it.article}
                                      </Text>
                                      {trim && (
                                        <View style={ls.trimMiniTag}>
                                          <Text style={ls.trimMiniTagTxt}>주문전용</Text>
                                        </View>
                                      )}
                                    </View>
                                    <Text style={{ fontSize: 11, color: '#6B7280', fontWeight: '600' }} numberOfLines={1}>
                                      {it.comp !== '-' ? it.comp : it.supplier}{' '}
                                      {it.alreadyInCart ? '· [장바구니 보유]' : ''}
                                    </Text>
                                  </View>
                                </TouchableOpacity>
                              );
                            })}
                          </>
                        ) : (
                          <View>
                            <View style={ls.failBadge}>
                              <Text style={ls.failBadgeTxt}>QR 미인식 사진</Text>
                            </View>
                            <Text style={{ fontSize: 12, color: '#6B7280', marginTop: 4, lineHeight: 17 }}>
                              왼쪽 사진을 눌러 확대하거나 아래 버튼으로 바로 품번을 입력하세요.
                            </Text>
                            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                              <TouchableOpacity
                                style={[ls.inlineInputBtn, isInlineOpen && { backgroundColor: '#EA580C' }]}
                                onPress={() => {
                                  Haptics.selectionAsync();
                                  setManualQuery('');
                                  setManualResults([]);
                                  setInlineInputPhotoId(isInlineOpen ? null : p.photoId);
                                }}
                              >
                                <Ionicons name="create-outline" size={15} color="#fff" />
                                <Text style={{ color: '#fff', fontSize: 12, fontWeight: '900' }}>
                                  {isInlineOpen ? '입력칸 닫기' : '품번 직접 입력'}
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={ls.inlineRetryBtn}
                                onPress={() => handleRescueRescan(p.photoId)}
                                disabled={p.rescanning}
                              >
                                {p.rescanning ? (
                                  <ActivityIndicator size="small" color="#111827" />
                                ) : (
                                  <Text style={{ color: '#111827', fontSize: 12, fontWeight: '800' }}>정밀 재스캔</Text>
                                )}
                              </TouchableOpacity>
                            </View>
                          </View>
                        )}
                      </View>
                    </View>

                    {isInlineOpen && (
                      <View style={ls.inlineInputDrawer}>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TextInput
                            style={ls.manualInput}
                            placeholder="품번 입력 (앞글자만 쳐도 자동완성)..."
                            placeholderTextColor="#9CA3AF"
                            autoCapitalize="characters"
                            autoCorrect={false}
                            spellCheck={false}
                            autoFocus
                            value={manualQuery}
                            onChangeText={setManualQuery}
                            onSubmitEditing={() => addManualArticleToPhoto(p.photoId, manualQuery)}
                          />
                          <TouchableOpacity
                            style={[ls.manualAddBtn, !manualQuery.trim() && { opacity: 0.4 }]}
                            disabled={!manualQuery.trim()}
                            onPress={() => addManualArticleToPhoto(p.photoId, manualQuery)}
                          >
                            <Text style={{ color: '#fff', fontWeight: '900', fontSize: 13 }}>추가</Text>
                          </TouchableOpacity>
                        </View>

                        {manualResults.length > 0 && (
                          <View style={{ marginTop: 8, backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#EAECEF' }}>
                            {manualResults.map((prod) => (
                              <TouchableOpacity
                                key={prod.id || prod.article}
                                style={ls.manualRow}
                                onPress={() => addManualArticleToPhoto(p.photoId, prod)}
                              >
                                <Text style={{ fontWeight: '900', color: '#111827', fontSize: 14 }}>
                                  {prod.article}{' '}
                                  <Text style={{ fontWeight: '600', color: '#6B7280', fontSize: 12 }}>
                                    · {prod.sub_category || prod.comp || '-'}
                                  </Text>
                                </Text>
                                <Ionicons name="add-circle" size={22} color="#EA580C" />
                              </TouchableOpacity>
                            ))}
                          </View>
                        )}
                      </View>
                    )}
                  </View>
                );
              })}
            </ScrollView>

            <View style={ls.revFooter}>
              {folders.length > 1 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                  {folders.map((f) => (
                    <TouchableOpacity
                      key={f}
                      onPress={() => setSelectedProject(f)}
                      style={[ls.folderChip, selectedProject === f && { backgroundColor: '#111827' }]}
                    >
                      <Text style={[ls.folderTxt, selectedProject === f && { color: '#fff' }]}>{f}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
              <TouchableOpacity
                style={[ls.primaryBtn, !selectedKeys.size && { backgroundColor: '#D1D5DB' }]}
                disabled={!selectedKeys.size}
                onPress={commitBatchToCart}
              >
                <Text style={ls.primaryBtnTxt}>선택한 {selectedKeys.size}건 장바구니 담기</Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      )}

      {/* 스캔 썸네일 터치 시 열리는 15초 모션 & 다각도 슬라이더 */}
      <MediaQuickSliderModal
        visible={Boolean(sliderTarget)}
        item={sliderTarget}
        onClose={() => setSliderTarget(null)}
      />

      {/* 6배 핀치 줌 & 하단 품번 입력 뷰어 */}
      <SmartZoomView
        visible={!!zoomTargetPhoto}
        uri={zoomTargetPhoto?.uri}
        title={zoomTargetPhoto ? `사진 #${zoomTargetPhoto.indexLabel} (인식 ${zoomTargetPhoto.items.length}건)` : ''}
        onClose={() => {
          setZoomTargetPhotoId(null);
          setManualQuery('');
          setManualResults([]);
        }}
        footer={
          zoomTargetPhoto && (
            <View>
              {zoomTargetPhoto.items.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="always"
                  style={{ marginBottom: 6 }}
                >
                  {zoomTargetPhoto.items.map((it) => (
                    <View
                      key={it.reviewKey}
                      style={{
                        backgroundColor: '#ECFDF5',
                        borderWidth: 1,
                        borderColor: '#A7F3D0',
                        paddingHorizontal: 9,
                        paddingVertical: 4,
                        borderRadius: 8,
                        marginRight: 6,
                      }}
                    >
                      <Text style={{ color: '#059669', fontSize: 11.5, fontWeight: '700' }}>✓ {it.article}</Text>
                    </View>
                  ))}
                </ScrollView>
              )}
              {manualResults.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="always"
                  style={{ marginBottom: 8 }}
                >
                  {manualResults.map((prod) => (
                    <TouchableOpacity
                      key={prod.id || prod.article}
                      style={{
                        backgroundColor: '#FFF4ED',
                        borderWidth: 1,
                        borderColor: '#FED7AA',
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 8,
                        marginRight: 6,
                      }}
                      onPress={() => addManualArticleToPhoto(zoomTargetPhoto.photoId, prod)}
                    >
                      <Text style={{ fontWeight: '700', color: '#EA580C', fontSize: 12 }}>
                        + {prod.article} ({prod.sub_category || prod.comp || '자재'})
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  style={[ls.manualInput, { height: 40, fontSize: 13.5 }]}
                  placeholder="사진을 확대·이동하며 품번 입력..."
                  placeholderTextColor="#9CA3AF"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  spellCheck={false}
                  value={manualQuery}
                  onChangeText={setManualQuery}
                  onSubmitEditing={() => addManualArticleToPhoto(zoomTargetPhoto.photoId, manualQuery)}
                />
                <TouchableOpacity
                  style={[ls.manualAddBtn, !manualQuery.trim() && { opacity: 0.4 }]}
                  disabled={!manualQuery.trim()}
                  onPress={() => addManualArticleToPhoto(zoomTargetPhoto.photoId, manualQuery)}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>+ 추가</Text>
                </TouchableOpacity>
              </View>
            </View>
          )
        }
      />

      <UnregisteredFabricModal
        visible={unregOpen}
        initialArticle={unregCodeSeed}
        onClose={() => setUnregOpen(false)}
      />
      <ScanArchiveModal
        visible={isArchiveOpen}
        onClose={() => setIsArchiveOpen(false)}
        defaultProject={selectedProject}
      />
    </View>
  );
}

const ls = StyleSheet.create({
  topWrap: {
    position: 'absolute',
    top: Platform.OS === 'android' ? 38 : 10,
    left: 14,
    right: 14,
    zIndex: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modeBar: { flexDirection: 'row', backgroundColor: 'rgba(15,23,42,0.82)', borderRadius: 20, padding: 3 },
  modeBtn: { paddingHorizontal: __R.IS_MINI ? 8 : 11, paddingVertical: __R.IS_MINI ? 5 : 7, borderRadius: 16 },
  modeBtnOn: { backgroundColor: '#fff' },
  modeTxt: { color: '#D1D5DB', fontSize: __R.IS_MINI ? 11 : 12, fontWeight: '700' },
  modeTxtOn: { color: '#111827', fontWeight: '900' },
  archiveTopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15,23,42,0.85)',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 18,
    gap: 4,
  },
  archiveTopTxt: { color: '#fff', fontSize: 11, fontWeight: '900' },
  camControls: {
    flexDirection: 'row',
    gap: 9,
    marginTop: 16,
    backgroundColor: 'rgba(15,23,42,0.75)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 22,
  },
  zoomBtn: {
    width: __R.IS_MINI ? 34 : 39,
    height: __R.IS_MINI ? 34 : 39,
    borderRadius: __R.IS_MINI ? 17 : 20,
    backgroundColor: 'rgba(255,255,255,0.18)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  zoomBtnOn: { backgroundColor: '#fff' },
  zoomTxt: { color: '#fff', fontSize: 12, fontWeight: '800' },
  zoomTxtOn: { color: '#111827', fontWeight: '900' },

  toastPill: {
    position: 'absolute',
    top: Platform.OS === 'android' ? 92 : 64,
    alignSelf: 'center',
    backgroundColor: '#059669',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    zIndex: 35,
  },

  quickCodeModalCard: {
    position: 'absolute',
    top: Platform.OS === 'android' ? 90 : 62,
    left: 14,
    right: 14,
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 14,
    zIndex: 60,
    elevation: 12,
  },
  quickCodeInput: {
    flex: 1,
    backgroundColor: '#F8F9FA',
    borderWidth: 1.5,
    borderColor: '#111827',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
    fontWeight: '800',
    color: '#111827',
  },
  quickCodeSearchBtn: {
    backgroundColor: '#111827',
    paddingHorizontal: 14,
    height: 42,
    borderRadius: 10,
    justifyContent: 'center',
  },
  unregFallbackBox: {
    marginTop: 10,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 10,
    padding: 11,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  quickSugRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  quickSugThumb: { width: 36, height: 36, borderRadius: 7, backgroundColor: '#F3F4F6' },

  singleBottomRow: {
    position: 'absolute',
    bottom: 34,
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  codePillBtn: {
    backgroundColor: 'rgba(255,255,255,0.95)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 15,
    borderRadius: 28,
    gap: 6,
  },
  albumPillBtn: {
    backgroundColor: '#111827',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 28,
    gap: 8,
  },
  galleryTxt: { color: '#fff', fontWeight: '800', fontSize: 14 },

  tray: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 20,
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 14,
  },
  trayTitle: { fontSize: 15, fontWeight: '900', color: '#111827' },
  trayFolderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  emptyTrayHint: {
    paddingVertical: 14,
    alignItems: 'center',
  },
  trayRichCard: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 176,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
    borderRadius: 11,
    padding: 7,
    gap: 8,
  },
  trayThumbBox: {
    width: 42,
    height: 44,
    borderRadius: 7,
    overflow: 'hidden',
    backgroundColor: '#EAECEF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  traySubReviewBtn: {
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
  },

  captureWrap: {
    position: 'absolute',
    bottom: 24,
    left: 18,
    right: 18,
  },
  captureBarRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  capturedMiniBox: {
    width: 54,
    height: 64,
    borderRadius: 9,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    backgroundColor: '#111827',
  },
  capturedIdxBadge: {
    position: 'absolute',
    bottom: 2,
    left: 3,
    backgroundColor: 'rgba(15,23,42,0.75)',
    paddingHorizontal: 4,
    borderRadius: 4,
  },
  capturedDelBtn: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 17,
    height: 17,
    borderRadius: 8.5,
    backgroundColor: 'rgba(220,38,38,0.9)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  capSubBtn: {
    backgroundColor: 'rgba(15,23,42,0.82)',
    padding: 12,
    borderRadius: 14,
    alignItems: 'center',
    minWidth: 86,
  },
  capSubTxt: { color: '#fff', fontSize: 11, fontWeight: '700', marginTop: 3 },
  shutterOut: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 3,
    borderColor: '#fff',
    backgroundColor: 'rgba(255,255,255,0.3)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  shutterIn: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#fff' },
  capGoBtn: { backgroundColor: '#EA580C', padding: 12, borderRadius: 14, alignItems: 'center', minWidth: 86 },

  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#fff',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 20,
    paddingBottom: 32,
    zIndex: 40,
  },
  sheetThumbBox: {
    width: 82,
    height: 92,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  sheetVidBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: 'rgba(234,88,12,0.92)',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 5,
  },
  sheetZoomHint: {
    position: 'absolute',
    bottom: 5,
    right: 5,
    backgroundColor: 'rgba(17,24,39,0.65)',
    padding: 4,
    borderRadius: 6,
  },
  trimMiniTag: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  trimMiniTagTxt: { fontSize: 9.5, fontWeight: '800', color: '#92400E' },
  spotMiniTag: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  spotMiniTagTxt: { fontSize: 9.5, fontWeight: '800', color: '#065F46' },

  mmPickChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },
  mmPickChipOn: { backgroundColor: '#111827', borderColor: '#111827' },
  mmPickChipTxt: { fontSize: 11.5, fontWeight: '800', color: '#374151' },
  stepBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
  },
  unregAttachBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 9,
    paddingHorizontal: 11,
    paddingVertical: 8,
    marginBottom: 8,
  },
  sheetMemoInput: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 40,
    fontSize: 12,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 12,
  },

  warnBanner: {
    backgroundColor: '#fef3c7',
    color: '#b45309',
    padding: 9,
    borderRadius: 10,
    fontWeight: '700',
    fontSize: 12,
    marginBottom: 11,
  },
  folderChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    marginRight: 8,
  },
  folderTxt: { fontSize: 12.5, fontWeight: '800', color: '#4B5563' },
  cancelBtn: {
    flex: 1,
    backgroundColor: '#F3F4F6',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
  },
  primaryBtn: {
    backgroundColor: '#111827',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
  },
  primaryBtnTxt: { color: '#fff', fontSize: 15, fontWeight: '900' },

  fullLoadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15,23,42,0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    zIndex: 900,
    elevation: 900,
  },
  loadCard: { backgroundColor: '#fff', borderRadius: 22, padding: 26, width: '88%', alignItems: 'center' },
  fullReviewLayer: { ...StyleSheet.absoluteFillObject, backgroundColor: '#F8F9FA', zIndex: 500, elevation: 500 },
  revHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  filterBar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  tabPill: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: '#F3F4F6' },
  tabPillOn: { backgroundColor: '#111827' },
  tabPillTxt: { fontSize: 13, fontWeight: '800', color: '#4B5563' },
  photoCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: __R.IS_MINI ? 10 : 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  cleanThumbWrap: {
    width: __R.IS_MINI ? 82 : 100,
    height: __R.IS_MINI ? 98 : 118,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    position: 'relative',
  },
  photoNumTag: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: 'rgba(15,23,42,0.75)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  zoomHintTag: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#EA580C',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  okBadge: { backgroundColor: '#dcfce7', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  okBadgeTxt: { color: '#15803d', fontSize: 11, fontWeight: '900' },
  failBadge: { backgroundColor: '#fee2e2', alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  failBadgeTxt: { color: '#b91c1c', fontSize: 11, fontWeight: '900' },
  detectedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: '#F8F9FA',
  },
  inlineInputBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#111827',
    paddingHorizontal: __R.IS_MINI ? 9 : 12,
    paddingVertical: __R.IS_MINI ? 7 : 9,
    borderRadius: 8,
  },
  inlineRetryBtn: {
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingHorizontal: __R.IS_MINI ? 9 : 11,
    paddingVertical: __R.IS_MINI ? 7 : 9,
    borderRadius: 8,
    justifyContent: 'center',
  },
  inlineInputDrawer: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#EAECEF' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  revFooter: { backgroundColor: '#fff', padding: 16, borderTopWidth: 1, borderTopColor: '#EAECEF' },
  manualInput: {
    flex: 1,
    backgroundColor: '#F8F9FA',
    borderWidth: 1.5,
    borderColor: '#9CA3AF',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    fontWeight: '700',
    color: '#111827',
  },
  manualAddBtn: { backgroundColor: '#EA580C', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 10 },
  manualRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
});