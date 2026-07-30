import React, { useState, useEffect, useContext, useRef } from 'react';
import { View, Text, TouchableOpacity, Alert, ScrollView, Animated, Dimensions, StyleSheet, ActivityIndicator } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { AppContext } from '../contexts/AppContext';
import { globalStyles as styles } from '../theme';
import FallbackThumbnail from '../components/FallbackThumbnail';
import { fetchThumbnailFromURL } from '../utils';
import { supabase } from '../../supabase'; 
import { Image } from 'expo-image';

// 💡 Google ML Kit 네이티브 바코드 스캐너 모듈 임포트
import BarcodeScanning from '@react-native-ml-kit/barcode-scanning';

const { height } = Dimensions.get('window');

const ScanScreen = ({ navigation }) => {
  const [permission, requestPermission] = useCameraPermissions();
  const { cart, updateCart, folders, checkDuplicateArticle } = useContext(AppContext); 
  const slideAnim = useRef(new Animated.Value(height)).current;
  
  const [scannedData, setScannedData] = useState(null);
  const [isScanning, setIsScanning] = useState(true);
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);
  const [selectedProject, setSelectedProject] = useState('기본 보관함');
  const [prevOrderDate, setPrevOrderDate] = useState(null);

  const closeSheet = () => {
    Animated.timing(slideAnim, { toValue: height, duration: 250, useNativeDriver: true }).start(() => {
      setScannedData(null);
      setPrevOrderDate(null);
      setIsScanning(true);
    });
  };

  useEffect(() => {
    const unsubscribe = navigation.addListener('blur', closeSheet);
    return unsubscribe;
  }, [navigation]);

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

  const processScannedData = async (data) => {
    let priceInfo = data.includes('|') ? (data.split('|')[3] ? data.split('|')[3].trim() : "") : "";
    let url = data.startsWith('http') ? data : "";
    let rawArticle = String(data).trim();
    if (rawArticle.includes('|')) rawArticle = rawArticle.split('|')[2] || rawArticle;
    let cleanUrl = rawArticle.split('?')[0].split('#')[0].replace(/\/$/, "").trim();
    let extractedCode = cleanUrl.split('/').pop() || cleanUrl; 
    let numPrice = Number(priceInfo.replace(/[^0-9]/g, ""));
    return { extractedCode, url, numPrice };
  };

  const handleScan = async ({ data }) => {
    if (!isScanning) return;
    setIsScanning(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    const { extractedCode, url, numPrice } = await processScannedData(data);
    const dupDate = checkDuplicateArticle ? checkDuplicateArticle(extractedCode) : null;
    setPrevOrderDate(dupDate);

    setScannedData({ 
      article: extractedCode, 
      priceNum: numPrice > 0 ? numPrice : 0,
      priceStr: "조회 중...", 
      url: url,
      thumb: null, 
      comp: "조회 중...",     
      weight: "...", 
      width: "...",   
      unit: 'M',
      currency: 'KRW'
    });

    Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true, tension: 50, friction: 8 }).start();

    supabase
      .from('products')
      .select('*')
      .eq('article', extractedCode)
      .single()
      .then(({ data: product }) => {
        setScannedData(prev => {
          if (!prev) return null;
          let finalPriceNum = product?.price || prev.priceNum;
          let finalPriceStr = product?.price 
            ? `${product?.currency || 'KRW'} ${product.price.toLocaleString()} / ${product?.unit || 'M'}` 
            : (prev.priceNum > 0 ? `₩ ${prev.priceNum.toLocaleString()}` : "-");

          return {
            ...prev,
            article: product?.article || prev.article,
            priceNum: finalPriceNum,
            priceStr: finalPriceStr,
            comp: product?.comp || "-",     
            weight: product?.weight || "-", 
            width: product?.width || "-",   
            unit: product?.unit || 'M',
            currency: product?.currency || 'KRW'
          };
        });
      });

    if (url) {
      fetchThumbnailFromURL(url).then(imageUrl => {
        if (imageUrl) {
          setScannedData(prev => prev ? { ...prev, thumb: imageUrl } : null);
        }
      });
    }
  };

  const pickImagesAndScan = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    
    let result = await ImagePicker.launchImageLibraryAsync({ 
      mediaTypes: ['images'], 
      allowsMultipleSelection: true, 
      quality: 1.0 // ML Kit은 고해상도일수록 작은 QR도 더 잘 잡습니다.
    });
    
    if (result.canceled) return;

    setIsBatchProcessing(true);
    let successItems = [];
    
    for (const asset of result.assets) {
      try {
        // 💡 통신(fetch) 코드를 제거하고 기기 자체의 ML Kit 비전 엔진 호출
        const barcodes = await BarcodeScanning.scan(asset.uri);
        
        // 한 사진 안에 여러 개의 QR코드가 있어도 모두 잡아냅니다.
        for (const barcode of barcodes) {
          if (barcode.value) {
            const qrData = barcode.value;
            const { extractedCode, numPrice } = await processScannedData(qrData);
            const { data: product } = await supabase.from('products').select('*').eq('article', extractedCode).single();
            
            successItems.push({
              article: product?.article || extractedCode,
              project: selectedProject,
              priceNum: product?.price || numPrice || 0,
              priceStr: product?.price ? `${product?.currency || 'KRW'} ${product.price.toLocaleString()} / ${product?.unit || 'M'}` : "",
              comp: product?.comp || "", 
              weight: product?.weight || "", 
              width: product?.width || "",
              estYards: 1, 
              unit: product?.unit || 'M', 
              currency: product?.currency || 'KRW',
              orderType: '스와치'
            });
          }
        }
      } catch (e) { 
        console.log('ML Kit 이미지 스캔 오류', e); 
      }
    }

    setIsBatchProcessing(false);
    
    if (successItems.length > 0) {
      // 중복을 제거하여 카트에 담습니다 (한 이미지에 같은 QR이 여러개 인식될 수 있음)
      const uniqueItems = Array.from(new Set(successItems.map(a => a.article)))
        .map(article => successItems.find(a => a.article === article));

      updateCart([...uniqueItems, ...cart]);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(
        '일괄 등록 완료 🚀', 
        `총 ${result.assets.length}장의 사진에서 ${uniqueItems.length}개의 원단 QR을 찾아 장바구니에 담았습니다.`, 
        [{ text: '장바구니 확인', onPress: () => navigation.navigate('Cart') }]
      );
    } else {
      Alert.alert('스캔 실패', '선택하신 사진들에서 QR코드를 찾을 수 없습니다.');
    }
  };

  const saveToCart = () => {
    if (cart.find(i => i.article === scannedData.article && i.project === selectedProject)) { 
      Alert.alert('알림', `이미 [${selectedProject}]에 담긴 스와치입니다.`); 
      return; 
    }

    const doSave = () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const newItem = { 
        ...scannedData, 
        project: selectedProject, 
        inqStock: false, inqRestock: false, inqMoq: false, estYards: 0,
        prevOrderDate: prevOrderDate
      };
      updateCart([newItem, ...cart]);
      closeSheet();
      Alert.alert('담기 완료!', `[${selectedProject}] 폴더에 저장되었습니다.`, [
        { text: '계속 스캔', style: 'cancel' },
        { text: '장바구니 이동', onPress: () => navigation.navigate('Cart') }
      ]);
    };

    if (prevOrderDate) {
      Alert.alert(
        '⚠️ 과거 신청 이력 안내',
        `이 스와치는 이미 과거(${prevOrderDate})에 신청하셨던 스와치입니다.\n다시 장바구니에 담으시겠습니까?`,
        [
          { text: '취소', style: 'cancel' },
          { text: '네, 다시 담기', onPress: doSave }
        ]
      );
    } else {
      doSave();
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: 'black' }}>
      <CameraView 
        style={StyleSheet.absoluteFillObject} 
        facing="back" 
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }} 
        onBarcodeScanned={(result) => {
          if (isScanning) {
            handleScan(result);
          }
        }} 
      />
      
      <View style={styles.scanOverlay} pointerEvents="none">
        <View style={styles.scanBox} />
        <Text style={styles.scanOverlayText}>원단 QR을 사각형 안에 맞춰주세요</Text>
      </View>

      {!scannedData && (
        <TouchableOpacity style={localStyles.galleryBtn} onPress={pickImagesAndScan} disabled={isBatchProcessing}>
          {isBatchProcessing ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="images-outline" size={24} color="#fff" />
              <Text style={localStyles.galleryBtnText}>앨범에서 다중 스캔</Text>
            </>
          )}
        </TouchableOpacity>
      )}

      <Animated.View style={[localStyles.bottomSheet, { transform: [{ translateY: slideAnim }] }]}>
        {scannedData && (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
            <View style={localStyles.handle} />
            
            {prevOrderDate && (
              <View style={localStyles.warningBox}>
                <Text style={localStyles.warningText}>
                  ⚠️ 안내: 고객님께서 {prevOrderDate}에 이미 신청하신 스와치입니다.
                </Text>
              </View>
            )}

            <View style={localStyles.headerContainer}>
              <View style={localStyles.imageWrapper}>
                {scannedData.thumb ? (
                  <Image source={{uri: scannedData.thumb}} style={localStyles.thumbnail} contentFit="cover" transition={200} />
                ) : (
                  <FallbackThumbnail size={84} />
                )}
              </View>
              
              <View style={localStyles.titleWrapper}>
                <Text style={localStyles.articleTitle} numberOfLines={1}>{scannedData.article}</Text>
                {scannedData.priceStr !== "" && (
                  <Text style={[localStyles.priceTitle, scannedData.priceStr === "조회 중..." && { color: '#94a3b8' }]}>
                    {scannedData.priceStr}
                  </Text>
                )}
              </View>
            </View>

            <View style={localStyles.specContainer}>
              <View style={localStyles.specRow}>
                <Text style={localStyles.specLabel}>혼용률</Text>
                <Text style={[localStyles.specValue, scannedData.comp === "조회 중..." && { color: '#94a3b8' }]}>{scannedData.comp || "-"}</Text>
              </View>
              <View style={localStyles.specRow}>
                <Text style={localStyles.specLabel}>중량</Text>
                <Text style={[localStyles.specValue, scannedData.weight === "..." && { color: '#94a3b8' }]}>{scannedData.weight || "-"}</Text>
              </View>
              <View style={[localStyles.specRow, { borderBottomWidth: 0 }]}>
                <Text style={localStyles.specLabel}>폭</Text>
                <Text style={[localStyles.specValue, scannedData.width === "..." && { color: '#94a3b8' }]}>{scannedData.width || "-"}</Text>
              </View>
            </View>

            <Text style={localStyles.sectionTitle}>저장할 프로젝트(폴더) 선택</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={localStyles.folderScroll}>
              {folders.map(proj => (
                <TouchableOpacity 
                  key={proj} 
                  onPress={() => setSelectedProject(proj)} 
                  style={[localStyles.projectChip, selectedProject === proj && localStyles.projectChipActive]}
                >
                  <Text style={[localStyles.projectChipText, selectedProject === proj && {color: '#ffffff'}]}>
                    {proj}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View style={localStyles.actionRow}>
              <TouchableOpacity style={localStyles.cancelBtn} onPress={closeSheet}>
                <Text style={localStyles.cancelBtnText}>취소</Text>
              </TouchableOpacity>
              <TouchableOpacity style={localStyles.addCartBtn} onPress={saveToCart}>
                <Text style={localStyles.addCartBtnText}>장바구니 담기 🛒</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        )}
      </Animated.View>
    </View>
  );
};

const localStyles = StyleSheet.create({
  galleryBtn: {
    position: 'absolute', bottom: 40, right: 20,
    backgroundColor: '#0f172a', flexDirection: 'row', alignItems: 'center',
    paddingVertical: 14, paddingHorizontal: 20, borderRadius: 30,
    shadowColor: '#000', shadowOpacity: 0.3, shadowOffset: { width: 0, height: 4 }, 
    shadowRadius: 6, elevation: 5,
  },
  galleryBtnText: { color: '#fff', fontWeight: '800', marginLeft: 8, fontSize: 15 },
  bottomSheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 32, borderTopRightRadius: 32,
    paddingHorizontal: 24, paddingTop: 12, paddingBottom: 30,
    maxHeight: '85%', shadowColor: '#000', shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1, shadowRadius: 12, elevation: 10,
  },
  handle: {
    width: 44, height: 5, backgroundColor: '#cbd5e1', 
    borderRadius: 3, alignSelf: 'center', marginBottom: 24,
  },
  warningBox: {
    backgroundColor: '#fef3c7', padding: 14, borderRadius: 12, 
    marginBottom: 20, borderLeftWidth: 4, borderLeftColor: '#f59e0b',
  },
  warningText: { color: '#b45309', fontWeight: '700', fontSize: 13, lineHeight: 18 },
  headerContainer: { flexDirection: 'row', alignItems: 'center', marginBottom: 28, gap: 16 },
  imageWrapper: {
    width: 84, height: 84, borderRadius: 16, 
    overflow: 'hidden', borderWidth: 1, borderColor: '#f1f5f9',
    backgroundColor: '#f8fafc', elevation: 2, shadowColor: '#000', 
    shadowOpacity: 0.05, shadowOffset: { width: 0, height: 2 }, shadowRadius: 4,
  },
  thumbnail: { width: '100%', height: '100%', resizeMode: 'cover' },
  titleWrapper: { flex: 1, justifyContent: 'center', alignItems: 'flex-start' },
  articleTitle: { fontSize: 26, fontWeight: '900', color: '#0f172a', marginBottom: 6, letterSpacing: -0.5 },
  priceTitle: { fontSize: 17, fontWeight: '800', color: '#4f46e5', letterSpacing: -0.5 },
  specContainer: {
    backgroundColor: '#f8fafc', borderRadius: 20, paddingHorizontal: 20, 
    paddingVertical: 8, marginBottom: 28, borderWidth: 1, borderColor: '#f1f5f9',
  },
  specRow: {
    flexDirection: 'row', justifyContent: 'space-between', 
    paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#e2e8f0',
  },
  specLabel: { fontSize: 14, color: '#64748b', fontWeight: '600' },
  specValue: { fontSize: 15, color: '#0f172a', fontWeight: '800' },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: '#334155', marginBottom: 14 },
  folderScroll: { marginBottom: 28 },
  projectChip: {
    paddingHorizontal: 20, paddingVertical: 12, borderRadius: 24, 
    backgroundColor: '#f1f5f9', marginRight: 10, borderWidth: 1, borderColor: 'transparent',
  },
  projectChipActive: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  projectChipText: { fontSize: 14, color: '#475569', fontWeight: '700' },
  actionRow: { flexDirection: 'row', gap: 12 },
  cancelBtn: {
    flex: 1, backgroundColor: '#f1f5f9', paddingVertical: 18, 
    borderRadius: 16, alignItems: 'center', justifyContent: 'center',
  },
  cancelBtnText: { color: '#475569', fontSize: 16, fontWeight: '700' },
  addCartBtn: {
    flex: 2.2, backgroundColor: '#0f172a', paddingVertical: 18, 
    borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#0f172a', shadowOpacity: 0.2, shadowOffset: { width: 0, height: 4 }, shadowRadius: 8, elevation: 4,
  },
  addCartBtnText: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
});

export default ScanScreen;