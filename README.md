# 數學小考訂正網站（多單元版｜GitHub Pages + Firebase）

學生打開網站先選要訂正哪一份小考；老師後台可以切換單元，也有「全部單元總覽」。

## 檔案結構

```
index.html              學生網站（首頁選單元 → 單元訂正頁）
admin.html              老師後台
firebase.js             學生端寫入紀錄（不用改）
firebase-config.js      Firebase 設定（已設定過就不用動）
firestore.rules         Firestore 安全規則（已設定過就不用動）
quizzes/
  list.js               ★ 網站上要出現哪些單元（新增單元時改這裡）
  3-1/
    quiz.js             3-1 的題目、詳解、講義對應、練習題
    img/p-1.jpg …       3-1 講義頁面圖片
```

## 從單一 3-1 版升級（已經架好的老師看這段）

1. **Firebase 完全不用重新設定。** 規則本來就是依「單元代號」分開存，3-1 的舊紀錄會原封不動出現在新後台。
2. 在 GitHub repository 裡：
   - 用新的 `index.html`、`admin.html`、`firebase.js` 覆蓋舊檔。
   - 上傳整個 `quizzes` 資料夾。
   - 刪掉根目錄舊的 `img` 資料夾（圖片已搬到 `quizzes/3-1/img`）。
   - `firebase-config.js` **保留你自己那份**（裡面有你的設定）。新版不再需要 `QUIZ_ID` 那行，留著也沒關係。
3. 學生原本的網址不變，打開後會先看到單元選單；學生裝置上的 3-1 進度會自動帶過來。

## 新增一個單元（例如 3-2）

1. 在 `quizzes` 裡新增資料夾 `3-2`，放入：
   - `quiz.js`：複製 `3-1/quiz.js` 改內容（把 `id` 改成 `'3-2'`，題目換掉）。
   - `img/p-1.jpg`、`p-2.jpg`……：3-2 講義每頁的圖片（檔名的數字就是頁碼）。
2. 打開 `quizzes/list.js`，加一行 `'3-2',`。
3. 上傳到 GitHub，1～2 分鐘後學生首頁就會出現 3-2。

小提醒：
- `id` 一旦有學生用過就不要再改，否則紀錄會分成兩份。
- `quiz.js` 最簡單的做法：把新考卷和講義 PDF 丟給 Claude，請它「照 3-1/quiz.js 的格式產生 3-2 的 quiz.js 和講義圖片」。
- 想暫時下架某單元：在 `list.js` 把那行刪掉或前面加 `//`。紀錄不會被刪除，加回來就會再出現。

## 第一次架設（還沒設定過 Firebase 才需要）

1. <https://console.firebase.google.com> 建立專案。
2. **Authentication → 登入方式**：啟用「匿名」（學生用）和「Google」（老師後台用）。
3. **Authentication → 設定 → 授權網域**：新增 `你的帳號.github.io`。
4. **Firestore Database → 建立資料庫**（正式版模式，地區選 `asia-east1`）。
5. **Firestore → 規則**：貼上 `firestore.rules`，把 `your.name@gmail.com` 改成你的 Google 信箱，按「發布」。
6. **專案設定 → 一般 → 網頁應用程式**：把 `firebaseConfig` 貼進 `firebase-config.js`。
7. GitHub 新建 repository、上傳所有檔案，**Settings → Pages → main / (root)**。
   - 學生網站：`https://你的帳號.github.io/repo名稱/`
   - 老師後台：`https://你的帳號.github.io/repo名稱/admin.html`

## 老師後台怎麼看

- **單元下拉選單**：
  - 選某個單元：看每位學生每一題的訂正狀況（✓ 已訂正、★ 練習答對、✗ 練習還沒對、看＝直接看解答）。
  - 選「全部單元總覽」：每位學生一列、每個單元一格，顯示已訂正幾題（綠色＝全部完成）。
- **篩選**：可篩班級，或只看「還沒上線」「還沒訂正完」「現在在線」的學生；可下載目前畫面的 CSV。
- **班級名單**（選填）：在後台最下方貼上，所有單元共用，可看出誰還沒上線。
- 後台網址加 `#3-1` 會直接打開該單元，例如 `admin.html#3-1`。

## 注意

學生是匿名登入，以「班級-座號」辨識。學生填別人的座號就能幫別人標記訂正，所以這份紀錄適合看訂正進度，不適合拿來打分數。
