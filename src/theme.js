import { StyleSheet, Dimensions } from 'react-native';

const { width, height } = Dimensions.get('window');

export const theme = {
  primary: '#0f172a', bg: '#f1f5f9', surface: '#ffffff',
  text: '#1e293b', textLight: '#64748b', accent: '#3b82f6',
  border: '#e2e8f0', danger: '#ef4444', success: '#10b981', warning: '#f59e0b',
  placeholder: '#334155'
};

export const globalStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.surface },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.bg },
  
  inputGroup: { marginBottom: 20 },
  label: { fontSize: 14, fontWeight: '700', color: theme.textLight, marginBottom: 8 },
  input: { backgroundColor: theme.bg, borderWidth: 1.5, borderColor: theme.border, borderRadius: 12, padding: 16, fontSize: 16, fontWeight: '700', color: theme.text },
  pickerWrap: { backgroundColor: theme.bg, borderWidth: 1.5, borderColor: theme.border, borderRadius: 12 },
  btnLarge: { backgroundColor: theme.primary, padding: 18, borderRadius: 16, alignItems: 'center', elevation: 5, shadowColor: theme.primary, shadowOpacity: 0.2, shadowRadius: 10, shadowOffset:{width:0, height:4}, justifyContent: 'center' },
  btnLargeText: { color: 'white', fontSize: 18, fontWeight: '800' },

  loginTitle: { fontSize: 32, fontWeight: '900', color: theme.primary, marginBottom: 10 },
  loginDesc: { fontSize: 15, color: theme.textLight, fontWeight: '600', lineHeight: 22 },

  homeContainer: { flex: 1, padding: 20, backgroundColor: theme.bg },
  homeGreeting: { fontSize: 28, fontWeight: '900', color: theme.primary, marginTop: 20, marginBottom: 8 },
  homeSub: { color: theme.textLight, fontWeight: '600', marginBottom: 30 },
  heroBtn: { backgroundColor: theme.primary, padding: 40, borderRadius: 24, alignItems: 'center', shadowColor: theme.primary, shadowOpacity: 0.3, shadowRadius: 15, shadowOffset: {width:0, height:10}, elevation: 10 },
  statCard: { flex: 1, backgroundColor: theme.surface, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: theme.border },
  statIconBg: { width: 48, height: 48, borderRadius: 14, backgroundColor: '#eff6ff', justifyContent: 'center', alignItems: 'center', marginBottom: 15 },
  statTitle: { fontSize: 15, color: theme.textLight, fontWeight: '700', marginBottom: 4 },
  statValue: { fontSize: 24, fontWeight: '900', color: theme.primary },

  fab: { position: 'absolute', bottom: 30, right: 25, backgroundColor: theme.accent, width: 65, height: 65, borderRadius: 32.5, justifyContent: 'center', alignItems: 'center', elevation: 10, shadowColor: theme.accent, shadowOpacity: 0.5, shadowRadius: 15, shadowOffset: {width:0, height:6} },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 },
  conciergeSheet: { backgroundColor: theme.surface, borderRadius: 24, padding: 25, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 20 },
  sheetTitle: { fontSize: 22, fontWeight: '900', color: theme.primary, textAlign: 'center', marginBottom: 10 },
  callBtn: { width: '48%', backgroundColor: theme.bg, paddingVertical: 25, borderRadius: 16, alignItems: 'center', marginBottom: 15, borderWidth: 1, borderColor: theme.border },
  callBtnText: { fontWeight: '800', color: theme.text, fontSize: 15 },

  scanOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center' },
  scanBox: { width: 260, height: 260, borderWidth: 3, borderColor: theme.accent, borderRadius: 24, backgroundColor: 'transparent', marginBottom: 20 },
  scanOverlayText: { color: 'white', fontSize: 16, fontWeight: '800' },
  smartSheet: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: theme.surface, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 25, paddingBottom: 40, maxHeight: '80%', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 20, elevation: 20 },
  sheetHandle: { width: 40, height: 5, backgroundColor: '#cbd5e1', borderRadius: 3, alignSelf: 'center', marginBottom: 20 },
  sheetPrice: { fontSize: 22, fontWeight: '900', marginTop: 5 },
  
  thumbContainer: { width: 80, height: 80, borderRadius: 12, backgroundColor: theme.bg, overflow: 'hidden', borderWidth: 1, borderColor: theme.border },
  thumbImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  
  specBox: { backgroundColor: theme.bg, borderRadius: 16, padding: 15, marginBottom: 15 },
  specRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: theme.border },
  specLabel: { color: theme.textLight, fontWeight: '700', fontSize: 15 },
  specVal: { color: theme.text, fontWeight: '800', fontSize: 15 },

  projectChip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, backgroundColor: theme.bg, marginRight: 10, borderWidth: 1, borderColor: theme.border },
  projectChipActive: { backgroundColor: theme.primary, borderColor: theme.primary },
  projectChipText: { fontWeight: '700', color: theme.textLight },

  hintText: { paddingHorizontal: 20, paddingTop: 15, fontSize: 13, color: theme.textLight, marginBottom: 15, fontWeight: '700' },
  cartItem: { backgroundColor: theme.surface, padding: 20, borderRadius: 16, borderWidth: 1, borderColor: theme.border, marginBottom: 15 },
  projectBadge: { backgroundColor: '#eff6ff', alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, marginBottom: 8 },
  projectBadgeText: { color: theme.accent, fontSize: 12, fontWeight: '800' },
  itemTitle: { fontSize: 20, fontWeight: '900', color: theme.primary },
  itemPrice: { fontSize: 16, fontWeight: '800', color: theme.accent, marginTop: 4 },
  
  pillContainer: { marginTop: 15, flexDirection: 'row' },
  pill: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface, marginRight: 8 },
  pillActive: { backgroundColor: '#eff6ff', borderColor: theme.accent },
  pillText: { fontSize: 12, fontWeight: '800', color: theme.textLight },
  pillTextActive: { color: theme.accent },

  estimateBox: { backgroundColor: theme.bg, padding: 15, borderRadius: 12, marginTop: 15 },
  yardInput: { backgroundColor: theme.surface, borderWidth: 1.5, borderColor: theme.border, borderRadius: 8, padding: 10, width: 80, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  deleteBtn: { backgroundColor: theme.danger, justifyContent: 'center', alignItems: 'center', width: 90, borderRadius: 16, marginBottom: 15, marginLeft: -10, paddingLeft: 10 },
  deleteBtnText: { color: 'white', fontWeight: 'bold', fontSize: 14, marginTop: 4 },
  bottomArea: { padding: 25, backgroundColor: theme.surface, borderTopWidth: 1, borderTopColor: theme.border },
  addressBox: { backgroundColor: '#f8fafc', padding: 15, borderRadius: 12, marginBottom: 15, borderWidth: 1, borderColor: theme.border },
  addressText: { color: theme.text, fontWeight: '700', fontSize: 14 },

  profileCard: { backgroundColor: 'white', padding: 25, borderRadius: 20, borderWidth: 1, borderColor: theme.border, marginBottom: 25, elevation: 2, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 10 },
  cardTitle: { fontSize: 20, fontWeight: '900', color: theme.primary, marginBottom: 15, paddingBottom: 15, borderBottomWidth: 1, borderBottomColor: theme.border },
  infoText: { fontSize: 15, color: theme.textLight, fontWeight: '700', marginBottom: 10 },
  emptyCard: { backgroundColor: 'white', padding: 40, borderRadius: 16, alignItems: 'center', borderWidth: 1, borderColor: theme.border },
  historyCard: { backgroundColor: 'white', padding: 20, borderRadius: 16, borderWidth: 1, borderColor: theme.border, marginBottom: 15, elevation: 1, shadowColor: '#000', shadowOpacity: 0.05 }
});