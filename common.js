// 學生端與老師後台共用的工具（不用修改）
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const REASONS = { concept: '觀念不懂', calc: '計算錯誤', misread: '看錯題目', other: '其他' };
export const PARTS = { ans: '原題答案', sol: '原題詳解', pans: '練習題答案', psol: '練習題解答', link: '講義對應', other: '其他' };
export const VNAME = ['練習題', '變化題 1', '變化題 2'];
export const ID_RE = /^[A-Za-z0-9-]{1,20}$/;

/* ---------- 答案比對 ---------- */
export const norm = s => String(s).toLowerCase()
  .replace(/[\s　]/g, '').replace(/[−–—－]/g, '-').replace(/＋/g, '+').replace(/（/g, '(').replace(/）/g, ')')
  .replace(/，|、/g, ',').replace(/；/g, ';').replace(/＝/g, '=').replace(/×|\*/g, '*').replace(/\*\*/g, '^')
  .replace(/²/g, '^2').replace(/³/g, '^3').replace(/⁴/g, '^4').replace(/⁵/g, '^5')
  .replace(/sqrt\(?(\d+)\)?|根號(\d+)|√\((\d+)\)/g, (m, a, b, c) => '√' + (a || b || c))
  .replace(/^(商式?|答|ans)[:：]?/, '');
/** 一個答案可接受的幾種標準形（數對有無括號、選擇題只看字母） */
export const forms = (s, type) => {
  if (type === 'mc') { const l = String(s).toLowerCase().replace(/[^a-e]/g, '').split('').sort().filter((c, i, a) => a.indexOf(c) === i).join(''); return l ? [l] : []; }
  const v = norm(s); if (!v) return [];
  const out = new Set([v, v.replace(/[()]/g, '')]);
  const m = v.match(/^[a-z]=(.+)$/); if (m) { out.add(m[1]); out.add(m[1].replace(/[()]/g, '')); }
  return [...out];
};
export async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 24);
}
/** 老師存檔時：把明碼答案轉成雜湊 */
export async function hashAcc(unitId, acc, type) {
  const fs = new Set(); (acc || []).forEach(a => forms(a, type).forEach(f => fs.add(f)));
  return Promise.all([...fs].map(f => sha(unitId + '|' + f)));
}
/** 學生作答：比對雜湊 */
export async function checkHashed(unitId, input, prac) {
  const hs = await Promise.all(forms(input, prac.type).map(f => sha(unitId + '|' + f)));
  return hs.some(h => (prac.h || []).includes(h));
}
/** 老師重新批改：比對明碼 */
export function checkPlain(input, acc, type) {
  const a = new Set(); (acc || []).forEach(x => forms(x, type).forEach(f => a.add(f)));
  return forms(input, type).some(f => a.has(f));
}

/* ---------- 積分 ----------
 * 某一題（某單元第 n 題）得分條件：在某一題練習（同一個變化題）上，
 * 看它的解答之前、5 次作答以內自己答對。每題最多 1 分。訂正區、沒勾錯的練習、待加強區都算。 */
export const MAX_TRIES = 5;
export function earnedQs(P) {
  const out = new Set();
  Object.entries(P?.q || {}).forEach(([n, s]) => {
    const tries = {}, peeked = {};
    for (const x of (s.log || []).slice().sort((a, b) => a.t - b.t)) {
      if (x.k === 'p') { peeked[x.v] = true; continue; }
      tries[x.v] = (tries[x.v] || 0) + 1;
      if (x.ok && !peeked[x.v] && tries[x.v] <= MAX_TRIES) { out.add(+n); break; }
    }
  });
  return out;
}
/** 學生總積分：只算目前上架中、而且題目還存在的單元 */
export function totalScore(progByUnit, units) {
  let s = 0;
  units.forEach(u => { const e = earnedQs(progByUnit[u.id]); u.questions.forEach(q => { if (e.has(q.n)) s++; }); });
  return s;
}
/** 名次：同分同名次（1,1,3…） */
export function rankRows(rows) {
  const r = rows.map(x => ({ ...x })).sort((a, b) => b.score - a.score);
  r.forEach((x, i) => { x.rank = i && r[i - 1].score === x.score ? r[i - 1].rank : i + 1; });
  return r;
}
export const cleanNick = s => String(s || '').replace(/[<>&"'\n\r\t]/g, '').trim().slice(0, 12);

/* ---------- 顯示 ---------- */
export function typeset(el) {
  const go = () => { if (window.MathJax && MathJax.typesetPromise) MathJax.typesetPromise(el ? [el] : undefined).catch(() => {}); else setTimeout(go, 200); };
  go();
}
export const ms = t => !t ? 0 : t.toMillis ? t.toMillis() : typeof t === 'number' ? t : 0;
export const fmt = t => t ? new Date(ms(t) || t).toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
export const ago = t => {
  t = ms(t); if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 5) return '在線';
  if (m < 60) return `${m} 分鐘前`;
  if (m < 1440) return `${Math.round(m / 60)} 小時前`;
  return `${Math.round(m / 1440)} 天前`;
};
export function toast(msg, ms = 2600) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms);
}
export const inAppBrowser = () => /Line\/|FBAN|FBAV|Instagram|MicroMessenger|; wv\)/i.test(navigator.userAgent);

/** 題目主體（題幹、答案、詳解、易錯、講義）— 學生頁與老師預覽共用。內容來自老師上傳，視為可信的 HTML。 */
export function questionBody(q, { solOpen = false } = {}) {
  return `<div class="stem">${q.stem || ''}</div>
 <div class="ans">答案 <span>${q.ans || ''}</span></div>
 <details class="soldet" ${solOpen ? 'open' : ''}><summary>詳解</summary><div class="sol">${q.sol || ''}${q.pit ? `<div class="pitfall"><b>易錯提醒：</b>${q.pit}</div>` : ''}</div></details>
 ${q.links && q.links.length ? `<details><summary>講義對應觀念</summary><div class="links">${q.links.map(linkOf).map(l => `<button class="lk" type="button" data-p="${esc(l.p)}" data-t="${esc(l.t)}"><span class="pg">P.${esc(l.p)}</span><span>${esc(l.t)}</span></button>`).join('')}</div></details>` : ''}`;
}
/** Firestore 不能存巢狀陣列，講義連結一律存成 {p, t} */
export const linkOf = l => Array.isArray(l) ? { p: +l[0], t: String(l[1] || '') } : { p: +l.p, t: String(l.t || '') };
