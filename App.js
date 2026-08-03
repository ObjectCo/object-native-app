import 'react-native-gesture-handler';
import React, { useState, useEffect } from 'react';
import { View, ActivityIndicator, StatusBar, TouchableOpacity, Text } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { supabase } from './supabase'; 
import { AppProvider } from './src/contexts/AppContext';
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

const queryClient = new QueryClient();
const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const MainTabs = () => (
  <Tab.Navigator
    screenOptions={({ route }) => ({
      tabBarIcon: ({ focused, color }) => {
        let iconName = 'home';
        if (route.name === 'Community') iconName = 'home';
        if (route.name === 'Search') iconName = 'search'; 
        if (route.name === 'Scan') iconName = 'scan';
        if (route.name === 'Cart') iconName = 'cart';
        if (route.name === 'History') iconName = 'person';
        return <Ionicons name={focused ? iconName : `${iconName}-outline`} size={26} color={color} style={{marginTop:2}} />;
      },
      headerStyle: { backgroundColor: theme.surface, elevation: 0, shadowOpacity: 0, borderBottomWidth: 1, borderBottomColor: theme.border },
      headerTintColor: '#000', headerTitleStyle: { fontWeight: '900', fontSize: 18 }, headerTitleAlign: 'center',
      tabBarStyle: { backgroundColor: theme.surface, borderTopColor: theme.border, height: 65, paddingBottom: 10, paddingTop: 5 },
      tabBarActiveTintColor: '#000', tabBarInactiveTintColor: '#94a3b8', tabBarLabelStyle: { fontSize: 11, fontWeight: '800' },
    })}
  >
    <Tab.Screen name="Community" component={CommunityScreen} options={{ title: 'Tex Lounge', tabBarLabel: '홈', headerShown: false }} />
    <Tab.Screen 
      name="Search" 
      component={SearchScreen} 
      options={{ 
        title: '디지털 카탈로그', 
        tabBarLabel: '검색',
        // 💡 [핵심] 네비게이션 헤더 우측에 지구본(다국어) 버튼 배치
        headerRight: () => (
          <TouchableOpacity 
            style={{ marginRight: 16, flexDirection: 'row', alignItems: 'center', backgroundColor: '#f1f5f9', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 16, gap: 4 }}
            onPress={() => {
              if (global.openSearchLangMenu) global.openSearchLangMenu();
            }}
          >
            <Ionicons name="globe-outline" size={16} color="#0f172a" />
            <Text style={{ fontSize: 12, fontWeight: '800', color: '#0f172a' }}>KO</Text>
          </TouchableOpacity>
        )
      }} 
    />
    <Tab.Screen name="Scan" component={ScanScreen} options={{ title: 'QR 스캔', tabBarLabel: '스캔', headerShown: false }} />
    <Tab.Screen name="Cart" component={CartScreen} options={{ title: '장바구니 & 견적', tabBarLabel: '장바구니' }} />
    <Tab.Screen name="History" component={HistoryScreen} options={{ title: '마이 라운지', tabBarLabel: '마이' }} />
  </Tab.Navigator>
);

export default function App() {
  const [isLoading, setIsLoading] = useState(true);
  const [session, setSession] = useState(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setIsLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  if (isLoading) return <View style={styles.center}><ActivityIndicator size="large" color={theme.accent}/></View>;

  return (
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <SafeAreaProvider>
            <StatusBar barStyle="dark-content" backgroundColor={theme.surface} />
            <NavigationContainer>
              <Stack.Navigator screenOptions={{ headerShown: false }}>
                {session && session.user ? (
                  <>
                    <Stack.Screen name="MainTabs" component={MainTabs} />
                    <Stack.Screen name="PostDetail" component={PostDetailScreen} />
                  </>
                ) : (
                  <>
                    <Stack.Screen name="Login" component={LoginScreen} />
                    <Stack.Screen name="SignUp" component={SignUpScreen} />
                    <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
                  </>
                )}
              </Stack.Navigator>
            </NavigationContainer>
          </SafeAreaProvider>
        </GestureHandlerRootView>
      </AppProvider>
    </QueryClientProvider>
  );
}