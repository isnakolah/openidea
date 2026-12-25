  /* ---------- the title bar: where, Build, Run ---------- */
  RW_CONFS = [
    { id: 'api', name: 'Orders API', kind: 'iApp', base: 5000 },
    { id: 'web', name: 'Shop Web', kind: 'iWeb', base: 5173, plain: true },
    { id: 'all', name: 'Orders API and Shop Web', kind: 'iAll', base: 5173, parts: 'Starts both, the API first' },
    { id: 'tests', name: 'Order Tests', kind: 'iTest', tests: true },
  ];
  // What a task brings itself. They are run where the task is, so other places do not list them.
  RW_OWN = {
    52: [{ id: 'flow', name: 'Place an order', kind: 'iFlow', own: 'flows', note: 'API flow, 6 steps' }, { id: 'checks', name: 'Acceptance checks', kind: 'iTest', own: 'checks', note: '3 criteria' }],
    pr: [{ id: 'menu', name: 'Read the menu', kind: 'iFlow', own: 'pr', note: 'API flow, 3 steps' }],
  };
  // Every worktree keeps one number, and its ports are the project's ports plus that number.
  RW_SLOT = { main: 0, 43: 1, 52: 2, 45: 3, 49: 4, 50: 5, 44: 6, 48: 7, pr: 8 };
  RW_RUNS = [
    { id: 'a', at: 52, conf: 'api', who: 'T', mins: 12 },
    { id: 'b', at: 45, conf: 'web', who: 'T', mins: 31 },
    { id: 'c', at: 48, conf: 'tests', who: 'B', mins: 1, note: '14 of 61' },
  ];
  RW_BUILDS = {
    main: { s: 'none', why: 'Shop.cs changed after the last build' }, 52: { s: 'ok', who: 'B', when: '14:49' }, 43: { s: 'ok', who: 'B', when: '14:12' }, 45: { s: 'ok', who: 'B', when: '14:20' },
    48: { s: 'ok', who: 'B', when: '14:58' }, 50: { s: 'ok', who: 'B', when: '14:41' }, 44: { s: 'now', who: 'B', pct: 57 }, 49: { s: 'bad', who: 'B', when: '15:04' }, pr: { s: 'none', why: 'Nobody has built it here yet' },
  };
  RW_ERRORS = [
    { file: 'WaitingList.cs:31', text: '\u2018Queue\u2019 has no member \u2018First\u2019' },
    { file: 'WaitingListController.cs:18', text: 'Cannot convert \u2018Guest\u2019 to \u2018GuestId\u2019' },
  ];
  rwRuns() { return this.state.rwRuns || this.RW_RUNS; }
  rwBuildOf(p) { return (this.state.rwBuilds || {})[p] || this.RW_BUILDS[p] || { s: 'none', why: 'Nobody has built it here yet' }; }
  rwSetBuild(p, b) { this.set({ rwBuilds: Object.assign({}, this.state.rwBuilds || {}, { [p]: b }) }); }
  rwHasTree(id) { const t = this.TASKS[id] && this.task(id); return !!t && !t.hidden && t.stage >= 1 && t.stage < 4; }
  rwTabPlace() {
    const S = this.state;
    if (S.at === 'review') return 'pr';
    if ((S.at === 'task' && this.rwHasTree(S.task))) return S.task;
    if ((S.at === 'file' || S.at === 'console') && this.rwHasTree(52)) return 52;
    return 'main';
  }
  rwAt() { const k = this.state.rwKeep; return k !== undefined && k !== null && (k === 'main' || k === 'pr' || this.rwHasTree(k)) ? k : this.rwTabPlace(); }
  rwWhere(p) { return p === 'main' ? 'orders' : this.rwRef(p); }
  rwFont(p) { return p === 'main' ? 'inherit' : "'JetBrains Mono', ui-monospace, Menlo, monospace"; }
  rwRef(p) { return p === 'main' ? 'main' : p === 'pr' ? 'PR ' + this.REVIEW.pr : this.ref(p); }
  rwTitle(p) { return p === 'main' ? 'orders' : p === 'pr' ? this.REVIEW.title : this.task(p).title; }
  rwFolder(p) { return p === 'main' ? 'orders' : 'orders.worktrees/' + (p === 'pr' ? this.REVIEW.tree : this.task(p).ticket || 'task-' + p); }
  rwBranch(p) { return p === 'main' ? 'main' : p === 'pr' ? this.REVIEW.branch : p === 52 ? 'fix/CRT-733-refuse-late-orders' : this.task(p).ticket || 'task-' + p; }
  rwConf(id, p) { return this.RW_CONFS.concat((p !== undefined && this.RW_OWN[p]) || []).find((c) => c.id === id) || this.RW_CONFS[0]; }
  rwPicked(p) { const own = (this.state.rwOwn || {})[p]; return own ? this.rwConf(own, p) : this.rwConf(this.state.rwConfId || 'api', p); }
  rwPort(r) { const c = this.rwConf(r.conf, r.at); return c.base ? c.base + this.RW_SLOT[r.at] : null; }
  rwBy(code) { return code === 'Y' ? 'you' : 'the ' + this.who(code).name; }
  rwFor(m) { return m < 1 ? 'just now' : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; }
  rwTell(r) { return r.who === 'Y' ? '' : ' ' + this.who(r.who).name + ' is told.'; }

  /* what the buttons do */
  rwLater(id) { setTimeout(() => { const el = document.getElementById(id); if (el) el.focus({ preventScroll: true }); }, 40); }
  rwOpen(what, first) { this._rwFirst = first || ''; this.set({ rwPop: what, rwQ: '', menu: null, limitsOpen: false, askPop: null }); }
  rwShut(back) { this.set({ rwPop: null, rwQ: '' }); if (back) this.rwLater(back); }
  rwPick(c, p) {
    const own = Object.assign({}, this.state.rwOwn || {});
    if (c.own) own[p] = c.id; else delete own[p];
    this.set({ rwOwn: own }); if (!c.own) this.set({ rwConfId: c.id });
  }
  rwBuild(p, done, again) {
    if (this.rwBuildOf(p).s === 'now') return;
    const turn = this._rwTurn = (this._rwTurn || 0) + 1;
    let pct = 0;
    this._rwBuilding = p;
    this._rwBefore = this.rwBuildOf(p);
    this.rwSetBuild(p, { s: 'now', who: 'Y', pct });
    const step = () => {
      if (turn !== this._rwTurn) return;
      pct += again ? 9 : 14;
      if (pct < 100) { this.rwSetBuild(p, { s: 'now', who: 'Y', pct }); return void setTimeout(step, 260); }
      this._rwBuilding = null;
      // The errors of #49 are in its code: building it again finds them again.
      this.rwSetBuild(p, p === 49 ? { s: 'bad', who: 'Y', when: 'now' } : { s: 'ok', who: 'Y', when: 'now' });
      if (p === 49) this.set({ rwLaunch: null, rwWin: { kind: 'build', at: p } }); else if (done) done();
    };
    setTimeout(step, 260);
  }
  rwStopBuild(p) {
    this._rwTurn = (this._rwTurn || 0) + 1;
    this.rwSetBuild(p, this._rwBuilding === p && this._rwBefore ? this._rwBefore : { s: 'none', why: 'The last build was stopped' });
    this._rwBuilding = null; this.set({ rwLaunch: null });
  }
  rwStart(c, p, debug) {
    const S = this.state;
    if (S.rwLaunch) return;
    if (c.own) return this.rwOwnRun(c, p);
    const old = this.rwRuns().find((r) => r.at === p && r.conf === c.id);
    if (old && old.wait) return;
    const begin = () => {
      const run = Object.assign({}, old || { id: 'n' + Date.now(), at: p, conf: c.id, who: 'Y' }, { mins: 0, debug: !!debug, wait: !old && !!this.state.limitsFull, note: c.tests ? '0 of 61' : undefined });
      this.set({ rwLaunch: null, rwRuns: old ? this.rwRuns().map((r) => (r === old || r.id === old.id ? run : r)) : [run].concat(this.rwRuns()) });
      if (old) this.toast(c.name + ' in ' + this.rwWhere(p) + ' was restarted' + (debug ? ' with the debugger.' : '.') + this.rwTell(old));
    };
    const b = this.rwBuildOf(p);
    if (c.plain || S.rwNoPre || b.s === 'ok') return begin();
    if (b.s === 'now') return this.toast('A build runs in ' + this.rwWhere(p) + '. Run it when that is done.');
    this.set({ rwLaunch: { at: p, conf: c.id, debug: !!debug } });
    this.rwBuild(p, begin);
  }
  rwOwnRun(c, p) {
    if (c.own === 'pr') return this.toast('Read the menu passes in PR ' + this.REVIEW.pr + ', 3 steps.');
    this.openTask(52, c.own); this.toast(c.name + ' runs again in CRT-733.');
  }
  rwStop(r, back) {
    const all = this.rwRuns(), c = this.rwConf(r.conf, r.at);
    this.set({ rwRuns: all.filter((x) => x.id !== r.id), rwWin: this.state.rwWin && this.state.rwWin.run === r.id ? null : this.state.rwWin });
    this.toast(r.wait ? c.name + ' will not start.' : c.name + ' in ' + this.rwWhere(r.at) + ' is stopped.' + this.rwTell(r), () => this.set({ rwRuns: all }));
    if (back) this.rwLater(back);
  }
  rwTake(r, on) {
    const all = this.rwRuns();
    this.set({ rwRuns: all.map((x) => (x.id === r.id ? Object.assign({}, x, on ? { who: 'Y', was: r.who } : { who: r.was, was: null }) : x)) });
    this.toast(on ? 'It is yours now. The ' + this.who(r.who).name + ' leaves it alone.' : 'The ' + this.who(r.was).name + ' has it again.', () => this.set({ rwRuns: all }));
  }
  rwNow(r) { this.set({ rwRuns: this.rwRuns().map((x) => (x.id === r.id ? Object.assign({}, x, { wait: false, mins: 0 }) : x)) }); this.toast(this.rwConf(r.conf, r.at).name + ' started past the memory limit.'); }
  rwConsole(r) { this.set({ rwPop: null, rwWin: { kind: 'run', run: r.id }, bottom: null }); this.rwLater('rw-conf'); }
  rwVisit(r) {
    const port = this.rwPort(r), web = r.conf !== 'api';
    this.set({ rwPop: null });
    if (r.at === 52) return this.set({ at: 'work', view: 'browser', url: 'localhost:' + port + (web ? '/checkout' : '/'), running: true, menu: null });
    this.toast('localhost:' + port + ' opens in the Browser.');
  }
  rwRunItems(r) {
    const I = (l, f, o) => this.item(l, f, o), port = this.rwPort(r);
    if (r.wait) return [I('Start Now', () => this.rwNow(r)), I('Show Limits', () => this.set({ rwPop: null, limitsOpen: true })), this.SEP, I('Do Not Start', () => this.rwStop(r))];
    const out = [];
    if (port) out.push(I('Open in Browser', () => this.rwVisit(r)));
    out.push(I('Show Console', () => this.rwConsole(r)), I('Rerun', () => this.rwStart(this.rwConf(r.conf, r.at), r.at, false)), I('Debug', () => this.rwStart(this.rwConf(r.conf, r.at), r.at, true), { checked: !!r.debug }), this.SEP);
    if (r.who !== 'Y') out.push(I('Take Over', () => this.rwTake(r, true)));
    if (r.was) out.push(I('Hand Back to the ' + this.who(r.was).name, () => this.rwTake(r, false)));
    if (r.at !== 'main' && r.at !== 'pr') out.push(I('Go to ' + this.rwRef(r.at), () => { this.set({ rwPop: null }); this.openTask(r.at); }));
    out.push(this.SEP, I('Stop', () => this.rwStop(r)));
    return out;
  }
  rwBuildSay(p) {
    const b = this.rwBuildOf(p), n = this.RW_ERRORS.length;
    return b.s === 'ok' ? 'Up to date, built ' + (b.when === 'now' ? 'just now' : 'at ' + b.when) + ' by ' + this.rwBy(b.who) : b.s === 'bad' ? n + ' errors, built ' + (b.when === 'now' ? 'just now' : 'at ' + b.when) + ' by ' + this.rwBy(b.who) : b.s === 'now' ? 'Being built by ' + this.rwBy(b.who) + ', ' + b.pct + '%' : 'Not built. ' + b.why;
  }
  // A menu with long lines moves left until it is inside the window.
  rwFit() {
    setTimeout(() => {
      const m = this.state.menu, el = m && document.querySelector('[role="menu"][aria-label="' + m.label + '"]'); if (!el) return;
      const over = el.getBoundingClientRect().right + 8 - window.innerWidth;
      if (over > 0) this.set({ menu: Object.assign({}, m, { x: Math.max(8, parseFloat(m.x) - over) + 'px' }) });
    }, 20);
  }
  rwError(e) { this.set({ rwPop: null }); this.toast(e.file + ' opens from the worktree of #49.'); }
  rwBuildMenu(e, p) {
    const b = this.rwBuildOf(p), I = (l, f, o) => this.item(l, f, o), H = { head: true, label: this.rwBuildSay(p) };
    const errors = b.s === 'bad' ? this.RW_ERRORS.map((x) => I(x.text, () => this.rwError(x), { key: x.file })).concat([this.SEP]) : [];
    const acts = b.s === 'now' ? [I('Stop Build', () => this.rwStopBuild(p))] : [I('Build Project', () => this.rwBuild(p), { key: '\u2318F9' }), I('Rebuild Project', () => this.rwBuild(p, null, true))];
    this.openMenu(e, 'Build in ' + this.rwWhere(p), [H].concat(errors, acts, [this.SEP, I('Build Before Every Run', () => this.set({ rwNoPre: !this.state.rwNoPre }), { checked: !this.state.rwNoPre }), I('Open Build Window', () => this.set({ rwWin: { kind: 'build', at: p }, bottom: null }))]));
    this.rwFit();
  }

  // Escape closes the top thing only; arrows move in the open list; the shortcuts are the ones Run, Debug, Stop and Build have.
  rwKey = (e) => {
    const S = this.state, go = (sel, by) => {
      const all = Array.from(document.querySelectorAll(sel)); if (!all.length) return;
      const i = all.indexOf(document.activeElement); e.preventDefault();
      if (i <= 0 && by < 0 && document.getElementById('rw-q')) return document.getElementById('rw-q').focus();
      all[(i + by + all.length) % all.length].focus();
    };
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (S.menu) { if (by) return go('[role="menu"][aria-label="' + S.menu.label + '"] [role="menuitem"]', by); return this.onKey(e); }
    if (S.rwPop) {
      if (e.key === 'Escape') return this.rwShut(S.rwPop === 'place' ? 'rw-place' : 'rw-conf');
      if (by) return go('#rw-pop [data-rw]', by);
      const typing = e.target.id === 'rw-q';
      if (e.key === 'Enter' && typing) { const f = document.querySelector('#rw-pop [data-rw]'); if (f) { e.preventDefault(); f.click(); } return; }
      if (e.key === 'ArrowRight' && !typing) { const more = document.activeElement.parentElement.querySelector('[data-more]'); if (more) { e.preventDefault(); more.click(); } return; }
      return;
    }
    const p = this.rwAt(), c = this.rwPicked(p), run = this.rwRuns().find((r) => r.at === p && r.conf === c.id);
    const act = (f) => { e.preventDefault(); f(); };
    if (e.ctrlKey && e.altKey && !e.shiftKey && e.code === 'KeyR') return act(() => this.rwOpen('run'));
    if (e.ctrlKey && !e.altKey && !e.metaKey && e.code === 'KeyR') return act(() => this.rwStart(c, p, false));
    if (e.ctrlKey && !e.altKey && !e.metaKey && e.code === 'KeyD') return act(() => this.rwStart(c, p, true));
    if (e.metaKey && e.key === 'F9') return act(() => this.rwBuild(p));
    if (e.metaKey && e.key === 'F2') return act(() => { if (S.rwLaunch) this.rwStopBuild(S.rwLaunch.at); else if (run) this.rwStop(run); });
    const above = S.limitsOpen || S.mention || S.filesOpen || S.askPop || S.tbl || S.oAttach || S.oAsk;
    if (e.key === 'Escape' && S.rwWin && !above) return this.set({ rwWin: null });
    return this.onKey(e);
  };

  vRun() {
    const S = this.state;
    if (!S.bar) return { rw: { bar: false, noBar: true, win: false } };
    if (S.rwPop !== this._rwPop) {
      this._rwPop = S.rwPop;
      if (S.rwPop) setTimeout(() => {
        if (!document.hasFocus()) return;
        const el = S.rwPop === 'run' ? (this._rwFirst === 'row' && document.querySelector('#rw-pop [data-rw]')) || document.getElementById('rw-q') : document.querySelector('#rw-pop [aria-checked="true"]') || document.querySelector('#rw-pop [data-rw]');
        if (el) el.focus({ preventScroll: true });
      }, 40);
    }
    const p = this.rwAt(), tab = this.rwTabPlace(), kept = S.rwKeep !== undefined && S.rwKeep !== null && p === S.rwKeep, ref = this.rwRef(p), where = this.rwWhere(p), all = this.rwRuns();
    const c = this.rwPicked(p), run = all.find((r) => r.at === p && r.conf === c.id), launch = S.rwLaunch && S.rwLaunch.at === p && S.rwLaunch.conf === c.id;
    const live = !!run && !run.wait, wait = !!run && !!run.wait, port = live ? this.rwPort(run) : null, agent = live && run.who !== 'Y';
    const b = this.rwBuildOf(p), others = all.filter((r) => r !== run && !r.wait);
    const mono = "'JetBrains Mono', ui-monospace, Menlo, monospace";

    /* the places */
    const trees = Object.keys(this.TASKS).map(Number).filter((id) => this.rwHasTree(id)).sort((x, y) => this.task(y).stage - this.task(x).stage || y - x);
    const place = (k) => {
      const bk = this.rwBuildOf(k), n = all.filter((r) => r.at === k && !r.wait).length;
      const [state, col] = bk.s === 'bad' ? [this.RW_ERRORS.length + ' errors', 'var(--bad)'] : bk.s === 'now' ? ['building', 'var(--sec)'] : n ? [n + ' running', 'var(--muted)'] : ['', 'var(--muted)'];
      return { ref: this.rwRef(k), hasRef: k !== 'main', title: this.rwTitle(k), tip: this.rwFolder(k) + ', on ' + this.rwBranch(k), state, c: col, kept: kept && k === p, on: kept && k === p ? 'true' : 'false', pick: () => { this.set({ rwKeep: k }); this.rwShut('rw-place'); } };
    };

    /* the list: what runs, then what can be started here */
    const q = (S.rwQ || '').trim().toLowerCase(), hit = (text) => !q || text.toLowerCase().includes(q);
    const row = (r) => {
      const cf = this.rwConf(r.conf, r.at), prt = r.wait ? null : this.rwPort(r), here = r.at === p, wh = this.who(r.who);
      return { who: wh, ref: this.rwRef(r.at), f: this.rwFont(r.at), refC: here ? 'var(--fg)' : 'var(--sec)', name: cf.name, w: here && cf.id === c.id ? 600 : 400, debug: !!r.debug, waits: !!r.wait,
        note: r.wait ? '' : r.note || '', hasPort: !!prt, port: ':' + prt, time: r.wait ? 'waits' : this.rwFor(r.mins).replace('just now', 'now'),
        tip: (r.wait ? 'Waits for memory. Started by ' : 'Show the console. Started by ') + this.rwBy(r.who) + ' in ' + this.rwFolder(r.at), stopTip: r.wait ? 'Do Not Start' : 'Stop ' + cf.name + ' in ' + this.rwWhere(r.at),
        mk: 'rr:' + (r.id || r.at + r.conf), console: () => (r.wait ? this.rwLimits() : this.rwConsole(r)), open: () => this.rwVisit(r), now: () => this.rwNow(r), stop: () => this.rwStop(r), menu: (e) => this.openMenu(e, cf.name + ' in ' + this.rwRef(r.at), this.rwRunItems(r)) };
    };
    const runs = all.filter((r) => hit(this.rwConf(r.conf, r.at).name + ' ' + this.rwRef(r.at) + ' ' + this.rwTitle(r.at))).sort((x, y) => (y.at === p) - (x.at === p) || !!y.wait - !!x.wait).map(row);
    const conf = (x) => {
      const on = x.id === c.id, start = (d) => () => { this.rwPick(x, p); this.rwShut('rw-conf'); this.rwStart(x, p, d); };
      return Object.assign({ iApp: false, iWeb: false, iAll: false, iTest: false, iFlow: false, iFile: false, [x.kind]: true }, { name: x.name, on, cur: on ? 'true' : 'false', w: on ? 600 : 400, c: 'var(--fg)', note: x.note || '', tip: x.parts || 'Choose ' + x.name,
        pick: () => { this.rwPick(x, p); this.rwShut('rw-conf'); }, run: start(false), debug: start(true),
        menu: (e) => this.openMenu(e, x.name, [this.item('Run', start(false), { key: '\u2303R' }), this.item('Debug', start(true), { key: '\u2303D' }), this.SEP, this.item('Edit\u2026', () => this.toast('Run/Debug Configurations opens on ' + x.name + '.'), { key: 'F4' })]) });
    };
    const confs = this.RW_CONFS.filter((x) => hit(x.name)).map(conf), own = (this.RW_OWN[p] || []).filter((x) => hit(x.name)).map(conf);
    const mine = all.filter((r) => r.who === 'Y' && !r.wait), waits = all.filter((r) => r.wait).length;

    /* the console, or the build */
    const W = S.rwWin; let w = null;
    const L = (t, k) => ({ t, c: k || 'var(--fg)' });
    if (W && W.kind === 'build') {
      const k = W.at, bk = this.rwBuildOf(k), bad = bk.s === 'bad';
      w = { title: 'Build', ref: this.rwRef(k), name: this.rwTitle(k), who: this.who(bk.who || 'Y'), f: this.rwFont(k), hasErrors: bad, say: bad ? 'Failed ' + (bk.when === 'now' ? 'just now' : 'at ' + bk.when) + (bk.who !== 'Y' ? '. The ' + this.who(bk.who).name + ' has these errors too' : '') : this.rwBuildSay(k),
        hasAct: bk.s !== 'now', act: 'Build Again', actTip: 'Build in ' + this.rwWhere(k), go: () => this.rwBuild(k), canStop: bk.s === 'now', stop: () => this.rwStopBuild(k),
        errors: bad ? this.RW_ERRORS.map((x) => ({ text: x.text, at: x.file, go: () => this.rwError(x) })) : [],
        lines: [L('dotnet build orders.sln', 'var(--muted)'), L('  Orders.Domain built'), L('  Orders.Data built')].concat(bad ? [L('  Orders.Api failed with 2 errors', 'var(--bad)')] : bk.s === 'ok' ? [L('  Orders.Api built'), L('Build succeeded in 4.1 s', 'var(--ok)')] : []) };
    } else if (W) {
      const r = all.find((x) => x.id === W.run);
      if (r) {
        const cf = this.rwConf(r.conf, r.at), prt = this.rwPort(r), theirs = r.who !== 'Y';
        w = { title: 'Run', f: this.rwFont(r.at), hasErrors: false, ref: this.rwRef(r.at), name: cf.name, who: this.who(r.who), say: (r.was ? 'Yours. The ' + this.who(r.was).name + ' started it ' : 'Started by ' + this.rwBy(r.who) + ' ') + this.rwFor(r.mins) + (r.mins < 1 ? '' : ' ago'),
          hasAct: theirs || !!r.was, act: theirs ? 'Take Over' : 'Hand Back', actTip: theirs ? 'It becomes yours: no agent restarts or stops it' : 'The ' + this.who(r.was || 'T').name + ' may restart and stop it again', go: () => this.rwTake(r, theirs), canStop: true, stop: () => this.rwStop(r, 'rw-conf'), errors: [],
          lines: cf.tests ? [L('dotnet test tests/Orders.Tests', 'var(--muted)'), L('  Passed  Refuses_an_order_after_closing'), L('  Passed  Refuses_an_order_at_closing_time'), L('  14 of 61 done', 'var(--muted)')]
            : [L(cf.id === 'web' ? 'npm run dev' : 'dotnet run --project src/Orders.Api', 'var(--muted)'), L('Listening on http://localhost:' + prt, 'var(--ok)'), L('GET  /shops/7/menu   200   14 ms'), L('POST /orders         201   62 ms'), L('POST /orders         409   21 ms   Shop is closed')] };
      }
    }
    const locked = !!launch || wait, stoppable = live || wait || !!launch;
    // The Limits popup counts your waiting start too.
    const first = S.limitsOpen && all.find((r) => r.wait && r.who === 'Y');
    const lim = first ? { lim: Object.assign({}, this.vFactory().lim, { wait: 'Memory is at its limit. 3 starts wait and go on by themselves: ' + this.rwConf(first.conf, first.at).name + ' in ' + this.rwWhere(first.at) + ' first, then #53 Staff view of the day and the tests of CRT-741.' }) } : {};
    return Object.assign({ onKey: this.rwKey }, lim, { rw: {
      bar: true, noBar: false, win: !!w, w: w ? Object.assign(w, { hide: () => { this.set({ rwWin: null }); this.rwLater('rw-conf'); } }) : { errors: [], lines: [] },
      branch: this.rwBranch(tab), project: (e) => this.openMenu(e, 'Projects', [this.item('orders', null, { checked: true }), this.SEP, this.item('Open\u2026', null)]),
      branchMenu: (e) => this.openMenu(e, 'Branch', [{ head: true, label: 'In ' + this.rwFolder(tab) }, this.item('Update Project\u2026', null, { key: '\u2318T' }), this.item('Commit\u2026', null, { key: '\u2318K' }), this.item('Push\u2026', null, { key: '\u21e7\u2318K' })]),
      search: () => this.toast('Search Everywhere opens.'),

      place: p === 'main' ? '' : ref, hasPlaceName: p !== 'main', placeF: this.rwFont(p), placeS: '12px', where, kept, follows: !kept, isFollow: kept ? 'false' : 'true', tabPlace: 'now ' + this.rwWhere(tab), placeOpen: S.rwPop === 'place', placeExp: S.rwPop === 'place' ? 'true' : 'false', openPlace: () => this.rwOpen('place'), shutPlace: () => this.rwShut('rw-place'),
      placeTip: 'Build and run in ' + (p === 'main' ? 'orders itself, on ' + this.rwBranch('main') : ref + ' ' + this.rwTitle(p)) + (kept ? ', kept' : ', as the tab'),
      follow: () => { this.set({ rwKeep: null }); this.rwShut('rw-place'); }, places: ['main'].concat(trees, ['pr']).map(place),

      build: () => (b.s === 'now' ? undefined : this.rwBuild(p)), buildOff: b.s === 'now' ? 'true' : 'false', buildTip: 'Build in ' + where, buildC: b.s === 'now' ? 'var(--faint)' : 'var(--sec)', buildSay: this.rwBuildSay(p), buildMenu: (e) => this.rwBuildMenu(e, p),
      bNone: b.s === 'none', bOk: b.s === 'ok', bBad: b.s === 'bad', bNow: b.s === 'now', bN: String(this.RW_ERRORS.length), bPct: (b.pct || 0) + '%', bFrac: String((b.pct || 0) / 100), bMark: b.s, mMark: agent ? run.who : live ? 'you' : wait ? 'wait' : 'idle',

      conf: c.name, confTip: c.name + ' in ' + where + (launch ? ', starts when it is built' : wait ? ', waits for memory' : live ? ', started by ' + this.rwBy(run.who) + (run.mins < 1 ? ' just now' : ' ' + this.rwFor(run.mins) + ' ago') : ''),
      openRun: () => (S.rwPop === 'run' ? this.rwShut('rw-conf') : this.rwOpen('run')), shutRun: () => this.rwShut('rw-conf'), runOpen: S.rwPop === 'run', runExp: S.rwPop === 'run' ? 'true' : 'false',
      mAgent: agent, mWho: agent ? this.who(run.who) : this.who('Y'), mYou: live && !agent, mWait: wait, mIdle: !live && !wait, starting: !!launch,
      hasSlot: !!port || wait, noSlot: !port && !wait, slot: wait ? 'Waits' : ':' + port, slotC: wait ? 'var(--warn)' : 'var(--link)', slotF: wait ? 'inherit' : mono, slotTip: wait ? 'Memory is at its limit. It starts by itself when there is room' : 'Open localhost:' + port + ' in the Browser', slotGo: () => (wait ? this.rwOpen('run', 'row') : this.rwVisit(run)),
      again: live, first: !live, locked: locked ? 'true' : 'false', runC: locked ? 'var(--faint)' : 'var(--ok)', debugC: locked ? 'var(--faint)' : 'var(--sec)', debugOn: live && run.debug ? 'true' : 'false',
      run: () => (locked ? undefined : this.rwStart(c, p, false)), debug: () => (locked ? undefined : this.rwStart(c, p, true)),
      stop: () => (launch ? this.rwStopBuild(p) : run ? this.rwStop(run) : undefined), stopOff: stoppable ? 'false' : 'true', stopC: stoppable ? 'var(--bad)' : 'var(--faint)', stopTip: wait ? 'Do Not Start ' + c.name : launch ? 'Stop the build' : 'Stop ' + c.name + ' in ' + where + (agent ? ', the ' + this.who(run.who).name + ' is told' : ''),
      hasMore: others.length > 0, more: '+' + others.length, openMore: () => this.rwOpen('run', 'row'), moreTip: 'Also running: ' + others.map((r) => this.rwConf(r.conf, r.at).name + ' in ' + this.rwWhere(r.at)).join(', '),

      q: S.rwQ || '', typeQ: (e) => this.set({ rwQ: e.target.value }), runHead: waits ? 'Running and waiting' : 'Running', hasRuns: runs.length > 0, runs, hasMine: mine.length > 1, stopMine: () => { this.set({ rwRuns: all.filter((r) => r.who !== 'Y' || r.wait) }); this.toast(mine.length + ' of yours are stopped. The team\u2019s go on.', () => this.set({ rwRuns: all })); },
      hasWait: waits > 0 && !q, waitSay: 'Memory is at its limit, 4 of 4 GB', limits: () => this.rwLimits(),
      hasConfs: confs.length > 0, confs, startIn: 'Start in ' + where, hasOwn: own.length > 0, own, ownIn: 'Only in ' + ref, nothing: !runs.length && !confs.length && !own.length,
      edit: () => { this.rwShut('rw-conf'); this.toast('Run/Debug Configurations opens.'); },
    } });
  }
  rwLimits() { this.set({ rwPop: null, limitsOpen: true }); }
