import React, { useState, useContext, useEffect, useLayoutEffect } from 'react';
import { View, Text, TextInput, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator, ScrollView, Modal, KeyboardAvoidingView, Platform, SafeAreaView, Alert, TouchableWithoutFeedback } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppContext } from '../contexts/AppContext';
import { supabase } from '../../supabase';
import * as Haptics from 'expo-haptics';

import { Image } from 'expo-image'; 
import { useInfiniteQuery } from '@tanstack/react-query'; 

const LANGUAGES = [
  { code: 'KO', label: '한국어 (KO)' },
  { code: 'EN', label: 'English (EN)' },
  { code: 'JP', label: '日本語 (JP)' },
  { code: 'CN', label: '中文 (CN)' },
];

const CATEGORIES = ['ALL', 'Cotton', 'Poly', 'Nylon', 'Linen', 'Silk', 'Wool', 'Rayon', 'Blended'];
const SEASONS = ['All Season', 'S/S', 'F/W'];
const PATTERNS = ['Solid', 'Stripe', 'Check', 'Print', 'Jacquard', 'Lace', 'Embroidery'];
const USAGES = ['Top / Shirts', 'Bottom / Pants', 'Outer / Jacket', 'Dress', 'Lining'];
const STRETCHES = ['Non-Stretch', '2-Way', '4-Way'];
const ECO_FEATURES = ['Recycled', 'Organic', 'OEKO-TEX', 'GRS'];
const PAGE_SIZE = 30; 

const TEXTILE_SYNONYMS = {
  '면': ['Cotton'], '코튼': ['Cotton'],
  '폴리': ['Poly', 'Polyester'], '나일론': ['Nylon'],
  '스판': ['Polyurethane', 'PU', 'Spandex', 'Stretch', 'Elastane'], '텐션': ['Polyurethane', 'Stretch'],
  '마': ['Linen', 'Hemp', 'Ramie'], '모': ['Wool', 'Cashmere'], '실크': ['Silk'],
  '혼방': ['Blended', 'T/C', 'CVC', 'Poly/Cotton'], '다이마루': ['Knit', 'Jersey'],
  '쭈리': ['Terry', 'French Terry'], '시보리': ['Rib'], '우븐': ['Woven'],
  '친환경': ['Eco', 'Recycled', 'Organic', 'GRS', 'OEKO-TEX'],
};

export default function SearchScreen({ navigation }) {
  const { lang, setLang, t, translateComp, cart, updateCart, checkDuplicateArticle } = useContext(AppContext);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('ALL');
  const [isFilterVisible, setFilterVisible] = useState(false);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerLeft: () => (
        <TouchableOpacity style={[styles.langBtn, { marginLeft: 16 }]} onPress={() => setIsLangMenuOpen(true)}>
          <Ionicons name="globe-outline" size={16} color="#0f172a" />
          <Text style={styles.langBtnText}>{lang || 'KO'}</Text>
        </TouchableOpacity>
      ),
      headerRight: () => (
        <TouchableOpacity style={styles.headerCartBtn} onPress={() => navigation.navigate('장바구니')}>
          <Ionicons name="cart-outline" size={24} color="#0f172a" />
          {cart.length > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{cart.length}</Text>
            </View>
          )}
        </TouchableOpacity>
      ),
      headerTitle: '디지털 카탈로그',
      headerStyle: { shadowOpacity: 0, elevation: 0, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', backgroundColor: '#fff' },
      headerTitleStyle: { fontSize: 18, fontWeight: '900', color: '#0f172a' }
    });
  }, [navigation, cart, lang]);

  const [supplier, setSupplier] = useState('');
  const [activeSeason, setActiveSeason] = useState('');
  const [activePattern, setActivePattern] = useState('');
  const [activeUsage, setActiveUsage] = useState('');
  const [activeStretch, setActiveStretch] = useState('');
  const [activeEco, setActiveEco] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [targetWidth, setTargetWidth] = useState('');
  const [targetWeight, setTargetWeight] = useState('');

  const [queryFilters, setQueryFilters] = useState({
    search: '', category: 'ALL', supplier: '', season: '', pattern: '', usage: '', stretch: '', eco: '', minPrice: '', maxPrice: '', width: '', weight: ''
  });

  const [zoomImage, setZoomImage] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQueryFilters(prev => ({ ...prev, search: searchQuery }));
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchProducts = async ({ pageParam = 0 }) => {
    let qb = supabase.from('products').select('*');
    const f = queryFilters; 
    
    if (f.search && f.search.trim()) {
      const cleanTerm = f.search.trim();
      let searchKeywords = [cleanTerm];
      
      for (const [key, equivalents] of Object.entries(TEXTILE_SYNONYMS)) {
        if (cleanTerm.includes(key) || key.includes(cleanTerm)) {
          searchKeywords = [...searchKeywords, ...equivalents];
        }
      }
      searchKeywords = [...new Set(searchKeywords)];
      
      const orConditions = searchKeywords.map(k => 
        `article.ilike.%${k}%,comp.ilike.%${k}%,supplier.ilike.%${k}%,usage.ilike.%${k}%,pattern.ilike.%${k}%`
      ).join(',');
      qb = qb.or(orConditions);
    }

    if (f.category !== 'ALL') qb = qb.ilike('comp', `%${f.category}%`);
    if (f.supplier) qb = qb.ilike('supplier', `%${f.supplier}%`);
    if (f.season) qb = qb.ilike('season', `%${f.season}%`);
    if (f.pattern) qb = qb.ilike('pattern', `%${f.pattern}%`);
    if (f.usage) qb = qb.ilike('usage', `%${f.usage}%`);
    if (f.stretch) qb = qb.ilike('stretch', `%${f.stretch}%`);
    if (f.eco) qb = qb.ilike('eco', `%${f.eco}%`);
    if (f.minPrice) qb = qb.gte('price', parseInt(f.minPrice.replace(/[^0-9]/g, ''), 10));
    if (f.maxPrice) qb = qb.lte('price', parseInt(f.maxPrice.replace(/[^0-9]/g, ''), 10));
    if (f.width) qb = qb.ilike('width', `%${f.width}%`);
    if (f.weight) qb = qb.ilike('weight', `%${f.weight}%`);
    
    const from = pageParam * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    const { data, error } = await qb.range(from, to);
    
    if (error) throw new Error(error.message);
    
    return { data, nextPage: data.length === PAGE_SIZE ? pageParam + 1 : undefined };
  };

  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, status } = useInfiniteQuery({
    queryKey: ['products', queryFilters],
    queryFn: fetchProducts,
    getNextPageParam: (lastPage) => lastPage.nextPage,
  });

  const products = data ? data.pages.flatMap(page => page.data) : [];

  const handleCategoryPress = (cat) => {
    setActiveCategory(cat);
    setQueryFilters(prev => ({ ...prev, category: cat }));
  };

  const handleApplyFilters = () => {
    setFilterVisible(false);
    setQueryFilters({
      search: searchQuery, category: activeCategory, supplier, season: activeSeason, pattern: activePattern,
      usage: activeUsage, stretch: activeStretch, eco: activeEco, minPrice, maxPrice, width: targetWidth, weight: targetWeight
    });
  };

  const resetFilter = () => {
    setSupplier(''); setActiveSeason(''); setActivePattern(''); setActiveUsage('');
    setActiveStretch(''); setActiveEco(''); setMinPrice(''); setMaxPrice(''); setTargetWidth(''); setTargetWeight('');
  };

  const isFilterActive = supplier || activeSeason || activePattern || activeUsage || activeStretch || activeEco || minPrice || maxPrice || targetWidth || targetWeight;

  const handleToggleCart = (item) => {
    const isAlreadyInCart = cart.some(cartItem => cartItem.article === item.article);
    
    if (isAlreadyInCart) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Light);
      const newCart = cart.filter(cartItem => cartItem.article !== item.article);
      updateCart(newCart);
      return; 
    }

    const previousOrderDate = checkDuplicateArticle(item.article);

    if (previousOrderDate) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      Alert.alert(
        '중복 스와치 신청 확인',
        `${previousOrderDate}에 이미 스와치를 신청한 이력이 있는 품목입니다.\n\n장바구니에 정말 추가하시겠습니까?`,
        [
          { text: '취소', style: 'cancel' },
          { 
            text: '추가하기', 
            style: 'default',
            onPress: () => pushToCart(item) 
          }
        ]
      );
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      pushToCart(item);
    }
  };

  const pushToCart = (item) => {
    const newItem = { ...item, orderType: '스와치', inqPrice: false, inqStock: false, inqRestock: false, inqMoq: false, estYards: 1, project: '기본 보관함' };
    updateCart([...cart, newItem]);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#f8fafc' }}>
      
      <View style={styles.searchContainer}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={20} color="#94a3b8" style={{marginLeft: 4}} />
          <TextInput 
            style={styles.searchInput} 
            placeholder={t('search_placeholder') || "품번, 혼용률, 용도 검색"} 
            placeholderTextColor="#cbd5e1"
            value={searchQuery}
            onChangeText={setSearchQuery}
            clearButtonMode="while-editing"
          />
        </View>
        <TouchableOpacity style={styles.filterToggleBtn} onPress={() => { setFilterVisible(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}>
          <Ionicons name="options-outline" size={22} color="#0f172a" />
          {isFilterActive && <View style={styles.filterActiveBadge} />}
        </TouchableOpacity>
      </View>

      <View style={styles.filterScrollWrapper}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
          {CATEGORIES.map(cat => (
            <TouchableOpacity 
              key={cat} 
              style={[styles.filterChip, activeCategory === cat && styles.filterChipActive]} 
              onPress={() => { handleCategoryPress(cat); Haptics.selectionAsync(); }}
            >
              <Text style={[styles.filterChipText, activeCategory === cat && styles.filterChipTextActive]}>
                {cat === 'ALL' ? (t('all') || '전체') : cat}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {status === 'pending' ? (
        <ActivityIndicator color="#0f172a" size="large" style={{ marginTop: 100 }} />
      ) : products.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="search-outline" size={64} color="#e2e8f0" style={{marginBottom: 16}} />
          <Text style={styles.emptyText}>{t('empty') || '검색 결과가 없습니다.'}</Text>
        </View>
      ) : (
        <FlatList 
          data={products} 
          extraData={cart} 
          keyExtractor={(item, index) => `${item.id}-${index}`}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 20, paddingTop: 10 }}
          showsVerticalScrollIndicator={false}
          onEndReached={() => { if (hasNextPage) fetchNextPage(); }}
          onEndReachedThreshold={0.5}
          ListFooterComponent={isFetchingNextPage ? <ActivityIndicator color="#0f172a" size="small" style={{ marginVertical: 20 }} /> : null}
          renderItem={({ item }) => {
            const isAdded = cart.some(cartItem => cartItem.article === item.article);
            const hasPrice = item.price && item.price > 0;
            // 💡 현재 품목의 과거 스와치 주문 이력 확인
            const previousOrderDate = checkDuplicateArticle(item.article);

            return (
              <View style={styles.card}>
                <TouchableOpacity style={styles.thumbWrapper} activeOpacity={0.85} onPress={() => setZoomImage(item.thumb)}>
                  {item.thumb ? (
                    <Image source={{ uri: item.thumb }} style={styles.thumb} contentFit="cover" transition={200} />
                  ) : (
                    <View style={styles.fallbackThumb}>
                      <Text style={styles.fallbackThumbText}>{item.supplier ? item.supplier.substring(0, 2).toUpperCase() : 'O.T'}</Text>
                    </View>
                  )}
                  <View style={styles.zoomIconOverlay}><Ionicons name="expand-outline" size={14} color="#fff" /></View>
                </TouchableOpacity>

                <View style={styles.infoWrapper}>
                  <View style={styles.cardHeader}>
                    <Text style={styles.supplierText} numberOfLines={1}>{item.supplier || 'OBJECT'}</Text>
                    <Text style={styles.locBadge}>위치 {item.rack_location || 'A-12'}</Text>
                  </View>
                  <Text style={styles.article} numberOfLines={1}>{item.article}</Text>
                  
                  {/* 💡 [신규 추가] 카탈로그 리스트용 아주 작고 심플한 신청 이력 뱃지 */}
                  {previousOrderDate && (
                    <View style={styles.historyBadge}>
                      <Ionicons name="time" size={11} color="#64748b" />
                      <Text style={styles.historyBadgeText}>{previousOrderDate} 신청됨</Text>
                    </View>
                  )}

                  <Text style={styles.spec} numberOfLines={1}>{item.comp ? translateComp(item.comp) : t('compUnknown')}</Text>
                  <Text style={styles.specSub}>{item.weight || '-'}  |  Width {item.width || '-'}</Text>

                  <View style={styles.priceRow}>
                    {hasPrice ? (
                      <>
                        <Text style={styles.currencyText}>{item.currency || 'KRW'} </Text>
                        <Text style={styles.price}>{item.price.toLocaleString()}</Text>
                        <Text style={styles.unitText}> / {item.unit || 'M'}</Text>
                      </>
                    ) : (
                      <Text style={styles.price}>-</Text>
                    )}
                  </View>
                </View>

                <TouchableOpacity 
                  style={[styles.addBtn, isAdded && styles.addBtnActive]} 
                  onPress={() => handleToggleCart(item)}
                  activeOpacity={0.8}
                >
                  <Ionicons name={isAdded ? "checkmark" : "cart-outline"} size={16} color={isAdded ? "#fff" : "#0f172a"} />
                  <Text style={[styles.addBtnText, isAdded && styles.addBtnTextActive]}>{isAdded ? '담김' : '스와치'}</Text>
                </TouchableOpacity>
              </View>
            );
          }}
        />
      )}

      <Modal visible={isLangMenuOpen} transparent animationType="fade">
        <TouchableWithoutFeedback onPress={() => setIsLangMenuOpen(false)}>
          <View style={styles.langModalOverlay}>
            <View style={styles.langDropdownContainer}>
              {LANGUAGES.map((item) => (
                <TouchableOpacity
                  key={item.code}
                  style={[styles.langDropdownItem, lang === item.code && styles.langDropdownItemActive]}
                  onPress={() => {
                    setLang(item.code);
                    setIsLangMenuOpen(false);
                  }}
                >
                  <Text style={[styles.langDropdownText, lang === item.code && styles.langDropdownTextActive]}>
                    {item.label}
                  </Text>
                  {lang === item.code && <Ionicons name="checkmark" size={18} color="#0f172a" />}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      <Modal visible={!!zoomImage} transparent animationType="fade">
        <TouchableOpacity style={styles.fullImageContainer} onPress={() => setZoomImage(null)} activeOpacity={1}>
          <TouchableOpacity style={styles.closeFullImageBtn} onPress={() => setZoomImage(null)}>
            <Ionicons name="close" size={32} color="#fff" />
          </TouchableOpacity>
          {zoomImage && <Image source={{uri: zoomImage}} style={styles.fullImage} contentFit="contain" transition={200} />}
        </TouchableOpacity>
      </Modal>

      <Modal animationType="slide" transparent={true} visible={isFilterVisible}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('filter') || '상세 필터'}</Text>
              <TouchableOpacity onPress={() => setFilterVisible(false)} style={styles.closeBtn}>
                <Ionicons color="#0f172a" name="close" size={24} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={styles.modalScroll}>
              <Text style={styles.filterLabel}>{t('supplier') || '공급처 (브랜드)'}</Text>
              <TextInput onChangeText={setSupplier} placeholder="예: Object" placeholderTextColor="#cbd5e1" style={styles.filterInput} value={supplier} />

              <Text style={styles.filterLabel}>{t('season') || '시즌'}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                {SEASONS.map(season => (
                  <TouchableOpacity key={season} onPress={() => setActiveSeason(activeSeason === season ? '' : season)} style={[styles.subChip, activeSeason === season && styles.subChipActive]}>
                    <Text style={[styles.subChipText, activeSeason === season && { color: '#fff' }]}>{season}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.filterLabel}>{t('pattern') || '패턴'}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                {PATTERNS.map(pat => (
                  <TouchableOpacity key={pat} onPress={() => setActivePattern(activePattern === pat ? '' : pat)} style={[styles.subChip, activePattern === pat && styles.subChipActive]}>
                    <Text style={[styles.subChipText, activePattern === pat && { color: '#fff' }]}>{pat}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.filterLabel}>{t('usage') || '용도'}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                {USAGES.map(use => (
                  <TouchableOpacity key={use} onPress={() => setActiveUsage(activeUsage === use ? '' : use)} style={[styles.subChip, activeUsage === use && styles.subChipActive]}>
                    <Text style={[styles.subChipText, activeUsage === use && { color: '#fff' }]}>{use}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.filterLabel}>{t('stretch') || '스판'}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                {STRETCHES.map(stretch => (
                  <TouchableOpacity key={stretch} onPress={() => setActiveStretch(activeStretch === stretch ? '' : stretch)} style={[styles.subChip, activeStretch === stretch && styles.subChipActive]}>
                    <Text style={[styles.subChipText, activeStretch === stretch && { color: '#fff' }]}>{stretch}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.filterLabel}>{t('eco') || '친환경'}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                {ECO_FEATURES.map(eco => (
                  <TouchableOpacity key={eco} onPress={() => setActiveEco(activeEco === eco ? '' : eco)} style={[styles.subChip, activeEco === eco && styles.subChipActive]}>
                    <Text style={[styles.subChipText, activeEco === eco && { color: '#fff' }]}>{eco}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.filterLabel}>{t('price') || '가격'}</Text>
              <View style={styles.filterRow}>
                <TextInput keyboardType="numeric" onChangeText={setMinPrice} placeholder={t('min') || '최소'} placeholderTextColor="#cbd5e1" style={[styles.filterInput, { flex: 1 }]} value={minPrice} />
                <Text style={styles.waveText}>~</Text>
                <TextInput keyboardType="numeric" onChangeText={setMaxPrice} placeholder={t('max') || '최대'} placeholderTextColor="#cbd5e1" style={[styles.filterInput, { flex: 1 }]} value={maxPrice} />
              </View>

              <Text style={styles.filterLabel}>{t('width') || '폭'}</Text>
              <TextInput onChangeText={setTargetWidth} placeholder="58/60" placeholderTextColor="#cbd5e1" style={styles.filterInput} value={targetWidth} />
              <Text style={styles.filterLabel}>{t('weight') || '중량'}</Text>
              <TextInput onChangeText={setTargetWeight} placeholder="250g/sqm" placeholderTextColor="#cbd5e1" style={styles.filterInput} value={targetWeight} />
              <View style={{ height: 40 }} />
            </ScrollView>

            <SafeAreaView style={styles.modalActionWrapper}>
              <View style={styles.modalActionRow}>
                <TouchableOpacity onPress={resetFilter} style={styles.resetBtn}>
                  <Ionicons color="#475569" name="refresh" size={18} />
                  <Text style={styles.resetBtnText}>{t('reset') || '초기화'}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={handleApplyFilters} style={styles.applyBtn}>
                  <Text style={styles.applyBtnText}>{t('apply') || '적용하기'}</Text>
                </TouchableOpacity>
              </View>
            </SafeAreaView>
          </KeyboardAvoidingView>
        </View>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  langBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f1f5f9', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: '#e2e8f0', gap: 6 },
  langBtnText: { fontWeight: '800', fontSize: 13, color: '#0f172a' },
  headerCartBtn: { padding: 8, marginRight: 12, position: 'relative' },
  badge: { position: 'absolute', top: 4, right: 4, backgroundColor: '#ef4444', width: 18, height: 18, borderRadius: 9, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: '#fff' },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '900' },

  searchContainer: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, gap: 12, backgroundColor: '#fff', zIndex: 10 },
  searchBar: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', borderRadius: 16, paddingHorizontal: 12, height: 50, borderWidth: 1, borderColor: '#e2e8f0' },
  searchInput: { flex: 1, marginLeft: 8, fontSize: 15, color: '#0f172a', fontWeight: '600', height: '100%' },
  filterToggleBtn: { width: 50, height: 50, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', shadowColor: '#64748b', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 1, position: 'relative' },
  filterActiveBadge: { position: 'absolute', top: -2, right: -2, width: 12, height: 12, borderRadius: 6, backgroundColor: '#0f172a', borderWidth: 2, borderColor: '#fff' },

  filterScrollWrapper: { borderBottomWidth: 1, borderBottomColor: '#f1f5f9', backgroundColor: '#fff', paddingBottom: 12 },
  filterScroll: { paddingHorizontal: 16, gap: 8 },
  filterChip: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0' },
  filterChipActive: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  filterChipText: { fontSize: 13, fontWeight: '700', color: '#64748b' },
  filterChipTextActive: { color: '#fff' },

  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingBottom: 100 },
  emptyText: { fontSize: 15, color: '#94a3b8', fontWeight: '700' },

  card: { flexDirection: 'row', backgroundColor: '#fff', borderRadius: 20, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: '#e2e8f0', shadowColor: '#64748b', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.04, shadowRadius: 10, elevation: 2, position: 'relative' },
  thumbWrapper: { width: 90, height: 120, borderRadius: 14, overflow: 'hidden', backgroundColor: '#f1f5f9', marginRight: 16, justifyContent: 'center', alignItems: 'center' },
  thumb: { width: '100%', height: '100%' },
  fallbackThumb: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  fallbackThumbText: { fontSize: 24, fontWeight: '900', color: '#cbd5e1' },
  zoomIconOverlay: { position: 'absolute', bottom: 6, right: 6, backgroundColor: 'rgba(15,23,42,0.4)', padding: 5, borderRadius: 8 },
  
  infoWrapper: { flex: 1, justifyContent: 'center', paddingBottom: 10 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  supplierText: { fontSize: 11, color: '#94a3b8', fontWeight: '800', textTransform: 'uppercase', flex: 1 },
  locBadge: { fontSize: 10, color: '#94a3b8', fontWeight: '700' },
  
  article: { fontSize: 22, fontWeight: '900', color: '#0f172a', marginBottom: 6, letterSpacing: -0.5 },
  
  // 💡 [신규] 카탈로그 카드 내부 이력 뱃지 스타일
  historyBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f1f5f9', paddingHorizontal: 6, paddingVertical: 4, borderRadius: 6, marginBottom: 6, alignSelf: 'flex-start', gap: 4 },
  historyBadgeText: { fontSize: 10, fontWeight: '700', color: '#64748b' },

  spec: { fontSize: 13, color: '#475569', fontWeight: '700', marginBottom: 2 },
  specSub: { fontSize: 12, color: '#94a3b8', fontWeight: '500', marginBottom: 12 },
  
  priceRow: { flexDirection: 'row', alignItems: 'baseline' },
  price: { fontSize: 18, fontWeight: '900', color: '#0f172a' },
  currencyText: { fontSize: 11, fontWeight: '800', color: '#64748b' },
  unitText: { fontSize: 12, fontWeight: '600', color: '#94a3b8' },

  addBtn: { position: 'absolute', bottom: 14, right: 14, flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1', gap: 4 },
  addBtnActive: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  addBtnText: { fontSize: 13, fontWeight: '800', color: '#0f172a' },
  addBtnTextActive: { color: '#fff' },

  // 모달 스타일
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#ffffff', borderTopLeftRadius: 24, borderTopRightRadius: 24, height: '90%' }, 
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  modalTitle: { fontSize: 18, fontWeight: '900', color: '#0f172a' },
  closeBtn: { padding: 6, backgroundColor: '#f8fafc', borderRadius: 20 },
  modalScroll: { flex: 1, paddingHorizontal: 20, paddingTop: 10 }, 
  filterLabel: { fontSize: 13, fontWeight: '800', color: '#0f172a', marginBottom: 10, marginTop: 16 },
  filterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  waveText: { fontSize: 18, fontWeight: '700', color: '#cbd5e1', marginHorizontal: 12 },
  filterInput: { backgroundColor: '#f8fafc', borderRadius: 10, padding: 14, fontSize: 14, fontWeight: '600', color: '#0f172a', borderWidth: 1, borderColor: '#e2e8f0' },
  
  chipScroll: { marginBottom: 4 },
  subChip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: '#f8fafc', marginRight: 8, borderWidth: 1, borderColor: '#f1f5f9' },
  subChipActive: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  subChipText: { fontSize: 13, fontWeight: '700', color: '#64748b' },
  
  modalActionWrapper: { backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#f1f5f9' }, 
  modalActionRow: { flexDirection: 'row', paddingHorizontal: 20, paddingVertical: 16, gap: 10 },
  resetBtn: { flexDirection: 'row', flex: 1, backgroundColor: '#f1f5f9', paddingVertical: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 6 },
  resetBtnText: { color: '#475569', fontSize: 15, fontWeight: '800' },
  applyBtn: { flex: 2.2, backgroundColor: '#0f172a', paddingVertical: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  applyBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },

  fullImageContainer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'center', alignItems: 'center' },
  closeFullImageBtn: { position: 'absolute', top: Platform.OS === 'ios' ? 60 : 30, right: 20, zIndex: 10, padding: 10, backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 20 },
  fullImage: { width: '100%', height: '70%' },

  langModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'flex-start', alignItems: 'flex-start', paddingTop: 60, paddingLeft: 16 },
  langDropdownContainer: { backgroundColor: '#fff', borderRadius: 16, width: 170, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 12, elevation: 5, paddingVertical: 8, borderWidth: 1, borderColor: '#e2e8f0' },
  langDropdownItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16 },
  langDropdownItemActive: { backgroundColor: '#f8fafc' },
  langDropdownText: { fontSize: 14, fontWeight: '600', color: '#64748b' },
  langDropdownTextActive: { fontWeight: '900', color: '#0f172a' }
});