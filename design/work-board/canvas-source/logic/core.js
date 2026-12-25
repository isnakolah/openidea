  state = Object.assign({
    at: 'work', view: 'board', task: 52, tview: 'overview', ticket: 'CRT-820',
    pos: 3, answers: {}, handed: false, unlinked: false,
    doneOpen: false, onlyNeeds: false, searchOpen: false, q: '',
    menu: null, mention: false, planOpen: false,
    drafts: {}, sent: {}, quote: null, folds: {}, filter: 'All',
    mode: 'normal', trouble: null, taskTrouble: null, toast: null,
    file: 0, unified: false, filesOpen: false, ws: 'Do not ignore', hl: 'Highlight words', collapsed: true, noteOpen: true,
    check: 'tests', test: 'closing', flow: 0, step: 3, flowTab: 'result', bottom: null, dbgTab: 'vars', gridRow: 0,
    dview: 'book', choice: null, pin: 1, zoom: 100, driver: 'Tester', url: 'localhost:5173/checkout', running: true,
    openFile: 0,
  }, /*INIT*/{});

  set(patch) { this.setState(patch); }

  /* ---------- people ---------- */
  WHO = {
    L: { code: 'L', name: 'Lead', hue: 'an' },
    B: { code: 'B', name: 'Builder', hue: 't-sql' },
    T: { code: 'T', name: 'Tester', hue: 'ok' },
    R: { code: 'R', name: 'Reviewer', hue: 'pr' },
    D: { code: 'D', name: 'Designer', bg: 'transparent', fg: 'var(--sec)', edge: 'var(--edge)' },
    Y: { code: 'Y', name: 'You', bg: 'var(--accent)', fg: 'var(--on-accent)', edge: 'transparent' },
  };
  // One colour per source: each agent has its own, Jira is blue, the pull request purple.
  tint(hue) { return { bg: 'color-mix(in srgb, var(--' + hue + ') 16%, transparent)', fg: 'color-mix(in srgb, var(--' + hue + ') 76%, var(--strong))', edge: 'color-mix(in srgb, var(--' + hue + ') 40%, transparent)' }; }
  // Each role has its own picture, so it is told apart without reading: a flag leads, a hammer builds, a flask tests, an eye reviews.
  AGENT_ICON = {
    L: '<path fill="none" stroke="black" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M4 14.25V2.25"/><path fill="black" stroke="black" stroke-width="1" stroke-linejoin="round" d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z"/>',
    B: '<path fill="none" stroke="black" stroke-width="2" stroke-linecap="round" d="M3.25 12.75L8.5 7.5"/><path fill="black" stroke="black" stroke-width="1" stroke-linejoin="round" d="M7.5 2.75L13.25 8.5L10.75 11L5 5.25Z"/>',
    T: '<path fill="none" stroke="black" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M6 2H10M6.75 2V6.25L3.5 12.25C3 13.25 3.5 14 4.5 14H11.5C12.5 14 13 13.25 12.5 12.25L9.25 6.25V2"/><path fill="black" stroke="black" stroke-width="1" stroke-linejoin="round" d="M5.25 10.25H10.75L12 12.75C12.2 13.2 12 13.5 11.5 13.5H4.5C4 13.5 3.8 13.2 4 12.75Z"/>',
    R: '<path fill="none" stroke="black" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M1.75 8C3.25 5.25 5.4 4 8 4C10.6 4 12.75 5.25 14.25 8C12.75 10.75 10.6 12 8 12C5.4 12 3.25 10.75 1.75 8Z"/><circle fill="black" stroke="black" stroke-width="1" stroke-linejoin="round" cx="8" cy="8" r="1.75"/>',
    D: '<path fill="none" stroke="black" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M8 1.75L11.75 8.5L9.25 13.75H6.75L4.25 8.5ZM8 2.5V8"/><circle fill="black" stroke="black" stroke-width="1" stroke-linejoin="round" cx="8" cy="9.25" r="1"/>',
    Y: '<circle fill="black" stroke="black" stroke-width="1" stroke-linejoin="round" cx="8" cy="5" r="2.5"/><path fill="black" stroke="black" stroke-width="1" stroke-linejoin="round" d="M3 13.75C3.5 11.25 5.4 10 8 10C10.6 10 12.5 11.25 13 13.75Z"/>',
  };
  agentMask(code) { return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' + this.AGENT_ICON[code] + '</svg>') + '")'; }
  who(code) { const w = this.WHO[code] || this.WHO.L; return Object.assign({ isAgent: true, isPerson: false, mask: this.agentMask(w.code) }, w, w.hue ? this.tint(w.hue) : {}); }

  STAGES = ['Planned', 'Building', 'Testing', 'In review', 'Done'];
  // Planned is an empty dashed ring; each stage fills it further; waiting for the person turns it amber.
  glyph(stage, ask, failed) { return { sb: stage === 0 ? 'dashed' : 'solid', sc: ask ? 'var(--warn)' : failed ? 'var(--bad)' : stage === 4 ? 'var(--ok)' : stage === 0 ? 'var(--muted)' : 'var(--info)', sp: ['0%', '30%', '60%', '85%', '100%'][stage] }; }
  stageDot(i) { return ['var(--faint)', 'var(--info)', 'var(--info)', 'var(--info)', 'var(--ok)'][i]; }

  /* ---------- rich text: @mentions, #tasks, CRT keys and `code` in one sentence ---------- */
  rich(text) {
    const out = [];
    const re = /(@(?:Lead|Builder|Tester|Reviewer|Designer|You)\b|#\d+|CRT-\d+|`[^`]+`)/g;
    let last = 0, m;
    const plain = (t, o) => out.push(Object.assign({ isText: true, isLink: false, t, c: 'inherit', w: 'inherit', f: 'inherit', s: 'inherit' }, o || {}));
    while ((m = re.exec(text))) {
      if (m.index > last) plain(text.slice(last, m.index));
      const t = m[0];
      if (t[0] === '@') plain(t, { c: 'var(--link)', w: 600 });
      else if (t[0] === '#') { const id = +t.slice(1); out.push({ isLink: true, isText: false, t: this.TASKS[id] ? this.ref(id) : t, w: 'inherit', go: () => this.openTask(id) }); }
      else if (t[0] === 'C') { const on = (this.TICKETS[t] || {}).task; out.push({ isLink: true, isText: false, t, w: 'inherit', go: () => (on && this.TASKS[on] && this.TASKS[on].ticket === t ? this.openTask(on) : this.openTicket(t)) }); }
      else plain(t.slice(1, -1), { f: "'JetBrains Mono', ui-monospace, Menlo, monospace", s: '12px' });
      last = m.index + t.length;
    }
    if (last < text.length) plain(text.slice(last));
    return out;
  }

  /* ---------- editor colours ---------- */
  KW = {
    cs: /\b(?:public|private|var|if|else|return|new|class|static|async|await|using|namespace|void|bool|int|string|null|true|false|readonly|this|throw)\b/,
    sql: /\b(?:SELECT|FROM|WHERE|AND|OR|ORDER BY|INSERT INTO|DELETE|VALUES|UPDATE|SET|LIMIT|AS|JOIN|ON|DESC|ASC|NULL|IS|NOT)\b/,
    json: /\b(?:true|false|null)\b/,
    http: /\b(?:GET|POST|PUT|DELETE|PATCH)\b/,
  };
  DECL = ['Place', 'Refuse', 'Accept', 'NextOpening', 'Refuses_an_order_at_closing_time', 'Refuses_an_order_after_closing', 'Cancel'];
  COLS = ['id', 'shop_id', 'placed_at', 'state', 'closes_at', 'is_away', 'refused_reason'];
  toks(src, lang, word) {
    // «…» marks the words a change touched; they get the full diff colour.
    const out = [];
    const chunks = src.split(/(«[^»]*»)/);
    for (const ch of chunks) {
      if (!ch) continue;
      const marked = ch[0] === '«';
      const text = marked ? ch.slice(1, -1) : ch;
      for (const k of this.scan(text, lang)) { k.bg = marked ? (word || 'var(--d-mod)') : 'transparent'; out.push(k); }
    }
    return out;
  }
  scan(text, lang) {
    const out = [];
    const push = (t, c, fs) => { if (t) out.push({ t, c: c || 'var(--ed)', fs: fs || 'normal', bg: 'transparent' }); };
    const kw = this.KW[lang] || this.KW.cs;
    const parts = [
      lang === 'sql' ? '--.*' : lang === 'http' ? '###.*|^>.*' : '\\/\\/.*',
      lang === 'sql' ? "'[^']*'" : '"(?:[^"\\\\]|\\\\.)*"',
      '\\b\\d+(?:\\.\\d+)?\\b',
      kw.source,
      lang === 'cs' ? '\\[[A-Z]\\w*\\]' : lang === 'http' ? '\\{\\{\\w+\\}\\}|^[A-Z][A-Za-z-]+:' : '\\$\\d+',
      '[A-Za-z_]\\w*',
    ];
    const re = new RegExp(parts.map((p) => '(' + p + ')').join('|'), lang === 'sql' ? 'gi' : 'g');
    let last = 0, m, prev = '';
    while ((m = re.exec(text))) {
      if (m.index > last) { push(text.slice(last, m.index)); prev = text.slice(last, m.index); }
      const t = m[0];
      const after = text.slice(m.index + t.length);
      if (m[1]) push(t, 'var(--cm)', 'var(--cm-style)');
      else if (m[2]) push(t, lang === 'json' && /^\s*:/.test(after) ? 'var(--pr)' : 'var(--st)');
      else if (m[3]) push(t, 'var(--nu)');
      else if (m[4]) push(t, 'var(--kw)');
      else if (m[5]) push(t, lang === 'cs' ? 'var(--an)' : lang === 'http' ? 'var(--pr)' : 'var(--nu)');
      else if (lang === 'cs' && this.DECL.includes(t) && /^\(/.test(after) && !/\.$/.test(prev.trimEnd()) && /(?:Result|void|Task)\s$/.test(text.slice(0, m.index))) push(t, 'var(--fn)');
      else if (lang === 'cs' && /\.$/.test(prev) && /^[A-Z]/.test(t) && !/^\(/.test(after)) push(t, 'var(--pr)');
      else if (lang === 'sql' && this.COLS.includes(t)) push(t, 'var(--pr)');
      else push(t);
      prev = t; last = m.index + t.length;
    }
    if (last < text.length) push(text.slice(last));
    return out;
  }

  /* ---------- moving around ---------- */
  toWork = () => this.set({ at: 'work', menu: null, bottom: null });
  toBoard = () => this.set({ at: 'work', view: 'board', menu: null });
  toDesign = () => this.set({ at: 'work', view: 'design', menu: null });
  toBrowser = () => this.set({ at: 'work', view: 'browser', menu: null });
  openTask(id, tview) { if (!this.TASKS[id]) return; this.set({ seen: Object.assign({}, this.state.seen || {}, { ['t' + id]: true }), at: 'task', task: id, tview: tview || 'overview', menu: null, mention: false, bottom: null }); }
  openTicket(key) {
    const t = this.TICKETS[key]; if (!t) return;
    if (key === 'CRT-820' && this.state.handed) return this.openTask(57);
    this.set({ seen: Object.assign({}, this.state.seen || {}, { [key]: true }, t.task ? { ['t' + t.task]: true } : {}), at: 'ticket', ticket: key, menu: null, mention: false, bottom: null });
  }
  toTask = () => this.set({ at: this.state.at === 'ticket' ? 'ticket' : 'task', bottom: null });
  closeTask = () => this.set({ at: 'work', bottom: null });
  closeTool = () => this.set({ at: 'task', bottom: null });
  noop = () => {};
  // A notice in the status bar. What finished or is only said leaves by itself; a warning or an error stays until handled.
  toast(text, undo, o) {
    o = o || {};
    const id = (this.noticeNo = (this.noticeNo || 0) + 1);
    this.set({ toast: Object.assign({ text, undo: undo || null, id }, o) });
    clearTimeout(this.noticeTimer);
    if (o.tone !== 'warn' && o.tone !== 'bad') this.noticeTimer = setTimeout(() => { const t = this.state.toast; if (t && t.id === id) this.set({ toast: null }); }, undo ? 12000 : 8000);
  }

  onKey = (e) => {
    const S = this.state;
    if (e.key === 'Escape') {
      if (S.tbl) return this.set({ tbl: null });
      if (S.oAttach) return this.set({ oAttach: null });
      if (S.oAsk) return this.set({ oAsk: false, oAskDraft: '' });
      if (S.menu || S.mention || S.filesOpen || S.limitsOpen || S.askPop) return this.set({ menu: null, mention: false, filesOpen: false, limitsOpen: false, askPop: null });
      if (S.searchOpen) return this.set({ searchOpen: false, q: '' });
      if (S.at !== 'work') return this.set({ at: S.at === 'file' || S.at === 'console' ? 'task' : 'work', bottom: null });
      return;
    }
    const el = e.target;
    if (!el || !el.getAttribute || el.getAttribute('data-card') === null) return;
    const col = +el.getAttribute('data-col'), row = +el.getAttribute('data-row');
    const go = (c, r) => { const n = document.querySelector('[data-col="' + c + '"][data-row="' + r + '"]') || (r > 0 ? document.querySelector('[data-col="' + c + '"][data-row="0"]') : null); if (n) { n.focus(); e.preventDefault(); } };
    if (e.key === 'ArrowDown') go(col, row + 1);
    else if (e.key === 'ArrowUp') go(col, row - 1);
    else if (e.key === 'ArrowRight') go(col + 1, row);
    else if (e.key === 'ArrowLeft') go(col - 1, row);
  };

  componentDidMount() { this.place(); this.showWaiting(); }
  // The task page opens at its top; when something below waits for the person, it is scrolled into view.
  showWaiting() {
    const box = document.getElementById('issue'); if (!box) return;
    const key = this.state.task + ':' + this.state.tview; if (this._shown === key) return; this._shown = key;
    const all = box.querySelectorAll('[data-wait="true"]'), el = all[all.length - 1]; if (!el) { box.scrollTop = 0; return; }
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.bottom > b.bottom - 8) box.scrollTop += r.bottom - b.bottom + 12;
  }
  componentDidUpdate() { if (this._done !== this.state.doneOpen) this.place(); this.keepFocus(); this.showWaiting(); }
  // Focus never falls out of the window: a closed menu gives it back to its button, a page that went away gives it to the window.
  keepFocus() {
    const open = !!this.state.menu, was = this._menuWas; this._menuWas = open;
    if (!document.hasFocus()) return;
    if (was && !open && this._trigger && this._trigger.isConnected) { this._trigger.focus({ preventScroll: true }); return; }
    if (open && !was) { const first = document.querySelector('[role="menu"] button'); if (first) first.focus({ preventScroll: true }); return; }
    if (!document.activeElement || document.activeElement === document.body) { const r = document.getElementById('wb'); if (r) r.focus({ preventScroll: true }); }
  }
  place() {
    // Opening Done scrolls the board sideways to it.
    this._done = this.state.doneOpen;
    const lanes = document.getElementById('lanes');
    if (lanes) lanes.scrollLeft = this.state.doneOpen ? lanes.scrollWidth : 0;
  }

  /* ---------- the one menu ---------- */
  openMenu(e, label, items) {
    e.stopPropagation();
    this._trigger = e.currentTarget;
    const r = e.currentTarget.getBoundingClientRect();
    const h = items.reduce((n, i) => n + (i.sep ? 9 : i.head ? 22 : 26), 10);
    const x = Math.max(8, Math.min(r.left, window.innerWidth - 250));
    const y = r.bottom + 4 + h > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4;
    this.set({ menu: { at: y < r.top ? 'bottom' : 'top', label, x: x + 'px', y: y + 'px', items }, mention: false });
    // A menu with long rows is wider than the guess above: once it is drawn, pull it back inside the window.
    setTimeout(() => { const m = document.querySelector('[role="menu"]'), cur = this.state.menu; if (!m || !cur || cur.items !== items) return; const w = m.offsetWidth, nx = Math.max(8, Math.min(x, window.innerWidth - w - 8)); if (nx !== x) this.set({ menu: Object.assign({}, cur, { x: nx + 'px' }) }); }, 0);
  }
  item(label, run, o) { o = o || {}; return { item: true, label, key: o.key || '', c: o.danger ? 'var(--bad)' : 'var(--fg)', checked: !!o.checked, run: () => { this.set({ menu: null }); if (run) run(); } }; }
  SEP = { sep: true };
  vMenu() {
    const m = this.state.menu;
    return m ? Object.assign({ open: true, close: () => this.set({ menu: null }) }, m) : { open: false, items: [] };
  }
  vToast() {
    const t = this.state.toast;
    return this.vNotice(t, t && t.undo ? () => { if (typeof t.undo === 'function') t.undo(); this.set({ toast: null }); } : null);
  }
  vNotice(t, undo) {
    if (!t) return { on: false, off: true };
    const tone = t.tone || (undo ? 'ok' : 'info'), close = () => this.set({ toast: null });
    const of = t.of || 0, n = t.n || 1;
    return {
      on: true, off: false, text: t.text, tip: (t.head ? t.head + ': ' : '') + t.text, hasHead: !!t.head, head: t.head || '', textC: t.head ? 'var(--sec)' : 'var(--fg)',
      isOk: tone === 'ok', isInfo: tone === 'info', isWarn: tone === 'warn', isBad: tone === 'bad', c: { ok: 'var(--ok)', info: 'var(--info)', warn: 'var(--warn)', bad: 'var(--bad)' }[tone],
      hasPlace: !!t.place, place: t.place || '', openPlace: () => { close(); this.toast(t.place + ' opens in the editor at that line.'); },
      hasUndo: !!undo, undo: undo || this.noop,
      hasAct: !!t.act, act: t.act || '', actGo: () => { close(); if (t.go === 'limits') this.toSection('limits'); else if (t.go === 'fix') this.toast('Handed to the conversation you are in. The notice shows it working, then Fixed.'); },
      hasMore: of > 1, more: n + ' of ' + of, moreTip: 'Show the next one. All of them are in Notifications',
      next: () => this.set({ toast: Object.assign({}, t, (t.others || [])[0] || {}, { n: n % of + 1, of, others: (t.others || []).slice(1).concat([{ text: t.text, head: t.head, tone: t.tone, place: t.place, act: t.act, go: t.go }]) }) }),
      close,
    };
  }

  /* ---------- the line under the tab row ---------- */
  vNote() {
    const S = this.state, k = S.trouble;
    const warn = { bg: 'var(--warn-bg)', edge: 'var(--warn-edge)', tone: 'var(--warn)' };
    const info = { bg: 'var(--info-bg)', edge: 'var(--info-edge)', tone: 'var(--info)' };
    const clear = () => this.set({ trouble: null });
    if (k === 'jira') return Object.assign({ on: true, title: "Jira can't be read right now.", text: 'Cards show what was read at 14:40.', hasAct: true, act: 'Try Again', run: clear, hasAlt: false }, warn);
    if (k === 'lead') return Object.assign({ on: true, title: 'The Lead is not answering.', text: 'It is tried again by itself, so you can simply wait.', hasAct: true, act: 'Restart the Lead on Opus 5.6', run: clear, hasAlt: false }, warn);
    if (k === 'paused') return Object.assign({ on: true, title: 'The factory is paused.', text: 'Every step so far is saved.', hasAct: true, act: 'Resume', run: clear, hasAlt: false }, info);
    if (S.mode === 'loading') return Object.assign({ on: true, title: 'Reading your Jira tickets.', text: '14 of 31. Cards appear as they are read.', hasAct: false, hasAlt: false }, info);
    return { on: false };
  }
  pause = () => this.set({ trouble: this.state.trouble === 'paused' ? null : 'paused' });

  vTabs() {
    const S = this.state;
    const on = { bg: 'var(--tab)', edge: 'var(--tab-edge)', fg: 'var(--strong)', cur: 'page' };
    const off = { bg: 'transparent', edge: 'transparent', fg: 'var(--sec)', cur: 'false' };
    const inTask = S.at === 'task' || S.at === 'ticket' || S.at === 'review' || S.at === 'console';
    const hasTask = inTask || S.at === 'file' && S.bottom === 'debug';
    const name = S.at === 'review' ? 'PR ' + this.REVIEW.pr + ' ' + this.REVIEW.title : S.at === 'ticket' ? S.ticket + ' ' + this.TICKETS[S.ticket].title : this.ref(S.task) + ' ' + this.task(S.task).title;
    const FILES = this.FILES;
    return {
      hasWork: true, work: S.at === 'work' ? on : off,
      hasTask, taskName: name, task: S.at === 'task' || S.at === 'ticket' || S.at === 'review' ? on : off,
      hasTool: S.at === 'console', toolName: 'console [orders-test]', tool: on,
      files: FILES.map((f, i) => {
        const cur = S.at === 'file' && S.openFile === i;
        return { name: f.name, kind: f.kind, tint: f.tint, open: () => this.set({ at: 'file', openFile: i, bottom: S.at === 'file' ? S.bottom : null }), bg: cur ? on.bg : 'transparent', edge: cur ? on.edge : 'transparent', fg: cur ? on.fg : 'var(--sec)', cur: cur ? 'page' : 'false' };
      }),
    };
  }
