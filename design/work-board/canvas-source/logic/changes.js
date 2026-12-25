  /* ---------- changes: the diff viewer ---------- */
  get DIFFS() {
    const S = this.state, pos = S.pos, bug = pos < 3, more = pos === 4;
    const cmp = bug ? '>' : '>=';
    const svc = { layer: 'Application', name: 'OrderService.cs', path: 'src/Orders/OrderService.cs', lang: 'cs', rows: [
      ['f', '52 unchanged lines'],
      ['c', 53, 53, '    /// <summary>Places an order, or says why it cannot be placed.</summary>'],
      ['c', 54, 54, '    public Result<Order> Place(NewOrder order)'],
      ['c', 55, 55, '    {'],
      ['c', 56, 56, '        var shop = shops.Get(order.ShopId);'],
      ['a', 57, '        var now = clock.Now;', 'ok'],
      ['a', 58, '        if (now ' + cmp + ' shop.ClosesAt)', bug ? 'part' : 'ok'],
      ['a', 59, more ? '            return Refuse("Shop is closed", shop.NextOpening(now));' : '            return Refuse("Shop is closed");', 'ok'],
      ['n', 'rev'],
      ['c', 57, 60, '        if (shop.IsAway)'],
      ['c', 58, 61, '            return Refuse("Shop is away");'],
      ['c', 59, 62, ''],
      ['m', 60, 63, '        return Accept(order, «clock.Now»);', '        return Accept(order, «now»);', 'ok'],
      ['c', 61, 64, '    }'],
    ] };
    if (pos === 1) svc.rows = svc.rows.filter((r) => r[0] !== 'm' && r[0] !== 'n').concat([]).map((r) => (r[0] === 'c' && r[1] === 60 ? r : r));
    if (pos === 1) svc.rows.splice(svc.rows.findIndex((r) => r[0] === 'c' && r[2] === 62) + 1, 0, ['c', 60, 63, '        return Accept(order, clock.Now);']);
    if (more) svc.rows.push(['f', '17 unchanged lines'], ['m', 79, 82, '    private static Result<Order> Refuse(string reason«»)', '    private static Result<Order> Refuse(string reason«, TimeOnly? opensAt = null»)', 'ok'], ['m', 80, 83, '        => Result<Order>.Refused(reason«»);', '        => Result<Order>.Refused(reason«, opensAt»);', 'ok']);
    else svc.rows.push(['f', '31 unchanged lines']);
    const tests = { layer: 'Tests', name: 'OrderServiceShould.cs', path: 'tests/Orders/OrderServiceShould.cs', lang: 'cs', rows: [
      ['f', '87 unchanged lines'],
      ['c', 88, 88, '    }'],
      ['c', 89, 89, ''],
      ['a', 90, '    [Fact]'], ['a', 91, '    public void Refuses_an_order_after_closing()'], ['a', 92, '    {'],
      ['a', 93, '        clock.Now = new TimeOnly(22, 30);'], ['a', 94, '        var result = service.Place(AnOrder());'],
      ['a', 95, '        Assert.Equal("Shop is closed", result.Reason);'], ['a', 96, '    }'], ['a', 97, ''],
      ['a', 98, '    [Fact]'], ['a', 99, '    public void Refuses_an_order_at_closing_time()'], ['a', 100, '    {'],
      ['a', 101, '        clock.Now = new TimeOnly(22, 0);'], ['n', 'pr'], ['a', 102, '        var result = service.Place(AnOrder());'],
      ['a', 103, '        Assert.Equal("Shop is closed", result.Reason);'], ['a', 104, '    }'],
      ['c', 90, 105, '}'],
    ] };
    const flow = { layer: 'Tests', name: 'place-an-order.http', path: 'flows/place-an-order.http', lang: 'http', rows: [
      ['f', '21 unchanged lines'],
      ['c', 22, 22, '### 3. After closing'],
      ['c', 23, 23, 'POST {{host}}/orders'],
      ['m', 24, 24, 'X-Test-Clock: «23:10»', 'X-Test-Clock: «22:30»'],
      ['c', 25, 25, ''],
      ['a', 26, '### 4. At closing time'], ['a', 27, 'POST {{host}}/orders'], ['a', 28, 'X-Test-Clock: 22:00'], ['a', 29, ''],
      ['a', 30, '> expect status 409'], ['a', 31, '> expect body.reason "Shop is closed"'].concat([]), ['a', 32, ''],
      ['c', 26, 33, '### 5. The guest sees it'],
      ['f', '9 unchanged lines'],
    ] };
    const shop = { layer: 'Domain', name: 'Shop.cs', path: 'src/Shops/Shop.cs', lang: 'cs', rows: [
      ['f', '27 unchanged lines'],
      ['c', 28, 28, '    public TimeOnly ClosesAt { get; init; }'],
      ['c', 29, 29, ''],
      ['a', 30, '    /// <summary>The next time the shop opens, seen from now.</summary>', 'ok'],
      ['a', 31, '    public TimeOnly NextOpening(TimeOnly now) =>', 'ok'],
      ['a', 32, '        now < OpensAt ? OpensAt : Tomorrow.OpensAt;', 'part'],
      ['a', 33, ''],
      ['c', 30, 34, '    public bool IsAway { get; init; }'],
      ['f', '12 unchanged lines'],
    ] };
    return pos === 1 ? [svc] : more ? [svc, shop, tests, flow] : [svc, tests, flow];
  }
  diffOf(d) {
    let adds = 0, dels = 0, blocks = 0, inBlock = false;
    d.rows.forEach((r) => { const ch = r[0] === 'a' || r[0] === 'd' || r[0] === 'm'; if (r[0] === 'a') adds++; if (r[0] === 'd') dels++; if (r[0] === 'm') { adds++; dels++; } if (ch && !inBlock) blocks++; if (r[0] !== 'n') inBlock = ch; });
    return Object.assign({ adds, dels, blocks }, d);
  }
  askLine(file, n) { this.set({ quote: file + ':' + n }); const el = document.querySelector('.talk textarea'); if (el) el.focus(); }
  vDiff() {
    const S = this.state, all = this.DIFFS, i = Math.min(S.file, all.length - 1), d = this.diffOf(all[i]);
    const tOn = { on: 'true', bg: 'var(--tb-sel)', fg: 'var(--strong)' }, tOff = { on: 'false', bg: 'transparent', fg: 'var(--muted)' };
    const words = S.hl === 'Highlight words', lines = S.hl !== 'Do not highlight';
    const covC = (c) => (!S.cov || !c ? 'transparent' : c === 'ok' ? 'var(--g-add)' : c === 'part' ? 'var(--warn)' : 'var(--bad)');
    const T = (src, w) => this.toks(words ? src : src.replace(/[«»]/g, ''), d.lang, w);
    const rows = [], urows = [];
    let prevCh = false;
    d.rows.forEach((r) => {
      const k = r[0];
      if (k === 'f') { if (S.collapsed) { rows.push({ isFold: true, fold: r[1] }); urows.push({ isFold: true, fold: r[1] }); } prevCh = false; return; }
      if (k === 'n') { const th = S.notesOff ? null : this.threadOf(r[1], d.name); if (th) { rows.push(th); urows.push(th); } return; }
      const first = !prevCh && k !== 'c'; prevCh = k !== 'c';
      const base = { isLine: true, first, lnC: k === 'c' ? 'var(--ln)' : 'var(--sec)', ask: () => this.askLine(d.name, k === 'a' ? r[1] : r[2]) };
      if (k === 'c') { rows.push(Object.assign(base, { ln: r[1], rn: r[2], ltoks: T(r[3]), rtoks: T(r[3]), lbg: 'transparent', rbg: 'transparent', band: 'transparent', cov: 'transparent' })); urows.push({ isLine: true, ln: r[1], rn: r[2], sign: ' ', signC: 'transparent', bg: 'transparent', toks: T(r[3]) }); }
      if (k === 'a') { const bg = lines ? 'var(--d-ins)' : 'transparent'; rows.push(Object.assign(base, { ln: '', rn: r[1], ltoks: [], rtoks: T(r[2]), lbg: 'transparent', rbg: bg, band: bg, cov: covC(r[3]) })); urows.push({ isLine: true, ln: '', rn: r[1], sign: '+', signC: 'var(--ok)', bg, toks: T(r[2]) }); }
      if (k === 'm') { const bg = lines ? 'var(--d-mod)' : 'transparent'; rows.push(Object.assign(base, { ln: r[1], rn: r[2], ltoks: T(r[3], 'var(--d-mod-w)'), rtoks: T(r[4], 'var(--d-mod-w)'), lbg: bg, rbg: bg, band: bg, cov: covC(r[5]) })); urows.push({ isLine: true, ln: r[1], rn: '', sign: '-', signC: 'var(--bad)', bg: lines ? 'var(--d-del)' : 'transparent', toks: T(r[3], 'var(--d-mod-w)') }, { isLine: true, ln: '', rn: r[2], sign: '+', signC: 'var(--ok)', bg: lines ? 'var(--d-ins)' : 'transparent', toks: T(r[4], 'var(--d-ins-w)') }); }
    });
    const at = Math.min(S.diffAt || 0, d.blocks - 1);
    const withThread = all.map((f, n) => (f.rows.some((r) => r[0] === 'n' && this.threadOf(r[1], f.name)) ? n : -1)).filter((n) => n >= 0);
    const nThreads = all.reduce((n, f) => n + f.rows.filter((r) => r[0] === 'n' && this.threadOf(r[1], f.name)).length, 0);
    const prNo = S.pos >= 3 ? '8768' : '';
    const pick = (list, key) => (e) => this.openMenu(e, key, list.map((l) => this.item(l, () => this.set({ [key]: l }), { checked: S[key] === l })));
    return { df: {
      path: d.path, right: 'fix/CRT-733-refuse-late-orders', rows, urows, isSide: !S.unified, isUnified: S.unified,
      counter: d.layer + ', ' + (i + 1) + '/' + all.length + ' files', count: (at + 1) + ' of ' + d.blocks + (d.blocks === 1 ? ' difference' : ' differences'),
      prev: () => this.set({ diffAt: (at - 1 + d.blocks) % d.blocks }), next: () => this.set({ diffAt: (at + 1) % d.blocks }),
      prevFile: () => this.set({ file: (i - 1 + all.length) % all.length, diffAt: 0 }), nextFile: () => this.set({ file: (i + 1) % all.length, diffAt: 0 }),
      filesMenu: (e) => { const items = []; ['Domain', 'Application', 'Tests'].forEach((layer) => { const rows = all.map((f, n) => [f, n]).filter(([f]) => f.layer === layer); if (!rows.length) return; items.push({ head: true, label: layer }); rows.forEach(([f, n]) => { const x = this.diffOf(f); items.push(this.item(f.name + '   +' + x.adds + ' \u2212' + x.dels, () => this.set({ file: n, diffAt: 0 }), { checked: n === i })); }); }); this.openMenu(e, 'Changed files, by layer', items); },
      source: () => this.set({ at: 'file', openFile: 0, bottom: null }),
      side: S.unified ? tOff : tOn, uni: S.unified ? tOn : tOff, setSide: () => this.set({ unified: false }), setUnified: () => this.set({ unified: true }),
      ws: S.ws, hl: S.hl, wsMenu: pick(['Do not ignore', 'Trim whitespaces', 'Ignore whitespaces', 'Ignore whitespaces and empty lines'], 'ws'), hlMenu: pick(['Highlight words', 'Highlight lines', 'Do not highlight'], 'hl'),
      col: S.collapsed ? tOn : tOff, toggleCollapse: () => this.set({ collapsed: !S.collapsed }), sync: tOn,
      cov: S.cov ? tOn : tOff, toggleCov: () => this.set({ cov: !S.cov }),
      notes: S.notesOff ? tOff : tOn, toggleNotes: () => this.set({ notesOff: !S.notesOff }),
      nThreads: nThreads ? String(nThreads) : '', notesTip: nThreads ? 'Show Comments: ' + nThreads + ' in these changes, from the team and the pull request' : 'Show Comments', nextThread: () => { const at = withThread.filter((n) => n > i)[0]; this.set({ file: at === undefined ? withThread[0] : at, diffAt: 0, notesOff: false }); },
      hasPr: !!prNo, pr: prNo, prState: S.pos === 4 ? 'merged' : 'open', prTip: 'Pull request ' + prNo + ', ' + (S.pos === 4 ? 'merged' : 'open') + ' in Azure DevOps. Its comments are shown on their lines here', openPr: () => this.toast('Pull request ' + prNo + ' opens in the Pull Requests window.'),
      revert: () => this.toast('Reverting is done in the task\u2019s worktree. Use Edit There.'),
      gear: (e) => this.openMenu(e, 'Diff settings', [this.item('Soft Wraps', null), this.item('Show Line Numbers', null, { checked: true }), this.item('Show Whitespaces', null), this.item('Show Indent Guides', null, { checked: true }), this.SEP, this.item('Breadcrumbs', null)]),
    } };
  }
  // The threads on the lines of a change: the team's own review notes, and what people wrote on the pull request.
  threadOf(key, file) {
    const S = this.state, pos = S.pos;
    if (pos < 3) return null;
    const mOpen = !!(S.threadMore || {})[key];
    const base = { isNote: true, isLine: false, isFold: false, isPr: false, canSend: false, canResolve: false, hasDoing: false, doing: '', hasMore: false, more: [], moreOn: mOpen, moreOpen: mOpen ? 'true' : 'false', moreRot: mOpen ? '90deg' : '0deg', moreLabel: '',
      toggleMore: () => this.set({ threadMore: Object.assign({}, S.threadMore || {}, { [key]: !mOpen }) }), send: this.noop, resolve: this.noop, openSrc: this.noop, stInfo: false, stBlock: false, stWork: false, stDone: false };
    const say = (code, time, text) => { const w = this.who(code); return { face: w, name: w.name, nameC: w.fg || 'var(--sec)', time, parts: this.rich(text) }; };
    if (key === 'rev') {
      if (!S.noteOpen) return null;
      return Object.assign(base, { state: 'Not blocking', stateC: 'var(--info)', stInfo: true, stateTip: 'A question from the Reviewer. The task goes on without an answer', edge: 'var(--edge-pop)', src: 'Review by the team',
        replyLabel: 'Ask the Team About This Line', reply: () => this.askLine(file, 58), canResolve: true, resolve: () => { this.set({ noteOpen: false }); this.toast('The note on line 58 is resolved.', () => this.set({ noteOpen: true })); },
        thread: [say('R', '14:58', 'Short, and nothing here the task does not need. Is the `now` variable needed?'), say('B', '15:00', 'Yes. The line that accepts the order uses the same reading of the clock.')],
        hasMore: true, moreLabel: 'What the agents told each other, 3 lines', more: [
          { k: 'Reviewer \u2192 Builder', t: 'OrderService.cs:57 `var now = clock.Now` could be inlined at :58 unless it is read again.' },
          { k: 'Builder \u2192 Reviewer', t: ':63 Accept(order, now) reads it again. Two calls to clock.Now could differ across 22:00:00.' },
          { k: 'Reviewer', t: 'Agreed, keep it. No change asked. Covered by Refuses_an_order_at_closing_time.' },
        ] });
    }
    if (key === 'pr') {
      const n = this.notesOf(52).filter((x) => x.id === 'n2')[0];
      if (!n) return null;
      const v = this.vNotes([n], 52)[0], done = n.state === 'done', work = n.state === 'work' || n.state === 'confirm';
      const person = (who, code, time, text) => { const f = this.face(who, code, 'pr'); return { face: f, name: who, nameC: f.fg || 'var(--sec)', time, parts: this.rich(text) }; };
      return Object.assign(base, { isPr: true, src: 'Pull request ' + n.ref, edge: 'color-mix(in srgb, var(--pr) 34%, var(--line))',
        state: v.state, stateC: v.stateC, stInfo: n.state === 'open', stWork: work, stDone: done || n.state === 'answered', stateTip: 'Written on the pull request in Azure DevOps',
        thread: [person(n.who, '', n.time, n.text)].concat(n.replies.map((x) => person(x.who, x.code, x.time, x.text))),
        hasDoing: !!n.doing, doing: n.doing || '',
        replyLabel: 'Reply on the Pull Request', reply: () => { this.set({ at: 'task', task: 52, tview: 'overview', reply: { id: n.id, mode: 'src' } }); },
        canSend: !!n.canSend, send: () => { this.set({ at: 'task', task: 52, tview: 'overview', reply: { id: n.id, mode: 'team' } }); },
        openSrc: () => this.toast('Pull request ' + n.ref + ' opens in the Pull Requests window.') });
    }
    return null;
  }
