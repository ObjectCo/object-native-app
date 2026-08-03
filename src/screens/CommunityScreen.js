import * as ImageManipulator from 'expo-image-manipulator';
import React, { useContext, useState, useRef } from 'react';
import { 
  View, Text, StyleSheet, FlatList, TouchableOpacity, ScrollView, 
  SafeAreaView, TextInput, Modal, KeyboardAvoidingView, Platform, 
  Alert, ActivityIndicator, Switch, Share, Linking, Animated, 
  TouchableWithoutFeedback, Dimensions 
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
// 💡 이미지 업로드를 위한 패키지 추가
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';

import { AppContext } from '../contexts/AppContext';
import { supabase } from '../../supabase';

import { Image } from 'expo-image';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const getTimeAgo = (dateString) => {
  const now = new Date();
  const past = new Date(dateString);
  const diffMin = Math.floor((now - past) / 60000);
  if (diffMin < 1) return '방금';
  if (diffMin < 60) return `${diffMin}분`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}시간`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay}일`;
  return past.toLocaleDateString('ko-KR');
};

const CATEGORIES = ['원단수배', '공장수배', '업계동향', 'QnA', '자유게시판'];

export default function CommunityScreen({ navigation }) {
  const { profile } = useContext(AppContext);
  const currentUser = profile?.name || '익명';
  const queryClient = useQueryClient(); 

  const flatListRef = useRef(null);
  const logoAnim = useRef(new Animated.Value(1)).current;
  const sidebarAnim = useRef(new Animated.Value(-SCREEN_WIDTH * 0.75)).current;

  const [activeFeed, setActiveFeed] = useState('추천'); 
  const [isWriteModalVisible, setWriteModalVisible] = useState(false);
  const [newPostContent, setNewPostContent] = useState('');
  const [selectedImages, setSelectedImages] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('자유게시판');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [threadsHandle, setThreadsHandle] = useState('');
  
  const [viewerImages, setViewerImages] = useState(null);
  const [viewerIndex, setViewerIndex] = useState(0);

  const [isSidebarVisible, setSidebarVisible] = useState(false);
  const [isSearchActive, setSearchActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [likedPosts, setLikedPosts] = useState(new Set());
  
  const [isNoticeVisible, setNoticeVisible] = useState(false);

  const { data: followingList = [] } = useQuery({
    queryKey: ['follows', currentUser],
    queryFn: async () => {
      const { data } = await supabase.from('community_follows').select('following_name').eq('follower_name', currentUser);
      return data ? data.map(f => f.following_name) : [];
    }
  });

  const { data: posts = [], isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['posts', activeFeed, followingList, currentUser],
    queryFn: async () => {
      const { data, error } = await supabase.from('community_posts').select('*').order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      
      let filteredData = data;
      if (activeFeed === '팔로잉') {
        filteredData = data.filter(post => followingList.includes(post.author_name));
      } else if (activeFeed === '내가 쓴 글') {
        filteredData = data.filter(post => post.author_name === currentUser);
      } else if (CATEGORIES.includes(activeFeed)) {
        filteredData = data.filter(post => post.category === activeFeed);
      }
      return filteredData;
    }
  });

  const displayPosts = searchQuery.trim() 
    ? posts.filter(post => 
        (post.content && post.content.includes(searchQuery)) || 
        (post.author_name && post.author_name.includes(searchQuery))
      )
    : posts;

  const followMutation = useMutation({
    mutationFn: async (targetName) => {
      const isFollowing = followingList.includes(targetName);
      if (isFollowing) {
        await supabase.from('community_follows').delete().match({ follower_name: currentUser, following_name: targetName });
      } else {
        await supabase.from('community_follows').insert([{ follower_name: currentUser, following_name: targetName }]);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['follows', currentUser]);
    }
  });

  // 💡 어떤 포맷의 사진(HEIC 등)이 들어와도 100% 웹 표준 JPEG(.jpg)로 강제 변환하여 업로드하는 함수
  const uploadImageToSupabase = async (fileUri) => {
    try {
      // ⭐️ 1. HEIC / PNG 등 모든 사진을 .jpg 포맷으로 강제 변환 및 압축
      const manipulatedImage = await ImageManipulator.manipulateAsync(
        fileUri,
        [],
        { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG }
      );

      const targetUri = manipulatedImage.uri;
      const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.jpg`;

      // ⭐️ 2. 변환된 .jpg 파일을 Base64로 읽어오기
      const base64 = await FileSystem.readAsStringAsync(targetUri, {
        encoding: 'base64',
      });

      // ⭐️ 3. Supabase Storage에 .jpg 파일로 업로드
      const { data, error } = await supabase.storage
        .from('images')
        .upload(fileName, decode(base64), {
          contentType: 'image/jpeg',
        });

      if (error) throw error;

      // ⭐️ 4. Public URL 가져오기
      const { data: { publicUrl } } = supabase.storage
        .from('images')
        .getPublicUrl(fileName);

      return publicUrl;
    } catch (error) {
      console.error('이미지 업로드 실패:', error);
      return null;
    }
  };

  // 💡 [핵심 수정] 글 작성(게시) Mutation
  const postMutation = useMutation({
    mutationFn: async () => {
      // 1. 선택한 이미지가 있다면 먼저 클라우드에 모두 업로드
      const uploadedUrls = [];
      if (selectedImages.length > 0) {
        for (const localUri of selectedImages) {
          const publicUrl = await uploadImageToSupabase(localUri);
          if (publicUrl) {
            uploadedUrls.push(publicUrl);
          }
        }
      }

      // 2. 받아온 클라우드 URL(https://...)을 DB에 저장
      const { error } = await supabase.from('community_posts').insert([{
        author_name: isAnonymous ? '익명' : currentUser, 
        author_company: isAnonymous ? '' : (profile?.company || ''), 
        content: newPostContent,
       images: uploadedUrls, // 💡 기기 경로 대신 클라우드 URL 배열 저장
        category: selectedCategory, 
        is_anonymous: isAnonymous,
        threads_handle: isAnonymous ? null : (threadsHandle ? threadsHandle.replace('@', '') : null),
        views: 0, likes: 0, comments: 0
      }]);
      
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      setNewPostContent(''); setSelectedImages([]); setThreadsHandle(''); setWriteModalVisible(false);
      queryClient.invalidateQueries(['posts']);
      Alert.alert('성공', '게시글이 성공적으로 등록되었습니다.');
    },
    onError: (error) => {
      Alert.alert('업로드 실패', error.message);
    }
  });

  const toggleFollow = (targetName) => {
    if (targetName === currentUser) return;
    followMutation.mutate(targetName);
  };

  const handleLike = (postId) => {
    setLikedPosts(prev => {
      const newSet = new Set(prev);
      if (newSet.has(postId)) {
        newSet.delete(postId);
      } else {
        newSet.add(postId);
      }
      return newSet;
    });
  };

  const pickImage = async () => {
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      selectionLimit: 4,
      quality: 0.5,
    });
    if (!result.canceled) setSelectedImages([...selectedImages, ...result.assets.map(a => a.uri)].slice(0, 4));
  };

  const handleShare = async (post) => {
    try {
      await Share.share({ message: `[Tex Lounge] ${post.author_name}님의 글:\n${post.content}` });
    } catch (error) {
      console.log(error);
    }
  };

  const openThreadsProfile = (handle) => {
    if (!handle) return;
    const url = `https://www.threads.net/@${handle}`;
    Linking.openURL(url).catch(() => Alert.alert('오류', '링크를 열 수 없습니다.'));
  };

  const handlePostOptions = (post) => {
    Alert.alert(
      '게시물 옵션',
      '',
      [
        { text: '링크 복사', onPress: () => Alert.alert('완료', '클립보드에 복사되었습니다.') },
        { text: '신고하기', onPress: () => Alert.alert('신고 접수', '해당 게시물이 신고되었습니다.'), style: 'destructive' },
        { text: '숨기기', onPress: () => Alert.alert('숨김', '이 게시물을 피드에서 숨깁니다.') },
        { text: '취소', style: 'cancel' }
      ]
    );
  };

  const handleLogoPress = () => {
    flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    Animated.sequence([
      Animated.timing(logoAnim, { toValue: 0.6, duration: 100, useNativeDriver: true }),
      Animated.timing(logoAnim, { toValue: 1, duration: 100, useNativeDriver: true })
    ]).start();
  };

  const openSidebar = () => {
    setSidebarVisible(true);
    Animated.timing(sidebarAnim, { toValue: 0, duration: 300, useNativeDriver: true }).start();
  };

  const closeSidebar = (callback) => {
    Animated.timing(sidebarAnim, { toValue: -SCREEN_WIDTH * 0.75, duration: 250, useNativeDriver: true }).start(() => {
      setSidebarVisible(false);
      if (typeof callback === 'function') {
        callback();
      }
    });
  };

  const renderHeader = () => (
    <View style={styles.headerContainer}>
      <View style={styles.topNav}>
        {isSearchActive ? (
          <View style={styles.searchBarBox}>
            <Ionicons name="search" size={20} color="#999" style={{ marginLeft: 8 }} />
            <TextInput 
              style={styles.searchInput}
              placeholder="게시글 내용, 작성자 검색..."
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus
            />
            <TouchableOpacity onPress={() => { setSearchActive(false); setSearchQuery(''); }} style={{ paddingHorizontal: 10 }}>
              <Text style={{ fontWeight: '600', color: '#666' }}>취소</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <TouchableOpacity onPress={openSidebar}>
              <Ionicons name="menu-outline" size={24} color="#000" />
            </TouchableOpacity>
            
            <TouchableWithoutFeedback onPress={handleLogoPress}>
              <Animated.View style={{ transform: [{ scale: logoAnim }], opacity: logoAnim }}>
                <Text style={styles.brandLogoText}>object.tex</Text>
              </Animated.View>
            </TouchableWithoutFeedback>
            
            <TouchableOpacity onPress={() => setSearchActive(true)}>
              <Ionicons name="search-outline" size={24} color="#000" />
            </TouchableOpacity>
          </>
        )}
      </View>

      {!isSearchActive && (
        <View style={styles.writePromptContainer}>
          <View style={styles.avatar}><Text style={styles.avatarText}>{currentUser.charAt(0)}</Text></View>
          <TouchableOpacity style={styles.writePromptBox} onPress={() => setWriteModalVisible(true)}>
            <Text style={styles.writePromptText}>새로운 소식이 있나요?</Text>
            <View style={styles.postBtnMini}><Text style={styles.postBtnMiniText}>게시</Text></View>
          </TouchableOpacity>
        </View>
      )}

      {!isSearchActive && (
        <View style={styles.bannerContainer}>
          <View style={styles.bannerTextWrap}>
            <Text style={styles.bannerBadge}>AD</Text>
            <Text style={styles.bannerTitle}>왕십리 행당동 상권 뜬다</Text>
            <Text style={styles.bannerSub}>GTX-C 예정, 6개 노선 환승역 부지 정보 확인하기</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#000" />
        </View>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.feedTabs}>
        {['추천', '팔로잉', '내가 쓴 글', ...CATEGORIES].map(tab => (
          <TouchableOpacity key={tab} onPress={() => setActiveFeed(tab)} style={[styles.feedTabBtn, activeFeed === tab && styles.feedTabBtnActive]}>
            <Text style={[styles.feedTabText, activeFeed === tab && styles.feedTabTextActive]}>
              {tab === '추천' || tab === '팔로잉' || tab === '내가 쓴 글' ? tab : `#${tab}`}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#ffffff' }}>
      {isLoading && !isRefetching ? (
        <View style={{flex: 1, justifyContent: 'center', alignItems: 'center'}}><ActivityIndicator size="large" color="#000" /></View>
      ) : (
        <FlatList
          ref={flatListRef} 
          data={displayPosts}
          keyExtractor={item => item.id.toString()}
          ListHeaderComponent={renderHeader}
          refreshing={isRefetching}
          onRefresh={refetch}
          contentContainerStyle={{ paddingBottom: 100 }}
          ListEmptyComponent={<Text style={styles.emptySearchText}>결과가 없습니다.</Text>}
          renderItem={({ item }) => {
            const isMe = item.author_name === currentUser;
            const isFollowing = followingList.includes(item.author_name);
            const isLiked = likedPosts.has(item.id);

            // 앱 내에서 이미지를 파싱하는 로직 추가
            let parsedImages = [];
            if (item.images) {
              if (typeof item.images === 'string') {
                try { parsedImages = JSON.parse(item.images); } catch { parsedImages = [item.images]; }
              } else if (Array.isArray(item.images)) {
                parsedImages = item.images;
              }
            }

            return (
              <TouchableOpacity style={styles.threadCard} onPress={() => navigation.navigate('PostDetail', { post: item })} activeOpacity={0.8}>
                <View style={styles.threadLeftCol}>
                  <View style={styles.avatarContainer}>
                    <View style={styles.avatar}><Text style={styles.avatarText}>{item.author_name.charAt(0)}</Text></View>
                    {!isMe && !isFollowing && (
                      <TouchableOpacity style={styles.followBadge} onPress={() => toggleFollow(item.author_name)}>
                        <Ionicons name="add" size={10} color="#fff" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                <View style={styles.threadRightCol}>
                  <View style={styles.threadHeader}>
                    <View style={{flexDirection: 'row', alignItems: 'center'}}>
                      <Text style={styles.authorName}>{item.author_name}</Text>
                      {item.threads_handle && (
                        <TouchableOpacity onPress={() => openThreadsProfile(item.threads_handle)} style={{marginLeft: 6}}>
                          <Ionicons name="at-circle" size={16} color="#000" />
                        </TouchableOpacity>
                      )}
                      <Text style={styles.postTime}> {getTimeAgo(item.created_at)}</Text>
                    </View>
                    <TouchableOpacity onPress={() => handlePostOptions(item)} style={{paddingHorizontal: 4}}>
                      <Ionicons name="ellipsis-horizontal" size={18} color="#000" />
                    </TouchableOpacity>
                  </View>
                  
                  {item.category && <Text style={styles.categoryMention}>@{item.category}</Text>}
                  <Text style={styles.postContent}>{item.content}</Text>

                  {parsedImages.length > 0 && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.imageScroll}>
                      {parsedImages.map((img, idx) => (
                        <TouchableOpacity key={idx} onPress={() => { setViewerImages(parsedImages); setViewerIndex(idx); }} activeOpacity={0.9}>
                          <Image source={{uri: img}} style={styles.threadImage} contentFit="cover" transition={200} />
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )}
                  
                  <View style={styles.interactionRow}>
                    <TouchableOpacity style={styles.actionBtn} onPress={() => handleLike(item.id)}>
                      <Ionicons name={isLiked ? "heart" : "heart-outline"} size={22} color={isLiked ? "#ef4444" : "#000"} />
                      <Text style={[styles.actionText, isLiked && { color: '#ef4444' }]}>{(item.likes || 0) + (isLiked ? 1 : 0) > 0 ? (item.likes || 0) + (isLiked ? 1 : 0) : ''}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.actionBtn} onPress={() => navigation.navigate('PostDetail', { post: item })}><Ionicons name="chatbubble-outline" size={20} color="#000" style={{ transform: [{ scaleX: -1 }] }} /><Text style={styles.actionText}>{item.comments > 0 ? item.comments : ''}</Text></TouchableOpacity>
                    <TouchableOpacity style={styles.actionBtn} onPress={() => Alert.alert('리포스트', '준비 중입니다.')}><Ionicons name="sync-outline" size={22} color="#000" /></TouchableOpacity>
                    <TouchableOpacity style={styles.actionBtn} onPress={() => handleShare(item)}><Ionicons name="paper-plane-outline" size={20} color="#000" /></TouchableOpacity>
                  </View>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}

      <Modal visible={isSidebarVisible} transparent animationType="none">
        <View style={styles.sidebarOverlay}>
          <TouchableOpacity style={styles.sidebarBgClose} onPress={() => closeSidebar()} activeOpacity={1} />
          
          <Animated.View style={[styles.sidebarContent, { transform: [{ translateX: sidebarAnim }] }]}>
            <View style={styles.sidebarHeader}>
              <Text style={styles.sidebarTitle}>피드</Text>
              <View style={{flexDirection: 'row', gap: 16}}>
                <TouchableOpacity onPress={() => closeSidebar(() => setWriteModalVisible(true))}>
                  <Ionicons name="add-outline" size={26} color="#000" />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => closeSidebar()}>
                  <Ionicons name="close" size={26} color="#000" />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.quickActionRow}>
              <TouchableOpacity style={styles.quickActionBtn} onPress={() => closeSidebar(() => Alert.alert('안내', '좋아요 한 글 모아보기 (준비 중)'))}>
                <Ionicons name="heart-outline" size={24} color="#000" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.quickActionBtn} onPress={() => closeSidebar(() => Alert.alert('안내', '저장한 글 모아보기 (준비 중)'))}>
                <Ionicons name="bookmark-outline" size={24} color="#000" />
              </TouchableOpacity>
            </View>

            <View style={styles.sidebarCard}>
              <TouchableOpacity style={styles.sidebarItem} onPress={() => closeSidebar(() => setActiveFeed('추천'))}>
                <Text style={[styles.sidebarItemText, activeFeed === '추천' && styles.sidebarItemTextActive]}>추천</Text>
                {activeFeed === '추천' && <Ionicons name="checkmark" size={20} color="#000" />}
              </TouchableOpacity>
              <View style={styles.dividerLine} />
              
              <TouchableOpacity style={styles.sidebarItem} onPress={() => closeSidebar(() => setActiveFeed('팔로잉'))}>
                <Text style={[styles.sidebarItemText, activeFeed === '팔로잉' && styles.sidebarItemTextActive]}>팔로잉</Text>
                {activeFeed === '팔로잉' && <Ionicons name="checkmark" size={20} color="#000" />}
              </TouchableOpacity>
              <View style={styles.dividerLine} />
              
              <TouchableOpacity style={styles.sidebarItem} onPress={() => closeSidebar(() => setActiveFeed('내가 쓴 글'))}>
                <Text style={[styles.sidebarItemText, activeFeed === '내가 쓴 글' && styles.sidebarItemTextActive]}>내가 쓴 글</Text>
                {activeFeed === '내가 쓴 글' ? (
                  <Ionicons name="checkmark" size={20} color="#000" />
                ) : (
                  <Ionicons name="person-circle-outline" size={20} color="#000" />
                )}
              </TouchableOpacity>
            </View>

            <View style={[styles.sidebarCard, { marginTop: 16 }]}>
              <TouchableOpacity style={styles.sidebarItem} onPress={() => closeSidebar(() => setNoticeVisible(true))}>
                <Text style={styles.sidebarItemText}>공지사항</Text>
                <Ionicons name="megaphone-outline" size={20} color="#000" />
              </TouchableOpacity>
            </View>

          </Animated.View>
        </View>
      </Modal>

      <Modal visible={isNoticeVisible} animationType="slide" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.noticeContent}>
            <View style={styles.modalHeader}>
              <TouchableOpacity onPress={() => setNoticeVisible(false)} style={{padding: 4}}>
                <Ionicons name="close" size={28} color="#000" />
              </TouchableOpacity>
              <Text style={styles.modalTitle}>공지사항</Text>
              <View style={{width: 36}} />
            </View>
            
            <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
              <View style={styles.noticeItem}>
                <Text style={styles.noticeBadge}>필독</Text>
                <Text style={styles.noticeTitle}>오브젝트텍스 커뮤니티 가이드라인</Text>
                <Text style={styles.noticeDate}>2026.07.29</Text>
              </View>
              <View style={styles.noticeItem}>
                <Text style={styles.noticeBadgeNormal}>안내</Text>
                <Text style={styles.noticeTitle}>앱 안정성 업데이트 및 버그 수정</Text>
                <Text style={styles.noticeDate}>2026.07.25</Text>
              </View>
              <View style={styles.noticeItem}>
                <Text style={styles.noticeBadgeNormal}>이벤트</Text>
                <Text style={styles.noticeTitle}>첫 게시물 작성 시 포인트 2배 적립</Text>
                <Text style={styles.noticeDate}>2026.07.20</Text>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={!!viewerImages} transparent animationType="fade">
        <View style={styles.fullImageContainer}>
          <TouchableOpacity style={styles.closeFullImageBtn} onPress={() => setViewerImages(null)}>
            <Ionicons name="close" size={32} color="#fff" />
          </TouchableOpacity>
          {viewerImages && (
            <FlatList
              data={viewerImages}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              initialScrollIndex={viewerIndex}
              getItemLayout={(data, index) => ({ length: SCREEN_WIDTH, offset: SCREEN_WIDTH * index, index })}
              keyExtractor={(item, idx) => idx.toString()}
              renderItem={({item}) => (
                <View style={{ width: SCREEN_WIDTH, height: '100%', justifyContent: 'center', alignItems: 'center' }}>
                  <Image source={{uri: item}} style={styles.fullImage} contentFit="contain" />
                </View>
              )}
            />
          )}
        </View>
      </Modal>

      <Modal visible={isWriteModalVisible} animationType="slide" transparent={true}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalContent}>
            
            <View style={styles.modalHeader}>
              <TouchableOpacity onPress={() => setWriteModalVisible(false)}><Text style={styles.modalCancel}>취소</Text></TouchableOpacity>
              <Text style={styles.modalTitle}>새로운 스레드</Text>
              <View style={{width: 30}} />
            </View>
            
            <View style={styles.writeBody}>
              <View style={styles.threadLeftCol}>
                <View style={styles.avatar}><Text style={styles.avatarText}>{isAnonymous ? '익' : currentUser.charAt(0)}</Text></View>
                <View style={styles.verticalLine} />
              </View>

              <View style={styles.threadRightCol}>
                <Text style={styles.authorName}>{isAnonymous ? '익명' : currentUser}</Text>
                
                <TextInput style={styles.writeInput} placeholder="소식을 남겨주세요..." placeholderTextColor="#999" multiline autoFocus value={newPostContent} onChangeText={setNewPostContent} />
                
                {selectedImages.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginVertical: 10 }}>
                    {selectedImages.map((uri, idx) => (
                      <Image key={idx} source={{ uri }} style={styles.previewImage} contentFit="cover" />
                    ))}
                  </ScrollView>
                )}
                
                <View style={{ height: 36, marginVertical: 8, flexGrow: 0 }}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center' }}>
                    {CATEGORIES.map(cat => (
                      <TouchableOpacity key={cat} onPress={() => setSelectedCategory(cat)} style={[styles.categoryBtn, selectedCategory === cat && styles.categoryBtnActive]}>
                        <Text style={[styles.categoryBtnText, selectedCategory === cat && styles.categoryBtnTextActive]}>@{cat}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>

                {!isAnonymous && (
                  <View style={styles.threadsInputBox}>
                    <Ionicons name="at" size={16} color="#666" />
                    <TextInput 
                      style={styles.threadsInput} 
                      placeholder="본인의 실제 Threads 아이디를 연동해보세요 (선택)" 
                      value={threadsHandle} 
                      onChangeText={setThreadsHandle} 
                      autoCapitalize="none"
                    />
                  </View>
                )}

                <View style={styles.writeToolbar}>
                  <TouchableOpacity onPress={pickImage}><Ionicons name="images-outline" size={24} color="#999" /></TouchableOpacity>
                  <View style={styles.anonymousToggle}>
                    <Text style={styles.anonymousText}>익명</Text>
                    <Switch value={isAnonymous} onValueChange={setIsAnonymous} trackColor={{ false: "#e5e5e5", true: "#000" }} thumbColor="#fff" style={{transform: [{ scaleX: 0.8 }, { scaleY: 0.8 }]}} />
                  </View>
                </View>
              </View>
            </View>

            <View style={styles.writeFooter}>
              <Text style={styles.footerText}>{threadsHandle ? '작성자의 Threads 프로필 링크가 연결됩니다.' : '누구에게나 답글 쓰기 허용'}</Text>
              <TouchableOpacity style={[styles.submitBtn, (!newPostContent.trim() || postMutation.isPending) && {opacity: 0.5}]} onPress={() => postMutation.mutate()} disabled={postMutation.isPending || !newPostContent.trim()}>
                {postMutation.isPending ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.submitBtnText}>게시</Text>}
              </TouchableOpacity>
            </View>

          </KeyboardAvoidingView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  headerContainer: { backgroundColor: '#fff' },
  topNav: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, minHeight: 48 },
  brandLogoText: { fontWeight: '900', color: '#0f172a', letterSpacing: -0.5, fontSize: 20 },
  searchBarBox: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: '#f1f5f9', borderRadius: 20, paddingVertical: 6 },
  searchInput: { flex: 1, marginLeft: 8, fontSize: 15, color: '#000' },
  emptySearchText: { textAlign: 'center', marginTop: 40, color: '#999', fontSize: 15 },
  writePromptContainer: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f0f0f0' },
  writePromptBox: { flex: 1, marginLeft: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  writePromptText: { fontSize: 15, color: '#999' },
  postBtnMini: { borderWidth: 1, borderColor: '#d4d4d4', paddingHorizontal: 16, paddingVertical: 6, borderRadius: 20 },
  postBtnMiniText: { fontSize: 14, fontWeight: '700', color: '#000' },
  bannerContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8f8f8', marginHorizontal: 16, marginTop: 12, padding: 15, borderRadius: 12, borderWidth: 1, borderColor: '#f0f0f0' },
  bannerTextWrap: { flex: 1 },
  bannerBadge: { alignSelf: 'flex-start', backgroundColor: '#000', color: '#fff', fontSize: 10, fontWeight: '900', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4, marginBottom: 6 },
  bannerTitle: { fontSize: 15, fontWeight: '800', color: '#000', marginBottom: 2 },
  bannerSub: { fontSize: 13, color: '#666' },
  feedTabs: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f0f0f0' },
  feedTabBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: '#e5e5e5', marginRight: 8, backgroundColor: '#fff' },
  feedTabBtnActive: { backgroundColor: '#000', borderColor: '#000' },
  feedTabText: { fontSize: 14, fontWeight: '700', color: '#666' },
  feedTabTextActive: { color: '#fff' },
  threadCard: { flexDirection: 'row', padding: 16, borderBottomWidth: 1, borderBottomColor: '#f0f0f0', backgroundColor: '#fff' },
  threadLeftCol: { alignItems: 'center', width: 46 },
  avatarContainer: { position: 'relative' },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#f1f5f9', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0' },
  avatarText: { color: '#000', fontWeight: '800', fontSize: 16 },
  followBadge: { position: 'absolute', bottom: -2, right: -2, backgroundColor: '#000', width: 18, height: 18, borderRadius: 9, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: '#fff' },
  threadRightCol: { flex: 1, paddingLeft: 8 },
  threadHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
  authorName: { fontSize: 15, fontWeight: '700', color: '#000' },
  postTime: { fontSize: 14, color: '#999' },
  categoryMention: { color: '#3b82f6', fontWeight: '600', fontSize: 14, marginTop: 2, marginBottom: 4 },
  postContent: { fontSize: 15, color: '#111', lineHeight: 22, marginTop: 2, marginBottom: 12 },
  imageScroll: { flexDirection: 'row', marginBottom: 12 },
  threadImage: { width: 220, height: 280, borderRadius: 16, marginRight: 10, backgroundColor: '#f5f5f5', borderWidth: 1, borderColor: '#f0f0f0' },
  interactionRow: { flexDirection: 'row', gap: 20, alignItems: 'center' },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionText: { fontSize: 13, color: '#666', fontWeight: '600' },
  sidebarOverlay: { flex: 1, flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.4)' },
  sidebarBgClose: { flex: 1 },
  sidebarContent: { width: SCREEN_WIDTH * 0.75, backgroundColor: '#fafafa', height: '100%', position: 'absolute', left: 0, top: 0, paddingHorizontal: 20, paddingTop: Platform.OS === 'ios' ? 60 : 30 },
  sidebarHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, marginBottom: 20 },
  sidebarTitle: { fontSize: 22, fontWeight: '900', color: '#000' },
  quickActionRow: { flexDirection: 'row', gap: 12, marginBottom: 20 },
  quickActionBtn: { flex: 1, height: 50, backgroundColor: '#fff', borderRadius: 16, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#f0f0f0', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.03, shadowRadius: 3, elevation: 1 },
  sidebarCard: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#f0f0f0', overflow: 'hidden', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.03, shadowRadius: 3, elevation: 1 },
  sidebarItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 16 },
  sidebarItemText: { fontSize: 16, fontWeight: '600', color: '#111' },
  sidebarItemTextActive: { fontWeight: '800' },
  dividerLine: { height: 1, backgroundColor: '#f0f0f0', marginHorizontal: 20 },
  noticeContent: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, height: '80%' },
  noticeItem: { borderBottomWidth: 1, borderBottomColor: '#f1f5f9', paddingVertical: 20 },
  noticeBadge: { alignSelf: 'flex-start', backgroundColor: '#ef4444', color: '#fff', fontSize: 10, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4, marginBottom: 8 },
  noticeBadgeNormal: { alignSelf: 'flex-start', backgroundColor: '#64748b', color: '#fff', fontSize: 10, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4, marginBottom: 8 },
  noticeTitle: { fontSize: 16, fontWeight: '700', color: '#000', marginBottom: 6, lineHeight: 22 },
  noticeDate: { fontSize: 13, color: '#94a3b8' },
  fullImageContainer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'center', alignItems: 'center' },
  closeFullImageBtn: { position: 'absolute', top: Platform.OS === 'ios' ? 60 : 30, right: 20, zIndex: 10, padding: 10, backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 20 },
  fullImage: { width: '100%', height: '70%' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, height: '95%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1, borderBottomColor: '#f0f0f0' },
  modalCancel: { fontSize: 16, color: '#000', fontWeight: '400' },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#000' },
  writeBody: { flexDirection: 'row', padding: 20, flex: 1 },
  verticalLine: { width: 2, flex: 1, backgroundColor: '#f0f0f0', marginTop: 8 },
  writeInput: { flex: 1, fontSize: 16, color: '#000', lineHeight: 24, textAlignVertical: 'top', marginTop: 4 },
  previewImage: { width: 100, height: 100, borderRadius: 12, marginRight: 10 },
  categoryBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: '#f5f5f5', marginRight: 8, justifyContent: 'center' },
  categoryBtnActive: { backgroundColor: '#e0e7ff' },
  categoryBtnText: { fontSize: 14, color: '#666', fontWeight: '600' },
  categoryBtnTextActive: { color: '#3b82f6', fontWeight: '800' },
  threadsInputBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8f8f8', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, marginBottom: 10 },
  threadsInput: { flex: 1, marginLeft: 8, fontSize: 13, color: '#000' },
  writeToolbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 10 },
  anonymousToggle: { flexDirection: 'row', alignItems: 'center' },
  anonymousText: { fontSize: 13, fontWeight: '600', color: '#666', marginRight: 4 },
  writeFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderTopWidth: 1, borderTopColor: '#f0f0f0' },
  footerText: { fontSize: 12, color: '#999' },
  submitBtn: { backgroundColor: '#000', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 30 },
  submitBtnText: { color: '#fff', fontSize: 15, fontWeight: '800' }
});