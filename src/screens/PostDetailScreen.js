import React, { useState, useContext } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform, SafeAreaView, Modal, ActivityIndicator, Share, ScrollView, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../supabase';
import { AppContext } from '../contexts/AppContext';

import { Image } from 'expo-image';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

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

const CommentNode = ({ item, allComments, setReplyingTo, depth = 0 }) => {
  const replies = allComments.filter(c => c.parent_id === item.id);
  const [expanded, setExpanded] = useState(depth < 1);

  return (
    <View style={{ marginLeft: depth === 0 ? 0 : (depth === 1 ? 46 : 24) }}>
      <View style={[styles.commentCard, depth > 0 && { paddingLeft: 0, paddingTop: 8 }]}>
        <View style={[styles.commentLeftCol, depth > 0 && { width: 32 }]}>
          <View style={[styles.commentAvatar, depth > 0 && {width: 26, height: 26}]}><Text style={[styles.commentAvatarText, depth > 0 && {fontSize: 12}]}>{item.author_name ? item.author_name.charAt(0) : '익'}</Text></View>
          {expanded && replies.length > 0 && <View style={styles.verticalLine} />}
        </View>
        
        <View style={[styles.commentRightCol, depth > 0 && { borderBottomWidth: 0, paddingBottom: 8 }]}>
          <View style={{flexDirection: 'row', justifyContent: 'space-between'}}>
            <Text style={styles.commentAuthor}>{item.author_name}</Text>
            <Text style={styles.commentTime}>{getTimeAgo(item.created_at)}</Text>
          </View>
          <Text style={styles.commentText}>{item.content}</Text>
          
          <View style={styles.commentActions}>
            <TouchableOpacity><Ionicons name="heart-outline" size={16} color="#666" /></TouchableOpacity>
            <TouchableOpacity style={{marginLeft: 16, flexDirection: 'row', alignItems: 'center'}} onPress={() => setReplyingTo(item)}>
              <Ionicons name="chatbubble-outline" size={15} color="#666" style={{ transform: [{ scaleX: -1 }] }}/>
              <Text style={{fontSize: 12, color: '#666', marginLeft: 4}}>답글</Text>
            </TouchableOpacity>
          </View>

          {replies.length > 0 && !expanded && (
            <TouchableOpacity onPress={() => setExpanded(true)} style={styles.toggleReplyBtn}>
              <View style={styles.toggleLine} />
              <Text style={styles.toggleText}>답글 {replies.length}개 보기</Text>
            </TouchableOpacity>
          )}
          {replies.length > 0 && expanded && depth > 0 && (
            <TouchableOpacity onPress={() => setExpanded(false)} style={styles.toggleReplyBtn}>
              <View style={styles.toggleLine} />
              <Text style={styles.toggleText}>답글 숨기기</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
      
      {expanded && replies.map(reply => (
         <CommentNode key={reply.id} item={reply} allComments={allComments} setReplyingTo={setReplyingTo} depth={depth + 1} />
      ))}
    </View>
  );
};

export default function PostDetailScreen({ route, navigation }) {
  const { post } = route.params;
  const { profile } = useContext(AppContext);
  const currentUser = profile?.name || '익명';
  const queryClient = useQueryClient();

  const [newComment, setNewComment] = useState('');
  const [viewerImage, setViewerImage] = useState(null);
  const [replyingTo, setReplyingTo] = useState(null);

  const { data: comments = [], isLoading } = useQuery({
    queryKey: ['comments', post.id],
    queryFn: async () => {
      const { data, error } = await supabase.from('community_comments').select('*').eq('post_id', post.id).order('created_at', { ascending: true });
      if (error) throw new Error(error.message);
      return data;
    }
  });

  // 💡 [핵심] 낙관적 업데이트(Optimistic Update) 적용 Mutation
  const commentMutation = useMutation({
    mutationFn: async (commentData) => {
      const { data, error } = await supabase.from('community_comments').insert([commentData]).select();
      if (error) throw new Error(error.message);
      return data;
    },
    // 🚀 서버 요청을 보내자마자 0.01초 만에 캐시 데이터를 임시 업데이트!
    onMutate: async (newCommentObj) => {
      await queryClient.cancelQueries({ queryKey: ['comments', post.id] });
      const previousComments = queryClient.getQueryData(['comments', post.id]);

      const tempComment = {
        id: Date.now(),
        post_id: post.id,
        author_name: currentUser,
        content: newCommentObj.content,
        parent_id: newCommentObj.parent_id,
        created_at: new Date().toISOString()
      };

      queryClient.setQueryData(['comments', post.id], (old = []) => [...old, tempComment]);
      setNewComment('');
      setReplyingTo(null);

      return { previousComments };
    },
    // ❌ 서버 저장 실패 시 원래대로 롤백
    onError: (err, newCommentObj, context) => {
      if (context?.previousComments) {
        queryClient.setQueryData(['comments', post.id], context.previousComments);
      }
      Alert.alert('댓글 작성 실패', err.message);
    },
    // 🔄 성공/실패 여부와 상관없이 마지막에 서버 데이터 동기화
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['comments', post.id] });
      supabase.rpc('increment_comment', { row_id: post.id });
    }
  });

  const handleSubmit = () => {
    if (!newComment.trim()) return;
    commentMutation.mutate({
      post_id: post.id,
      author_name: currentUser,
      content: newComment,
      parent_id: replyingTo ? replyingTo.id : null
    });
  };

  const renderPost = () => (
    <View style={styles.mainPostContainer}>
      <View style={styles.threadHeader}>
        <View style={styles.authorProfile}>
          <View style={styles.avatar}><Text style={styles.avatarText}>{post.author_name ? post.author_name.charAt(0) : '익'}</Text></View>
          <View>
            <View style={{flexDirection: 'row', alignItems: 'center'}}>
              <Text style={styles.authorName}>{post.author_name}</Text>
              <Ionicons name="checkmark-circle" size={12} color="#3b82f6" style={{marginLeft: 4}} />
            </View>
            <Text style={styles.postTime}>{getTimeAgo(post.created_at)}</Text>
          </View>
        </View>
        <TouchableOpacity><Ionicons name="ellipsis-horizontal" size={20} color="#000" /></TouchableOpacity>
      </View>
      
      {post.category && <Text style={styles.categoryMention}>@{post.category}</Text>}
      <Text style={styles.postContent}>{post.content}</Text>

      {post.images && post.images.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.imageScroll}>
          {post.images.map((img, idx) => (
            <TouchableOpacity key={idx} onPress={() => setViewerImage(img)}>
              <Image source={{uri: img}} style={styles.threadImage} contentFit="cover" transition={200} />
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      <View style={styles.interactionRow}>
        <TouchableOpacity style={styles.actionBtn}><Ionicons name="heart-outline" size={22} color="#000" /><Text style={styles.actionText}>{post.likes > 0 ? post.likes : ''}</Text></TouchableOpacity>
        <TouchableOpacity style={styles.actionBtn} onPress={() => setReplyingTo(null)}><Ionicons name="chatbubble-outline" size={20} color="#000" style={{ transform: [{ scaleX: -1 }] }} /><Text style={styles.actionText}>{post.comments > 0 ? post.comments : ''}</Text></TouchableOpacity>
        <TouchableOpacity style={styles.actionBtn} onPress={() => Share.share({ message: `[Tex Lounge] ${post.author_name}님의 글:\n${post.content}` })}><Ionicons name="paper-plane-outline" size={20} color="#000" /></TouchableOpacity>
      </View>
      <View style={styles.divider} />
    </View>
  );

  const rootComments = comments.filter(c => !c.parent_id);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
      <View style={styles.navBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{padding: 8}}><Ionicons name="chevron-back" size={28} color="#000" /></TouchableOpacity>
        <Text style={styles.navTitle}>스레드</Text>
        <View style={{width: 44}} />
      </View>

      {isLoading ? (
        <ActivityIndicator size="large" color="#000" style={{marginTop: 50}} />
      ) : (
        <FlatList
          data={rootComments}
          extraData={comments}
          keyExtractor={(item) => item.id.toString()}
          ListHeaderComponent={renderPost}
          contentContainerStyle={{ paddingBottom: 20 }}
          ListEmptyComponent={<Text style={styles.emptyText}>첫 번째 답글을 남겨보세요.</Text>}
          renderItem={({ item }) => (
            <CommentNode item={item} allComments={comments} setReplyingTo={setReplyingTo} depth={0} />
          )}
        />
      )}

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.keyboardBox}>
        {replyingTo && (
          <View style={styles.replyingBanner}>
            <Text style={styles.replyingText}>@{replyingTo.author_name} 님에게 답글 남기는 중...</Text>
            <TouchableOpacity onPress={() => setReplyingTo(null)}><Ionicons name="close-circle" size={20} color="#999" /></TouchableOpacity>
          </View>
        )}
        <View style={styles.commentInputBox}>
          <TextInput 
            style={styles.commentInput} 
            placeholder={replyingTo ? '답글 달기...' : `${currentUser}(으)로 댓글 달기...`} 
            value={newComment} 
            onChangeText={setNewComment} 
            autoFocus={!!replyingTo}
          />
          <TouchableOpacity 
            style={styles.commentSubmitBtn} 
            onPress={handleSubmit} 
            disabled={!newComment.trim()}
          >
            <Text style={[styles.commentSubmitText, !newComment.trim() && {color: '#999'}]}>게시</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      <Modal visible={!!viewerImage} transparent={true} animationType="fade">
        <View style={styles.fullImageContainer}>
          <TouchableOpacity style={styles.fullImageCloseBtn} onPress={() => setViewerImage(null)}>
            <Ionicons name="close" size={32} color="#fff" />
          </TouchableOpacity>
          {viewerImage && <Image source={{uri: viewerImage}} style={styles.fullImage} contentFit="contain" transition={200} />}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  navBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f0f0f0' },
  navTitle: { fontSize: 18, fontWeight: '800', color: '#000' },
  mainPostContainer: { padding: 16 },
  threadHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  authorProfile: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#f1f5f9', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0' },
  avatarText: { color: '#000', fontWeight: '800', fontSize: 16 },
  authorName: { fontSize: 16, fontWeight: '700', color: '#000' },
  postTime: { fontSize: 13, color: '#999', marginTop: 2 },
  categoryMention: { color: '#3b82f6', fontWeight: '600', fontSize: 14, marginBottom: 4 },
  postContent: { fontSize: 16, color: '#111', lineHeight: 24, marginBottom: 16 },
  imageScroll: { flexDirection: 'row', marginBottom: 16 },
  threadImage: { width: 260, height: 320, borderRadius: 16, marginRight: 10, backgroundColor: '#f5f5f5', borderWidth: 1, borderColor: '#f0f0f0' },
  interactionRow: { flexDirection: 'row', gap: 24, paddingVertical: 10 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionText: { fontSize: 14, color: '#666', fontWeight: '500' },
  divider: { height: 1, backgroundColor: '#f0f0f0', marginTop: 16 },
  emptyText: { textAlign: 'center', marginTop: 30, color: '#999' },
  commentCard: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 12 },
  commentLeftCol: { width: 40, alignItems: 'center' },
  commentAvatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#f1f5f9', justifyContent: 'center', alignItems: 'center' },
  commentAvatarText: { color: '#000', fontWeight: 'bold', fontSize: 14 },
  verticalLine: { width: 2, flex: 1, backgroundColor: '#e5e5e5', marginTop: 4, marginBottom: -12 },
  commentRightCol: { flex: 1, paddingBottom: 12 },
  commentAuthor: { fontSize: 14, fontWeight: '700', color: '#000' },
  commentTime: { fontSize: 12, color: '#999' },
  commentText: { fontSize: 14, color: '#111', lineHeight: 20, marginTop: 4 },
  commentActions: { flexDirection: 'row', marginTop: 8 },
  toggleReplyBtn: { marginTop: 12, flexDirection: 'row', alignItems: 'center' },
  toggleLine: { width: 24, height: 1, backgroundColor: '#d4d4d4', marginRight: 8 },
  toggleText: { fontSize: 13, color: '#666', fontWeight: '600' },
  keyboardBox: { borderTopWidth: 1, borderTopColor: '#f0f0f0', backgroundColor: '#fff', paddingBottom: Platform.OS === 'ios' ? 20 : 0 },
  replyingBanner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#f8f8f8', paddingHorizontal: 16, paddingVertical: 10 },
  replyingText: { fontSize: 13, color: '#666', fontWeight: '600' },
  commentInputBox: { flexDirection: 'row', alignItems: 'center', padding: 16 },
  commentInput: { flex: 1, backgroundColor: '#f5f5f5', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, fontSize: 15 },
  commentSubmitText: { fontSize: 16, fontWeight: '800', color: '#000', marginLeft: 16 },
  fullImageContainer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'center', alignItems: 'center' },
  fullImageCloseBtn: { position: 'absolute', top: Platform.OS === 'ios' ? 50 : 20, right: 20, zIndex: 10, padding: 10 },
  fullImage: { width: '100%', height: '80%' }
});