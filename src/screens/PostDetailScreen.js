import React, { useState, useContext, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ActivityIndicator,
  Share,
  ScrollView,
  Alert,
  Linking,
  Dimensions,
  Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';
import SmartZoomView from '../components/SmartZoomView';
import { MediaQuickSliderModal } from '../components/FabricMediaGallery';
import * as PostFabricDeckMod from '../components/PostFabricDeck';
import { resolveUserDisplayName } from '../utils';
import { extractInstagramPermalink } from './CommunityScreen';
import * as __R from '../utils/responsive';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const PHOTO_CARD_W = SCREEN_WIDTH - (__R.IS_MINI ? 24 : 32);

const isTrimItem = (prodOrCode) => {
  const cat = String(prodOrCode?.item_category || '').toLowerCase();
  const art = String(typeof prodOrCode === 'string' ? prodOrCode : prodOrCode?.article || '')
    .trim()
    .toUpperCase();
  return cat === 'button' || cat === 'accessory' || /^MK(H|W|U|P|OP|M|S|L)\d+/i.test(art);
};

const stripMaterialTags = (text = '') =>
  String(text || '')
    .replace(/\n?\[(?:원단|자재|단추|부자재):\s*[A-Za-z0-9_#/-]+\s*\]/g, '')
    .trim();

// 명시적 태그([원단:CODE])와 본문 내 품번 패턴(KT-3101, MKH95, OBJ039 등)을 함께 추출
const extractCodesFromTextOrPost = (target, isMainPost = false) => {
  const explicit = new Set();
  const implicit = new Set();
  const raw = String(typeof target === 'string' ? target : target?.content || '');

  const tagRgx = /\[(?:원단|자재|단추|부자재):\s*([A-Za-z0-9_#/-]+)\s*\]/g;
  let m;
  while ((m = tagRgx.exec(raw)) !== null) {
    if (m[1]) explicit.add(m[1].trim().toUpperCase());
  }

  if (isMainPost && typeof PostFabricDeckMod?.extractArticleCodesFromPost === 'function') {
    try {
      (PostFabricDeckMod.extractArticleCodesFromPost(target) || []).forEach((c) => {
        if (c) explicit.add(String(c).trim().toUpperCase());
      });
    } catch {}
  }

  const codePattern = /\b(MK(?:H|W|U|P|OP|M|S|L)\d{1,4}|OBJ\d{2,4}(?:-[A-Z0-9-]+)?|[A-Z]{2,5}-\d{3,5}[A-Z0-9-]*)\b/gi;
  let cm;
  while ((cm = codePattern.exec(raw)) !== null) {
    const token = cm[1].trim().toUpperCase();
    if (!explicit.has(token)) implicit.add(token);
  }

  return {
    explicit: Array.from(explicit).slice(0, 6),
    implicit: Array.from(implicit).slice(0, 6),
  };
};

const getTimeAgo = (dateString) => {
  if (!dateString) return '';
  const diffMin = Math.floor((Date.now() - new Date(dateString).getTime()) / 60000);
  if (diffMin < 1) return '방금';
  if (diffMin < 60) return `${diffMin}분`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}시간`;
  const diffDay = Math.floor(diffHour / 24);
  return diffDay < 7 ? `${diffDay}일` : new Date(dateString).toLocaleDateString('ko-KR');
};

const isOfficialManagerName = (name = '') =>
  /object|오브젝트|매니저|랩/i.test(String(name || ''));

const QUICK_COMMENT_PHRASES = [
  '유사 조직 품번 추천드립니다.',
  '쇼룸에 실물 스와치 비치되어 있습니다.',
  '이 원단과 어울리는 단추 조합입니다.',
];

const CommentNode = ({
  item,
  allComments,
  setReplyingTo,
  currentUser,
  postAuthorName,
  onDeleteComment,
  renderMaterialDeck,
  depth = 0,
}) => {
  const replies = allComments.filter((c) => c.parent_id === item.id);
  const [expanded, setExpanded] = useState(depth < 1);
  const cleanComment = stripMaterialTags(item.content || '');
  const isPostAuthor = item.author_name && item.author_name !== '익명' && item.author_name === postAuthorName;
  const isManager = isOfficialManagerName(item.author_name);

  return (
    <View style={{ marginLeft: depth === 0 ? 0 : depth === 1 ? 38 : 18 }}>
      <View style={[styles.commentCard, depth > 0 && { paddingLeft: 0, paddingTop: 8 }]}>
        <View style={[styles.commentLeftCol, depth > 0 && { width: 30 }]}>
          <View
            style={[
              styles.commentAvatar,
              depth > 0 && { width: 26, height: 26 },
              isManager && { backgroundColor: '#111827' },
            ]}
          >
            <Text
              style={[
                styles.commentAvatarText,
                depth > 0 && { fontSize: 11.5 },
                isManager && { color: '#FFFFFF' },
              ]}
            >
              {item.author_name ? item.author_name.charAt(0) : '익'}
            </Text>
          </View>
          {expanded && replies.length > 0 && <View style={styles.verticalLine} />}
        </View>

        <View style={[styles.commentRightCol, depth > 0 && { paddingBottom: 8 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap', flex: 1 }}>
              <Text style={styles.commentAuthor}>{item.author_name}</Text>
              {isManager && (
                <View style={styles.managerPill}>
                  <Text style={styles.managerPillTxt}>매니저 추천</Text>
                </View>
              )}
              {!isManager && isPostAuthor && (
                <View style={styles.authorMiniPill}>
                  <Text style={styles.authorMiniPillTxt}>작성자</Text>
                </View>
              )}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={styles.commentTime}>{getTimeAgo(item.created_at)}</Text>
              {item.author_name === currentUser && (
                <TouchableOpacity onPress={() => onDeleteComment(item.id)}>
                  <Ionicons name="trash-outline" size={14} color="#DC2626" />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {cleanComment ? <Text style={styles.commentText}>{cleanComment}</Text> : null}

          {/* 댓글에 태그되거나 언급된 원단·단추 샵퍼블 카드덱 */}
          {renderMaterialDeck(item, false)}

          <View style={styles.commentActions}>
            <TouchableOpacity
              style={{ flexDirection: 'row', alignItems: 'center' }}
              onPress={() => setReplyingTo(item)}
            >
              <Ionicons
                name="chatbubble-outline"
                size={13.5}
                color="#6B7280"
                style={{ transform: [{ scaleX: -1 }] }}
              />
              <Text style={{ fontSize: 12, color: '#6B7280', marginLeft: 4, fontWeight: '600' }}>
                답글 달기
              </Text>
            </TouchableOpacity>
          </View>

          {replies.length > 0 && !expanded && (
            <TouchableOpacity onPress={() => setExpanded(true)} style={styles.toggleReplyBtn}>
              <View style={styles.toggleLine} />
              <Text style={styles.toggleText}>답글 {replies.length}개 보기</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {expanded &&
        replies.map((reply) => (
          <CommentNode
            key={reply.id}
            item={reply}
            allComments={allComments}
            setReplyingTo={setReplyingTo}
            currentUser={currentUser}
            postAuthorName={postAuthorName}
            onDeleteComment={onDeleteComment}
            renderMaterialDeck={renderMaterialDeck}
            depth={depth + 1}
          />
        ))}
    </View>
  );
};

export default function PostDetailScreen({ route, navigation }) {
  const initialPost = route?.params?.post || {};
  const [postContent, setPostContent] = useState(initialPost.content || '');
  const [fullImages, setFullImages] = useState(Array.isArray(initialPost.images) ? initialPost.images : []);
  const post = useMemo(
    () => ({ ...initialPost, content: postContent, images: fullImages }),
    [initialPost, postContent, fullImages]
  );

  useEffect(() => {
    const expectedCnt = Number(initialPost?.image_count || initialPost?.slide_count || 0);
    if (!initialPost?.id || (expectedCnt > 0 && fullImages.length >= expectedCnt) || expectedCnt === 1) return;
    let alive = true;
    (async () => {
      const { data } = await supabase
        .from('community_posts')
        .select('images')
        .eq('id', initialPost.id)
        .maybeSingle();
      if (!alive || !data?.images) return;
      let arr = Array.isArray(data.images) ? data.images : [];
      if (typeof data.images === 'string' && data.images.trim().startsWith('[')) {
        try { arr = JSON.parse(data.images); } catch {}
      }
      if (arr.length > fullImages.length) setFullImages(arr);
    })();
    return () => { alive = false; };
  }, [initialPost?.id]);

  const {
    profile,
    cart = [],
    updateCart,
    favorites = [],
    checkDuplicateArticle,
    translateComp,
    blockedUsers = [],
    blockUser,
    myAuthoredPostIds = [],
  } = useContext(AppContext);

  const currentUser = resolveUserDisplayName(profile);
  const queryClient = useQueryClient();

  const [newComment, setNewComment] = useState('');
  const [commentTagOpen, setCommentTagOpen] = useState(false);
  const [commentTagSearch, setCommentTagSearch] = useState('');
  const [stagedCommentCodes, setStagedCommentCodes] = useState([]);

  const [viewerIndex, setViewerIndex] = useState(-1);
  const [photoSlideIdx, setPhotoSlideIdx] = useState(0);
  const [sliderProduct, setSliderProduct] = useState(null);
  const [replyingTo, setReplyingTo] = useState(null);
  const [likeDelta, setLikeDelta] = useState(0);
  const [bookmarkedIds, setBookmarkedIds] = useState([]);

  useEffect(() => {
    AsyncStorage.getItem('BOOKMARKED_POSTS')
      .then((v) => v && setBookmarkedIds(JSON.parse(v)))
      .catch(() => {});
  }, []);

  const isBookmarked = bookmarkedIds.includes(post.id);

  const toggleBookmark = async () => {
    Haptics.selectionAsync();
    const next = isBookmarked
      ? bookmarkedIds.filter((x) => x !== post.id)
      : [...bookmarkedIds, post.id];
    setBookmarkedIds(next);
    await AsyncStorage.setItem('BOOKMARKED_POSTS', JSON.stringify(next)).catch(() => {});
  };

  const { data: likedPosts = [] } = useQuery({
    queryKey: ['likes', currentUser],
    queryFn: async () => {
      const { data } = await supabase
        .from('community_likes')
        .select('post_id')
        .eq('user_name', currentUser);
      return data ? data.map((l) => l.post_id) : [];
    },
  });

  const isLiked = likedPosts.includes(post.id);

  const toggleLikeMutation = useMutation({
    mutationFn: async () => {
      if (isLiked) {
        await supabase
          .from('community_likes')
          .delete()
          .match({ post_id: post.id, user_name: currentUser });
        await supabase.rpc('decrement_like', { row_id: post.id });
      } else {
        await supabase
          .from('community_likes')
          .insert([{ post_id: post.id, user_name: currentUser }]);
        await supabase.rpc('increment_like', { row_id: post.id });
      }
    },
    onMutate: () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setLikeDelta((d) => d + (isLiked ? -1 : 1));
      queryClient.setQueryData(['likes', currentUser], (old = []) =>
        isLiked ? old.filter((id) => id !== post.id) : [...old, post.id]
      );
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['likes', currentUser] });
      queryClient.invalidateQueries({ queryKey: ['posts'] });
    },
  });

  const { data: comments = [], isLoading } = useQuery({
    queryKey: ['comments', post.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('community_comments')
        .select('*')
        .eq('post_id', post.id)
        .order('created_at', { ascending: true });
      if (error) throw new Error(error.message);
      return data || [];
    },
  });

  const visibleComments = useMemo(
    () => comments.filter((c) => !blockedUsers.includes(c.author_name)),
    [comments, blockedUsers]
  );

  // 본문 + 전체 댓글에 등장하는 모든 원단·단추·스팟(OBJ) 품번 후보 수집
  const allCandidateCodes = useMemo(() => {
    const set = new Set();
    const postParsed = extractCodesFromTextOrPost(post, true);
    postParsed.explicit.forEach((c) => set.add(c));
    postParsed.implicit.forEach((c) => set.add(c));

    visibleComments.forEach((cm) => {
      const parsed = extractCodesFromTextOrPost(cm, false);
      parsed.explicit.forEach((c) => set.add(c));
      parsed.implicit.forEach((c) => set.add(c));
    });

    stagedCommentCodes.forEach((c) => set.add(c));
    return Array.from(set)
      .filter((c) => /^[A-Za-z0-9_#-]+$/.test(c))
      .slice(0, 30);
  }, [post, visibleComments, stagedCommentCodes]);

  // 대소문자 구분 없이 카탈로그(products) + 쇼룸 스팟(deadstock_rolls) 동시 매칭
  const { data: materialInfoMap = {} } = useQuery({
    queryKey: ['post-detail-materials', allCandidateCodes.join(',')],
    enabled: allCandidateCodes.length > 0,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const map = {};
      const orClause = allCandidateCodes.map((c) => `article.ilike.${c}`).join(',');
      const spotOrClause = allCandidateCodes
        .map((c) => `article_number.ilike.${c},obj_code.ilike.${c},sku_code.ilike.${c}`)
        .join(',');

      const [prodRes, spotRes] = await Promise.all([
        supabase.from('products').select('*').or(orClause).limit(60),
        supabase
          .from('deadstock_rolls')
          .select('article_number, obj_code, sku_code, supplier, comp, stock_m, price_krw, thumb, detail_images, video_url, status')
          .not('status', 'in', '("SOLD","HIDDEN")')
          .or(spotOrClause)
          .limit(40),
      ]);

      (prodRes.data || []).forEach((p) => {
        const k = String(p.article || '').trim().toUpperCase();
        if (!map[k] || (!map[k].video_url && p.video_url) || (!map[k].thumb && p.thumb)) {
          map[k] = { ...p };
        }
      });

      (spotRes.data || []).forEach((sp) => {
        const keys = [sp.article_number, sp.obj_code, sp.sku_code]
          .filter(Boolean)
          .map((x) => String(x).trim().toUpperCase());
        keys.forEach((k) => {
          if (map[k]) {
            map[k]._spotMeters = Number(((map[k]._spotMeters || 0) + Number(sp.stock_m || 0)).toFixed(1));
          } else if (allCandidateCodes.includes(k)) {
            map[k] = {
              article: sp.article_number || sp.obj_code,
              supplier: sp.supplier || 'OBJECT',
              comp: sp.comp || '쇼룸 스팟 원단',
              price: sp.price_krw || 0,
              unit: 'M',
              thumb: sp.thumb || null,
              detail_images: sp.detail_images || [],
              video_url: sp.video_url || '',
              item_category: 'fabric',
              _spotMeters: Number(sp.stock_m || 0),
            };
          }
        });
      });

      return map;
    },
  });

  // 댓글 자재 태그 검색창 실시간 자동완성
  const { data: commentSearchResults = [] } = useQuery({
    queryKey: ['comment-tag-search', commentTagSearch],
    enabled: commentTagOpen && commentTagSearch.trim().length >= 2,
    queryFn: async () => {
      const q = commentTagSearch.trim();
      const { data } = await supabase
        .from('products')
        .select('article, supplier, brand, comp, price, thumb, item_category, sub_category, video_url')
        .or(`article.ilike.%${q}%,sub_category.ilike.%${q}%,comp.ilike.%${q}%`)
        .order('thumb', { ascending: false, nullsFirst: false })
        .limit(6);
      return data || [];
    },
  });

  const mySavedCandidateCodes = useMemo(
    () =>
      Array.from(
        new Set([...cart.map((c) => c.article), ...favorites.map((f) => f.article)].filter(Boolean))
      ).slice(0, 10),
    [cart, favorites]
  );

  // 댓글들에서 추천된 모든 자재 목록 집계 (상단 요약 덱 표시용)
  const commentRecommendedCodes = useMemo(() => {
    const set = new Set();
    visibleComments.forEach((cm) => {
      const { explicit, implicit } = extractCodesFromTextOrPost(cm, false);
      explicit.forEach((c) => set.add(c));
      implicit.forEach((c) => {
        if (materialInfoMap[c]) set.add(c);
      });
    });
    return Array.from(set);
  }, [visibleComments, materialInfoMap]);

  const handleToggleFabricSwatch = (prod) => {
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

    const pushItem = () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      updateCart([
        {
          ...prod,
          cartId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          priceNum: prod.price || prod.priceNum || 0,
          orderType: '스와치',
          estYards: 1,
          project: '기본 보관함',
          itemMemo: '[라운지 추천 스와치]',
        },
        ...cart,
      ]);
    };

    const prevDate = checkDuplicateArticle?.(prod.article);
    if (prevDate) {
      Alert.alert('과거 스와치 신청 이력', `${prevDate}에 신청하셨던 품번입니다. 다시 담을까요?`, [
        { text: '취소', style: 'cancel' },
        { text: '담기', onPress: pushItem },
      ]);
    } else {
      pushItem();
    }
  };

  const commentMutation = useMutation({
    mutationFn: async (commentData) => {
      const { data, error } = await supabase
        .from('community_comments')
        .insert([commentData])
        .select();
      if (error) throw new Error(error.message);
      return data;
    },
    onMutate: async (newObj) => {
      await queryClient.cancelQueries({ queryKey: ['comments', post.id] });
      const prev = queryClient.getQueryData(['comments', post.id]);
      queryClient.setQueryData(['comments', post.id], (old = []) => [
        ...old,
        {
          id: Date.now(),
          post_id: post.id,
          author_name: currentUser,
          content: newObj.content,
          parent_id: newObj.parent_id,
          created_at: new Date().toISOString(),
        },
      ]);
      setNewComment('');
      setStagedCommentCodes([]);
      setCommentTagOpen(false);
      setCommentTagSearch('');
      setReplyingTo(null);
      Keyboard.dismiss();
      return { prev };
    },
    onError: (err, _v, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['comments', post.id], ctx.prev);
      Alert.alert('댓글 작성 실패', err.message);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['comments', post.id] });
      queryClient.invalidateQueries({ queryKey: ['posts'] });
      supabase.rpc('increment_comment', { row_id: post.id });
    },
  });

  const submitCommentWithTags = () => {
    const cleanTxt = newComment.trim();
    if (!cleanTxt && stagedCommentCodes.length === 0) return;
    const bodyTxt = cleanTxt || '추천 자재 품번 첨부드립니다.';
    const tagLines = stagedCommentCodes.map((c) => `[원단:${c}]`).join('\n');
    const finalContent = [bodyTxt, tagLines].filter(Boolean).join('\n');

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    commentMutation.mutate({
      post_id: post.id,
      author_name: currentUser,
      content: finalContent,
      parent_id: replyingTo ? replyingTo.id : null,
    });
  };

  const stageCodeForComment = (rawCode) => {
    const clean = String(rawCode || '')
      .split('·')[0]
      .trim()
      .toUpperCase();
    if (!clean) return;
    Haptics.selectionAsync();
    setStagedCommentCodes((prev) => (prev.includes(clean) ? prev : [...prev, clean].slice(0, 4)));
    setCommentTagSearch('');
  };

  const igPermalink = extractInstagramPermalink(post);
  const isIgPost = Boolean(igPermalink);
  const isMine =
    !isIgPost &&
    ((post.author_name === currentUser && post.author_name !== '익명') ||
      myAuthoredPostIds.includes(post.id));

  const handlePostMenu = () => {
    Alert.alert('게시물 옵션', '', [
      ...(isIgPost
        ? [
            {
              text: '인스타그램 원본 열기',
              onPress: () => Linking.openURL(igPermalink).catch(() => {}),
            },
          ]
        : []),
      ...(isMine
        ? [
            {
              text: '내 게시글 삭제',
              style: 'destructive',
              onPress: async () => {
                await supabase.from('community_posts').delete().eq('id', post.id);
                queryClient.invalidateQueries({ queryKey: ['posts'] });
                navigation.goBack();
              },
            },
          ]
        : []),
      ...(!isMine && !isIgPost && post.author_name !== '익명'
        ? [
            {
              text: `${post.author_name} 님 차단하기`,
              style: 'destructive',
              onPress: () => {
                blockUser?.(post.author_name);
                navigation.goBack();
              },
            },
          ]
        : []),
      {
        text: '공유하기',
        onPress: () =>
          Share.share({ message: `[Object.tex 라운지] ${post.author_name}:\n${stripMaterialTags(post.content)}` }),
      },
      ...(!isIgPost
        ? [
            {
              text: '신고하기',
              style: 'destructive',
              onPress: () => Alert.alert('신고 접수', '관리자 검토 후 조치됩니다.'),
            },
          ]
        : []),
      { text: '취소', style: 'cancel' },
    ]);
  };

  const handleDeleteComment = (cid) => {
    Alert.alert('댓글 삭제', '작성하신 댓글을 삭제할까요?', [
      { text: '취소', style: 'cancel' },
      {
        text: '삭제',
        style: 'destructive',
        onPress: async () => {
          await supabase.from('community_comments').delete().eq('id', cid);
          const nextCnt = Math.max(0, comments.length - 1);
          await supabase.from('community_posts').update({ comments: nextCnt }).eq('id', post.id);
          queryClient.invalidateQueries({ queryKey: ['comments', post.id] });
          queryClient.invalidateQueries({ queryKey: ['posts'] });
        },
      },
    ]);
  };

  // 본문 및 각 댓글에서 공통으로 사용하는 샵퍼블 원단·부자재 카드덱 렌더러
  const renderMaterialDeck = (targetObj, isMainPost = false) => {
    const { explicit, implicit } = extractCodesFromTextOrPost(targetObj, isMainPost);
    const verifiedImplicit = implicit.filter((c) => Boolean(materialInfoMap[c]));
    const codes = Array.from(new Set([...explicit, ...verifiedImplicit])).slice(0, 6);
    if (codes.length === 0) return null;

    return (
      <View style={[styles.deckContainer, !isMainPost && { marginTop: 8, marginBottom: 2 }]}>
        {codes.map((code) => {
          const prod = materialInfoMap[code] || { article: code };
          const trim = isTrimItem(prod);
          const hasVid = Boolean(prod.video_url);
          const inSwatchCart =
            !trim &&
            cart.some(
              (c) =>
                String(c.article || '').toUpperCase() === String(prod.article || code).toUpperCase() &&
                (c.orderType || '스와치') === '스와치'
            );

          return (
            <View key={`${isMainPost ? 'post' : targetObj.id}-${code}`} style={styles.deckRow}>
              <TouchableOpacity
                activeOpacity={0.88}
                style={styles.deckThumbBox}
                onPress={() => {
                  Haptics.selectionAsync();
                  if (prod.thumb || prod.video_url) setSliderProduct(prod);
                  else navigation.navigate('Search', { externalSearch: prod.article || code });
                }}
              >
                {prod.thumb ? (
                  <Image source={{ uri: prod.thumb }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                ) : (
                  <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                    <Ionicons name="pricetag-outline" size={14} color="#9CA3AF" />
                  </View>
                )}
                {hasVid && (
                  <View style={styles.deckVidDot}>
                    <Ionicons name="play" size={7} color="#FFFFFF" />
                  </View>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.85}
                style={{ flex: 1, marginRight: 8 }}
                onPress={() => navigation.navigate('Search', { externalSearch: prod.article || code })}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  <View style={[styles.deckRoleBadge, trim && { backgroundColor: '#FEF3C7' }]}>
                    <Text style={[styles.deckRoleTxt, trim && { color: '#92400E' }]}>
                      {trim ? prod.sub_category || '단추 · 주문전용' : '원단'}
                    </Text>
                  </View>
                  <Text numberOfLines={1} style={styles.deckCodeTxt}>
                    {prod.article || code}
                  </Text>
                  {prod._spotMeters > 0 && (
                    <View style={styles.spotBadgeMini}>
                      <Text style={styles.spotBadgeMiniTxt}>⚡스팟 {prod._spotMeters}M</Text>
                    </View>
                  )}
                </View>
                <Text numberOfLines={1} style={styles.deckSpecTxt}>
                  {prod.comp
                    ? translateComp
                      ? translateComp(prod.comp)
                      : prod.comp
                    : prod.supplier || '카탈로그 상세 스펙 보기'}
                  {prod.price > 0 ? ` · ₩${Number(prod.price).toLocaleString()}` : ''}
                </Text>
              </TouchableOpacity>

              {trim ? (
                <TouchableOpacity
                  style={styles.deckTrimBtn}
                  onPress={() => navigation.navigate('Search', { externalSearch: prod.article || code })}
                >
                  <Text style={styles.deckTrimBtnTxt}>옵션·주문 ›</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[styles.deckSwatchBtn, inSwatchCart && styles.deckSwatchBtnOn]}
                  onPress={() => {
                    if (prod.thumb || prod.comp) handleToggleFabricSwatch(prod);
                    else navigation.navigate('Search', { externalSearch: prod.article || code });
                  }}
                >
                  <Text style={[styles.deckSwatchBtnTxt, inSwatchCart && { color: '#FFFFFF' }]}>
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

  const displayLikes = Math.max(0, (post.likes || 0) + likeDelta);
  const rootComments = visibleComments.filter((c) => !c.parent_id);
  const cleanMainText = stripMaterialTags(post.content || '');
  const isSourcingPost = post.category === '원단수배' || post.category === '공장수배';
  const isSourcingDone = post.content && post.content.startsWith('[수배완료]');

  const renderPostHeader = () => (
    <View style={styles.mainPostContainer}>
      {/* 작성자 정보 & 수배 상태 토글 */}
      <View style={styles.threadHeader}>
        <View style={styles.authorProfile}>
          {isIgPost ? (
            <View style={[styles.avatar, { backgroundColor: '#111827', borderColor: '#111827' }]}>
              <Ionicons name="logo-instagram" size={18} color="#FFFFFF" />
            </View>
          ) : (
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {post.author_name ? post.author_name.charAt(0) : '익'}
              </Text>
            </View>
          )}
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.authorName}>{isIgPost ? 'objectlab.kr' : post.author_name}</Text>
              {!isIgPost && post.author_company ? (
                <Text style={{ fontSize: 12, fontWeight: '600', color: '#6B7280' }}>{post.author_company}</Text>
              ) : null}
              {isIgPost && (
                <View style={styles.igOfficialBadge}>
                  <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#EA580C' }}>OBJECT LAB</Text>
                </View>
              )}
            </View>
            <Text style={styles.postTime}>{getTimeAgo(post.created_at)}</Text>
          </View>
        </View>

        {isSourcingPost && (
          <TouchableOpacity
            disabled={!isMine}
            onPress={async () => {
              const nextContent = isSourcingDone
                ? post.content.replace(/^\[수배완료\]\s*/, '')
                : `[수배완료] ${post.content}`;
              setPostContent(nextContent);
              await supabase.from('community_posts').update({ content: nextContent }).eq('id', post.id);
              queryClient.invalidateQueries({ queryKey: ['posts'] });
            }}
            style={[styles.sourcingStatusPill, isSourcingDone && { backgroundColor: '#F3F4F6' }]}
          >
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: isSourcingDone ? '#9CA3AF' : '#10B981',
              }}
            />
            <Text
              style={{
                fontSize: 11,
                fontWeight: '800',
                color: isSourcingDone ? '#6B7280' : '#059669',
              }}
            >
              {isSourcingDone ? '매칭완료' : isMine ? '수배중 (완료 전환)' : '수배중'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {!isIgPost && post.category ? (
        <View style={styles.categorySoftTag}>
          <Text style={styles.categorySoftTagTxt}>{post.category}</Text>
        </View>
      ) : null}

      {/* 상단 와이드 슬라이드 이미지 캐러셀 (오늘의 집 레퍼런스 뷰) */}
      {Array.isArray(post.images) && post.images.length > 0 && (
        <View style={styles.heroCarouselWrap}>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => {
              const idx = Math.round(e.nativeEvent.contentOffset.x / PHOTO_CARD_W);
              setPhotoSlideIdx(idx);
            }}
          >
            {post.images.map((img, idx) => (
              <TouchableOpacity
                key={`hero-${idx}`}
                activeOpacity={0.92}
                style={{ width: PHOTO_CARD_W, height: Math.round(PHOTO_CARD_W * 0.96) }}
                onPress={() => setViewerIndex(idx)}
              >
                <Image source={{ uri: img }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={200} />
              </TouchableOpacity>
            ))}
          </ScrollView>

          {post.images.length > 1 && (
            <View style={styles.photoCounterPill}>
              <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>
                {photoSlideIdx + 1} / {post.images.length}
              </Text>
            </View>
          )}
        </View>
      )}

      {cleanMainText ? <Text style={styles.postContent}>{cleanMainText}</Text> : null}

      {/* 본문에 태그된 자재 덱 */}
      {renderMaterialDeck(post, true)}

      {isIgPost && (
        <TouchableOpacity
          style={styles.igExternalBtn}
          onPress={() => Linking.openURL(igPermalink).catch(() => {})}
        >
          <Ionicons name="logo-instagram" size={14} color="#111827" />
          <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#111827' }}>
            인스타그램 원본 게시물 열기 ↗
          </Text>
        </TouchableOpacity>
      )}

      {/* 좋아요 · 답변 · 스크랩 · 공유 액션 행 */}
      <View style={styles.interactionRow}>
        <TouchableOpacity style={styles.actionBtn} onPress={() => toggleLikeMutation.mutate()}>
          <Ionicons
            name={isLiked ? 'heart' : 'heart-outline'}
            size={21}
            color={isLiked ? '#DC2626' : '#111827'}
          />
          <Text style={[styles.actionText, isLiked && { color: '#DC2626', fontWeight: '700' }]}>
            {displayLikes > 0 ? displayLikes : '좋아요'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionBtn} onPress={() => setReplyingTo(null)}>
          <Ionicons
            name="chatbubble-outline"
            size={19}
            color="#111827"
            style={{ transform: [{ scaleX: -1 }] }}
          />
          <Text style={styles.actionText}>
            답변 {visibleComments.length}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionBtn} onPress={toggleBookmark}>
          <Ionicons
            name={isBookmarked ? 'bookmark' : 'bookmark-outline'}
            size={19}
            color={isBookmarked ? '#EA580C' : '#111827'}
          />
          <Text style={[styles.actionText, isBookmarked && { color: '#EA580C', fontWeight: '700' }]}>
            {isBookmarked ? '스크랩됨' : '스크랩'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionBtn, { marginLeft: 'auto' }]}
          onPress={() =>
            Share.share({ message: `[Object.tex 라운지] ${post.author_name}:\n${cleanMainText}` })
          }
        >
          <Ionicons name="paper-plane-outline" size={19} color="#111827" />
        </TouchableOpacity>
      </View>

      {/* 답변들에서 추천된 자재가 있을 때 상단에 한눈에 모아보는 요약 보드 */}
      {commentRecommendedCodes.length > 0 && (
        <View style={styles.answerMaterialsSummaryBox}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 8 }}>
            <Ionicons name="sparkles" size={13} color="#EA580C" />
            <Text style={{ fontSize: 12, fontWeight: '800', color: '#9A3412' }}>
              답변에서 추천된 원단 · 부자재 ({commentRecommendedCodes.length}종)
            </Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {commentRecommendedCodes.map((code) => {
              const p = materialInfoMap[code] || { article: code };
              const trim = isTrimItem(p);
              return (
                <TouchableOpacity
                  key={`ans-sum-${code}`}
                  activeOpacity={0.88}
                  style={styles.summaryMiniCard}
                  onPress={() => {
                    if (p.thumb || p.video_url) setSliderProduct(p);
                    else navigation.navigate('Search', { externalSearch: p.article || code });
                  }}
                >
                  <View style={styles.summaryMiniThumb}>
                    {p.thumb ? (
                      <Image source={{ uri: p.thumb }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                    ) : (
                      <Ionicons name="cube-outline" size={16} color="#9CA3AF" />
                    )}
                  </View>
                  <Text numberOfLines={1} style={{ fontSize: 9.5, fontWeight: '800', color: trim ? '#92400E' : '#EA580C', marginTop: 5 }}>
                    {trim ? p.sub_category || '부자재' : '추천 원단'}
                  </Text>
                  <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '800', color: '#111827' }}>
                    {p.article || code}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      <View style={styles.divider} />
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.navBar}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 8 }}>
            <Ionicons name="chevron-back" size={25} color="#111827" />
          </TouchableOpacity>
          <Text style={styles.navTitle}>{post.category ? `${post.category} 상세` : '라운지 상세'}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <TouchableOpacity onPress={toggleBookmark} style={{ padding: 7 }}>
              <Ionicons
                name={isBookmarked ? 'bookmark' : 'bookmark-outline'}
                size={21}
                color={isBookmarked ? '#EA580C' : '#111827'}
              />
            </TouchableOpacity>
            <TouchableOpacity onPress={handlePostMenu} style={{ padding: 7 }}>
              <Ionicons name="ellipsis-horizontal" size={21} color="#111827" />
            </TouchableOpacity>
          </View>
        </View>

        {isLoading ? (
          <ActivityIndicator size="large" color="#111827" style={{ marginTop: 50 }} />
        ) : (
          <FlatList
            data={rootComments}
            extraData={[visibleComments, materialInfoMap, cart]}
            keyExtractor={(item) => item.id.toString()}
            ListHeaderComponent={renderPostHeader}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 24 }}
            ListEmptyComponent={
              <View style={{ alignItems: 'center', paddingVertical: 32, paddingHorizontal: 20 }}>
                <Text style={styles.emptyText}>
                  첫 번째 답변이나 추천 원단·단추 품번을 태그해 보세요.
                </Text>
              </View>
            }
            renderItem={({ item }) => (
              <CommentNode
                item={item}
                allComments={visibleComments}
                setReplyingTo={setReplyingTo}
                currentUser={currentUser}
                postAuthorName={post.author_name}
                onDeleteComment={handleDeleteComment}
                renderMaterialDeck={renderMaterialDeck}
                depth={0}
              />
            )}
          />
        )}

        {/* 하단 스마트 답변 & 원단·단추 품번 추천 태깅 바 */}
        <View style={styles.keyboardBox}>
          {replyingTo ? (
            <View style={styles.replyingBanner}>
              <Text style={styles.replyingText}>@{replyingTo.author_name} 님에게 답글 남기는 중...</Text>
              <TouchableOpacity onPress={() => setReplyingTo(null)}>
                <Ionicons name="close-circle" size={19} color="#9CA3AF" />
              </TouchableOpacity>
            </View>
          ) : null}

          {/* [+ 자재태그] 클릭 시 열리는 실시간 원단·단추 검색 드로어 */}
          {commentTagOpen && (
            <View style={styles.tagPickerDrawer}>
              <View style={styles.tagSearchBar}>
                <Ionicons name="search" size={15} color="#9CA3AF" />
                <TextInput
                  style={styles.tagSearchInput}
                  placeholder="추천할 원단·단추 품번 검색 (예: KT-3101, MKH95, 소뿔)"
                  placeholderTextColor="#9CA3AF"
                  autoCapitalize="characters"
                  value={commentTagSearch}
                  onChangeText={setCommentTagSearch}
                />
                <TouchableOpacity onPress={() => setCommentTagOpen(false)} style={{ padding: 2 }}>
                  <Ionicons name="close" size={18} color="#6B7280" />
                </TouchableOpacity>
              </View>

              {commentSearchResults.length > 0 ? (
                <ScrollView style={{ maxHeight: 156, marginTop: 6 }} keyboardShouldPersistTaps="handled">
                  {commentSearchResults.map((sug) => {
                    const trim = isTrimItem(sug);
                    return (
                      <TouchableOpacity
                        key={`csug-${sug.item_category}-${sug.article}`}
                        style={styles.tagSugRow}
                        onPress={() => stageCodeForComment(sug.article)}
                      >
                        {sug.thumb ? (
                          <Image source={{ uri: sug.thumb }} style={styles.tagSugThumb} contentFit="cover" />
                        ) : (
                          <View style={[styles.tagSugThumb, { justifyContent: 'center', alignItems: 'center' }]}>
                            <Ionicons name="cube-outline" size={13} color="#9CA3AF" />
                          </View>
                        )}
                        <View style={{ flex: 1, marginLeft: 8 }}>
                          <Text style={{ fontSize: 13, fontWeight: '800', color: '#111827' }}>{sug.article}</Text>
                          <Text numberOfLines={1} style={{ fontSize: 11, color: '#6B7280' }}>
                            {trim ? sug.sub_category || '단추·부자재' : sug.comp || sug.supplier || '원단'}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#EA580C' }}>+ 추천 첨부</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              ) : mySavedCandidateCodes.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 7 }}>
                  {mySavedCandidateCodes.map((code) => (
                    <TouchableOpacity
                      key={`my-${code}`}
                      style={styles.myQuickTagChip}
                      onPress={() => stageCodeForComment(code)}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#EA580C' }}>+ {code}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : null}
            </View>
          )}

          {/* 댓글에 첨부 대기 중인 자재 칩 표시 */}
          {stagedCommentCodes.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 8, gap: 6 }}
            >
              {stagedCommentCodes.map((c) => (
                <View key={`stg-${c}`} style={styles.stagedCodePill}>
                  <Ionicons name="pricetag" size={11} color="#EA580C" />
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#111827' }}>{c}</Text>
                  <TouchableOpacity
                    onPress={() => setStagedCommentCodes((prev) => prev.filter((x) => x !== c))}
                  >
                    <Ionicons name="close-circle" size={15} color="#6B7280" />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          )}

          {/* 빠른 실무 답변 문구 칩 */}
          {!commentTagOpen && !newComment && isSourcingPost && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 8, gap: 6 }}
            >
              {QUICK_COMMENT_PHRASES.map((phr) => (
                <TouchableOpacity
                  key={phr}
                  style={styles.quickPhraseChip}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setNewComment(phr + ' ');
                    setCommentTagOpen(true);
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '600', color: '#4B5563' }}>{phr}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          <View style={styles.commentInputBox}>
            <TouchableOpacity
              style={[
                styles.attachMaterialBtn,
                (commentTagOpen || stagedCommentCodes.length > 0) && styles.attachMaterialBtnOn,
              ]}
              onPress={() => {
                Haptics.selectionAsync();
                setCommentTagOpen(!commentTagOpen);
              }}
            >
              <Ionicons
                name="pricetag-outline"
                size={15}
                color={commentTagOpen || stagedCommentCodes.length > 0 ? '#FFFFFF' : '#EA580C'}
              />
              <Text
                style={[
                  styles.attachMaterialBtnTxt,
                  (commentTagOpen || stagedCommentCodes.length > 0) && { color: '#FFFFFF' },
                ]}
              >
                자재태그
              </Text>
            </TouchableOpacity>

            <TextInput
              style={styles.commentInput}
              placeholder={
                replyingTo
                  ? '답글 입력...'
                  : '답변 또는 추천 품번 입력...'
              }
              placeholderTextColor="#9CA3AF"
              value={newComment}
              onChangeText={setNewComment}
            />

            <TouchableOpacity
              onPress={submitCommentWithTags}
              disabled={!newComment.trim() && stagedCommentCodes.length === 0}
            >
              <Text
                style={[
                  styles.commentSubmitText,
                  !newComment.trim() && stagedCommentCodes.length === 0 && { color: '#D1D5DB' },
                ]}
              >
                게시
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* 태그된 자재 썸네일 터치 시 즉시 열리는 15초 모션 & 다각도 슬라이더 */}
      <MediaQuickSliderModal
        visible={Boolean(sliderProduct)}
        item={sliderProduct}
        onClose={() => setSliderProduct(null)}
        onOpenDetail={(it) => navigation.navigate('Search', { externalSearch: it.article })}
        onAddSwatch={
          sliderProduct && !isTrimItem(sliderProduct)
            ? (it) => handleToggleFabricSwatch(it)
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
        visible={viewerIndex >= 0}
        images={post.images || []}
        initialIndex={Math.max(0, viewerIndex)}
        title="첨부 사진 확대"
        onClose={() => setViewerIndex(-1)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  navBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
    backgroundColor: '#FFFFFF',
  },
  navTitle: { fontSize: 15.5, fontWeight: '800', color: '#111827' },
  mainPostContainer: { padding: __R.IS_MINI ? 12 : 16 },
  threadHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  authorProfile: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EAECEF',
  },
  avatarText: { color: '#111827', fontWeight: '700', fontSize: 15 },
  authorName: { fontSize: 15, fontWeight: '700', color: '#111827' },
  postTime: { fontSize: 12, color: '#9CA3AF', marginTop: 1.5 },
  igOfficialBadge: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  sourcingStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 8,
  },
  categorySoftTag: {
    alignSelf: 'flex-start',
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8.5,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 10,
  },
  categorySoftTagTxt: { color: '#374151', fontWeight: '700', fontSize: 11.5 },

  heroCarouselWrap: {
    width: PHOTO_CARD_W,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#EAECEF',
    marginBottom: 12,
  },
  photoCounterPill: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    backgroundColor: 'rgba(17,24,39,0.72)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
  },

  postContent: { fontSize: 15, color: '#111827', lineHeight: 23, marginBottom: 12 },

  deckContainer: {
    backgroundColor: '#F8F9FA',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAECEF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 12,
  },
  deckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6.5,
  },
  deckThumbBox: {
    width: 44,
    height: 48,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#EAECEF',
    marginRight: 10,
  },
  deckVidDot: {
    position: 'absolute',
    top: 3,
    left: 3,
    backgroundColor: 'rgba(234,88,12,0.92)',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
  },
  deckRoleBadge: {
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 5.5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  deckRoleTxt: { fontSize: 9.5, fontWeight: '800', color: '#EA580C' },
  deckCodeTxt: { fontSize: 13.5, fontWeight: '800', color: '#111827' },
  spotBadgeMini: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 5.5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  spotBadgeMiniTxt: { fontSize: 9, fontWeight: '800', color: '#059669' },
  deckSpecTxt: { fontSize: 11, color: '#6B7280', marginTop: 1.5 },
  deckSwatchBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },
  deckSwatchBtnOn: { backgroundColor: '#111827', borderColor: '#111827' },
  deckSwatchBtnTxt: { fontSize: 11, fontWeight: '700', color: '#111827' },
  deckTrimBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  deckTrimBtnTxt: { fontSize: 11, fontWeight: '700', color: '#374151' },

  igExternalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
    marginBottom: 10,
    gap: 6,
  },
  interactionRow: { flexDirection: 'row', gap: 18, paddingVertical: 8, alignItems: 'center' },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  actionText: { fontSize: 13, color: '#4B5563', fontWeight: '600' },

  answerMaterialsSummaryBox: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  summaryMiniCard: {
    width: 104,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 7,
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  summaryMiniThumb: {
    width: '100%',
    height: 68,
    borderRadius: 7,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
  },

  divider: { height: 1, backgroundColor: '#EAECEF', marginTop: 14 },
  emptyText: { textAlign: 'center', color: '#9CA3AF', fontWeight: '600', fontSize: 13 },

  commentCard: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 13 },
  commentLeftCol: { width: 38, alignItems: 'center' },
  commentAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  commentAvatarText: { color: '#111827', fontWeight: '700', fontSize: 13 },
  verticalLine: { width: 1.5, flex: 1, backgroundColor: '#EAECEF', marginTop: 4, marginBottom: -12 },
  commentRightCol: { flex: 1, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#F8F9FA' },
  commentAuthor: { fontSize: 13.5, fontWeight: '700', color: '#111827' },
  managerPill: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 5.5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  managerPillTxt: { fontSize: 9.5, fontWeight: '800', color: '#EA580C' },
  authorMiniPill: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 5.5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  authorMiniPillTxt: { fontSize: 9.5, fontWeight: '700', color: '#4B5563' },
  commentTime: { fontSize: 11.5, color: '#9CA3AF' },
  commentText: { fontSize: 13.5, color: '#374151', lineHeight: 19.5, marginTop: 4 },
  commentActions: { flexDirection: 'row', marginTop: 7 },
  toggleReplyBtn: { marginTop: 10, flexDirection: 'row', alignItems: 'center' },
  toggleLine: { width: 20, height: 1, backgroundColor: '#D1D5DB', marginRight: 8 },
  toggleText: { fontSize: 12, color: '#6B7280', fontWeight: '600' },

  keyboardBox: { borderTopWidth: 1, borderTopColor: '#EAECEF', backgroundColor: '#FFFFFF' },
  replyingBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  replyingText: { fontSize: 12, color: '#4B5563', fontWeight: '600' },

  tagPickerDrawer: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  tagSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 9,
    paddingHorizontal: 10,
    height: 37,
  },
  tagSearchInput: { flex: 1, marginLeft: 6, fontSize: 12.5, color: '#111827', paddingVertical: 0 },
  tagSugRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EAECEF',
    marginBottom: 4,
  },
  tagSugThumb: { width: 32, height: 32, borderRadius: 6, backgroundColor: '#F3F4F6' },
  myQuickTagChip: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    marginRight: 6,
  },
  stagedCodePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 12,
  },
  quickPhraseChip: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 5.5,
    borderRadius: 12,
  },

  commentInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: __R.IS_MINI ? 10 : 12,
    paddingVertical: __R.IS_MINI ? 8 : 10,
    gap: 8,
  },
  attachMaterialBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 9,
    paddingVertical: 8,
    borderRadius: 14,
  },
  attachMaterialBtnOn: { backgroundColor: '#111827', borderColor: '#111827' },
  attachMaterialBtnTxt: { fontSize: 11.5, fontWeight: '800', color: '#EA580C' },
  commentInput: {
    flex: 1,
    backgroundColor: '#F3F4F6',
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: __R.IS_MINI ? 8.5 : 10,
    fontSize: 13.5,
    color: '#111827',
  },
  commentSubmitText: { fontSize: 14, fontWeight: '800', color: '#111827', paddingHorizontal: 4 },
});