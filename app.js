'use strict';
/* なんでも電卓 */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const KEY = 'nandemo-dentaku-v1';
const ST = Object.assign({ hist: [], sheets: [], cur: null, tools: {}, fav: ['warikan', 'discount', 'tax', 'shop'], tab: 'calc', rate: 10, c: null }, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
let saveT; const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(ST)); } catch {} }, 200); };

let toastT; const toast = m => { const e = $('#toast'); e.textContent = m; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 2000); };
const copy = async t => {
  t = String(t);
  try { await navigator.clipboard.writeText(t); } catch { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch {} a.remove(); }
  toast('コピーしました: ' + (t.length > 24 ? t.slice(0, 24) + '…' : t));
};

/* ---------- 数 ---------- */
const clean = n => (Number.isFinite(n) ? parseFloat(n.toPrecision(12)) : n);
const fmt = (n, dp = 10) => {
  if (n == null || !Number.isFinite(n)) return '—';
  n = clean(n); if (Object.is(n, -0)) n = 0;
  if (Math.abs(n) >= 1e16 || (n !== 0 && Math.abs(n) < 1e-10)) return n.toExponential(8).replace(/\.?0+e/, 'e');
  return n.toLocaleString('en-US', { maximumFractionDigits: dp });
};
const raw = n => String(clean(n));
const yen = n => { n = Math.round(clean(n)); return (n < 0 ? '−' : '') + fmt(Math.abs(n), 0) + '円'; };
const fmtNum = v => { if (/e/i.test(v)) return v; const neg = v.startsWith('-'), s = neg ? v.slice(1) : v, [a, b] = s.split('.'); return (neg ? '−' : '') + a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b != null ? '.' + b : ''); };

/* 式の計算: トークン {t:'n',v} {t:'o',v:'+−×÷'} {t:'('} {t:')'} {t:'%'} {t:'²'} {t:'√'} {t:'^'} */
const evalT = toks => {
  let i = 0;
  const peek = () => toks[i];
  const isStart = k => k && (k.t === 'n' || k.t === '(' || k.t === '√');
  const primary = () => {
    const k = toks[i]; if (!k) throw 0;
    if (k.t === 'n') { i++; const v = parseFloat(k.v === '.' ? '0' : k.v); if (!Number.isFinite(v)) throw 0; return v; }
    if (k.t === '(') { i++; const v = expr().v; if (peek() && peek().t === ')') i++; return v; }
    throw 0;
  };
  const postfix = () => {
    let v = primary(), pct = null;
    for (;;) {
      const k = peek();
      if (k && k.t === '%') { i++; pct = v; v = v / 100; }
      else if (k && k.t === '²') { i++; v = v * v; pct = null; }
      else if (k && k.t === '^') { i++; v = Math.pow(v, unary().v); pct = null; }
      else break;
    }
    return { v, pct };
  };
  const unary = () => {
    const k = peek();
    if (k && k.t === 'o' && k.v === '−') { i++; const r = unary(); return { v: -r.v, pct: r.pct == null ? null : -r.pct }; }
    if (k && k.t === 'o' && k.v === '+') { i++; return unary(); }
    if (k && k.t === '√') { i++; return { v: Math.sqrt(unary().v), pct: null }; }
    return postfix();
  };
  const term = () => {
    let r = unary();
    for (;;) {
      const k = peek();
      if (k && k.t === 'o' && (k.v === '×' || k.v === '÷')) { i++; const b = unary(); r = { v: k.v === '×' ? r.v * b.v : r.v / b.v, pct: null }; }
      else if (isStart(k)) { const b = unary(); r = { v: r.v * b.v, pct: null }; }
      else break;
    }
    return r;
  };
  const expr = () => {
    let r = term();
    for (;;) {
      const k = peek();
      if (k && k.t === 'o' && (k.v === '+' || k.v === '−')) { i++; const b = term(), bv = b.pct != null ? r.v * b.pct / 100 : b.v; r = { v: k.v === '+' ? r.v + bv : r.v - bv, pct: null }; }
      else break;
    }
    return r;
  };
  try { const r = expr(); return i < toks.length ? NaN : r.v; } catch { return NaN; }
};
const trimEnd = toks => { const t = toks.slice(); while (t.length && ['o', '(', '√', '^'].includes(t[t.length - 1].t)) t.pop(); return t; };
// 文字の式 → トークン (1万2000、1,200×3 なども読める)
const MUL = { '万': 1e4, '千': 1e3, '億': 1e8, 'k': 1e3, 'K': 1e3 };
const tokStr = s0 => {
  const s = String(s0 ?? '').replace(/²/g, '^2').normalize('NFKC').replace(/[,\s円¥]/g, '').replace(/[*xX]/g, '×').replace(/\//g, '÷').replace(/[-‐ー–—]/g, '−');
  const out = []; let j = 0;
  while (j < s.length) {
    const ch = s[j];
    if (/[0-9.]/.test(ch)) {
      let total = 0, cur = '', used = false;
      while (j < s.length) { const c = s[j]; if (/[0-9.]/.test(c)) { cur += c; j++; } else if (MUL[c]) { total += parseFloat(cur || '1') * MUL[c]; cur = ''; used = true; j++; } else break; }
      out.push({ t: 'n', v: used ? raw(total + (cur ? parseFloat(cur) : 0)) : cur }); continue;
    }
    if ('+−×÷'.includes(ch)) out.push({ t: 'o', v: ch });
    else if ('()%√^'.includes(ch)) out.push({ t: ch });
    else return null;
    j++;
  }
  return out;
};
const evalStr = s => { if (s == null || String(s).trim() === '') return null; const t = tokStr(s); if (!t || !t.length) return NaN; const v = evalT(trimEnd(t)); return Number.isFinite(v) ? clean(v) : NaN; };
const hasOp = s => /[+\-−×÷*\/xX()%万千億^]/.test(String(s || '').trim().replace(/^[-−]/, ''));

/* ---------- シート(下から出る小さな画面) ---------- */
const sheetBg = $('#sheetBg'), sheet = $('#sheet'); let SH = null;
const openSheet = (html, h = {}) => { sheet.innerHTML = html; SH = h; sheetBg.classList.add('on'); };
const closeSheet = () => { sheetBg.classList.remove('on'); SH = null; };
sheetBg.addEventListener('click', e => { if (e.target === sheetBg) return closeSheet(); const b = e.target.closest('[data-a]'); if (b && SH && SH[b.dataset.a]) SH[b.dataset.a](b.dataset.v, b); });
const actions = (title, list) => openSheet(`<div class="sh">${esc(title)}</div>${list.map((x, i) => `<button class="li ${x.danger ? 'danger' : ''}" data-a="act" data-v="${i}">${esc(x.n)}</button>`).join('')}<button class="li cancel" data-a="x">やめる</button>`, { act: v => { closeSheet(); list[+v].f(); }, x: closeSheet });
const ask = (title, val = '', ph = '') => new Promise(ok => {
  openSheet(`<div class="sh">${esc(title)}</div><input class="ask" value="${esc(val)}" placeholder="${esc(ph)}" enterkeyhint="done"><div class="row2"><button class="btn sub" data-a="n">やめる</button><button class="btn" data-a="y">OK</button></div>`, { y: () => { const v = sheet.querySelector('.ask').value; closeSheet(); ok(v); }, n: () => { closeSheet(); ok(null); } });
  const i = sheet.querySelector('.ask'); i.onkeydown = e => { if (e.key === 'Enter') SH && SH.y(); }; setTimeout(() => i.focus(), 60);
});

// 長押し
const lp = (root, sel, onLong, onTap) => {
  let T = null, el = null, sx = 0, sy = 0, fired = false;
  root.addEventListener('pointerdown', e => { el = e.target.closest(sel); if (!el) return; fired = false; sx = e.clientX; sy = e.clientY; clearTimeout(T); const t = el; T = setTimeout(() => { fired = true; el = null; onLong(t); }, 480); });
  root.addEventListener('pointermove', e => { if (el && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) { clearTimeout(T); el = null; } });
  root.addEventListener('pointerup', () => { clearTimeout(T); if (el && !fired && onTap) onTap(el); el = null; });
  root.addEventListener('pointercancel', () => { clearTimeout(T); el = null; });
  root.addEventListener('contextmenu', e => { if (e.target.closest(sel)) e.preventDefault(); });
};

/* ---------- 電卓 ---------- */
const C = { toks: [], edit: null, fresh: false, done: false, memo: '', lastRes: null };
if (ST.c) Object.assign(C, { toks: ST.c.toks || [], memo: ST.c.memo || '', done: !!ST.c.done, lastRes: ST.c.last ?? null });
const last = () => C.toks[C.toks.length - 1];
const isVal = k => !!k && (k.t === 'n' || k.t === ')' || k.t === '%' || k.t === '²');
const tokText = t => t.map(k => k.t === 'n' ? fmtNum(k.v) : k.t === 'o' ? ` ${k.v} ` : k.t).join('').trim();
const curVal = () => { const t = trimEnd(C.toks); if (!t.length) return C.lastRes ?? null; const v = evalT(t); return Number.isFinite(v) ? clean(v) : null; };

const addDigit = (tk, d) => {
  if (d === '.') { if (!tk.v.includes('.')) tk.v += '.'; return; }
  if (tk.v.replace(/[^0-9]/g, '').length >= 15) return;
  if (tk.v === '0') tk.v = d === '00' ? '0' : d; else if (tk.v === '-0') tk.v = '-' + (d === '00' ? '0' : d); else tk.v += d;
};
const newNum = d => ({ t: 'n', v: d === '.' ? '0.' : d === '00' ? '0' : d });
const digit = d => {
  if (C.edit != null && C.toks[C.edit]) { const tk = C.toks[C.edit]; if (C.fresh) { Object.assign(tk, newNum(d)); C.fresh = false; } else addDigit(tk, d); return draw(); }
  if (C.done) { C.toks = []; C.done = false; }
  const tk = last();
  if (tk && tk.t === 'n') addDigit(tk, d);
  else { if (isVal(tk)) C.toks.push({ t: 'o', v: '×' }); C.toks.push(newNum(d)); }
  draw();
};
const op = o => {
  C.edit = null; C.done = false;
  const tk = last();
  if (!tk) { if (o === '−') C.toks.push({ t: 'o', v: '−' }); else if (C.lastRes != null) C.toks.push({ t: 'n', v: raw(C.lastRes) }, { t: 'o', v: o }); return draw(); }
  if (tk.t === 'o') {
    const prev = C.toks[C.toks.length - 2];
    if (o === '−' && (tk.v === '×' || tk.v === '÷')) C.toks.push({ t: 'o', v: o });
    else if (prev && prev.t === 'o') C.toks.splice(-2, 2, { t: 'o', v: o });
    else if (!prev || prev.t === '(' || prev.t === '√') { if (o === '−') tk.v = o; else C.toks.pop(); }
    else tk.v = o;
    return draw();
  }
  if (tk.t === '(' || tk.t === '√') { if (o === '−') C.toks.push({ t: 'o', v: o }); return draw(); }
  C.toks.push({ t: 'o', v: o }); draw();
};
const paren = () => {
  C.edit = null; C.done = false;
  const open = C.toks.filter(k => k.t === '(').length - C.toks.filter(k => k.t === ')').length, tk = last();
  if (isVal(tk) && open > 0) C.toks.push({ t: ')' });
  else { if (isVal(tk)) C.toks.push({ t: 'o', v: '×' }); C.toks.push({ t: '(' }); }
  draw();
};
const post = p => { C.edit = null; if (isVal(last())) { C.toks.push({ t: p }); C.done = false; } draw(); };
const sqrtK = () => { C.edit = null; if (C.done) { C.toks = [{ t: '√' }, ...C.toks]; C.done = false; return draw(); } if (isVal(last())) C.toks.push({ t: 'o', v: '×' }); C.toks.push({ t: '√' }); draw(); };
const back = () => {
  if (C.edit != null && C.toks[C.edit]) { const tk = C.toks[C.edit]; tk.v = tk.v.slice(0, -1); C.fresh = false; if (!tk.v || tk.v === '-') { C.toks.splice(C.edit, 1); C.edit = null; } return draw(); }
  C.done = false; const tk = last(); if (!tk) return;
  if (tk.t === 'n' && tk.v.length > 1 && !/e/i.test(tk.v)) { tk.v = tk.v.slice(0, -1); if (tk.v === '-') C.toks.pop(); } else C.toks.pop();
  draw();
};
const clearC = () => { if (C.toks.length) { C.toks = []; } else { C.memo = ''; } C.edit = null; C.done = false; draw(); };
const addHist = h => { ST.seenTip = true; ST.hist.push({ ...h, t: Date.now() }); if (ST.hist.length > 300) ST.hist.splice(0, ST.hist.length - 300); save(); renderHist(); };
const setRes = r => { C.toks = [{ t: 'n', v: raw(r) }]; C.done = true; C.memo = ''; C.lastRes = r; C.edit = null; };
const equal = () => {
  C.edit = null; const t = trimEnd(C.toks); if (!t.length) return;
  const v = evalT(t); if (!Number.isFinite(v)) return toast('計算できない式です');
  const r = clean(v);
  if (!(C.done && t.length === 1)) addHist({ e: tokText(t), toks: t.map(k => ({ ...k })), r, m: C.memo });
  setRes(r); draw();
};
const applyFn = (label, fn) => {
  if (trimEnd(C.toks).length > 1) equal();
  const v = curVal(); if (v == null) return toast('先に数字を入れてください');
  const r = clean(fn(v)); if (!Number.isFinite(r)) return toast('計算できません');
  addHist({ e: `${fmt(v)} → ${label}`, toks: [{ t: 'n', v: raw(r) }], r, m: C.memo }); setRes(r); draw();
};
const useNum = n => {
  const tk = { t: 'n', v: raw(n) }, l = last(); C.edit = null;
  if (!l || C.done) { C.toks = [tk]; C.done = true; }
  else if (l.t === 'o' || l.t === '(' || l.t === '√' || l.t === '^') C.toks.push(tk);
  else if (l.t === 'n') C.toks[C.toks.length - 1] = tk;
  else C.toks.push({ t: 'o', v: '×' }, tk);
  draw();
};
const negate = () => {
  const i = C.edit != null ? C.edit : C.toks.length - 1, tk = C.toks[i];
  if (!tk || tk.t !== 'n') return;
  tk.v = tk.v.startsWith('-') ? tk.v.slice(1) : '-' + tk.v; if (C.done) C.lastRes = parseFloat(tk.v); draw();
};
const key = k => {
  if (/^[0-9]$/.test(k) || k === '00' || k === '.') digit(k);
  else if (k.length === 1 && '+−×÷'.includes(k)) op(k);
  else if (k === '=') equal();
  else if (k === 'C') clearC();
  else if (k === '⌫') back();
  else if (k === '()') paren();
  else if (k === '%' || k === '²') post(k);
  else if (k === '√') sqrtK();
};

const draw = () => {
  $('#memoLbl').textContent = C.memo ? '名前: ' + C.memo : '';
  const ex = $('#expr');
  ex.innerHTML = C.toks.length ? C.toks.map((k, i) => k.t === 'n' ? `<span class="tn${C.edit === i ? ' ed' : ''}" data-i="${i}">${fmtNum(k.v)}</span>` : `<span class="to">${k.t === 'o' ? k.v : k.t}</span>`).join('') : '<span class="ph">0</span>';
  const t = trimEnd(C.toks), v = t.length > 1 ? evalT(t) : NaN;
  $('#prev').textContent = !C.done && Number.isFinite(v) ? '= ' + fmt(v) : '';
  const len = ex.textContent.length; ex.style.fontSize = (len <= 9 ? 54 : len <= 12 ? 44 : len <= 18 ? 34 : len <= 28 ? 28 : 23) + 'px';
  ex.classList.toggle('done', C.done); $('#hist').style.visibility = C.done && ST.hist.length ? 'hidden' : '';
  $('#cKey').textContent = C.toks.length ? 'C' : 'AC';
  ST.c = { toks: C.toks, memo: C.memo, done: C.done, last: C.lastRes }; save();
  requestAnimationFrame(() => { const tp = $('#tape'); tp.scrollTop = tp.scrollHeight; });
};
const hiHtml = (h, i) => `<div class="hi" data-h="${i}">${h.m ? `<em>${esc(h.m)}</em>` : ''}<span>${esc(h.e)}</span><b>= ${fmt(h.r)}</b></div>`;
// 上には「ひとつ前の計算」だけをうすく出す。ぜんぶは「履歴」ボタンから
const renderHist = () => {
  const n = ST.hist.length;
  $('#hist').innerHTML = n ? hiHtml(ST.hist[n - 1], n - 1) : (ST.seenTip ? '' : '<p class="hint0">式の数字をタップすると、その数字だけ打ち直せます。<br>計算したものは「履歴」ボタンで見られます</p>');
  $('#bar [data-b=hist]').textContent = n ? `履歴 ${n}` : '履歴';
};
const histSheet = () => {
  const n = ST.hist.length;
  openSheet(`<div class="sh">履歴</div>${n ? `<p class="note" style="text-align:center;margin:-6px 0 10px">タップで答えを使う・長押しでメニュー</p><div class="hlist">${ST.hist.map((h, i) => hiHtml(h, i)).reverse().join('')}</div><div class="row2"><button class="btn sub" data-a="cp">ぜんぶコピー</button><button class="btn sub" data-a="clr" style="color:var(--bad)">ぜんぶ消す</button></div>` : '<p class="empty">まだ計算していません</p>'}`, {
    cp: () => { closeSheet(); copy(ST.hist.map(h => `${h.m ? h.m + ': ' : ''}${h.e} = ${fmt(h.r)}`).join('\n')); },
    clr: () => actions('履歴をすべて消しますか？', [{ n: '消す', danger: true, f: () => { ST.hist = []; save(); renderHist(); } }]),
  });
};
lp(sheet, '.hlist .hi', el => histMenu(+el.dataset.h), el => { const h = ST.hist[+el.dataset.h]; if (!h) return; closeSheet(); useNum(h.r); toast('答えを使います: ' + fmt(h.r)); });
$('#pad').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) key(b.dataset.k); });
let editHinted = false;
lp($('#tape'), '.hi, .tn, #expr', el => {
  if (el.classList.contains('hi')) return histMenu(+el.dataset.h);
  const v = curVal(); if (v != null) copy(el.classList.contains('tn') ? raw(parseFloat(C.toks[+el.dataset.i].v)) : raw(v));
}, el => {
  if (el.classList.contains('hi')) { const h = ST.hist[+el.dataset.h]; if (h) { useNum(h.r); toast('答えを使います: ' + fmt(h.r)); } return; }
  if (el.classList.contains('tn')) { const i = +el.dataset.i; C.edit = C.edit === i ? null : i; C.fresh = true; C.done = false; draw(); if (C.edit != null && !editHinted) { editHinted = true; toast('この数字を打ち直せます'); } }
});
const histMenu = i => {
  const h = ST.hist[i]; if (!h) return;
  actions(h.m || '= ' + fmt(h.r), [
    { n: '答えをコピー', f: () => copy(raw(h.r)) },
    { n: '式をもう一度使う', f: () => { C.toks = (h.toks || [{ t: 'n', v: raw(h.r) }]).map(k => ({ ...k })); C.done = false; C.edit = null; draw(); } },
    { n: h.m ? '名前を変える' : '名前をつける', f: async () => { const m = await ask('この計算の名前', h.m || '', '例: 電気代'); if (m != null) { h.m = m.trim(); save(); renderHist(); } } },
    { n: 'この行を消す', danger: true, f: () => { ST.hist.splice(i, 1); save(); renderHist(); } },
  ]);
};
$('#bar').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.k) return key(b.dataset.k);
  if (b.dataset.b === 'memo') { const m = await ask('この計算に名前をつける', C.memo, '例: ランチ代'); if (m != null) { C.memo = m.trim(); draw(); } }
  if (b.dataset.b === 'copy') { const v = curVal(); v == null ? toast('コピーする数字がありません') : copy(raw(v)); }
  if (b.dataset.b === 'hist') histSheet();
});
// 便利ボタン
const disc = p => applyFn(`${fmt(p)}%引き`, v => (Number.isInteger(v) ? Math.floor(clean(v * (100 - p) / 100)) : v * (100 - p) / 100));
const CHIPS = {
  tin: [() => `税込み ${ST.rate}%`, () => { const r = ST.rate; applyFn(`税込み(${r}%)`, v => (Number.isInteger(v) ? Math.floor(clean(v * (100 + r) / 100)) : v * (100 + r) / 100)); }],
  tex: [() => '税抜き', () => { const r = ST.rate; applyFn(`税抜き(${r}%)`, v => (Number.isInteger(v) ? v - Math.floor(clean(v * r / (100 + r))) : v * 100 / (100 + r))); }],
  rate: [() => `税率 ${ST.rate}% ⇄`, () => { ST.rate = ST.rate === 10 ? 8 : 10; save(); renderChips(); toast(`税率を${ST.rate}%にしました`); }],
  disc: [() => '割引', () => openSheet(`<div class="sh">何%引き？</div><div class="cgrid">${[5, 10, 15, 20, 25, 30, 40, 50, 70].map(p => `<button data-a="p" data-v="${p}">${p}%引き</button>`).join('')}</div><div class="row2"><input class="ask" inputmode="decimal" placeholder="ほかの%"><button class="btn" data-a="pc">OK</button></div>`, { p: v => { closeSheet(); disc(+v); }, pc: () => { const p = evalStr(sheet.querySelector('.ask').value); closeSheet(); if (p != null && Number.isFinite(p)) disc(p); } })],
  rnd: [() => '端数', () => openSheet(`<div class="sh">端数をまるめる</div><table class="rt">${[[1, '整数に'], [10, '10の位'], [100, '100の位'], [1000, '1000の位'], [10000, '1万の位']].map(([u, n]) => `<tr><th>${n}</th>${[['c', '切り上げ'], ['f', '切り捨て'], ['r', '四捨五入']].map(([m, mn]) => `<td><button data-a="r" data-v="${u}:${m}:${n}">${mn}</button></td>`).join('')}</tr>`).join('')}</table>`, { r: v => { closeSheet(); const [u, m, n] = v.split(':'), F = { c: Math.ceil, f: Math.floor, r: Math.round }[m]; applyFn(`${n}で${{ c: '切り上げ', f: '切り捨て', r: '四捨五入' }[m]}`, x => clean(F(clean(x / +u)) * +u)); } })],
  sq: [() => 'x²', () => post('²')],
  sqrt: [() => '√', () => sqrtK()],
  inv: [() => '1/x', () => applyFn('1/x', v => 1 / v)],
  neg: [() => '＋/−', () => negate()],
};
const renderChips = () => { $('#chips').innerHTML = Object.entries(CHIPS).map(([k, [l]]) => `<button data-c="${k}">${esc(l())}</button>`).join('') + ST.fav.map(id => TBY[id] ? `<button class="fv" data-tool="${id}">★ ${esc(TBY[id].n)}</button>` : '').join(''); };
$('#chips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.tool) return openTool(b.dataset.tool); CHIPS[b.dataset.c][1](); });
addEventListener('keydown', e => {
  if (ST.tab !== 'calc' || $('#panel').classList.contains('on') || sheetBg.classList.contains('on') || e.target.matches('input,textarea,select')) return;
  const m = { '*': '×', x: '×', '/': '÷', '-': '−', '+': '+', Enter: '=', '=': '=', Backspace: '⌫', Escape: 'C', '(': '()', ')': '()', '%': '%', '.': '.' };
  const k = /^[0-9]$/.test(e.key) ? e.key : m[e.key]; if (!k) return; e.preventDefault(); key(k);
});

/* ---------- ツール ---------- */
const pad2 = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const pd = s => { if (!s) return null; const [y, m, d] = String(s).split('-').map(Number); return y ? new Date(y, m - 1, d) : null; };
const WD = '日月火水木金土';
const dstr = d => `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日(${WD[d.getDay()]})`;
const dayDiff = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);
const addMonths = (d, n) => { const r = new Date(d.getFullYear(), d.getMonth() + n, 1), lastD = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate(); r.setDate(Math.min(d.getDate(), lastD)); return r; };
const ymd = (a, b) => { let y = b.getFullYear() - a.getFullYear(), m = b.getMonth() - a.getMonth(), d = b.getDate() - a.getDate(); if (d < 0) { m--; d += new Date(b.getFullYear(), b.getMonth(), 0).getDate(); } if (m < 0) { y--; m += 12; } return [y, m, d]; };
const ERAS = [['令和', new Date(2019, 4, 1)], ['平成', new Date(1989, 0, 8)], ['昭和', new Date(1926, 11, 25)], ['大正', new Date(1912, 6, 30)], ['明治', new Date(1868, 0, 25)]];
const wareki = d => { for (const [n, s] of ERAS) if (d >= s) { const y = d.getFullYear() - s.getFullYear() + 1; return n + (y === 1 ? '元' : y) + '年'; } return ''; };
const ETO = '子丑寅卯辰巳午未申酉戌亥', ETON = ['ねずみ', 'うし', 'とら', 'うさぎ', 'たつ', 'へび', 'うま', 'ひつじ', 'さる', 'とり', 'いぬ', 'いのしし'];
const eto = y => { const i = (((y - 4) % 12) + 12) % 12; return `${ETO[i]}(${ETON[i]})`; };
const seiza = d => { const md = (d.getMonth() + 1) * 100 + d.getDate(); let r = 'やぎ座'; for (const [k, n] of [[120, 'みずがめ座'], [219, 'うお座'], [321, 'おひつじ座'], [420, 'おうし座'], [521, 'ふたご座'], [622, 'かに座'], [723, 'しし座'], [823, 'おとめ座'], [923, 'てんびん座'], [1024, 'さそり座'], [1123, 'いて座'], [1222, 'やぎ座']]) if (md >= k) r = n; return r; };
const hm = m => `${Math.floor(m / 60)}時間${pad2(Math.round(m % 60))}分`;
const parseHM = s0 => {
  let s = s0.normalize('NFKC').replace(/\s/g, ''), sg = 1, m;
  if (/^[-−]/.test(s)) { sg = -1; s = s.slice(1); } else if (s[0] === '+') s = s.slice(1);
  if ((m = s.match(/^(\d+):(\d{1,2})$/))) return sg * (+m[1] * 60 + +m[2]);
  if ((m = s.match(/^(?:(\d+(?:\.\d+)?)(?:時間|h))?(?:(\d+(?:\.\d+)?)(?:分|m|min))?$/i)) && (m[1] || m[2])) return sg * ((+m[1] || 0) * 60 + (+m[2] || 0));
  if (/^\d+(?:\.\d+)?$/.test(s)) return sg * +s;
  return null;
};
const loanSch = (A, r, n, t) => { const out = []; let bal = A; const pay = r ? A * r / (1 - Math.pow(1 + r, -n)) : A / n; for (let k = 0; k < n; k++) { const i = bal * r, p = t === 'eq' ? pay - i : A / n; bal -= p; out.push({ p, i, bal: Math.max(0, bal) }); } return out; };
const yearTable = sch => { let h = '<details><summary>1年ごとの表</summary><table class="tbl"><tr><th>年</th><th>払った額</th><th>うち利息</th><th>残り</th></tr>'; for (let y = 0; y * 12 < sch.length; y++) { const s = sch.slice(y * 12, y * 12 + 12); h += `<tr><td>${y + 1}年目</td><td>${fmt(Math.round(s.reduce((a, x) => a + x.p + x.i, 0)), 0)}</td><td>${fmt(Math.round(s.reduce((a, x) => a + x.i, 0)), 0)}</td><td>${fmt(Math.round(s[s.length - 1].bal), 0)}</td></tr>`; } return h + '</table></details>'; };

// 欄と答えの部品
const F = (k, t, l, o = {}) => ({ k, t, l, ...o });
const Y = (l, n, big) => ({ l, v: yen(n), n: Math.round(clean(n)), big });
const N = (l, n, u = '', dp = 2, big) => ({ l, v: fmt(n, dp) + u, n: clean(n), big });
const S = (l, v, big) => ({ l, v, big });
const RATE = [['10', '10%'], ['8', '8%']];
const U = [['1', '1円'], ['10', '10円'], ['100', '100円'], ['1000', '1000円']];

const TOOLS = [
  /* くらし */
  { id: 'warikan', g: 'くらし', n: '割り勘', d: '人数で割る。多めに払う人も', f: [F('total', 'num', '合計金額', { u: '円' }), F('ppl', 'num', '人数', { u: '人', def: '4' }), F('exN', 'num', '多めに払う人', { u: '人', def: '0' }), F('exA', 'num', '多めの人は いくら多く', { u: '円', def: '1000', show: v => v.exN > 0 }), F('unit', 'seg', 'まるめる単位(切り上げ)', { opts: U, def: '100' })],
    c: v => {
      const T = v.total, N0 = Math.round(v.ppl || 0), eN = Math.min(Math.max(0, Math.round(v.exN || 0)), N0), eA = eN ? v.exA || 0 : 0, u = +v.unit; if (!T || N0 < 1) return null;
      const base = (T - eN * eA) / N0, nor = Math.ceil(clean(base / u)) * u, ex = nor + eA, sum = nor * (N0 - eN) + ex * eN, r = [];
      if (N0 - eN > 0) r.push(Y(eN ? `ふつうの人(${N0 - eN}人)` : '1人', nor, true)); if (eN) r.push(Y(`多めの人(${eN}人)`, ex, true));
      r.push(Y('ぴったり割ると', T / N0), Y('集まる金額', sum)); if (sum - T > 0) r.push(Y('あまり(おつり)', sum - T)); return r;
    } },
  { id: 'discount', g: 'くらし', n: '割引・ポイント', d: '○%引き、さらに○%引き、ポイントも', f: [F('p', 'num', 'もとの値段', { u: '円' }), F('d1', 'num', '割引', { u: '%引き', def: '20' }), F('d2', 'num', 'さらに割引', { u: '%引き', ph: 'なくてもOK' }), F('m', 'num', '値引き', { u: '円引き', ph: 'なくてもOK' }), F('tax', 'seg', '税', { opts: [['0', 'このまま'], ['10', '+税10%'], ['8', '+税8%']], def: '0' }), F('pt', 'num', 'ポイント還元', { u: '%', ph: 'なくてもOK' })],
    c: v => {
      if (!v.p) return null; const a = Math.floor(clean(v.p * (1 - (v.d1 || 0) / 100) * (1 - (v.d2 || 0) / 100))) - (v.m || 0), t = +v.tax, tx = Math.floor(clean(a * (100 + t) / 100)), pt = Math.floor(clean(tx * (v.pt || 0) / 100)), r = [Y('はらう金額', tx, true)];
      if (t) r.push(Y('税抜きだと', a)); if (pt) r.push(Y('もらえるポイント', pt), Y('ポイント分を引くと', tx - pt));
      r.push(Y('安くなった額', v.p * (100 + t) / 100 - tx), N('ぜんぶで', (1 - a / v.p) * 100, '%引き', 1)); return r;
    } },
  { id: 'tax', g: 'くらし', n: '税込・税抜', d: '10%と8%をすぐ切りかえ', f: [F('a', 'num', '金額', { u: '円' }), F('r', 'seg', '税率', { opts: RATE, def: '10' }), F('dir', 'seg', '', { opts: [['in', '税抜き → 税込み'], ['ex', '税込み → 税抜き']], def: 'in' })],
    c: v => { if (v.a == null) return null; const r = +v.r; if (v.dir === 'in') { const t = Math.floor(clean(v.a * r / 100)); return [Y('税込み', v.a + t, true), Y('消費税', t)]; } const t = Math.floor(clean(v.a * r / (100 + r))); return [Y('税抜き', v.a - t, true), Y('消費税', t)]; } },
  { id: 'shop', g: 'くらし', n: 'どっちがお得', d: '量と値段から、1あたりで比べる', f: [F('base', 'seg', '比べ方', { opts: [['1', '1あたり'], ['100', '100あたり']], def: '100' }), F('pA', 'num', 'A の値段', { u: '円' }), F('qA', 'num', 'A の量', { u: 'g・mL・個', ph: '200' }), F('pB', 'num', 'B の値段', { u: '円' }), F('qB', 'num', 'B の量', { u: 'g・mL・個' }), F('pC', 'num', 'C の値段', { u: '円', ph: 'なくてもOK' }), F('qC', 'num', 'C の量', { u: 'g・mL・個' })],
    c: v => {
      const b = +v.base, L = ['A', 'B', 'C'].map(k => ({ k, p: v['p' + k], q: v['q' + k] })).filter(x => x.p && x.q).map(x => ({ ...x, u: x.p / x.q * b }));
      if (!L.length) return null; if (L.length < 2) return L.map(x => N(`${x.k}: ${b}あたり`, x.u, '円', 2));
      const mn = L.reduce((a, x) => (x.u < a.u ? x : a)), mx = L.reduce((a, x) => (x.u > a.u ? x : a));
      return [S('いちばんお得', mn.u === mx.u ? '同じ' : mn.k, true), ...L.map(x => ({ ...N(`${x.k}: ${b}あたり`, x.u, '円', 2), hl: x === mn && mn.u !== mx.u })), ...(mn.u !== mx.u ? [N(`${mn.k}は${mx.k}より`, (1 - mn.u / mx.u) * 100, '%安い', 1)] : [])];
    } },
  { id: 'tip', g: 'くらし', n: 'チップ', d: '海外旅行で。人数割りも', f: [F('a', 'num', '金額'), F('r', 'seg', 'チップ', { opts: [['10', '10%'], ['15', '15%'], ['18', '18%'], ['20', '20%']], def: '15' }), F('n', 'num', '人数', { u: '人', def: '1' })],
    c: v => { if (!v.a) return null; const t = v.a * +v.r / 100, s = v.a + t, n = Math.max(1, v.n || 1); return [N('チップ', t, '', 2, true), N('合計', s, '', 2), ...(n > 1 ? [N('1人あたり', s / n, '', 2, true)] : [])]; } },
  { id: 'gas', g: 'くらし', n: 'ガソリン代', d: '距離と燃費から。割り勘も', f: [F('d', 'num', '距離', { u: 'km' }), F('rt', 'seg', '', { opts: [['1', '片道'], ['2', '往復']], def: '1' }), F('e', 'num', '燃費', { u: 'km/L', def: '15' }), F('p', 'num', 'ガソリンの値段', { u: '円/L', def: '170' }), F('toll', 'num', '高速・駐車場代', { u: '円', ph: 'なくてもOK' }), F('n', 'num', '人数', { u: '人', def: '1' })],
    c: v => { if (!v.d || !v.e) return null; const L = v.d * +v.rt / v.e, g = L * (v.p || 0), t = g + (v.toll || 0), n = Math.max(1, v.n || 1); return [Y('ガソリン代', g, true), N('使うガソリン', L, 'L', 1), ...(v.toll ? [Y('合計', t)] : []), ...(n > 1 ? [Y('1人あたり', Math.ceil(t / n), true)] : [])]; } },
  { id: 'bmi', g: 'くらし', n: 'BMI・標準体重', d: '身長と体重から', f: [F('h', 'num', '身長', { u: 'cm' }), F('w', 'num', '体重', { u: 'kg', ph: 'なくてもOK' })],
    c: v => { if (!v.h) return null; const m = v.h / 100, r = []; if (v.w) { const b = v.w / m / m; r.push(N('BMI', b, '', 1, true), S('判定', b < 18.5 ? 'やせ' : b < 25 ? 'ふつう' : b < 30 ? '肥満(1度)' : b < 35 ? '肥満(2度)' : b < 40 ? '肥満(3度)' : '肥満(4度)')); } r.push(N('標準体重(BMI22)', 22 * m * m, 'kg', 1), S('ふつうの範囲', `${fmt(18.5 * m * m, 1)}〜${fmt(25 * m * m, 1)}kg`)); return r; } },
  /* けいさん */
  { id: 'pct', g: 'けいさん', n: 'パーセント', d: '○%は？ 何%？ 何%ふえた？', f: [F('m', 'seg', '', { opts: [['of', 'Aの B%は'], ['what', 'AはBの何%'], ['chg', '何%変わった'], ['up', 'B%ふやす・へらす']], def: 'of' }), F('a', 'num', v => ({ of: 'A(もとの数)', what: 'A', chg: '前の数', up: 'もとの数' })[v.m]), F('b', 'num', v => ({ of: 'B(%)', what: 'B(全体)', chg: '後の数', up: 'B(%)' })[v.m])],
    c: v => {
      const a = v.a, b = v.b; if (a == null || b == null) return null;
      if (v.m === 'of') return [N(`${fmt(a)}の${fmt(b)}%`, a * b / 100, '', 4, true)];
      if (v.m === 'what') return b ? [N(`${fmt(a)}は${fmt(b)}の`, a / b * 100, '%', 2, true)] : null;
      if (v.m === 'chg') { if (!a) return null; const p = (b - a) / a * 100; return [N(p >= 0 ? 'ふえた' : 'へった', Math.abs(p), '%', 2, true), N('差', b - a, '', 4), N('倍率', b / a, '倍', 4)]; }
      return [N(`${fmt(b)}%ふやすと`, a * (1 + b / 100), '', 4, true), N(`${fmt(b)}%へらすと`, a * (1 - b / 100), '', 4, true)];
    } },
  { id: 'round', g: 'けいさん', n: '端数のまるめ', d: '切り上げ・切り捨て・四捨五入', f: [F('a', 'num', '数'), F('u', 'seg', '単位', { opts: [['0.1', '0.1'], ['1', '1'], ['10', '10'], ['100', '100'], ['1000', '1000'], ['10000', '1万']], def: '100' })],
    c: v => { if (v.a == null) return null; const u = +v.u, f = g => clean(g(clean(v.a / u)) * u); return [N('切り上げ', f(Math.ceil), '', 4, true), N('切り捨て', f(Math.floor), '', 4, true), N('四捨五入', f(Math.round), '', 4, true)]; } },
  { id: 'ratio', g: 'けいさん', n: '比(たすきがけ)', d: 'A : B = C : ? を出す', f: [F('a', 'num', 'A'), F('b', 'num', 'B'), F('c', 'num', 'C')],
    c: v => (v.a && v.b != null && v.c != null ? [N(`${fmt(v.a)} : ${fmt(v.b)} = ${fmt(v.c)} : ?`, v.b * v.c / v.a, '', 4, true), N('何倍', v.c / v.a, '倍', 4)] : null) },
  { id: 'stats', g: 'けいさん', n: '合計・平均', d: 'たくさんの数をまとめて', f: [F('t', 'text', '数(改行・スペース・カンマで区切る)', { ph: '120\n340\n98' })],
    c: v => { const a = String(v.t || '').split(/[\n,、，\s]+/).map(evalStr).filter(x => x != null && Number.isFinite(x)); if (!a.length) return null; const s = a.reduce((x, y) => x + y, 0), o = [...a].sort((x, y) => x - y), md = o.length % 2 ? o[(o.length - 1) / 2] : (o[o.length / 2 - 1] + o[o.length / 2]) / 2; return [N('合計', s, '', 4, true), N('平均', s / a.length, '', 4, true), N('個数', a.length, '個', 0), N('いちばん大きい', o[o.length - 1], '', 4), N('いちばん小さい', o[0], '', 4), N('まん中(中央値)', md, '', 4)]; } },
  { id: 'recipe', g: 'けいさん', n: 'レシピの分量', d: '2人分を5人分に、など', f: [F('a', 'num', 'もとの人数', { u: '人分', def: '2' }), F('b', 'num', '作りたい人数', { u: '人分', def: '4' }), F('t', 'text', '材料(1行に1つ)', { ph: '豚肉 200g\nしょうゆ 大さじ2\n砂糖 小さじ1/2' })],
    c: v => { if (!v.a || !v.b) return null; const k = v.b / v.a, out = String(v.t || '').split('\n').filter(s => s.trim()).map(s => s.normalize('NFKC').replace(/(\d+(?:\.\d+)?)(?:\/(\d+))?/g, (_, x, y) => fmt(clean((+x / (y ? +y : 1)) * k), 1))); return [N('何倍', k, '倍', 3, true), ...out.map(s => ({ l: '', v: s, ln: true })), ...(out.length ? [{ l: 'ぜんぶコピー', v: 'タップ', c: out.join('\n') }] : [])]; } },
  /* 日付・時間 */
  { id: 'dayafter', g: '日付・時間', n: '○日後は何日？', d: '90日後、3か月前など', f: [F('d', 'date', 'もとの日', { def: 'today' }), F('n', 'num', 'どれだけ', { def: '30' }), F('u', 'seg', '', { opts: [['d', '日'], ['w', '週間'], ['m', 'か月'], ['y', '年']], def: 'd' }), F('s', 'seg', '', { opts: [['1', '後'], ['-1', '前']], def: '1' })],
    c: v => { const d = pd(v.d); if (!d || v.n == null) return null; const n = Math.round(v.n) * +v.s, r = v.u === 'd' ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + n) : v.u === 'w' ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + n * 7) : addMonths(d, v.u === 'm' ? n : n * 12), t = dayDiff(new Date(), r); return [S('その日は', dstr(r), true), S('和暦', wareki(r)), S('今日から', t === 0 ? '今日' : t > 0 ? `${fmt(t)}日後` : `${fmt(-t)}日前`)]; } },
  { id: 'between', g: '日付・時間', n: 'あと何日・何日間', d: '2つの日のあいだ。平日の数も', f: [F('a', 'date', 'はじめの日', { def: 'today' }), F('b', 'date', 'おわりの日'), F('inc', 'seg', '', { opts: [['0', 'はじめの日を数えない'], ['1', 'はじめの日も数える']], def: '0' })],
    c: v => {
      let a = pd(v.a), b = pd(v.b); if (!a || !b) return null; const neg = b < a; if (neg) [a, b] = [b, a];
      const n = dayDiff(a, b) + +v.inc, [y, m, d] = ymd(a, b); let wd = 0;
      if (n < 80000) for (let x = new Date(a.getFullYear(), a.getMonth(), a.getDate() + (+v.inc ? 0 : 1)); x <= b; x.setDate(x.getDate() + 1)) if (x.getDay() % 6) wd++;
      return [N(neg ? '日数(さかのぼって)' : '日数', n, '日', 0, true), S('週であらわすと', `${fmt(Math.floor(n / 7))}週と${n % 7}日`), S('年・月・日で', `${y ? y + '年' : ''}${m ? m + 'か月' : ''}${d}日`), N('平日(土日をのぞく)', wd, '日', 0), N('時間にすると', n * 24, '時間', 0)];
    } },
  { id: 'birth', g: '日付・時間', n: '年齢・誕生日', d: '何歳何か月、生まれて何日、次の誕生日まで', f: [F('b', 'date', '生年月日', { def: '2000-01-01' }), F('t', 'date', 'いつの時点で', { def: 'today' })],
    c: v => {
      const b = pd(v.b), t = pd(v.t) || pd(today()); if (!b || b > t) return null; const [y, m, d] = ymd(b, t);
      let nx = new Date(t.getFullYear(), b.getMonth(), b.getDate()); if (nx < t) nx = new Date(t.getFullYear() + 1, b.getMonth(), b.getDate()); const left = dayDiff(t, nx);
      return [S('年齢', `${y}歳${m}か月${d}日`, true), N('生まれてから', dayDiff(b, t), '日目', 0), S('次の誕生日まで', left ? `あと${left}日(${y + 1}歳)` : '今日が誕生日です'), S('生まれた日', dstr(b)), S('和暦', wareki(b)), S('干支', eto(b.getFullYear())), S('星座', seiza(b))];
    } },
  { id: 'wareki', g: '日付・時間', n: '和暦・西暦', d: '令和・平成・昭和、干支も', f: [F('m', 'seg', '', { opts: [['w', '西暦 → 和暦'], ['j', '和暦 → 西暦']], def: 'w' }), F('e', 'seg', '元号', { opts: [['令和', '令和'], ['平成', '平成'], ['昭和', '昭和'], ['大正', '大正']], def: '平成', show: v => v.m === 'j' }), F('y', 'num', '年', { u: '年', def: '2000' })],
    c: v => {
      if (!v.y) return null; const E = { 令和: 2019, 平成: 1989, 昭和: 1926, 大正: 1912 }, Y0 = v.m === 'j' ? E[v.e] + Math.round(v.y) - 1 : Math.round(v.y), now = new Date().getFullYear();
      const ws = [...new Set([wareki(new Date(Y0, 0, 1)), wareki(new Date(Y0, 11, 31))])].filter(Boolean).join(' / ');
      return [S(v.m === 'j' ? '西暦' : '和暦', v.m === 'j' ? `${Y0}年` : ws || '—', true), ...(v.m === 'j' ? [S('和暦', ws)] : []), S('干支', eto(Y0)), S('その年に生まれた人は', `今年${now - Y0}歳になる`)];
    } },
  { id: 'work', g: '日付・時間', n: '働いた時間・給料', d: 'はじめ〜おわり、休けい、深夜も', f: [F('s', 'time', 'はじめ', { def: '09:00' }), F('e', 'time', 'おわり', { def: '18:00' }), F('b', 'num', '休けい', { u: '分', def: '60' }), F('w', 'num', '時給', { u: '円', ph: 'なくてもOK' }), F('n', 'seg', '深夜(22時〜5時)', { opts: [['1', '25%増し'], ['0', '増しなし']], def: '1', show: v => !!v.w })],
    c: v => {
      const tm = s => { const [h, m] = String(s || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
      const s = tm(v.s); let e = tm(v.e); if (s == null || e == null) return null; if (e <= s) e += 1440;
      let night = 0; for (let x = s; x < e; x++) { const q = x % 1440; if (q >= 1320 || q < 300) night++; }
      const work = Math.max(0, e - s - (v.b || 0)), r = [S('働いた時間', hm(work), true), N('時間(10進)', work / 60, '時間', 2)];
      if (night) r.push(S('うち深夜', hm(night))); if (v.w) r.push(Y('給料', v.w * work / 60 + (+v.n ? v.w * 0.25 * night / 60 : 0), true)); return r;
    } },
  { id: 'timesum', g: '日付・時間', n: '時間の足し算', d: '1:30 + 45分 + 2時間…', f: [F('t', 'text', '時間(1行に1つ。1:30、45分、2時間15分 など)', { ph: '1:30\n45分\n2時間15分' }), F('w', 'num', '時給', { u: '円', ph: 'なくてもOK' })],
    c: v => { const L = String(v.t || '').split('\n').map(s => s.trim()).filter(Boolean); if (!L.length) return null; let tot = 0, bad = 0; for (const l of L) { const m = parseHM(l); if (m == null) bad++; else tot += m; } const r = [S('合計', (tot < 0 ? '−' : '') + hm(Math.abs(tot)), true), N('時間(10進)', tot / 60, '時間', 2), N('分にすると', tot, '分', 0)]; if (v.w) r.push(Y('給料', v.w * tot / 60, true)); if (bad) r.push(S('読めなかった行', bad + '行')); return r; } },
  /* お金 */
  { id: 'loan', g: 'お金', n: 'ローン', d: '毎月の返済と利息', f: [F('a', 'num', '借りる金額', { u: '円', ph: '3000万' }), F('r', 'num', '金利(年)', { u: '%', def: '1.5' }), F('y', 'num', '期間', { u: '年', def: '35' }), F('mm', 'num', 'と', { u: 'か月', def: '0' }), F('t', 'seg', '返し方', { opts: [['eq', '毎月同じ額(元利均等)'], ['ep', '元金均等']], def: 'eq' })],
    c: v => { const A = v.a, n = Math.round((v.y || 0) * 12 + (v.mm || 0)); if (!A || n < 1 || n > 1200) return null; const sch = loanSch(A, (v.r || 0) / 1200, n, v.t), tot = sch.reduce((s, x) => s + x.p + x.i, 0); const rows = v.t === 'eq' ? [Y('毎月の返済', sch[0].p + sch[0].i, true)] : [Y('はじめの月', sch[0].p + sch[0].i, true), Y('さいごの月', sch[n - 1].p + sch[n - 1].i)]; rows.push(Y('返す合計', tot), Y('利息の合計', tot - A), { html: yearTable(sch) }); return rows; } },
  { id: 'bunkatsu', g: 'お金', n: '分割払い', d: '月々いくら、手数料はいくら', f: [F('a', 'num', '買う金額', { u: '円' }), F('n', 'num', '回数', { u: '回', def: '12' }), F('r', 'num', '手数料(実質年率)', { u: '%', def: '15' })],
    c: v => { const n = Math.round(v.n || 0); if (!v.a || n < 1 || n > 1200) return null; const sch = loanSch(v.a, (v.r || 0) / 1200, n, 'eq'), m = sch[0].p + sch[0].i, tot = m * n; return [Y('月々', m, true), Y('手数料の合計', tot - v.a), Y('はらう合計', tot), S('', '※ 目安です。カード会社によって少しちがいます')]; } },
  { id: 'goal', g: 'お金', n: '貯金の目標', d: '毎月いくらで、いつ届く？', f: [F('g', 'num', '目標', { u: '円', ph: '50万' }), F('h', 'num', 'いまある', { u: '円', def: '0' }), F('m', 'num', '毎月ためる', { u: '円', ph: 'なくてもOK' }), F('d', 'date', 'いつまでに(なくてもOK)')],
    c: v => {
      if (!v.g) return null; const rem = v.g - (v.h || 0); if (rem <= 0) return [S('', 'もう目標に届いています！', true)]; const r = [Y('あと', rem, true)];
      if (v.m > 0) { const k = Math.ceil(clean(rem / v.m)), at = addMonths(new Date(), k); r.push(S('届くまで', `${Math.floor(k / 12) ? Math.floor(k / 12) + '年' : ''}${k % 12 ? (k % 12) + 'か月' : ''}`), S('届くころ', `${at.getFullYear()}年${at.getMonth() + 1}月`)); }
      const d = pd(v.d), t = pd(today()); if (d && d > t) { const [yy, mm] = ymd(t, d), months = Math.max(1, yy * 12 + mm); r.push(Y('期限までに毎月', Math.ceil(rem / months), true), Y('1日あたり', Math.ceil(rem / dayDiff(t, d)))); }
      return r;
    } },
  { id: 'tsumi', g: 'お金', n: 'つみたて(ふやす)', d: '毎月つみたてて、何年でいくら', f: [F('m', 'num', '毎月', { u: '円', def: '30000' }), F('y', 'num', '期間', { u: '年', def: '20' }), F('r', 'num', '増える率(年)', { u: '%', def: '3' }), F('i', 'num', 'はじめにある額', { u: '円', def: '0' })],
    c: v => {
      const n = Math.round((v.y || 0) * 12); if (n < 1 || n > 1200 || (!v.m && !v.i)) return null; const r = (v.r || 0) / 1200; let b = v.i || 0, rows = '';
      for (let k = 1; k <= n; k++) { b = b * (1 + r) + (v.m || 0); if (k % 12 === 0 || k === n) rows += `<tr><td>${Math.ceil(k / 12)}年目</td><td>${fmt(Math.round((v.i || 0) + (v.m || 0) * k), 0)}</td><td>${fmt(Math.round(b), 0)}</td></tr>`; }
      const pr = (v.i || 0) + (v.m || 0) * n; return [Y('さいごの額', b, true), Y('入れたお金(元本)', pr), Y('ふえた分', b - pr), { html: `<details><summary>1年ごとの表</summary><table class="tbl"><tr><th>年</th><th>元本</th><th>合計</th></tr>${rows}</table></details>` }, S('', '※ 目安です。税金は入れていません')];
    } },
  { id: 'kyuyo', g: 'お金', n: '時給 → 月給・年収', d: '時給と働く時間から', f: [F('w', 'num', '時給', { u: '円' }), F('h', 'num', '1日の時間', { u: '時間', def: '8' }), F('d', 'num', '週の日数', { u: '日', def: '5' })],
    c: v => { if (!v.w || !v.h || !v.d) return null; const day = v.w * v.h, wk = day * v.d; return [Y('日給', day), Y('週給', wk), Y('月給(目安)', wk * 52 / 12, true), Y('年収(目安)', wk * 52, true)]; } },
  /* 単位 */
  { id: 'u_temp', g: '単位', n: '温度', d: '℃・℉・K', f: [F('x', 'num', '温度', { def: '25' }), F('u', 'seg', '', { opts: [['C', '℃'], ['F', '℉'], ['K', 'K']], def: 'C' })],
    c: v => { if (v.x == null) return null; const c = v.u === 'C' ? v.x : v.u === 'F' ? (v.x - 32) * 5 / 9 : v.x - 273.15; return [{ ...N('℃', c, '℃', 2, v.u !== 'C'), hl: v.u === 'C' }, { ...N('℉', c * 9 / 5 + 32, '℉', 2, v.u !== 'F'), hl: v.u === 'F' }, { ...N('K', c + 273.15, 'K', 2), hl: v.u === 'K' }]; } },
];
const UL = {
  len: ['長さ', 'cm・インチ・フィート・尺', 'cm', [['mm', 1e-3], ['cm', 0.01], ['m', 1], ['km', 1e3], ['インチ', 0.0254], ['フィート', 0.3048], ['ヤード', 0.9144], ['マイル', 1609.344], ['海里', 1852], ['寸', 1 / 33], ['尺', 10 / 33], ['間', 60 / 33]]],
  wt: ['重さ', 'kg・ポンド・オンス', 'kg', [['mg', 1e-6], ['g', 1e-3], ['kg', 1], ['t', 1000], ['オンス', 0.028349523125], ['ポンド', 0.45359237], ['カラット', 2e-4], ['匁', 0.00375], ['斤', 0.6], ['貫', 3.75]]],
  area: ['広さ', '㎡・坪・畳・エーカー', '㎡', [['㎠', 1e-4], ['㎡', 1], ['坪', 400 / 121], ['畳(1.62㎡)', 1.62], ['アール', 100], ['ヘクタール', 1e4], ['㎢', 1e6], ['平方フィート', 0.09290304], ['エーカー', 4046.8564224]]],
  vol: ['かさ・料理', 'L・カップ・大さじ・合', 'mL', [['mL(cc)', 1], ['L', 1000], ['㎥', 1e6], ['小さじ', 5], ['大さじ', 15], ['カップ', 200], ['合', 180.39], ['升', 1803.9], ['液量オンス(米)', 29.5735295625], ['ガロン(米)', 3785.411784]]],
  spd: ['速さ', 'km/h・m/s・マイル・ノット', 'km/h', [['km/h', 1 / 3.6], ['m/s', 1], ['mph', 0.44704], ['ノット', 1852 / 3600], ['マッハ', 340.3]]],
  time: ['時間の単位', '秒・分・時間・日・週', '時間', [['秒', 1], ['分', 60], ['時間', 3600], ['日', 86400], ['週', 604800], ['月(30日)', 2592000], ['年(365日)', 31536000]]],
  data: ['データ量', 'KB・MB・GB・TB', 'GB', [['B', 1], ['KB', 1024], ['MB', 1024 ** 2], ['GB', 1024 ** 3], ['TB', 1024 ** 4]]],
};
Object.entries(UL).forEach(([k, [n, d, def, list]]) => TOOLS.push({ id: 'u_' + k, g: '単位', n, d, f: [F('x', 'num', '数', { def: '1' }), F('u', 'sel', '単位', { opts: list.map(([a]) => [a, a]), def })], c: v => { if (v.x == null) return null; const it = list.find(([a]) => a === v.u) || list[0], base = it[1] * v.x; return list.map(([a, f]) => ({ ...N(a, base / f, '', 6), hl: a === it[0] })); } }));
const TBY = Object.fromEntries(TOOLS.map(t => [t.id, t]));
const GROUPS = ['くらし', 'けいさん', '日付・時間', 'お金', '単位'];

const renderTools = () => {
  const q = $('#tq').value.trim(), m = t => !q || (t.n + t.d + t.g).includes(q);
  const card = t => `<button class="tcard" data-tool="${t.id}"><b>${esc(t.n)}</b><small>${esc(t.d)}</small>${ST.fav.includes(t.id) ? '<i>★</i>' : ''}</button>`;
  const fav = ST.fav.map(id => TBY[id]).filter(t => t && m(t));
  $('#tlist').innerHTML = (fav.length ? `<h3>よく使う</h3><div class="tgrid">${fav.map(card).join('')}</div>` : '')
    + GROUPS.map(g => { const L = TOOLS.filter(t => t.g === g && m(t)); return L.length ? `<h3>${g}</h3><div class="tgrid">${L.map(card).join('')}</div>` : ''; }).join('')
    + (q && !TOOLS.some(m) ? '<p class="empty">見つかりません</p>' : '') + (q ? '' : '<p class="note">ツールを開いて ☆ を押すと「よく使う」と電卓の下に並びます。数の欄には 1200×3 や 2万5000 のような式も書けます。</p>');
};
$('#tq').addEventListener('input', renderTools);
$('#tlist').addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) openTool(b.dataset.tool); });

let PT = null;
const tv = () => (ST.tools[PT.id] ||= {});
const defOf = f => (f.def === 'today' ? today() : f.def ?? '');
const getV = () => { const v = {}, vals = tv(); for (const f of PT.f) { const s = vals[f.k] ?? defOf(f); if (f.t === 'num') { const n = evalStr(s); v[f.k] = n == null || Number.isNaN(n) ? null : n; } else v[f.k] = s; } return v; };
const fieldHtml = (f, v) => {
  const l = typeof f.l === 'function' ? f.l(v) : f.l, val = tv()[f.k] ?? defOf(f), hide = f.show && !f.show(v) ? ' hide' : '', lab = l ? `<span class="fl">${esc(l)}</span>` : '';
  if (f.t === 'seg') return `<div class="fld${hide}" data-f="${f.k}">${lab}<div class="seg">${f.opts.map(([a, b]) => `<button data-a="seg" data-k="${f.k}" data-v="${esc(a)}" class="${String(val) === a ? 'on' : ''}">${esc(b)}</button>`).join('')}</div></div>`;
  if (f.t === 'sel') return `<label class="fld${hide}" data-f="${f.k}">${lab}<select data-k="${f.k}">${f.opts.map(([a, b]) => `<option value="${esc(a)}"${String(val) === a ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select></label>`;
  if (f.t === 'text') return `<label class="fld${hide}" data-f="${f.k}">${lab}<textarea data-k="${f.k}" rows="5" placeholder="${esc(f.ph || '')}">${esc(val)}</textarea></label>`;
  const at = f.t === 'num' ? 'type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done"' : `type="${f.t}"`;
  return `<label class="fld${hide}" data-f="${f.k}">${lab}<div class="inb"><input ${at} data-k="${f.k}" value="${esc(val)}" placeholder="${esc(f.ph || '')}">${f.u ? `<i>${esc(f.u)}</i>` : ''}</div>${f.t === 'num' ? '<small class="fx"></small>' : ''}</label>`;
};
const resRow = r => {
  if (r.html) return r.html;
  const c = r.c ?? (r.n != null ? raw(r.n) : r.v);
  return `<div class="res${r.big ? ' big' : ''}${r.hl ? ' hl' : ''}${r.ln ? ' ln' : ''}" data-c="${esc(c)}"><span>${esc(r.l)}</span><b>${esc(r.v)}</b>${r.n != null ? `<button class="tc" data-a="tocalc" data-n="${raw(r.n)}">電卓へ</button>` : ''}</div>`;
};
const recalc = () => {
  const v = getV();
  PT.f.forEach(f => {
    const el = $(`#pBody [data-f="${f.k}"]`); if (!el) return;
    if (f.show) el.classList.toggle('hide', !f.show(v));
    if (typeof f.l === 'function') { const lb = el.querySelector('.fl'); if (lb) lb.textContent = f.l(v); }
    if (f.t === 'num') { const s = tv()[f.k] ?? defOf(f), n = evalStr(s), sm = el.querySelector('.fx'); sm.textContent = s && Number.isNaN(n) ? '読めない式です' : hasOp(s) && n != null ? '= ' + fmt(n) : ''; sm.classList.toggle('bad', !!(s && Number.isNaN(n))); }
  });
  let rows = null; try { rows = PT.c(v); } catch (e) { console.error(e); }
  $('#res').innerHTML = rows && rows.length ? rows.map(resRow).join('') : '<p class="empty">数字を入れると、ここに答えが出ます</p>';
};
const renderPanel = () => {
  const on = ST.fav.includes(PT.id); $('#pFav').classList.toggle('on', on); $('#pFav').textContent = on ? '★' : '☆';
  const v = getV(); $('#pBody').innerHTML = `<p class="pd">${esc(PT.d)}。答えをタップするとコピーできます。</p><div class="flds">${PT.f.map(f => fieldHtml(f, v)).join('')}</div><div id="res"></div><button class="reset" data-a="reset">入力をはじめにもどす</button>`;
  recalc();
};
const openTool = id => { PT = TBY[id]; if (!PT) return; $('#pTitle').textContent = PT.n; renderPanel(); $('#pBody').scrollTop = 0; if (!$('#panel').classList.contains('on')) { $('#panel').classList.add('on'); history.pushState({ panel: 1 }, ''); } };
const closePanel = () => { $('#panel').classList.remove('on'); PT = null; renderTools(); renderChips(); };
addEventListener('popstate', () => { if ($('#panel').classList.contains('on')) closePanel(); });
$('#pBody').addEventListener('input', e => { const k = e.target.dataset.k; if (!k || !PT) return; tv()[k] = e.target.value; save(); recalc(); });
$('#pBody').addEventListener('change', e => { if (e.target.tagName === 'SELECT' && PT) { tv()[e.target.dataset.k] = e.target.value; save(); recalc(); } });
$('#panel').addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (b) {
    const a = b.dataset.a;
    if (a === 'back') return history.back();
    if (a === 'fav') { const i = ST.fav.indexOf(PT.id); if (i < 0) { ST.fav.push(PT.id); toast('「よく使う」に入れました'); } else ST.fav.splice(i, 1); save(); return renderPanel(); }
    if (a === 'seg') { tv()[b.dataset.k] = b.dataset.v; save(); return renderPanel(); }
    if (a === 'reset') { delete ST.tools[PT.id]; save(); return renderPanel(); }
    if (a === 'tocalc') { const n = parseFloat(b.dataset.n); history.back(); setTab('calc'); useNum(n); toast('電卓に入れました: ' + fmt(n)); return; }
  }
  const r = e.target.closest('.res'); if (r && !window.getSelection().toString()) copy(r.dataset.c);
});

/* ---------- メモ計算 ---------- */
const newSheet = name => ({ id: uid(), name, budget: '', rows: [0, 1, 2].map(() => ({ id: uid(), l: '', a: '', s: 1 })) });
const curSheet = () => { if (!ST.sheets.length) ST.sheets.push(newSheet('家計メモ')); let s = ST.sheets.find(x => x.id === ST.cur); if (!s) { s = ST.sheets[0]; ST.cur = s.id; } return s; };
const rowHtml = r => `<div class="mrow" data-id="${r.id}"><button class="sg ${r.s < 0 ? 'neg' : ''}" data-a="rsg" aria-label="プラスとマイナスを切りかえ">${r.s < 0 ? '−' : '＋'}</button><input class="ml" data-f="l" value="${esc(r.l)}" placeholder="なまえ" enterkeyhint="next"><div class="mav"><input class="ma" data-f="a" inputmode="decimal" value="${esc(r.a)}" placeholder="0" autocomplete="off" enterkeyhint="next"><small></small></div><button class="rx" data-a="rdel" aria-label="この行を消す">×</button></div>`;
const renderMemo = () => {
  const s = curSheet();
  $('#vMemo').innerHTML = `<div class="stabs">${ST.sheets.map(x => `<button data-a="ssel" data-v="${x.id}" class="${x.id === s.id ? 'on' : ''}">${esc(x.name || 'メモ')}</button>`).join('')}<button data-a="sadd">＋ 新しいメモ</button></div>
  <div class="mbody"><div class="shead"><input id="sname" value="${esc(s.name)}" placeholder="メモの名前"><button data-a="smenu" class="ib" aria-label="メニュー">…</button></div>
  <label class="bud"><span>予算</span><input id="sbud" inputmode="decimal" value="${esc(s.budget)}" placeholder="なくてもOK" autocomplete="off"></label>
  <div id="mrows">${s.rows.map(rowHtml).join('')}</div>
  <button class="addrow" data-a="radd">＋ 行をふやす</button>
  <p class="note">金額には式も書けます(例: 1200×3、2万5000)。左の ＋/− で、入るお金・出るお金を切りかえ。合計をタップするとコピー。</p></div>
  <div id="msum"></div>`;
  memoSum();
};
const sheetTotal = s => { let pl = 0, mi = 0; s.rows.forEach(r => { const n = evalStr(r.a); if (n == null || !Number.isFinite(n)) return; if (r.s < 0) mi += n; else pl += n; }); return { pl, mi, tot: pl - mi }; };
const memoSum = () => {
  const s = curSheet();
  $$('#mrows .mrow').forEach(el => { const r = s.rows.find(x => x.id === el.dataset.id), sm = el.querySelector('small'); if (!r) return; const n = evalStr(r.a); sm.className = ''; sm.textContent = n == null ? '' : Number.isNaN(n) ? '読めない式です' : hasOp(r.a) ? '= ' + fmt(n) : ''; if (Number.isNaN(n)) sm.className = 'bad'; });
  const { pl, mi, tot } = sheetTotal(s), b = evalStr(s.budget);
  $('#msum').innerHTML = `<div class="tot" data-a="mcopy"><span>合計</span><b>${fmt(tot)}</b></div><div class="sub2">${mi ? `<span>＋ ${fmt(pl)}</span><span>− ${fmt(mi)}</span>` : ''}${b != null && Number.isFinite(b) ? `<span class="${b - tot < 0 ? 'bad' : 'ok'}">予算の残り ${fmt(b - tot)}</span>` : ''}</div><div class="sbtns"><button data-a="mtext">ぜんぶコピー</button><button data-a="mcalc">電卓へ</button></div>`;
};
const sheetText = s => s.rows.filter(r => r.l || r.a).map(r => `${r.s < 0 ? '−' : ''}${r.l || '(なし)'}  ${r.a}`).join('\n') + `\n合計  ${fmt(sheetTotal(s).tot)}`;
const vm = $('#vMemo');
vm.addEventListener('input', e => {
  const s = curSheet(), t = e.target;
  if (t.id === 'sname') { s.name = t.value; const b = $('.stabs .on', vm); if (b) b.textContent = t.value || 'メモ'; }
  else if (t.id === 'sbud') s.budget = t.value;
  else if (t.dataset.f) { const r = s.rows.find(x => x.id === t.closest('.mrow').dataset.id); if (r) r[t.dataset.f] = t.value; }
  save(); memoSum();
});
vm.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.dataset.f) return; e.preventDefault();
  const row = e.target.closest('.mrow');
  if (e.target.dataset.f === 'l') return row.querySelector('.ma').focus();
  const nx = row.nextElementSibling; if (nx) return nx.querySelector('.ml').focus();
  addRow();
});
const addRow = () => { const s = curSheet(), r = { id: uid(), l: '', a: '', s: 1 }; s.rows.push(r); save(); $('#mrows').insertAdjacentHTML('beforeend', rowHtml(r)); memoSum(); $(`#mrows [data-id="${r.id}"] .ml`).focus(); };
vm.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return; const s = curSheet(), a = b.dataset.a;
  if (a === 'ssel') { ST.cur = b.dataset.v; save(); return renderMemo(); }
  if (a === 'sadd') { const n = await ask('新しいメモの名前', '', '例: 旅行の費用'); if (n == null) return; const x = newSheet(n.trim() || 'メモ'); ST.sheets.push(x); ST.cur = x.id; save(); return renderMemo(); }
  if (a === 'radd') return addRow();
  if (a === 'rsg' || a === 'rdel') {
    const id = b.closest('.mrow').dataset.id, r = s.rows.find(x => x.id === id); if (!r) return;
    if (a === 'rsg') { r.s = r.s < 0 ? 1 : -1; b.classList.toggle('neg', r.s < 0); b.textContent = r.s < 0 ? '−' : '＋'; }
    else { if (s.rows.length > 1) { s.rows = s.rows.filter(x => x !== r); b.closest('.mrow').remove(); } else { Object.assign(r, { l: '', a: '', s: 1 }); renderMemo(); } }
    save(); return memoSum();
  }
  if (a === 'mcopy') return copy(raw(sheetTotal(s).tot));
  if (a === 'mtext') return copy(sheetText(s));
  if (a === 'mcalc') { setTab('calc'); useNum(sheetTotal(s).tot); return toast('電卓に入れました'); }
  if (a === 'smenu') actions(s.name || 'メモ', [
    { n: 'このメモを複製', f: () => { const x = JSON.parse(JSON.stringify(s)); x.id = uid(); x.name = (s.name || 'メモ') + 'のコピー'; x.rows.forEach(r => (r.id = uid())); ST.sheets.push(x); ST.cur = x.id; save(); renderMemo(); } },
    { n: '金額だけ空にする(名前は残す)', f: () => { s.rows.forEach(r => (r.a = '')); save(); renderMemo(); } },
    { n: 'ぜんぶの行を消す', f: () => { s.rows = newSheet('').rows; save(); renderMemo(); } },
    { n: 'このメモを消す', danger: true, f: () => actions(`「${s.name || 'メモ'}」を消しますか？`, [{ n: '消す', danger: true, f: () => { ST.sheets = ST.sheets.filter(x => x !== s); ST.cur = null; save(); renderMemo(); } }]) },
  ]);
});

/* ---------- 数の欄の上に出る + − × ÷ ボタン ---------- */
const ob = $('#ops'); let obT = null;
const placeOb = () => { if (!obT) return; const vv = window.visualViewport; ob.style.top = ((vv ? vv.offsetTop + vv.height : innerHeight) - ob.offsetHeight) + 'px'; };
document.addEventListener('focusin', e => { if (e.target.matches('input[inputmode=decimal]') && !e.target.closest('#sheet')) { obT = e.target; ob.classList.add('on'); placeOb(); setTimeout(placeOb, 350); } });
document.addEventListener('focusout', e => { if (e.target === obT) setTimeout(() => { if (document.activeElement !== obT) { ob.classList.remove('on'); obT = null; } }, 60); });
if (window.visualViewport) { visualViewport.addEventListener('resize', placeOb); visualViewport.addEventListener('scroll', placeOb); }
ob.addEventListener('pointerdown', e => {
  const b = e.target.closest('button'); if (!b || !obT) return; e.preventDefault();
  if (b.dataset.c === 'done') { obT.blur(); return; }
  const ch = b.dataset.c, s = obT.selectionStart ?? obT.value.length, en = obT.selectionEnd ?? s;
  obT.value = obT.value.slice(0, s) + ch + obT.value.slice(en); obT.setSelectionRange(s + ch.length, s + ch.length); obT.dispatchEvent(new Event('input', { bubbles: true }));
});

/* ---------- タブ ---------- */
const setTab = t => {
  ST.tab = t; save();
  $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $('#vCalc').classList.toggle('on', t === 'calc'); $('#vMemo').classList.toggle('on', t === 'memo'); $('#vTools').classList.toggle('on', t === 'tools');
  if (t === 'memo') renderMemo(); if (t === 'tools') renderTools(); if (t === 'calc') draw();
};
$('#nav').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });

// ホーム画面から開いたとき、iPhoneで下に すき間ができるのを防ぐ(画面の本当の高さに合わせる)
const fitH = () => {
  const sa = navigator.standalone || matchMedia('(display-mode: standalone)').matches, port = innerHeight > innerWidth;
  const H = sa && port && screen.height > innerHeight && screen.height - innerHeight < 160 && !(obT) ? screen.height : innerHeight;
  document.documentElement.style.setProperty('--H', H + 'px');
};
fitH(); addEventListener('resize', fitH); addEventListener('orientationchange', () => setTimeout(fitH, 300));
renderChips(); renderHist(); draw(); setTab(ST.tab || 'calc');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
