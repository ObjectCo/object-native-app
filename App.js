import './src/utils/supabaseEnhancers';
import 'react-native-gesture-handler';
import React, { useState, useEffect, useContext, useCallback, useRef } from 'react';
import { View, ActivityIndicator, StatusBar, Text, TextInput, Platform, TouchableOpacity, AppState } from 'react-native';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Updates from 'expo-updates';
import { supabase } from './supabase';
import { CONFIG } from './src/config';
import { AppProvider, AppContext } from './src/contexts/AppContext';
import ErrorBoundary from './src/components/ErrorBoundary';
import { ConciergeProvider } from './src/components/ConciergeSystem';
import PushNotificationManager from './src/utils/pushNotifications';
import { ButtonCutoutProvider } from './src/utils/buttonCutout';
import { useResponsive } from './src/utils/responsive';
import { theme, globalStyles as styles } from './src/theme';
import LoginScreen from './src/screens/LoginScreen';
import SignUpScreen from './src/screens/SignUpScreen';
import ResetPasswordScreen from './src/screens/ResetPasswordScreen';
import CommunityScreen from './src/screens/CommunityScreen';
import SearchScreen from './src/screens/SearchScreen';
import ScanScreen from './src/screens/ScanScreen';
import CartScreen from './src/screens/CartScreen';
import HistoryScreen from './src/screens/HistoryScreen';
import PostDetailScreen from './src/screens/PostDetailScreen';
import ReservationScreen from './src/screens/ReservationScreen';
import CommentaryMagazineScreen from './src/screens/CommentaryMagazineScreen';
import MoodboardScreen from './src/screens/MoodboardScreen';
import AppSettingsScreen from './src/screens/AppSettingsScreen';
import OrderCheckoutScreen from './src/screens/OrderCheckoutScreen';
if (Text.defaultProps == null) Text.defaultProps = {};
Text.defaultProps.maxFontSizeMultiplier = 1.15;
if (TextInput.defaultProps == null) TextInput.defaultProps = {};
TextInput.defaultProps.maxFontSizeMultiplier = 1.15;
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      gcTime: 1000 * 60 * 10,
      refetchOnWindowFocus: false,
      retry: 1
    }
  }
});
const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const rootNavigationRef = createNavigationContainerRef();
const MainTabs = () => {
  const insets = useSafeAreaInsets();
  const {
    cart
  } = useContext(AppContext);
  const {
    isMini,
    rf
  } = useResponsive();
  const bottomPad = Platform.OS === 'android' ? Math.max(insets.bottom, 8) : Math.max(insets.bottom - 2, 4);
  const barHeight = (isMini ? 50 : 56) + bottomPad;
  return <Tab.Navigator screenOptions={({
    route
  }) => ({
    tabBarIcon: ({
      focused,
      color
    }) => {
      const map = {
        Community: 'home',
        Search: 'search',
        Scan: 'scan',
        Cart: 'cart',
        Moodboard: 'grid',
        History: 'person'
      };
      const iconName = map[route.name] || 'home';
      return <Ionicons name={focused ? iconName : `${iconName}-outline`} size={isMini ? 19 : 22} color={route.name === 'Scan' && focused ? '#EA580C' : color} style={{
        marginTop: 1
      }} />;
    },
    headerStyle: {
      backgroundColor: theme.surface,
      elevation: 0,
      shadowOpacity: 0,
      borderBottomWidth: 1,
      borderBottomColor: theme.border
    },
    headerTintColor: '#111827',
    headerTitleStyle: {
      fontWeight: '700',
      fontSize: rf(16)
    },
    headerTitleAlign: 'center',
    tabBarItemStyle: {
      paddingHorizontal: 0,
      minWidth: 0
    },
    tabBarStyle: {
      backgroundColor: theme.surface,
      borderTopColor: theme.border,
      paddingTop: isMini ? 3 : 5,
      paddingBottom: bottomPad,
      paddingHorizontal: 2,
      height: barHeight
    },
    tabBarActiveTintColor: '#111827',
    tabBarInactiveTintColor: '#9CA3AF',
    tabBarLabelStyle: {
      fontSize: isMini ? 9.5 : 10.5,
      fontWeight: '600',
      letterSpacing: -0.3
    }
  })}>
      <Tab.Screen name="Community" component={CommunityScreen} options={{
      title: 'Tex Lounge',
      tabBarLabel: '홈',
      headerShown: false
    }} />
      <Tab.Screen name="Search" component={SearchScreen} options={{
      title: '디지털 카탈로그',
      tabBarLabel: '검색'
    }} />
      <Tab.Screen name="Scan" component={ScanScreen} options={{
      title: 'QR 스캔',
      tabBarLabel: '스캔',
      headerShown: false
    }} />
      <Tab.Screen name="Cart" component={CartScreen} options={{
      title: '장바구니',
      tabBarLabel: '장바구니',
      tabBarBadge: cart?.length > 0 ? cart.length : undefined,
      tabBarBadgeStyle: {
        backgroundColor: '#EA580C',
        color: '#FFFFFF',
        fontSize: 9.5,
        fontWeight: '700',
        minWidth: 16,
        height: 16
      }
    }} />
      
      <Tab.Screen name="History" component={HistoryScreen} options={({
      navigation
    }) => ({
      title: '마이 라운지',
      tabBarLabel: '마이',
      headerRight: () => <TouchableOpacity style={{
        marginRight: 14,
        padding: 4
      }} onPress={() => navigation.navigate('AppSettings')}>
              <Ionicons name="settings-outline" size={22} color="#111827" />
            </TouchableOpacity>
    })} />
    </Tab.Navigator>;
};
export default function App() {
  const [isLoading, setIsLoading] = useState(true);
  const [session, setSession] = useState(null);
  const [updateReady, setUpdateReady] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const navRef = useRef(rootNavigationRef);
  const checkNetworkAndUpdates = useCallback(async () => {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 5500);
      await fetch(`${CONFIG.SUPABASE_URL}/rest/v1/`, {
        method: 'HEAD',
        headers: {
          apikey: CONFIG.SUPABASE_ANON_KEY
        },
        signal: ctrl.signal
      });
      clearTimeout(tid);
      setIsOffline(false);
    } catch (e) {
      if (e?.name !== 'AbortError') setIsOffline(true);
    }
    if (!__DEV__) {
      try {
        const upd = await Updates.checkForUpdateAsync();
        if (upd.isAvailable) {
          await Updates.fetchUpdateAsync();
          setUpdateReady(true);
        }
      } catch (e) {}
    }
  }, []);
  useEffect(() => {
    supabase.auth.getSession().then(({
      data: {
        session: s
      }
    }) => {
      setSession(s);
      setIsLoading(false);
    });
    const {
      data: {
        subscription
      }
    } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => subscription.unsubscribe();
  }, []);
  useEffect(() => {
    checkNetworkAndUpdates();
    const sub = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') checkNetworkAndUpdates();
    });
    return () => sub.remove();
  }, [checkNetworkAndUpdates]);
  if (isLoading) return <View style={styles.center}><ActivityIndicator size="large" color={theme.accent} /></View>;
  return <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <ConciergeProvider>
            <PushNotificationManager navigationRef={navRef} />
            <ButtonCutoutProvider />
            <GestureHandlerRootView style={{
            flex: 1
          }}>
              <SafeAreaProvider>
                <StatusBar barStyle="dark-content" backgroundColor={theme.surface} />
                {updateReady && <TouchableOpacity style={{
                backgroundColor: '#111827',
                paddingTop: Platform.OS === 'ios' ? 48 : 12,
                paddingBottom: 10,
                paddingHorizontal: 16,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                zIndex: 9999
              }} onPress={() => Updates.reloadAsync()}>
                    <Text style={{
                  color: '#FFFFFF',
                  fontWeight: '700',
                  fontSize: 12.5
                }}>새 버전 업데이트가 준비되었습니다</Text>
                    <View style={{
                  backgroundColor: '#F97316',
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 8
                }}>
                      <Text style={{
                    color: '#FFFFFF',
                    fontWeight: '700',
                    fontSize: 11.5
                  }}>즉시 적용</Text>
                    </View>
                  </TouchableOpacity>}
                {isOffline && !updateReady && <TouchableOpacity style={{
                backgroundColor: '#D97706',
                paddingTop: Platform.OS === 'ios' ? 48 : 10,
                paddingBottom: 8,
                paddingHorizontal: 16,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                zIndex: 9998
              }} onPress={checkNetworkAndUpdates}>
                    <Text style={{
                  color: '#FFFFFF',
                  fontWeight: '700',
                  fontSize: 12
                }}>오프라인 상태 (로컬 임시보관 작동 중)</Text>
                    <Text style={{
                  color: '#FEF3C7',
                  fontWeight: '700',
                  fontSize: 11
                }}>재연결</Text>
                  </TouchableOpacity>}
                <NavigationContainer ref={rootNavigationRef}>
                  <Stack.Navigator screenOptions={{
                  headerShown: false
                }}>
                    {session && session.user ? <>
                        <Stack.Screen name="MainTabs" component={MainTabs} />
                        <Stack.Screen name="PostDetail" component={PostDetailScreen} />
                        <Stack.Screen name="Reservation" component={ReservationScreen} />
                        <Stack.Screen name="CommentaryMagazine" component={CommentaryMagazineScreen} />
                        <Stack.Screen name="AppSettings" component={AppSettingsScreen} />
                        <Stack.Screen name="OrderCheckout" component={OrderCheckoutScreen} />
                      </> : <>
                        <Stack.Screen name="Login" component={LoginScreen} />
                        <Stack.Screen name="SignUp" component={SignUpScreen} />
                        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
                      </>}
                  </Stack.Navigator>
                </NavigationContainer>
              </SafeAreaProvider>
            </GestureHandlerRootView>
          </ConciergeProvider>
        </AppProvider>
      </QueryClientProvider>
    </ErrorBoundary>;
}