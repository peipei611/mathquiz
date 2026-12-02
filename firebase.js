// 學生端：把訂正紀錄寫進 Firestore（quizzes/{單元代號}/students/{班級-座號}）
import { firebaseConfig } from './firebase-config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, signInAnonymously } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, serverTimestamp, increment } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const say = t => window.setSync && window.setSync(t);

if (!firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith('請')) {
  say('（老師還沒設定 Firebase，紀錄只存在這台裝置）');
} else {
  start().catch(e => { console.error(e); say('（暫時無法連線，紀錄先存在這台裝置）'); });
}

async function start() {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);
  await signInAnonymously(auth);

  let chain = Promise.resolve();
  const restored = new Set();

  async function write(ev) {
    const me = ev.me, id = `${me.cls}-${me.seat}`, q = String(ev.q), key = ev.quiz + '/' + id;
    const ref = doc(db, 'quizzes', ev.quiz, 'students', id);
    const data = { cls: me.cls, seat: Number(me.seat), name: me.name, uid: auth.currentUser.uid, last: serverTimestamp() };

    if (!restored.has(key)) {                       // 第一次：取回其他裝置上的訂正進度
      restored.add(key);
      const snap = await getDoc(ref);
      if (!snap.exists()) data.first = serverTimestamp();
      else {
        const d = snap.data().done || {};
        window.applyRemote && window.applyRemote(ev.quiz, Object.keys(d).filter(k => d[k]).map(Number));
      }
    }
    if (ev.type === 'online') data.visits = increment(1);
    if (ev.type === 'done') { data.done = { [q]: ev.val === '1' }; data.doneAt = { [q]: serverTimestamp() }; }
    if (ev.type === 'practice') {
      const ok = ev.val.startsWith('對');
      data.practice = { [q]: { tries: increment(1), lastAns: ev.val.slice(0, 50), ...(ok ? { ok: true } : {}) } };
    }
    if (ev.type === 'peek') data.peek = { [q]: true };
    if (ev.type === 'handout') data.handout = increment(1);

    await setDoc(ref, data, { merge: true });
    say('✓ 已同步給老師');
  }

  const track = ev => { chain = chain.then(() => write(ev)).catch(e => { console.error(e); say('（同步失敗，請重新整理再試）'); }); };
  window.FB = { track };
  (window.TQ || []).splice(0).forEach(track);
}
