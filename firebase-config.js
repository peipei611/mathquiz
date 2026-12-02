// ① Firebase 主控台 → 專案設定 → 一般 → 你的應用程式（網頁），把 firebaseConfig 整段貼過來取代下面這段
export const firebaseConfig = {
    apiKey: "AIzaSyCguUXlUhIaOM2CZGDXYDZ1vlicVayOT3Y",
    authDomain: "mathcorrection-e314b.firebaseapp.com",
    projectId: "mathcorrection-e314b",
    storageBucket: "mathcorrection-e314b.firebasestorage.app",
    messagingSenderId: "687924342605",
    appId: "1:687924342605:web:c7f7b6ad280e0e030a5104"
  };

// ② 學生的學校信箱網域（只有這個網域、且在班級名單上的帳號能登入學生網站）
export const SCHOOL_DOMAIN = "nhush.tp.edu.tw";

// ③ 網站名稱（顯示在學生首頁）
export const SITE_TITLE = "數學小考訂正";
