  /* ---------- the Factory view: Health first, then what the person manages ---------- */
  SECTIONS = [
    { id: 'health', name: 'Health', icon: 'iPulse' },
    { id: 'limits', name: 'Limits and use', icon: 'iGauge' },
    { id: 'team', name: 'Team and delegation', icon: 'iPeople' },
    { id: 'access', name: 'Access given', icon: 'iLock' },
    { id: 'edits', name: 'Your edits', icon: 'iEdit' },
    { id: 'versions', name: 'Versions', icon: 'iVersions' },
    { id: 'skills', name: 'Skills', icon: 'iSkills' },
    { id: 'sources', name: 'Sources', icon: 'iSources' },
  ];
  section() { return this.state.fsec || 'health'; }
  toSection(id) { this.set({ at: 'work', view: 'health', fsec: id, menu: null, limitsOpen: false }); }

  /* ---------- limits: one place for the numbers, so the page, the popup and the section list agree ---------- */
  limitsNow() { return Object.assign({ cpu: '4', mem: '4', disk: '40', builders: '3', testers: (this.state.learned || {}).wait ? '3' : '2', spend: '' }, this.state.fset || {}); }
  resources() {
    const S = this.state, L = this.limitsNow(), full = !!S.limitsFull, clean = S.cleaned ? 0.9 : 0, one = (n) => String(Math.round(n * 10) / 10);
    // `ide` is what the IDE itself takes (editor, language servers, agents); the rest is the project being built.
    const row = (id, name, used, held, peak, unit, note, ide) => {
      const of = L[id] === '' ? null : +L[id], at = of !== null && used >= of, pct = (n) => Math.min(100, of ? (n / of) * 100 : 0).toFixed(1) + '%', u = (n) => (unit === '$' ? '$' + n.toFixed(2) : one(n) + (unit ? ' ' + (unit === 'cores' && n === 1 ? 'core' : unit) : ''));
      return { id, name, note: at ? note || '' : '', hasNote: at && !!note, at, share: of ? used / of : 0, c: at ? 'var(--warn)' : 'var(--info)', used: u(used), held: held ? u(held) : '', peak: peak === null ? '' : u(peak), limit: of === null ? 'No limit' : unit === '$' ? '$' + of : u(of), limitC: of === null ? 'var(--muted)' : 'var(--fg)',
        hasBar: of !== null, noBar: of === null, track: of === null ? 'transparent' : 'var(--track)', wUsed: pct(used), hasSplit: ide !== undefined, ide: ide === undefined ? '' : one(ide), app: ide === undefined ? '' : one(used - ide), wIde: pct(ide || 0), wApp: pct(used - (ide || 0)), wHeld: pct(Math.min(held, Math.max(0, (of || 0) - used))), hasPeak: of !== null && peak !== null && peak < of, peakAt: pct(peak || 0), isPlan: false,
        tip: name + ': ' + u(used) + ' in use' + (ide === undefined ? '' : ' (the IDE ' + u(ide) + ', orders ' + u(used - ide) + ')') + (held ? ', ' + u(held) + ' reserved' : '') + (peak === null ? '' : ', peak today ' + u(peak)) + (of === null ? ', no limit' : ', limit ' + u(of)) };
    };
    const plan = (name, used, pace, resets) => ({ id: name, name, note: '', hasNote: false, at: false, share: 0, c: used >= 90 ? 'var(--bad)' : used >= 75 ? 'var(--warn)' : 'var(--info)', used: used + '%', held: '', peak: '', limit: resets, limitC: 'var(--muted)', hasBar: true, noBar: false, track: 'var(--track)', wUsed: used + '%', hasSplit: false, ide: '', app: '', wIde: '0%', wApp: used + '%', wHeld: '0%', hasPeak: true, peakAt: pace + '%', isPlan: true, tip: used + '% used. An even pace would be at ' + pace + '%' });
    return [
      row('cpu', 'Processor', full ? 3.1 : 1.8, full ? 0.5 : 1, full ? 3.6 : 3.4, 'cores', 'new starts wait', 0.3),
      row('mem', 'Memory', full ? 4 : 2.9, full ? 0 : 0.6, full ? 4 : 3.3, 'GB', full ? '2 starts wait' : 'new starts wait', 0.7),
      row('disk', 'Disk', 3.8 - clean, 0, 3.8, 'GB', 'new starts wait', 0.5),
      row('builders', 'Builders', 3, 0, 3, '', '#53 waits for one'),
      row('testers', 'Testers', 1, 0, 2, '', 'the next one waits'),
      plan('Plan, 5 hours', 38, 52, 'resets 16:10'), plan('Plan, week', 61, 44, 'resets Mon 09:00'),
      Object.assign(row('spend', 'Spend', 107.9, 0, null, '$', 'new starts wait'), { hasSub: true, sub: 'since 17 December' }),
    ];
  }
  RECORD = [
    { at: '14:31', icon: 'iRun', text: '5 tasks started, no estimate yet', rows: [['14:31', '#48 Narrow-screen fixes'], ['13:20', '#44 Zoom on phones'], ['11:52', 'CRT-741 Photo menu'], ['11:40', '#50 Card deposits'], ['10:20', '#49 Waiting list']] },
    { at: '13:58', icon: 'iWarn', text: 'Memory was full for 6 min, 2 starts waited' },
    { at: '10:14', icon: 'iTrash', text: 'Cleaned up the worktree of #46', end: '1.2 GB' },
    { at: '10:05', icon: 'iEdit', text: 'You raised memory from 3 to 4 GB' },
    { at: 'Tue', icon: 'iTrash', text: 'Cleaned up 2 worktrees', end: '2.4 GB', rows: [['17:40', 'Worktree of #41 Book a table'], ['11:15', 'Worktree of #40 Menu page']] },
    { at: 'Tue', icon: 'iRun', text: '3 tasks started, about $9 each', rows: [['14:02', '#43 Table plan'], ['12:10', '#46 Mobile checkout'], ['09:05', 'CRT-733 Refuse orders after closing']] },
    { at: 'Mon', icon: 'iUp', text: 'Peak of the week: 3.9 cores, 3.8 GB' },
  ];

  /* ---------- the one dialog: a question before something that cannot be undone, or a restore ---------- */
  DIALOGS = {
    clean: { title: 'Clean Up Finished Work?', ok: 'Clean Up 0.9 GB', done: 'Cleaned up. 0.9 GB of disk came back.', noUndo: true, note: 'Versions, proof and conversations are always kept.',
      lines: [['iTrash', 'Build cache of CRT-733', '0.5 GB'], ['iTrash', 'Build cache of main', '0.4 GB'], ['iCheck', 'Worktrees with work in them', 'stay']] },
    restore: { title: 'Restore Version {n}?', ok: 'Restore', done: 'Version {n} is current again, as version 8.', note: 'It becomes a new version, so nothing is lost and you can go forward again.', lines: [] },
  };
  teamNow() { return Object.assign({ mL: 'Opus 5.6', mB: 'Opus 5.6', mT: 'Sonnet 5.6', mR: 'Sonnet 5.6', eL: 'High', eB: 'High', eT: 'Medium', eR: 'High', aL: 'Waits', aB: 'Sonnet 5.6', aT: 'Haiku 5.5', aR: 'Opus 5.6' }, this.state.fteam || {}); }
  termsNow() { return Object.assign({ goal: 'Usable checkout and menu', areas: 'src/orders/**, src/menu/**, tests/**', closed: 'src/payments/rules/**', review: '8 January' }, this.state.fterms || {}); }
  // Limits are edited in their own column: no dialog.
  editLimits() { this.set({ fedit: { kind: 'limits', draft: Object.assign({}, this.limitsNow()) }, menu: null, limitsOpen: false }); setTimeout(() => { const el = document.querySelector('#flim input'); if (el) { el.focus(); el.select(); } }, 60); }
  openDialog(kind, arg) {
    this._fback = document.activeElement;
    this.set({ fdlg: { kind, arg: arg || null }, menu: null, limitsOpen: false });
    setTimeout(() => { const el = document.querySelector('#fdlg input') || document.querySelector('#fdlg .pri'); if (el) { el.focus(); if (el.select) el.select(); } }, 60);
  }
  closeDialog() { const b = this._fback; this.set({ fdlg: null }); setTimeout(() => { if (b && b.isConnected) b.focus(); else this.focusSection(); }, 60); }
  focusSection() { const el = document.querySelector('[data-sec="' + this.section() + '"]'); if (el) el.focus(); }
  vDialog() {
    const S = this.state, g = S.fdlg; if (!g) return { open: false, lines: [] };
    const D = this.DIALOGS[g.kind], fill = (t) => t.replace('{n}', g.arg);
    const save = () => { this.set(g.kind === 'clean' ? { cleaned: true } : {}); this.closeDialog(); this.toast(fill(D.done)); };
    return { open: true, title: fill(D.title), ok: D.ok, note: D.note, w: '400px', cancel: () => this.closeDialog(), save, okOp: '1', okOff: 'false',
      key: (e) => {
        if (e.key === 'Escape' && !this.state.menu) { e.stopPropagation(); return this.closeDialog(); }
        if (e.key === 'Tab') { const all = Array.from(document.querySelectorAll('#fdlg input, #fdlg button')), i = all.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === all.length - 1) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); } }
      },
      hasLines: !!(D.lines && D.lines.length), lines: (D.lines || []).map(([icon, text, end]) => Object.assign({ iTrash: false, iCheck: false, text, end }, { [icon]: true })) };
  }

  vFactory() {
    const S = this.state, at = this.section(), L = S.learned || {}, W = (c) => this.who(c), T = this.teamNow(), D = this.termsNow(), lim = this.limitsNow();
    const n = this.healthOpen().length, kept = this.healthInEffect().length, res = this.resources(), full = res.find((r) => r.at && ['cpu', 'mem', 'disk'].includes(r.id)), top = res.slice(0, 3).sort((a, b) => b.share - a.share)[0];
    // The team and what the Lead may decide are edited where they stand: Edit turns the values into fields.
    const E = S.fedit, ed = !!E && E.kind !== 'limits' && at === 'team', cur = Object.assign({}, lim, T, D), v = (k) => (ed ? E.draft[k] : cur[k]), MODELS = ['Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5'];
    const putE = (k, val) => this.set({ fedit: Object.assign({}, this.state.fedit, { draft: Object.assign({}, this.state.fedit.draft, { [k]: val }) }) });
    const choose = (label, k, opts) => (e) => this.openMenu(e, label, opts.map((o) => this.item(o, () => putE(k, o), { checked: String(v(k)) === o })));
    const edBad = ed && !String(E.draft.goal).trim();
    const startEdit = () => { this.set({ fedit: { draft: Object.assign({}, cur) }, menu: null }); setTimeout(() => { const el = document.querySelector('#fteam .drop'); if (el) el.focus(); }, 60); };
    const endEdit = () => { this.set({ fedit: null, menu: null }); setTimeout(() => { const el = document.getElementById('fteam-edit'); if (el) el.focus(); }, 60); };
    const saveEdit = () => {
      if (!ed || edBad) return;
      const d = E.draft, was = { fset: S.fset, fteam: S.fteam, fterms: S.fterms }, t = {}; Object.keys(T).forEach((k) => { t[k] = d[k]; });
      this.set({ fset: Object.assign({}, lim, { builders: d.builders, testers: d.testers }), fteam: t, fterms: { goal: d.goal.trim(), areas: d.areas, closed: d.closed, review: d.review } }); endEdit();
      this.toast('Saved. Work that runs finishes on the model it started with.', () => this.set({ fset: was.fset, fteam: was.fteam, fterms: was.fterms }));
    };
    const editKey = (e) => { if (!ed) return; if (e.key === 'Escape' && !this.state.menu) { e.stopPropagation(); endEdit(); } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || e.target.tagName === 'INPUT')) { e.preventDefault(); saveEdit(); } };
    const edL = !!E && E.kind === 'limits' && at === 'limits', ld = edL ? E.draft : {}, NUMS = { cpu: 'cores', mem: 'GB', disk: 'GB', spend: '$ in all' };
    const wrongL = (k) => { const x = String(ld[k]).trim(); return x !== '' && !/^\d+(\.\d+)?$/.test(x); }, badL = edL && Object.keys(NUMS).some(wrongL);
    const endLimits = () => { this.set({ fedit: null, menu: null }); setTimeout(() => { const el = document.getElementById('flim-edit'); if (el) el.focus(); }, 60); };
    const saveLimits = () => { if (!edL || badL) return; const was = S.fset; this.set({ fset: Object.assign({}, ld) }); endLimits(); this.toast('The limits are changed. Nothing that runs is stopped.', () => this.set({ fset: was })); };
    const limKey = (e) => { if (!edL) return; if (e.key === 'Escape' && !this.state.menu) { e.stopPropagation(); endLimits(); } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || e.target.tagName === 'INPUT')) { e.preventDefault(); saveLimits(); } };
    const limCell = (r) => { const num = edL && r.id in NUMS, pick = edL && (r.id === 'builders' || r.id === 'testers'), w = num && wrongL(r.id);
      return { lshow: !num && !pick, num, pick, val: num || pick ? String(ld[r.id]) : '', unit: NUMS[r.id] || '', edge: w ? 'var(--bad)' : 'var(--edge)', invalid: w ? 'true' : 'false', inLabel: 'Limit of ' + r.name.toLowerCase() + (NUMS[r.id] ? ', in ' + NUMS[r.id].replace('$ in all', 'dollars') : ''), inTip: w ? 'Type a number, or leave it empty for no limit' : r.used + ' in use. Empty means no limit',
        type: (e) => putE(r.id, e.target.value), pickLabel: r.name + ' at once: ' + ld[r.id], pickLimit: (e) => this.openMenu(e, r.name + ' at once', ['1', '2', '3', '4', '5'].map((n) => this.item(n, () => putE(r.id, n), { checked: String(ld[r.id]) === n }))) }; };
    const grants = (L.perm ? [{ id: 'perm', ref: 'All', act: 'Edit', target: 'flows/**', when: 'now, until you revoke it', use: 'From Health, for Builders', state: 'Active' }] : []).concat([
      { id: 'g1', ref: 'CRT-741', act: 'Run', target: 'chromium', when: '14:18, until this run ends', use: '2 of 5 checks so far', state: 'Active' },
      { id: 'g2', ref: '#49', act: 'Edit', target: 'src/shared/Clock.cs', when: '13:05 to 13:40', use: '1 file changed, its tests pass', state: '' },
      { id: 'g3', ref: '#48', act: 'Edit', target: 'src/layout/Shell.razor', when: '11:32 to 12:10', use: '1 file changed', state: '' },
      { id: 'g4', ref: '#44', act: 'Edit', target: 'src/payments/Pay.razor', when: '', use: 'Not needed after all', state: 'Not given' },
      { id: 'g5', ref: '#46', act: 'Edit', target: 'src/layout/Footer.razor', when: 'Tue, 14:20 to 14:45', use: 'Undone, its tests failed', state: 'Taken back' },
    ]);
    const revoked = S.revoked || {}, live = (g) => g.state === 'Active' && !revoked[g.id];
    const waits = { limits: S.limitsFull ? 1 : 0, access: 0, edits: S.editDone ? 0 : 1, sources: 0 };
    const move = (e) => {
      const i = this.SECTIONS.findIndex((s) => s.id === at), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: this.SECTIONS.length - 1 }[e.key];
      if (to === undefined || !this.SECTIONS[to]) return;
      e.preventDefault(); this.toSection(this.SECTIONS[to].id); setTimeout(() => this.focusSection(), 30);
    };
    const flags = {}; this.SECTIONS.forEach((s) => { flags[s.id] = s.id === at; });
    waits.health = n;
    const tips = { health: (n ? n + (n === 1 ? ' suggestion waits' : ' suggestions wait') : 'Nothing to suggest') + ', ' + kept + (kept === 1 ? ' rule' : ' rules') + ' in effect', limits: full ? full.name + ' is at its limit, 2 starts wait' : top.name + ' at ' + Math.round(top.share * 100) + '%, $25.50 spent today', edits: S.editDone ? 'Your edits' : '1 edit of yours the team has not taken up yet' };
    const secs = this.SECTIONS.map((s) => Object.assign({ iPulse: false, iGauge: false, iPeople: false, iLock: false, iEdit: false, iVersions: false, iSkills: false, iSources: false, id: s.id, name: s.name, open: () => this.toSection(s.id), sel: s.id === at, cur: s.id === at ? 'page' : 'false', tab: s.id === at ? '0' : '-1', bg: s.id === at ? 'var(--sel)' : 'transparent',
      hasCount: (waits[s.id] || 0) > 0, count: String(waits[s.id] || 0), countC: s.id === 'limits' && full ? 'var(--warn)' : 'var(--sec)', tip: tips[s.id] || s.name }, { [s.icon]: true }));
    const recOpen = S.recOpen || {}, icons = { iRun: false, iWarn: false, iTrash: false, iEdit: false, iUp: false };
    const record = (S.cleaned ? [{ at: 'now', icon: 'iTrash', text: 'Cleaned up 2 build caches', end: '0.9 GB' }] : []).concat(this.RECORD).map((r) => Object.assign({}, icons, { [r.icon]: true }, { at: r.at, text: r.text, parts: this.rich(r.text), end: r.end || '', c: r.icon === 'iWarn' ? 'var(--warn)' : 'var(--muted)', many: !!r.rows, one: !r.rows, isOpen: !!recOpen[r.text], isShut: !recOpen[r.text], exp: recOpen[r.text] ? 'true' : 'false',
      flip: () => this.set({ recOpen: Object.assign({}, recOpen, { [r.text]: !recOpen[r.text] }) }), rows: recOpen[r.text] ? (r.rows || []).map(([when, text]) => ({ at: when, parts: this.rich(text) })) : [] }));
    const days = [[9.4, 2.6, 2.1], [14.1, 3.2, 2.8], [6.2, 1.4, 1.6], [18.6, 3.4, 3.1], [21.3, 3.9, 3.8], [12.8, 3.1, 2.9], [25.5, 3.4, S.limitsFull ? 4 : 3.3]], dTop = 25.5;
    const trees = [['', 'OpenIDEA', 'editor, servers, agents', 0.3, 0.7, 0.5], ['B', 'CRT-733', 'building', 0.8, 1.1, 1.2], ['B', 'task-49', 'tests', 0.5, 0.7, 0.9], ['R', 'pr-8790', 'review', 0.2, 0.4, 0.6], ['Y', 'main', 'you', 0, 0, 0.6]];
    if (S.limitsFull) [[0.3, 0.7], [1.4, 1.6], [1.2, 1.1], [0.2, 0.3], [0, 0.3]].forEach(([c, m], i) => { trees[i][3] = c; trees[i][4] = m; });
    if (S.cleaned) { trees[1][5] = 0.7; trees[4][5] = 0.2; }
    const off = S.skillOff || {}, read = S.srcRead || {}, undone = S.usesUndone || {};
    const old = this.vLimits().lim, pick = (id) => res.find((r) => r.id === id);
    const opens = (id) => { const t = this.task(id); return { ref: this.ref(id), title: t.title, open: () => this.openTask(id) }; };
    const told = S.toast && S.toast.learned;
    const uses = trees.map(([c, name, what, cpu, mem, disk]) => ({ who: W(c || 'L'), isIde: !c, isApp: false, isTree: !!c, font: c ? "'JetBrains Mono', ui-monospace, Menlo, monospace" : 'inherit', name, what, cpu: String(cpu), mem: mem + ' GB', disk: disk + ' GB', indent: c ? '22px' : '0', w: c ? '400' : '600', nc: c ? 'var(--sec)' : 'var(--fg)' }));
    // The IDE on one line, the project on the next with its worktrees under it: both sums are in the table above.
    const sum = (i) => String(Math.round(trees.slice(1).reduce((a, t) => a + t[i], 0) * 10) / 10);
    const split = [uses[0], Object.assign({}, uses[0], { isIde: false, isApp: true, name: 'orders', what: 'builds, tests, runs', cpu: sum(3), mem: sum(4) + ' GB', disk: sum(5) + ' GB' })].concat(uses.slice(1));
    return Object.assign(told ? { toast: this.vNotice(S.toast, () => { this.set({ toast: null }); this.learn(told, false); }) } : {}, {
      // The popup in the status bar shows the same limits and leads here.
      lim: Object.assign({}, old, { change: () => { this.toSection('limits'); this.editLimits(); }, clean: () => { this.toSection('limits'); this.openDialog('clean'); }, byDay: () => this.toSection('limits'), trees: uses,
        res: ['cpu', 'mem', 'disk'].map(pick).map((r) => ({ name: r.name, value: r.limit === 'No limit' ? r.used : r.used.split(' ')[0] + ' of ' + r.limit, wUsed: r.wUsed, wHeld: r.wHeld, peak: r.peakAt, c: r.c, tip: r.tip })), days: old.days.map((d, i) => Object.assign({}, d, { tip: this.DAYS[i] + ': $' + days[i][0].toFixed(2) })) }),
      fac: { secs, move, is: flags, toHealth: () => this.toSection('health'), dlg: this.vDialog(),
        // Limits and use
        res: res.map((r, i) => Object.assign({ top: i === 3 || i === 5 || i === 7 ? 'var(--line)' : 'transparent' }, r, limCell(r))), change: () => this.editLimits(), lshow: !edL, ledit: edL, cancelLimits: endLimits, saveLimits, limKey, limOp: badL ? '.5' : '1', limOff: badL ? 'true' : 'false', clean: () => this.openDialog('clean'), cleanOff: !!S.cleaned, canClean: !S.cleaned,
        days: days.map(([usd, cpu, mem], i) => ({ day: this.DAYS[i], usd: '$' + usd.toFixed(2), cpu: String(cpu), mem: mem + ' GB', w: Math.round((usd / dTop) * 100) + '%', c: i === 6 ? 'var(--info)' : 'color-mix(in srgb, var(--info) 45%, var(--track))' })).reverse(),
        trees: split,
        costs: [[46, '7', '$12.40'], [41, '6', '$9.80'], [40, '5', '$6.10'], [38, '4', '$7.35'], [36, '3', '$8.20'], [35, '2', 'Unknown'], [33, '1', '$5.60']].map(([id, v, usd]) => Object.assign(opens(id), { v, usd, c: usd === 'Unknown' ? 'var(--muted)' : 'var(--fg)', tip: usd === 'Unknown' ? 'An agent did not report its cost' : '' })),
        record,
        // Team and delegation
        team: [['L', '', ''], ['B', 'builders', '#44 #48 #49'], ['T', 'testers', 'CRT-741'], ['R', '', '#43 CRT-733']].map(([c, ck, on]) => { const name = W(c).name, mk = 'm' + c, ek = 'e' + c, ak = 'a' + c;
          return { who: W(c), name, count: ck ? String(v(ck)) : '1', canCount: ed && !!ck, fixCount: !(ed && ck), model: v(mk), effort: v(ek), alt: v(ak), edit: ed, show: !ed, on: on ? this.rich(on) : this.rich('The whole board'), onC: on ? 'inherit' : 'var(--sec)',
            countLabel: name + 's at once: ' + v(ck), pickCount: choose(name + 's at once', ck, ['1', '2', '3', '4']), modelLabel: 'Model of the ' + name + ': ' + v(mk), pickModel: choose('Model of the ' + name, mk, MODELS),
            effortLabel: 'Effort of the ' + name + ': ' + v(ek), pickEffort: choose('Effort of the ' + name, ek, ['Low', 'Medium', 'High', 'Max']), altLabel: 'If ' + v(mk) + ' is not available: ' + v(ak), pickAlt: choose('If ' + v(mk) + ' is not available', ak, ['Waits'].concat(MODELS.filter((m) => m !== v(mk)))) }; }),
        edit: ed, show: !ed, startEdit, cancelEdit: endEdit, saveEdit, editKey, saveOp: edBad ? '.5' : '1', saveOff: edBad ? 'true' : 'false',
        terms: { goal: v('goal'), areas: v('areas'), closed: v('closed'), review: v('review'), hasReview: v('review') !== 'No date' }, goalEdge: edBad ? 'var(--bad)' : 'var(--edge)',
        typeGoal: (e) => putE('goal', e.target.value), typeAreas: (e) => putE('areas', e.target.value), typeClosed: (e) => putE('closed', e.target.value), reviewLabel: 'Review date: ' + v('review'), pickReview: choose('Review date', 'review', ['30 December', '8 January', '23 January', '23 March', 'No date']),
        alone: ['Assign tasks and order the backlog', 'Add linked tasks inside the goal', 'Open one more file for one attempt', 'Start again with someone else', 'Push fixes to an open pull request'].concat(L.perm ? ['Let Builders edit flows/**'] : []).map((t) => ({ t })),
        yours: ['Anything protected, and payment rules', 'Opening a pull request', 'Going past a limit', 'Changing a check you set', 'Secrets, publishing, deleting for good'].map((t) => ({ t })),
        uses: [['u1', '14:02', 'Moved CRT-741 ahead of #44', 'It was raised to High in Jira'], ['u2', '13:05', 'Opened one more file for #49', 'The queue needs the shared clock'], ['u3', '11:20', 'Moved CRT-719 behind CRT-733', 'The email needs the refusal text']].map(([id, when, what, why]) => ({ when, what: this.rich(what), why: this.rich(why), can: !undone[id], not: !!undone[id], undo: () => { this.set({ usesUndone: Object.assign({}, undone, { [id]: true }) }); this.toast('Undone. The Lead is told.', () => this.set({ usesUndone: Object.assign({}, this.state.usesUndone, { [id]: false }) })); } })),
        toAccess: () => this.toSection('access'), toTeam: () => this.toSection('team'),
        // Access given
        grants: grants.map((g) => { const on = live(g), back = revoked[g.id]; return { ref: g.ref, isTask: g.ref !== 'All', isAll: g.ref === 'All', open: () => this.openTask(+g.ref.slice(1)), act: g.act, target: g.target, when: back ? g.when.split(',')[0] + ' to now' : g.when, use: g.use, state: back ? 'Taken back' : g.state, stateC: on ? 'var(--link)' : 'var(--muted)', on,
          revoke: () => { if (g.id === 'perm') return this.learn('perm', false); this.set({ revoked: Object.assign({}, revoked, { [g.id]: true }) }); this.toast('Taken back. The Tester is told.', () => this.set({ revoked: Object.assign({}, this.state.revoked, { [g.id]: false }) })); } }; }),
        nActive: grants.filter(live).length + ' active now',
        // Your edits
        draftOn: !S.editDone, draftOff: !!S.editDone, draftDone: S.editDone || '', attach: () => this.editTo('Attached to CRT-733. Its people are told and keep your lines.'), other: (e) => this.openMenu(e, 'Attach to a Task', [48, 49, 44].map((id) => this.item(this.ref(id) + ' ' + this.task(id).title, () => this.editTo('Attached to ' + this.ref(id) + '. Its people are told and keep your lines.')))), makeTask: () => this.editTo('It is a task now. The Lead adds its checks.'), leave: () => this.editTo('It stays a draft, in no task.'),
        own: [[48, '1 file', '+3 \u22121', '14:12', 'You own these lines until you give them back'], [49, '2 files', '+11 \u22124', 'Tue', 'Given back to the Builder']].map(([id, files, count, when, note]) => Object.assign(opens(id), { files, count, when, note })),
        // Versions
        versions: [[7, 46, '10:12'], [6, 41, 'Tue 16:20'], [5, 40, 'Tue 10:48'], [4, 38, 'Mon 15:05'], [3, 36, 'Mon 09:52'], [2, 35, '18 Dec'], [1, 33, '17 Dec']].map(([v, id, when]) => Object.assign(opens(id), { v: 'Version ' + v, when, pr: this.TASKS[id].pr, cur: v === 7, old: v !== 7, restore: () => this.openDialog('restore', v), label: 'Restore Version ' + v })),
        // Skills
        skills: [['pr', 'Opens a pull request with its proof', 'L R', 9], ['verify', 'Runs the app and takes pictures', 'T', 14], ['review-style', 'How this team words a review', 'R', 6], ['http-flows', 'Writes and runs API flows', 'B T', 11], ['menu-photos', 'Sizes and names photos of dishes', 'B', 0]].map(([name, what, by, used]) => ({ name, what, by: by.split(' ').map((c) => W(c)), used: used ? used + ' times' : 'never', c: used ? 'var(--fg)' : 'var(--muted)', dim: off[name] ? '.55' : '1', state: off[name] ? 'Turn On' : 'Turn Off', label: (off[name] ? 'Turn On ' : 'Turn Off ') + name,
          flip: () => { this.set({ skillOff: Object.assign({}, off, { [name]: !off[name] }) }); this.toast(name + (off[name] ? ' is on again.' : ' is off for new tasks.'), () => this.set({ skillOff: off })); } })),
        // Sources
        sources: [['jira', 'iTicket', 'Jira', 'CRT, tickets assigned to you', '15:05', '2 changes'], ['prs', 'iPr', 'Azure DevOps', 'Pull requests and their comments', '15:05', '1 comment'], ['git', 'iBranch', 'Git history', 'main, since 1 December', '09:00', ''], ['docs', 'iFile', 'Project notes', 'docs/ and learned.md', '09:00', '']].map(([id, icon, name, what, when, got]) => Object.assign({ iTicket: false, iPr: false, iBranch: false, iFile: false, name, what, when: read[id] ? 'now' : when, got: read[id] ? 'up to date' : got, label: 'Read ' + name + ' Now', read: () => this.set({ srcRead: Object.assign({}, read, { [id]: true }) }) }, { [icon]: true })),
        readAll: () => this.set({ srcRead: { jira: true, prs: true, git: true, docs: true } }),
      },
    });
  }
  editTo(text) { this.set({ editDone: text }); this.toast(text, () => this.set({ editDone: '' })); }
