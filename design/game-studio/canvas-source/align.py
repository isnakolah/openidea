"""Measures how well the built screens line up. Run it through build.py:

  python3 build.py align                       every screen
  python3 build.py align --module s_work       one module's screens
  python3 build.py align Landing Main          only these (add -v to see what was silenced and why)

It opens each preview page in headless Chrome, reads the real boxes and prints what is off. It changes nothing.
Kinds of finding:
  ragged   lines of one kind in a stack whose n-th part starts at a different x on each line (neither left, right nor centre agrees)
  near     edges 1 to 3 px apart that look meant to be one line: lefts under each other, rights of numbers, tops or bottoms side by side;
           and "page edge": a page that starts or ends up to 12 px away from the section row above it
  likes    cards or columns of one kind in a row whose heights, inner blocks or buttons do not sit level
  mark     an icon, chip or avatar more than 1.5 px off the middle of the first line of the words beside it
  gaps     three or more equal siblings with unequal space between them
A deliberate case: put data-al="free: why" on the container (kit.free("why") writes it). It is counted, not listed.
"""
import concurrent.futures, html, json, os, re, subprocess, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PRE = os.path.join(HERE, "preview")
CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")  # set CHROME on another machine
# headless Chrome keeps 87 px of the window for itself when it does not take a picture (measure() adds them)
KINDS = ("ragged", "near", "likes", "mark", "gaps")

JS = r"""
(() => {
const out = [], R = Math.round, r1 = x => Math.round(x * 10) / 10, vw = innerWidth, vh = innerHeight;
const SKIP = '.sr,.mpx,.wvx,.msg.you,.gd,.gz,script,style,option';
const cs = new Map(), css = e => { let c = cs.get(e); if (!c) cs.set(e, c = getComputedStyle(e)); return c };
const vis = new Map();
function seen(e) {                                   // drawn, and not cut away by a parent that hides its overflow
  if (vis.has(e)) return vis.get(e);
  let v = !e.matches(SKIP), b = e.getBoundingClientRect(), c = css(e);
  if (v) v = c.display !== 'none' && c.visibility === 'visible' && +c.opacity > .05 && (c.display === 'contents' || (b.width > .5 && b.height > .5)) && b.left < vw && b.top < vh && b.right > 0 && b.bottom > 0;
  if (v) for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
    const pc = css(p); if (pc.overflow === 'visible' && pc.overflowY === 'visible') continue;
    const q = p.getBoundingClientRect(); if (b.left >= q.right - 1 || b.right <= q.left + 1 || b.top >= q.bottom - 1 || b.bottom <= q.top + 1) { v = false; break }
  }
  vis.set(e, v); return v }
const abs = e => ['absolute', 'fixed'].includes(css(e).position);
const clear = s => s === 'transparent' || /, 0\)$/.test(s) || /\/ 0\)$/.test(s);
const art = e => e.namespaceURI === 'http://www.w3.org/2000/svg' || /^(IMG|INPUT|CANVAS|VIDEO|TEXTAREA)$/.test(e.tagName);
function boxed(e) {                                  // has an outline or a fill of its own
  if (/^(TD|TH|TR)$/.test(e.tagName)) return false;
  const c = css(e); let n = 0;
  for (const s of ['Top', 'Right', 'Bottom', 'Left']) if (parseFloat(c['border' + s + 'Width']) > 0 && c['border' + s + 'Style'] !== 'none' && !clear(c['border' + s + 'Color'])) n++;
  return n >= 3 || !clear(c.backgroundColor) || c.backgroundImage !== 'none' || (c.boxShadow !== 'none' && !/^rgba\(0, 0, 0, 0\)/.test(c.boxShadow)) }
const B = b => ({l: b.left, r: b.right, t: b.top, b: b.bottom});
const add = (a, b) => !a ? b : !b ? a : {l: Math.min(a.l, b.l), r: Math.max(a.r, b.r), t: Math.min(a.t, b.t), b: Math.max(a.b, b.b)};
const words = n => n.nodeType === 3 && n.nodeValue.trim() !== '';
function lines(n) { const g = document.createRange(), s = n.nodeValue; g.setStart(n, s.search(/\S/)); g.setEnd(n, s.trimEnd().length); return [...g.getClientRects()].filter(b => b.width > .2) }
const inkM = new Map();
function ink(n) {                                    // what the eye sees of a node: its box if it has one, else its words and marks
  if (n.nodeType === 3) return words(n) ? lines(n).map(B).reduce(add, null) : null;
  if (n.nodeType !== 1 || !seen(n)) return null;
  if (inkM.has(n)) return inkM.get(n);
  let b = null;
  if (art(n) || boxed(n)) b = B(n.getBoundingClientRect());
  else { for (const k of n.childNodes) if (k.nodeType !== 1 || !abs(k)) b = add(b, ink(k));
    if (b && css(n).overflowX !== 'visible') { const q = n.getBoundingClientRect(); b = {l: Math.max(b.l, q.left), r: Math.min(b.r, q.right), t: Math.max(b.t, q.top), b: Math.min(b.b, q.bottom)} } }
  inkM.set(n, b); return b }
function first(n) {                                  // the first line of words in a node
  if (n.nodeType === 3) return words(n) ? B(lines(n)[0] || {left: 0, right: 0, top: 0, bottom: 0}) : null;
  if (n.nodeType !== 1 || !seen(n) || art(n)) return null;
  for (const k of n.childNodes) { if (k.nodeType === 1 && abs(k)) continue; const f = first(k); if (f) return f }
  return null }
const txt = n => (n.nodeType === 3 ? n.nodeValue : n.textContent).replace(/\s+/g, ' ').trim();
const say = n => { const s = txt(n); return s ? '"' + (s.length > 26 ? s.slice(0, 25) + '…' : s) + '"' : '(' + (n.getAttribute && (n.getAttribute('aria-label') || n.tagName.toLowerCase()) || 'mark') + ')' };
const STATE = new Set('on off sel cur pick you fail back blk live done bad need pass none run wait end big'.split(' '));
const cl = e => e.nodeType === 3 ? '' : [...(e.classList || [])].find(c => !STATE.has(c)) || '';
const key = e => e.nodeType === 3 ? '#text' : e.tagName.toLowerCase() + '.' + cl(e);
const kin = e => key(e) + (cl(e) ? '' : '|' + (e.getAttribute('style') || ''));
const nm = e => cl(e) ? '.' + cl(e) : e.tagName.toLowerCase();
function path(e) {
  const p = []; let x = e, lab = '';
  while (x && x !== document.body && p.length < 3) { p.unshift(nm(x)); x = x.parentElement }
  for (x = e; x && x !== document.body; x = x.parentElement) { const a = x.getAttribute('aria-label'); if (a && /^(SECTION|ASIDE|NAV|HEADER|FOOTER|MAIN|DIV|UL)$/.test(x.tagName) && a.length < 40) { lab = '[' + a + '] '; break } }
  return lab + p.join(' > ') }
const free = e => e.closest('[data-al^="free"]');
const said = new Set();
function hit(kind, e, what, nums) {
  const f = free(e), id = [kind, path(e), what, nums].join('|'); if (said.has(id)) return; said.add(id);
  const cls = []; for (let x = e; x && x !== document.body && cls.length < 4; x = x.parentElement) cls.push(...x.classList);
  out.push({kind, path: path(e), what, nums, cls, free: f ? f.getAttribute('data-al').replace(/^free:?\s*/, '') || 'no reason given' : null}) }

// the parts of one line, left to right. side: L parts hang from the left end, R parts from the right end
function parts(e) {
  for (let i = 0; i < 4; i++) { const k = [...e.childNodes].filter(n => words(n) || (n.nodeType === 1 && seen(n))); if (k.length === 1 && k[0].nodeType === 1 && !art(k[0]) && !boxed(k[0]) && !/^t(r|d|body)$/i.test(k[0].tagName)) e = k[0]; else break }
  const c = css(e), d = c.display, res = [];
  const mk = (n, side) => { const b = ink(n); return b && {n, k: key(n), side, ...b} };
  if (/flex|grid|table-row/.test(d)) {
    if (/flex/.test(d) && c.flexDirection.startsWith('column')) return [];
    let side = 'L'; const kids = [...e.childNodes].filter(n => words(n) || (n.nodeType === 1 && !n.matches(SKIP) && css(n).display !== 'none' && !abs(n)));
    kids.forEach((n, i) => {
      if (/flex/.test(d) && i && c.justifyContent === 'space-between' && i === kids.length - 1) side = 'R';
      if (n.nodeType === 1 && /flex/.test(d) && !txt(n) && !boxed(n) && +css(n).flexGrow > 0 && !n.children.length) { side = 'R'; return }
      if (n.nodeType === 1 && i && /flex/.test(d) && n.previousElementSibling && ink(n.previousElementSibling) && css(n).marginLeft !== '0px' && n.getBoundingClientRect().left - n.previousElementSibling.getBoundingClientRect().right > parseFloat(c.columnGap || 0) + 24) side = 'R';
      const p = mk(n, side); if (p) { res.push(p); if (n.nodeType === 1 && /flex/.test(d) && side === 'L' && +css(n).flexGrow > 0) side = 'R' } });
    if (!res.length) return res;
    const row = res.filter(p => p.t < res[0].b && p.b > res[0].t);
    return d.includes('grid') && row.length < res.length ? [] : row }   // a grid of several rows is a list, not a line
  const kids = [...e.childNodes].filter(n => words(n) || (n.nodeType === 1 && seen(n)));
  if (kids.length > 1 && kids[0].nodeType === 1 && (art(kids[0]) || boxed(kids[0])) && css(kids[0]).display.startsWith('inline')) {
    const a = mk(kids[0], 'L'), b = kids.slice(1).map(ink).reduce(add, null), f = kids.slice(1).map(first).find(Boolean);
    if (a && b && f && f.t < a.b && f.b > a.t) return [a, {n: kids[1], k: '#text', side: 'L', ...b, l: f.l}] }
  return [] }
const span = a => Math.max(...a) - Math.min(...a);
const agree = ps => span(ps.map(p => p.l)) <= 1 || span(ps.map(p => p.r)) <= 1 || span(ps.map(p => (p.l + p.r) / 2)) <= 1;
const all = [...document.querySelectorAll('.app *')].filter(e => e.namespaceURI !== 'http://www.w3.org/2000/svg' && seen(e) && !e.closest('svg'));

function groups(par, f) { const m = new Map(); for (const k of par.children) if (seen(k) && !abs(k) && !art(k)) { const q = f(k); m.has(q) ? m.get(q).push(k) : m.set(q, [k]) } return [...m.values()].filter(g => g.length > 1) }
for (const par of [document.querySelector('.app'), ...all]) {
  // ragged: lines of one kind, stacked
  for (const g of groups(par, key)) {
    const bs = g.map(e => e.getBoundingClientRect());
    if (!bs.every((b, i) => !i || b.top >= bs[i - 1].bottom - 2) || css(g[0]).display === 'inline') continue;
    if (bs.some(b => b.height > 96)) continue;       // rows of a page, not lines
    const ps = g.map(parts), done = new Set(), tree = new Set(g.map(e => css(e).paddingLeft)).size > 1;  // a tree: its steps are meant
    if (ps.filter(p => p.length > 1).length < 2) continue;
    for (const side of tree ? ['R'] : ['L', 'R']) {
      const cols = ps.map((p, i) => { const q = p.filter(x => x.side === side); return p.length > 1 ? (side === 'R' ? q.reverse() : q) : [] });
      for (let k = 0; k < 9; k++) {
        const by = new Map();                         // compare only lines made of the same parts up to here
        cols.forEach((c, i) => { if (c.length > k) { const s = c.slice(0, k + 1).map(x => x.k).join(); by.has(s) ? by.get(s).push([c[k], i]) : by.set(s, [[c[k], i]]) } });
        for (const v of by.values()) if (v.length > 1 && !agree(v.map(x => x[0]))) {
          const q = v.map(x => x[0]); if (done.has(side)) continue; done.add(side);
          const end = side === 'R' || span(q.map(p => p.r)) < Math.min(4, span(q.map(p => p.l))), at = q.map(p => R(end ? p.r : p.l));
          hit('ragged', par, nm(g[0]) + ' ×' + v.length + ' ' + q.slice(0, 3).map(p => say(p.n)).join(' | '), 'part ' + (k + 1) + (side === 'R' ? ' from the right' : '') + (end ? ' ends' : ' starts') + ' at x ' + [...new Set(at)].slice(0, 6).join(', ')) } } } }
  // gaps: equal siblings that follow each other directly
  for (const g of groups(par, kin)) {
    if (g.length < 3 || css(g[0]).display === 'inline') continue;
    const pc = css(par), bs = g.map(e => e.getBoundingClientRect());
    for (const ax of ['x', 'y']) {
      const lo = ax === 'x' ? 'left' : 'top', hi = ax === 'x' ? 'right' : 'bottom', cl_ = ax === 'x' ? 'top' : 'left', ch = ax === 'x' ? 'bottom' : 'right', gs = [];
      g.forEach((e, i) => { if (!i) return; const a = bs[i - 1], b = bs[i]; let m = g[i - 1].nextElementSibling; while (m && m !== e && !seen(m) && !m.classList.contains('grow')) m = m.nextElementSibling;
        if (m === e && b[lo] >= a[hi] - 1 && b[cl_] < a[ch] && b[ch] > a[cl_] && !(pc.display === 'block' && [...par.childNodes].some(words))) gs.push([b[lo] - a[hi], R(b[cl_])]) });
      const rows = ax === 'x' ? [...new Set(gs.map(x => x[1]))].map(t => gs.filter(x => x[1] === t)) : [gs];
      for (const gs of rows) if (gs.length > 1 && span(gs.map(x => x[0])) > 1) hit('gaps', par, nm(g[0]) + ' ×' + g.length + ' ' + g.slice(0, 3).map(say).join(' | '), (ax === 'x' ? 'across ' : 'down ') + gs.slice(0, 8).map(x => r1(x[0])).join(', ') + ' px') } }
  // likes: cards of one kind in a row
  for (const g of groups(par, kin)) {
    const rows = []; for (const e of g) { const b = e.getBoundingClientRect(); if (b.width < 80 || b.height < 48 || css(e).display === 'inline') continue;
      const w = rows.find(q => q.every(f => { const c = f.getBoundingClientRect(); return b.left >= c.right - 1 || c.left >= b.right - 1 }) && b.top < q[0].getBoundingClientRect().bottom && b.bottom > q[0].getBoundingClientRect().top); w ? w.push(e) : rows.push([e]) }
    for (const row of rows) if (row.length > 1) {
      const bs = row.map(e => e.getBoundingClientRect()), who = nm(row[0]) + ' ×' + row.length + ' ' + row.slice(0, 3).map(say).join(' | ');
      const box = row.every(boxed), ik = row.map(ink); if (ik.some(b => !b)) continue;
      const level = f => span(ik.map(f)) <= 1;
      if (!level(b => b.t)) { if (!box && (level(b => b.b) || level(b => b.t + b.b) || span(bs.map(b => b.top)) <= 1 && span(bs.map(b => b.bottom)) <= 1)) continue }
      if (!box && !level(b => b.t)) { hit('likes', par, who, 'tops at y ' + ik.map(b => R(b.t)).join(', ')); continue }
      if (box && span(bs.map(b => b.top)) > 1) { if (level(b => b.b) || level(b => b.t + b.b)) continue; hit('likes', par, who, 'tops at y ' + bs.map(b => R(b.top)).join(', ')); continue }
      if (box && span(bs.map(b => b.height)) > 1) hit('likes', par, who, 'heights ' + bs.map(b => R(b.height)).join(', '));
      let lv = row, told = false;
      for (let dp = 0; dp < 4 && lv && !told; dp++) {
        const maps = lv.map(e => { const m = new Map(); for (const k of e.children) if (seen(k) && !abs(k)) { const q = key(k); m.set(q, m.has(q) ? null : k) } return m });
        const seqs = maps.map(m => [...m.keys()]), same = []; for (const q of seqs[0]) { const i = same.length; if (seqs.every(z => z[i] === q) && maps.every(m => m.get(q))) same.push(q); else break }  // the blocks all of them begin with
        if ([...maps[0].keys()].length > 1 && css(lv[0]).display !== 'inline' && !(/flex/.test(css(lv[0]).display) && !css(lv[0]).flexDirection.startsWith('column'))) for (const q of same) {
          if (!maps.every(m => ink(m.get(q)))) continue; const y = maps.map(m => ink(m.get(q)).t);
          if (span(y) > 1) { hit('likes', par, who + ' ' + nm(maps[0].get(q)), 'inner block at y ' + y.map(R).join(', ')); told = true; break } }
        lv = same.length && maps.every(m => m.size === 1) ? maps.map(m => m.get(same[0])) : null }
      const bt = row.map(e => [...e.querySelectorAll('.btn')].filter(seen));
      if (bt[0].length && bt.every(b => b.length)) { const y = bt.map(b => b[b.length - 1].getBoundingClientRect().bottom); if (span(y) > 1) hit('likes', par, who + ' button', 'last button ends at y ' + y.map(R).join(', ')) } } }
}
// mark: a small box or drawing beside words
const strips = e => {
  if (css(e).display !== 'grid') return [parts(e)];
  const it = [...e.children].filter(k => seen(k) && !abs(k)).map(n => ({n, ...(ink(n) || {t: 0, b: 0, l: 0, r: 0})})).filter(p => p.r > p.l), rows = [];
  for (const p of it) { const w = rows[rows.length - 1]; w && p.l >= w[w.length - 1].r - 1 ? w.push(p) : rows.push([p]) } return rows };
for (const e of all) {
  if (!/flex|grid/.test(css(e).display) && [...e.childNodes].some(words)) for (const k of e.children) {
    if (!seen(k) || abs(k) || !(art(k) || boxed(k)) || !css(k).display.startsWith('inline')) continue;
    const b = k.getBoundingClientRect(); if (b.height < 5 || b.height > 30) continue;
    const ln = [...e.childNodes].filter(words).flatMap(lines).filter(q => q.top < b.bottom - 3 && q.bottom > b.top + 3).sort((p, q) => Math.abs(p.left - b.right) - Math.abs(q.left - b.right))[0]; if (!ln) continue;
    const off = (b.top + b.bottom - ln.top - ln.bottom) / 2; if (Math.abs(off) > 1.5) hit('mark', e, nm(k) + ' ' + say(k) + ' in ' + say(e), r1(Math.abs(off)) + ' px too ' + (off > 0 ? 'low' : 'high')) }
  for (const p of strips(e)) for (let i = 0; i + 1 < p.length; i++) for (const [m, w] of [[p[i], p[i + 1]], [p[i + 1], p[i]]]) {
    const isM = m.n.nodeType === 1 && (art(m.n) || boxed(m.n)) && m.b - m.t <= 30 && m.b - m.t >= 5 && m.r - m.l <= 160, isW = w.n.nodeType === 3 || (!art(w.n) && !boxed(w.n));
    if (!isM || !isW) continue;
    const f = first(w.n); if (!f) continue;
    const c = (m.t + m.b) / 2, off = c - (f.t + f.b) / 2;
    if (Math.abs(off) > 1.5 && Math.abs(c - (w.t + w.b) / 2) > 1.5) { hit('mark', e, nm(m.n) + ' ' + say(m.n) + ' by ' + say(w.n), r1(Math.abs(off)) + ' px too ' + (off > 0 ? 'low' : 'high')); break } } }
// near: edges inside one panel or card
const bars = all.filter(e => e.matches('.tb,.sbz,.sp'));
const panels = all.filter(e => boxed(e) && !art(e) && (b => b.width >= 100 && b.height >= 40)(e.getBoundingClientRect()));
for (const pn of [...bars, ...panels]) {
  const at = [];
  const walk = e => { for (const k of e.children) {
    if (!seen(k) || abs(k)) continue;
    if (art(k) || boxed(k)) { const b = B(k.getBoundingClientRect()); if (b.r - b.l > 5 && b.b - b.t > 5) at.push({n: k, box: 1, art: art(k), ...b}); continue }
    if ([...k.childNodes].some(words) && !/flex|grid/.test(css(k).display)) { const b = ink(k); if (b) at.push({n: k, ...b, l: Math.min(...[...k.childNodes].map(first).filter(Boolean).map(f => f.l), b.r)}); continue }
    for (const t of k.childNodes) if (words(t)) at.push({n: t, ...ink(t)});
    walk(k) } };
  walk(pn);
  const starts = (n, last) => { for (let k = n.nodeType === 3 ? n.parentElement : n, c = n; ; c = k, k = k.parentElement) {   // begins (or ends) its row, or is a tall column in one
      if (c !== n || n.nodeType === 3) { const pd = css(k), h = ink(c); if ((/flex/.test(pd.display) && !pd.flexDirection.startsWith('column')) || !/flex|grid|table/.test(pd.display)) {
        const row = [...k.childNodes].filter(z => ink(z) && (z.nodeType === 3 || !abs(z))), i = row.indexOf(c), side = last ? row.slice(i + 1) : row.slice(0, i);
        if (h && h.b - h.t < 40 && side.some(z => { const q = ink(z); return q.t < h.b - 2 && q.b > h.t + 2 })) return false } }
      if (k === pn) return true } };
  const nudge = x => x >= .99 && x <= 3.2, num = a => !a.box && /^[−+-]?[$]?\d[\d.,:]*( ?(%|s|min|px|MB|GB|dB|LUFS|m))?$/.test(txt(a.n)), el = a => a.n.nodeType === 3 ? a.n.parentElement : a.n;
  for (const a of at) { a.s = starts(a.n, false); a.e = starts(a.n, true) }
  const L = new Map(), Rt = new Map();
  for (const a of at) {
    let below = at.filter(b => b !== a && b.t >= a.b - 2 && b.t - a.b <= 40 && b.l < a.r && b.r > a.l); if (below.length) { const t = Math.min(...below.map(b => b.t)); below = below.filter(b => b.t <= t + 2) }
    for (const b of below) {
      if (Math.abs(a.l + a.r - b.l - b.r) <= 2) continue;
      const d = Math.abs(a.l - b.l), q = Math.abs(a.r - b.r);
      if (a.s && b.s && nudge(d) && q > .6 && !(css(el(a)).textAlign === 'right' || css(el(b)).textAlign === 'right')) { const k = [r1(a.l), r1(b.l)].sort().join('/'); L.has(k) ? L.get(k)[2]++ : L.set(k, [a, b, 1]) }
      if (nudge(q) && d > .6 && ((num(a) && num(b)) || (a.e && b.e && a.box && b.box))) { const k = [r1(a.r), r1(b.r)].sort().join('/'); Rt.has(k) ? Rt.get(k)[2]++ : Rt.set(k, [a, b, 1]) } } }
  for (const [k, [a, b, n]] of L) hit('near', pn, 'left edges of ' + say(a.n) + ' and ' + say(b.n), 'x ' + k + (n > 1 ? ', ' + n + ' times' : ''));
  for (const [k, [a, b, n]] of Rt) hit('near', pn, 'right edges of ' + say(a.n) + ' and ' + say(b.n), 'x ' + k + (n > 1 ? ', ' + n + ' times' : ''));
  const bx = at.filter(a => a.box && a.b - a.t >= 14);
  for (const a of bx) for (const b of bx) if (b.l >= a.r - 1 && b.l - a.r <= 40 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > .5 * Math.min(a.b - a.t, b.b - b.t) && Math.abs(a.t + a.b - b.t - b.b) > 1.2) {
    for (const [s, w] of [['t', 'top'], ['b', 'bottom']]) if (nudge(Math.abs(a[s] - b[s]))) { hit('near', pn, w + ' edges of ' + say(a.n) + ' and ' + say(b.n), 'y ' + r1(a[s]) + '/' + r1(b[s])); break } }
}
// near: the page under a section row starts and ends where the row does
const sr = document.querySelector('.scts'), mn = sr && sr.closest('main');
if (mn && seen(sr)) {
  const m = mn.getBoundingClientRect(), low = sr.getBoundingClientRect().bottom, at = [];
  const walk = e => { for (const k of e.childNodes) {
    if (words(k)) { const b = ink(k); b && at.push({n: k, ...b}); continue }
    if (k.nodeType !== 1 || !seen(k) || abs(k) || k.matches('.tool')) continue;      // an adopted tool has edges of its own
    const b = k.getBoundingClientRect(), full = b.left <= m.left + 2 || b.right >= m.right - 2;
    if ((art(k) || boxed(k)) && !full) { at.push({n: k, ...B(b)}); continue }
    if (!art(k) && !k.matches('.dks')) walk(k) } };
  for (let k = sr.nextElementSibling; k; k = k.nextElementSibling) if (seen(k) && !abs(k)) { const b = k.getBoundingClientRect(); boxed(k) && !(b.left <= m.left + 2) ? at.push({n: k, ...B(b)}) : walk(k) }
  const q = at.filter(a => a.t >= low - 1), t = ink(sr.querySelector('.sct')), z = sr.querySelector('.sctt') && ink(sr.querySelector('.sctt'));
  if (q.length && t) { const a = q.reduce((x, y) => y.l < x.l ? y : x), d = Math.abs(a.l - t.l); if (d >= 1 && d <= 12) hit('near', mn, 'page edge: the section row and ' + say(a.n), 'x ' + r1(t.l) + '/' + r1(a.l)) }
  if (q.length && z) { const a = q.reduce((x, y) => y.r > x.r ? y : x), d = Math.abs(a.r - z.r); if (d > 1.5 && d <= 12) hit('near', mn, 'page edge at the right: the section tools and ' + say(a.n), 'x ' + r1(z.r) + '/' + r1(a.r)) }
}
return {w: vw, h: vh, font: document.fonts.check('12px Inter'), out};
})()
"""


def measure(name, w, h, js=JS):
    """Open one preview page, run js in it and return its result. The default reads the boxes."""
    page = open(os.path.join(PRE, name + ".html")).read()
    run = ("<script>addEventListener('load',()=>document.fonts.ready.then(()=>setTimeout(()=>{let r;try{r=" + js.strip() + "}catch(e){r={error:String(e.stack||e)}}"
           "const p=document.createElement('pre');p.id='align-result';p.textContent=JSON.stringify(r);document.body.appendChild(p)},60)))</script>")
    page = page.replace("<head>", f'<head><base href="file://{PRE}/">', 1).replace("</body>", run + "</body>", 1)
    with tempfile.TemporaryDirectory() as td:
        f = os.path.join(td, "page.html")
        open(f, "w").write(page)
        o = subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", f"--user-data-dir={os.path.join(td, 'u')}",
                            f"--window-size={w},{h + 87}", "--virtual-time-budget=6000", "--dump-dom", "file://" + f], capture_output=True, timeout=120, text=True).stdout
    m = re.search(r'<pre id="align-result">(.*?)</pre>', o, flags=re.S)
    if not m:
        return dict(error="the page gave no result")
    return json.loads(html.unescape(m.group(1)))


def report(screens, names, verbose=False):
    """Print the findings of the given screens. Returns {screen: [finding, ...]} without the silenced ones."""
    todo = sorted((s for s in screens if not names or s["name"] in names), key=lambda s: s["module"])
    for n in sorted(set(names) - {s["name"] for s in screens}):
        print(f"no screen {n}")
    with concurrent.futures.ThreadPoolExecutor(5) as ex:
        res = list(ex.map(lambda s: measure(s["name"], s["w"], s["h"]), todo))
    found, total, silent, broken = {}, 0, 0, 0
    lines = []
    for s, r in zip(todo, res):
        if "error" in r:
            print(f"\n{s['name']} ({s['module']}): COULD NOT MEASURE. {r['error']}")
            broken += 1
            continue
        real = sorted((f for f in r["out"] if f["free"] is None), key=lambda f: KINDS.index(f["kind"]))
        quiet = [f for f in r["out"] if f["free"] is not None]
        found[s["name"]] = real
        total += len(real)
        silent += len(quiet)
        by = ", ".join(f"{k} {n}" for k in KINDS for n in [sum(f["kind"] == k for f in real)] if n)
        line = f"{s['name']}: {len(real)}" + (f" ({by})" if by else "") + (f", {len(quiet)} silenced" if quiet else "")
        if (r["w"], r["h"]) != (s["w"], s["h"]):
            line += f" [measured at {r['w']}×{r['h']}, not {s['w']}×{s['h']}]"
        if not r["font"]:
            line += " [without the Inter font]"
        lines.append(line)
        print(f"\n{s['name']} ({s['module']})")
        for f in real:
            print(f"  {f['kind']:<7}{f['path']}: {f['what']} · {f['nums']}")
        if verbose:
            for why in sorted({f["free"] for f in quiet}):
                print(f"  silenced {sum(f['free'] == why for f in quiet)}: {why}")
        print("  = " + line)
    print("\nSummary")
    for ln in lines:
        print("  " + ln)
    print(f"{len(todo)} screens; {total} findings; {silent} silenced" + (f"; {broken} could not be measured" if broken else ""))
    return found
