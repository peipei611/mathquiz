// 老師後台（不用修改）
import { SCHOOL_DOMAIN } from './firebase-config.js';
import * as F from './fb.js';
import { $, $$, esc, REASONS, PARTS, VNAME, ID_RE, hashAcc, checkPlain, typeset, questionBody, toast, ms, fmt, ago, linkOf, earnedQs, totalScore, rankRows, cleanNick } from './common.js';

const A = { roster: new Map(), units: [], unitMap: {}, prog: {}, stu: new Map(), reports: [], keys: {}, tab: 'rec', lb: [], loaded: new Set(), fixedOnce: false };
const subs = {}; let progSubs = {};
const RS = { concept: '觀', calc: '計', misread: '看', other: '他' };
const GiB = 1024 ** 3;

/* ---------- 工具 ---------- */
const byClsSeat = (a, b) => String(a.cls).localeCompare(String(b.cls), 'zh-Hant', { numeric: true }) || (+a.seat - +b.seat) || String(a.email).localeCompare(String(b.email));
const personOf = email => A.roster.get(email) || { cls: '?', seat: 0, name: email.split('@')[0], email, notInRoster: true };
const isLive = t => ms(t) && Date.now() - ms(t) < 5 * 60000;
const size = o => new Blob([JSON.stringify(o ?? {})]).size;
const human = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(2) + ' MB';
const wrongOf = P => Object.keys(P?.wrong || {}).filter(k => P.wrong[k]).map(Number);
let renderT;
const rerender = () => { clearTimeout(renderT); renderT = setTimeout(renderTab, 120); };

document.addEventListener('click', e => { const c = e.target.closest('[data-close]'); if (c) c.closest('dialog').close(); });

/* ---------- 通用確認框 ---------- */
function ask({ title, html = '', ok = '確定', danger = false, typeToConfirm = '', checkbox = '' }) {
  return new Promise(res => {
    $('#askT').textContent = title;
    $('#askB').innerHTML = html + (checkbox ? `<label style="font-weight:500"><input type="checkbox" id="askChk"> ${esc(checkbox)}</label>` : '')
      + (typeToConfirm ? `<label>請輸入「${esc(typeToConfirm)}」確認<input class="in" id="askType" autocomplete="off"></label>` : '');
    const b = $('#askOk'); b.textContent = ok; b.className = 'b' + (danger ? ' red' : '');
    const chk = () => { b.disabled = typeToConfirm ? $('#askType').value.trim() !== typeToConfirm : false; };
    if (typeToConfirm) $('#askType').oninput = chk; chk();
    const d = $('#askDlg'); let done = false;
    $('#askF').onsubmit = ev => { ev.preventDefault(); done = true; const v = { ok: true, checked: $('#askChk')?.checked, text: $('#askReply')?.value }; d.close(); res(v); };
    d.onclose = () => { if (!done) res(null); };
    d.showModal();
  });
}

/* ---------- 登入 ---------- */
if (!F.configured) {
  $('#gmsg').textContent = '還沒設定 firebase-config.js，請先依照 README 填入 Firebase 設定。'; $('#in').disabled = true;
} else {
  $('#in').onclick = () => F.signInWithPopup(F.auth, new F.GoogleAuthProvider()).catch(e => { $('#gmsg').textContent = '登入失敗：' + e.code; });
  $('#out').onclick = () => F.signOut(F.auth);
  F.onAuthStateChanged(F.auth, u => {
    Object.values(subs).forEach(f => f()); Object.values(progSubs).forEach(f => f()); progSubs = {};
    const ok = !!u;
    $('#gate').hidden = ok; $('#main').hidden = !ok; $('#out').hidden = !ok; $('#who').textContent = ok ? u.email : '';
    if (ok) start(u);
  });
}
function denied(u, e) {
  $('#main').hidden = true; $('#gate').hidden = false;
  $('#gmsg').textContent = e.code === 'permission-denied'
    ? `「${u.email}」沒有後台權限。請確認 firestore.rules 裡的老師信箱是這個帳號，並已按「發布」。`
    : '讀取失敗：' + e.code;
}
function start(u) {
  const err = e => denied(u, e);
  subs.roster = F.onSnapshot(F.collection(F.db, 'roster'), s => { A.roster = new Map(s.docs.map(d => [d.id, d.data()])); rerender(); }, err);
  subs.units = F.onSnapshot(F.collection(F.db, 'units'), s => {
    A.units = s.docs.map(d => d.data()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)));
    A.unitMap = Object.fromEntries(A.units.map(x => [x.id, x]));
    A.units.forEach(x => {
      if (progSubs[x.id]) return;
      A.prog[x.id] = A.prog[x.id] || new Map();
      progSubs[x.id] = F.onSnapshot(F.collection(F.db, 'progress', x.id, 'students'), ps => { A.prog[x.id] = new Map(ps.docs.map(d => [d.id, d.data()])); A.loaded.add('p:' + x.id); rerender(); autoFix(); }, err);
    });
    fillUnitSelects(); rerender();
  }, err);
  subs.stu = F.onSnapshot(F.collection(F.db, 'students'), s => { A.stu = new Map(s.docs.map(d => [d.id, d.data()])); A.loaded.add('stu'); rerender(); autoFix(); }, err);
  subs.lb = F.onSnapshot(F.collection(F.db, 'leaderboard'), s => { A.lb = s.docs.map(d => ({ id: d.id, ...d.data() })); A.loaded.add('lb'); rerender(); autoFix(); }, err);
  subs.rep = F.onSnapshot(F.collection(F.db, 'reports'), s => {
    A.reports = s.docs.map(d => ({ id: d.id, ...d.data() }));
    $('#repBadge').textContent = A.reports.filter(r => r.status === 'open').length || '';
    rerender();
  }, err);
}

/* ---------- 分頁 ---------- */
$$('.tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
function setTab(t) {
  A.tab = t;
  $$('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
  $$('[role=tabpanel]').forEach(p => p.hidden = p.id !== 't-' + t);
  history.replaceState(null, '', '#' + t);
  renderTab();
}
const h0 = location.hash.slice(1); if (['rec', 'weak', 'rep', 'score', 'units', 'roster'].includes(h0)) setTimeout(() => setTab(h0));
function renderTab() {
  if ($('#main').hidden) return;
  ({ rec: renderRec, weak: renderWeak, rep: renderRep, score: renderScore, units: renderUnits, roster: renderRoster })[A.tab]();
}
function fillUnitSelects() {
  const opts = A.units.map(u => `<option value="${esc(u.id)}">${esc(u.title)}${u.published ? '' : '（下架）'}</option>`).join('');
  for (const [id, all] of [['#rUnit', '全部單元總覽'], ['#wUnit', '全部單元']]) {
    const s = $(id), cur = s.value;
    s.innerHTML = `<option value="">${all}</option>` + opts;
    s.value = A.unitMap[cur] ? cur : (id === '#rUnit' && A.units.length && !cur ? A.units[A.units.length - 1].id : '');
  }
}
function fillCls(sel) {
  const s = $(sel), cur = s.value;
  const cls = [...new Set([...A.roster.values()].map(r => String(r.cls)))].sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true }));
  s.innerHTML = '<option value="">全部班級</option>' + cls.map(c => `<option value="${esc(c)}">${esc(c)} 班</option>`).join('');
  s.value = cls.includes(cur) ? cur : '';
  return s.value;
}
['#rUnit', '#rCls', '#rState', '#wUnit', '#wCls'].forEach(s => $(s).addEventListener('change', renderTab));
$('#rQ').addEventListener('input', renderTab);
$('#rosterQ').addEventListener('input', renderRoster);
setInterval(() => { if (A.tab === 'rec') renderRec(); }, 60000);

/* ---------- 訂正紀錄 ---------- */
let VIEW = [];
function people(unitIds) {
  const emails = new Set(A.roster.keys());
  unitIds.forEach(id => (A.prog[id] || new Map()).forEach((_, e) => emails.add(e)));
  return [...emails].map(personOf);
}
function renderRec() {
  const uid = $('#rUnit').value, cls = fillCls('#rCls'), st = $('#rState').value, kw = $('#rQ').value.trim();
  $('#qStatCard').hidden = !uid; $('#rLegend').hidden = !uid; $('#rLegendAll').hidden = !!uid;
  $('#rUpd').textContent = '即時更新 · ' + new Date().toLocaleTimeString('zh-TW');
  if (!A.units.length) { $('#rStats').innerHTML = ''; $('#rTh').innerHTML = ''; $('#rTb').innerHTML = '<tr><td class="l" style="padding:20px">還沒有任何單元，請到「單元管理」匯入。</td></tr>'; return; }
  return uid ? recUnit(uid, cls, st, kw) : recAll(cls, st, kw);
}
function recUnit(uid, cls, st, kw) {
  const u = A.unitMap[uid], prog = A.prog[uid] || new Map(), N = u.questions.length;
  const rows = people([uid]).filter(p => !cls || String(p.cls) === cls).map(p => {
    const P = prog.get(p.email), w = wrongOf(P), q = P?.q || {};
    const done = w.filter(n => q[n]?.done).length, failed = w.filter(n => q[n]?.done && q[n]?.failed && !q[n]?.passed).length;
    const weak = Object.values(A.stu.get(p.email)?.weak || {}).filter(e => e.unit === uid && e.status === 'active').length;
    const prac = u.questions.filter(x => !P?.wrong?.[x.n] && q[x.n]?.passed).length;
    const ear = earnedQs(P), pts = u.questions.filter(x => ear.has(x.n)).length;
    return { ...p, P, w, done, failed, weak, prac, pts, last: P?.last };
  });
  const inCls = rows;
  VIEW = rows.filter(r =>
    (st === 'all' || (st === 'never' && !r.P) || (st === 'todo' && r.P && r.done < r.w.length) || (st === 'failed' && r.failed) || (st === 'live' && isLive(r.last))) &&
    (!kw || String(r.name).includes(kw) || String(r.seat) === kw || r.email.includes(kw))).sort(byClsSeat);
  const opened = inCls.filter(r => r.P), picked = opened.filter(r => r.w.length);
  $('#rStats').innerHTML = [
    [`${opened.length}<small style="font-size:.5em"> / ${inCls.length}</small>`, '打開過這份訂正 / 人數'],
    [inCls.filter(r => isLive(r.last)).length, '現在在線（5 分鐘內）', 'live'],
    [`${picked.filter(r => r.done === r.w.length).length}<small style="font-size:.5em"> / ${picked.length}</small>`, '錯題全部訂正完 / 有勾錯題'],
    [inCls.reduce((a, r) => a + r.failed, 0), '練習未通過（題次）', 'bad']
  ].map(([v, l, c]) => `<div class="stat ${c || ''}"><b>${v}</b><span>${l}</span></div>`).join('');

  // 各題統計
  $('#qStat').innerHTML = `<table><thead><tr><th>題</th><th class="l">觀念</th><th>勾錯</th><th>已訂正</th><th>練習未通過</th><th title="沒勾錯、自己做練習並答對">已練習</th><th>觀念不懂</th><th>計算錯誤</th><th>看錯題目</th><th>其他</th><th>待加強中</th><th class="l">其他原因</th></tr></thead><tbody>${u.questions.map(q => {
    const n = q.n; let w = 0, d = 0, f = 0; const rc = { concept: 0, calc: 0, misread: 0, other: 0 }, oth = [];
    inCls.forEach(r => { const s = r.P?.q?.[n]; if (!r.P?.wrong?.[n]) return; w++; if (s?.done) { d++; if (s.failed && !s.passed) f++; } if (s?.reason) rc[s.reason]++; if (s?.reason === 'other' && s.other) oth.push(s.other); });
    const wk = inCls.filter(r => A.stu.get(r.email)?.weak?.[`${uid}_${n}`]?.status === 'active').length;
    const pr = inCls.filter(r => r.P && !r.P.wrong?.[n] && r.P.q?.[n]?.passed).length;
    return `<tr><td>${n}</td><td class="l">${esc(q.tag)}</td><td class="num">${w}</td><td class="num">${d}</td><td class="num">${f || ''}</td><td class="num" style="color:var(--ok)">${pr || ''}</td><td class="num">${rc.concept || ''}</td><td class="num">${rc.calc || ''}</td><td class="num">${rc.misread || ''}</td><td class="num">${rc.other || ''}</td><td class="num">${wk || ''}</td><td class="l w" style="font-size:12.5px">${esc(oth.slice(0, 5).join('；'))}</td></tr>`;
  }).join('')}</tbody></table>`;

  $('#rTh').innerHTML = `<tr><th class="l">班級</th><th class="l">座號</th><th class="l">姓名</th><th class="l">上線</th>${u.questions.map(q => `<th title="${esc(q.tag)}">${q.n}</th>`).join('')}<th>錯</th><th>已訂正</th><th>已練習</th><th>待加強</th><th>積分</th></tr>`;
  $('#rTb').innerHTML = VIEW.length ? VIEW.map(r => {
    if (!r.P) return `<tr class="absent"><td class="l">${esc(r.cls)}</td><td class="l num">${esc(r.seat)}</td><td class="l nm">${esc(r.name)}</td><td class="l never">還沒打開</td>${'<td class="c"></td>'.repeat(N)}<td></td><td></td><td></td><td></td><td></td></tr>`;
    const cells = u.questions.map(q => {
      const n = q.n, s = r.P.q?.[n], w = !!r.P.wrong?.[n];
      let cls = '', txt = '';
      if (w && s?.done) { cls = s.failed && !s.passed ? 'f' : 'd'; txt = '✓'; }
      else if (w) { cls = 'pend'; txt = '待'; }
      else if (s?.passed) { cls = 'pok'; txt = '○'; }
      else if (s?.log?.length) { cls = 'pr'; txt = '·'; }
      const small = w && s?.reason ? `<small>${RS[s.reason]}</small>` : '';
      return `<td class="c ${cls} ${s || w ? 'has' : ''}" ${s || w ? `data-cell="${esc(r.email)}|${n}"` : ''} title="${esc(cellTip(s, w))}">${txt}${small}</td>`;
    }).join('');
    const a = ago(r.last);
    return `<tr><td class="l">${esc(r.cls)}</td><td class="l num">${esc(r.seat)}</td><td class="l nm">${esc(r.name)}${r.notInRoster ? ' <span class="hint">（不在名單）</span>' : ''}</td><td class="l ${a === '在線' ? 'on' : 'off'}" title="${esc(fmt(r.last))}">${a === '在線' ? '● 在線' : esc(a)}</td>${cells}<td class="num">${r.w.length}</td><td class="num"><b>${r.done}</b>${r.failed ? ` <span style="color:var(--red)">(${r.failed}未過)</span>` : ''}</td><td class="num" style="color:var(--ok)">${r.prac || ''}</td><td class="num">${r.weak || ''}</td><td class="num"><b>${r.pts || ''}</b></td></tr>`;
  }).join('') : `<tr><td colspan="${N + 9}" class="l" style="padding:20px">沒有符合條件的學生</td></tr>`;
}
function cellTip(s, w) {
  if (!s && !w) return '';
  const parts = [w ? (s?.done ? '已訂正' : '待訂正') : '沒勾錯'];
  if (s?.reason) parts.push('原因：' + REASONS[s.reason] + (s.reason === 'other' ? `（${s.other || ''}）` : ''));
  if (s?.first) parts.push('第一次練習：' + ({ ok: '答對', wrong: '答錯', peek: '直接看解答' })[s.first]);
  if (s?.tries) parts.push(`作答 ${s.tries} 次`);
  if (s?.peeks?.length) parts.push(`看解答 ${s.peeks.length} 次`);
  if (s?.passed) parts.push(`${VNAME[s.passedV ?? 0]}答對`); else if (s?.failed) parts.push('練習未通過');
  if (earnedQs({ q: { x: s || {} } }).size) parts.push('已得積分');
  return parts.join('｜');
}
function recAll(cls, st, kw) {
  const ids = A.units.map(u => u.id);
  const rows = people(ids).filter(p => !cls || String(p.cls) === cls).map(p => {
    const us = {}; let last = 0;
    A.units.forEach(u => {
      const P = A.prog[u.id]?.get(p.email); if (!P) return;
      const w = wrongOf(P).filter(n => u.questions.some(q => q.n === n)), ear = earnedQs(P);
      us[u.id] = { w: w.length, d: w.filter(n => P.q?.[n]?.done).length, prac: u.questions.filter(q => !P.wrong?.[q.n] && P.q?.[q.n]?.passed).length, pts: u.questions.filter(q => ear.has(q.n)).length };
      last = Math.max(last, ms(P.last));
    });
    const weak = Object.values(A.stu.get(p.email)?.weak || {}).filter(e => e.status === 'active').length;
    return { ...p, us, last, weak, score: scoreOf(p.email) };
  });
  const todo = r => Object.values(r.us).some(x => x.d < x.w);
  VIEW = rows.filter(r =>
    (st === 'all' || (st === 'never' && !Object.keys(r.us).length) || (st === 'todo' && todo(r)) || (st === 'live' && isLive(r.last)) || (st === 'failed' && A.units.some(u => { const P = A.prog[u.id]?.get(r.email); return wrongOf(P).some(n => P.q?.[n]?.done && P.q[n].failed && !P.q[n].passed); }))) &&
    (!kw || String(r.name).includes(kw) || String(r.seat) === kw || r.email.includes(kw))).sort(byClsSeat);
  const came = rows.filter(r => Object.keys(r.us).length);
  $('#rStats').innerHTML = [
    [`${came.length}<small style="font-size:.5em"> / ${rows.length}</small>`, '打開過任一單元 / 人數'],
    [rows.filter(r => isLive(r.last)).length, '現在在線（5 分鐘內）', 'live'],
    [A.units.filter(u => u.published).length, '上架中的單元'],
    [rows.reduce((a, r) => a + r.weak, 0), '觀念待加強（題次）', 'bad']
  ].map(([v, l, c]) => `<div class="stat ${c || ''}"><b>${v}</b><span>${l}</span></div>`).join('');
  $('#rTh').innerHTML = `<tr><th class="l">班級</th><th class="l">座號</th><th class="l">姓名</th><th class="l">最後上線</th>${A.units.map(u => `<th title="${esc(u.unit || '')}">${esc(u.title)}</th>`).join('')}<th>待加強</th><th>總積分</th></tr>`;
  $('#rTb').innerHTML = VIEW.length ? VIEW.map(r => {
    const cells = A.units.map(u => {
      const x = r.us[u.id];
      if (!x) return '<td class="u zero">—</td>';
      const jump = `data-jump="${esc(u.id)}|${esc(r.email)}"`;
      if (!x.w && !x.prac && !x.pts) return `<td class="u zero has" ${jump} title="打開過，但還沒勾錯題、也沒練習">打開過</td>`;
      const fix = x.w ? `<span class="${x.d === x.w ? 'uf' : 'up'}">${x.d === x.w ? '✓ ' : ''}訂 ${x.d}/${x.w}</span>` : '';
      const prac = x.prac ? `<span class="upr">練 ${x.prac}</span>` : '';
      const tip = `${u.title}｜錯 ${x.w} 題、已訂正 ${x.d} 題、自主練習 ${x.prac} 題、積分 ${x.pts}｜點一下看逐題紀錄`;
      return `<td class="u u2 has ${x.w ? (x.d === x.w ? 'full' : 'part') : ''}" ${jump} title="${esc(tip)}"><div>${fix}${prac}</div><div class="upt">${x.pts ? '+' + x.pts : '<span class="hint">+0</span>'}</div></td>`;
    }).join('');
    const a = ago(r.last);
    return `<tr class="${r.last ? '' : 'absent'}"><td class="l">${esc(r.cls)}</td><td class="l num">${esc(r.seat)}</td><td class="l nm">${esc(r.name)}</td><td class="l ${!r.last ? 'never' : a === '在線' ? 'on' : 'off'}">${!r.last ? '還沒上線' : a === '在線' ? '● 在線' : esc(a)}</td>${cells}<td class="num">${r.weak || ''}</td><td class="num"><b>${r.score || ''}</b></td></tr>`;
  }).join('') : `<tr><td colspan="${A.units.length + 5}" class="l" style="padding:20px">沒有符合條件的學生</td></tr>`;
}
$('#rTb').addEventListener('click', e => {
  const j = e.target.closest('[data-jump]');
  if (j) { const [uid, em] = j.dataset.jump.split('|'); $('#rUnit').value = uid; $('#rState').value = 'all'; $('#rQ').value = em; renderRec(); $('#t-rec .tbox').scrollTop = 0; toast('只顯示這位學生；清空搜尋框可看全部'); return; }
  const c = e.target.closest('[data-cell]'); if (c) { const [em, n] = c.dataset.cell.split('|'); openCell($('#rUnit').value, em, +n); }
});

/* 單格詳細紀錄 */
function openCell(uid, email, n) {
  const p = personOf(email), u = A.unitMap[uid], q = u.questions.find(x => x.n === n);
  const P = A.prog[uid]?.get(email) || {}, s = P.q?.[n] || {}, w = !!P.wrong?.[n];
  const wk = A.stu.get(email)?.weak?.[`${uid}_${n}`];
  $('#cellT').textContent = `${p.cls} 班 ${p.seat} 號 ${p.name}・${u.title} 第 ${n} 題`;
  const log = (s.log || []).slice().sort((a, b) => a.t - b.t);
  $('#cellB').innerHTML = `
    <table><tbody>
     <tr><td class="l">勾錯</td><td class="l">${w ? '是' : '否'}</td></tr>
     <tr><td class="l">狀態</td><td class="l">${s.done ? '已訂正 ' + fmt(s.doneAt) : w ? '待訂正' : '—'}</td></tr>
     <tr><td class="l">看過詳解</td><td class="l">${s.opened ? '是' : '否'}</td></tr>
     <tr><td class="l">錯誤原因</td><td class="l">${s.reason ? esc(REASONS[s.reason]) + (s.reason === 'other' ? '：' + esc(s.other || '') : '') : '—'}</td></tr>
     <tr><td class="l">第一次練習</td><td class="l">${({ ok: '答對', wrong: '答錯', peek: '沒作答就看解答' })[s.first] || '—'}</td></tr>
     <tr><td class="l">練習結果</td><td class="l">${s.passed ? VNAME[s.passedV ?? 0] + ' 自己答對' : s.failed ? '<b style="color:var(--red)">三題都看了解答（練習未通過）</b>' : '進行中'}</td></tr>
     <tr><td class="l">觀念待加強</td><td class="l">${wk ? (wk.status === 'active' ? '在區內' : '已熟悉 ' + fmt(wk.masteredAt)) : '—'}</td></tr>
    </tbody></table>
    <div><b>作答紀錄</b>${log.length ? `<div class="scroll"><table><thead><tr><th class="l">時間</th><th class="l">題目</th><th class="l">作答</th><th class="l">結果</th><th class="l">在哪裡</th></tr></thead><tbody>${log.map(x => `<tr><td class="l">${fmt(x.t)}</td><td class="l">${VNAME[x.v] || ''}</td><td class="l">${x.k === 'p' ? '—' : esc(x.a)}</td><td class="l">${x.k === 'p' ? '看解答' : x.ok ? '<span class="on">對</span>' : '<span style="color:var(--red)">錯</span>'}</td><td class="l">${x.c === 'weak' ? '待加強區' : '訂正'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hint">沒有作答紀錄</p>'}</div>
    <div class="row">
     <button class="b ghost sm" type="button" id="cReset">重設這題（保留勾錯，學生要重新訂正）</button>
     <button class="b ghost sm" type="button" id="cUnwrong">取消勾錯並重設</button>
     ${wk && wk.status === 'active' ? '<button class="b ghost sm" type="button" id="cUnweak">移出觀念待加強</button>' : ''}
     <button class="b ghost sm red" type="button" id="cDelAll" style="color:var(--red);border-color:var(--red)">刪除此學生在本單元的所有紀錄</button>
    </div>`;
  const ref = F.doc(F.db, 'progress', uid, 'students', email);
  const wkDel = { [`weak.${uid}_${n}`]: F.deleteField() };
  $('#cReset').onclick = async () => { if (!(await ask({ title: '重設這題？', html: '<p>這題的練習、錯誤原因、訂正狀態都會清除，學生需要重新訂正。觀念待加強紀錄也會移除。</p>', ok: '重設' }))) return; await F.updateDoc(ref, { [`q.${n}`]: F.deleteField() }); if (wk) await F.updateDoc(F.doc(F.db, 'students', email), wkDel); $('#cellDlg').close(); toast('已重設'); };
  $('#cUnwrong').onclick = async () => { if (!(await ask({ title: '取消勾錯並重設？', ok: '確定' }))) return; await F.updateDoc(ref, { [`q.${n}`]: F.deleteField(), [`wrong.${n}`]: F.deleteField() }); if (wk) await F.updateDoc(F.doc(F.db, 'students', email), wkDel); $('#cellDlg').close(); toast('已取消勾錯'); };
  if ($('#cUnweak')) $('#cUnweak').onclick = async () => { await F.updateDoc(F.doc(F.db, 'students', email), wkDel); $('#cellDlg').close(); toast('已移出待加強'); };
  $('#cDelAll').onclick = async () => { if (!(await ask({ title: '刪除這位學生在本單元的所有紀錄？', danger: true, ok: '刪除', html: '<p>無法復原。</p>' }))) return; await F.deleteDoc(ref); await clearWeakFor(email, uid); $('#cellDlg').close(); toast('已刪除'); };
  $('#cellDlg').showModal();
}
async function clearWeakFor(email, uid) {
  const wk = A.stu.get(email)?.weak || {}, upd = {};
  Object.keys(wk).filter(k => wk[k]?.unit === uid).forEach(k => upd['weak.' + k] = F.deleteField());
  if (Object.keys(upd).length) await F.updateDoc(F.doc(F.db, 'students', email), upd);
}

$('#csv').onclick = () => {
  const uid = $('#rUnit').value; let rows;
  if (uid) {
    const u = A.unitMap[uid];
    rows = [['班級', '座號', '姓名', '信箱', '最後上線', ...u.questions.map(q => `第${q.n}題`), '錯題數', '已訂正', '已練習', '待加強', '本單元積分']];
    VIEW.forEach(r => rows.push([r.cls, r.seat, r.name, r.email, r.P ? fmt(r.last) : '還沒打開', ...u.questions.map(q => {
      const s = r.P?.q?.[q.n], w = r.P?.wrong?.[q.n]; if (!w) return s?.passed ? '已練習' : '';
      return (s?.done ? (s.failed && !s.passed ? '已訂正(練習未過)' : '已訂正') : '待訂正') + (s?.reason ? '/' + REASONS[s.reason] : '');
    }), r.w?.length || 0, r.done || 0, r.prac || 0, r.weak || 0, r.pts || 0]));
  } else {
    rows = [['班級', '座號', '姓名', '信箱', '最後上線', ...A.units.map(u => u.title), '待加強', '總積分']];
    VIEW.forEach(r => rows.push([r.cls, r.seat, r.name, r.email, r.last ? fmt(r.last) : '還沒上線', ...A.units.map(u => r.us[u.id] ? `${r.us[u.id].d}/${r.us[u.id].w}` : ''), r.weak, r.score]));
  }
  download(`${uid || '全部單元'}訂正紀錄_${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n'), 'text/csv');
};
function download(name, text, type = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- 積分排行 ---------- */
function scoreOf(email) {
  const pub = A.units.filter(u => u.published), by = {};
  pub.forEach(u => { by[u.id] = A.prog[u.id]?.get(email); });
  return totalScore(by, pub);
}
const emailOfLb = id => { for (const [e, d] of A.stu) if (d.lb === id) return e; return null; };
function scoreRows() {
  const rows = A.lb.map(r => { const email = emailOfLb(r.id); const real = email ? scoreOf(email) : null; return { ...r, email, real, p: email ? personOf(email) : null }; });
  const onLb = new Set(rows.map(r => r.email).filter(Boolean));
  A.roster.forEach((p, email) => { if (!onLb.has(email)) { const sc = scoreOf(email); rows.push({ id: '', email, nick: A.stu.get(email)?.nick || '', cls: p.cls, score: sc, real: sc, p, off: true }); } });
  return rankRows(rows.map(r => ({ ...r, score: r.real ?? r.score })));
}
function renderScore() {
  const cls = fillCls('#sCls');
  const rows = scoreRows().filter(r => !cls || String(r.p?.cls ?? r.cls) === cls);
  const list = cls ? rankRows(rows) : rows;
  $('#sTb').innerHTML = list.length ? list.map(r => {
    const bad = !r.off && r.real != null && A.lb.find(x => x.id === r.id)?.score !== r.real;
    const st = r.off ? '<span class="hint">還沒登入新版</span>' : !r.email ? '<span class="warnt">找不到對應學生</span>' : bad ? '<span class="warnt">分數異常，待校正</span>' : '<span class="on">正常</span>';
    return `<tr><td class="num">${r.rank}</td><td class="l"><b>${r.nick ? esc(r.nick) : '<span class="hint">（未取暱稱）</span>'}</b></td><td class="l">${esc(r.p?.cls ?? r.cls)}</td><td class="l">${esc(r.p?.seat ?? '')}</td><td class="l nm">${esc(r.p?.name ?? '')}</td><td class="num"><b>${r.score}</b></td><td class="l">${st}</td>
      <td>${r.email ? `<button class="b ghost sm" type="button" data-nick="${esc(r.email)}">改暱稱</button>` : ''}</td></tr>`;
  }).join('') : '<tr><td colspan="8" class="l" style="padding:20px">還沒有資料</td></tr>';
}
/** 用作答紀錄重新計算，校正排行榜上不對的分數（老師打開後台時自動做一次） */
async function fixScores(manual) {
  const ops = [];
  A.lb.forEach(r => {
    const email = emailOfLb(r.id); if (!email) return;
    const real = scoreOf(email), p = personOf(email);
    if (r.score !== real || String(r.cls) !== String(p.cls)) ops.push(b => b.update(F.doc(F.db, 'leaderboard', r.id), { score: real, cls: String(p.cls) }));
  });
  if (ops.length) await batchRun(ops);
  if (manual || ops.length) $('#sMsg').textContent = `已校正 ${ops.length} 筆（${new Date().toLocaleTimeString('zh-TW')}）`;
}
function autoFix() {
  if (A.fixedOnce || !A.units.length || !A.loaded.has('lb') || !A.loaded.has('stu') || !A.units.every(u => A.loaded.has('p:' + u.id))) return;
  A.fixedOnce = true; fixScores(false).catch(e => console.error(e));
}
$('#sFix').onclick = () => fixScores(true);
$('#sCls').addEventListener('change', renderScore);
$('#sTb').addEventListener('click', async e => {
  const email = e.target.closest('[data-nick]')?.dataset.nick; if (!email) return;
  const p = personOf(email), cur = A.stu.get(email)?.nick || '';
  const r = await ask({ title: `修改 ${p.cls}-${p.seat} ${p.name} 的暱稱`, ok: '儲存', html: `<label>暱稱（1～12 字；留空＝清除，學生會在首頁看到要重新取）<textarea class="in" id="askReply" rows="1" maxlength="12">${esc(cur)}</textarea></label>` });
  if (!r) return;
  const nick = cleanNick(r.text);
  const lbId = A.stu.get(email)?.lb;
  await F.setDoc(F.doc(F.db, 'students', email), { nick }, { merge: true });
  if (lbId && A.lb.find(x => x.id === lbId)) await F.updateDoc(F.doc(F.db, 'leaderboard', lbId), { nick });
  toast('已更新暱稱');
});

/* ---------- 觀念待加強 ---------- */
function renderWeak() {
  const uid = $('#wUnit').value, cls = fillCls('#wCls');
  const items = [];
  A.stu.forEach((d, email) => Object.entries(d.weak || {}).forEach(([k, e]) => {
    if (!e || (uid && e.unit !== uid)) return;
    const p = personOf(email); if (cls && String(p.cls) !== cls) return;
    items.push({ ...e, key: k, p });
  }));
  const byQ = new Map();
  items.forEach(e => { const k = e.unit + '|' + e.n; const g = byQ.get(k) || { unit: e.unit, n: e.n, act: [], done: 0 }; e.status === 'active' ? g.act.push(e.p) : g.done++; byQ.set(k, g); });
  const qrows = [...byQ.values()].sort((a, b) => b.act.length - a.act.length || a.unit.localeCompare(b.unit) || a.n - b.n);
  const max = Math.max(1, ...qrows.map(g => g.act.length));
  $('#wByQ').innerHTML = qrows.length ? `<table><thead><tr><th class="l">單元</th><th>題</th><th class="l">觀念</th><th>待加強中</th><th></th><th>已熟悉</th><th class="l">還在區內的學生</th></tr></thead><tbody>${qrows.map(g => {
    const u = A.unitMap[g.unit], q = u?.questions.find(x => x.n === g.n);
    return `<tr><td class="l">${esc(u?.title || g.unit)}</td><td>${g.n}</td><td class="l">${esc(q?.tag || '')}</td><td class="num"><b>${g.act.length}</b></td><td><div class="mini"><span style="width:${g.act.length / max * 100}%"></span></div></td><td class="num">${g.done || ''}</td><td class="l w">${esc(g.act.sort(byClsSeat).map(p => `${p.cls}-${p.seat}${p.name}`).join('、'))}</td></tr>`;
  }).join('')}</tbody></table>` : '<p class="hint">目前沒有資料。</p>';
  const byS = new Map();
  items.forEach(e => { const g = byS.get(e.p.email) || { p: e.p, act: [], done: 0 }; e.status === 'active' ? g.act.push(e) : g.done++; byS.set(e.p.email, g); });
  const srows = [...byS.values()].filter(g => g.act.length).sort((a, b) => byClsSeat(a.p, b.p));
  $('#wByS').innerHTML = srows.length ? `<table><thead><tr><th class="l">班級</th><th class="l">座號</th><th class="l">姓名</th><th>待加強中</th><th>已熟悉</th><th class="l">題目</th></tr></thead><tbody>${srows.map(g => `<tr><td class="l">${esc(g.p.cls)}</td><td class="l">${esc(g.p.seat)}</td><td class="l nm">${esc(g.p.name)}</td><td class="num"><b>${g.act.length}</b></td><td class="num">${g.done || ''}</td><td class="l w">${esc(g.act.map(e => `${A.unitMap[e.unit]?.title || e.unit} 第${e.n}題`).join('、'))}</td></tr>`).join('')}</tbody></table>` : '<p class="hint">目前沒有學生有待加強的題目。</p>';
}

/* ---------- 回報信箱 ---------- */
async function loadKeys(uid, force) {
  if (A.keys[uid] && !force) return A.keys[uid];
  const d = await F.getDoc(F.doc(F.db, 'units', uid, 'keys', 'acc'));
  return (A.keys[uid] = d.exists() ? (d.data().acc || {}) : {});
}
const accOf = (keys, n, v) => keys?.[n]?.[v] || keys?.[String(n)]?.[String(v)] || [];
function curContent(r, keys) {
  const u = A.unitMap[r.unit], q = u?.questions.find(x => x.n === r.n); if (!q) return '<span class="hint">（這題已不存在）</span>';
  const p = r.v != null ? q.ps[r.v] : null;
  switch (r.part) {
    case 'ans': return `<b>目前答案：</b>${q.ans}`;
    case 'sol': return `<b>目前詳解：</b>${q.sol}`;
    case 'link': return `<b>目前講義對應：</b>${(q.links || []).map(linkOf).map(l => `P.${esc(l.p)} ${esc(l.t)}`).join('；')}`;
    case 'pans': return p ? `<b>${VNAME[r.v]}題目：</b>${p.stem}<br><b>顯示答案：</b>${p.show}　<b>可接受寫法：</b><code>${esc(accOf(keys, r.n, r.v).join('　｜　'))}</code>` : '';
    case 'psol': return p ? `<b>${VNAME[r.v]}題目：</b>${p.stem}<br><b>解答：</b>${p.sol}` : '';
    default: return `<b>題目：</b>${q.stem}<br><b>答案：</b>${q.ans}`;
  }
}
async function renderRep() {
  const open = A.reports.filter(r => r.status === 'open'), done = A.reports.filter(r => r.status !== 'open');
  const groups = new Map();
  open.forEach(r => { const k = [r.unit, r.n, r.part, r.v ?? ''].join('|'); (groups.get(k) || groups.set(k, []).get(k)).push(r); });
  const units = [...new Set(open.map(r => r.unit))];
  const keys = {}; for (const u of units) { try { keys[u] = await loadKeys(u); } catch (e) { keys[u] = {}; } }
  $('#repOpen').innerHTML = groups.size ? [...groups.entries()].map(([k, rs]) => {
    const r = rs[0], u = A.unitMap[r.unit];
    return `<div class="rgroup"><h3>${esc(u?.title || r.unit)} 第 ${r.n} 題・${esc(PARTS[r.part])}${r.v != null ? '・' + VNAME[r.v] : ''} <span class="badge">${rs.length}</span></h3>
      <div class="cur">${curContent(r, keys[r.unit])}</div>
      <ul>${rs.sort((a, b) => ms(a.createdAt) - ms(b.createdAt)).map(x => `<li><b>${esc(x.cls)}-${esc(x.seat)} ${esc(x.name)}</b>：${esc(x.text)} <span class="hint">${fmt(x.createdAt)}</span></li>`).join('')}</ul>
      <div class="row"><button class="b ghost sm" type="button" data-redit="${esc(k)}">編輯這題</button><button class="b ok sm" type="button" data-rfix="${esc(k)}">確認有誤・已修正</button><button class="b ghost sm" type="button" data-rno="${esc(k)}">不是錯誤</button></div></div>`;
  }).join('') : '<p class="okbox">目前沒有待處理的回報。</p>';
  $('#repDoneN').textContent = done.length;
  $('#repDone').innerHTML = done.length ? `<div class="row"><button class="b ghost sm" type="button" id="repClear">清除所有已處理的回報</button></div><div class="scroll"><table><thead><tr><th class="l">時間</th><th class="l">學生</th><th class="l">題目</th><th class="l">回報內容</th><th class="l">處理</th><th class="l">回覆</th></tr></thead><tbody>${done.sort((a, b) => ms(b.handledAt) - ms(a.handledAt)).map(r => `<tr><td class="l">${fmt(r.handledAt)}</td><td class="l">${esc(r.cls)}-${esc(r.seat)} ${esc(r.name)}</td><td class="l">${esc(A.unitMap[r.unit]?.title || r.unit)} 第${r.n}題・${esc(PARTS[r.part])}${r.v != null ? '・' + VNAME[r.v] : ''}</td><td class="l w">${esc(r.text)}</td><td class="l">${r.status === 'fixed' ? '<span class="on">已修正</span>' : '不是錯誤'}</td><td class="l w">${esc(r.reply)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hint">沒有</p>';
  if ($('#repClear')) $('#repClear').onclick = async () => {
    if (!(await ask({ title: `清除 ${done.length} 筆已處理的回報？`, html: '<p>學生的「我的回報」裡也會一起消失。</p>', ok: '清除', danger: true }))) return;
    await batchRun(done.map(r => b => b.delete(F.doc(F.db, 'reports', r.id)))); toast('已清除');
  };
  typeset($('#repOpen'));
}
$('#t-rep').addEventListener('click', async e => {
  const t = e.target.closest('[data-redit],[data-rfix],[data-rno]'); if (!t) return;
  const k = t.dataset.redit || t.dataset.rfix || t.dataset.rno;
  const rs = A.reports.filter(r => r.status === 'open' && [r.unit, r.n, r.part, r.v ?? ''].join('|') === k); if (!rs.length) return;
  const r = rs[0];
  if (t.dataset.redit) return openEditor(r.unit, r.n);
  const fix = !!t.dataset.rfix;
  const res = await ask({
    title: fix ? '確認有誤・已修正' : '不是錯誤', ok: '送出回覆',
    html: `<p class="hint" style="margin:0">${fix ? '請先用「編輯這題」改好內容並存檔，再按這裡。' : '寫一句說明，學生會在「我的回報」看到。'}</p>
      <label>給學生的回覆<textarea class="in" id="askReply" rows="3" maxlength="300">${fix ? '謝謝你的回報！老師已經修正了。' : ''}</textarea></label>`,
    checkbox: fix ? `用目前的答案重新批改「${A.unitMap[r.unit]?.title || r.unit}」所有學生的練習紀錄（建議勾選）` : ''
  });
  if (!res) return;
  const reply = (res.text || '').trim();
  if (!fix && !reply) return toast('請寫一句回覆');
  await batchRun(rs.map(x => b => b.update(F.doc(F.db, 'reports', x.id), { status: fix ? 'fixed' : 'rejected', reply, handledAt: F.serverTimestamp() })));
  toast(fix ? '已標記為已修正' : '已回覆學生');
  if (fix && res.checked) await regrade(r.unit);
});

/* 用明碼答案重新批改某單元所有學生的練習紀錄 */
async function regrade(uid) {
  const u = A.unitMap[uid]; const keys = await loadKeys(uid, true);
  let changedP = 0, freed = 0; const ops = [];
  (A.prog[uid] || new Map()).forEach((P, email) => {
    const upd = {}; const wk = A.stu.get(email)?.weak || {}; const wupd = {};
    Object.entries(P.q || {}).forEach(([n, s]) => {
      const q = u.questions.find(x => x.n === +n); if (!q || !s.log?.length) return;
      const log = s.log.map(x => x.k === 'a' ? { ...x, ok: checkPlain(x.a, accOf(keys, n, x.v), q.ps[x.v]?.type) } : x);
      const fixLog = log.filter(x => x.c !== 'weak').sort((a, b) => a.t - b.t);
      const first = fixLog.length ? (fixLog[0].k === 'p' ? 'peek' : fixLog[0].ok ? 'ok' : 'wrong') : (s.first || null);
      const okE = fixLog.find(x => x.k === 'a' && x.ok);
      const passed = !!okE, passedV = okE ? okE.v : null, failed = !passed && (s.peeks || []).includes(2);
      const same = JSON.stringify(log) === JSON.stringify(s.log) && first === (s.first || null) && passed === !!s.passed && failed === !!s.failed;
      if (!same) Object.assign(upd, { [`q.${n}.log`]: log, [`q.${n}.first`]: first, [`q.${n}.passed`]: passed, [`q.${n}.passedV`]: passedV, [`q.${n}.failed`]: failed });
      const key = `${uid}_${n}`;
      if (wk[key]?.status === 'active' && first === 'ok') { wupd['weak.' + key] = F.deleteField(); freed++; }
    });
    if (Object.keys(upd).length) { changedP++; ops.push(b => b.update(F.doc(F.db, 'progress', uid, 'students', email), upd)); }
    if (Object.keys(wupd).length) ops.push(b => b.update(F.doc(F.db, 'students', email), wupd));
  });
  await batchRun(ops);
  toast(`重新批改完成：${changedP} 位學生的紀錄有變動，${freed} 題移出觀念待加強`, 4500);
}
async function batchRun(ops) {
  for (let i = 0; i < ops.length; i += 400) { const b = F.writeBatch(F.db); ops.slice(i, i + 400).forEach(f => f(b)); await b.commit(); }
}

/* ---------- 單元管理 ---------- */
function unitRecBytes(uid) {
  let b = 0; (A.prog[uid] || new Map()).forEach(P => b += size(P));
  A.stu.forEach(d => Object.values(d.weak || {}).forEach(e => { if (e.unit === uid) b += size(e); }));
  return b;
}
function renderUnits() {
  let total = 0; const rows = A.units.map(u => { const c = u.bytes || size(u), r = unitRecBytes(u.id); total += c + r; return { u, c, r }; });
  let other = 0; A.roster.forEach(r => other += size(r)); A.reports.forEach(r => other += size(r)); total += other;
  $('#cap').innerHTML = `<div class="capbar"><span style="width:${Math.max(0.5, total / GiB * 100)}%"></span></div>
    <div>估計已使用 <b>${human(total)}</b> / 1 GiB（${(total / GiB * 100).toFixed(2)}%）<span class="hint">。名單與回報 ${human(other)}。精確數字請看 Firebase 主控台 Firestore →「Usage」。</span></div>`;
  $('#uTb').innerHTML = rows.length ? rows.map(({ u, c, r }, i) => `<tr>
    <td><button class="b ghost sm" type="button" data-up="${esc(u.id)}" ${i ? '' : 'disabled'} aria-label="上移">↑</button> <button class="b ghost sm" type="button" data-down="${esc(u.id)}" ${i < rows.length - 1 ? '' : 'disabled'} aria-label="下移">↓</button></td>
    <td class="l"><code>${esc(u.id)}</code></td><td class="l"><b>${esc(u.title)}</b><br><span class="hint">${esc(u.unit || '')}</span></td>
    <td class="num">${u.questions.length}</td><td class="num">${(u.pages || []).length}</td>
    <td><button class="b sm ${u.published ? 'ok' : 'ghost'}" type="button" data-pub="${esc(u.id)}">${u.published ? '上架中' : '下架中'}</button></td>
    <td class="num">${human(c)}</td><td class="num">${(A.prog[u.id] || new Map()).size} 人<br><span class="hint">${human(r)}</span></td>
    <td><div class="acts"><button class="b sm" type="button" data-edit="${esc(u.id)}">編輯</button><button class="b ghost sm" type="button" data-pv="${esc(u.id)}">預覽</button><button class="b ghost sm" type="button" data-bk="${esc(u.id)}">備份</button><button class="b ghost sm" type="button" data-clr="${esc(u.id)}">清除紀錄</button><button class="b ghost sm" type="button" data-del="${esc(u.id)}" style="color:var(--red);border-color:var(--red)">刪除</button></div></td></tr>`).join('')
    : '<tr><td colspan="9" class="l" style="padding:20px">還沒有單元。用上面的「新增或更新單元」匯入第一份。</td></tr>';
}
$('#uTb').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
  if (d.up || d.down) {
    const id = d.up || d.down, i = A.units.findIndex(u => u.id === id), j = d.up ? i - 1 : i + 1;
    const list = A.units.slice(); [list[i], list[j]] = [list[j], list[i]];
    await batchRun(list.map((u, k) => b => b.update(F.doc(F.db, 'units', u.id), { order: k })));
  }
  if (d.pub) { const u = A.unitMap[d.pub]; await F.updateDoc(F.doc(F.db, 'units', u.id), { published: !u.published }); toast(u.published ? '已下架' : '已上架，學生重新整理就看得到'); }
  if (d.edit) openEditor(d.edit);
  if (d.pv) preview(d.pv);
  if (d.bk) backup(d.bk);
  if (d.clr) {
    const u = A.unitMap[d.clr];
    if (!(await ask({ title: `清除「${u.title}」的學生紀錄？`, danger: true, ok: '清除紀錄', typeToConfirm: u.id, html: '<p>會刪除所有學生在這個單元的勾錯、訂正、練習紀錄、觀念待加強與回報。單元內容保留。<b>建議先按「備份」。</b></p>' }))) return;
    await clearRecords(u.id); toast('已清除紀錄');
  }
  if (d.del) {
    const u = A.unitMap[d.del];
    const r = await ask({ title: `刪除單元「${u.title}」？`, danger: true, ok: '刪除', typeToConfirm: u.id, checkbox: '一併刪除所有學生在這個單元的紀錄（不勾則保留，之後重新匯入同代號單元會接回去）', html: '<p>會刪除題目、詳解、講義圖片。<b>建議先按「備份」。</b></p>' });
    if (!r) return;
    const pages = await F.getDocs(F.collection(F.db, 'units', u.id, 'pages'));
    await batchRun([...pages.docs.map(p => b => b.delete(p.ref)), b => b.delete(F.doc(F.db, 'units', u.id, 'keys', 'acc')), b => b.delete(F.doc(F.db, 'units', u.id))]);
    if (r.checked) await clearRecords(u.id);
    progSubs[u.id]?.(); delete progSubs[u.id];
    toast('已刪除單元');
  }
});
async function clearRecords(uid) {
  const ops = [];
  (A.prog[uid] || new Map()).forEach((_, email) => ops.push(b => b.delete(F.doc(F.db, 'progress', uid, 'students', email))));
  A.stu.forEach((d, email) => {
    const upd = {}; Object.entries(d.weak || {}).forEach(([k, e]) => { if (e?.unit === uid) upd['weak.' + k] = F.deleteField(); });
    if (Object.keys(upd).length) ops.push(b => b.update(F.doc(F.db, 'students', email), upd));
  });
  A.reports.filter(r => r.unit === uid).forEach(r => ops.push(b => b.delete(F.doc(F.db, 'reports', r.id))));
  await batchRun(ops);
}

/* 備份與還原（Timestamp 轉成 {__ts}） */
const enc = v => v && typeof v.toMillis === 'function' ? { __ts: v.toMillis() } : Array.isArray(v) ? v.map(enc) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) : v;
const dec = v => v && typeof v === 'object' && '__ts' in v ? F.Timestamp.fromMillis(v.__ts) : Array.isArray(v) ? v.map(dec) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)])) : v;
async function backup(uid) {
  toast('正在準備備份…');
  const u = A.unitMap[uid], keys = await loadKeys(uid, true);
  const pages = {}; (await F.getDocs(F.collection(F.db, 'units', uid, 'pages'))).docs.forEach(d => pages[d.id] = d.data().data);
  const progress = {}; (A.prog[uid] || new Map()).forEach((P, e) => progress[e] = P);
  const weak = {}; A.stu.forEach((d, e) => Object.entries(d.weak || {}).forEach(([k, w]) => { if (w?.unit === uid) (weak[e] = weak[e] || {})[k] = w; }));
  const reports = A.reports.filter(r => r.unit === uid);
  download(`backup-${uid}-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(enc({ format: 'math-fix-backup-v1', unit: u, keys, pages, progress, weak, reports })));
}

/* ---------- 匯入 ---------- */
let IMP = null;
$('#impJson').addEventListener('change', readImport);
$('#impImgs').addEventListener('change', readImport);
async function readImport() {
  IMP = null; $('#impGo').disabled = true; const info = $('#impInfo');
  const f = $('#impJson').files[0], imgs = [...$('#impImgs').files];
  const pageNo = file => { const m = file.name.match(/(\d+)(?!.*\d)/); return m ? +m[1] : null; };
  const pics = imgs.map(file => ({ file, p: pageNo(file) }));
  const badPics = pics.filter(x => !x.p);
  if (!f) { info.innerHTML = imgs.length ? '<p class="warnbox">請同時選擇單元檔（.json）。只想替換講義圖片，請按單元的「編輯」。</p>' : ''; return; }
  let data; try { data = JSON.parse(await f.text()); } catch (e) { info.innerHTML = '<p class="errbox">這不是有效的 JSON 檔。</p>'; return; }
  if (data.format === 'math-fix-backup-v1') {
    const u = data.unit;
    IMP = { kind: 'backup', data };
    info.innerHTML = `<p class="okbox">備份檔：${esc(u.title)}（代號 ${esc(u.id)}）・${u.questions.length} 題・講義 ${Object.keys(data.pages || {}).length} 頁・學生紀錄 ${Object.keys(data.progress || {}).length} 人・回報 ${(data.reports || []).length} 筆</p>
      ${A.unitMap[u.id] ? `<p class="warnbox">已經有代號 ${esc(u.id)} 的單元，還原會覆蓋它的內容與講義；學生紀錄會合併。</p>` : ''}`;
    $('#impGo').textContent = '還原備份'; $('#impGo').disabled = false; return;
  }
  const errs = validateQuiz(data);
  if (errs.length) { info.innerHTML = `<div class="errbox">單元檔有問題：<ul>${errs.slice(0, 8).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`; return; }
  IMP = { kind: 'quiz', data, pics: pics.filter(x => x.p) };
  const exists = A.unitMap[data.id];
  info.innerHTML = `<p class="okbox">${esc(data.title)}（代號 ${esc(data.id)}）・${data.questions.length} 題・每題練習 ${data.questions.map(q => q.ps.length).join('/')} 題・講義圖片 ${IMP.pics.length} 張（頁碼 ${IMP.pics.map(x => x.p).sort((a, b) => a - b).join(', ') || '無'}）</p>
    ${badPics.length ? `<p class="warnbox">這些圖片檔名沒有頁碼，會略過：${esc(badPics.map(x => x.file.name).join('、'))}</p>` : ''}
    ${exists ? `<p class="warnbox">已經有代號 ${esc(data.id)} 的單元，匯入會更新題目內容${IMP.pics.length ? '與這些頁的講義' : ''}，上架狀態與學生紀錄保留。</p>` : '<p class="hint">新單元會先設為「下架」，請先預覽，確認無誤再上架。</p>'}
    ${data.questions.some(q => q.ps.length < 3) ? '<p class="warnbox">有題目的練習少於 3 題，學生看解答換題的次數會變少。</p>' : ''}`;
  $('#impGo').textContent = exists ? '更新單元' : '匯入單元'; $('#impGo').disabled = false;
}
function validateQuiz(d) {
  const e = [];
  if (!d || typeof d !== 'object') return ['檔案內容不是單元格式'];
  if (!ID_RE.test(d.id || '')) e.push('id（單元代號）只能用英數字和 -，例如 3-2');
  if (!d.title) e.push('缺少 title（標題）');
  if (!Array.isArray(d.questions) || !d.questions.length) e.push('沒有題目（questions）');
  (d.questions || []).forEach((q, i) => {
    if (!Number.isInteger(q.n)) e.push(`第 ${i + 1} 題缺少題號 n`);
    if (!q.stem) e.push(`第 ${q.n} 題缺少題目 stem`);
    if (!Array.isArray(q.ps) || !q.ps.length) e.push(`第 ${q.n} 題沒有練習題 ps`);
    (q.ps || []).forEach((p, j) => { if (!p.stem || !Array.isArray(p.acc) || !p.acc.length) e.push(`第 ${q.n} 題的${VNAME[j] || '練習'}缺少題目或可接受答案 acc`); });
  });
  return e;
}
$('#impGo').onclick = async () => {
  if (!IMP) return; $('#impGo').disabled = true; const prog = t => $('#impProg').textContent = t;
  try {
    if (IMP.kind === 'quiz') {
      const d = IMP.data, exists = A.unitMap[d.id];
      for (let i = 0; i < IMP.pics.length; i++) { prog(`壓縮並上傳講義 ${i + 1}/${IMP.pics.length}…`); await putPage(d.id, IMP.pics[i].p, IMP.pics[i].file); }
      prog('儲存題目…');
      const pages = [...new Set([...(exists?.pages || []), ...IMP.pics.map(x => x.p)])].sort((a, b) => a - b);
      await saveUnit(d, { published: exists ? !!exists.published : false, order: exists ? exists.order ?? 0 : A.units.length, pages });
      prog(''); toast(exists ? '已更新單元' : '已匯入（目前是下架狀態）');
      if (exists) { const r = await ask({ title: '要重新批改嗎？', html: '<p>如果這次更新改了練習題答案，建議用新答案重新批改所有學生的練習紀錄。</p>', ok: '重新批改' }); if (r) await regrade(d.id); }
    } else {
      const { unit, keys, pages, progress, weak, reports } = IMP.data;
      const ents = Object.entries(pages || {});
      for (let i = 0; i < ents.length; i++) { prog(`還原講義 ${i + 1}/${ents.length}…`); await F.setDoc(F.doc(F.db, 'units', unit.id, 'pages', ents[i][0]), { data: ents[i][1], bytes: ents[i][1].length }); }
      prog('還原題目與紀錄…');
      const ops = [b => b.set(F.doc(F.db, 'units', unit.id), dec(unit)), b => b.set(F.doc(F.db, 'units', unit.id, 'keys', 'acc'), { acc: keys || {} })];
      Object.entries(progress || {}).forEach(([e, P]) => ops.push(b => b.set(F.doc(F.db, 'progress', unit.id, 'students', e), dec(P), { merge: true })));
      Object.entries(weak || {}).forEach(([e, w]) => ops.push(b => b.set(F.doc(F.db, 'students', e), { email: e, weak: dec(w) }, { merge: true })));
      (reports || []).forEach(r => { const { id, ...x } = r; ops.push(b => b.set(F.doc(F.db, 'reports', id), dec(x))); });
      await batchRun(ops); delete A.keys[unit.id];
      prog(''); toast('已還原備份');
    }
    $('#impJson').value = ''; $('#impImgs').value = ''; $('#impInfo').innerHTML = ''; IMP = null;
  } catch (e) { console.error(e); prog('失敗：' + (e.code || e.message)); $('#impGo').disabled = false; }
};
/** 存單元：題目內容（答案雜湊）＋明碼答案（只有老師能讀） */
async function saveUnit(d, extra) {
  const acc = {}, questions = [];
  for (const q of d.questions) {
    acc[q.n] = {};
    const ps = [];
    for (let j = 0; j < q.ps.length; j++) {
      const p = q.ps[j]; const a = (p.acc || []).map(String).map(x => x.trim()).filter(Boolean);
      acc[q.n][j] = a;
      ps.push({ stem: p.stem || '', type: p.type || '', h: await hashAcc(d.id, a, p.type), show: p.show || '', sol: p.sol || '', hint: p.hint || '' });
    }
    questions.push({ n: q.n, pts: q.pts ?? '', tag: q.tag || '', stem: q.stem || '', ans: q.ans || '', sol: q.sol || '', pit: q.pit || '', links: (q.links || []).map(linkOf), ps });
  }
  questions.sort((a, b) => a.n - b.n);
  const unit = { id: d.id, grade: d.grade || '', unit: d.unit || '', title: d.title, total: d.total ?? '', footer: d.footer || '', questions, updatedAt: F.serverTimestamp(), ...extra };
  const pageBytes = await pagesBytes(d.id);
  unit.bytes = size({ ...unit, updatedAt: 0 }) + size(acc) + pageBytes;
  await F.setDoc(F.doc(F.db, 'units', d.id, 'keys', 'acc'), { acc });
  await F.setDoc(F.doc(F.db, 'units', d.id), unit);
  A.keys[d.id] = acc;
}
async function pagesBytes(uid) {
  try { let b = 0; (await F.getDocs(F.collection(F.db, 'units', uid, 'pages'))).docs.forEach(x => b += x.data().bytes || (x.data().data || '').length); return b; } catch (e) { return 0; }
}
/** 講義圖片：縮到寬 1400px、JPEG，確保單張 < 約 700KB（Firestore 單筆上限 1 MiB） */
async function compress(file) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  let w = Math.min(1400, img.naturalWidth), q = 0.72, out = '';
  for (let k = 0; k < 8; k++) {
    const c = document.createElement('canvas'); c.width = w; c.height = Math.round(img.naturalHeight * w / img.naturalWidth);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    out = c.toDataURL('image/jpeg', q);
    if (out.length < 900000) break;
    q = Math.max(0.4, q - 0.1); if (q === 0.4) w = Math.round(w * 0.85);
  }
  URL.revokeObjectURL(img.src);
  return out;
}
async function putPage(uid, p, file) {
  const data = await compress(file);
  await F.setDoc(F.doc(F.db, 'units', uid, 'pages', String(p)), { data, bytes: data.length });
}

/* ---------- 預覽（學生看到的內容＋所有練習與答案） ---------- */
async function preview(uid) {
  const u = A.unitMap[uid], keys = await loadKeys(uid);
  $('#pvT').textContent = `預覽：${u.title}（${u.published ? '上架中' : '下架中'}）`;
  $('#pvB').innerHTML = u.questions.map(q => `<article data-unit="${esc(uid)}"><div class="qh"><span class="qn">${q.n}</span><span class="tag">${esc(q.tag)}</span><span class="pts">${esc(q.pts)} 分</span></div>
    ${questionBody(q, { solOpen: true })}
    ${q.ps.map((p, j) => `<div class="practice"><div class="ph">${VNAME[j]}</div><div class="stem">${p.stem}</div><div class="prevsol"><b>顯示答案：</b>${p.show}<br><b>可接受寫法：</b><code>${esc(accOf(keys, q.n, j).join('　｜　'))}</code>${p.hint ? `<br><b>提示：</b>${esc(p.hint)}` : ''}<br><b>解答：</b>${p.sol}</div></div>`).join('')}</article>`).join('');
  $('#pvDlg').showModal(); typeset($('#pvB'));
}
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-p]'); if (!t || !t.closest('#pvB')) return;
  const uid = t.closest('article').dataset.unit, p = t.dataset.p;
  $('#dt').textContent = `講義 P.${p}｜${t.dataset.t}`; $('#di').removeAttribute('src'); $('#di').alt = '載入中…'; $('#dlg').showModal();
  const d = await F.getDoc(F.doc(F.db, 'units', uid, 'pages', String(p)));
  if (d.exists()) $('#di').src = d.data().data; else $('#di').alt = '還沒上傳這一頁';
});

/* ---------- 單元編輯器 ---------- */
let ED = null;
async function openEditor(uid, focusN) {
  const u = A.unitMap[uid]; if (!u) return;
  const keys = await loadKeys(uid, true);
  ED = { uid, d: JSON.parse(JSON.stringify({ ...u, updatedAt: null })), dirty: false, accChanged: false };
  ED.d.questions.forEach(q => q.ps.forEach((p, j) => { p.acc = accOf(keys, q.n, j).slice(); delete p.h; }));
  ED.d.questions.forEach(q => { q.links = (q.links || []).map(linkOf); });
  $('#editT').textContent = `編輯：${u.title}`;
  renderEditor(focusN);
  $('#regradeChk').checked = false; $('#editMsg').textContent = '';
  $('#editDlg').showModal();
  if (focusN) setTimeout(() => $(`#eq${focusN}`)?.scrollIntoView(), 50);
}
const tx = (label, k, v, rows = 2, attrs = '') => `<label class="ef">${label}<textarea class="in" rows="${rows}" data-k="${k}" ${attrs}>${esc(v ?? '')}</textarea></label>`;
const ip = (label, k, v, attrs = '') => `<label class="ef">${label}<input class="in" data-k="${k}" value="${esc(v ?? '')}" ${attrs}></label>`;
function renderEditor(openN) {
  const d = ED.d;
  $('#editB').innerHTML = `
    <div class="grid2">${ip('單元代號（不能改）', 'id', d.id, 'disabled')}${ip('標題（例如 3-2 小考）', 'title', d.title)}${ip('單元名稱', 'unit', d.unit)}${ip('年級', 'grade', d.grade)}${ip('滿分', 'total', d.total)}</div>
    ${ip('頁尾說明', 'footer', d.footer)}
    <details class="eq" open><summary>講義頁面（${(d.pages || []).length} 頁）</summary>
      <p class="hint">替換、刪除、新增頁面會<b>立即生效</b>，不用按存檔。</p>
      <div class="pages" id="edPages">${(d.pages || []).map(p => `<div class="pg" data-pg="${p}"><img alt="第 ${p} 頁" data-lazy="${p}"><div>P.${p}</div><div class="acts"><label class="b ghost sm" style="cursor:pointer">替換<input type="file" accept="image/*" data-rep-pg="${p}" hidden></label><button class="b ghost sm" type="button" data-del-pg="${p}">刪除</button></div></div>`).join('')}</div>
      <div class="row"><label class="b ghost sm" style="cursor:pointer">新增頁面（檔名含頁碼）<input type="file" accept="image/*" multiple id="edAddPg" hidden></label></div>
    </details>
    ${d.questions.map((q, i) => qEditor(q, i, openN)).join('')}
    <div class="row"><button class="b ghost" type="button" id="edAddQ">＋ 新增一題</button></div>`;
  loadThumbs();
}
function qEditor(q, i, openN) {
  return `<details class="eq" id="eq${q.n}" data-qi="${i}" ${openN === q.n ? 'open' : ''}><summary>第 ${q.n} 題・${esc(q.tag || '')}</summary>
    <div class="ecols"><div>
      <div class="grid2">${ip('題號', `q.${i}.n`, q.n, 'type="number" min="1"')}${ip('配分', `q.${i}.pts`, q.pts)}${ip('觀念標籤', `q.${i}.tag`, q.tag)}</div>
      ${tx('題目（可用 \\( \\) 寫數學式、HTML）', `q.${i}.stem`, q.stem, 4)}
      ${tx('答案', `q.${i}.ans`, q.ans, 1)}
      ${tx('詳解', `q.${i}.sol`, q.sol, 6)}
      ${tx('易錯提醒', `q.${i}.pit`, q.pit, 1)}
      ${tx('講義對應（每行一個：頁碼|說明）', `q.${i}.links`, (q.links || []).map(l => `${l.p}|${l.t}`).join('\n'), 3)}
      ${q.ps.map((p, j) => `<div class="prac"><h5>${VNAME[j] || '練習 ' + (j + 1)}</h5>
        ${tx('題目', `p.${i}.${j}.stem`, p.stem, 3)}
        ${tx('可接受的答案（每行一種寫法；選擇題寫字母，例如 bce）', `p.${i}.${j}.acc`, (p.acc || []).join('\n'), 2)}
        <label class="hint"><input type="checkbox" data-k="p.${i}.${j}.type" ${p.type === 'mc' ? 'checked' : ''}> 選擇題（只比對 A～E 字母）</label>
        ${tx('顯示給學生的答案', `p.${i}.${j}.show`, p.show, 1)}${tx('解答', `p.${i}.${j}.sol`, p.sol, 3)}${ip('作答提示（可空白）', `p.${i}.${j}.hint`, p.hint)}</div>`).join('')}
      <div class="row"><button class="b ghost sm" type="button" data-del-q="${i}" style="color:var(--red);border-color:var(--red)">刪除這一題</button></div>
    </div><div><div class="pv"><div class="ptitle">學生看到的樣子（輸入後自動更新）</div><div id="pv${i}"></div></div></div></div></details>`;
}
function previewQ(i) {
  const q = ED.d.questions[i], el = $('#pv' + i); if (!el) return;
  el.innerHTML = `<div class="qh"><span class="qn">${esc(q.n)}</span><span class="tag">${esc(q.tag)}</span></div>${questionBody(q, { solOpen: true })}${q.ps.map((p, j) => `<div class="practice"><div class="ph">${VNAME[j]}</div><div class="stem">${p.stem}</div><div class="prevsol"><b>答案：</b>${p.show}<br>${p.sol}</div></div>`).join('')}`;
  typeset(el);
}
$('#editB').addEventListener('toggle', e => { const d = e.target; if (d.matches?.('details.eq[data-qi]') && d.open) previewQ(+d.dataset.qi); }, true);
let pvT;
$('#editB').addEventListener('input', e => {
  const k = e.target.dataset.k; if (!k) return;
  const v = e.target.type === 'checkbox' ? (e.target.checked ? 'mc' : '') : e.target.value;
  const d = ED.d, seg = k.split('.');
  if (seg[0] === 'q') {
    const q = d.questions[+seg[1]], f = seg[2];
    if (f === 'links') q.links = v.split('\n').map(l => l.split('|')).filter(x => x[0].trim()).map(([p, ...t]) => ({ p: +p.trim(), t: t.join('|').trim() }));
    else if (f === 'n') q.n = parseInt(v, 10) || q.n; else q[f] = v;
    clearTimeout(pvT); pvT = setTimeout(() => previewQ(+seg[1]), 700);
  } else if (seg[0] === 'p') {
    const p = d.questions[+seg[1]].ps[+seg[2]], f = seg[3];
    if (f === 'acc') { p.acc = v.split('\n').map(x => x.trim()).filter(Boolean); ED.accChanged = true; $('#regradeChk').checked = true; }
    else if (f === 'type') { p.type = v; ED.accChanged = true; $('#regradeChk').checked = true; }
    else p[f] = v;
    clearTimeout(pvT); pvT = setTimeout(() => previewQ(+seg[1]), 700);
  } else d[k] = v;
  ED.dirty = true; $('#editMsg').textContent = '有尚未存檔的修改';
});
$('#editB').addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.repPg || t.id === 'edAddPg') {
    const files = [...t.files]; if (!files.length) return;
    const list = t.dataset.repPg ? [{ p: +t.dataset.repPg, file: files[0] }] : files.map(f => ({ p: +(f.name.match(/(\d+)(?!.*\d)/) || [])[1], file: f })).filter(x => x.p);
    for (let i = 0; i < list.length; i++) { $('#editMsg').textContent = `上傳講義 ${i + 1}/${list.length}…`; await putPage(ED.uid, list[i].p, list[i].file); }
    ED.d.pages = [...new Set([...(ED.d.pages || []), ...list.map(x => x.p)])].sort((a, b) => a - b);
    await F.updateDoc(F.doc(F.db, 'units', ED.uid), { pages: ED.d.pages, bytes: (A.unitMap[ED.uid].bytes || 0) });
    $('#editMsg').textContent = '講義已更新'; thumbs = {}; renderEditor();
  }
});
let thumbs = {};
async function loadThumbs() {
  for (const img of $$('#edPages img[data-lazy]')) {
    const p = img.dataset.lazy;
    if (!thumbs[p]) { const d = await F.getDoc(F.doc(F.db, 'units', ED.uid, 'pages', p)); thumbs[p] = d.exists() ? d.data().data : ''; }
    if (thumbs[p]) img.src = thumbs[p];
  }
}
$('#editB').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.delPg) {
    const p = +t.dataset.delPg;
    if (!(await ask({ title: `刪除講義第 ${p} 頁？`, danger: true, ok: '刪除' }))) return;
    await F.deleteDoc(F.doc(F.db, 'units', ED.uid, 'pages', String(p)));
    ED.d.pages = (ED.d.pages || []).filter(x => x !== p);
    await F.updateDoc(F.doc(F.db, 'units', ED.uid), { pages: ED.d.pages });
    delete thumbs[p]; renderEditor();
  }
  if (t.id === 'edAddQ') {
    const n = Math.max(0, ...ED.d.questions.map(q => q.n)) + 1;
    ED.d.questions.push({ n, pts: '', tag: '', stem: '', ans: '', sol: '', pit: '', links: [], ps: [0, 1, 2].map(() => ({ stem: '', acc: [], type: '', show: '', sol: '', hint: '' })) });
    ED.dirty = true; renderEditor(n); setTimeout(() => $(`#eq${n}`)?.scrollIntoView(), 50);
  }
  if (t.dataset.delQ) {
    const i = +t.dataset.delQ, q = ED.d.questions[i];
    if (!(await ask({ title: `刪除第 ${q.n} 題？`, danger: true, ok: '刪除', html: '<p>存檔後生效。學生在這題的紀錄會保留但不再顯示。</p>' }))) return;
    ED.d.questions.splice(i, 1); ED.dirty = true; renderEditor();
  }
});
$('#editClose').onclick = async () => {
  if (ED?.dirty && !(await ask({ title: '放棄未存檔的修改？', ok: '放棄', danger: true }))) return;
  $('#editDlg').close();
};
$('#editSave').onclick = async () => {
  const d = ED.d;
  const ns = d.questions.map(q => q.n);
  if (new Set(ns).size !== ns.length) return toast('題號有重複，請修改');
  const errs = validateQuiz({ ...d, questions: d.questions.map(q => ({ ...q, ps: q.ps.filter(p => p.stem || (p.acc || []).length) })) });
  if (errs.length) return toast(errs[0], 4000);
  $('#editSave').disabled = true; $('#editMsg').textContent = '存檔中…';
  try {
    const u = A.unitMap[ED.uid];
    await saveUnit({ ...d, questions: d.questions.map(q => ({ ...q, ps: q.ps.filter(p => p.stem || (p.acc || []).length) })) }, { published: !!u.published, order: u.order ?? 0, pages: d.pages || [] });
    if ($('#regradeChk').checked) { $('#editMsg').textContent = '重新批改中…'; await regrade(ED.uid); }
    ED.dirty = false; $('#editMsg').textContent = '已存檔 ' + new Date().toLocaleTimeString('zh-TW');
    toast('已存檔');
  } catch (e) { console.error(e); $('#editMsg').textContent = '存檔失敗：' + (e.code || e.message); }
  $('#editSave').disabled = false;
};

/* ---------- 班級名單 ---------- */
function renderRoster() {
  const kw = $('#rosterQ').value.trim();
  const last = email => { let t = 0; A.units.forEach(u => { t = Math.max(t, ms(A.prog[u.id]?.get(email)?.last)); }); return t; };
  const list = [...A.roster.values()].sort(byClsSeat).filter(r => !kw || [r.cls, r.seat, r.name, r.email].join(' ').includes(kw));
  $('#rosterN').textContent = A.roster.size;
  $('#rosterTb').innerHTML = list.length ? list.map(r => { const t = last(r.email); return `<tr><td class="l">${esc(r.cls)}</td><td class="l">${esc(r.seat)}</td><td class="l nm">${esc(r.name)}</td><td class="l">${esc(r.email)}</td><td class="l ${t ? (isLive(t) ? 'on' : 'off') : 'never'}">${t ? (isLive(t) ? '● 在線' : esc(ago(t))) : '還沒上線'}</td><td><button class="b ghost sm" type="button" data-rdel="${esc(r.email)}">移除</button></td></tr>`; }).join('')
    : '<tr><td colspan="6" class="l" style="padding:20px">名單是空的。學生必須在名單上才能登入學生網站。</td></tr>';
}
$('#rosterTb').addEventListener('click', async e => {
  const em = e.target.closest('[data-rdel]')?.dataset.rdel; if (!em) return;
  const r = A.roster.get(em);
  if (!(await ask({ title: `從名單移除 ${r.cls}-${r.seat} ${r.name}？`, ok: '移除', danger: true, html: '<p>移除後這個帳號無法再登入學生網站；已有的訂正紀錄會保留。</p>' }))) return;
  await F.deleteDoc(F.doc(F.db, 'roster', em)); toast('已移除');
});
$('#rosterSave').onclick = async () => {
  const lines = $('#rosterTx').value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const rows = [], bad = [];
  lines.forEach((l, i) => {
    const f = l.split(/[,\t，]+/).map(x => x.trim());
    const email = (f.find(x => x.includes('@')) || '').toLowerCase();
    const rest = f.filter(x => !x.includes('@'));
    const [cls, seat, name] = rest;
    if (!email || !cls || !parseInt(seat, 10)) { bad.push(`第 ${i + 1} 行：${l}`); return; }
    rows.push({ cls: cls.replace(/[^0-9A-Za-z]/g, ''), seat: parseInt(seat, 10), name: name || '', email });
  });
  if (!rows.length) return $('#rosterMsg').textContent = '沒有可用的資料。格式：班級, 座號, 姓名, 學校信箱';
  const other = rows.filter(r => !r.email.endsWith('@' + SCHOOL_DOMAIN));
  const replace = $$('[name=rmode]').find(x => x.checked).value === 'replace';
  const removed = replace ? [...A.roster.keys()].filter(e => !rows.some(r => r.email === e)) : [];
  const ok = await ask({
    title: `儲存 ${rows.length} 位學生？`, ok: '儲存',
    html: `${bad.length ? `<p class="warnbox">這些行看不懂，會略過：<br>${bad.slice(0, 6).map(esc).join('<br>')}${bad.length > 6 ? '<br>…' : ''}</p>` : ''}
      ${other.length ? `<p class="warnbox">${other.length} 個信箱不是 @${esc(SCHOOL_DOMAIN)}，這些學生無法登入：${esc(other.slice(0, 4).map(r => r.email).join('、'))}</p>` : ''}
      ${removed.length ? `<p class="warnbox">整份取代：會從名單移除 ${removed.length} 人（紀錄保留）。</p>` : ''}`
  });
  if (!ok) return;
  await batchRun([...rows.map(r => b => b.set(F.doc(F.db, 'roster', r.email), r)), ...removed.map(e => b => b.delete(F.doc(F.db, 'roster', e)))]);
  $('#rosterMsg').textContent = `已儲存 ${rows.length} 位${removed.length ? `，移除 ${removed.length} 位` : ''}`; $('#rosterTx').value = '';
};
