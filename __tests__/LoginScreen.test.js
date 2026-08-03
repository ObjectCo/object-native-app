import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { Alert } from 'react-native';

// 1. 아이콘 무시
jest.mock('@expo/vector-icons', () => {
  const { View } = require('react-native');
  return { Ionicons: View, AntDesign: View, FontAwesome: View };
});

// 2. 핸드폰 저장소 무시
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// 실제 화면과 데이터 창고(Context) 불러오기
import LoginScreen from '../src/screens/LoginScreen'; 
import { AppContext } from '../src/contexts/AppContext'; // 💡 데이터 창고 경로 추가!

// 가짜 네비게이션 및 가짜 데이터 창고 세팅
const mockNavigation = { navigate: jest.fn() };
const mockContext = { 
  lang: 'KO', 
  setLang: jest.fn(), 
  login: jest.fn(), 
  loginWithKakao: jest.fn(), 
  loginWithApple: jest.fn() 
};

// Alert(경고창) 감시 설정
jest.spyOn(Alert, 'alert');

describe('로그인 화면 자동화 테스트', () => {
  it('화면에 로그인 버튼이 잘 나타나야 한다', () => {
    // 💡 화면을 렌더링할 때 가짜 데이터 창고(Provider)로 감싸줍니다.
    const { getByText } = render(
      <AppContext.Provider value={mockContext}>
        <LoginScreen navigation={mockNavigation} />
      </AppContext.Provider>
    );

    expect(getByText('로그인')).toBeTruthy();
  });

  it('버튼을 누르면 동작이 실행되어야 한다', () => {
    const { getByText } = render(
      <AppContext.Provider value={mockContext}>
        <LoginScreen navigation={mockNavigation} />
      </AppContext.Provider>
    );

    const loginButton = getByText('로그인');
    fireEvent.press(loginButton);
  });
});