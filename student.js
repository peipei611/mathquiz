// 學生端（不用修改）
import { SCHOOL_DOMAIN, SITE_TITLE } from './firebase-config.js';
import * as F from './fb.js';
import { $, $$, esc, REASONS, PARTS, VNAME, checkHashed, typeset, questionBody, toast, inAppBrowser, fmt, earnedQs, totalScore, rankRows, cleanNick, MAX_TRIES } from './common.js';

const S = { email: '', uid: '', me: null, units: [], unitMap: {}, P: {}, stu: { weak: {} }, reports: [], cur: null, inputs: {}, fbk: {}, pages: {}, lb: [], score: 0, lbScope: 'cls' };

/* ---------- 寫入佇列：一次一筆，失敗時提示 ---------- */
let chain = Promise.resolve();
const setSync = t => { $('#sync').textContent = t; };
const queue = fn => (chain = chain.then(fn).then(() => setSync('✓ 已同步')).catch(e => { console.error(e); setSync('⚠ 同步失敗，請檢查網路後重新整理'); }));
const progRef = u => F.doc(F.db, 'progress', u, 'students', S.email);
const stuRef = () => F.doc(F.db, 'students', S.email);
const qs = (u, n) => { const P = S.P[u]; return P.q[n] || (P.q[n] = {}); };
const saveQ = (u, n, patch) => queue(() => F.setDoc(progRef(u), { email: S.email, last: F.serverTimestamp(), q: { [n]: patch } }, { merge: true }));
const saveWeak = (key, patch) => queue(() => F.setDoc(stuRef(), { email: S.email, last: F.serverTimestamp(), weak: { [key]: patch } }, { merge: true }));
const setTop = h => { $('#top').innerHTML = h; };

/* ---------- 登入 ---------- */
if (!F.configured) {
  setTop(`<div class="kicker">${esc(SITE_TITLE)}</div><h1>網站還沒設定完成</h1><p class="lede">老師還沒填入 Firebase 設定（firebase-config.js）。</p>`);
} else {
  F.getRedirectResult(F.auth).catch(() => {});
  F.onAuthStateChanged(F.auth, onUser);
}

function loginView(msg) {
  S.email = ''; $('#me').hidden = true; $('#nav').hidden = true; $('#foot').textContent = '';
  setTop(`<div class="kicker">${esc(SITE_TITLE)}</div><h1>用學校帳號登入</h1><p class="lede">請用 @${esc(SCHOOL_DOMAIN)} 的學校 Google 帳號登入。登入一次之後，這台裝置會記住你；換裝置用同一個帳號登入，進度會接著。</p>`);
  $('#list').innerHTML = `<div class="login"><button class="b" id="gl" type="button">用學校 Google 帳號登入</button>
    ${inAppBrowser() ? '<div class="warn">你正在 LINE／FB／IG 的內建瀏覽器，Google 不允許在這裡登入。請點右上角「⋯」選「用預設瀏覽器開啟」（Chrome 或 Safari）。</div>' : ''}
    ${msg ? `<p class="fb no">${esc(msg)}</p>` : ''}</div>`;
  $('#gl').onclick = async () => {
    const p = new F.GoogleAuthProvider();
    p.setCustomParameters({ hd: SCHOOL_DOMAIN, prompt: 'select_account' });
    try { await F.signInWithPopup(F.auth, p); }
    catch (e) {
      if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) F.signInWithRedirect(F.auth, p);
      else if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) loginView('登入失敗：' + e.code);
    }
  };
}

async function onUser(u) {
  if (!u) return loginView();
  const email = (u.email || '').toLowerCase();
  if (!email.endsWith('@' + SCHOOL_DOMAIN)) { await F.signOut(F.auth); return loginView(`「${email}」不是學校帳號，請改用 @${SCHOOL_DOMAIN} 的帳號登入。`); }
  S.email = email;
  setTop(`<div class="kicker">${esc(SITE_TITLE)}</div><h1>載入中…</h1>`); $('#list').innerHTML = '';
  let r = null;
  try { r = await F.getDoc(F.doc(F.db, 'roster', email)); } catch (e) { console.error(e); }
  if (!r || !r.exists()) {
    setTop(`<div class="kicker">${esc(SITE_TITLE)}</div><h1>你還不在班級名單上</h1><p class="lede">已登入「${esc(email)}」，但老師的名單裡還沒有這個帳號。請告訴老師你的班級、座號和這個信箱，加入後重新整理就可以使用。</p>`);
    $('#list').innerHTML = '<div class="login"><button class="b ghost" id="lo2" type="button">換一個帳號登入</button></div>';
    $('#lo2').onclick = () => F.signOut(F.auth);
    return;
  }
  S.me = r.data();
  $('#me').hidden = false;
  $('#meTxt').textContent = `${S.me.cls} 班 ${S.me.seat} 號 ${S.me.name}`;
  $('#meEm').textContent = email;
  try { await loadBase(); } catch (e) {
    console.error(e);
    setTop(`<div class="kicker">${esc(SITE_TITLE)}</div><h1>暫時無法載入</h1><p class="lede">請檢查網路後重新整理。（${esc(e.code || e.message)}）</p>`);
    return;
  }
  route();
}
$('#logout').onclick = () => F.signOut(F.auth);

async function loadBase() {
  const [us, st] = await Promise.all([
    F.getDocs(F.query(F.collection(F.db, 'units'), F.where('published', '==', true))),
    F.getDoc(stuRef())
  ]);
  S.units = us.docs.map(d => d.data()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)));
  S.unitMap = Object.fromEntries(S.units.map(u => [u.id, u]));
  S.stu = st.exists() ? st.data() : {}; S.stu.weak = S.stu.weak || {};
  await Promise.all(S.units.map(async u => {
    const p = await F.getDoc(progRef(u.id));
    const P = p.exists() ? p.data() : {};
    P.wrong = P.wrong || {}; P.q = P.q || {}; P._new = !p.exists();
    S.P[u.id] = P;
  }));
  try {
    const rs = await F.getDocs(F.query(F.collection(F.db, 'reports'), F.where('email', '==', S.email)));
    S.reports = rs.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) { S.reports = []; }
  S.uid = F.auth.currentUser.uid;
  S.score = totalScore(S.P, S.units);
  await loadLb();
  syncScore(true);
}
async function loadLb() {
  try { S.lb = (await F.getDocs(F.collection(F.db, 'leaderboard'))).docs.map(d => ({ id: d.id, ...d.data() })); }
  catch (e) { console.error(e); S.lb = []; }
}
/** 把自己的積分與暱稱同步到排行榜（只有變動時才寫） */
function syncScore(first) {
  const mine = S.lb.find(r => r.id === S.uid), nick = S.stu.nick || '';
  if (first && (S.stu.lb !== S.uid)) queue(() => F.setDoc(stuRef(), { email: S.email, lb: S.uid }, { merge: true }).then(() => { S.stu.lb = S.uid; }));
  if (mine && mine.score === S.score && mine.nick === nick && String(mine.cls) === String(S.me.cls)) return;
  const row = { cls: String(S.me.cls), nick, score: S.score, updatedAt: F.serverTimestamp() };
  if (mine) Object.assign(mine, row, { updatedAt: null }); else S.lb.push({ id: S.uid, ...row, updatedAt: null });
  queue(() => F.setDoc(F.doc(F.db, 'leaderboard', S.uid), row));
}
/** 答對練習後呼叫：重新計算積分，有加分就提示 */
function rescore() {
  const before = S.score; S.score = totalScore(S.P, S.units);
  if (S.score > before) toast(`答對了！積分 +${S.score - before}（共 ${S.score} 分）`);
  if (S.score !== before) syncScore();
  return S.score > before;
}

/* ---------- 路由 ---------- */
function route() {
  if (!S.email || !S.me) return;
  const h = decodeURIComponent(location.hash.slice(1));
  if (h === 'weak') weakPage();
  else if (S.unitMap[h]) unitPage(h);
  else home();
}
window.addEventListener('hashchange', route);

const wrongList = u => Object.keys(S.P[u]?.wrong || {}).filter(k => S.P[u].wrong[k]).map(Number).sort((a, b) => a - b);
const weakList = status => Object.entries(S.stu.weak || {}).filter(([, e]) => e && e.status === status)
  .map(([k, e]) => ({ key: k, ...e })).sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));

/* ---------- 首頁 ---------- */
function home() {
  S.cur = null; $('#nav').hidden = true; document.title = SITE_TITLE; $('#foot').textContent = '';
  setTop(`<div class="kicker">${esc(SITE_TITLE)}</div><h1>選一份小考開始訂正</h1>
    <p class="lede">先勾出自己錯的題目，再看詳解、自己答對練習題、選錯誤原因，就完成訂正。練習題第一次沒答對的題目，會收進「觀念待加強」。</p>`);
  const act = weakList('active').filter(e => S.unitMap[e.unit]);
  const cards = S.units.map(u => {
    const st = unitStats(u), N = u.questions.length;
    const fix = !st.w ? '<span class="t-none">還沒勾選錯題</span>' : st.d === st.w ? `<span class="t-done">訂正 ✓ ${st.d}/${st.w}</span>` : `<span class="t-wrong">訂正 ${st.d}/${st.w}</span>`;
    return `<a class="unit" href="#${esc(u.id)}"><span class="ug">${esc(u.grade || '')}</span><b>${esc(u.title)}</b><span class="uu">${esc(u.unit || '')}</span>
      <span class="ust">${fix}${st.prac ? `<span class="t-prac">練習 ${st.prac} 題</span>` : ''}</span>
      <span class="ubar" aria-hidden="true"><span style="width:${N ? st.pts / N * 100 : 0}%"></span></span><span class="un"><span>積分</span><b>${st.pts} / ${N}</b></span></a>`;
  }).join('');
  const all = rankRows(S.lb.map(r => r.id === S.uid ? { ...r, score: S.score } : r));
  const meRow = all.find(r => r.id === S.uid);
  $('#list').innerHTML = `
    <section class="scorecard">
      <div class="sc-num"><b>${S.score}</b><span>我的積分</span></div>
      <div class="sc-rank">${meRow ? `全部第 <b>${meRow.rank}</b> 名・本班第 <b>${rankRows(all.filter(r => String(r.cls) === String(S.me.cls))).find(r => r.id === S.uid)?.rank ?? '-'}</b> 名` : ''}
        <div class="hint" style="margin:2px 0 0">每題練習在看解答前、${MAX_TRIES} 次內自己答對，就得 1 分（每題最多 1 分）。</div></div>
      <form class="sc-nick" id="nickF"><label for="nickIn">排行榜暱稱</label>
        <div class="row" style="margin:0"><input class="in" id="nickIn" maxlength="12" placeholder="取一個暱稱（1～12 字）" value="${esc(S.stu.nick || '')}"><button class="b sm" type="submit">${S.stu.nick ? '更新' : '儲存'}</button></div>
        ${S.stu.nick ? '' : '<div class="hint" style="color:var(--red)">還沒取暱稱，排行榜上會顯示「（未取暱稱）」。</div>'}</form>
    </section>
    <a class="weakcta ${act.length ? '' : 'zero'}" href="#weak"><b>${act.length}</b><span><strong>觀念待加強</strong><br>${act.length ? '練習題第一次沒答對的題目都在這裡，練會了就按「已熟悉」移出。' : '目前沒有待加強的題目。'}</span><span class="b ghost sm">前往</span></a>
    <h2>小考</h2><div class="units">${cards || '<p class="empty">老師還沒有開放任何小考。</p>'}</div>
    <h2>積分排行榜</h2>
    <div class="lbtabs" role="tablist"><button type="button" class="b sm ${S.lbScope === 'cls' ? '' : 'ghost'}" data-scope="cls">本班（${esc(S.me.cls)} 班）</button><button type="button" class="b sm ${S.lbScope === 'all' ? '' : 'ghost'}" data-scope="all">全部班級</button></div>
    <div class="lb" id="lb">${lbHTML(all)}</div>
    <h2>我的回報</h2><div class="reps">${reportsHTML()}</div>`;
  $('#nickF').onsubmit = ev => {
    ev.preventDefault();
    const v = cleanNick($('#nickIn').value);
    if (!v) return toast('暱稱至少要 1 個字');
    S.stu.nick = v;
    queue(() => F.setDoc(stuRef(), { email: S.email, nick: v, lb: S.uid }, { merge: true }));
    syncScore(); toast('暱稱已儲存'); home();
  };
  window.scrollTo(0, 0);
}
function lbHTML(all) {
  const rows = S.lbScope === 'cls' ? rankRows(all.filter(r => String(r.cls) === String(S.me.cls))) : all;
  if (!rows.length) return '<p class="empty">還沒有人上榜。</p>';
  return `<table><thead><tr><th>名次</th><th class="l">暱稱</th>${S.lbScope === 'all' ? '<th>班級</th>' : ''}<th>積分</th></tr></thead><tbody>${rows.map(r => `<tr class="${r.id === S.uid ? 'mine' : ''}"><td class="rk">${r.rank <= 3 && r.score > 0 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</td><td class="l">${r.nick ? esc(r.nick) : '<span class="hint">（未取暱稱）</span>'}${r.id === S.uid ? ' <b class="you">← 我</b>' : ''}</td>${S.lbScope === 'all' ? `<td>${esc(r.cls)}</td>` : ''}<td class="sc">${r.score}</td></tr>`).join('')}</tbody></table>`;
}
function reportsHTML() {
  if (!S.reports.length) return '<p class="empty">還沒有回報。如果覺得某題答案有錯，可以按題目下方的「回報答案可能有誤」。</p>';
  const st = { open: ['st-open', '老師處理中'], fixed: ['st-fixed', '已修正'], rejected: ['st-rejected', '老師確認答案沒錯'] };
  return [...S.reports].sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)).map(r => {
    const [c, t] = st[r.status] || st.open;
    return `<div class="rep"><span class="st ${c}">${t}</span>${esc(r.unitTitle || r.unit)} 第 ${esc(r.n)} 題・${esc(PARTS[r.part] || '')}${r.v != null && r.v !== '' ? '・' + VNAME[r.v] : ''}
      <div class="hint" style="margin:2px 0 0">你寫的：${esc(r.text)}</div>${r.reply ? `<div class="reply"><b>老師回覆：</b>${esc(r.reply)}</div>` : ''}</div>`;
  }).join('');
}

/* ---------- 單元頁 ---------- */
function unitPage(id) {
  const u = S.unitMap[id]; S.cur = u; const P = S.P[id];
  document.title = u.title + ' 訂正';
  setTop(`<a class="back" href="#">← 回首頁</a><div class="kicker">${esc(u.grade || '')} · ${esc(u.unit || '')}</div><h1>${esc(u.title)}訂正</h1>
    <p class="lede">錯的題目要完成三件事：打開詳解看過、自己答對練習題、選錯誤原因，才能按「這題我訂正好了」。</p>
    <section class="pick"><h3>① 勾選你錯的題目</h3><div class="hint" style="margin:0">點一下格子＝我錯了這題，再點一下可取消（已訂正的題目不能取消）。</div>
    <div class="board" id="board"></div><div class="picksum" id="pickSum"></div></section>`);
  $('#nav').hidden = false;
  $('#list').innerHTML = u.questions.map(q => `<article id="q${q.n}" data-unit="${esc(u.id)}"></article>`).join('');
  u.questions.forEach(q => renderQ(q.n, false));
  paintBoard();
  $('#foot').textContent = u.footer || '';
  window.scrollTo(0, 0);
  typeset($('#list'));
  queue(() => F.setDoc(progRef(id), { email: S.email, last: F.serverTimestamp(), visits: F.increment(1), ...(P._new ? { first: F.serverTimestamp() } : {}) }, { merge: true }).then(() => { P._new = false; }));
}

function paintBoard() {
  const u = S.cur; if (!u) return;
  const P = S.P[u.id], ear = earnedQs(P);
  const info = q => statusOf(u.id, q.n);
  $('#board').innerHTML = u.questions.map(q => { const [c, t] = info(q), g = ear.has(q.n); return `<button type="button" class="tile ${c}" data-wrong="${q.n}" aria-pressed="${!!P.wrong[q.n]}" aria-label="第 ${q.n} 題${t ? '，' + t : ''}${g ? '，已得 1 積分' : ''}"><b>${q.n}</b><span class="s">${t}</span><span class="c">${esc(q.tag)}</span>${g ? '<span class="pt1">+1</span>' : ''}</button>`; }).join('');
  $('#jump').innerHTML = u.questions.map(q => { const [c] = info(q); return `<a href="#" data-go="${q.n}" class="${c.split(' ')[0]}">第 ${q.n} 題</a>`; }).join('');
  const st = unitStats(u);
  $('#pickSum').innerHTML = (st.w ? `你勾了 <b>${st.w}</b> 題錯題，已訂正 <b>${st.d}</b> 題${st.d === st.w ? '（全部完成！）' : ''}` : '還沒勾選錯題')
    + (st.prac ? `，另外練習了 <b>${st.prac}</b> 題` : '') + `・本單元積分：<span class="g">${st.pts} 分</span>（最多 ${u.questions.length} 分）`;
}
/** 一題的狀態：[class, 文字] */
function statusOf(uid, n) {
  const P = S.P[uid], s = qs(uid, n), w = !!P.wrong[n];
  if (w && s.done) return s.failed && !s.passed ? ['done failed', '已訂正・練習未過'] : ['done', '✓ 已訂正'];
  if (w) return ['wrong', '待訂正'];
  if (s.passed) return ['prac', '已練習'];
  return ['', ''];
}
/** 單元統計：錯題、已訂正、已練習、積分 */
function unitStats(u) {
  const P = S.P[u.id] || { wrong: {}, q: {} }, w = wrongList(u.id).filter(n => u.questions.some(q => q.n === n)), ear = earnedQs(P);
  return { w: w.length, d: w.filter(n => P.q[n]?.done).length, prac: u.questions.filter(q => !P.wrong[q.n] && P.q[q.n]?.passed).length, pts: u.questions.filter(q => ear.has(q.n)).length };
}

function renderQ(n, ts = true) {
  const u = S.cur, q = u.questions.find(x => x.n === n), P = S.P[u.id], s = qs(u.id, n), wrong = !!P.wrong[n];
  const art = $('#q' + n); if (!art) return;
  const open = new Set($$('details', art).filter(d => d.open).map(d => d.dataset.k));
  const failed = s.failed && !s.passed;
  const [cc, ct] = s.done ? (failed ? ['failed', '已訂正・練習未通過'] : ['done', '✓ 已訂正']) : wrong ? ['wrong', '待訂正'] : s.passed ? ['prac', '已練習（不用訂正）'] : ['none', '沒有勾錯（不用訂正）'];
  art.className = s.done ? 'done' : wrong ? 'wrong' : s.passed ? 'prac' : '';
  art.innerHTML = `<div class="qh"><span class="qn">${n}</span><span class="tag">${esc(q.tag)}</span><span class="pts">${esc(q.pts)} 分</span>${earnedQs(P).has(n) ? '<span class="pt1" style="position:static;transform:rotate(-6deg)">+1</span>' : ''}<span class="chip ${cc}">${ct}</span></div>
    ${questionBody(q)}
    <div class="repline"><button class="link" type="button" data-rep="${n}">回報原題答案或詳解可能有誤</button></div>
    ${practiceHTML(q, s)}
    ${wrong ? (s.done ? doneHTML(s) : checkHTML(q, s)) : ''}`;
  $$('details', art).forEach((d, i) => { d.dataset.k = i; if (open.has(String(i))) d.open = true; });
  const sd = $('.soldet', art);
  sd.addEventListener('toggle', () => {
    if (sd.open && !s.opened) { s.opened = true; saveQ(u.id, n, { opened: true }); if (wrong && !s.done) renderQ(n); }
  });
  if (ts) typeset(art);
}

const hintOf = p => p.hint || (p.type === 'mc' ? '輸入選項字母，例如 ACE' : '多項式請照降冪排列，次方寫 x^2；數對寫成 (a,b)；分數寫 1/2');
function practiceHTML(q, s) {
  const n = q.n, v = s.v || 0;
  if (s.passed) {
    const pv = s.passedV ?? v, p = q.ps[pv];
    return `<div class="practice"><div class="ph">再練一題 <span class="vb">${VNAME[pv]}</span></div><div class="stem">${p.stem}</div>
      <p class="passed">✓ 你自己答對了！</p><div class="prevsol"><b>解答：</b>${p.show}<br>${p.sol}</div>
      <div class="repline"><button class="link" type="button" data-rep="${n}" data-v="${pv}">回報這題練習的答案可能有誤</button></div></div>`;
  }
  if (s.failed) {
    const p = q.ps[2];
    return `<div class="practice"><div class="ph">再練一題 <span class="vb">${VNAME[2]}</span></div><div class="stem">${p.stem}</div>
      <p class="fb no">三題練習都看過解答了。這題仍可完成訂正，但會標記「練習未通過」，記得之後到「觀念待加強」再練。</p>
      <div class="prevsol"><b>解答：</b>${p.show}<br>${p.sol}</div>
      <div class="repline"><button class="link" type="button" data-rep="${n}" data-v="2">回報這題練習的答案可能有誤</button></div></div>`;
  }
  const p = q.ps[v], fb = S.fbk[n] || {};
  const prev = v > 0 ? `<div class="prevsol"><b>剛才${VNAME[v - 1]}的解答：</b>${q.ps[v - 1].show}<br>${q.ps[v - 1].sol}</div>` : '';
  return `<div class="practice"><div class="ph">再練一題 <span class="vb">${VNAME[v]}・共 3 題</span></div>${prev}
    <div class="stem">${p.stem}</div>
    <div class="row"><input class="in" id="in${n}" data-in="${n}" value="${esc(S.inputs[n] || '')}" placeholder="輸入你的答案" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="第 ${n} 題練習答案">
      <button class="b" type="button" data-chk="${n}">對答案</button><button class="b ghost" type="button" data-peek="${n}">看解答</button></div>
    <div class="hint">${esc(hintOf(p))}</div>
    <div class="fb ${fb.cls || ''}" id="fb${n}" aria-live="polite">${esc(fb.text || '')}</div>
    <div class="hint">答錯可以一直重試，不會換題。按「看解答」會換成下一題變化題${v === 2 ? '（這是最後一題）' : ''}。${earnedQs(S.P[S.cur.id]).has(n) ? '這題的積分已經拿到了。' : `看解答前、${MAX_TRIES} 次內自己答對可得 1 積分。`}</div>
    <div class="repline"><button class="link" type="button" data-rep="${n}" data-v="${v}">回報這題練習的答案可能有誤</button></div></div>`;
}
const reasonOk = s => !!s.reason && (s.reason !== 'other' || (s.other || '').trim().length >= 2);
function checkHTML(q, s) {
  const n = q.n, c1 = !!s.opened, c2 = !!(s.passed || s.failed), c3 = reasonOk(s);
  const ck = (on, t, id = '') => `<div class="ck ${on ? 'on' : ''}" ${id}><i>${on ? '✓' : ''}</i><span>${t}</span></div>`;
  return `<section class="check" id="ck${n}"><h4>訂正檢核</h4>
    ${ck(c1, '打開上面的「詳解」看過一次')}
    ${ck(c2, '自己答對練習題（三題都看過解答也能完成，但會標記練習未通過）')}
    ${ck(c3, '選擇這題的錯誤原因', `id="ck3_${n}"`)}
    <div class="reasons" role="radiogroup" aria-label="錯誤原因">${Object.entries(REASONS).map(([k, t]) => `<label><input type="radio" name="r${n}" value="${k}" ${s.reason === k ? 'checked' : ''} data-reason="${n}"> ${t}</label>`).join('')}</div>
    <div class="other" id="othw${n}" ${s.reason === 'other' ? '' : 'hidden'}><input class="in" id="oth${n}" data-other="${n}" maxlength="60" placeholder="簡短寫下原因（例如：寫太快漏掉負號）" value="${esc(s.other || '')}" aria-label="其他原因"></div>
    <div class="finish"><button class="b ok" type="button" data-finish="${n}" ${c1 && c2 && c3 ? '' : 'disabled'}>這題我訂正好了</button></div></section>`;
}
function doneHTML(s) {
  const failed = s.failed && !s.passed;
  return `<div class="donebox ${failed ? 'failed' : ''}">✓ 已訂正${failed ? '・練習未通過' : ''} <span>錯誤原因：${esc(REASONS[s.reason] || '')}${s.reason === 'other' ? '（' + esc(s.other || '') + '）' : ''}${s.doneAt ? '・' + fmt(s.doneAt) : ''}</span></div>`;
}
function updateFinish(n) {
  const s = qs(S.cur.id, n), ok = !!s.opened && !!(s.passed || s.failed) && reasonOk(s);
  const b = $(`[data-finish="${n}"]`); if (b) b.disabled = !ok;
  const c = $('#ck3_' + n); if (c) { c.classList.toggle('on', reasonOk(s)); c.querySelector('i').textContent = reasonOk(s) ? '✓' : ''; }
}

/* ---------- 動作 ---------- */
function evalWeak(u, n) {
  const P = S.P[u], s = qs(u, n), key = `${u}_${n}`;
  if (!P.wrong[n] || !(s.first === 'wrong' || s.first === 'peek') || S.stu.weak[key]) return;
  const e = { unit: u, n, why: s.first, status: 'active', addedAt: Date.now() };
  S.stu.weak[key] = e; saveWeak(key, e);
  toast('這題已收進「觀念待加強」，之後記得回去練習');
}
function toggleWrong(n) {
  const u = S.cur, P = S.P[u.id], s = qs(u.id, n);
  if (s.done) return toast('已訂正的題目不能取消');
  const on = !P.wrong[n]; P.wrong[n] = on;
  queue(() => F.setDoc(progRef(u.id), { email: S.email, last: F.serverTimestamp(), wrong: { [n]: on } }, { merge: true }));
  if (on) evalWeak(u.id, n);
  renderQ(n); paintBoard();
}
async function doCheck(n) {
  const u = S.cur, q = u.questions.find(x => x.n === n), s = qs(u.id, n), v = s.v || 0, p = q.ps[v];
  const raw = ($('#in' + n)?.value || '').trim(); S.inputs[n] = raw;
  if (!raw) { S.fbk[n] = { cls: 'no', text: '先寫下你的答案再對喔！' }; return renderQ(n); }
  const ok = await checkHashed(u.id, raw, p);
  const entry = { k: 'a', v, a: raw.slice(0, 40), ok, t: Date.now(), c: 'fix' };
  const patch = { tries: F.increment(1), log: F.arrayUnion(entry) };
  s.tries = (s.tries || 0) + 1; (s.log = s.log || []).push(entry);
  if (!s.first) { s.first = ok ? 'ok' : 'wrong'; patch.first = s.first; }
  if (ok) { s.passed = true; s.passedV = v; patch.passed = true; patch.passedV = v; S.fbk[n] = {}; S.inputs[n] = ''; }
  else S.fbk[n] = { cls: 'no', text: '還不對，再想一下。答錯可以一直重試。' };
  saveQ(u.id, n, patch);
  evalWeak(u.id, n);
  renderQ(n); paintBoard();
  if (ok) { if (!rescore()) toast('答對了！'); } else $('#in' + n)?.focus();
}
function doPeek(n, btn) {
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1'; btn.textContent = '確定看解答？（會換題）';
    setTimeout(() => { if (btn.isConnected) { btn.dataset.armed = ''; btn.textContent = '看解答'; } }, 4000);
    return;
  }
  const u = S.cur, s = qs(u.id, n), v = s.v || 0;
  if (s.passed || s.failed) return;
  const entry = { k: 'p', v, t: Date.now(), c: 'fix' };
  const patch = { log: F.arrayUnion(entry), peeks: F.arrayUnion(v) };
  s.peeks = [...(s.peeks || []), v]; (s.log = s.log || []).push(entry);
  if (!s.first) { s.first = 'peek'; patch.first = 'peek'; }
  if (v < 2) { s.v = v + 1; patch.v = s.v; } else { s.failed = true; patch.failed = true; }
  S.inputs[n] = ''; S.fbk[n] = {};
  saveQ(u.id, n, patch);
  evalWeak(u.id, n);
  renderQ(n); paintBoard();
}
function doFinish(n) {
  const u = S.cur, s = qs(u.id, n);
  if (!(s.opened && (s.passed || s.failed) && reasonOk(s))) return;
  s.done = true; s.doneAt = Date.now();
  saveQ(u.id, n, { done: true, doneAt: s.doneAt, reason: s.reason, other: s.reason === 'other' ? (s.other || '').trim() : '' });
  renderQ(n); paintBoard();
  const w = wrongList(u.id);
  toast(w.every(x => qs(u.id, x).done) ? '這份小考的錯題全部訂正完成！' : `第 ${n} 題訂正完成`);
}

/* ---------- 觀念待加強 ---------- */
function weakPage() {
  S.cur = null; $('#nav').hidden = true; document.title = '觀念待加強'; $('#foot').textContent = '';
  setTop(`<a class="back" href="#">← 回首頁</a><div class="kicker">觀念待加強</div><h1>觀念待加強</h1>
    <p class="lede">練習題第一次沒答對、或沒作答就看解答的題目會收在這裡。再練一題、自己答對之後，就能按「已熟悉」移出。</p>`);
  const act = weakList('active'), done = weakList('mastered');
  $('#list').innerHTML = (act.length ? act.map(e => `<article id="w_${esc(e.key)}" data-unit="${esc(e.unit)}"></article>`).join('') : '<p class="empty">目前沒有待加強的題目。</p>')
    + (done.length ? `<details style="margin-bottom:40px"><summary>已熟悉的題目（${done.length}）</summary><div class="reps">${done.map(e => {
      const u = S.unitMap[e.unit], q = u?.questions.find(x => x.n === e.n);
      return `<div class="rep"><span class="st st-fixed">已熟悉</span>${esc(u?.title || e.unit)} 第 ${e.n} 題・${esc(q?.tag || '')} <span class="hint">${e.masteredAt ? fmt(e.masteredAt) : ''}</span>
        <div class="row" style="margin-top:4px"><button class="b ghost sm" type="button" data-readd="${esc(e.key)}">加回待加強</button></div></div>`;
    }).join('')}</div></details>` : '');
  act.forEach(e => renderW(e.key, false));
  typeset($('#list'));
  window.scrollTo(0, 0);
}
function weakVariant(e) {
  if (e.wv != null) return e.wv;
  const s = qs(e.unit, e.n), used = s.v || 0;
  return used < 2 ? used + 1 : Math.floor(Math.random() * 3);
}
function renderW(key, ts = true) {
  const e = S.stu.weak[key], art = $('#w_' + CSS.escape(key)); if (!art) return;
  const u = S.unitMap[e.unit];
  if (!u) { art.innerHTML = `<p class="empty">這題所在的單元（${esc(e.unit)}）目前下架了。</p>`; return; }
  const q = u.questions.find(x => x.n === e.n); if (!q) { art.innerHTML = '<p class="empty">這題已被老師移除。</p>'; return; }
  const v = weakVariant(e), p = q.ps[v], fb = S.fbk[key] || {};
  e.wv = v;
  art.innerHTML = `<div class="qh"><span class="qn">${e.n}</span><span class="tag">${esc(u.title)}・${esc(q.tag)}</span><span class="chip wrong">待加強</span></div>
    ${questionBody(q)}
    <div class="practice"><div class="ph">再練一題 <span class="vb">${VNAME[v]}</span></div>
      ${e.peekShow != null ? `<div class="prevsol"><b>剛才${VNAME[e.peekShow]}的解答：</b>${q.ps[e.peekShow].show}<br>${q.ps[e.peekShow].sol}</div>` : ''}
      <div class="stem">${p.stem}</div>
      ${e.okAt ? `<p class="passed">✓ 答對了！覺得這個觀念熟悉了，就按下面的「已熟悉」。</p><div class="prevsol"><b>解答：</b>${p.show}<br>${p.sol}</div>` : `
      <div class="row"><input class="in" id="win_${esc(key)}" data-win="${esc(key)}" value="${esc(S.inputs[key] || '')}" placeholder="輸入你的答案" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="練習答案">
        <button class="b" type="button" data-wchk="${esc(key)}">對答案</button><button class="b ghost" type="button" data-wpeek="${esc(key)}">看解答（換一題）</button></div>
      <div class="hint">${esc(hintOf(p))}</div><div class="fb ${fb.cls || ''}" aria-live="polite">${esc(fb.text || '')}</div>`}
      <div class="repline"><button class="link" type="button" data-rep="${e.n}" data-v="${v}" data-u="${esc(e.unit)}">回報這題練習的答案可能有誤</button></div></div>
    <div class="finish"><button class="b ok" type="button" data-master="${esc(key)}" ${e.okAt ? '' : 'disabled'}>已熟悉，移出待加強</button></div>
    ${e.okAt ? '' : '<div class="hint" style="text-align:right">要先自己答對一題練習，才能按「已熟悉」。</div>'}`;
  if (ts) typeset(art);
}
async function weakCheck(key) {
  const e = S.stu.weak[key], u = S.unitMap[e.unit], q = u.questions.find(x => x.n === e.n), v = weakVariant(e), p = q.ps[v];
  const raw = ($('#win_' + CSS.escape(key))?.value || '').trim(); S.inputs[key] = raw;
  if (!raw) { S.fbk[key] = { cls: 'no', text: '先寫下你的答案再對喔！' }; return renderW(key); }
  const ok = await checkHashed(u.id, raw, p);
  const entry = { k: 'a', v, a: raw.slice(0, 40), ok, t: Date.now(), c: 'weak' };
  const qsx = qs(u.id, e.n); (qsx.log = qsx.log || []).push(entry);
  saveQ(u.id, e.n, { log: F.arrayUnion(entry) });
  if (ok) { e.okAt = Date.now(); S.inputs[key] = ''; S.fbk[key] = {}; saveWeak(key, { okAt: e.okAt, wv: v }); if (!rescore()) toast('答對了！'); }
  else S.fbk[key] = { cls: 'no', text: '還不對，再想一下。' };
  renderW(key);
}
function weakPeek(key) {
  const e = S.stu.weak[key], v = weakVariant(e);
  const entry = { k: 'p', v, t: Date.now(), c: 'weak' };
  const qsx = qs(e.unit, e.n); (qsx.log = qsx.log || []).push(entry);
  saveQ(e.unit, e.n, { log: F.arrayUnion(entry) });
  e.peekShow = v; e.wv = (v + 1) % 3; S.inputs[key] = ''; S.fbk[key] = {};
  saveWeak(key, { wv: e.wv });
  renderW(key);
}
function weakMaster(key) {
  const e = S.stu.weak[key]; if (!e.okAt) return;
  e.status = 'mastered'; e.masteredAt = Date.now();
  saveWeak(key, { status: 'mastered', masteredAt: e.masteredAt });
  toast('已移出待加強'); weakPage();
}
function weakReadd(key) {
  const e = S.stu.weak[key];
  Object.assign(e, { status: 'active', addedAt: Date.now(), okAt: null, peekShow: null }); delete e.wv;
  saveWeak(key, { status: 'active', addedAt: e.addedAt, okAt: null, wv: null });
  weakPage();
}

/* ---------- 講義圖片 ---------- */
async function openPage(unit, p, t) {
  $('#dt').textContent = `講義 P.${p}｜${t}`; $('#di').removeAttribute('src'); $('#di').alt = '載入中…';
  $('#dlg').showModal(); $('.dimg').scrollTop = 0;
  const k = unit + '/' + p;
  try {
    if (!S.pages[k]) { const d = await F.getDoc(F.doc(F.db, 'units', unit, 'pages', String(p))); S.pages[k] = d.exists() ? d.data().data : ''; }
    if (S.pages[k]) { $('#di').src = S.pages[k]; $('#di').alt = `講義第 ${p} 頁`; } else $('#di').alt = '老師還沒上傳這一頁講義';
  } catch (e) { $('#di').alt = '載入失敗，請稍後再試'; }
}

/* ---------- 回報 ---------- */
let RP = null;
function openReport(unit, n, v) {
  const u = S.unitMap[unit]; RP = { unit, n, v: v === undefined ? null : v };
  const parts = RP.v == null ? ['ans', 'sol', 'link', 'other'] : ['pans', 'psol', 'other'];
  const done = new Set(S.reports.filter(r => r.unit === unit && r.n === n && (r.v ?? null) === RP.v).map(r => r.part));
  $('#rtitle').textContent = `回報：${u.title} 第 ${n} 題${RP.v != null ? '・' + VNAME[RP.v] : ''}`;
  $('#rpart').innerHTML = parts.map(k => `<option value="${k}" ${done.has(k) ? 'disabled' : ''}>${PARTS[k]}${done.has(k) ? '（已回報過）' : ''}</option>`).join('');
  const first = parts.find(k => !done.has(k));
  if (!first) return toast('這題你都回報過了，老師處理後會回覆你');
  $('#rpart').value = first; $('#rtext').value = '';
  $('#rdlg').showModal(); $('#rtext').focus();
}
$('#rx').onclick = () => $('#rdlg').close();
$('#rform').addEventListener('submit', async ev => {
  ev.preventDefault();
  const text = $('#rtext').value.trim(), part = $('#rpart').value;
  if (!text) return $('#rtext').focus();
  const { unit, n, v } = RP, u = S.unitMap[unit];
  const vv = ['pans', 'psol'].includes(part) ? v : null;
  const id = `${unit}_${n}_${part}${vv != null ? '_' + vv : ''}_${S.email}`;
  const data = { unit, unitTitle: u.title, n, part, v: vv, text: text.slice(0, 300), email: S.email, name: S.me.name, cls: S.me.cls, seat: S.me.seat, status: 'open', reply: '', createdAt: F.serverTimestamp() };
  $('#rsend').disabled = true;
  try {
    await F.setDoc(F.doc(F.db, 'reports', id), data);
    S.reports.push({ id, ...data, createdAt: { toMillis: () => Date.now() } });
    $('#rdlg').close(); toast('已送出回報，謝謝你！');
  } catch (e) { console.error(e); toast('這一項已經回報過了，或暫時無法送出'); }
  $('#rsend').disabled = false;
});

/* ---------- 事件 ---------- */
document.addEventListener('click', e => {
  const sc = e.target.closest('[data-scope]');
  if (sc) { S.lbScope = sc.dataset.scope; loadLb().then(home); return; }
  const t = e.target.closest('[data-go],[data-wrong],[data-chk],[data-peek],[data-finish],[data-rep],[data-p],[data-wchk],[data-wpeek],[data-master],[data-readd]');
  if (!t) return;
  const d = t.dataset;
  if (d.go) { e.preventDefault(); $('#q' + d.go)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
  else if (d.wrong) toggleWrong(+d.wrong);
  else if (d.chk) doCheck(+d.chk);
  else if (d.peek) doPeek(+d.peek, t);
  else if (d.finish) doFinish(+d.finish);
  else if (d.rep) openReport(d.u || t.closest('article')?.dataset.unit || S.cur?.id, +d.rep, d.v === undefined ? undefined : +d.v);
  else if (d.p) openPage(t.closest('article').dataset.unit, d.p, d.t);
  else if (d.wchk) weakCheck(d.wchk);
  else if (d.wpeek) weakPeek(d.wpeek);
  else if (d.master) weakMaster(d.master);
  else if (d.readd) weakReadd(d.readd);
});
document.addEventListener('change', e => {
  const r = e.target.dataset?.reason; if (!r) return;
  const n = +r, s = qs(S.cur.id, n);
  s.reason = e.target.value;
  $('#othw' + n).hidden = s.reason !== 'other';
  if (s.reason === 'other') $('#oth' + n).focus();
  saveQ(S.cur.id, n, { reason: s.reason });
  updateFinish(n);
});
let othT;
document.addEventListener('input', e => {
  const d = e.target.dataset || {};
  if (d.in) S.inputs[+d.in] = e.target.value;
  if (d.win) S.inputs[d.win] = e.target.value;
  if (d.other) {
    const n = +d.other, s = qs(S.cur.id, n); s.other = e.target.value.slice(0, 60);
    updateFinish(n);
    clearTimeout(othT); othT = setTimeout(() => saveQ(S.cur.id, n, { other: s.other }), 800);
  }
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const d = e.target.dataset || {};
  if (d.in) $(`[data-chk="${d.in}"]`)?.click();
  if (d.win) $(`[data-wchk="${CSS.escape(d.win)}"]`)?.click();
});
$('#dx').onclick = () => $('#dlg').close();
$('#dlg').addEventListener('click', e => { if (e.target.id === 'dlg') $('#dlg').close(); });
setInterval(() => {
  if (S.cur && document.visibilityState === 'visible') queue(() => F.setDoc(progRef(S.cur.id), { email: S.email, last: F.serverTimestamp() }, { merge: true }));
}, 180000);
