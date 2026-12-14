// =====================================================================
// 학원 설정 — 이 파일만 고치면 돼요
// =====================================================================
window.APP_CONFIG = {
  // Supabase > Project Settings > API 에서 복사해 붙여넣기
  SUPABASE_URL: "https://hyuneliqwrkcwgapgobk.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_ufqjgRI0kMBcF-3JNfMFpA_g3oHdl2B",

  // 로그인용 내부 주소. manage-users.ts 의 LOGIN_DOMAIN 과 같아야 해요. 바꾸지 않는 걸 권해요.
  LOGIN_DOMAIN: "hakwon.app",

  ACADEMY_NAME: "○○학원",
  BRAND_COLOR: "#1F4E8C",   // ← 로고 색 코드로 바꾸세요 (예: "#E85D2A")
  LOGO: "icons/logo.png",   // icons 폴더에 logo.png 를 넣으면 화면 위에 보여요
};
