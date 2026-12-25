"""Counts what a person reads on the built screens. Run it through build.py:

  python3 build.py words                       every screen
  python3 build.py words --module s_loop       one module's screens
  python3 build.py words Game GamePaused       only these (add -v to see the words that were counted)

It opens each preview page in headless Chrome and counts the text that is really drawn: not what is hidden, cut away or under a dialog.
Left out: the app's own frame (title bar, tab row, both rails, status bar), tooltips, accessible names, initials on avatars, and paths,
file names and revisions of the code in code style. Counted: the section row, panels, labels in pictures and maps, text inside adopted tools.
  words    a mark or number is not a word; "2D" and "3D" are
  numbers  counted apart, with their unit: 38 s, 10:12, #31, $3.90, 38.0
  filled   buttons filled with the accent colour
  panel    how many of the words stand in the right panel (the conversation, a task)
"""
import concurrent.futures, statistics

import align

JS = r"""
(() => {
const FRAME = '.tb, nav.tabs, .bd > .sp, .sbz', vw = innerWidth, vh = innerHeight;
document.head.appendChild(Object.assign(document.createElement('style'), {textContent: '*{pointer-events:auto!important}'}));
const cs = new Map(), css = e => { let c = cs.get(e); if (!c) cs.set(e, c = getComputedStyle(e)); return c };
const alpha = s => { const m = /[,/]\s*([\d.]+)\)$/.exec(s); return s === 'transparent' ? 0 : s.startsWith('rgba') || s.includes('/') ? (m ? +m[1] : 1) : 1 };
const covers = e => /^(IMG|VIDEO|CANVAS)$/.test(e.tagName) || alpha(css(e).backgroundColor) >= .2;
function shown(e, r) {                               // the text at this place can be seen: nothing painted lies over it
  const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
  if (r.width < 1 || r.height < 1 || x < 0 || y < 0 || x > vw || y > vh) return false;
  for (let p = e; p; p = p.parentElement) if (+css(p).opacity < .05 || css(p).visibility !== 'visible') return false;
  for (const t of document.elementsFromPoint(x, y)) { if (t === e || e.contains(t) || t.contains(e)) return true; if (covers(t)) return false }
  return false }
const num = /^[#$€~≈<>±+−–-]*\d[\d.,:%×x\/–−-]*(?:[a-z]{1,3}|%)?$/i, path = /[\/\\]|^\w[\w-]*\.\w{1,6}$|^[0-9a-f]{7,40}$|::/;
const words = [], numbers = []; let panel = 0;
function take(text, e) {
  const code = e.closest('.mono, code, pre, kbd') || /mono/i.test(css(e).fontFamily.split(',')[0]);
  let unit = false;                                  // "38 s" is one number
  for (let w of text.split(/[\s·→›]+/)) {
    if (code && path.test(w.replace(/[.,:;'"()]+$/, '').replace(/^['"(]+/, ''))) continue;
    w = w.replace(/^[^\p{L}\p{N}#$€~≈<>±+−–-]+|[^\p{L}\p{N}%]+$/gu, '');
    if (!/[\p{L}\p{N}]/u.test(w)) continue;
    if (unit && /^(s|ms|min|h|m|km|px|dB|Hz|[KMG]B)$/.test(w)) { unit = false; continue }
    unit = num.test(w) && !/^[23]D$/.test(w);
    if (num.test(w) && !/^[23]D$/.test(w)) numbers.push(w); else { words.push(w); if (e.closest('aside.rp')) panel++ } } }
const it = document.createTreeWalker(document.querySelector('.app') || document.body, NodeFilter.SHOW_TEXT);
for (let n; n = it.nextNode();) {
  const e = n.parentElement;
  if (!n.data.trim() || e.closest(FRAME) || e.closest('.sr, .av, script, style, title, desc, defs')) continue;
  const r = document.createRange();                  // word by word: a line may be cut away after a few of them
  let s = ''; for (const m of n.data.matchAll(/\S+/g)) { r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); if (shown(e, r.getClientRects()[0] || r.getBoundingClientRect())) s += ' ' + m[0] }
  take(s, e) }
for (const e of document.querySelectorAll('input, textarea')) if (!e.closest(FRAME) && !/^(checkbox|radio|range|color|hidden)$/.test(e.type) && shown(e, e.getBoundingClientRect())) take(e.value || e.placeholder || '', e);
const p = document.createElement('i'), filled = [];
for (const e of document.querySelectorAll('button, a')) { if (e.closest(FRAME) || !shown(e, e.getBoundingClientRect())) continue;
  e.appendChild(p); p.style.color = 'var(--ac)'; const ac = getComputedStyle(p).color; p.remove();
  if (e.matches('.btn.p') || css(e).backgroundColor === ac) filled.push((e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ')) }
return {words, numbers, filled, panel};
})()
"""


def report(screens, names, verbose=False):
    """Print one line per screen, most words first, and the median. Returns {screen: result}."""
    todo = [s for s in screens if not s["draft"] and (not names or s["name"] in names)]
    for n in sorted(set(names) - {s["name"] for s in screens}):
        print(f"no screen {n}")
    with concurrent.futures.ThreadPoolExecutor(5) as ex:
        res = dict(zip([s["name"] for s in todo], ex.map(lambda s: align.measure(s["name"], s["w"], s["h"], JS), todo)))
    ok = {n: r for n, r in res.items() if "error" not in r}
    print(f"{'screen':<18}{'words':>6}{'numbers':>9}{'filled':>8}{'panel':>7}")
    for n, r in sorted(ok.items(), key=lambda x: -len(x[1]["words"])):
        print(f"{n:<18}{len(r['words']):>6}{len(r['numbers']):>9}{len(r['filled']):>8}{r['panel']:>7}")
        if verbose:
            print("    words:   " + " ".join(r["words"]) + "\n    numbers: " + " ".join(r["numbers"]) + "\n    filled:  " + " | ".join(r["filled"]))
    for n in sorted(set(res) - set(ok)):
        print(f"{n}: COULD NOT MEASURE. {res[n]['error']}")
    if ok:
        med = [statistics.median(v) for v in zip(*[(len(r["words"]), len(r["numbers"]), len(r["filled"]), r["panel"]) for r in ok.values()])]
        print(f"{'median':<18}{med[0]:>6g}{med[1]:>9g}{med[2]:>8g}{med[3]:>7g}   ({len(ok)} screens)")
    return ok
