import React, { useContext, useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  Switch,
  Share,
  Linking,
  Animated,
  TouchableWithoutFeedback,
  Dimensions,
  Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { AppContext } from '../contexts/AppContext';
import { supabase } from '../../supabase';
import SkeletonCard from '../components/SkeletonCard';
import SmartZoomView from '../components/SmartZoomView';
import NotificationCenterModal from '../components/NotificationCenterModal';
import ConciergeFAB from '../components/ConciergeFAB';
import BrandLogo from '../components/BrandLogo';
import * as PostFabricDeckMod from '../components/PostFabricDeck';
import ShowcaseView from '../components/ShowcaseView';
import { MediaQuickSliderModal } from '../components/FabricMediaGallery';
import { resolveUserDisplayName } from '../utils';
import { useTabScrollToTop } from '../utils/useTabScrollToTop';
import * as __R from '../utils/responsive';
import FastBootManager, { fetchFastLoungePage } from '../utils/fastBoot';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const OFFICIAL_IG_URL = 'https://www.instagram.com/objectlab.kr';

export const extractInstagramPermalink = (item) => {
  const raw = String(item?.threads_handle || '');
  if (raw.startsWith('ig:')) {
    const parts = raw.slice(3).split('|');
    const url = parts.find((p) => p.startsWith('http'));
    return url || OFFICIAL_IG_URL;
  }
  if (item?.category === '인스타그램') {
    return OFFICIAL_IG_URL;
  }
  return null;
};

const isTrimItem = (prodOrCode) => {
  const cat = String(prodOrCode?.item_category || '').toLowerCase();
  const art = String(typeof prodOrCode === 'string' ? prodOrCode : prodOrCode?.article || '')
    .trim()
    .toUpperCase();
  return cat === 'button' || cat === 'accessory' || /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(art);
};

const parseCodesFromPost = (post) => {
  const codes = new Set();
  const raw = String(post?.content || '');
  const tagRgx = /\[원단:\s*([A-Za-z0-9_#/-]+)\s*\]/g;
  let m;
  while ((m = tagRgx.exec(raw)) !== null) {
    if (m[1]) codes.add(m[1].trim().toUpperCase());
  }
  if (typeof PostFabricDeckMod?.extractArticleCodesFromPost === 'function') {
    try {
      (PostFabricDeckMod.extractArticleCodesFromPost(post) || []).forEach((c) => {
        if (c) codes.add(String(c).trim().toUpperCase());
      });
    } catch {}
  }
  return Array.from(codes).slice(0, 6);
};

const stripRawFabricTags = (text = '') =>
  String(text || '')
    .replace(/\n?\[원단:\s*[A-Za-z0-9_#/-]+\s*\]/g, '')
    .trim();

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

const CATEGORIES = ['원단수배', '제작레퍼런스', '공장수배', '업계동향', 'QnA', '자유게시판'];

const SOURCING_QUICK_SPECS = {
  원단수배: ['셔츠·블라우스용', '자켓·코트용', '팬츠·셋업용', '천연·소뿔단추 매칭', '소량·스팟 즉시출고 희망'],
  제작레퍼런스: ['원단×단추 매칭 공유', '샘플 봉제 후기', '쇼룸 픽 조합', '세탁·수축률 테스트'],
  공장수배: ['우븐 샘플실 수배', '다이마루·니트 봉제', '아우터·테일러링 전문', '소량 다품종 메인 생산'],
};

const NOTICES = [
  {
    badge: '필독',
    urgent: true,
    title: '텍스 라운지(Tex Lounge) 원단 · 부자재 소싱 가이드',
    date: '상시 공지',
    body: '· 레퍼런스 의류나 스와치 사진을 올리고 원단·단추 수배 글을 남기면 매니저와 실무 디자이너가 어울리는 품번을 추천해 드립니다.\n· 글 작성 시 [원단·단추 DB 검색 태그]로 카탈로그 품번을 직접 카드 형태로 첨부할 수 있습니다.',
  },
  {
    badge: '업데이트',
    urgent: false,
    title: '15초 모션 영상 & 원단×단추 매칭 룩북 오픈',
    date: '업데이트 완료',
    body: '· 게시글에 태그된 자재 썸네일을 터치하면 다각도 접사컷과 15초 모션 영상을 슬라이드로 바로 확인할 수 있습니다.\n· 원단은 무료 스와치 신청이 가능하며, 단추·악세사리는 상세 옵션(mm) 선택 후 본주문으로 접수됩니다.',
  },
  {
    badge: '쇼룸안내',
    urgent: false,
    title: '쇼룸 방문 예약 및 사전 자재 세팅 안내',
    date: '이용 안내',
    body: '· 쇼룸예약 메뉴에서 방문 일정을 등록하시면 관심 보관함에 담아두신 원단과 부자재를 미팅 테이블에 미리 준비해 드립니다.',
  },
];

export default function CommunityScreen({ navigation }) {
  const {
    profile,
    cart = [],
    updateCart,
    checkDuplicateArticle,
    translateComp,
    favorites = [],
    unreadNotifCount = 0,
    blockedUsers = [],
    blockUser,
    myAuthoredPostIds = [],
    recordMyAuthoredPostId,
  } = useContext(AppContext);

  const currentUser = resolveUserDisplayName(profile);
  const queryClient = useQueryClient();
  const { containerRef, kbOverlap } = __R.useKeyboardOverlap();

  const flatListRef = useRef(null);
  const scrollOffsetRef = useRef(0);
  const logoAnim = useRef(new Animated.Value(1)).current;
  const sidebarAnim = useRef(new Animated.Value(-SCREEN_WIDTH * 0.75)).current;

  const pulseBrandLogo = useCallback(() => {
    Animated.sequence([
      Animated.timing(logoAnim, { toValue: 0.86, duration: 90, useNativeDriver: true }),
      Animated.timing(logoAnim, { toValue: 1, duration: 110, useNativeDriver: true }),
    ]).start();
  }, [logoAnim]);

  const [homeSection, setHomeSection] = useState('SHOWCASE'); // 'SHOWCASE' | 'LOUNGE'
  const [loungeViewMode, setLoungeViewMode] = useState('FEED'); // 'FEED' | 'PHOTO_GRID'
  const showcaseScrollRef = useRef(null);
  const showcaseOffsetRef = useRef(0);
  const homeSectionRef = useRef(homeSection);
  homeSectionRef.current = homeSection;

  const unifiedHomeScrollRef = useMemo(
    () => ({
      get current() {
        if (homeSectionRef.current === 'SHOWCASE') {
          return {
            scrollTo: (opts) => showcaseScrollRef.current?.scrollTo?.(opts),
            scrollToOffset: ({ offset = 0, animated = true } = {}) =>
              showcaseScrollRef.current?.scrollTo?.({ y: offset, animated }),
          };
        }
        return flatListRef.current;
      },
    }),
    []
  );

  const unifiedHomeOffsetRef = useMemo(
    () => ({
      get current() {
        return homeSectionRef.current === 'SHOWCASE'
          ? showcaseOffsetRef.current
          : scrollOffsetRef.current;
      },
      set current(v) {
        scrollOffsetRef.current = v;
      },
    }),
    []
  );

  useTabScrollToTop(
    navigation,
    unifiedHomeScrollRef,
    unifiedHomeOffsetRef,
    useCallback(
      (prevY) => {
        if (prevY > 12) pulseBrandLogo();
      },
      [pulseBrandLogo]
    )
  );

  useEffect(() => {
    const unsub = navigation.addListener('tabPress', () => {
      if (!navigation.isFocused()) return;
      if (homeSectionRef.current === 'SHOWCASE') {
        if (showcaseOffsetRef.current > 12) pulseBrandLogo();
        showcaseScrollRef.current?.scrollTo?.({ y: 0, animated: true });
      } else {
        if (scrollOffsetRef.current > 12) pulseBrandLogo();
        flatListRef.current?.scrollToOffset?.({ offset: 0, animated: true });
      }
    });
    return unsub;
  }, [navigation, pulseBrandLogo]);

  const [activeFeed, setActiveFeed] = useState('추천');
  const [isWriteModalVisible, setWriteModalVisible] = useState(false);
  const [editingPostId, setEditingPostId] = useState(null);
  const [newPostContent, setNewPostContent] = useState('');
  const [attachedCodes, setAttachedCodes] = useState([]);
  const [tagSearchInput, setTagSearchInput] = useState('');
  const [selectedImages, setSelectedImages] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('원단수배');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [threadsHandle, setThreadsHandle] = useState('');

  const [viewerImages, setViewerImages] = useState(null);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [sliderProduct, setSliderProduct] = useState(null);

  const [isSidebarVisible, setSidebarVisible] = useState(false);
  const [isSearchActive, setSearchActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [isNoticeVisible, setNoticeVisible] = useState(false);
  const [expandedNoticeIdx, setExpandedNoticeIdx] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);

  const [hiddenPosts, setHiddenPosts] = useState(new Set());
  const [bookmarkedIds, setBookmarkedIds] = useState([]);

  useEffect(() => {
    AsyncStorage.getItem(LOUNGE_CACHE_KEY)
      .then((raw) => {
        if (!raw || MEM_LOUNGE_PAGES) return;
        const rows = JSON.parse(raw);
        if (Array.isArray(rows) && rows.length > 0) {
          const bundle = { pages: [{ rows, nextPage: 1 }], pageParams: [0] };
          MEM_LOUNGE_PAGES = bundle;
          queryClient.setQueryData(['posts', 'infinite'], (prev) => prev || bundle);
        }
      })
      .catch(() => {});
    AsyncStorage.getItem('BOOKMARKED_POSTS')
      .then((v) => v && setBookmarkedIds(JSON.parse(v)))
      .catch(() => {});
  }, []);

  const toggleBookmark = async (pid) => {
    Haptics.selectionAsync();
    const next = bookmarkedIds.includes(pid)
      ? bookmarkedIds.filter((x) => x !== pid)
      : [...bookmarkedIds, pid];
    setBookmarkedIds(next);
    await AsyncStorage.setItem('BOOKMARKED_POSTS', JSON.stringify(next)).catch(() => {});
  };

  const { data: followingList = [] } = useQuery({
    queryKey: ['follows', currentUser],
    enabled: homeSection === 'LOUNGE' || isSearchActive,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const { data } = await supabase
        .from('community_follows')
        .select('following_name')
        .eq('follower_name', currentUser);
      return data ? data.map((f) => f.following_name) : [];
    },
  });

  const { data: likedPosts = [] } = useQuery({
    queryKey: ['likes', currentUser],
    enabled: homeSection === 'LOUNGE' || isSearchActive,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const { data } = await supabase
        .from('community_likes')
        .select('post_id')
        .eq('user_name', currentUser);
      return data ? data.map((l) => l.post_id) : [];
    },
  });

  const POST_PAGE_SIZE = 8;
const LOUNGE_CACHE_KEY = '@object_lounge_feed_v1';
let MEM_LOUNGE_PAGES = null;

  const {
    data: postPages,
    isLoading,
    isRefetching,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['posts', 'infinite'],
    enabled: homeSection === 'LOUNGE' || isSearchActive,
    initialPageParam: 0,
    staleTime: 1000 * 60 * 3,
    queryFn: async ({ pageParam = 0 }) => {
      const from = pageParam * POST_PAGE_SIZE;
      const data = await fetchFastLoungePage(POST_PAGE_SIZE, from);
      const rows = data || [];
      if (pageParam === 0 && rows.length > 0) {
        const slimRows = rows.map((r) => ({
          ...r,
          images: Array.isArray(r.images)
            ? r.images.filter((u) => typeof u === 'string' && u.startsWith('http')).slice(0, 2)
            : [],
        }));
        const bundle = { pages: [{ rows: slimRows, nextPage: rows.length === POST_PAGE_SIZE ? 1 : undefined }], pageParams: [0] };
        MEM_LOUNGE_PAGES = bundle;
        AsyncStorage.setItem(LOUNGE_CACHE_KEY, JSON.stringify(slimRows)).catch(() => {});
      }
      return {
        rows,
        nextPage: rows.length === POST_PAGE_SIZE ? pageParam + 1 : undefined,
      };
    },
    getNextPageParam: (lastPage) => lastPage.nextPage,
  });

  const posts = useMemo(
    () => (postPages?.pages ? postPages.pages.flatMap((p) => p.rows) : []),
    [postPages]
  );

  // 피드 내 태그된 모든 원단·단추 품번의 실제 상품 정보(썸네일, 15초 영상, 단추 분류) 일괄 로드
  const feedTaggedCodes = useMemo(() => {
    const set = new Set();
    posts.slice(0, 45).forEach((p) => {
      parseCodesFromPost(p).forEach((c) => set.add(c));
    });
    attachedCodes.forEach((c) => set.add(c.toUpperCase()));
    return Array.from(set);
  }, [posts, attachedCodes]);

  const { data: taggedProductMap = {} } = useQuery({
    queryKey: ['lounge-tagged-products', feedTaggedCodes.join(',')],
    enabled: feedTaggedCodes.length > 0,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const { data } = await supabase
        .from('products')
        .select('article, thumb, video_url, comp, price, supplier, brand, item_category, sub_category')
        .in('article', feedTaggedCodes.slice(0, 40));
      const map = {};
      (data || []).forEach((p) => {
        const k = String(p.article || '').trim().toUpperCase();
        if (!map[k] || (!map[k].video_url && p.video_url) || (!map[k].thumb && p.thumb)) {
          map[k] = p;
        }
      });
      return map;
    },
  });

  // 글쓰기 모달 내 실시간 DB 원단·단추 품번 자동완성 검색
  const { data: dbTagSuggestions = [] } = useQuery({
    queryKey: ['write-modal-product-search', tagSearchInput],
    enabled: isWriteModalVisible && tagSearchInput.trim().length >= 2,
    queryFn: async () => {
      const q = tagSearchInput.trim();
      const { data } = await supabase
        .from('products')
        .select('article, supplier, brand, comp, price, thumb, item_category, sub_category, video_url')
        .or(`article.ilike.%${q}%,sub_category.ilike.%${q}%,comp.ilike.%${q}%`)
        .order('thumb', { ascending: false, nullsFirst: false })
        .limit(6);
      return data || [];
    },
  });

  const displayPosts = useMemo(() => {
    let filtered = posts;
    if (activeFeed === '인스타그램') {
      filtered = filtered.filter(
        (p) => p.category === '인스타그램' || String(p.threads_handle || '').startsWith('ig:')
      );
    } else if (activeFeed === '인기') {
      filtered = [...filtered].sort(
        (a, b) => (b.likes || 0) * 2 + (b.comments || 0) - ((a.likes || 0) * 2 + (a.comments || 0))
      );
    } else if (activeFeed === '팔로잉') {
      filtered = filtered.filter((p) => followingList.includes(p.author_name));
    } else if (activeFeed === '좋아요') {
      filtered = filtered.filter((p) => likedPosts.includes(p.id));
    } else if (activeFeed === '저장됨') {
      filtered = filtered.filter((p) => bookmarkedIds.includes(p.id));
    } else if (activeFeed === '내가 쓴 글') {
      filtered = filtered.filter(
        (p) =>
          (p.author_name === currentUser && p.author_name !== '익명') ||
          myAuthoredPostIds.includes(p.id)
      );
    } else if (CATEGORIES.includes(activeFeed)) {
      filtered = filtered.filter((p) => p.category === activeFeed);
    }

    const q = searchQuery.trim().toLowerCase();
    return filtered.filter((post) => {
      if (hiddenPosts.has(post.id) || blockedUsers.includes(post.author_name)) return false;
      if (!q) return true;
      return (
        (post.content && post.content.toLowerCase().includes(q)) ||
        (post.author_name && post.author_name.toLowerCase().includes(q)) ||
        (post.category && post.category.toLowerCase().includes(q))
      );
    });
  }, [
    posts,
    activeFeed,
    followingList,
    likedPosts,
    bookmarkedIds,
    currentUser,
    myAuthoredPostIds,
    hiddenPosts,
    blockedUsers,
    searchQuery,
  ]);

  // '사진 모아보기' 모드일 때는 첨부 이미지 또는 태그된 자재 썸네일이 있는 비주얼 게시글만 필터링
  const finalFeedData = useMemo(() => {
    if (loungeViewMode !== 'PHOTO_GRID') return displayPosts;
    return displayPosts.filter((p) => {
      const hasPostImg = Array.isArray(p.images) && p.images.length > 0;
      if (hasPostImg) return true;
      const codes = parseCodesFromPost(p);
      return codes.some((c) => Boolean(taggedProductMap[c]?.thumb));
    });
  }, [displayPosts, loungeViewMode, taggedProductMap]);

  useEffect(() => {
    if (
      homeSection === 'LOUNGE' &&
      finalFeedData.length < 6 &&
      hasNextPage &&
      !isFetchingNextPage
    ) {
      fetchNextPage();
    }
  }, [homeSection, finalFeedData.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const openComposerWithPreset = (cat = '원단수배', takePhotoNow = false) => {
    Haptics.selectionAsync();
    setEditingPostId(null);
    setNewPostContent('');
    setAttachedCodes([]);
    setTagSearchInput('');
    setSelectedImages([]);
    setSelectedCategory(cat);
    setWriteModalVisible(true);
    if (takePhotoNow) {
      setTimeout(() => captureCameraPhoto(), 300);
    }
  };

  const handleToggleFabricSwatchInFeed = (prod) => {
    if (!prod?.article || isTrimItem(prod) || !updateCart) return;
    const codeUpper = String(prod.article).toUpperCase();
    const exists = cart.some(
      (c) => String(c.article || '').toUpperCase() === codeUpper && (c.orderType || '스와치') === '스와치'
    );
    if (exists) {
      Haptics.selectionAsync();
      updateCart(
        cart.filter(
          (c) => !(String(c.article || '').toUpperCase() === codeUpper && (c.orderType || '스와치') === '스와치')
        )
      );
      return;
    }

    const pushSwatch = () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      updateCart([
        {
          ...prod,
          cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          priceNum: prod.price || prod.priceNum || 0,
          orderType: '스와치',
          estYards: 1,
          project: '기본 보관함',
          itemMemo: '[텍스 라운지 태그 스와치]',
        },
        ...cart,
      ]);
    };

    const prevDate = checkDuplicateArticle?.(prod.article);
    if (prevDate) {
      Alert.alert('과거 스와치 신청 이력', `${prevDate}에 신청하셨던 품번입니다. 다시 담을까요?`, [
        { text: '취소', style: 'cancel' },
        { text: '담기', onPress: pushSwatch },
      ]);
    } else {
      pushSwatch();
    }
  };

  const followMutation = useMutation({
    mutationFn: async (targetName) => {
      const isFollowing = followingList.includes(targetName);
      if (isFollowing) {
        await supabase
          .from('community_follows')
          .delete()
          .match({ follower_name: currentUser, following_name: targetName });
      } else {
        await supabase
          .from('community_follows')
          .insert([{ follower_name: currentUser, following_name: targetName }]);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['follows', currentUser] }),
  });

  const likeMutation = useMutation({
    mutationFn: async (postId) => {
      const isLiked = likedPosts.includes(postId);
      if (isLiked) {
        await supabase.from('community_likes').delete().match({ post_id: postId, user_name: currentUser });
        await supabase.rpc('decrement_like', { row_id: postId });
      } else {
        await supabase.from('community_likes').insert([{ post_id: postId, user_name: currentUser }]);
        await supabase.rpc('increment_like', { row_id: postId });
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['likes'] });
      queryClient.invalidateQueries({ queryKey: ['posts'] });
    },
  });

  const postMutation = useMutation({
    mutationFn: async () => {
      const cleanBody = stripRawFabricTags(newPostContent);
      const tagLines = attachedCodes.map((c) => `[원단:${c}]`).join('\n');
      const finalContent = [cleanBody, tagLines].filter(Boolean).join('\n');

      if (editingPostId) {
        const { error } = await supabase
          .from('community_posts')
          .update({
            content: finalContent,
            category: selectedCategory,
            images: selectedImages,
          })
          .eq('id', editingPostId);
        if (error) throw new Error(error.message);
        return;
      }

      const { data: insertedRow, error } = await supabase
        .from('community_posts')
        .insert([
          {
            author_name: isAnonymous ? '익명' : currentUser,
            author_company: isAnonymous ? '' : profile?.company || '',
            content: finalContent,
            images: selectedImages,
            category: selectedCategory,
            is_anonymous: isAnonymous,
            threads_handle: isAnonymous ? null : threadsHandle ? threadsHandle.replace('@', '') : null,
            views: 0,
            likes: 0,
            comments: 0,
          },
        ])
        .select('id')
        .single();

      if (error) throw new Error(error.message);
      if (insertedRow?.id) recordMyAuthoredPostId?.(insertedRow.id);
    },
    onSuccess: () => {
      setNewPostContent('');
      setAttachedCodes([]);
      setTagSearchInput('');
      setSelectedImages([]);
      setThreadsHandle('');
      setEditingPostId(null);
      setWriteModalVisible(false);
      queryClient.invalidateQueries({ queryKey: ['posts'] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
    onError: (error) => Alert.alert('저장 실패', error.message),
  });

  const pickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 4,
      quality: 0.38,
      base64: true,
    });
    if (!result.canceled && result.assets) {
      const imgs = result.assets.map((a) => (a.base64 ? `data:image/jpeg;base64,${a.base64}` : a.uri));
      setSelectedImages((prev) => [...prev, ...imgs].slice(0, 4));
    }
  };

  const captureCameraPhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('카메라 권한 필요', '레퍼런스나 스와치 촬영을 위해 카메라 권한을 허용해 주세요.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [4, 5],
        quality: 0.45,
        base64: true,
      });
      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0];
        const imgUri = asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri;
        setSelectedImages((prev) => [...prev, imgUri].slice(0, 4));
      }
    } catch {
      Alert.alert('촬영 안내', '카메라를 실행할 수 없습니다.');
    }
  };

  const handleShare = async (post) => {
    const igUrl = extractInstagramPermalink(post);
    try {
      await Share.share({
        message: `[object.tex] ${post.author_name}:\n${stripRawFabricTags(post.content)}${igUrl ? `\n${igUrl}` : ''}`,
      });
    } catch {}
  };

  const openThreadsProfile = (handle) => {
    if (!handle) return;
    if (String(handle).startsWith('ig:')) {
      const url = extractInstagramPermalink({ threads_handle: handle });
      Linking.openURL(url || OFFICIAL_IG_URL).catch(() => {});
      return;
    }
    Linking.openURL(`https://www.threads.net/@${handle}`).catch(() =>
      Alert.alert('오류', '링크를 열 수 없습니다.')
    );
  };

  const handlePostOptions = (post) => {
    const igUrl = extractInstagramPermalink(post);
    const isMine =
      !igUrl &&
      ((post.author_name === currentUser && post.author_name !== '익명') ||
        myAuthoredPostIds.includes(post.id));

    Alert.alert('게시물 옵션', '', [
      ...(igUrl
        ? [
            {
              text: '인스타그램 원본 열기',
              onPress: () => Linking.openURL(igUrl).catch(() => {}),
            },
          ]
        : []),
      ...(isMine
        ? [
            {
              text: '내 게시글 수정',
              onPress: () => {
                setEditingPostId(post.id);
                setNewPostContent(stripRawFabricTags(post.content || ''));
                setAttachedCodes(parseCodesFromPost(post));
                setSelectedCategory(post.category || '원단수배');
                setSelectedImages(post.images || []);
                setWriteModalVisible(true);
              },
            },
            {
              text: '내 게시글 삭제',
              style: 'destructive',
              onPress: async () => {
                await supabase.from('community_posts').delete().eq('id', post.id);
                queryClient.invalidateQueries({ queryKey: ['posts'] });
              },
            },
          ]
        : []),
      ...(!isMine && !igUrl && post.author_name !== '익명'
        ? [
            {
              text: `${post.author_name} 님 차단하기`,
              style: 'destructive',
              onPress: () => {
                blockUser?.(post.author_name);
                Alert.alert('차단 완료', '해당 작성자의 글이 더 이상 표시되지 않습니다.');
              },
            },
          ]
        : []),
      {
        text: '공유하기',
        onPress: () => handleShare(post),
      },
      ...(!igUrl
        ? [
            {
              text: '신고하기',
              style: 'destructive',
              onPress: () => Alert.alert('신고 접수', '해당 게시물이 신고되었습니다.'),
            },
          ]
        : []),
      {
        text: '숨기기',
        onPress: () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          setHiddenPosts((prev) => new Set(prev).add(post.id));
        },
      },
      { text: '취소', style: 'cancel' },
    ]);
  };

  const handleLogoPress = () => {
    Haptics.selectionAsync().catch(() => {});
    if (homeSection === 'SHOWCASE') {
      showcaseScrollRef.current?.scrollTo({ y: 0, animated: true });
    } else {
      flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    }
    pulseBrandLogo();
  };

  const openSidebar = () => {
    setSidebarVisible(true);
    Animated.timing(sidebarAnim, { toValue: 0, duration: 260, useNativeDriver: true }).start();
  };

  const closeSidebar = (callback) => {
    Animated.timing(sidebarAnim, {
      toValue: -SCREEN_WIDTH * 0.75,
      duration: 220,
      useNativeDriver: true,
    }).start(() => {
      setSidebarVisible(false);
      if (typeof callback === 'function') callback();
    });
  };

  const mySavedCandidateCodes = useMemo(
    () =>
      Array.from(
        new Set([...cart.map((c) => c.article), ...favorites.map((f) => f.article)].filter(Boolean))
      ).slice(0, 12),
    [cart, favorites]
  );

  const attachCodeToDraft = (rawCode) => {
    const clean = String(rawCode || '')
      .split('·')[0]
      .trim()
      .toUpperCase();
    if (!clean) return;
    Haptics.selectionAsync();
    setAttachedCodes((prev) => (prev.includes(clean) ? prev : [...prev, clean].slice(0, 6)));
    setTagSearchInput('');
  };

  // 게시글 하단에 붙는 오늘의 집 스타일 '태그된 원단 · 부자재' 샵퍼블 카드덱
  const renderShoppableAttachedDeck = (post) => {
    const codes = parseCodesFromPost(post);
    if (codes.length === 0) return null;

    return (
      <View style={styles.shopDeckWrap}>
        {codes.map((code) => {
          const prod = taggedProductMap[code] || { article: code };
          const trim = isTrimItem(prod);
          const hasVid = Boolean(prod.video_url);
          const inSwatchCart =
            !trim &&
            cart.some(
              (c) =>
                String(c.article || '').toUpperCase() === code &&
                (c.orderType || '스와치') === '스와치'
            );

          return (
            <View key={`${post.id}-tag-${code}`} style={styles.shopDeckRow}>
              {/* 좌측 썸네일 터치 -> 15초 모션 & 다각도 슬라이더 즉시 오픈 */}
              <TouchableOpacity
                activeOpacity={0.88}
                style={styles.shopDeckThumb}
                onPress={() => {
                  Haptics.selectionAsync();
                  if (prod.thumb || prod.video_url) {
                    setSliderProduct(prod);
                  } else {
                    navigation.navigate('Search', { externalSearch: code });
                  }
                }}
              >
                {prod.thumb ? (
                  <Image source={{ uri: prod.thumb }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                ) : (
                  <View style={styles.shopDeckFallback}>
                    <Ionicons name="pricetag-outline" size={14} color="#9CA3AF" />
                  </View>
                )}
                {hasVid && (
                  <View style={styles.miniVidPill}>
                    <Ionicons name="play" size={7} color="#FFFFFF" />
                  </View>
                )}
              </TouchableOpacity>

              {/* 중앙 스펙 터치 -> 카탈로그 상세 검색 연결 */}
              <TouchableOpacity
                activeOpacity={0.85}
                style={{ flex: 1, marginRight: 8 }}
                onPress={() => navigation.navigate('Search', { externalSearch: code })}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <View style={[styles.deckRolePill, trim && { backgroundColor: '#FEF3C7' }]}>
                    <Text style={[styles.deckRoleTxt, trim && { color: '#92400E' }]}>
                      {trim ? prod.sub_category || '부자재 · 주문전용' : '원단'}
                    </Text>
                  </View>
                  <Text numberOfLines={1} style={styles.deckCodeTxt}>
                    {code}
                  </Text>
                </View>
                <Text numberOfLines={1} style={styles.deckMetaTxt}>
                  {prod.comp
                    ? translateComp
                      ? translateComp(prod.comp)
                      : prod.comp
                    : prod.supplier || '카탈로그 상세 스펙 보기'}
                  {prod.price > 0 ? ` · ₩${Number(prod.price).toLocaleString()}` : ''}
                </Text>
              </TouchableOpacity>

              {/* 우측 액션: 단추·부자재는 스와치 버튼 없이 '옵션·주문 ›', 원단은 '+ 스와치' */}
              {trim ? (
                <TouchableOpacity
                  style={styles.deckTrimOrderBtn}
                  onPress={() => navigation.navigate('Search', { externalSearch: code })}
                >
                  <Text style={styles.deckTrimOrderTxt}>옵션·주문 ›</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[styles.deckSwatchBtn, inSwatchCart && styles.deckSwatchBtnOn]}
                  onPress={() => {
                    if (prod.thumb || prod.comp) handleToggleFabricSwatchInFeed(prod);
                    else navigation.navigate('Search', { externalSearch: code });
                  }}
                >
                  <Text style={[styles.deckSwatchTxt, inSwatchCart && { color: '#FFFFFF' }]}>
                    {inSwatchCart ? '담김 ✓' : '+ 스와치'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })}
      </View>
    );
  };

  // 상단 고정 헤더
  const fixedTopHeader = (
    <View style={styles.fixedHeader}>
      {isSearchActive ? (
        <View style={styles.searchBarBox}>
          <Ionicons name="search" size={18} color="#9CA3AF" style={{ marginLeft: 10 }} />
          <TextInput
            style={styles.searchInput}
            placeholder="라운지 수배글 · 품번 · 키워드 검색..."
            placeholderTextColor="#9CA3AF"
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCorrect={false}
            spellCheck={false}
            returnKeyType="search"
            onSubmitEditing={() => Keyboard.dismiss()}
            autoFocus
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} style={{ paddingHorizontal: 6 }}>
              <Ionicons name="close-circle" size={17} color="#D1D5DB" />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={() => {
              Keyboard.dismiss();
              setSearchActive(false);
              setSearchQuery('');
            }}
            style={{ paddingHorizontal: 10 }}
          >
            <Text style={{ fontWeight: '600', color: '#4B5563', fontSize: 13.5 }}>취소</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start' }}>
            <TouchableOpacity onPress={openSidebar} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="menu-outline" size={24} color="#111827" />
            </TouchableOpacity>
          </View>

          <View
            pointerEvents="box-none"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              bottom: 0,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <TouchableWithoutFeedback onPress={handleLogoPress}>
              <Animated.View style={{ transform: [{ scale: logoAnim }], opacity: logoAnim }}>
                <BrandLogo variant="header" isMini={__R.IS_MINI} />
              </Animated.View>
            </TouchableWithoutFeedback>
          </View>

          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 13 }}>
            <TouchableOpacity
              onPress={() => setNotifOpen(true)}
              style={{ position: 'relative' }}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Ionicons name="notifications-outline" size={22} color="#111827" />
              {unreadNotifCount > 0 && (
                <View style={styles.notifBadge}>
                  <Text style={styles.notifBadgeText}>{unreadNotifCount}</Text>
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                if (homeSection === 'SHOWCASE') {
                  navigation.navigate('Search');
                } else {
                  setSearchActive(true);
                }
              }}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Ionicons name="search-outline" size={22} color="#111827" />
            </TouchableOpacity>
          </View>
        </>
      )}
    </View>
  );

  // 텍스 라운지 상단 허브 (오늘의 집 스타일 3대 액션 카드 + 필터 + 피드/사진 그리드 뷰 스위치)
  const feedSubHeader = (
    <View style={styles.headerContainer}>
      {isSearchActive && searchQuery.trim().length >= 2 && (
        <TouchableOpacity
          style={styles.catalogBridgeBanner}
          onPress={() => {
            const q = searchQuery.trim();
            setSearchActive(false);
            setSearchQuery('');
            navigation.navigate('Search', { externalSearch: q });
          }}
        >
          <Ionicons name="cube-outline" size={16} color="#EA580C" />
          <Text style={{ flex: 1, fontSize: 12.5, fontWeight: '700', color: '#9A3412', marginLeft: 6 }}>
            '{searchQuery.trim().toUpperCase()}' 원단 · 단추를 디지털 카탈로그에서 바로 찾기
          </Text>
          <Text style={{ fontSize: 12, fontWeight: '800', color: '#EA580C' }}>이동 ›</Text>
        </TouchableOpacity>
      )}

      {!isSearchActive && (!profile?.company || !profile?.address) && (
        <TouchableOpacity style={styles.setupBanner} onPress={() => navigation.navigate('History')}>
          <Text style={styles.setupBannerTxt}>무료 스와치 수령을 위해 업체명과 배송 주소를 등록해 주세요</Text>
          <Text style={styles.setupBannerLink}>설정 →</Text>
        </TouchableOpacity>
      )}

      {/* 오늘의 집 스타일 3대 실무 소싱 액션 허브 */}
      {!isSearchActive && (
        <View style={styles.actionHubWrap}>
          <View style={styles.actionHubTopRow}>
            <TouchableOpacity
              activeOpacity={0.86}
              style={styles.primarySourcingAction}
              onPress={() => openComposerWithPreset('원단수배', false)}
            >
              <View style={styles.sourcingIconCircle}>
                <Ionicons name="camera-outline" size={20} color="#EA580C" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sourcingActionTitle}>사진으로 원단 · 단추 수배하기</Text>
                <Text style={styles.sourcingActionSub}>
                  찾으시는 의류·스와치 사진을 올리면 매칭 품번을 안내해 드려요
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={17} color="#9A3412" />
            </TouchableOpacity>
          </View>

          <View style={styles.subActionsDualRow}>
            <TouchableOpacity
              activeOpacity={0.85}
              style={styles.subActionCard}
              onPress={() => openComposerWithPreset('제작레퍼런스', false)}
            >
              <Ionicons name="sparkles-outline" size={15} color="#111827" />
              <Text style={styles.subActionCardTxt}>원단×단추 조합 공유</Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.85}
              style={styles.subActionCard}
              onPress={() => openComposerWithPreset('공장수배', false)}
            >
              <Ionicons name="cut-outline" size={15} color="#111827" />
              <Text style={styles.subActionCardTxt}>샘플실 · 봉제공장 수배</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 피드 카테고리 탭 + 우측 [피드 / 사진 모아보기] 뷰 모드 토글 */}
      <View style={styles.feedFilterBarRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingLeft: __R.IS_MINI ? 12 : 16, paddingRight: 8, alignItems: 'center' }}
        >
          {['추천', '원단수배', '제작레퍼런스', '공장수배', '인스타그램', '인기', '내가 쓴 글', 'QnA', '업계동향'].map(
            (tab) => {
              const active = activeFeed === tab;
              const isIgTab = tab === '인스타그램';
              return (
                <TouchableOpacity
                  key={tab}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setActiveFeed(tab);
                  }}
                  style={[
                    styles.feedTabBtn,
                    isIgTab && !active && { borderColor: '#FED7AA', backgroundColor: '#FFF4ED' },
                    active && styles.feedTabBtnActive,
                  ]}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    {isIgTab && (
                      <Ionicons name="logo-instagram" size={12} color={active ? '#FFFFFF' : '#EA580C'} />
                    )}
                    <Text
                      style={[
                        styles.feedTabText,
                        isIgTab && !active && { color: '#EA580C', fontWeight: '700' },
                        active && styles.feedTabTextActive,
                      ]}
                    >
                      {tab === '인스타그램' ? '@objectlab' : tab}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            }
          )}
        </ScrollView>

        <View style={styles.viewModeSwitchBox}>
          <TouchableOpacity
            style={[styles.viewModeIconBtn, loungeViewMode === 'FEED' && styles.viewModeIconBtnOn]}
            onPress={() => {
              Haptics.selectionAsync();
              setLoungeViewMode('FEED');
            }}
          >
            <Ionicons
              name="list"
              size={15}
              color={loungeViewMode === 'FEED' ? '#111827' : '#9CA3AF'}
            />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.viewModeIconBtn, loungeViewMode === 'PHOTO_GRID' && styles.viewModeIconBtnOn]}
            onPress={() => {
              Haptics.selectionAsync();
              setLoungeViewMode('PHOTO_GRID');
            }}
          >
            <Ionicons
              name="grid"
              size={14}
              color={loungeViewMode === 'PHOTO_GRID' ? '#111827' : '#9CA3AF'}
            />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  // '사진 모아보기(2열 그리드)' 카드 렌더러 (오늘의 집 사진 피드 스타일)
  const renderPhotoGridCard = ({ item }) => {
    const igPermalink = extractInstagramPermalink(item);
    const isIgPost = Boolean(igPermalink);
    const codes = parseCodesFromPost(item);
    const firstTaggedThumb = codes.map((c) => taggedProductMap[c]?.thumb).find(Boolean);
    const coverUri = item.images?.[0] || firstTaggedThumb || null;
    const extraPhotos = Array.isArray(item.images) ? item.images.length : 0;
    const cleanTxt = stripRawFabricTags(item.content || '');
    const isLiked = likedPosts.includes(item.id);

    return (
      <TouchableOpacity
        activeOpacity={0.88}
        style={styles.photoGridCard}
        onPress={() => navigation.navigate('PostDetail', { post: item })}
      >
        <View style={styles.photoGridImgWrap}>
          {coverUri ? (
            <Image source={{ uri: coverUri }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={180} />
          ) : (
            <View style={{ flex: 1, backgroundColor: '#F3F4F6' }} />
          )}

          <View style={styles.photoGridCatPill}>
            <Text style={styles.photoGridCatTxt}>
              {isIgPost ? 'OBJECT LAB' : item.category || '라운지'}
            </Text>
          </View>

          {extraPhotos > 1 && (
            <View style={styles.photoGridCountBadge}>
              <Ionicons name="copy-outline" size={10} color="#FFFFFF" />
              <Text style={{ color: '#FFFFFF', fontSize: 9.5, fontWeight: '800' }}>{extraPhotos}</Text>
            </View>
          )}

          {codes.length > 0 && (
            <View style={styles.photoGridTagBadge}>
              <Ionicons name="pricetag" size={10} color="#FFFFFF" />
              <Text style={{ color: '#FFFFFF', fontSize: 9.5, fontWeight: '800' }}>
                태그 자재 {codes.length}
              </Text>
            </View>
          )}
        </View>

        <View style={{ padding: 10 }}>
          <Text numberOfLines={2} style={styles.photoGridCaption}>
            {cleanTxt || '태그된 원단 · 부자재 상세 보기'}
          </Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
            <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: '600', color: '#6B7280', flex: 1 }}>
              {isIgPost ? 'objectlab.kr' : item.author_name}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Ionicons name={isLiked ? 'heart' : 'heart-outline'} size={13} color={isLiked ? '#DC2626' : '#9CA3AF'} />
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#6B7280' }}>{item.likes || 0}</Text>
            </View>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
      <View ref={containerRef} collapsable={false} style={{ flex: 1 }}>
        <FastBootManager />
        {fixedTopHeader}

        {!isSearchActive && (
          <View style={styles.topSectionSwitchBar}>
            {[
              { key: 'SHOWCASE', label: '쇼케이스 · 랭킹', badge: 'HOT' },
              { key: 'LOUNGE', label: '텍스 라운지' },
            ].map((sec) => {
              const on = homeSection === sec.key;
              return (
                <TouchableOpacity
                  key={sec.key}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setHomeSection(sec.key);
                  }}
                  style={[styles.topSectionTab, on && styles.topSectionTabOn]}
                >
                  <Text style={[styles.topSectionTabTxt, on && styles.topSectionTabTxtOn]}>
                    {sec.label}
                  </Text>
                  {sec.badge && (
                    <View style={styles.hotMiniBadge}>
                      <Text style={styles.hotMiniBadgeTxt}>{sec.badge}</Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {homeSection === 'SHOWCASE' && !isSearchActive ? (
          <ShowcaseView
            navigation={navigation}
            scrollRef={showcaseScrollRef}
            onScrollOffsetChange={(y) => {
              showcaseOffsetRef.current = y;
            }}
            onSwitchToLounge={() => setHomeSection('LOUNGE')}
          />
        ) : isLoading && !isRefetching ? (
          <View style={{ padding: 16 }}>
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </View>
        ) : (
          <FlatList
            key={`lounge-${loungeViewMode}`}
            ref={flatListRef}
            numColumns={loungeViewMode === 'PHOTO_GRID' ? 2 : 1}
            columnWrapperStyle={
              loungeViewMode === 'PHOTO_GRID'
                ? { paddingHorizontal: 12, gap: 10, justifyContent: 'space-between' }
                : undefined
            }
            data={finalFeedData}
            extraData={[cart, likedPosts, bookmarkedIds, taggedProductMap, loungeViewMode]}
            keyExtractor={(item) => item.id.toString()}
            ListHeaderComponent={feedSubHeader}
            refreshing={isRefetching}
            onRefresh={refetch}
            initialNumToRender={6}
            maxToRenderPerBatch={6}
            windowSize={5}
            removeClippedSubviews={Platform.OS === 'android'}
            onEndReached={() => {
              if (hasNextPage && !isFetchingNextPage) fetchNextPage();
            }}
            onEndReachedThreshold={0.5}
            ListFooterComponent={
              isFetchingNextPage ? (
                <ActivityIndicator size="small" color="#111827" style={{ marginVertical: 16 }} />
              ) : null
            }
            onScroll={(e) => {
              scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
            }}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{
              paddingBottom: Math.max(96, kbOverlap + 24),
              backgroundColor: loungeViewMode === 'PHOTO_GRID' ? '#F8F9FA' : '#FFFFFF',
            }}
            ListEmptyComponent={
              <View style={{ alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24 }}>
                <Ionicons name="chatbubbles-outline" size={38} color="#D1D5DB" style={{ marginBottom: 8 }} />
                <Text style={styles.emptySearchText}>
                  {loungeViewMode === 'PHOTO_GRID'
                    ? '해당 분류에 사진이 첨부된 게시물이 없습니다.'
                    : '아직 등록된 게시글이 없습니다.'}
                </Text>
                <TouchableOpacity
                  style={[styles.igOpenBtn, { marginTop: 12, backgroundColor: '#111827', borderColor: '#111827' }]}
                  onPress={() => openComposerWithPreset('원단수배', false)}
                >
                  <Text style={[styles.igOpenBtnTxt, { color: '#FFFFFF' }]}>+ 첫 수배 · 레퍼런스 글 남기기</Text>
                </TouchableOpacity>
              </View>
            }
            renderItem={(props) => {
              if (loungeViewMode === 'PHOTO_GRID') return renderPhotoGridCard(props);

              const { item } = props;
              const igPermalink = extractInstagramPermalink(item);
              const isIgPost = Boolean(igPermalink);
              const isMe =
                !isIgPost &&
                ((item.author_name === currentUser && item.author_name !== '익명') ||
                  myAuthoredPostIds.includes(item.id));
              const isFollowing = followingList.includes(item.author_name);
              const isLiked = likedPosts.includes(item.id);
              const isBookmarked = bookmarkedIds.includes(item.id);
              const cleanPostText = stripRawFabricTags(item.content || '');

              return (
                <TouchableOpacity
                  style={styles.threadCard}
                  onPress={() => navigation.navigate('PostDetail', { post: item })}
                  activeOpacity={0.85}
                >
                  <View style={styles.threadLeftCol}>
                    <View style={{ position: 'relative' }}>
                      {isIgPost ? (
                        <View style={[styles.avatar, { backgroundColor: '#111827', borderColor: '#111827' }]}>
                          <Ionicons name="logo-instagram" size={18} color="#FFFFFF" />
                        </View>
                      ) : (
                        <View style={styles.avatar}>
                          <Text style={styles.avatarText}>{(item.author_name || '익').charAt(0)}</Text>
                        </View>
                      )}
                      {!isIgPost && !isMe && !isFollowing && !item.is_anonymous && item.author_name !== '익명' && (
                        <TouchableOpacity
                          style={styles.followBadge}
                          onPress={() => followMutation.mutate(item.author_name)}
                        >
                          <Ionicons name="add" size={10} color="#FFFFFF" />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>

                  <View style={styles.threadRightCol}>
                    <View style={styles.threadHeader}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
                        <Text style={styles.authorName}>
                          {isIgPost ? 'objectlab.kr' : item.author_name}
                        </Text>
                        {!isIgPost && item.author_company ? (
                          <Text style={styles.companySubLabel}>{item.author_company}</Text>
                        ) : null}
                        {isIgPost && (
                          <View style={styles.officialPill}>
                            <Text style={styles.officialPillTxt}>OBJECT LAB</Text>
                          </View>
                        )}
                        {!isIgPost && item.threads_handle ? (
                          <TouchableOpacity
                            onPress={() => openThreadsProfile(item.threads_handle)}
                            style={{ marginLeft: 2 }}
                          >
                            <Ionicons name="at-circle" size={16} color="#111827" />
                          </TouchableOpacity>
                        ) : null}
                        <Text style={styles.postTime}>{getTimeAgo(item.created_at)}</Text>
                      </View>
                      <TouchableOpacity onPress={() => handlePostOptions(item)} style={{ paddingHorizontal: 4 }}>
                        <Ionicons name="ellipsis-horizontal" size={18} color="#4B5563" />
                      </TouchableOpacity>
                    </View>

                    {!isIgPost && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2, marginBottom: 5 }}>
                        {item.category ? (
                          <View style={styles.catBadgeSoft}>
                            <Text style={styles.catBadgeSoftTxt}>{item.category}</Text>
                          </View>
                        ) : null}
                        {(item.category === '원단수배' || item.category === '공장수배') &&
                          (() => {
                            const done = item.content && item.content.startsWith('[수배완료]');
                            return (
                              <TouchableOpacity
                                disabled={!isMe}
                                onPress={async () => {
                                  const nextContent = done
                                    ? item.content.replace(/^\[수배완료\]\s*/, '')
                                    : `[수배완료] ${item.content}`;
                                  await supabase
                                    .from('community_posts')
                                    .update({ content: nextContent })
                                    .eq('id', item.id);
                                  queryClient.invalidateQueries({ queryKey: ['posts'] });
                                }}
                                style={[styles.sourcingChip, done && styles.sourcingChipDone]}
                              >
                                <View style={[styles.sourcingDot, { backgroundColor: done ? '#9CA3AF' : '#10B981' }]} />
                                <Text style={[styles.sourcingTxt, done && { color: '#6B7280' }]}>
                                  {done ? '매칭완료' : isMe ? '수배중 (완료 전환)' : '수배중'}
                                </Text>
                              </TouchableOpacity>
                            );
                          })()}
                      </View>
                    )}

                    {item.images && item.images.length > 0 ? (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={[styles.imageScroll, isIgPost && { marginTop: 6 }]}
                      >
                        {item.images.map((img, idx) => (
                          <TouchableOpacity
                            key={idx}
                            onPress={() => {
                              setViewerImages(item.images);
                              setViewerIndex(idx);
                            }}
                            activeOpacity={0.9}
                          >
                            <Image
                              source={{ uri: img }}
                              style={[
                                styles.threadImage,
                                item.images.length === 1 && {
                                  width: Math.round(SCREEN_WIDTH - 86),
                                  height: Math.round((SCREEN_WIDTH - 86) * 0.88),
                                },
                              ]}
                              contentFit="cover"
                              transition={200}
                            />
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    ) : null}

                    {cleanPostText ? (
                      <Text style={styles.postContent} numberOfLines={isIgPost ? 5 : undefined}>
                        {cleanPostText}
                      </Text>
                    ) : null}

                    {/* 오늘의 집 스타일 샵퍼블 원단·단추 카드덱 (15초 모션 슬라이더 & 단추 주문전용 분리) */}
                    {renderShoppableAttachedDeck(item)}

                    <View style={styles.interactionRow}>
                      <TouchableOpacity style={styles.actionBtn} onPress={() => likeMutation.mutate(item.id)}>
                        <Ionicons
                          name={isLiked ? 'heart' : 'heart-outline'}
                          size={20}
                          color={isLiked ? '#DC2626' : '#111827'}
                        />
                        <Text style={[styles.actionText, isLiked && { color: '#DC2626' }]}>
                          {item.likes > 0 ? item.likes : ''}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.actionBtn}
                        onPress={() => navigation.navigate('PostDetail', { post: item })}
                      >
                        <Ionicons
                          name="chatbubble-outline"
                          size={18}
                          color="#111827"
                          style={{ transform: [{ scaleX: -1 }] }}
                        />
                        <Text style={styles.actionText}>
                          {item.comments > 0 ? `답변 ${item.comments}` : '답변달기'}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity style={styles.actionBtn} onPress={() => toggleBookmark(item.id)}>
                        <Ionicons
                          name={isBookmarked ? 'bookmark' : 'bookmark-outline'}
                          size={18}
                          color={isBookmarked ? '#EA580C' : '#111827'}
                        />
                      </TouchableOpacity>

                      <TouchableOpacity style={styles.actionBtn} onPress={() => handleShare(item)}>
                        <Ionicons name="paper-plane-outline" size={18} color="#111827" />
                      </TouchableOpacity>

                      {isIgPost && (
                        <TouchableOpacity
                          style={{ marginLeft: 'auto' }}
                          onPress={() => Linking.openURL(igPermalink).catch(() => {})}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#6B7280' }}>원본 ↗</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                </TouchableOpacity>
              );
            }}
          />
        )}

        {/* 좌측 사이드바 */}
        <Modal visible={isSidebarVisible} transparent animationType="none" onRequestClose={() => closeSidebar()}>
          <View style={styles.sidebarOverlay}>
            <TouchableOpacity style={{ flex: 1 }} onPress={() => closeSidebar()} activeOpacity={1} />
            <Animated.View style={[styles.sidebarContent, { transform: [{ translateX: sidebarAnim }] }]}>
              <View style={styles.sidebarHeader}>
                <Text style={styles.sidebarTitle}>라운지 메뉴</Text>
                <View style={{ flexDirection: 'row', gap: 16 }}>
                  <TouchableOpacity
                    onPress={() =>
                      closeSidebar(() => {
                        setHomeSection('LOUNGE');
                        openComposerWithPreset('원단수배', false);
                      })
                    }
                  >
                    <Ionicons name="create-outline" size={24} color="#111827" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => closeSidebar()}>
                    <Ionicons name="close" size={25} color="#111827" />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.quickActionRow}>
                <TouchableOpacity
                  style={styles.quickActionBtn}
                  onPress={() =>
                    closeSidebar(() => {
                      setHomeSection('LOUNGE');
                      setActiveFeed('좋아요');
                    })
                  }
                >
                  <Ionicons name="heart-outline" size={20} color="#111827" />
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#374151', marginTop: 2 }}>좋아요</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.quickActionBtn}
                  onPress={() =>
                    closeSidebar(() => {
                      setHomeSection('LOUNGE');
                      setActiveFeed('저장됨');
                    })
                  }
                >
                  <Ionicons name="bookmark-outline" size={20} color="#111827" />
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#374151', marginTop: 2 }}>스크랩북</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.sidebarCard}>
                {['추천', '원단수배', '제작레퍼런스', '인스타그램', '인기', '팔로잉', '내가 쓴 글'].map((fName, idx, arr) => (
                  <View key={fName}>
                    <TouchableOpacity
                      style={styles.sidebarItem}
                      onPress={() =>
                        closeSidebar(() => {
                          setHomeSection('LOUNGE');
                          setActiveFeed(fName);
                        })
                      }
                    >
                      <Text
                        style={[
                          styles.sidebarItemText,
                          activeFeed === fName && { fontWeight: '700', color: '#EA580C' },
                        ]}
                      >
                        {fName === '인스타그램' ? '공식 아카이브 (@objectlab.kr)' : fName}
                      </Text>
                      {activeFeed === fName && <Ionicons name="checkmark" size={19} color="#EA580C" />}
                    </TouchableOpacity>
                    {idx < arr.length - 1 && <View style={styles.dividerLine} />}
                  </View>
                ))}
              </View>

              <View style={[styles.sidebarCard, { marginTop: 14 }]}>
                <TouchableOpacity
                  style={styles.sidebarItem}
                  onPress={() => closeSidebar(() => navigation.navigate('Reservation'))}
                >
                  <Text style={styles.sidebarItemText}>쇼룸 방문 예약하기</Text>
                  <Ionicons name="calendar-outline" size={19} color="#111827" />
                </TouchableOpacity>
                <View style={styles.dividerLine} />
                <TouchableOpacity style={styles.sidebarItem} onPress={() => closeSidebar(() => setNoticeVisible(true))}>
                  <Text style={styles.sidebarItemText}>공지 · 이용가이드</Text>
                  <Ionicons name="megaphone-outline" size={19} color="#111827" />
                </TouchableOpacity>
              </View>
            </Animated.View>
          </View>
        </Modal>

        {/* 공지사항 모달 */}
        <Modal visible={isNoticeVisible} animationType="slide" transparent onRequestClose={() => setNoticeVisible(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.noticeContent}>
              <View style={styles.modalHeader}>
                <TouchableOpacity onPress={() => setNoticeVisible(false)} style={{ padding: 4 }}>
                  <Ionicons name="close" size={25} color="#111827" />
                </TouchableOpacity>
                <Text style={styles.modalTitle}>공지 · 이용가이드</Text>
                <View style={{ width: 32 }} />
              </View>

              <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
                {NOTICES.map((n, idx) => (
                  <TouchableOpacity
                    key={idx}
                    style={styles.noticeItem}
                    activeOpacity={0.8}
                    onPress={() => setExpandedNoticeIdx(expandedNoticeIdx === idx ? -1 : idx)}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={n.urgent ? styles.noticeBadge : styles.noticeBadgeNormal}>{n.badge}</Text>
                      <Ionicons
                        name={expandedNoticeIdx === idx ? 'chevron-up' : 'chevron-down'}
                        size={18}
                        color="#6B7280"
                      />
                    </View>
                    <Text style={styles.noticeTitle}>{n.title}</Text>
                    <Text style={styles.noticeDate}>{n.date}</Text>
                    {expandedNoticeIdx === idx && (
                      <View style={{ marginTop: 10, backgroundColor: '#F8F9FA', padding: 13, borderRadius: 10 }}>
                        <Text style={{ fontSize: 13, color: '#374151', lineHeight: 20 }}>{n.body}</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>

        {/* 오늘의 집 스타일 소싱 수배 & 레퍼런스 작성 모달 */}
        <Modal
          visible={isWriteModalVisible}
          animationType="slide"
          transparent
          onRequestClose={() => setWriteModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              style={styles.modalContent}
            >
              <View style={styles.modalHeader}>
                <TouchableOpacity
                  onPress={() => {
                    setEditingPostId(null);
                    setNewPostContent('');
                    setAttachedCodes([]);
                    setWriteModalVisible(false);
                  }}
                >
                  <Text style={styles.modalCancel}>취소</Text>
                </TouchableOpacity>
                <Text style={styles.modalTitle}>
                  {editingPostId ? '게시글 수정' : `${selectedCategory} 작성`}
                </Text>
                <TouchableOpacity
                  style={[
                    styles.headerPublishBtn,
                    !newPostContent.trim() && attachedCodes.length === 0 && { opacity: 0.4 },
                  ]}
                  onPress={() => postMutation.mutate()}
                  disabled={postMutation.isPending || (!newPostContent.trim() && attachedCodes.length === 0)}
                >
                  {postMutation.isPending ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>
                      {editingPostId ? '수정' : '등록'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>

              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
                keyboardShouldPersistTaps="handled"
              >
                {/* 1. 주제 카테고리 선택 */}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                  {CATEGORIES.map((cat) => (
                    <TouchableOpacity
                      key={cat}
                      onPress={() => {
                        Haptics.selectionAsync();
                        setSelectedCategory(cat);
                      }}
                      style={[styles.categoryBtn, selectedCategory === cat && styles.categoryBtnActive]}
                    >
                      <Text
                        style={[
                          styles.categoryBtnText,
                          selectedCategory === cat && styles.categoryBtnTextActive,
                        ]}
                      >
                        {cat}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                {/* 2. 사진 촬영 및 앨범 첨부 바 */}
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                  <TouchableOpacity style={styles.mediaPickBtn} onPress={captureCameraPhoto}>
                    <Ionicons name="camera-outline" size={18} color="#EA580C" />
                    <Text style={[styles.mediaPickBtnTxt, { color: '#EA580C' }]}>카메라 촬영</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.mediaPickBtn} onPress={pickImage}>
                    <Ionicons name="images-outline" size={18} color="#111827" />
                    <Text style={styles.mediaPickBtnTxt}>앨범 사진 첨부 ({selectedImages.length}/4)</Text>
                  </TouchableOpacity>
                </View>

                {selectedImages.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                    {selectedImages.map((uri, idx) => (
                      <View key={idx} style={{ position: 'relative', marginRight: 10 }}>
                        <Image source={{ uri }} style={styles.previewImage} contentFit="cover" />
                        <TouchableOpacity
                          onPress={() => setSelectedImages((prev) => prev.filter((_, i) => i !== idx))}
                          style={styles.removeImgBtn}
                        >
                          <Ionicons name="close" size={13} color="#FFFFFF" />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </ScrollView>
                )}

                {/* 3. 수배·레퍼런스 빠른 조건 칩 (터치 시 본문에 깔끔하게 자동 입력) */}
                {SOURCING_QUICK_SPECS[selectedCategory] && (
                  <View style={{ marginBottom: 10 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#6B7280', marginBottom: 6 }}>
                      빠른 조건 태그 (터치하여 본문에 추가)
                    </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      {SOURCING_QUICK_SPECS[selectedCategory].map((spec) => (
                        <TouchableOpacity
                          key={spec}
                          style={styles.quickSpecChip}
                          onPress={() => {
                            Haptics.selectionAsync();
                            const token = `[${spec}] `;
                            if (!newPostContent.includes(token.trim())) {
                              setNewPostContent((prev) => (prev ? `${token}${prev}` : token));
                            }
                          }}
                        >
                          <Text style={styles.quickSpecChipTxt}>+ {spec}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}

                {/* 4. 본문 입력창 */}
                <TextInput
                  style={styles.writeInputBox}
                  placeholder={
                    selectedCategory === '원단수배'
                      ? '찾으시는 원단 혼용률, 중량감, 어울리는 단추 규격이나 목표 단가를 적어주세요...'
                      : selectedCategory === '제작레퍼런스'
                      ? '사용하신 원단과 단추 매칭 조합, 봉제 팁을 공유해 주세요...'
                      : '내용을 입력해 주세요...'
                  }
                  placeholderTextColor="#9CA3AF"
                  multiline
                  value={newPostContent}
                  onChangeText={setNewPostContent}
                />

                {/* 5. 실시간 DB 원단 · 단추 품번 검색 태깅 박스 */}
                <View style={styles.dbTagBox}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 7 }}>
                    <Ionicons name="pricetag-outline" size={14} color="#EA580C" />
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#111827' }}>
                      원단 · 단추 카탈로그 품번 태그 연결
                    </Text>
                  </View>

                  <View style={styles.dbTagSearchInputWrap}>
                    <Ionicons name="search" size={15} color="#9CA3AF" />
                    <TextInput
                      style={styles.dbTagSearchInput}
                      placeholder="품번 또는 소재 검색 (예: KT-3101, MKH95, 소뿔)"
                      placeholderTextColor="#9CA3AF"
                      autoCapitalize="characters"
                      value={tagSearchInput}
                      onChangeText={setTagSearchInput}
                    />
                    {tagSearchInput.length > 0 && (
                      <TouchableOpacity onPress={() => setTagSearchInput('')}>
                        <Ionicons name="close-circle" size={16} color="#D1D5DB" />
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* DB 실시간 검색 결과 드롭다운 */}
                  {dbTagSuggestions.length > 0 && (
                    <View style={{ marginTop: 8, gap: 5 }}>
                      {dbTagSuggestions.map((sug) => {
                        const trim = isTrimItem(sug);
                        return (
                          <TouchableOpacity
                            key={`${sug.item_category}-${sug.article}`}
                            style={styles.dbSugRow}
                            onPress={() => attachCodeToDraft(sug.article)}
                          >
                            {sug.thumb ? (
                              <Image source={{ uri: sug.thumb }} style={styles.dbSugThumb} contentFit="cover" />
                            ) : (
                              <View style={[styles.dbSugThumb, { justifyContent: 'center', alignItems: 'center' }]}>
                                <Ionicons name="cube-outline" size={14} color="#9CA3AF" />
                              </View>
                            )}
                            <View style={{ flex: 1, marginLeft: 8 }}>
                              <Text style={{ fontSize: 13, fontWeight: '800', color: '#111827' }}>
                                {sug.article}
                              </Text>
                              <Text numberOfLines={1} style={{ fontSize: 11, color: '#6B7280' }}>
                                {trim ? sug.sub_category || '부자재' : sug.comp || sug.supplier || '원단'}
                              </Text>
                            </View>
                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#EA580C' }}>+ 태그</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}

                  {/* 내 장바구니 · 관심 품목 빠른 태그 추천 */}
                  {mySavedCandidateCodes.length > 0 && dbTagSuggestions.length === 0 && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
                      {mySavedCandidateCodes.map((code) => {
                        const added = attachedCodes.includes(String(code).toUpperCase());
                        return (
                          <TouchableOpacity
                            key={code}
                            onPress={() => attachCodeToDraft(code)}
                            style={[styles.tagAddChip, added && { backgroundColor: '#111827', borderColor: '#111827' }]}
                          >
                            <Text style={[styles.tagAddChipTxt, added && { color: '#FFFFFF' }]}>
                              {added ? `✓ ${code}` : `+ 내 보관함: ${code}`}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  )}

                  {/* 첨부 완료된 품번 칩 목록 */}
                  {attachedCodes.length > 0 && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                      {attachedCodes.map((code) => (
                        <View key={`att-${code}`} style={styles.attachedPill}>
                          <Text style={{ fontSize: 12, fontWeight: '800', color: '#111827' }}>{code}</Text>
                          <TouchableOpacity
                            onPress={() => setAttachedCodes((prev) => prev.filter((c) => c !== code))}
                          >
                            <Ionicons name="close-circle" size={16} color="#6B7280" />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}
                </View>

                {/* 6. 익명 설정 & Threads 핸들 */}
                <View style={styles.writeBottomOptionRow}>
                  {!editingPostId && (
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Text style={styles.anonymousText}>익명으로 질문/작성</Text>
                      <Switch
                        value={isAnonymous}
                        onValueChange={setIsAnonymous}
                        trackColor={{ false: '#E5E7EB', true: '#111827' }}
                        thumbColor="#FFFFFF"
                        style={{ transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }] }}
                      />
                    </View>
                  )}
                </View>

                {!isAnonymous && !editingPostId && (
                  <View style={styles.threadsInputBox}>
                    <Ionicons name="at" size={16} color="#6B7280" />
                    <TextInput
                      style={styles.threadsInput}
                      placeholder="인스타 / Threads 계정 표기 (선택)"
                      placeholderTextColor="#9CA3AF"
                      value={threadsHandle}
                      onChangeText={setThreadsHandle}
                      autoCapitalize="none"
                    />
                  </View>
                )}
              </ScrollView>
            </KeyboardAvoidingView>
          </View>
        </Modal>

        {/* 태그된 자재 썸네일 터치 시 즉시 열리는 15초 모션 & 다각도 슬라이더 */}
        <MediaQuickSliderModal
          visible={Boolean(sliderProduct)}
          item={sliderProduct}
          onClose={() => setSliderProduct(null)}
          onOpenDetail={(it) => navigation.navigate('Search', { externalSearch: it.article })}
          onAddSwatch={
            sliderProduct && !isTrimItem(sliderProduct)
              ? (it) => handleToggleFabricSwatchInFeed(it)
              : undefined
          }
          inCart={
            sliderProduct && !isTrimItem(sliderProduct)
              ? cart.some(
                  (c) =>
                    String(c.article || '').toUpperCase() === String(sliderProduct.article || '').toUpperCase() &&
                    (c.orderType || '스와치') === '스와치'
                )
              : false
          }
        />

        <SmartZoomView
          visible={!!viewerImages}
          images={viewerImages}
          initialIndex={viewerIndex}
          title="첨부 사진 확대"
          onClose={() => setViewerImages(null)}
        />
        <ConciergeFAB />
        <NotificationCenterModal visible={notifOpen} onClose={() => setNotifOpen(false)} navigation={navigation} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fixedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: __R.IS_MINI ? 12 : 16,
    height: __R.IS_MINI ? 46 : 50,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
    zIndex: 20,
  },
  topSectionSwitchBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
    gap: 20,
  },
  topSectionTab: {
    paddingVertical: 11,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  topSectionTabOn: { borderBottomColor: '#111827' },
  topSectionTabTxt: { fontSize: 14, fontWeight: '600', color: '#9CA3AF' },
  topSectionTabTxtOn: { fontWeight: '800', color: '#111827' },
  hotMiniBadge: { backgroundColor: '#FFF4ED', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4 },
  hotMiniBadgeTxt: { fontSize: 9, fontWeight: '800', color: '#EA580C' },

  headerContainer: { backgroundColor: '#FFFFFF' },
  notifBadge: {
    position: 'absolute',
    top: -3,
    right: -4,
    backgroundColor: '#EA580C',
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
  },
  notifBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '700' },
  searchBarBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
    height: __R.IS_MINI ? 35 : 38,
  },
  searchInput: { flex: 1, marginLeft: 8, fontSize: 13.5, color: '#111827', paddingVertical: 0 },

  catalogBridgeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF4ED',
    marginHorizontal: 14,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  setupBanner: {
    backgroundColor: '#FFF4ED',
    marginHorizontal: __R.IS_MINI ? 12 : 16,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FED7AA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  setupBannerTxt: { fontSize: 12, fontWeight: '600', color: '#9A3412', flex: 1, marginRight: 8 },
  setupBannerLink: { fontSize: 12, fontWeight: '700', color: '#EA580C' },
  emptySearchText: { textAlign: 'center', color: '#6B7280', fontSize: 13.5, fontWeight: '600' },

  actionHubWrap: {
    paddingHorizontal: __R.IS_MINI ? 12 : 16,
    paddingTop: 12,
    paddingBottom: 4,
    gap: 8,
  },
  actionHubTopRow: { width: '100%' },
  primarySourcingAction: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 13,
    padding: 12,
    gap: 10,
  },
  sourcingIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sourcingActionTitle: { fontSize: 14, fontWeight: '800', color: '#111827' },
  sourcingActionSub: { fontSize: 11.5, color: '#9A3412', marginTop: 2 },
  subActionsDualRow: { flexDirection: 'row', gap: 8 },
  subActionCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
    borderRadius: 10,
    paddingVertical: 9.5,
  },
  subActionCardTxt: { fontSize: 12, fontWeight: '700', color: '#374151' },

  feedFilterBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
    paddingVertical: 9,
  },
  feedTabBtn: {
    paddingHorizontal: __R.IS_MINI ? 11 : 13,
    paddingVertical: 6.5,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginRight: 6,
    backgroundColor: '#FFFFFF',
  },
  feedTabBtnActive: { backgroundColor: '#111827', borderColor: '#111827' },
  feedTabText: { fontSize: 12.5, fontWeight: '600', color: '#6B7280' },
  feedTabTextActive: { color: '#FFFFFF', fontWeight: '700' },

  viewModeSwitchBox: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    borderRadius: 9,
    padding: 2.5,
    marginRight: 12,
    marginLeft: 4,
  },
  viewModeIconBtn: { paddingHorizontal: 7, paddingVertical: 5, borderRadius: 7 },
  viewModeIconBtnOn: { backgroundColor: '#FFFFFF' },

  photoGridCard: {
    flex: 1,
    maxWidth: '48.6%',
    backgroundColor: '#FFFFFF',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#EAECEF',
    overflow: 'hidden',
    marginTop: 10,
  },
  photoGridImgWrap: {
    width: '100%',
    height: __R.IS_MINI ? 164 : 186,
    backgroundColor: '#F3F4F6',
  },
  photoGridCatPill: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: 'rgba(17,24,39,0.74)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  photoGridCatTxt: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800' },
  photoGridCountBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(17,24,39,0.68)',
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 8,
  },
  photoGridTagBadge: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(234,88,12,0.92)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
  },
  photoGridCaption: { fontSize: 12.5, fontWeight: '600', color: '#111827', lineHeight: 17.5 },

  officialPill: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  officialPillTxt: { fontSize: 9.5, fontWeight: '800', color: '#EA580C', letterSpacing: 0.3 },
  igOpenBtn: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 9,
  },
  igOpenBtnTxt: { fontSize: 12.5, fontWeight: '700', color: '#111827' },

  threadCard: {
    flexDirection: 'row',
    padding: __R.IS_MINI ? 12 : 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
    backgroundColor: '#FFFFFF',
  },
  threadLeftCol: { alignItems: 'center', width: 42 },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  avatarText: { color: '#111827', fontWeight: '700', fontSize: 14.5 },
  followBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    backgroundColor: '#111827',
    width: 17,
    height: 17,
    borderRadius: 8.5,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  threadRightCol: { flex: 1, paddingLeft: 8 },
  threadHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
  authorName: { fontSize: 14.5, fontWeight: '700', color: '#111827' },
  companySubLabel: { fontSize: 11.5, fontWeight: '600', color: '#6B7280' },
  postTime: { fontSize: 12, color: '#9CA3AF' },
  catBadgeSoft: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  catBadgeSoftTxt: { color: '#374151', fontWeight: '700', fontSize: 11 },

  sourcingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  sourcingChipDone: { backgroundColor: '#F3F4F6' },
  sourcingDot: { width: 5, height: 5, borderRadius: 2.5 },
  sourcingTxt: { fontSize: 10.5, fontWeight: '700', color: '#059669' },
  postContent: { fontSize: 14, color: '#111827', lineHeight: 20.5, marginTop: 3, marginBottom: 10 },

  imageScroll: { flexDirection: 'row', marginBottom: 9 },
  threadImage: {
    width: Math.round(__R.SCREEN_WIDTH * (__R.IS_MINI ? 0.54 : 0.6)),
    height: Math.round(__R.SCREEN_WIDTH * (__R.IS_MINI ? 0.64 : 0.7)),
    borderRadius: 12,
    marginRight: 8,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },

  shopDeckWrap: {
    backgroundColor: '#F8F9FA',
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#EAECEF',
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginBottom: 10,
  },
  shopDeckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  shopDeckThumb: {
    width: 42,
    height: 46,
    borderRadius: 7,
    overflow: 'hidden',
    backgroundColor: '#EAECEF',
    marginRight: 9,
  },
  shopDeckFallback: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  miniVidPill: {
    position: 'absolute',
    top: 3,
    left: 3,
    backgroundColor: 'rgba(234,88,12,0.92)',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
  },
  deckRolePill: {
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  deckRoleTxt: { fontSize: 9, fontWeight: '800', color: '#EA580C' },
  deckCodeTxt: { fontSize: 13.5, fontWeight: '800', color: '#111827' },
  deckMetaTxt: { fontSize: 11, color: '#6B7280', marginTop: 1.5 },
  deckSwatchBtn: {
    paddingHorizontal: 9.5,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },
  deckSwatchBtnOn: { backgroundColor: '#111827', borderColor: '#111827' },
  deckSwatchTxt: { fontSize: 11, fontWeight: '700', color: '#111827' },
  deckTrimOrderBtn: {
    paddingHorizontal: 9.5,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  deckTrimOrderTxt: { fontSize: 11, fontWeight: '700', color: '#374151' },

  interactionRow: { flexDirection: 'row', gap: 18, alignItems: 'center' },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  actionText: { fontSize: 12, color: '#6B7280', fontWeight: '600' },

  sidebarOverlay: { flex: 1, flexDirection: 'row', backgroundColor: 'rgba(17,24,39,0.4)' },
  sidebarContent: {
    width: SCREEN_WIDTH * 0.75,
    backgroundColor: '#F8F9FA',
    height: '100%',
    position: 'absolute',
    left: 0,
    top: 0,
    paddingHorizontal: 18,
    paddingTop: Platform.OS === 'ios' ? 58 : 28,
  },
  sidebarHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, marginBottom: 16 },
  sidebarTitle: { fontSize: 20, fontWeight: '800', color: '#111827' },
  quickActionRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  quickActionBtn: {
    flex: 1,
    height: 56,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  sidebarCard: { backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: '#EAECEF', overflow: 'hidden' },
  sidebarItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 14 },
  sidebarItemText: { fontSize: 14, fontWeight: '600', color: '#111827' },
  dividerLine: { height: 1, backgroundColor: '#F3F4F6', marginHorizontal: 18 },

  noticeContent: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, height: '80%' },
  noticeItem: { borderBottomWidth: 1, borderBottomColor: '#F3F4F6', paddingVertical: 18 },
  noticeBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#EA580C',
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 4,
    marginBottom: 6,
  },
  noticeBadgeNormal: {
    alignSelf: 'flex-start',
    backgroundColor: '#6B7280',
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 4,
    marginBottom: 6,
  },
  noticeTitle: { fontSize: 15, fontWeight: '700', color: '#111827', marginBottom: 4 },
  noticeDate: { fontSize: 12, color: '#9CA3AF' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(17,24,39,0.48)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, height: '92%' },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  modalCancel: { fontSize: 14.5, color: '#4B5563', fontWeight: '600' },
  modalTitle: { fontSize: 15.5, fontWeight: '800', color: '#111827' },
  headerPublishBtn: {
    backgroundColor: '#111827',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
  },

  mediaPickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10.5,
    borderRadius: 10,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  mediaPickBtnTxt: { fontSize: 12.5, fontWeight: '700', color: '#111827' },
  previewImage: { width: 92, height: 92, borderRadius: 10 },
  removeImgBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: 'rgba(17,24,39,0.75)',
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
  },

  quickSpecChip: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    marginRight: 6,
  },
  quickSpecChipTxt: { fontSize: 11.5, fontWeight: '700', color: '#374151' },

  writeInputBox: {
    minHeight: 120,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
    borderRadius: 11,
    padding: 12,
    fontSize: 14.5,
    color: '#111827',
    lineHeight: 21,
    textAlignVertical: 'top',
  },

  dbTagBox: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  dbTagSearchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 9,
    paddingHorizontal: 10,
    height: 39,
  },
  dbTagSearchInput: { flex: 1, marginLeft: 6, fontSize: 13, color: '#111827', paddingVertical: 0 },
  dbSugRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  dbSugThumb: { width: 34, height: 34, borderRadius: 6, backgroundColor: '#F3F4F6' },

  tagAddChip: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 10,
    paddingVertical: 5.5,
    borderRadius: 8,
    marginRight: 6,
  },
  tagAddChipTxt: { color: '#EA580C', fontSize: 11.5, fontWeight: '700' },
  attachedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#111827',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },

  categoryBtn: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 15, backgroundColor: '#F3F4F6', marginRight: 7 },
  categoryBtnActive: { backgroundColor: '#111827' },
  categoryBtnText: { fontSize: 12.5, color: '#6B7280', fontWeight: '700' },
  categoryBtnTextActive: { color: '#FFFFFF', fontWeight: '800' },

  writeBottomOptionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginTop: 12,
  },
  anonymousText: { fontSize: 12.5, fontWeight: '600', color: '#4B5563', marginRight: 4 },
  threadsInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#EAECEF',
    paddingHorizontal: 11,
    height: 40,
    borderRadius: 8,
    marginTop: 8,
  },
  threadsInput: { flex: 1, marginLeft: 8, fontSize: 13, color: '#111827' },
});