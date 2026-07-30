import React, { createContext, useState, useEffect } from 'react';
import { Alert } from 'react-native';
import { supabase } from '../../supabase';
import * as AppleAuthentication from 'expo-apple-authentication';

export const AppContext = createContext();

export const AppProvider = ({ children }) => {
  const [profile, setProfile] = useState(null);
  const [lang, setLang] = useState('KO');
  const [cart, setCart] = useState([]);
  const [folders, setFolders] = useState(['기본 보관함', 'SS26 메인', '급행 샘플']);
  
  // 💡 [추가] 사용자의 주문 이력을 담아둘 상태
  const [orderHistory, setOrderHistory] = useState([]);

  const fetchProfile = async (userId) => {
    try {
      const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single();
      if (data) setProfile(data);
    } catch (e) {
      console.log('프로필 조회 예외:', e);
    }
  };

  // 💡 [추가] 사용자의 과거 주문 내역을 불러오는 함수
  const fetchOrderHistory = async (userId) => {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('items, created_at')
        .eq('profile_id', userId)
        .order('created_at', { ascending: false });
      if (data) setOrderHistory(data);
    } catch (e) {
      console.log('주문 이력 조회 예외:', e);
    }
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        fetchProfile(session.user.id);
        fetchOrderHistory(session.user.id);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        fetchProfile(session.user.id);
        fetchOrderHistory(session.user.id);
      } else {
        setProfile(null);
        setOrderHistory([]);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const login = async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      Alert.alert('로그인 실패', '아이디 또는 비밀번호를 확인해주세요.');
      return false;
    }
    return true; 
  };

  const loginWithKakao = async () => {
    try {
      const { error } = await supabase.auth.signInWithOAuth({ provider: 'kakao' });
      if (error) throw error;
    } catch (error) {
      Alert.alert('카카오 로그인 에러', error.message);
    }
  };

  const loginWithApple = async () => {
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      
      if (credential.identityToken) {
        const { error } = await supabase.auth.signInWithIdToken({
          provider: 'apple',
          token: credential.identityToken,
        });
        if (error) throw error;
      }
    } catch (error) {
      if (error.code !== 'ERR_REQUEST_CANCELED') {
        Alert.alert('애플 로그인 에러', error.message);
      }
    }
  };

  const signUp = async (formData) => {
    const { email, password, company, name, phone, address, detailAddress, manager } = formData;
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) {
      Alert.alert('회원가입 실패', error.message);
      return false;
    }
    if (data.user) {
      const { error: profileError } = await supabase.from('profiles').insert([{
        id: data.user.id, email, company, name, phone, address, detail_address: detailAddress, manager
      }]);
      if (profileError) {
        Alert.alert('프로필 저장 오류', '계정은 생성되었으나 정보 저장에 실패했습니다.');
        return false;
      }
    }
    return true;
  };

  const logout = async () => {
    await supabase.auth.signOut();
  };

  const updateCart = (newCart) => setCart(newCart);
  const t = (key) => null;
  const translateComp = (text) => text;

  // 💡 [수정] 과거 이력을 스캔하여 해당 품목이 '스와치'로 주문된 적 있는지 체크하여 날짜 반환
  const checkDuplicateArticle = (article) => {
    for (const order of orderHistory) {
      const items = typeof order.items === 'string' ? JSON.parse(order.items) : order.items;
      const found = items.find(i => i.article === article && i.orderType === '스와치');
      if (found) {
        return new Date(order.created_at).toLocaleDateString('ko-KR');
      }
    }
    return null; 
  };

  const submitOrderToDB = async ({ items, totalEstimate }) => {
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      
      if (sessionError || !session?.user) {
        Alert.alert('인증 오류', '로그인 세션이 만료되었습니다. 다시 로그인해주세요.');
        return false;
      }

      const payload = {
        profile_id: session.user.id,
        items: typeof items === 'string' ? items : JSON.stringify(items), 
        status: '접수 대기',
        total_estimate: totalEstimate || 0,
        created_at: new Date().toISOString()
      };

      const { data, error } = await supabase.from('orders').insert([payload]).select();

      if (error) {
        console.error('Supabase DB 저장 에러 상세:', error);
        Alert.alert('DB 저장 실패', `원인: ${error.message}`);
        return false;
      }

      if (!data || data.length === 0) {
        Alert.alert('저장 차단됨', 'Supabase의 RLS 정책에 의해 저장이 차단되었습니다.');
        return false;
      }

      // 발주 성공 시 주문 이력 즉시 갱신
      fetchOrderHistory(session.user.id);

      return true; 
    } catch (error) {
      console.error('발주 처리 중 예외 발생:', error);
      Alert.alert('오류 발생', error.message);
      return false;
    }
  };

  const value = { 
    profile, setProfile, login, loginWithKakao, loginWithApple, signUp, logout, 
    lang, setLang, cart, updateCart, t, translateComp,
    folders, setFolders, checkDuplicateArticle, submitOrderToDB 
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};