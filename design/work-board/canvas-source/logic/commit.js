  /* ---------- the Committer: sorts what changed and writes the commits ---------- */
  // S.cm is the state of CRT-733 in this part of the canvas: work, clean, left, ask, secret. S.cmOwn is the person's own checkout.
  // Without either, every page is as it was: the hooks below hand through.
  CM_KIND = {
    ours: { i: 'kOurs', c: 'var(--muted)', head: 'Made by the team', tip: 'Made by the team while it worked' },
    gen: { i: 'kGen', c: 'var(--muted)', head: 'Generated', tip: 'Generated: a build makes it again' },
    other: { i: 'kOther', c: 'var(--sec)', head: 'Not part of this task', tip: 'Not part of this task' },
    yours: { i: 'kYours', c: 'var(--link)', head: 'Yours', tip: 'You changed it yourself' },
    secret: { i: 'kSecret', c: 'var(--bad)', head: 'A secret', tip: 'Holds a secret' },
    wait: { i: 'kWait', c: 'var(--warn)', head: '', tip: 'Waits for you' },
    next: { i: 'kNext', c: 'var(--info)', head: '', tip: 'The Committer adds it now' },
    now: { i: 'kNext', c: 'var(--info)', head: '', tip: 'Not sorted yet' },
  };
  // Every file: name, folder, status, its reason when it is left out, and its diff.
  CM_FILES = {
    svc: { from: 0 }, tests: { from: 1 }, flow: { from: 2 },
    mapper: { name: 'OrderMapper.cs', dir: 'src/Orders', s: 'mod', kind: 'other', why: 'Only reformatted', long: 'Three lines were reformatted. Nothing they do changes.', task: 'Reformat OrderMapper.cs', rows: [['f', '17 unchanged lines'], ['c', 18, 18, '    public static OrderView ToView(Order order)'], ['c', 19, 19, '    {'], ['m', 20, 20, '        return new OrderView«(»order.Id, order.Total, order.State);', '        return new OrderView«( »order.Id, order.Total, order.State);'], ['m', 21, 21, '    «}»', '    «}  »'], ['c', 22, 22, ''], ['m', 23, 23, '    «public  static» Money Total(Order order)', '    «public static» Money Total(Order order)'], ['f', '36 unchanged lines']] },
    shop: { name: 'Shop.cs', dir: 'src/Shops', s: 'mod', kind: 'yours', why: 'Your edit, 14:20', long: 'You changed it at 14:20. It stays here as you left it.', task: 'Shops close late on holidays', rows: [['f', '27 unchanged lines'], ['c', 28, 28, '    public TimeOnly ClosesAt { get; init; }'], ['a', 29, '    // Holidays close later, ask Noor Bakr which shops.'], ['a', 30, '    public TimeOnly? HolidayClosesAt { get; init; }'], ['c', 29, 31, ''], ['c', 30, 32, '    public bool IsAway { get; init; }'], ['f', '12 unchanged lines']] },
    env: { name: '.env.test', dir: '', s: 'add', kind: 'secret', why: 'Holds a key', long: 'Line 2 holds a key. It was never in a commit.', rows: [['a', 1, 'SHOP_CLOCK=22:00'], ['a', 2, 'PAYMENTS_KEY=«EXAMPLE-••••••••»']] },
    pic: { name: 'refused-order.png', dir: 'test-results', s: 'add', kind: 'ours', why: 'Picture of a trial', long: 'A picture the Builder took while trying it.', pic: true, rows: [['a', 1, '']] },
    dist: { name: 'app.js', dir: 'web/dist', s: 'mod', kind: 'gen', why: 'Build output, 1.4 MB', long: 'Build output, 1.4 MB.', big: true, rows: [['m', 1, 1, '', '']] },
    settings: { name: 'appsettings.Development.json', dir: 'src/Orders', s: 'mod', kind: 'other', why: 'You left it out', long: 'You left it out.', lang: 'json', task: 'A fixed clock for local runs', rows: [['c', 1, 1, '{'], ['c', 2, 2, '  "Shops": {'], ['c', 3, 3, '    "Reload": true'], ['m', 4, 4, '  }', '  }«,»'], ['a', 5, '  "Clock": {'], ['a', 6, '    "FixedAt": "22:00"'], ['a', 7, '  }'], ['c', 5, 8, '}']] },
    api: { name: 'OrderApiShould.cs', dir: 'tests/Orders', s: 'add', kind: 'secret', why: 'Holds a key', long: 'Line 9 holds a key.', rows: [['a', 1, 'public class OrderApiShould'], ['a', 2, '{'], ['a', 3, '    [Fact]'], ['a', 4, '    public async Task Refuses_an_order_after_closing()'], ['a', 5, '    {'], ['a', 6, '        clock.Now = new TimeOnly(22, 30);'], ['a', 7, ''], ['a', 8, '        // The test shop takes payments, so the refusal is tried for real.'], ['a', 9, '        api.PaymentsKey = «"EXAMPLE-••••••••"»;'], ['a', 10, '        var answer = await api.Post("/orders", AnOrder());'], ['a', 11, ''], ['a', 12, '        Assert.Equal(409, answer.Status);'], ['a', 13, '    }'], ['a', 14, '}']] },
    // The person's own checkout: a note on a booking.
    booking: { name: 'Booking.cs', dir: 'src/Tables', s: 'mod', rows: [['f', '11 unchanged lines'], ['c', 12, 12, 'public class Booking'], ['c', 13, 13, '{'], ['c', 14, 14, '    public int Guests { get; init; }'], ['c', 15, 15, '    public TimeOnly At { get; init; }'], ['a', 16, ''], ['a', 17, '    /// <summary>What the guests asked for, in their own words.</summary>'], ['a', 18, '    public string? Note { get; init; }'], ['c', 16, 19, '}']] },
    store: { name: 'BookingStore.cs', dir: 'src/Tables', s: 'mod', rows: [['f', '40 unchanged lines'], ['c', 41, 41, '    public void Save(Booking booking)'], ['c', 42, 42, '    {'], ['m', 43, 43, '        db.Insert(booking.Guests, booking.At);', '        db.Insert(booking.Guests, booking.At«, booking.Note»);'], ['c', 44, 44, '    }'], ['f', '18 unchanged lines']] },
    btest: { name: 'BookingShould.cs', dir: 'tests/Tables', s: 'mod', rows: [['f', '22 unchanged lines'], ['c', 23, 23, ''], ['a', 24, '    [Fact]'], ['a', 25, '    public void Keeps_the_note()'], ['a', 26, '    {'], ['a', 27, '        store.Save(ABooking("By the window"));'], ['a', 28, '        Assert.Equal("By the window", store.Last().Note);'], ['a', 29, '    }'], ['c', 24, 30, '}']] },
    view: { name: 'StaffView.razor', dir: 'web/Staff', s: 'mod', rows: [['f', '30 unchanged lines'], ['c', 31, 31, '    <td>@booking.Guests</td>'], ['a', 32, '    <td class="note" title="@booking.Note">@booking.Note</td>'], ['c', 32, 33, '</tr>']] },
    css: { name: 'staff.css', dir: 'web/Staff', s: 'mod', rows: [['f', '52 unchanged lines'], ['a', 53, '.note { max-width: 240px; overflow: hidden; text-overflow: ellipsis; }']] },
    todo: { name: 'todo.txt', dir: '', s: 'add', kind: 'yours', why: 'Your notes', long: 'Notes to yourself. They stay here.', lang: 'txt', rows: [['a', 1, 'note on a booking, then ask Ida about allergies'], ['a', 2, 'tablet: does the table plan scroll?']] },
    ownenv: { name: '.env.test', dir: '', s: 'add', kind: 'secret', why: 'Holds a key', long: 'Line 1 holds a key. It was never in a commit.', rows: [['a', 1, 'PAYMENTS_KEY=«EXAMPLE-••••••••»']] },
    ownsvc: { name: 'OrderService.cs', dir: 'src/Orders', s: 'mod', kind: 'other', why: 'Only white space', long: 'Only white space changed.', rows: [['f', '61 unchanged lines'], ['m', 62, 62, '«  »', '«»'], ['f', '22 unchanged lines']] },
  };
  CM_CASE = {
    clean: { left: [] },
    left: { left: ['mapper', 'shop', 'env', 'pic', 'dist'] },
    work: { sort: ['svc', 'tests', 'flow', 'mapper', 'shop', 'env', 'pic', 'dist'], left: [] },
    ask: { wait: 'settings', left: ['pic', 'dist'] },
    secret: { wait: 'api', left: ['pic'] },
  };
  CM_COMMITS = {
    task: [{ id: 'a', msg: 'CRT-733 Refuse orders once the shop has closed', files: ['svc', 'tests'] }, { id: 'b', msg: 'CRT-733 Try closing time in the order flow', files: ['flow'] }],
    own: [{ id: 'o1', msg: 'Keep a note with a table booking', files: ['booking', 'store', 'btest'] }, { id: 'o2', msg: 'Show the note in the staff view', files: ['view', 'css'] }],
  };
  CM_ASK = {
    ask: { q: 'Keep the fixed clock in the settings for everyone?', why: '`appsettings.Development.json` now stops the clock at 22:00. Handy for trying the refusal, but everyone who runs the shop gets it. No check needs it.', answers: ['Leave It Out', 'Include It', 'Move to Its Own Task'] },
    secret: { q: 'Move this key out of the code?', why: '`OrderApiShould.cs` holds a payments key on line 9. It is in no commit. The test can read it from `.env.local`, which Git ignores.', answers: ['Move It to .env.local', 'Not a Secret'] },
  };
  cmStarted = this.cmStart();

  cmPlain(t) { return t.replace(/`/g, ''); }
  cmMine() { const S = this.state; return !!S.cm && S.at === 'task' && S.task === 52; }
  cmOwnPlan() { const S = this.state; return !!S.cmOwn && S.at === 'file'; }
  cmDid() { return this.state.cmDone || {}; }

  // Which file is where, now. `own` is the person's checkout, otherwise the task.
  cmSorted(own) {
    const S = this.state, did = this.cmDid(), C = own ? { left: ['ownsvc', 'todo', 'ownenv'] } : this.CM_CASE[S.cm] || { left: [] };
    const to = (f) => did[f] || '', sort = C.sort || [];
    const commits = sort.length ? [] : this.CM_COMMITS[own ? 'own' : 'task'].map((c) => Object.assign({}, c, { msg: (S.cmMsg || {})[c.id] || c.msg, files: c.files.filter((f) => !to(f)).concat(own ? C.left.filter((f) => to(f) === c.id) : []) }));
    const kept = this.CM_COMMITS[own ? 'own' : 'task'].flatMap((c) => c.files), out = kept.filter((f) => to(f) === 'left');
    const wait = C.wait && !to(C.wait) ? [C.wait] : [];
    return { sort, commits: commits.filter((c) => c.files.length), wait, next: own ? [] : C.left.concat(C.wait || []).filter((f) => to(f) === 'next'), left: (C.wait && to(C.wait) === 'left' ? [C.wait] : []).concat(C.left.filter((f) => !to(f)), out) };
  }
  cmOrder(own) { const s = this.cmSorted(own); return s.sort.concat(s.wait, s.commits.flatMap((c) => c.files), s.next, s.left); }
  cmFile(f) {
    const F = this.CM_FILES[f];
    if (F.from === undefined) {
      const d = Object.assign({ id: f, layer: '', lang: 'cs' }, F, { path: (F.dir ? F.dir + '/' : '') + F.name });
      if (f === 'api' && this.cmDid().api === 'next' && this.state.answers[52] !== 'Not a Secret') d.rows = d.rows.map((r) => (r[1] === 9 ? ['a', 9, '        api.PaymentsKey = Settings.Read("PAYMENTS_KEY");'] : r));
      return d;
    }
    const S = this.state, p = S.pos; S.pos = 2;
    try { const d = this._cmBase()[F.from]; return Object.assign({ id: f, s: 'mod' }, d, { dir: d.path.slice(0, -d.name.length - 1) }); } finally { S.pos = p; }
  }
  cmAt(own) { const all = this.cmOrder(own), i = Math.min(own ? this.state.cmFile || 0 : this.state.file, all.length - 1); return { all, i, f: all[i] }; }
  cmGo(f, own) { const i = this.cmOrder(own).indexOf(f); this.set(own ? { cmFile: Math.max(0, i), diffAt: 0 } : { file: Math.max(0, i), diffAt: 0 }); }
  cmOpenLeft() { const s = this.cmSorted(false), f = s.wait[0] || s.left[0] || (s.commits[0] || { files: [s.sort[0]] }).files[0]; this.openChanges(this.cmOrder(false).indexOf(f)); }

  // One file goes somewhere else. The next file of the same list is shown, and Undo puts it back.
  cmMove(f, to, own, more) {
    const S = this.state, was = S.cmDone, ans = S.answers, before = this.cmSorted(own), n = Object.assign({}, this.cmDid(), { [f]: to }); if (!to) delete n[f];
    const name = this.CM_FILES[f].name || this.cmFile(f).name, from = own ? S.cmFile || 0 : S.file, wasLeft = before.left.indexOf(f);
    this.state.cmDone = n;
    const after = this.cmOrder(own), rest = this.cmSorted(own), i = after.indexOf(f);
    const show = i >= 0 ? i : Math.max(0, after.indexOf(rest.left[Math.min(Math.max(0, wasLeft), rest.left.length - 1)] || after[0]));
    this.state.cmDone = was;
    const say = { next: name + ' goes in. The Committer adds a commit, then the Tester starts again.', left: name + ' is left out. It stays in the folder.', gone: name + (this.CM_FILES[f].s === 'add' ? ' is deleted.' : ' is back to how main has it.'), task: '#58 ' + (this.CM_FILES[f].task || name) + ' is on the board, with this change.' }[to] || (to ? name + ' goes into \u201c' + this.CM_COMMITS.own.find((c) => c.id === to).msg + '\u201d.' : name + ' is in its commit again.');
    this.set(Object.assign({ cmDone: n, diffAt: 0 }, own ? { cmFile: show } : { file: show }, more || {}));
    this.toast((more && more.say) || say, () => this.set(Object.assign({ cmDone: was, answers: ans }, own ? { cmFile: from } : { file: from })));
    setTimeout(() => { const a = document.activeElement; if (!a || a === document.body || a.id === 'wb' || !a.isConnected) { const el = document.querySelector('[data-cm-row][aria-current="true"]'); if (el) el.focus(); } }, 90);
  }
  cmAnswer(label) {
    const S = this.state, f = this.CM_CASE[S.cm].wait, to = { 'Include It': 'next', 'Leave It Out': 'left', 'Move to Its Own Task': 'task', 'Not a Secret': 'next' }[label] || 'next';
    const say = S.cm === 'secret' ? (label === 'Not a Secret' ? 'Not a secret. OrderApiShould.cs goes in, and this value is not asked about again.' : 'The Builder moves the key to .env.local. The Committer adds the test without it.') : label === 'Leave It Out' ? 'Left out. The commits stay as they are.' : '';
    this.cmMove(f, to, false, Object.assign({ answers: Object.assign({}, S.answers, { 52: label }), menu: null, askPop: null }, say ? { say } : {}));
  }

  cmStart() {
    this.WHO.C = { code: 'C', name: 'Committer', bg: 'color-mix(in srgb, color-mix(in srgb, var(--bad) 55%, var(--warn)) 16%, transparent)', fg: 'color-mix(in srgb, color-mix(in srgb, var(--bad) 55%, var(--warn)) 80%, var(--strong))', edge: 'color-mix(in srgb, color-mix(in srgb, var(--bad) 55%, var(--warn)) 40%, transparent)' };
    this.AGENT_ICON.C = '<path fill="none" stroke="black" stroke-width="1.75" stroke-linecap="round" d="M1.5 8H4.5M11.5 8H14.5"/><circle fill="black" stroke="black" stroke-width="1" cx="8" cy="8" r="3"/>';
    const wrap = (name, fn) => { const old = this[name].bind(this); this[name] = (...a) => fn(old, ...a); };
    let P = Object.getPrototypeOf(this), D; while (P && !(D = Object.getOwnPropertyDescriptor(P, 'DIFFS'))) P = Object.getPrototypeOf(P);
    this._cmBase = () => D.get.call(this);
    // The viewer and the page name see every file in the order of the list; the counts see what is committed.
    Object.defineProperty(this, 'DIFFS', { configurable: true, get: () => (this._cmSee === 'own' ? this.cmOrder(true).map((f) => this.cmFile(f)) : !this.state.cm ? this._cmBase() : this._cmSee ? this.cmOrder(false).map((f) => this.cmFile(f)) : ['svc', 'tests', 'flow'].filter((f) => !this.cmDid()[f]).concat(this.cmSorted(false).next).map((f) => this.cmFile(f))) });
    const see = (how, fn) => { const was = this._cmSee; this._cmSee = how; try { return fn(); } finally { this._cmSee = was; } };

    const pats = this.PATTERNS, order = this.ORDER;
    Object.defineProperty(this, 'PATTERNS', { configurable: true, get: () => (this.state.cm ? [this.cmIgnore()].concat(pats) : pats) });
    Object.defineProperty(this, 'ORDER', { configurable: true, get: () => (this.cmNewTask() ? [58].concat(order) : order) });
    this.TASKS[58] = { get title() { return self.CM_FILES[self.cmNewTask() || 'mapper'].task; }, stage: 0, line: 'Taken out of CRT-733', size: 'Small', when: 'now', checks: ['The change is in, and nothing else changes'], goal: 'A change that was in the way of CRT-733 gets its own place.', get hidden() { return !self.cmNewTask(); } };
    const self = this;

    wrap('hero', (old) => { const S = this.state; if (!S.cm) return old(); return this.cmHero(old()); });
    wrap('checksOf', (old, id) => old(id));
    wrap('answer', (old, id, label) => (id === 52 && this.CM_ASK[this.state.cm] ? this.cmAnswer(label) : old(id, label)));
    wrap('vTask', (old) => {
      const r = old(); if (!this.state.cm || this.state.task !== 52) return r;
      const v = r.th.views.find((x) => x.label === 'Changes'); if (v) { v.count = String(this.cmSorted(false).sort.length || this.DIFFS.length); }
      const c = r.ov.checks[0]; if (c && c.did[0]) { c.did[0].text = 'Added the check in OrderService.cs'; c.did[0].time = '14:31'; if (c.time) c.time = '14:31'; c.tip = c.tip.replace('Writing it in OrderService.cs', 'Added the check in OrderService.cs'); }
      return r;
    });
    wrap('vOne', (old) => {
      if (!this.cmMine()) return old();
      const was = this.HERO_ACT; this.HERO_ACT = this.cmActs(was);
      try { return this.cmOne(old()); } finally { this.HERO_ACT = was; }
    });
    wrap('vDiff', (old) => {
      const S = this.state;
      if (this.cmOwnPlan()) { const f = S.file; S.file = S.cmFile || 0; try { return see('own', () => this.cmDiff(old(), true)); } finally { S.file = f; } }
      return S.cm ? see('task', () => this.cmDiff(old(), false)) : old();
    });
    wrap('vTalk', (old) => (this.state.cm ? this.cmTalk(see('task', old)) : old()));
    wrap('teamNow', (old) => (this.state.cm ? Object.assign({ mC: 'Sonnet 5.6', eC: 'High', aC: 'Haiku 5.5', cmNever: '.openidea/**, .env*, *.pem, *.key, test-results/**, tmp/**', cmStyle: 'Like the history', cmSplit: 'One concern each', cmEnd: 'Nothing', cmSize: '1 MB' }, old()) : old()));
    wrap('rwTabPlace', (old) => (this.state.cmOwn ? 'main' : old()));
    wrap('vFactory', (old) => (this.state.cm ? this.cmTeam(old()) : old()));
    if (this.state.cmEditAt) this.cmEditing();
  }

  cmEditing() { this.state.fedit = { draft: Object.assign({}, this.limitsNow(), this.teamNow(), this.termsNow()) }; }
  cmNewTask() { const d = this.cmDid(); return Object.keys(d).find((f) => d[f] === 'task') || ''; }
  cmHero(b) {
    const S = this.state, s = this.cmSorted(false), ask = this.CM_ASK[S.cm], open = s.wait.length > 0, more = s.next.length > 0, base = { stage: 2, people: ['T'], passed: 0, failed: 0, total: 3, pr: null, when: '1 min', line: '2 commits. The checks run' };
    if (S.cm === 'work') return Object.assign(b, base, { stage: 1, people: ['C'], line: 'Sorting 8 changed files', when: 'now' });
    if (open) return Object.assign(b, base, S.cm === 'secret' ? { stage: 1, people: ['C'], line: '' } : {}, { ask: Object.assign({ full: ask.answers }, ask, { why: this.cmPlain(ask.why) }) });
    if (more) return Object.assign(b, base, { stage: 1, people: [S.cm === 'secret' && S.answers[52] !== 'Not a Secret' ? 'B' : 'C'], line: S.cm === 'secret' && S.answers[52] !== 'Not a Secret' ? 'Moving the key out of the code' : 'Adding ' + this.cmFile(s.next[0]).name, when: 'now' });
    return Object.assign(b, base);
  }
  cmActs(old) {
    const S = this.state, s = this.cmSorted(false), left = s.left.length, C = (id, o) => Object.assign({ k: 'm', id, by: 'C', day: 'Today', time: '14:33', p: 1 }, o), n = (x) => x + (x === 1 ? ' file' : ' files');
    const out = old.filter((a) => a.p <= 1).concat([{ k: 'm', id: 'b0', by: 'B', day: 'Today', time: '14:31', p: 1, text: 'Added the check where the order is placed. A closed shop now answers `409` with the reason `shop_closed`.', chips: [{ t: 'OrderService.cs', n: '+4 \u22121', go: 'diff' }] }]);
    if (S.cm === 'work') return out;
    out.push({ k: 'h', w: 'Committer', i: 'branch', t: '**2 commits**, 3 files' + (S.cm === 'clean' ? '. Nothing left out' : ''), day: 'Today', time: '14:33', p: 1 });
    if (S.cm === 'left' && left) out.push(C('c0', { text: 'Left out ' + n(left) + ', among them a key in `.env.test` and your edit in `Shop.cs`. None of them is needed here.', chips: [{ t: 'Left out', n: n(left), go: 'diff' }] }));
    if (this.CM_ASK[S.cm]) out.push({ k: 'ask', id: 'ask', by: 'C', day: 'Today', time: '14:33', p: 1, text: '@You ' + this.CM_ASK[S.cm].q + ' ' + this.CM_ASK[S.cm].why });
    if (S.cm !== 'secret') out.push({ k: 'h', w: 'Lead', i: 'status', st: 2, t: 'Status **Building** \u2192 **Testing**', day: 'Today', time: '14:34', p: 1 });
    return out;
  }
  cmOne(r) {
    const S = this.state, o = r.o, s = this.cmSorted(false), n = s.left.length, st = this.fileStats(), W = o.work[1];
    if (!W) return r;
    const row = (state, text, sub, tip) => Object.assign({}, W, { mk: 'w:Commits', mm: 'wm:Commits', mt: 'wt:Commits', ms: text + sub, mv: state, isOk: state === 'ok', isNow: state === 'now', isYou: state === 'you', isBad: false, isNone: false, label: 'Commits', text, sub, hasSub: !!sub, tip, title: tip, go: () => this.cmOpenLeft(), hasGo: true, noGo: false, c: 'var(--link)' });
    const left = n ? n + ' left out' : '', nc = s.commits.length + ' commits';
    const files = Object.assign({}, W, { isOk: true, isNow: false, mv: 'ok', text: (S.cm === 'work' ? s.sort.length : st.n) + ' files' + (S.cm === 'work' ? '' : ', +' + st.adds + ' \u2212' + st.dels) });
    const mine = S.cm === 'work' ? row('now', 'Sorting 8 files', '', 'The Committer reads what changed') : s.wait.length ? row('you', nc, (S.cm === 'secret' ? '1 file held back' : '1 to decide') + (left ? ', ' + left : ''), 'One file waits for your answer') : s.next.length ? row('now', nc, '1 more being added', 'The Committer adds a commit') : row('ok', nc, left, n ? 'What was left out, and why' : 'Everything that changed is needed');
    o.work = [o.work[0], files, mine].concat(o.work.slice(2));
    const O = (isYou, text, goLabel, go) => Object.assign({}, o.ovw[0], { raw: text, parts: this.rd(text), isYou, isOk: !isYou, isBad: false, isNone: false, mv: isYou ? 'you' : 'ok', hasGo: !!go, goLabel: goLabel || '', go: go || this.noop });
    o.ovw = [O(false, 'The hours are now checked when the order is placed, not when the page loads.')];
    if (s.wait.length) o.ovw.push(O(true, S.cm === 'secret' ? 'A test holds a key. It waits for you before it goes into a commit.' : 'One changed file could go either way. The work goes on without it.', 'Look', () => this.cmOpenLeft()));
    o.ovw = o.ovw.map((w, i) => Object.assign(w, { mk: 'ovw' + i, mm: 'ovwm' + i, mt: 'ovwt' + i }));
    if (o.hasWhen) o.ovwWhen = 'by the Lead, 14:34';
    if (S.cm === 'work') Object.assign(o, { who: this.who('C'), whoName: 'Committer' });
    o.items.forEach((it) => (it.chips || []).forEach((c) => { if (c.t === 'Left out') c.go = () => this.cmOpenLeft(); else if (c.isDiff) c.go = () => this.openChanges(this.cmOrder(false).indexOf('svc')); }));
    return r;
  }
  cmTalk(r) {
    const S = this.state, t = r.talk; if (S.cm !== 'ask' || !t.waits) return r;
    // It stays out until it is answered, so nothing has to wait for the answer.
    const w = t.waits.find((x) => x.ref === this.ref(52)); if (!w) return r;
    Object.assign(w, { blocking: false, tag: 'Not blocking', tip: 'It is left out until you answer. The work goes on', c: 'var(--info)', edge: 'color-mix(in srgb, var(--info) 34%, var(--line))', tint: 'color-mix(in srgb, var(--info) 7%, var(--elev))' });
    const nb = t.waits.filter((x) => x.blocking).length, ns = t.waits.length - nb;
    t.blocks = nb ? nb + ' blocking' : ''; t.soft = ns ? ns + ' not blocking' : ''; t.waits = t.waits.filter((x) => x.blocking).concat(t.waits.filter((x) => !x.blocking));
    return r;
  }
  cmDiff(r, own) {
    const S = this.state, { all, i, f } = this.cmAt(own), d = r.df, s = this.cmSorted(own), n = s.left.indexOf(f), to = (k) => this.cmGo(all[(k + all.length) % all.length], own);
    const done = all.length - s.left.length;
    d.counter = n >= 0 ? 'Left out, ' + (n + 1) + '/' + s.left.length : s.sort.length || s.wait.includes(f) ? 'File ' + (i + 1) + '/' + all.length : (own ? 'Commit, ' : 'Kept, ') + (i + 1 - s.wait.length) + '/' + (done - s.wait.length);
    d.counter += ' files'; d.prevFile = () => to(i - 1); d.nextFile = () => to(i + 1); d.nThreads = ''; d.notesTip = 'Show Comments'; d.hasPr = false;
    d.filesMenu = (e) => this.openMenu(e, 'Changed files', [].concat(...[['Waits for you', s.wait], ['In the commits', s.commits.flatMap((c) => c.files).concat(s.next, s.sort)], ['Left out', s.left]].filter((g) => g[1].length).map(([head, list]) => [{ head: true, label: head }].concat(list.map((x) => this.item(this.cmFile(x).name, () => this.cmGo(x, own), { checked: x === f }))))));
    if (own && S.cmOwn !== 'plan') d.counter = (i + 1) + '/' + all.length + ' files';
    d.right = this.ref(52);
    if (own) { d.right = 'Your version'; d.source = () => this.toast('OrderService.cs opens in the editor.'); }
    return r;
  }

  // Health: what is left out again and again belongs in .gitignore, once.
  cmIgnore() {
    return { id: 'ignore', kind: 'suggest', icon: 'kUndo', hue: 'info', title: 'Left out of every commit', count: '6 times', tasks: [52, 44, 49],
      cause: 'Pictures of trials land in `test-results/`. The Committer leaves them out each time, and they show as changes in every worktree.',
      adds: 'Adds one line to .gitignore', name: 'Ignore test-results/', group: 'work',
      text: 'Add `test-results/` to `.gitignore`, as its own commit with the next task.', yes: 'Add to .gitignore', no: 'Not Now', done: 'test-results/ goes into .gitignore with the next task',
      evNote: '3 tasks, 6 commits', ev: [['', 'Left out `refused-order.png` and 1 more', 52], ['', 'Left out 7 pictures of the table plan', 44], ['', 'Left out `waiting-list.png`', 49]] };
  }

  cmTeam(r) {
    const S = this.state, fac = r.fac; if (!fac || !fac.team) return r;
    const at = this.section(), E = S.fedit, ed = !!E && E.kind !== 'limits' && at === 'team', cur = this.teamNow(), v = (k) => (ed && E.draft[k] !== undefined ? E.draft[k] : cur[k]), MODELS = ['Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5'];
    const put = (k, val) => this.set({ fedit: Object.assign({}, this.state.fedit, { draft: Object.assign({}, this.state.fedit.draft, { [k]: val }) }) });
    const choose = (label, k, opts) => (e) => this.openMenu(e, label, opts.map((o) => this.item(o, () => put(k, o), { checked: v(k) === o })));
    const now = S.cm === 'work';
    fac.team.splice(2, 0, Object.assign({}, fac.team[0], { who: this.who('C'), name: 'Committer', count: '1', canCount: false, fixCount: true, model: v('mC'), effort: v('eC'), alt: v('aC'), edit: ed, show: !ed, on: this.rich(now ? 'CRT-733' : 'Every hand-over'), onC: now ? 'inherit' : 'var(--sec)',
      modelLabel: 'Model of the Committer: ' + v('mC'), pickModel: choose('Model of the Committer', 'mC', MODELS), effortLabel: 'Effort of the Committer: ' + v('eC'), pickEffort: choose('Effort of the Committer', 'eC', ['Low', 'Medium', 'High', 'Max']), altLabel: 'If ' + v('mC') + ' is not available: ' + v('aC'), pickAlt: choose('If ' + v('mC') + ' is not available', 'aC', ['Waits'].concat(MODELS.filter((m) => m !== v('mC')))) }));
    const EX = { 'Like the history': 'CRT-733 Refuse orders once the shop has closed', 'Conventional Commits': 'fix(orders): refuse orders once the shop has closed', 'Subject and reason': 'Refuse orders once the shop has closed, so nobody waits' };
    fac.cmr = { on: true, never: v('cmNever'), typeNever: (e) => put('cmNever', e.target.value), style: v('cmStyle'), example: EX[v('cmStyle')], styleLabel: 'Message: ' + v('cmStyle'), pickStyle: choose('Message', 'cmStyle', Object.keys(EX)),
      split: v('cmSplit'), splitNote: v('cmSplit') === 'One concern each' ? 'a test goes with the code it tests' : 'everything a hand-over changed', splitLabel: 'Commits: ' + v('cmSplit'), pickSplit: choose('Commits', 'cmSplit', ['One concern each', 'One per hand-over']),
      end: v('cmEnd'), endNote: v('cmEnd') === 'Nothing' ? 'no names of agents' : v('cmEnd') === 'Signed-off-by' ? 'with your name from Git' : 'names the agent that wrote it', endLabel: 'Last line: ' + v('cmEnd'), pickEnd: choose('Last line', 'cmEnd', ['Nothing', 'Signed-off-by', 'Co-authored-by']),
      size: v('cmSize'), sizeLabel: 'Files larger than ' + v('cmSize'), pickSize: choose('Files larger than', 'cmSize', ['500 KB', '1 MB', '5 MB', '20 MB']) };
    return r;
  }

  /* ---------- the person's own checkout: the Commit window ---------- */
  cmSortOwn() { this.set({ cmOwn: 'read', cmDone: {}, cmFile: 0 }); setTimeout(() => { if (this.state.cmOwn !== 'read') return; this.set({ cmOwn: 'plan' }); setTimeout(() => { const el = document.getElementById('cm-go'); if (el) el.focus(); }, 60); }, 1400); }
  cmBackOwn(to) { this.set({ cmOwn: to || 'open', cmEdit: null }); setTimeout(() => { const el = document.getElementById('cm-sort'); if (el) el.focus(); }, 60); }

  cmPanel(own) {
    const S = this.state, s = this.cmSorted(own), { all, i, f } = this.cmAt(own), K = this.CM_KIND, count = (n, one) => n + ' ' + one + (n === 1 ? '' : 's');
    const V = { mod: 'var(--v-mod)', add: 'var(--v-add)', del: 'var(--v-del)' }, none = { kOurs: false, kGen: false, kOther: false, kYours: false, kSecret: false, kWait: false, kNext: false };
    const drop = (id, e) => { if (e) e.stopPropagation(); this.cmMove(id, 'left', own); }, back = (id) => this.cmMove(id, own ? 'o1' : 'next', own);
    // Where a file of the person's own checkout belongs, when it is taken in after all.
    const include = (id) => (this.CM_FILES[id].kind ? back(id) : this.cmMove(id, '', own));
    const row = (kind) => (id) => {
      const x = this.cmFile(id), y = this.diffOf(x), kept = kind === 'kept', k = K[kind === 'left' ? (this.cmDid()[id] === 'left' ? 'other' : x.kind) : kind] || K.other, secret = kind === 'left' && x.kind === 'secret', by = this.cmDid()[id] === 'left';
      const why = by ? 'You left it out' : kind === 'left' ? x.why : kind === 'wait' ? (S.cm === 'secret' ? 'Holds a key' : 'Yours to decide') : '';
      return Object.assign({}, none, { id, name: x.name, c: V[x.s], cur: id === f ? 'true' : 'false', tab: id === f ? '0' : '-1', bg: id === f ? 'var(--sel)' : 'transparent', kc: k.c, ktip: k.tip, isKept: kept, notKept: !kept, why, hasWhy: !!why, stat: kept || kind === 'next' ? '+' + y.adds + (y.dels ? ' \u2212' + y.dels : '') : '', hasStat: kept || kind === 'next',
        tip: x.path + (why ? ': ' + why : ''), open: () => this.cmGo(id, own), canOut: kept && !S.cmPushed, canIn: kind === 'left' && !secret, out: (e) => drop(id, e), in: (e) => { e.stopPropagation(); include(id); }, outLabel: 'Leave Out ' + x.name, inLabel: 'Include ' + x.name,
        key: (e) => { const list = Array.from(document.querySelectorAll('[data-cm-row]')), at = list.indexOf(e.currentTarget), go = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key]; if (go !== undefined && list[go]) { e.preventDefault(); e.stopPropagation(); this.cmGo(list[go].getAttribute('data-cm-row'), own); setTimeout(() => { const el = document.querySelector('[data-cm-row][aria-current="true"]'); if (el) el.focus(); }, 20); } else if (e.key === ' ' && (kept || kind === 'left')) { e.preventDefault(); if (kept) drop(id); else if (!secret) include(id); } else if (e.key === 'F2' && kept) { e.preventDefault(); const c = s.commits.find((q) => q.files.includes(id)); edit(c); } } }, { [k.i]: !kept });
    };
    const edit = (c) => { this.set({ cmEdit: { id: c.id, t: c.msg } }); setTimeout(() => { const el = document.getElementById('cm-msg'); if (el) { el.focus(); el.select(); } }, 40); };
    const stop = (focus) => { this.set({ cmEdit: null }); setTimeout(() => { const el = document.querySelector('[data-cm-row][aria-current="true"]'); if (el) el.focus(); }, 30); };
    const save = () => { const E = this.state.cmEdit; if (!E) return; const t = E.t.trim(), was = S.cmMsg; if (t && t !== (s.commits.find((c) => c.id === E.id) || {}).msg) { this.set({ cmMsg: Object.assign({}, was || {}, { [E.id]: t }) }); if (!own) this.toast('Message changed. The files are the same, so the checks go on.', () => this.set({ cmMsg: was })); } stop(); };
    const commits = s.commits.map((c, n) => { const ed = !!S.cmEdit && S.cmEdit.id === c.id; return { msg: c.msg, isEdit: ed, isShow: !ed, draft: ed ? S.cmEdit.t : '', type: (e) => this.set({ cmEdit: { id: c.id, t: e.target.value } }), key: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); save(); } if (e.key === 'Escape') { e.stopPropagation(); stop(); } }, blur: save, edit: () => edit(c), label: 'Commit ' + (n + 1) + ': ' + c.msg, editLabel: 'Edit the Message of Commit ' + (n + 1), files: c.files.map(row('kept')), top: n ? '6px' : '0' }; });
    // The line above the diff: why this file is where it is, and what can be done about it.
    const x = f ? this.cmFile(f) : null, isLeft = s.left.includes(f), isWait = s.wait.includes(f), isNext = s.next.includes(f), by = isLeft && this.cmDid()[f] === 'left', A = (label, run, first) => ({ label, run, first: !!first, rest: !first });
    let bar = { on: false, acts: [], parts: [] };
    if (isLeft) {
      const k = K[by ? 'other' : x.kind], acts = [];
      if (x.kind === 'secret' && !by) acts.push(A('Not a Secret', () => include(f))); else acts.push(A('Include', () => include(f)));
      if (x.task && !own) acts.push(A('Move to Its Own Task', () => this.cmMove(f, 'task', own)));
      if (x.kind && x.kind !== 'yours') acts.push(A('Discard', () => this.cmMove(f, 'gone', own)));
      bar = Object.assign({ on: true }, none, { [k.i]: true, kc: k.c, head: by ? 'You left it out' : k.head, parts: this.rich(by ? 'It stays in the folder.' : x.long), edge: 'var(--line)', tint: 'transparent', acts });
    } else if (isWait) { const q = this.CM_ASK[S.cm]; bar = Object.assign({ on: true }, none, { kWait: true, kc: 'var(--warn)', head: q.q, parts: this.rich(q.why), edge: 'var(--warn-edge)', tint: 'color-mix(in srgb, var(--warn) 7%, var(--elev))', acts: q.answers.map((l, n) => A(l, () => this.answer(52, l), n === 0)) }); }
    else if (isNext) bar = Object.assign({ on: true }, none, { kNext: true, kc: 'var(--info)', head: 'Being added', parts: this.rich(f === 'api' && S.answers[52] !== 'Not a Secret' ? 'The key is in `.env.local` now, and the test reads it from there.' : 'It gets a commit of its own.'), edge: 'var(--line)', tint: 'transparent', acts: [A('Leave Out', () => this.cmMove(f, 'left', own))] });
    // The file that is shown stays in sight in the list.
    if (this._cmShown !== f) { this._cmShown = f; setTimeout(() => { const el = document.querySelector('[data-cm-row][aria-current="true"]'), box = el && el.closest('.scol'); if (!box) return; const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(); if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom + 8; else if (r.top < b.top) box.scrollTop -= b.top - r.top + 8; }, 60); }
    const pic = !!x && !!x.pic, big = !!x && !!x.big;
    if (own && S.cmOwn !== 'plan') bar = { on: false, acts: [], parts: [] };
    return { bar, commits, hasCommits: commits.length > 0, nCommits: String(commits.length), wait: s.wait.map(row('wait')), hasWait: s.wait.length > 0, next: s.next.map(row('next')), hasNext: s.next.length > 0, sort: s.sort.map(row('now')), hasSort: s.sort.length > 0, nSort: String(s.sort.length),
      left: s.left.map(row('left')), hasLeft: s.left.length > 0, nLeft: String(s.left.length), pic, big, plain: !pic && !big, bigText: x ? x.long : '', sum: count(commits.length, 'commit') + ', ' + count(commits.reduce((n, c) => n + c.files.length, 0), 'file') };
  }
  cmWindow() {
    const S = this.state, st = S.cmOwn; if (!st || S.at !== 'file') return { on: false };
    const done = st === 'done', V = { mod: 'var(--v-mod)', add: 'var(--v-add)' }, un = (f) => this.CM_FILES[f].s === 'add', files = done ? ['ownsvc'] : ['booking', 'store', 'btest', 'ownsvc', 'view', 'css'], news = ['ownenv', 'todo'];
    const row = (f) => { const x = this.cmFile(f); const on = this.cmAt(true).f === f; return { name: x.name, dir: x.dir, tip: x.path, bg: on ? 'var(--sel)' : 'transparent', cur: on ? 'true' : 'false', open: () => this.cmGo(f, true), c: un(f) ? 'var(--v-conf)' : V[x.s] }; };
    const n = this.cmSorted(true).commits.length;
    return { on: true, isOpen: st === 'open' || done, isRead: st === 'read', isPlan: st === 'plan', notPlan: st !== 'plan', changes: files.map(row), nChanges: files.length + (files.length === 1 ? ' file' : ' files'), news: news.map(row), nNews: news.length + ' files', who: this.who('C'),
      sort: () => this.cmSortOwn(), sortOff: st === 'read' ? 'true' : 'false', cancel: () => this.cmBackOwn(), go: () => { const was = { cmDone: S.cmDone, cmFile: S.cmFile }, done0 = this.cmOrder(true).indexOf('ownsvc'); this.cmBackOwn('done'); this.set({ cmFile: done0 }); this.toast(n + (n === 1 ? ' commit' : ' commits') + ' on main. Nothing was pushed.', () => this.set(Object.assign({ cmOwn: 'plan' }, was))); }, goLabel: n === 1 ? 'Create 1 Commit' : 'Create ' + n + ' Commits',
      key: (e) => { if (S.menu || S.cmEdit) return; if (e.key === 'Escape' && (st === 'plan' || st === 'read')) { e.stopPropagation(); this.cmBackOwn(); } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && st === 'plan') { e.preventDefault(); e.stopPropagation(); const el = document.getElementById('cm-go'); if (el) el.click(); } } };
  }
  vCommit() {
    const S = this.state, off = { cm: { list: false, plain: true, bar: { on: false, acts: [], parts: [] } }, cw: { on: false }, cmDiffOn: false };
    if (!S.cm && !S.cmOwn) return off;
    const plan = this.cmOwnPlan(), inTask = this.cmMine() && S.tview === 'changes', cw = this.cmWindow(), out = { cm: plan || inTask ? Object.assign({ list: inTask }, this.cmPanel(plan)) : off.cm, cw, cmDiffOn: plan };
    if (plan) {
      const x = this.cmFile(this.cmAt(true).f), t = this.vTabs();
      t.files = [{ name: x.name, kind: 'DIFF', tint: 'var(--info)', open: this.noop, bg: 'var(--tab)', edge: 'var(--tab-edge)', fg: 'var(--strong)', cur: 'page' }].concat(t.files.map((q) => Object.assign({}, q, { bg: 'transparent', edge: 'transparent', fg: 'var(--sec)', cur: 'false' })));
      Object.assign(out, { isFile: false, tabs: t });
    }
    if (cw.on && S.bar) { const rw = this.vRun().rw; out.rw = Object.assign({}, rw, { branchMenu: (e) => this.openMenu(e, 'Branch', [{ head: true, label: 'In orders' }, this.item('Update Project\u2026', null, { key: '\u2318T' }), this.item('Commit\u2026', () => this.cmBackOwn(), { key: '\u2318K' }), this.item('Sort and Commit\u2026', () => this.cmSortOwn()), this.item('Push\u2026', null, { key: '\u21e7\u2318K' })]) }); }
    return out;
  }
