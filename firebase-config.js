// ① 到 Firebase 主控台 → 專案設定 → 一般 → 你的應用程式（網頁），把 firebaseConfig 整段貼過來取代下面這段
export const firebaseConfig = {
    apiKey: "AIzaSyCguUXlUhIaOM2CZGDXYDZ1vlicVayOT3Y",
    authDomain: "mathcorrection-e314b.firebaseapp.com",
    projectId: "mathcorrection-e314b",
    storageBucket: "mathcorrection-e314b.firebasestorage.app",
    messagingSenderId: "687924342605",
    appId: "1:687924342605:web:c7f7b6ad280e0e030a5104"
  };


// 單元清單在 quizzes/list.js；每個單元的紀錄會自動分開存在 Firestore 的 quizzes/{單元代號}
