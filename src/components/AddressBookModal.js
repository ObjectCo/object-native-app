import React, { useState, useContext, useEffect } from 'react';
import {
  View, Text, Modal, TouchableOpacity, ScrollView, TextInput,
  StyleSheet, KeyboardAvoidingView, Platform, ActivityIndicator, Alert, Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { AppContext } from '../contexts/AppContext';
import { formatFullAddress, searchKakaoAddress } from '../utils';

const PRESET_LABELS = ['샘플실', '메인 봉제공장', '물류창고', '디자인실'];

export default function AddressBookModal({ visible, onClose }) {
  const {
    profile,
    shippingAddresses = [],
    selectedAddressId,
    setSelectedAddressId,
    addShippingAddress,
    updateShippingAddress,
    removeShippingAddress,
    updateDefaultAddress,
  } = useContext(AppContext);

  // mode: 'LIST' | 'EDIT_DEFAULT' | 'ADD_SUB' | 'EDIT_SUB'
  const [mode, setMode] = useState('LIST');
  const [editingId, setEditingId] = useState(null);

  const [label, setLabel] = useState('샘플실');
  const [recipient, setRecipient] = useState('');
  const [phone, setPhone] = useState('');
  const [baseAddress, setBaseAddress] = useState('');
  const [detailAddress, setDetailAddress] = useState('');

  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setMode('LIST');
      setSearchKeyword('');
      setSearchResults([]);
    }
  }, [visible]);

  const openEditDefault = () => {
    Haptics.selectionAsync();
    setMode('EDIT_DEFAULT');
    setEditingId('DEFAULT_PROFILE');
    setLabel('기본 배송지 (본사)');
    setRecipient(profile?.name || '');
    setPhone(profile?.phone || '');
    setBaseAddress(profile?.address || '');
    setDetailAddress(profile?.detail_address || '');
    setSearchKeyword('');
    setSearchResults([]);
  };

  const openAddSub = () => {
    Haptics.selectionAsync();
    setMode('ADD_SUB');
    setEditingId(null);
    setLabel('샘플실');
    setRecipient(profile?.name || '');
    setPhone(profile?.phone || '');
    setBaseAddress('');
    setDetailAddress('');
    setSearchKeyword('');
    setSearchResults([]);
  };

  const openEditSub = (ad) => {
    Haptics.selectionAsync();
    setMode('EDIT_SUB');
    setEditingId(ad.id);
    setLabel(ad.label || '샘플실');
    setRecipient(ad.recipient || profile?.name || '');
    setPhone(ad.phone || profile?.phone || '');
    setBaseAddress(ad.address || '');
    setDetailAddress(ad.detail_address || '');
    setSearchKeyword('');
    setSearchResults([]);
  };

  const runAddressSearch = async () => {
    if (!searchKeyword.trim()) return;
    Keyboard.dismiss();
    setSearching(true);
    const docs = await searchKakaoAddress(searchKeyword);
    setSearchResults(docs.slice(0, 6));
    setSearching(false);
  };

  const handleSaveForm = async () => {
    const finalBase = baseAddress.trim() || searchKeyword.trim();
    if (!finalBase) {
      return Alert.alert('주소 입력 필요', '도로명/지번 주소를 검색하거나 직접 입력해주세요.');
    }

    setSaving(true);
    try {
      if (mode === 'EDIT_DEFAULT') {
        await updateDefaultAddress({
          address: finalBase,
          detail_address: detailAddress.trim(),
          recipient: recipient.trim(),
          phone: phone.trim(),
        });
      } else if (mode === 'EDIT_SUB' && editingId) {
        await updateShippingAddress(editingId, {
          label: label.trim() || '추가 배송지',
          recipient: recipient.trim(),
          phone: phone.trim(),
          address: finalBase,
          detail_address: detailAddress.trim(),
        });
      } else {
        await addShippingAddress({
          label: label.trim() || '샘플실',
          recipient: recipient.trim(),
          phone: phone.trim(),
          address: finalBase,
          detail_address: detailAddress.trim(),
        });
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setMode('LIST');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={st.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />

        <View style={st.sheet}>
          {/* 상단 고정 헤더 */}
          <View style={st.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {mode !== 'LIST' && (
                <TouchableOpacity onPress={() => setMode('LIST')} style={{ padding: 4 }}>
                  <Ionicons name="arrow-back" size={21} color="#111827" />
                </TouchableOpacity>
              )}
              <Text style={st.headerTitle}>
                {mode === 'LIST'
                  ? '수령 배송지 선택 · 관리'
                  : mode === 'EDIT_DEFAULT'
                  ? '기본 배송지 (본사) 변경'
                  : mode === 'EDIT_SUB'
                  ? '배송지 정보 수정'
                  : '신규 배송지 등록'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <Ionicons name="close" size={24} color="#6B7280" />
            </TouchableOpacity>
          </View>

          {/* 전체 스크롤 가능 영역 -> 키보드가 올라와도 위로 끝까지 스크롤 가능 */}
          <ScrollView
            showsVerticalScrollIndicator={true}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={st.scrollContent}
          >
            {mode === 'LIST' ? (
              <>
                <TouchableOpacity style={st.newAddrBtn} onPress={openAddSub} activeOpacity={0.85}>
                  <Ionicons name="add-circle-outline" size={18} color="#EA580C" />
                  <Text style={st.newAddrBtnTxt}>신규 배송지 등록 (샘플실 · 봉제공장 · 물류)</Text>
                </TouchableOpacity>

                {/* 기본 배송지 (본사) 카드 */}
                <View style={[st.addrCard, selectedAddressId === 'DEFAULT_PROFILE' && st.addrCardSelected]}>
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'flex-start', flex: 1 }}
                    activeOpacity={0.8}
                    onPress={() => {
                      if (!profile?.address) {
                        openEditDefault();
                        return;
                      }
                      Haptics.selectionAsync();
                      setSelectedAddressId('DEFAULT_PROFILE');
                      onClose();
                    }}
                  >
                    <Ionicons
                      name={selectedAddressId === 'DEFAULT_PROFILE' ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={selectedAddressId === 'DEFAULT_PROFILE' ? '#EA580C' : '#9CA3AF'}
                      style={{ marginTop: 2, marginRight: 10 }}
                    />
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={st.addrLabel}>기본 배송지 (본사)</Text>
                        <View style={st.defaultBadge}><Text style={st.defaultBadgeTxt}>기본</Text></View>
                      </View>
                      <Text style={st.addrText}>
                        {formatFullAddress(profile) || '등록된 주소가 없습니다. 우측 [주소 변경]을 눌러 등록하세요.'}
                      </Text>
                      {(profile?.name || profile?.phone) ? (
                        <Text style={st.addrSub}>{profile?.name || '-'} · {profile?.phone || '-'}</Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity style={st.editBtn} onPress={openEditDefault}>
                    <Text style={st.editBtnTxt}>주소 변경</Text>
                  </TouchableOpacity>
                </View>

                {/* 추가 등록된 배송지 리스트 */}
                {shippingAddresses.map((ad) => {
                  const isSel = selectedAddressId === ad.id;
                  return (
                    <View key={ad.id} style={[st.addrCard, isSel && st.addrCardSelected]}>
                      <TouchableOpacity
                        style={{ flexDirection: 'row', alignItems: 'flex-start', flex: 1 }}
                        activeOpacity={0.8}
                        onPress={() => {
                          Haptics.selectionAsync();
                          setSelectedAddressId(ad.id);
                          onClose();
                        }}
                      >
                        <Ionicons
                          name={isSel ? 'radio-button-on' : 'radio-button-off'}
                          size={20}
                          color={isSel ? '#EA580C' : '#9CA3AF'}
                          style={{ marginTop: 2, marginRight: 10 }}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={st.addrLabel}>{ad.label}</Text>
                          <Text style={st.addrText}>{formatFullAddress(ad)}</Text>
                          {(ad.recipient || ad.phone) ? (
                            <Text style={st.addrSub}>{ad.recipient || profile?.name || '-'} · {ad.phone || profile?.phone || '-'}</Text>
                          ) : null}
                        </View>
                      </TouchableOpacity>

                      <View style={{ flexDirection: 'row', gap: 6, marginLeft: 8 }}>
                        <TouchableOpacity style={st.editBtn} onPress={() => openEditSub(ad)}>
                          <Text style={st.editBtnTxt}>수정</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[st.editBtn, { borderColor: '#FECACA', backgroundColor: '#FEF2F2' }]}
                          onPress={() =>
                            Alert.alert('배송지 삭제', `[${ad.label}] 주소를 삭제할까요?`, [
                              { text: '취소', style: 'cancel' },
                              { text: '삭제', style: 'destructive', onPress: () => removeShippingAddress(ad.id) },
                            ])
                          }
                        >
                          <Text style={[st.editBtnTxt, { color: '#DC2626' }]}>삭제</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </>
            ) : (
              /* 주소 변경 및 신규 등록 전용 폼 (시트 상단 배치 -> 키보드 열려도 100% 노출!) */
              <View style={{ gap: 12 }}>
                {mode !== 'EDIT_DEFAULT' && (
                  <View>
                    <Text style={st.fieldLabel}>배송지 별칭</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                      {PRESET_LABELS.map((p) => (
                        <TouchableOpacity
                          key={p}
                          onPress={() => setLabel(p)}
                          style={[st.presetChip, label === p && st.presetChipOn]}
                        >
                          <Text style={[st.presetChipTxt, label === p && { color: '#FFFFFF' }]}>{p}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <TextInput
                      style={st.input}
                      value={label}
                      onChangeText={setLabel}
                      placeholder="직접 입력 (예: 성수 제2공장)"
                      placeholderTextColor="#9CA3AF"
                    />
                  </View>
                )}

                <View>
                  <Text style={st.fieldLabel}>도로명 · 지번 주소 검색</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TextInput
                      style={[st.input, { flex: 1 }]}
                      value={searchKeyword}
                      onChangeText={setSearchKeyword}
                      onSubmitEditing={runAddressSearch}
                      returnKeyType="search"
                      placeholder="도로명, 건물명, 동 이름 검색..."
                      placeholderTextColor="#9CA3AF"
                    />
                    <TouchableOpacity style={st.searchBtn} onPress={runAddressSearch}>
                      {searching ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={st.searchBtnTxt}>주소 검색</Text>
                      )}
                    </TouchableOpacity>
                  </View>

                  {searchKeyword.trim().length > 0 && searchResults.length === 0 && !searching && (
                    <TouchableOpacity
                      style={st.directApplyBar}
                      onPress={() => {
                        setBaseAddress(searchKeyword.trim());
                        setSearchKeyword('');
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '600', color: '#EA580C' }}>
                        '{searchKeyword.trim()}' 주소를 아래 기본 주소칸에 바로 입력하기
                      </Text>
                    </TouchableOpacity>
                  )}

                  {searchResults.length > 0 && (
                    <View style={st.resultsBox}>
                      {searchResults.map((doc, idx) => {
                        const chosenAddr = doc.road_address_name || doc.address_name;
                        return (
                          <TouchableOpacity
                            key={idx}
                            style={[st.resultItem, idx === searchResults.length - 1 && { borderBottomWidth: 0 }]}
                            onPress={() => {
                              setBaseAddress(chosenAddr);
                              setSearchResults([]);
                              setSearchKeyword('');
                            }}
                          >
                            <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#111827' }}>
                              {doc.place_name || chosenAddr}
                            </Text>
                            <Text style={{ fontSize: 12, color: '#6B7280', marginTop: 2 }}>{chosenAddr}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>

                <View>
                  <Text style={st.fieldLabel}>기본 주소 *</Text>
                  <TextInput
                    style={st.input}
                    value={baseAddress}
                    onChangeText={setBaseAddress}
                    placeholder="위에서 검색하거나 도로명/지번 주소를 직접 입력"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>

                <View>
                  <Text style={st.fieldLabel}>상세 주소 (층 · 호수 · 공장명)</Text>
                  <TextInput
                    style={st.input}
                    value={detailAddress}
                    onChangeText={setDetailAddress}
                    placeholder="예: 3층 샘플실 / B동 201호"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={st.fieldLabel}>수령인</Text>
                    <TextInput
                      style={st.input}
                      value={recipient}
                      onChangeText={setRecipient}
                      placeholder="담당자 성함"
                      placeholderTextColor="#9CA3AF"
                    />
                  </View>
                  <View style={{ flex: 1.3 }}>
                    <Text style={st.fieldLabel}>연락처</Text>
                    <TextInput
                      style={st.input}
                      value={phone}
                      onChangeText={setPhone}
                      keyboardType="phone-pad"
                      placeholder="010-0000-0000"
                      placeholderTextColor="#9CA3AF"
                    />
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                  <TouchableOpacity style={st.cancelBtn} onPress={() => setMode('LIST')}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: '#4B5563' }}>목록으로</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={st.saveBtn} onPress={handleSaveForm} disabled={saving}>
                    {saving ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={{ fontSize: 14, fontWeight: '700', color: '#FFFFFF' }}>저장 및 배송지로 적용</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(17,24,39,0.48)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '88%',
    borderTopWidth: 1,
    borderColor: '#EAECEF',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECEF',
  },
  headerTitle: { fontSize: 16, fontWeight: '700', color: '#111827' },
  scrollContent: { padding: 18, paddingBottom: Platform.OS === 'ios' ? 40 : 28 },
  newAddrBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 10,
    paddingVertical: 12,
    marginBottom: 12,
  },
  newAddrBtnTxt: { fontSize: 13, fontWeight: '700', color: '#EA580C' },
  addrCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
  },
  addrCardSelected: { borderColor: '#F97316', backgroundColor: '#FFFBF7' },
  addrLabel: { fontSize: 14, fontWeight: '700', color: '#111827' },
  defaultBadge: { backgroundColor: '#F3F4F6', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
  defaultBadgeTxt: { fontSize: 10, fontWeight: '700', color: '#4B5563' },
  addrText: { fontSize: 12.5, color: '#374151', marginTop: 4, lineHeight: 18, fontWeight: '500' },
  addrSub: { fontSize: 11.5, color: '#6B7280', marginTop: 4 },
  editBtn: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  editBtnTxt: { fontSize: 11.5, fontWeight: '600', color: '#374151' },
  fieldLabel: { fontSize: 12, fontWeight: '600', color: '#374151', marginBottom: 6 },
  presetChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 8, backgroundColor: '#F3F4F6', borderWidth: 1, borderColor: '#E5E7EB' },
  presetChipOn: { backgroundColor: '#111827', borderColor: '#111827' },
  presetChipTxt: { fontSize: 12, fontWeight: '600', color: '#4B5563' },
  input: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#111827',
  },
  searchBtn: { backgroundColor: '#111827', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 15, borderRadius: 10, minWidth: 84 },
  searchBtnTxt: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  directApplyBar: { marginTop: 8, padding: 10, backgroundColor: '#FFF4ED', borderRadius: 8, borderWidth: 1, borderColor: '#FED7AA', alignItems: 'center' },
  resultsBox: { marginTop: 8, borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 10, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  resultItem: { padding: 12, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  cancelBtn: { flex: 1, height: 46, borderRadius: 10, backgroundColor: '#F3F4F6', justifyContent: 'center', alignItems: 'center' },
  saveBtn: { flex: 1.8, height: 46, borderRadius: 10, backgroundColor: '#111827', justifyContent: 'center', alignItems: 'center' },
});
