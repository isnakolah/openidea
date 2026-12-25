  /* ---------- motion: what changed shows where it came from or where it went ---------- */
  // A page says what a thing is, not how it moves: data-mo is its name, and the name stays with the thing when the
  // runtime puts it on another node. Before a change every named thing is measured, after it the two pictures are compared.
  //   data-mo-in    how it comes: row, say, fold, pop, dialog, panel, page, fade, card
  //   data-mo-out   how it goes: fade, row, fold, pop, panel. Without it, it is gone at once
  //   data-mo-from  the name of what it comes from (a message comes from the box it was written in)
  //   data-mo-to    the name of what it goes to when it leaves
  //   data-mo-list  marks a list: a thing that is in another one afterwards travels there, over everything else
  //   data-mo-size  marks a box whose height follows what is in it
  //   data-mo-on    what to do when data-mo-v changes: num (counts), draw (a check), swap (words)
  //   data-mo-trace a new arrival stays tinted for a moment
  MO = { fast: 80, dur: 140, slow: 220, move: 280, read: 440, trace: 600, ease: 'cubic-bezier(.2,0,0,1)', leave: 'cubic-bezier(.4,0,1,1)' };
  _moRuns = [];
  _moFlights = []; _moClips = new Map();
  set = (patch) => { this.moBefore(); this.setState(patch); };
  _moHook = (() => {
    const did = this.componentDidUpdate;
    this.componentDidUpdate = (p) => { did.call(this, p); this.moAfter(); };
    return true;
  })();
  moCalm() { return !!this.state.moCalm || window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  moRate() { return this.state.moSlow ? 0.25 : 1; }
  // Typing and dragging are answered at once: the person moves the thing, so nothing else does.
  moHand() { const e = window.event; return !!this._moMuted || (!!e && /^(input|change|mousemove|pointermove|scroll|resize)$/.test(e.type)); }

  /* before a change: where every named thing is, and a copy of those that may leave */
  moBefore() {
    if (this._moSnap || this.moHand()) return;
    const all = document.querySelectorAll('[data-mo]');
    if (!all.length) return;
    const snap = this._moSnap = new Map(), calm = this.moCalm();
    all.forEach((el) => {
      const d = el.dataset, key = this.moKey(el), r = el.getBoundingClientRect();
      if (snap.has(key)) return;
      const s = { r, h: el.offsetHeight, v: d.moV, page: d.moPage, sc: this.moScroll(el), list: this.moListOf(el), up: this.moUp(el), out: d.moOut || '', at: d.moAt || '', to: d.moTo || '', seen: r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth };
      if (!calm && s.seen && (d.moOut || d.moOn || s.list)) { s.copy = this.moCopy(el); s.clip = this.moClipOf(el); }
      if (el.matches('textarea,input')) { const c = getComputedStyle(el); s.tx = r.left + parseFloat(c.paddingLeft); s.ty = el.matches('input') ? r.top + (r.height - 18) / 2 : r.top + parseFloat(c.paddingTop); s.full = !!el.value; }
      snap.set(key, s);
    });
  }
  // Two things that are one to the person: a followed ticket, and the task it becomes when it is handed over.
  MO_SAME = { 'card:t57': 'card:CRT-820' };
  moKey(el) { const k = el.dataset.mo; return this.MO_SAME[k] || k; }
  // A page, a view or a section: when another one is shown it fades in as a whole, and nothing in it moves by itself.
  moTurned(el, snap) { const was = snap.get(this.moKey(el)); return !!was && el.dataset.moPage !== was.page; }
  moInTurned(el, snap) { for (let p = el.parentElement && el.parentElement.closest('[data-mo-page]'); p; p = p.parentElement && p.parentElement.closest('[data-mo-page]')) if (this.moTurned(p, snap)) return true; return false; }
  // A list that is scrolled takes everything in it along: that is not a thing that moved.
  moScroll(el) { let n = 0; for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) n += p.scrollTop + p.scrollLeft; return n; }
  moUp(el) { const p = el.parentElement && el.parentElement.closest('[data-mo]'); return p ? this.moKey(p) : ''; }
  moListOf(el) { const p = el.parentElement && el.parentElement.closest('[data-mo-list]'); return p ? p.dataset.moList : ''; }
  moCopy(el) {
    const c = el.cloneNode(true), s = getComputedStyle(el), from = el.querySelectorAll('textarea,input'), to = c.querySelectorAll('textarea,input');
    from.forEach((x, i) => { to[i].value = x.value; });
    c._scrolled = []; const all = el.getElementsByTagName('*'), twin = c.getElementsByTagName('*');
    for (let i = 0; i < all.length; i++) if (all[i].scrollTop || all[i].scrollLeft) c._scrolled.push([twin[i], all[i].scrollTop, all[i].scrollLeft]);
    ['color', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariantNumeric', 'lineHeight', 'letterSpacing', 'textAlign', 'whiteSpace', 'textTransform'].forEach((k) => { c.style[k] = s[k]; });
    return c;
  }
  // The part of the window a thing can be seen in: its scrolling box cuts it off, and so it does its copy.
  moClipOf(el) {
    let x0 = 0, y0 = 0, x1 = innerWidth, y1 = innerHeight;
    if (getComputedStyle(el).position === 'fixed') return null;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p);
      if (o.overflowY !== 'visible' || o.overflowX !== 'visible') { const r = p.getBoundingClientRect(); x0 = Math.max(x0, r.left); y0 = Math.max(y0, r.top); x1 = Math.min(x1, r.right); y1 = Math.min(y1, r.bottom); }
      if (o.position === 'fixed') break;
    }
    return { x0, y0, x1, y1 };
  }

  /* copies are drawn in a layer of their own: over the page, not in its text, and never in the way of a click */
  moLayer() {
    if (this._moRoot && this._moHost.isConnected) return this._moRoot;
    const h = this._moHost = document.createElement('div');
    h.setAttribute('data-mo-layer', '0'); h.setAttribute('aria-hidden', 'true');
    h.style.cssText = 'display:contents;font:13px/18px Inter,system-ui,-apple-system,sans-serif;color:var(--fg)';
    document.body.appendChild(h);
    const root = this._moRoot = h.attachShadow({ mode: 'closed' }), css = document.createElement('style');
    css.textContent = Array.from(document.querySelectorAll('style')).map((s) => s.textContent).join('\n') + '\n*,*::before,*::after{animation:none!important;transition:none!important}';
    root.appendChild(css);
    return root;
  }
  // A copy at a place in the window. `clip` cuts it off at the edge of its scrolling box.
  moGhost(copy, r, clip, z) {
    const root = this.moLayer(), host = this._moHost, box = document.createElement('div');
    host.setAttribute('data-theme', (document.getElementById('wb') || document.body).getAttribute('data-theme') || 'dark');
    const c = clip || { x0: 0, y0: 0, x1: innerWidth, y1: innerHeight };
    box.style.cssText = 'position:fixed;pointer-events:none;z-index:' + (z || 17) + ';left:' + c.x0 + 'px;top:' + c.y0 + 'px;width:' + (c.x1 - c.x0) + 'px;height:' + (c.y1 - c.y0) + 'px;overflow:' + (clip ? 'hidden' : 'visible');
    const move = document.createElement('div');
    move.style.cssText = 'position:absolute;left:' + (r.left - c.x0) + 'px;top:' + (r.top - c.y0) + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
    if (copy) { Object.assign(copy.style, { position: 'absolute', left: '0', top: '0', right: 'auto', bottom: 'auto', margin: '0', boxSizing: 'border-box', width: r.width + 'px', height: r.height + 'px', maxWidth: 'none', maxHeight: 'none', transform: 'none', zIndex: 'auto' }); move.appendChild(copy); }
    box.appendChild(move); root.appendChild(box);
    ((copy && copy._scrolled) || []).forEach(([x, t, l]) => { x.scrollTop = t; x.scrollLeft = l; });
    host.setAttribute('data-mo-layer', String(root.childElementCount - 1));
    return { box, move, end: () => { box.remove(); host.setAttribute('data-mo-layer', String(root.childElementCount - 1)); } };
  }
  moFade(g, ms, more) {
    const a = g.box.animate([{ opacity: 1 }, Object.assign({ opacity: 0 }, more || {})], { duration: ms, easing: this.MO.leave, fill: 'forwards' });
    a.playbackRate = this.moRate(); a.onfinish = a.oncancel = g.end;
    return a;
  }

  /* one animation on a named thing: it is found again when the name moves to another node */
  moRun(el, kind, frames, o) {
    const opt = Object.assign({ duration: this.MO.dur, easing: this.MO.ease, fill: 'backwards' }, o || {}), run = { el, key: this.moKey(el), kind, frames, opt };
    this.moStart(run, 0); this._moRuns.push(run);
    return run;
  }
  moStart(run, at) {
    const a = run.anim = run.el.animate(run.frames, run.opt), el = run.el, busy = run.kind === 'size';
    a.playbackRate = this.moRate();
    if (at) a.currentTime = at;
    if (busy) el.setAttribute('data-mo-busy', '');
    a.onfinish = () => { if (run.anim !== a) return; if (busy) el.removeAttribute('data-mo-busy'); this._moRuns = this._moRuns.filter((x) => x !== run); if (run.then) run.then(); };
  }
  moDrop(run) { const a = run.anim; run.anim = null; if (run.kind === 'size') run.el.removeAttribute('data-mo-busy'); a.cancel(); this._moRuns = this._moRuns.filter((x) => x !== run); }
  // What was moving is picked up from where it is now. What was appearing goes on, on the node that has its name.
  moMend(now, moved) {
    this._moRuns.slice().forEach((run) => {
      const el = now.get(run.key);
      if (!el) return this.moDrop(run);
      if (run.kind === 'move' || run.kind === 'size') { if (moved) this.moDrop(run); return; }
      if (el === run.el) return;
      const at = run.anim ? run.anim.currentTime || 0 : 0, old = run.anim; run.anim = null; if (old) old.cancel();
      run.el = el; this.moStart(run, at);
    });
  }

  /* after a change: the two pictures compared */
  moAfter() {
    const snap = this._moSnap; this._moSnap = null;
    if (!snap && !this._moRuns.length) return;
    const now = new Map(), order = [];
    document.querySelectorAll('[data-mo]').forEach((el) => { const k = this.moKey(el); if (!now.has(k)) { now.set(k, el); order.push(el); } });
    this.moMend(now, !!snap);
    if (!snap) return;
    const M = this.MO;
    const isNew = (el) => !snap.has(this.moKey(el));
    if (this.moCalm()) {
      order.forEach((el) => { if (el.dataset.moIn && isNew(el) && !order.some((p) => p !== el && p.contains(el) && (isNew(p) && p.dataset.moIn || this.moTurned(p, snap)))) this.moRun(el, 'in', [{ opacity: 0 }, { opacity: 1 }], { duration: M.fast }); });
      order.forEach((el) => { if (this.moTurned(el, snap)) this.moRun(el, 'in', [{ opacity: 0 }, { opacity: 1 }], { duration: M.fast }); });
      return;
    }
    // Where everything ends up, before any box is held at the height it had: what travels aims at that.
    const fin = new Map(), tall = new Map();
    order.forEach((el) => { fin.set(el, el.getBoundingClientRect()); if (el.dataset.moSize !== undefined) tall.set(el, el.offsetHeight); });
    // Seen or not is asked of the final layout too: a box that is still opening would say no.
    const goals = new Set(); snap.forEach((was, k) => { if (was.to && !now.has(k)) goals.add(was.to); });
    this._moClips = new Map(); this._moSent = false;
    order.forEach((el) => { const was = snap.get(this.moKey(el)); if (was ? was.list !== this.moListOf(el) || goals.has(this.moKey(el)) : el.dataset.moIn) this._moClips.set(el, this.moClipOf(el)); });
    // Boxes start at the height they had, so what is under them has not moved yet.
    tall.forEach((h, el) => {
      const was = snap.get(this.moKey(el));
      if (!was || !was.seen && was.h || Math.abs(was.h - h) < 1 || fin.get(el).top > innerHeight || this.moInTurned(el, snap)) return;
      const s = getComputedStyle(el), px = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((n, k) => n + parseFloat(s[k]), 0), cut = s.boxSizing === 'border-box' ? 0 : px;
      this.moRun(el, 'size', [{ height: Math.max(0, was.h - cut) + 'px' }, { height: Math.max(0, h - cut) + 'px' }], { duration: M.slow });
    });
    const info = new Map(), rects = new Map();
    order.forEach((el) => rects.set(el, el.getBoundingClientRect()));
    order.forEach((el) => {
      const key = this.moKey(el), d = el.dataset, was = snap.get(key), r = rects.get(el), upEl = el.parentElement && el.parentElement.closest('[data-mo]'), up = (upEl && info.get(upEl)) || { x: 0, y: 0, skip: false };
      const me = { x: up.x, y: up.y, skip: up.skip }; info.set(el, me);
      if (up.skip && d.moOwn === undefined) return;
      const seen = r.width > 0 && r.bottom > 0 && r.top < innerHeight;
      if (!was) { if (d.moIn) { me.skip = true; if (seen) this.moEnter(el, r, snap, now, fin); } return; }
      if (this.moTurned(el, snap)) { me.skip = true; this.moRun(el, 'in', [{ opacity: 0 }, { opacity: 1 }], { duration: M.dur }); return; }
      if (d.moOn && was.v !== d.moV && seen) this.moChange(el, r, was);
      const dx = was.r.left - r.left - up.x, dy = was.r.top - r.top - up.y;
      // Some things are never slid, and what is in them has not moved either: the columns of the board when a window beside it opens, a number beside its sign.
      if (d.moStill !== undefined || d.moOn && !d.moIn) { me.x += dx; me.y += dy; return; }
      if (!seen && !was.seen) return;
      if (Math.abs(dx) + Math.abs(dy) < 1 && was.list === this.moListOf(el)) return;
      if (was.list !== this.moListOf(el) && was.copy) { me.skip = true; return this.moTravel(el, fin.get(el), was); }
      if (was.sc !== this.moScroll(el)) { me.x += dx; me.y += dy; return; }
      if (d.moFit !== undefined) return void this.moRun(el, 'move', [{ transform: 'translate(' + dx + 'px,' + dy + 'px) scaleX(' + was.r.width / (r.width || 1) + ')' }, { transform: 'none' }], { duration: M.slow });
      if (Math.abs(dx) + Math.abs(dy) > 700) return;
      me.x += dx; me.y += dy;
      this.moRun(el, 'move', [{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: M.slow });
    });
    const taken = new Set(order.filter((el) => el.dataset.moIn === 'say' && !snap.has(el.dataset.mo)).map((el) => el.dataset.moFrom));
    snap.forEach((was, key) => {
      if (now.has(key) || !was.copy || !was.out || taken.has(key)) return;
      for (let k = was.up; k; k = (snap.get(k) || {}).up) if (!now.has(k) || this.moTurned(now.get(k), snap) || (snap.get(k) || {}).list !== this.moListOf(now.get(k))) return;
      this.moLeave(was, now, fin, snap);
    });
    this.moAim(now, fin);
  }

  /* how things come */
  moEnter(el, r, snap, now, fin) {
    const M = this.MO, d = el.dataset, kind = d.moIn, from = d.moFrom && snap.get(d.moFrom), run = (k, f, o) => this.moRun(el, k, f, o);
    if (from && from.seen && kind !== 'say' && kind !== 'dialog' && (from.tx === undefined || from.full) && this.moInView(el, fin.get(el))) return this.moSend(el, fin.get(el), from, from.tx === undefined ? null : now.get(d.moFrom));
    if (kind === 'say') return this.moSay(el, r, from);
    if (kind === 'row') run('in', [{ clipPath: 'inset(0 0 100% 0)', opacity: 0 }, { opacity: 1, offset: .5 }, { clipPath: 'inset(0 0 0 0)', opacity: 1 }], { duration: M.slow });
    else if (kind === 'draw') run('in', [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: M.slow });
    else if (kind === 'pop') run('in', [{ clipPath: d.moAt === 'bottom' ? 'inset(60% -30px -30px -30px)' : 'inset(-30px -30px 60% -30px)', opacity: 0 }, { opacity: 1, offset: .5 }, { clipPath: 'inset(-30px -30px -30px -30px)', opacity: 1 }], { duration: M.dur });
    else if (kind === 'dialog' && from) run('in', [{ clipPath: 'inset(' + [from.r.top - r.top, r.right - from.r.right, r.bottom - from.r.bottom, from.r.left - r.left].map((n) => Math.max(0, Math.round(n)) + 'px').join(' ') + ' round 8px)', opacity: 0 }, { opacity: 1, offset: .3 }, { clipPath: 'inset(-30px -30px -30px -30px round 8px)', opacity: 1 }], { duration: M.slow });
    else if (kind === 'dialog') run('in', [{ translate: '0 6px', opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: M.dur });
    else if (kind === 'panel') run('in', [d.moAt === 'bottom' ? { transform: 'translateY(100%)', clipPath: 'inset(0 0 100% 0)' } : { transform: 'translateX(100%)', clipPath: 'inset(0 100% 0 0)' }, { transform: 'none', clipPath: 'inset(0 0 0 0)' }], { duration: M.slow });
    else run('in', [{ opacity: 0 }, { opacity: 1 }], { duration: M.dur });
    if (d.moTrace !== undefined) this.moTrace(el);
  }
  moInView(el, r) { const c = this._moClips.has(el) ? this._moClips.get(el) : this.moClipOf(el); return !c || r.bottom > c.y0 + 8 && r.top < c.y1 - 8 && r.right > c.x0 && r.left < c.x1; }
  moTrace(el) { this.moRun(el, 'trace', [{ opacity: .7 }, { opacity: 0 }], { duration: this.MO.trace, easing: 'ease-in', pseudoElement: '::after' }); }
  // An answer is read as it lands: its name is there at once, then the lines are drawn in the order they are read.
  moSay(el, r, from) {
    const M = this.MO, p = el.querySelector('[data-mo-read]');
    if (from && from.seen) { const y = from.r.top - r.top; if (Math.abs(y) > 1 && Math.abs(y) < 700) this.moRun(el, 'move', [{ transform: 'translateY(' + y + 'px)' }, { transform: 'none' }], { duration: M.slow }); }
    if (!p) return void this.moRun(el, 'in', [{ opacity: 0 }, { opacity: 1 }]);
    const ms = this.moRead(el, p);
    el.querySelectorAll('[data-mo-late]').forEach((x) => this.moPart(el, x, [{ opacity: 0 }, { opacity: 1 }], { duration: M.dur, delay: ms }));
  }
  moRead(el, p) {
    const M = this.MO;
    const lines = this.moLines(p), box = p.getBoundingClientRect(), W = Math.ceil(box.width) + 4, all = lines.reduce((n, l) => n + l.x, 0) || 1, ms = Math.max(M.dur, Math.min(M.read, all / 2.4)), at = (x, a, b) => 'polygon(-4px -4px,' + W + 'px -4px,' + W + 'px ' + a + 'px,' + x + 'px ' + a + 'px,' + x + 'px ' + b + 'px,-4px ' + b + 'px)', frames = [];
    let done = 0;
    lines.forEach((l) => { frames.push({ clipPath: at(-4, l.a, l.b), offset: done / all }); done += l.x; frames.push({ clipPath: at(l.x + 4, l.a, l.b), offset: Math.min(1, done / all) }); });
    this.moPart(el, p, frames, { duration: ms, easing: 'linear' });
    return ms;
  }
  moLines(p) {
    const range = document.createRange(), box = p.getBoundingClientRect(), out = []; range.selectNodeContents(p);
    Array.from(range.getClientRects()).filter((r) => r.width > 0).forEach((r) => {
      const mid = r.top + r.height / 2 - box.top, l = out.find((x) => mid > x.a && mid < x.b);
      if (l) l.x = Math.max(l.x, r.right - box.left); else out.push({ a: r.top - box.top, b: r.bottom - box.top, x: r.right - box.left });
    });
    out.sort((x, y) => x.a - y.a);
    out.forEach((l, i) => { l.a = i ? out[i - 1].b : -4; l.b = i < out.length - 1 ? (l.b + out[i + 1].a) / 2 : box.height + 4; });
    return out.length ? out : [{ a: -4, b: box.height + 4, x: box.width }];
  }
  // A part of a named thing goes with it: it is kept as a path, so it is found again on another node.
  moPart(el, x, frames, o) {
    const a = x.animate(frames, Object.assign({ easing: this.MO.ease, fill: 'backwards' }, o)); a.playbackRate = this.moRate();
    const run = { el, key: el.dataset.mo, kind: 'part', anim: a }; this._moRuns.push(run);
    a.onfinish = a.oncancel = () => { this._moRuns = this._moRuns.filter((y) => y !== run); };
  }
  // What was written leaves the box and goes to its place in the list. The box is empty at once and can be typed in.
  moSend(el, r, from, box) {
    if (from.tx !== undefined) this._moSent = true;
    const words = el.querySelector('[data-mo-words]') || el, now = el.getBoundingClientRect(), in0 = words.getBoundingClientRect(), w = { left: in0.left + r.left - now.left, top: in0.top + r.top - now.top }, dx = (from.tx === undefined ? from.r.left : from.tx) - w.left - parseFloat(getComputedStyle(words).paddingLeft), dy = (from.ty === undefined ? from.r.top : from.ty) - w.top - parseFloat(getComputedStyle(words).paddingTop);
    if (box) this.moPartOf(box, [{ opacity: 0 }, { opacity: 1 }], { duration: this.MO.dur, delay: this.MO.fast });
    const g = this.moGhost(this.moCopy(el), r, null, 18), copy = g.move.firstChild, inner = copy.matches('[data-mo-words]') ? copy : copy.querySelector('[data-mo-words]');
    // Only the words travel. Whose they are, and what stands beside them, comes in where they arrive.
    const rest = new Set(copy.querySelectorAll('[data-mo-late]'));
    if (inner) for (let x = inner; x !== copy; x = x.parentElement) Array.from(x.parentElement.children).forEach((y) => { if (y !== x) rest.add(y); });
    rest.forEach((x) => x.animate([{ opacity: 0 }, { opacity: 0, offset: .6 }, { opacity: 1 }], { duration: this.MO.move, fill: 'both' }).playbackRate = this.moRate());
    // The bubble forms on the way: its ground is a sheet behind the words.
    const bg = inner && getComputedStyle(words).backgroundColor;
    if (inner && bg && !/, 0\)$|transparent/.test(bg)) {
      const s = document.createElement('div'), i = words.getBoundingClientRect();
      s.style.cssText = 'position:absolute;z-index:-1;left:' + (i.left - now.left) + 'px;top:' + (i.top - now.top) + 'px;width:' + i.width + 'px;height:' + i.height + 'px;background:' + bg + ';border-radius:' + getComputedStyle(words).borderRadius;
      g.move.style.isolation = 'isolate'; g.move.insertBefore(s, copy); inner.style.background = 'none';
      s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: this.MO.move, easing: 'linear', fill: 'both' }).playbackRate = this.moRate();
    }
    // Words without a ground of their own get one while they pass over other words.
    else if (inner) {
      const s = document.createElement('div'), ls = this.moLines(words), wide = Math.min(in0.width, Math.max(...ls.map((l) => l.x)));
      s.style.cssText = 'position:absolute;z-index:-1;left:' + (in0.left - now.left - 8) + 'px;top:' + (in0.top - now.top - 4) + 'px;width:' + (wide + 16) + 'px;height:' + (in0.height + 8) + 'px;background:var(--elev);box-shadow:inset 0 0 0 1px var(--edge-pop);border-radius:6px';
      g.move.style.isolation = 'isolate'; g.move.insertBefore(s, copy);
      s.animate([{ opacity: 0 }, { opacity: 1, offset: .12 }, { opacity: 1, offset: .7 }, { opacity: 0 }], { duration: this.MO.move, easing: 'linear', fill: 'both' }).playbackRate = this.moRate();
    }
    this.moFly(el, g, dx, dy, r);
  }
  moPartOf(x, frames, o) { const a = x.animate(frames, Object.assign({ easing: this.MO.ease, fill: 'backwards' }, o)); a.playbackRate = this.moRate(); }
  // Into another list: over everything else, the old look turning into the new one on the way.
  moTravel(el, r, was) {
    const M = this.MO, clip = this.moClipOf(el);
    // Its new place is out of sight: it goes that way and is gone, and nobody has to look for it.
    if (!this.moInView(el, r)) {
      const g = this.moGhost(was.copy, was.r, was.clip, 17), y = r.top - was.r.top;
      g.move.animate([{ transform: 'none' }, { transform: 'translateY(' + Math.sign(y) * Math.min(48, Math.abs(y)) + 'px)' }], { duration: M.slow, easing: M.leave, fill: 'both' }).playbackRate = this.moRate();
      return void this.moFade(g, M.slow);
    }
    const g = this.moGhost(this.moCopy(el), r, null, 17), copy = g.move.firstChild, s = getComputedStyle(el), old = was.copy, k = this.moRate();
    g.move.style.overflow = 'hidden'; g.move.style.borderRadius = s.borderRadius;
    if (/, 0\)$|transparent/.test(s.backgroundColor)) {
      const plate = document.createElement('div');
      plate.style.cssText = 'position:absolute;inset:0;border-radius:6px;background:var(--elev);box-shadow:inset 0 0 0 1px var(--edge-pop)';
      g.move.insertBefore(plate, copy);
      plate.animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .75 }, { opacity: 0 }], { duration: M.move, fill: 'both' }).playbackRate = k;
    }
    Object.assign(old.style, { position: 'absolute', left: '0', top: '0', right: 'auto', bottom: 'auto', margin: '0', boxSizing: 'border-box', width: was.r.width + 'px', height: was.r.height + 'px', transform: 'none' });
    g.move.insertBefore(old, copy);
    // Taller before than after: it closes up on the way, and the old words are gone before the new ones are read.
    const same = Math.abs(was.r.height - r.height) < 2, L = { duration: M.move, easing: 'linear', fill: 'both' };
    if (!same) g.move.animate([{ height: was.r.height + 'px', width: was.r.width + 'px' }, { height: r.height + 'px', width: r.width + 'px' }], { duration: M.move, easing: M.ease, fill: 'both' }).playbackRate = k;
    old.animate(same ? [{ opacity: 1 }, { opacity: 1, offset: .5 }, { opacity: 0, offset: .51 }, { opacity: 0 }] : [{ opacity: 1 }, { opacity: 0, offset: .35 }, { opacity: 0 }], L).playbackRate = k;
    copy.animate(same ? [{ opacity: 0 }, { opacity: 1, offset: .5 }, { opacity: 1 }] : [{ opacity: 0 }, { opacity: 0, offset: .3 }, { opacity: 1, offset: .7 }, { opacity: 1 }], L).playbackRate = k;
    this.moFly(el, g, was.r.left - r.left, was.r.top - r.top, r, was.list === 'dock');
  }
  // The real thing is already in its place, focusable and clickable; it is only not seen until its copy arrives.
  moFly(el, g, dx, dy, r, quiet) {
    const M = this.MO, hold = this.moRun(el, 'hold', [{ opacity: 0 }, { opacity: 0 }], { duration: M.move }), f = { key: this.moKey(el), g, r, hold };
    f.anim = g.move.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: M.move, easing: M.ease, fill: 'both' });
    f.anim.playbackRate = this.moRate();
    f.end = () => { this._moFlights = this._moFlights.filter((x) => x !== f); g.end(); };
    f.anim.onfinish = f.end;
    if (el.dataset.moTrace !== undefined && !quiet) hold.then = () => { if (el.isConnected && this.moKey(el) === f.key) this.moTrace(el); };
    this._moFlights.push(f);
  }
  // The place it goes to moved, or is gone: the copy goes on from where it is.
  moAim(now, rects) {
    this._moFlights.slice().forEach((f) => {
      const el = now.get(f.key), r = el && rects.get(el);
      if (!el) { f.anim.cancel(); return f.end(); }
      const dx = r.left - f.r.left, dy = r.top - f.r.top;
      if (Math.abs(dx) + Math.abs(dy) < 1) return;
      const left = Math.max(this.MO.fast, this.MO.move - (f.anim.currentTime || 0)), cur = getComputedStyle(f.g.move).transform;
      f.anim.onfinish = null; f.anim.cancel(); f.r = r;
      f.anim = f.g.move.animate([{ transform: cur }, { transform: 'translate(' + dx + 'px,' + dy + 'px)' }], { duration: left, easing: this.MO.ease, fill: 'both' });
      f.anim.playbackRate = this.moRate(); f.anim.onfinish = f.end;
    });
  }

  /* how things go */
  moLeave(was, now, rects, snap) {
    // The words are on their way: the box that closes behind them is empty.
    if (this._moSent) was.copy.querySelectorAll('textarea,input').forEach((x) => { x.value = ''; x.placeholder = ''; });
    const M = this.MO, k = was.out, g = this.moGhost(was.copy, was.r, was.clip, k === 'pop' || k === 'dialog' ? 22 : 17), to0 = was.to && now.get(was.to), to = to0 && (to0.dataset.moV === undefined || to0.dataset.moV !== (snap.get(was.to) || {}).v) ? to0 : null, t = to && this.moInView(to, rects.get(to)) && rects.get(to);
    if (t && t.height) {
      g.move.animate([{ transform: 'none', opacity: 1 }, { opacity: 1, offset: .5 }, { transform: 'translate(' + (t.left - was.r.left) + 'px,' + (t.top - was.r.top) + 'px)', opacity: 0 }], { duration: M.move, easing: M.ease, fill: 'both' }).playbackRate = this.moRate();
      const a = this.moFade(g, M.move); a.effect.setKeyframes([{ opacity: 1 }, { opacity: 1 }]);
      return void setTimeout(() => { if (to.isConnected && this.moKey(to) === was.to && to.dataset.moTrace !== undefined) this.moTrace(to); }, (M.move * .6) / this.moRate());
    }
    if (k === 'fold' || k === 'row') { g.move.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 100% 0)' }], { duration: M.slow, easing: M.ease, fill: 'both' }).playbackRate = this.moRate(); this.moFade(g, k === 'row' ? M.dur : M.slow); }
    else if (k === 'panel') { g.move.firstChild.style.boxShadow = '0 0 0 4px var(--frame)'; g.move.animate([{ transform: 'none', clipPath: 'inset(0 0 0 -4px)' }, was.at === 'bottom' ? { transform: 'translateY(100%)', clipPath: 'inset(0 0 100% 0)' } : { transform: 'translateX(100%)', clipPath: 'inset(0 100% 0 -4px)' }], { duration: M.dur, easing: M.leave, fill: 'both' }).playbackRate = this.moRate(); const a = this.moFade(g, M.dur); a.effect.setKeyframes([{ opacity: 1 }, { opacity: 1 }]); }
    else this.moFade(g, M.fast);
  }
  /* a value that changed where it stands */
  moChange(el, r, was) {
    const M = this.MO, on = el.dataset.moOn, n = (x) => parseFloat(String(x).replace(/[^\d.-]/g, ''));
    if (on === 'num') {
      const up = !(n(el.dataset.moV) < n(was.v)), s = up ? 1 : -1;
      if (was.copy) { const g = this.moGhost(was.copy, was.r, was.clip, 17); g.move.animate([{ transform: 'none' }, { transform: 'translateY(' + -8 * s + 'px)' }], { duration: M.dur, easing: M.ease, fill: 'both' }).playbackRate = this.moRate(); was.copy.style.whiteSpace = 'nowrap'; this.moFade(g, M.fast).effect.updateTiming({ easing: 'linear' }); }
      this.moRun(el, 'in', [{ transform: 'translateY(' + 8 * s + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: M.dur - 40, delay: 40 });
    } else if (on === 'read') { if (was.copy) this.moFade(this.moGhost(was.copy, was.r, was.clip, 17), M.fast); this.moRead(el, el); }
    else if (on === 'draw') this.moRun(el, 'in', [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: M.slow });
    else { if (was.copy) this.moFade(this.moGhost(was.copy, was.r, was.clip, 17), M.fast); const wait = el.dataset.moSize === undefined ? 40 : M.fast; this.moRun(el, 'in', [{ opacity: 0 }, { opacity: 1 }], { duration: M.dur - 40, delay: wait }); }
  }

  /* ---------- the Lead window is put away and taken out again ---------- */
  hideLead = () => { if (this.state.leadShut) return this.showLead(); this.set({ leadShut: true, moHid: true }); setTimeout(() => { const el = document.querySelector('[aria-label="Tool windows"] button'); if (el) el.focus({ preventScroll: true }); }, 0); };
  showLead = () => { this.set({ leadShut: false, moHid: false }); setTimeout(() => { const el = document.querySelector('.side textarea'); if (el) el.focus({ preventScroll: true }); }, 0); };
  // One artboard goes on by itself after the answer: the Builder, the Tester, the pull request, done. One thing at a time.
  moStory() {
    const turn = this._moTale = (this._moTale || 0) + 1, go = (n) => setTimeout(() => {
      if (turn !== this._moTale || this.state.answers[52] !== 'Add It') return;
      const last = n === (this.state.at === 'work' ? 4 : 6);
      this.set(last ? { pos: 4, moStep: 0 } : { moStep: n });
      if (!last) go(n + 1);
    }, n === 1 ? 900 : 1500);
    go(1);
  }

  /* ---------- the motion sheet: each row plays one motion on made-up content ---------- */
  // [state at rest, then what Play does: put this in place without moving, wait, go there, wait, go there]
  MO_PLAYS = {
    ask: [1, 0, [450, 1]], answer: [2, 0, [450, 1], [1300, 2]], row: [1, 0, [450, 1]], card: [1, 0, [450, 1]], count: [1, 0, [450, 1]], wait: [0, 0, [450, 1], [1200, 0]], check: [1, 0, [450, 1]],
    bar: [4, 0, [450, 1], [500, 2], [500, 3], [500, 4]], menu: [0, 0, [450, 1], [1100, 0]], fold: [0, 0, [450, 1], [1100, 0]], pill: [0, 0, [450, 1], [700, 2], [700, 0]], lists: [1, 0, [450, 1]], panel: [1, 1, [450, 0], [800, 1]], note: [0, 0, [450, 1], [1500, 0]],
  };
  moAt(id) { const v = (this.state.moV || {})[id]; return v === undefined ? this.MO_PLAYS[id][0] : v; }
  moPlay(id, then) {
    const [, start, ...steps] = this.MO_PLAYS[id], turn = (this._moTurn = this._moTurn || {})[id] = ((this._moTurn || {})[id] || 0) + 1, k = this.moRate();
    const put = (v) => this.set({ moV: Object.assign({}, this.state.moV || {}, { [id]: v }), moOn: Object.assign({}, this.state.moOn || {}, { [id]: true }) });
    this._moMuted = true; put(start); this._moMuted = false;
    let i = 0;
    const next = () => {
      if (turn !== this._moTurn[id]) return;
      if (i === steps.length) { this.set({ moOn: Object.assign({}, this.state.moOn || {}, { [id]: false }) }); return void (then && then()); }
      const [wait, v] = steps[i++]; setTimeout(() => { if (turn !== this._moTurn[id]) return; put(v); window.moStep = i; setTimeout(next, 0); }, i === 1 ? wait : (wait / k) * (window.moFilm || 1));
    };
    next();
  }
  moPlayAll() { const ids = Object.keys(this.MO_PLAYS), turn = this._moAll = (this._moAll || 0) + 1, go = (i) => { if (turn === this._moAll && ids[i]) this.moPlay(ids[i], () => setTimeout(() => go(i + 1), 500 / this.moRate())); }; go(0); }
  vMotion() {
    const S = this.state, page = { hideLead: this.hideLead, showLead: this.showLead, moPage: S.at + (S.at === 'task' ? S.task : S.at === 'ticket' ? S.ticket : S.at === 'file' ? S.openFile : ''), moView: S.view || '', moTool: S.tview || '', moSec: S.fsec || 'health', moActs: [S.oFilter, S.oBy, S.oEv, S.oOldest].join(), leadOn: !(S.leadShut && S.moHid), leadOff: !!(S.leadShut && S.moHid) };
    if (!S.moSheet) return page;
    const on = { bg: 'var(--tb-press)', fg: 'var(--strong)', on: 'true' }, off = { bg: 'transparent', fg: 'var(--sec)', on: 'false' }, is = (id, v) => this.moAt(id) === v, play = {}; Object.keys(this.MO_PLAYS).forEach((id) => { play[id] = () => this.moPlay(id); });
    const mode = S.moCalm ? 'calm' : S.moSlow ? 'slow' : 'normal', v = (id) => this.moAt(id);
    const HIST = [{ k: 'r2', c: 'info', st: 1, t: 'Status Planned \u2192 Building', time: '11:20' }, { k: 'r1', c: 'muted', st: 0, t: 'Planned in four checks', time: '09:40' }];
    const pills = ['All', 'Comments', 'Team'].map((label, i) => ({ label, sel: v('pill') === i, fg: v('pill') === i ? 'var(--strong)' : 'var(--sec)' }));
    const Q = (id, ref, q) => ({ k: 'w' + id, ref, q });
    return { ...page, moCls: S.moCalm ? 'mo-calm' : S.moSlow ? 'mo-slow' : '', ms: {
      play, all: () => this.moPlayAll(), lead: this.who('L'), builder: this.who('B'),
      modes: [['normal', 'Normal', {}], ['slow', 'A Quarter Speed', {}], ['calm', 'Reduced Motion', {}]].map(([id, label]) => Object.assign({ label, go: () => this.set({ moSlow: id === 'slow', moCalm: id === 'calm' }) }, id === mode ? on : off)),
      askBox: is('ask', 0) ? 'Which task is closest to done?' : '', askSent: is('ask', 1), askBg: is('ask', 0) ? 'var(--accent)' : 'var(--track)', askFg: is('ask', 0) ? 'var(--on-accent)' : 'var(--muted)',
      anBusy: is('answer', 1), anSaid: is('answer', 2),
      rows: (is('row', 1) ? [{ k: 'r3', c: 'info', st: 2, t: 'Status Building \u2192 Testing', time: 'now' }] : []).concat(HIST).map((r) => Object.assign({ g: this.glyph(r.st) }, r)),
      colA: is('card', 0) ? [{ k: 'c49' }] : [], colB: is('card', 1) ? [{ k: 'c49' }] : [], nA: is('card', 0) ? '1' : '0', nB: is('card', 1) ? '1' : '0', gA: this.glyph(1), gB: this.glyph(2),
      nNeed: is('count', 0) ? '3' : '2', nDone: is('count', 0) ? '3/4' : '4/4', nSent: is('count', 0) ? '4' : '5',
      waits: (is('wait', 1) ? [Q(50, '#50', 'Allow a change to a payment rule?')] : []).concat([Q(43, '#43', 'Open its pull request?')]), nWait: is('wait', 1) ? '2' : '1',
      ckOk: is('check', 1), ckNo: is('check', 0), ckV: is('check', 1) ? 'ok' : 'none', ckN: is('check', 1) ? '4 of 4 pass' : '3 of 4 pass',
      bar: 'scaleX(' + [.08, .34, .61, .86, 1][v('bar')] + ')', barDone: is('bar', 4), barRun: !is('bar', 4), barPct: ['8%', '34%', '61%', '86%', ''][v('bar')],
      menu: is('menu', 1), menuX: is('menu', 1) ? 'true' : 'false', fold: is('fold', 1), foldRot: is('fold', 1) ? 'rotate(90deg)' : 'rotate(0deg)', foldX: is('fold', 1) ? 'true' : 'false', pills,
      sug: (is('lists', 0) ? [{ k: 'edge', name: 'Test at each edge of a range', yes: true }] : []).concat([{ k: 'three', name: 'Three Testers', yes: true }]), eff: (is('lists', 1) ? [{ k: 'edge', name: 'Test at each edge of a range', yes: false }] : []).concat([{ k: 'lint', name: 'Lint before handing over', yes: false }]),
      panel: is('panel', 1), noteOn: is('note', 1), noteOff: is('note', 0),
    } };
  }
