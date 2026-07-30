import React, { useContext, useEffect, useState, useCallback, useLayoutEffect } from 'react';
import { 
  View, 
  Text, 
  FlatList, 
  TouchableOpacity, 
  StyleSheet, 
  Modal, 
  ScrollView, 
  RefreshControl, 
  TextInput, 
  Alert, 
  KeyboardAvoidingView, 
  Platform, 
  SafeAreaView, 
  Share, 
  ActivityIndicator,
  TouchableWithoutFeedback 
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Postcode from '@actbase/react-daum-postcode';
import * as ImagePicker from 'expo-image-picker';
import { AppContext } from '../contexts/AppContext';
import FallbackThumbnail from '../components/FallbackThumbnail';
import { supabase } from '../../supabase';

import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import { useFocusEffect } from '@react-navigation/native';

const i18n = {
  KO: {
    tabActivity: '활동 기록', tabHistory: '발주·문의 내역', tabProfile: '정보 설정',
    company: '업체명 (Company)', name: '담당자명 (Name)', phone: '연락처 (Phone)', address: '수령 주소지 (Address)',
    searchAddr: '주소 검색', saveBtn: '프로필 업데이트', logout: '로그아웃', reqDetail: '요청 상세 내역'
  },
  EN: {
    tabActivity: 'Activity', tabHistory: 'Orders', tabProfile: 'Settings',
    company: 'Company', name: 'Name', phone: 'Phone', address: 'Shipping Address',
    searchAddr: 'Search Address', saveBtn: 'Update Profile', logout: 'Logout', reqDetail: 'Order Details'
  },
  JP: {
    tabActivity: '活動記録', tabHistory: '発注・問い合わせ', tabProfile: '情報設定',
    company: '会社名 (Company)', name: '担当者名 (Name)', phone: '連絡先 (Phone)', address: '配送先住所 (Address)',
    searchAddr: '住所検索', saveBtn: 'プロフィール更新', logout: 'ログアウト', reqDetail: '注文詳細'
  },
  CN: {
    tabActivity: '动态记录', tabHistory: '订单·咨询', tabProfile: '信息设置',
    company: '公司名称 (Company)', name: '联系人 (Name)', phone: '联系电话 (Phone)', address: '收货地址 (Address)',
    searchAddr: '搜索地址', saveBtn: '更新个人资料', logout: '退出登录', reqDetail: '订单详情'
  }
};

const LANGUAGES = [
  { code: 'KO', label: '한국어 (KO)' },
  { code: 'EN', label: 'English (EN)' },
  { code: 'JP', label: '日本語 (JP)' },
  { code: 'CN', label: '中文 (CN)' },
];

const getTimeAgo = (dateString) => {
  const now = new Date();
  const past = new Date(dateString);
  const diffMin = Math.floor((now.getTime() - past.getTime()) / 60000);
  if (diffMin < 1) return '방금';
  if (diffMin < 60) return `${diffMin}분`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}시간`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay}일`;
  return past.toLocaleDateString('ko-KR');
};

export default function HistoryScreen({ navigation }) {
  // 💡 translateComp 추가 추출
  const { profile, logout, lang, setLang, translateComp } = useContext(AppContext);
  const t = i18n[lang || 'KO'] || i18n.KO; 

  const [activeTab, setActiveTab] = useState(t.tabHistory); 
  const [refreshing, setRefreshing] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState(null); 
  const [isAddressModalVisible, setAddressModalVisible] = useState(false);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);

  const [editCompany, setEditCompany] = useState('');
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  
  const [displayCompany, setDisplayCompany] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [avatarUri, setAvatarUri] = useState(null); 
  const [isUpdating, setIsUpdating] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerLeft: () => (
        <TouchableOpacity style={[styles.langBtn, { marginLeft: 16 }]} onPress={() => setIsLangMenuOpen(true)}>
          <Ionicons name="globe-outline" size={16} color="#0f172a" />
          <Text style={styles.langBtnText}>{lang || 'KO'}</Text>
          <Ionicons name="chevron-down" size={12} color="#64748b" />
        </TouchableOpacity>
      ),
      headerRight: () => (
        <TouchableOpacity style={{ padding: 8, marginRight: 12 }} onPress={logout}>
          <Ionicons name="log-out-outline" size={22} color="#64748b" />
        </TouchableOpacity>
      ),
      headerTitle: '마이 라운지',
      headerStyle: { shadowOpacity: 0, elevation: 0, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', backgroundColor: '#fff' },
      headerTitleStyle: { fontSize: 18, fontWeight: '900', color: '#0f172a' }
    });
  }, [navigation, lang, logout]);

  const { data: myPosts = [], isLoading: loadingPosts, refetch: refetchPosts } = useQuery({
    queryKey: ['myPosts', profile?.name],
    queryFn: async () => {
      if (!profile?.name) return [];
      const { data, error } = await supabase.from('community_posts').select('*').eq('author_name', profile.name).order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return data || [];
    },
    enabled: !!profile?.name, 
  });

  const { data: historyData = [], isLoading: loadingHistory, refetch: refetchHistory, error: historyError } = useQuery({
    queryKey: ['history', profile?.id],
    queryFn: async () => {
      if (!profile?.id) return [];
      
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .eq('profile_id', profile.id)
        .order('created_at', { ascending: false });
        
      if (error) throw new Error(error.message);
      return data || [];
    },
    enabled: !!profile?.id,
    retry: false 
  });

  useEffect(() => { 
    if (profile) {
      setDisplayCompany(profile.company || '');
      setDisplayName(profile.name || '');
      setEditCompany(profile.company || '');
      setEditName(profile.name || '');
      setEditPhone(profile.phone || '');
      setEditAddress(profile.address || '');
      setAvatarUri(profile.avatar_url || null);
    }
  }, [profile]);

  useFocusEffect(
    useCallback(() => {
      if (profile?.id) refetchHistory();
      if (profile?.name) refetchPosts();
    }, [profile?.id, profile?.name])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([refetchPosts(), refetchHistory()]);
    setRefreshing(false);
  };

  const handlePickAvatar = async () => {
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.2, 
      base64: true, 
    });
    
    if (!result.canceled && result.assets && result.assets[0].base64) {
      const base64Img = `data:image/jpeg;base64,${result.assets[0].base64}`;
      setAvatarUri(base64Img); 
      
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { error } = await supabase
            .from('profiles')
            .update({ avatar_url: base64Img })
            .eq('id', user.id);
            
          if (error && error.message.includes("Could not find the 'avatar_url' column")) {
            console.warn("Supabase profiles 테이블에 'avatar_url' 컬럼이 없어 DB 저장은 생략합니다.");
          }
        }
      } catch (e) {
        console.log("프로필 이미지 즉시 저장 오류:", e);
      }
    }
  };

  const handleSaveProfile = async () => {
    if (!editCompany.trim() || !editName.trim()) {
      Alert.alert('알림', '업체명과 담당자명을 입력해주세요.');
      return;
    }
    
    setIsUpdating(true);
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) throw new Error("로그인 세션을 찾을 수 없습니다.");

      const { error } = await supabase
        .from('profiles')
        .update({ 
          company: editCompany, 
          name: editName, 
          phone: editPhone, 
          address: editAddress
        })
        .eq('id', user.id);

      if (error) throw error;
      
      setDisplayCompany(editCompany);
      setDisplayName(editName);
      Alert.alert('완료', '프로필 정보가 성공적으로 반영되었습니다.');
      setActiveTab(t.tabHistory); 
    } catch (error) {
      Alert.alert('업데이트 실패', error.message);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleShareProfile = async () => {
    try {
      await Share.share({ message: `[Tex Lounge]\n업체명: ${displayCompany}\n담당자: ${displayName}\n연락처: ${editPhone}` });
    } catch (error) {
      console.log(error);
    }
  };

  const getStatusInfo = (status) => {
    if (status === '발송 완료') return { bg: '#dcfce7', text: '#166534', icon: 'checkmark-circle' };
    if (status === '처리 중' || status === '접수 완료' || status === '접수 대기') return { bg: '#eff6ff', text: '#1d4ed8', icon: 'time-outline' };
    return { bg: '#f1f5f9', text: '#475569', icon: 'document-text-outline' }; 
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#f8fafc' }}>
      
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        
        <View style={styles.profileCard}>
          <View style={styles.profileRow}>
            <View style={styles.profileInfo}>
              <Text style={styles.companyName} numberOfLines={1}>{displayCompany || '고객사 명'}</Text>
              <Text style={styles.userName}>{displayName || '담당자'}</Text>
              
              <View style={styles.statsRow}>
                <View style={styles.stackedAvatars}>
                  <View style={[styles.miniAvatar, { zIndex: 3, backgroundColor: '#0f172a' }]}><Text style={styles.miniAvatarText}>O</Text></View>
                  <View style={[styles.miniAvatar, { zIndex: 2, left: -8, backgroundColor: '#334155' }]}><Text style={styles.miniAvatarText}>B</Text></View>
                  <View style={[styles.miniAvatar, { zIndex: 1, left: -16, backgroundColor: '#64748b' }]}><Text style={styles.miniAvatarText}>J</Text></View>
                </View>
                <Text style={styles.statsText}>누적 발주 <Text style={{fontWeight: '800', color: '#0f172a'}}>{historyData?.length || 0}</Text>건</Text>
              </View>
            </View>

            <TouchableOpacity style={styles.mainAvatarBox} onPress={handlePickAvatar} activeOpacity={0.85}>
              <View style={styles.mainAvatar}>
                {avatarUri ? (
                  <Image source={{ uri: avatarUri }} style={styles.avatarImage} contentFit="cover" transition={200} />
                ) : (
                  <Text style={styles.mainAvatarText}>{displayCompany ? displayCompany.charAt(0).toUpperCase() : 'C'}</Text>
                )}
              </View>
              <View style={styles.avatarBadge}><Ionicons name="camera" size={12} color="#fff" /></View>
            </TouchableOpacity>
          </View>

          <View style={styles.actionBtnRow}>
            <TouchableOpacity style={styles.actionBtn} onPress={() => setActiveTab(t.tabProfile)} activeOpacity={0.8}>
              <Ionicons name="pencil-outline" size={16} color="#0f172a" />
              <Text style={styles.actionBtnText}>프로필 편집</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionBtn} onPress={handleShareProfile} activeOpacity={0.8}>
              <Ionicons name="share-social-outline" size={16} color="#0f172a" />
              <Text style={styles.actionBtnText}>명함 공유</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.tabContainer}>
          {[t.tabHistory, t.tabActivity, t.tabProfile].map(tab => (
            <TouchableOpacity key={tab} style={[styles.tabBtn, activeTab === tab && styles.tabBtnActive]} onPress={() => setActiveTab(tab)}>
              <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>{tab}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {activeTab === t.tabHistory && (
          <View style={styles.tabContent}>
            {historyError ? (
              <View style={styles.emptyContent}>
                 <Ionicons name="alert-circle-outline" size={40} color="#ef4444" style={{marginBottom: 12}} />
                 <Text style={[styles.emptyText, { color: '#ef4444' }]}>데이터 조회 중 오류가 발생했습니다.</Text>
                 <Text style={{ fontSize: 12, color: '#ef4444', marginTop: 4 }}>{historyError.message}</Text>
              </View>
            ) : loadingHistory ? (
              <ActivityIndicator size="large" color="#0f172a" style={{marginTop: 60}} />
            ) : (!historyData || historyData.length === 0) ? (
              <View style={styles.emptyContent}>
                <View style={styles.emptyIconBox}><Ionicons name="receipt-outline" size={32} color="#94a3b8" /></View>
                <Text style={styles.emptyText}>접수된 내역이 없습니다.</Text>
              </View>
            ) : (
              (historyData || []).map((item, idx) => {
                const itemsList = typeof item?.items === 'string' ? JSON.parse(item.items) : (item?.items || []);
                const statusInfo = getStatusInfo(item?.status || '접수 대기');
                
                let swatchCount = 0;
                let yardCount = 0;
                itemsList.forEach(cur => {
                  if (cur.orderType === '스와치') swatchCount += 1;
                  else yardCount += (cur.estYards || 1);
                });
                
                let orderMetaText = '';
                if (yardCount > 0 && swatchCount > 0) orderMetaText = `샘플/메인 ${yardCount} YD, 스와치 ${swatchCount}장`;
                else if (yardCount > 0) orderMetaText = `총 ${yardCount} YD 신청`;
                else orderMetaText = `총 ${swatchCount} 장 신청`;

                const displayArticles = itemsList.slice(0, 4);
                const remainingCount = itemsList.length - 4;
                
                return (
                  <TouchableOpacity key={idx} style={styles.orderCard} onPress={() => setSelectedOrder(item)} activeOpacity={0.85}>
                    <View style={styles.orderCardHeader}>
                      <Text style={styles.orderDate}>{item?.created_at ? new Date(item.created_at).toLocaleDateString('ko-KR') : ''}</Text>
                      <View style={[styles.statusBadge, { backgroundColor: statusInfo.bg }]}>
                        <Ionicons name={statusInfo.icon} size={12} color={statusInfo.text} />
                        <Text style={[styles.statusText, { color: statusInfo.text }]}>{item?.status || '접수 대기'}</Text>
                      </View>
                    </View>
                    
                    <View style={styles.orderCardBody}>
                      <View style={styles.orderCardContent}>
                        <Text style={styles.orderSummary} numberOfLines={1}>
                          {itemsList[0]?.article || '상품'} {itemsList.length > 1 ? `외 ${itemsList.length - 1}건` : ''}
                        </Text>
                        <Text style={styles.orderMeta}>{orderMetaText}</Text>
                        
                        <View style={styles.articleChipContainer}>
                          {displayArticles.map((prod, i) => (
                            <View key={i} style={styles.articleChip}>
                              <Text style={styles.articleChipText} numberOfLines={1}>{prod.article}</Text>
                            </View>
                          ))}
                          {remainingCount > 0 && (
                            <View style={[styles.articleChip, styles.articleChipMore]}>
                              <Text style={styles.articleChipMoreText}>+{remainingCount}</Text>
                            </View>
                          )}
                        </View>
                      </View>
                      <View style={styles.orderCardAction}>
                        <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        )}

        {activeTab === t.tabActivity && (
          <View style={styles.tabContent}>
            {loadingPosts ? (
              <ActivityIndicator size="large" color="#0f172a" style={{marginTop: 60}} />
            ) : (!myPosts || myPosts.length === 0) ? (
              <View style={styles.emptyContent}>
                <View style={styles.emptyIconBox}><Ionicons name="chatbubbles-outline" size={32} color="#94a3b8" /></View>
                <Text style={styles.emptyText}>작성하신 스레드가 없습니다.</Text>
              </View>
            ) : (
              (myPosts || []).map((post) => (
                <TouchableOpacity key={post.id} style={styles.activityCard} onPress={() => navigation.navigate('PostDetail', { post })} activeOpacity={0.85}>
                  <View style={styles.activityHeader}>
                    <Text style={styles.activityCategory}>@{post.category || '자유게시판'}</Text>
                    <Text style={styles.activityDate}>{getTimeAgo(post.created_at)}</Text>
                  </View>
                  <Text style={styles.activityContent} numberOfLines={2}>{post.content}</Text>
                </TouchableOpacity>
              ))
            )}
          </View>
        )}

        {activeTab === t.tabProfile && (
          <View style={styles.formContainer}>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>{t.company}</Text>
              <TextInput style={styles.input} value={editCompany} onChangeText={setEditCompany} placeholder="회사명을 입력하세요" placeholderTextColor="#94a3b8" />
            </View>
            
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>{t.name}</Text>
              <TextInput style={styles.input} value={editName} onChangeText={setEditName} placeholder="담당자명을 입력하세요" placeholderTextColor="#94a3b8" />
            </View>
            
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>{t.phone}</Text>
              <TextInput style={styles.input} value={editPhone} onChangeText={setEditPhone} placeholder="연락처를 입력하세요" keyboardType="phone-pad" placeholderTextColor="#94a3b8" />
            </View>
            
            <View style={styles.inputGroup}>
              <View style={styles.addressHeaderRow}>
                <Text style={styles.inputLabel}>{t.address}</Text>
                <TouchableOpacity style={styles.searchAddressBtn} onPress={() => setAddressModalVisible(true)} activeOpacity={0.8}>
                  <Ionicons name="search" size={14} color="#0f172a" />
                  <Text style={styles.searchAddressText}>{t.searchAddr}</Text>
                </TouchableOpacity>
              </View>
              <TextInput style={[styles.input, {height: 80, textAlignVertical: 'top', paddingTop: 14}]} value={editAddress} onChangeText={setEditAddress} placeholder="주소를 검색해주세요" multiline placeholderTextColor="#94a3b8" />
            </View>
            
            <TouchableOpacity style={styles.saveBtn} onPress={handleSaveProfile} disabled={isUpdating} activeOpacity={0.85}>
              {isUpdating ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.saveBtnText}>{t.saveBtn}</Text>}
            </TouchableOpacity>
            <View style={{height: 40}} />
          </View>
        )}
      </ScrollView>

      <Modal visible={!!isLangMenuOpen} transparent animationType="fade">
        <TouchableWithoutFeedback onPress={() => setIsLangMenuOpen(false)}>
          <View style={styles.modalOverlayLang}>
            <View style={styles.dropdownContainer}>
              {LANGUAGES.map((item) => (
                <TouchableOpacity key={item.code} style={[styles.dropdownItem, lang === item.code && styles.dropdownItemActive]} onPress={() => { setLang(item.code); setIsLangMenuOpen(false); }}>
                  <Text style={[styles.dropdownText, lang === item.code && styles.dropdownTextActive]}>{item.label}</Text>
                  {lang === item.code && <Ionicons name="checkmark" size={18} color="#0f172a" />}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      <Modal visible={!!isAddressModalVisible} animationType="slide" transparent={false}>
        <SafeAreaView style={styles.addressModalContainer}>
          <View style={styles.addressModalHeader}>
            <Text style={styles.addressModalTitle}>{t.searchAddr}</Text>
            <TouchableOpacity onPress={() => setAddressModalVisible(false)} style={styles.closeIconBtn}><Ionicons name="close" size={28} color="#0f172a" /></TouchableOpacity>
          </View>
          <Postcode style={{ flex: 1, width: '100%' }} jsOptions={{ animation: true }} onSelected={(data) => { setEditAddress(data.address); setAddressModalVisible(false); }} />
        </SafeAreaView>
      </Modal>

      <Modal visible={!!selectedOrder} animationType="slide" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>{t.reqDetail}</Text>
                <Text style={styles.modalDate}>{selectedOrder?.created_at && new Date(selectedOrder.created_at).toLocaleString('ko-KR')}</Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedOrder(null)} style={styles.closeCircleBtn}><Ionicons name="close" size={22} color="#0f172a" /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} style={styles.detailScroll} contentContainerStyle={{paddingBottom: 40}}>
              {(selectedOrder ? (typeof selectedOrder.items === 'string' ? JSON.parse(selectedOrder.items) : selectedOrder.items) : []).map((prod, idx) => {
                // 💡 [수정] 모달 안에서도 서치스크린처럼 단가 및 스펙 디테일 표시
                const hasPrice = (prod?.priceNum || prod?.price) > 0;
                const displayPrice = prod?.priceNum || prod?.price;

                return (
                  <View key={idx} style={styles.detailItemCard}>
                    <View style={styles.detailThumbWrapper}>
                      {prod?.thumb ? <Image source={{uri: prod.thumb}} style={styles.thumbImage} contentFit="cover" /> : <FallbackThumbnail size={64} />}
                    </View>
                    
                    <View style={styles.detailInfo}>
                      <View style={styles.detailMetaRow}>
                        <Text style={styles.detailSupplier}>{prod?.supplier || 'OBJECT'}</Text>
                        <Text style={styles.detailTypeBadge}>{prod?.orderType || '스와치'}</Text>
                      </View>
                      
                      <Text style={styles.detailArticle} numberOfLines={1}>{prod?.article}</Text>
                      
                      {/* 💡 추가된 원단 디테일 (혼용률, 중량, 폭, 단가) */}
                      <Text style={styles.detailSpec} numberOfLines={1}>{prod?.comp ? translateComp(prod.comp) : '-'}</Text>
                      <Text style={styles.detailSpecSub}>{prod?.weight || '-'}  |  Width {prod?.width || '-'}</Text>
                      
                      <View style={styles.detailPriceRow}>
                        {hasPrice ? (
                          <>
                            <Text style={styles.detailCurrencyText}>{prod?.currency || 'KRW'} </Text>
                            <Text style={styles.detailPrice}>{Number(displayPrice).toLocaleString()}</Text>
                            <Text style={styles.detailUnitText}> / {prod?.unit || 'M'}</Text>
                          </>
                        ) : (
                          <Text style={styles.detailPrice}>-</Text>
                        )}
                      </View>
                    </View>

                    <View style={styles.detailQty}>
                      <Text style={styles.detailQtyText}>{prod?.orderType === '스와치' ? '1 장' : `${prod?.estYards || 0} ${prod?.unit || 'YD'}`}</Text>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  langBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f1f5f9', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: '#e2e8f0', gap: 6 },
  langBtnText: { fontWeight: '800', fontSize: 13, color: '#0f172a' },
  
  profileCard: { backgroundColor: '#fff', marginHorizontal: 16, marginTop: 16, marginBottom: 16, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: '#e2e8f0', shadowColor: '#64748b', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.04, shadowRadius: 10, elevation: 2 },
  profileRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  profileInfo: { flex: 1, paddingRight: 16 },
  companyName: { fontSize: 22, fontWeight: '900', color: '#0f172a', letterSpacing: -0.5 },
  userName: { fontSize: 14, color: '#64748b', marginTop: 3, fontWeight: '600' },
  statsRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  stackedAvatars: { flexDirection: 'row', alignItems: 'center' },
  miniAvatar: { width: 20, height: 20, borderRadius: 10, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: '#fff' },
  miniAvatarText: { color: '#fff', fontSize: 9, fontWeight: '900' },
  statsText: { fontSize: 13, color: '#64748b', marginLeft: -4, fontWeight: '600' },
  
  mainAvatarBox: { position: 'relative' },
  mainAvatar: { width: 70, height: 70, borderRadius: 35, backgroundColor: '#f1f5f9', justifyContent: 'center', alignItems: 'center', overflow: 'hidden', borderWidth: 1, borderColor: '#e2e8f0' }, 
  avatarImage: { width: '100%', height: '100%' },
  mainAvatarText: { fontSize: 28, fontWeight: '900', color: '#cbd5e1' },
  avatarBadge: { position: 'absolute', bottom: -2, right: -2, backgroundColor: '#0f172a', width: 24, height: 24, borderRadius: 12, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: '#fff' },
  
  actionBtnRow: { flexDirection: 'row', gap: 10 },
  actionBtn: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingVertical: 12, borderRadius: 12, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#f1f5f9', gap: 6 },
  actionBtnText: { fontSize: 14, fontWeight: '700', color: '#0f172a' },

  tabContainer: { flexDirection: 'row', paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#e2e8f0', marginBottom: 16, backgroundColor: '#fff' },
  tabBtn: { flex: 1, paddingVertical: 14, alignItems: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1 },
  tabBtnActive: { borderBottomColor: '#0f172a' },
  tabText: { fontSize: 15, fontWeight: '600', color: '#94a3b8' },
  tabTextActive: { color: '#0f172a', fontWeight: '900' },

  tabContent: { paddingHorizontal: 16, paddingBottom: 40 },
  
  emptyContent: { paddingVertical: 80, alignItems: 'center' },
  emptyIconBox: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#f1f5f9', justifyContent: 'center', alignItems: 'center', marginBottom: 14 },
  emptyText: { fontSize: 15, color: '#64748b', fontWeight: '700' },
  
  activityCard: { backgroundColor: '#fff', padding: 16, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 12, shadowColor: '#64748b', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.03, shadowRadius: 5, elevation: 1 },
  activityHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  activityCategory: { fontSize: 13, color: '#3b82f6', fontWeight: '800' },
  activityDate: { fontSize: 12, color: '#94a3b8', fontWeight: '500' },
  activityContent: { fontSize: 15, color: '#0f172a', lineHeight: 22 },
  
  orderCard: { backgroundColor: '#fff', padding: 18, borderRadius: 18, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 14, shadowColor: '#64748b', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 10, elevation: 3 },
  orderCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  orderDate: { fontSize: 13, color: '#64748b', fontWeight: '700' },
  statusBadge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, gap: 4 },
  statusText: { fontSize: 12, fontWeight: '800' },
  orderCardBody: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderCardContent: { flex: 1, paddingRight: 10 },
  orderSummary: { fontSize: 18, fontWeight: '900', color: '#0f172a', marginBottom: 4 },
  orderMeta: { fontSize: 13, color: '#64748b', fontWeight: '600' },
  orderCardAction: { justifyContent: 'center', alignItems: 'center', paddingLeft: 4 },
  
  articleChipContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  articleChip: { backgroundColor: '#f8fafc', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: '#e2e8f0' },
  articleChipText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  articleChipMore: { backgroundColor: '#f1f5f9', borderColor: '#f1f5f9' },
  articleChipMoreText: { fontSize: 11, fontWeight: '800', color: '#64748b' },

  formContainer: { paddingHorizontal: 16, paddingBottom: 20 },
  inputGroup: { marginBottom: 16 },
  inputLabel: { fontSize: 13, fontWeight: '800', color: '#0f172a', marginBottom: 8 },
  input: { backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 16, height: 52, fontSize: 15, color: '#0f172a', borderWidth: 1, borderColor: '#e2e8f0' },
  addressHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  searchAddressBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f1f5f9', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', gap: 4 },
  searchAddressText: { color: '#0f172a', fontSize: 12, fontWeight: '800' },
  saveBtn: { backgroundColor: '#0f172a', height: 56, borderRadius: 14, justifyContent: 'center', alignItems: 'center', marginTop: 12, shadowColor: '#0f172a', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 8, elevation: 3 },
  saveBtnText: { color: '#fff', fontSize: 16, fontWeight: '900' },

  addressModalContainer: { flex: 1, backgroundColor: '#fff', paddingTop: Platform.OS === 'ios' ? 40 : 0 },
  addressModalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  addressModalTitle: { fontSize: 18, fontWeight: '900', color: '#0f172a' },
  closeIconBtn: { padding: 4, backgroundColor: '#f8fafc', borderRadius: 20 },

  modalOverlayLang: { flex: 1, backgroundColor: 'rgba(15,23,42,0.4)', justifyContent: 'flex-start', alignItems: 'flex-start', paddingTop: 60, paddingLeft: 16 },
  dropdownContainer: { backgroundColor: '#fff', borderRadius: 16, width: 170, elevation: 5, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 10, paddingVertical: 8, borderWidth: 1, borderColor: '#e2e8f0' },
  dropdownItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16 },
  dropdownItemActive: { backgroundColor: '#f8fafc' },
  dropdownText: { fontSize: 14, fontWeight: '600', color: '#64748b' },
  dropdownTextActive: { fontWeight: '900', color: '#0f172a' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '85%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 24, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  modalTitle: { fontSize: 18, fontWeight: '900', color: '#0f172a', marginBottom: 2 },
  modalDate: { fontSize: 13, fontWeight: '600', color: '#64748b' },
  closeCircleBtn: { padding: 6, backgroundColor: '#f8fafc', borderRadius: 20 },
  detailScroll: { paddingHorizontal: 20, paddingTop: 16 },
  
  // 💡 모달 안쪽 리스트 스타일 보완
  detailItemCard: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  detailThumbWrapper: { width: 68, height: 90, borderRadius: 10, overflow: 'hidden', backgroundColor: '#f1f5f9', marginRight: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  thumbImage: { width: '100%', height: '100%' },
  detailInfo: { flex: 1 },
  detailMetaRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 3, gap: 6 },
  detailSupplier: { fontSize: 10, fontWeight: '800', color: '#94a3b8' },
  detailTypeBadge: { fontSize: 10, fontWeight: '800', color: '#0f172a', backgroundColor: '#f1f5f9', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  detailArticle: { fontSize: 16, fontWeight: '900', color: '#0f172a', marginBottom: 2 },
  detailSpec: { fontSize: 12, color: '#475569', fontWeight: '700', marginTop: 2 },
  detailSpecSub: { fontSize: 11, color: '#94a3b8', fontWeight: '500', marginTop: 2, marginBottom: 6 },
  
  detailPriceRow: { flexDirection: 'row', alignItems: 'baseline' },
  detailPrice: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  detailCurrencyText: { fontSize: 10, fontWeight: '800', color: '#64748b' },
  detailUnitText: { fontSize: 11, fontWeight: '600', color: '#94a3b8' },

  detailQty: { backgroundColor: '#f8fafc', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', marginLeft: 10 },
  detailQtyText: { fontSize: 14, fontWeight: '900', color: '#0f172a' }
});