export const CONFIG = {
  APP_PATCH_VERSION: 'v1.5-P14',
  SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://seuykiuhurpmmltcyrzb.supabase.co',
  SUPABASE_ANON_KEY:
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNldXlraXVodXJwbW1sdGN5cnpiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ2ODM1NzIsImV4cCI6MjEwMDI1OTU3Mn0.cTRkRHfHVkRF_uMCmTntQqJy9m-r57oUgnu0p5VVPjE',
  KAKAO_REST_API_KEY: process.env.EXPO_PUBLIC_KAKAO_REST_API_KEY || 'e38b153202419306bf10309b8e9a78d3',
  ORDER_SCRIPT_URL:
    process.env.EXPO_PUBLIC_ORDER_SCRIPT_URL ||
    'https://script.google.com/macros/s/AKfycbxlmA1yPqFK7sJcC-tL6w372mZhioY3CRbhmZHdipK-_a2dhvHt8TWujazRnWBRPb14/exec',
  CALENDAR_SCRIPT_URL:
    process.env.EXPO_PUBLIC_CALENDAR_SCRIPT_URL ||
    'https://script.google.com/macros/s/AKfycbyRkuCMVZoEkYy150ujmro-J9QvmjsAGHgw4FLnnRYZn0R7L2bLAPQiIqitMGhRCdhz/exec',
  STAFF_PIN: "1004",
  MANAGERS: ['배진경', '김종후', '김지원', '류섭규', '이문예'],
};
