
import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://seuykiuhurpmmltcyrzb.supabase.co';
// 🚨 반드시 Legacy anon 키(eyJ...)를 넣어주세요!
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNldXlraXVodXJwbW1sdGN5cnpiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ2ODM1NzIsImV4cCI6MjEwMDI1OTU3Mn0.cTRkRHfHVkRF_uMCmTntQqJy9m-r57oUgnu0p5VVPjE';

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});