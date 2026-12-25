  /* ---------- what keeps going wrong, what the Lead fixed by itself, what it suggests ---------- */
  // Counted from the record: every line names the tasks it comes from. A suggestion changes one
  // setting, the person approves it, and it can be taken back.
  // `rule` is what is written down when the person says yes: a short name and the sentence every agent reads.
  PATTERNS = [
    { id: 'edge', kind: 'suggest', icon: 'kUndo', hue: 'bad', title: 'Sent back for the same reason', count: '4 times', tasks: [44, 49, 52, 45],
      cause: 'The Builder tests the middle of a range and misses its edge: closing time, the last table, an empty basket. The Tester finds it later, and the task goes back.',
      adds: 'Adds a check to every new task', name: 'Test at each edge of a range', group: 'work',
      text: 'Test every range at its edges: just before, exactly on, and just after. For opening hours that is one minute before closing, closing time itself, and one minute later.',
      yes: 'Add the Check', no: 'Not Now', done: 'The check is in every new task',
      evNote: '4 of 12 tasks', ev: [
        ['!', 'An order at 22:00 exactly was accepted after the shop had closed. `OrderServiceShould.Refuses_at_closing_time`', 52],
        ['!', 'At a width of exactly 200 px the Pay button left the table plan, so nobody could close the bill from the small tablet at the bar. `FloorPlanShould.Keeps_pay_button_at_200`', 44],
        ['!', 'The last free table was promised to two parties at once. `WaitingListShould.Holds_the_last_table`', 49],
        ['!', 'An empty basket showed a total of nothing at all instead of 0.00. `MenuShould.Shows_an_empty_basket`', 45]] },
    { id: 'perm', kind: 'suggest', icon: 'kLock', hue: 'warn', title: 'Asks you for the same permission', count: '5 times', tasks: [43, 45, 49],
      cause: 'Builders ask before they edit a file under `flows/`. You allowed it every time, after 11 minutes on average.',
      adds: 'Changes a permission', name: 'Builders edit flows without asking', group: 'work',
      text: 'Builders may edit files under `flows/**` without asking. Every other folder outside the task still needs your answer.',
      yes: 'Allow It', no: 'Keep Asking', done: 'Builders edit flows without asking',
      evNote: '5 asked, 5 allowed', ev: [['', 'Edit `flows/table-plan.http`', 43], ['', 'Edit `flows/menu.http`', 45], ['', 'Edit `flows/menu-photos.http`', 45], ['', 'Edit `flows/waiting-list.http`', 49], ['', 'Edit `flows/leave-the-list.http`', 49]] },
    { id: 'wait', kind: 'suggest', icon: 'kClock', hue: 'info', title: 'Finished work waits for a Tester', count: '38 min on average', tasks: [45, 44, 50],
      cause: 'There are two Testers, and on three days four tasks reached testing at once.',
      adds: 'Changes the team', name: 'Three Testers', group: 'work',
      text: 'Three Testers can work at once. Now there are two.', kept: 'Three Testers can work at once, where there were two.',
      yes: 'Add One', no: 'Not Now', done: 'Three Testers from now on',
      evNote: 'minutes waited, by day', bars: [['Thu', 12], ['Fri', 52], ['Mon', 61], ['Tue', 9], ['Today', 56]] },
    { id: 'db', kind: 'healed', icon: 'kCheck', hue: 'ok', title: 'The Tester could not run the flows', count: '3 times on Monday', tasks: [45, 50],
      cause: 'The test database was not running.', did: 'It is started before every run now, and has not failed since.', undo: 'Stop Doing That',
      tech: 'start orders-test-db', techNote: 'before every flow run: 3 refused connections before, 0 in 11 runs since' },
    { id: 'stuck', kind: 'healed', icon: 'kCheck', hue: 'ok', title: 'A Builder stopped answering', count: 'twice', tasks: [49],
      cause: 'Both times during a long test run.', did: 'It was restarted from its last saved step, and nothing was lost.', undo: '',
      tech: 'restart from step 4 of 6', techNote: 'no output for 6 min, on Monday at 12:38 and today at 10:02' },
  ];
  GROUPS = [['work', 'How the team works'], ['report', 'How it reports to you'], ['hands', 'What it must not touch']];
  // A rule is one or more sentences every agent reads. The Lead gives it a name; who decided it and when stay with it.
  RULES = [
    { id: 'lint', group: 'work', name: 'Lint before handing over', by: 'You approved it on 18 December', cmp: ['Sent back for lint', [2, 4], [0, 10]],
      text: 'Run `pnpm lint` before a task goes to the Tester, and fix what it finds in the lines you changed. Leave older warnings as they are, and name them when you hand over.' },
    { id: 'split', group: 'work', name: 'Split tasks that touch many files', by: 'You approved it on Monday', cmp: ['Large tasks sent back', [3, 5], [1, 7]],
      text: 'Split a task when its plan touches more than eight files. Each part must build, pass its own tests and be of use to a guest or the kitchen without the others. When no such split exists, say so in the plan and ask before you start.' },
    { id: 'guest', group: 'report', name: 'Start with what the guest notices', by: 'You decided it yesterday at 16:20', runs: '3 tasks have run under it',
      text: 'Start every finished task with what changes for the guest or the kitchen, in one sentence without the names of files or classes. Then say what you tested and how. If a check was skipped or is still red, that comes first, with the reason and what you need from me.',
      alt: { ask: /short|long|brief/i, say: 'Two sentences now, skipped checks first. It waits at the top.',
        text: 'Start every finished task with what changes for the guest or the kitchen, in one sentence. If a check was skipped or is still red, that comes first, with the reason. Leave everything else to the task page.' } },
    { id: 'guide', group: 'report', name: 'Link the menu writing guide', by: 'You decided it yesterday at 11:05',
      text: 'When a ticket changes menu texts or allergens, name the part of the guide you followed in your Jira comment, with its link: https://handbook.trattoria.example/kitchen/menu-texts/allergens-and-substitutions?lang=en&view=full#wording-for-guests. Ida reads it before the kitchen does.' },
    { id: 'ask1', group: 'report', name: 'One question at a time', by: 'You decided it today at 09:12',
      text: 'Ask one question at a time, with the answers as buttons, and say what happens when nobody answers today.' },
    { id: 'pay', group: 'hands', name: 'Ask before changing payment rules', by: 'You decided it on 17 December', runs: 'It has stopped #50 once',
      text: 'Never change how a deposit, a tip or a refund is calculated without asking me first, even when a failing test seems to need it. Show the old and the new amount for one example order, such as a table of four with a deposit of 20%.' },
    { id: 'migr', group: 'hands', name: 'Never edit a merged migration', by: 'You approved it today at 10:15',
      text: 'A migration that is merged stays as it is. Add a new one with `dotnet ef migrations add <Name> --project src/Orders.Data --startup-project src/Orders.Api --context OrdersContext`, and check that it also runs on an empty database.' },
  ];
  // The same page after some months.
  MORE_RULES = [
    { id: 'm1', group: 'work', name: 'Name tests after the behaviour', by: 'You approved it on 2 December', text: 'Name a test after what the guest or the kitchen sees, not after the method it calls.' },
    { id: 'm2', group: 'work', name: 'Reuse the shared clock', by: 'You approved it on 4 December', text: 'Read the time from `Clock`, never from the system, so that opening hours can be tested at any hour of the day.' },
    { id: 'm3', group: 'work', name: 'Try it on the small tablet', by: 'You decided it on 7 December', text: 'Look at every change of a page at 800 by 600 as well. The tablet at the bar is that small, and it is the one used most on a Friday evening.' },
    { id: 'm4', group: 'report', name: 'Times as the shop shows them', by: 'You decided it on 8 December', text: 'Write times as 22:00 and dates as 23 December, in the time zone of the shop.' },
    { id: 'm5', group: 'report', name: 'No morning summary on Sundays', by: 'You decided it on 13 December', text: 'Skip the summary on Sundays. Put what happened into the one on Monday.' },
    { id: 'm6', group: 'hands', name: 'Leave the printer texts alone', by: 'You decided it on 9 December', text: 'Do not change what the kitchen printer prints. The cooks read it from two metres away, and every word has its place.' },
    { id: 'm7', group: 'hands', name: 'No new packages without asking', by: 'You approved it on 15 December', text: 'Ask before you add a package. Say what it does, how large it is, and what it would take to write that part here.' },
  ];
  // A link that names Health lands on Health; the tab opens the section it was left at.
  toHealth = () => this.set({ at: 'work', view: 'health', fsec: 'health', menu: null });
  factoryTab(quiet) {
    const n = quiet ? 0 : this.healthOpen().length, say = n === 1 ? 'Health: 1 suggestion' : 'Health: ' + n + ' suggestions';
    return { hasDot: n > 0, count: String(n), dotC: 'var(--info)', dotTitle: n ? say : 'Health, limits, team and versions', label: n ? 'Factory. ' + say : 'Factory', go: () => this.set({ at: 'work', view: 'health', menu: null }) };
  }
  learn(id, on) {
    const p = this.PATTERNS.find((x) => x.id === id);
    this.set({ learned: Object.assign({}, this.state.learned || {}, { [id]: on }), hopen: null });
    if (on) this.toast(p.done + '.', () => this.learn(id, false));
  }
  putOff(id, on) {
    this.set({ later: Object.assign({}, this.state.later || {}, { [id]: on }), hopen: null });
    if (on) this.toast('Put off. It stays at the end of the list.', () => this.putOff(id, false));
  }
  turnOff(id, on, text) {
    this.set({ ruleOff: Object.assign({}, this.state.ruleOff || {}, { [id]: on }) });
    if (on) this.toast(text, () => this.turnOff(id, false));
  }
  // What the Lead proposed after a message waits first, then what it found in the record.
  proposals() { const S = this.state, done = S.hdone || {}; return (S.hprops || []).filter((p) => !done[p.id]); }
  healthOpen() { const S = this.state; return this.proposals().concat(this.PATTERNS.filter((p) => p.kind === 'suggest' && !(S.learned || {})[p.id] && !(S.later || {})[p.id])); }
  healthInEffect() {
    const S = this.state, L = S.learned || {}, off = S.ruleOff || {}, W = S.hwords || {};
    const taken = this.PATTERNS.filter((p) => p.kind === 'suggest' && L[p.id]).map((p) => ({ id: p.id, group: p.group, name: p.name, text: (S.hsug || {})[p.id] || p.kept || p.text, by: 'You approved it just now', suggested: true }));
    const added = (S.hprops || []).filter((p) => p.isNew && (S.hdone || {})[p.id] === 'yes').map((p) => ({ id: p.id, group: 'report', name: p.name, text: p.text, by: 'You approved it just now', added: true }));
    return taken.concat(added, this.RULES, S.manyRules ? this.MORE_RULES.map((r) => Object.assign({ runs: '7 tasks have run under it' }, r)) : []).filter((r) => !off[r.id]).map((r) => (W[r.id] ? Object.assign({}, r, { text: W[r.id], by: 'You changed the wording just now', runs: '', cmp: null, changed: true }) : r));
  }
  saveWords(id, text, say) {
    const was = this.state.hwords || {};
    this.set({ hwords: Object.assign({}, was, { [id]: text }), hedit: null });
    this.toast(say, () => this.set({ hwords: was }));
  }

  /* ---------- talking to the Lead from Health: one conversation, the one of the Lead window ---------- */
  askAbout(id, name) { this.set({ habout: { id, name }, menu: null }); this.focusTalk(); }
  focusTalk() { setTimeout(() => { const el = document.querySelector('.fbox textarea'); if (el) el.focus(); }, 30); }
  sentence(t) { const s = t.replace(/\s+/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.'); }
  tellLead(e) {
    if (e && e.preventDefault) e.preventDefault();
    const S = this.state, text = (S.hdraft || '').trim(); if (!text) return;
    const n = (S.hsaid || []).length + 1, about = S.habout || null;
    this.set({ hsaid: (S.hsaid || []).concat([{ n, text, about, at: '15:12', say: '' }]), hdraft: '', habout: null, toast: null });
    if (S.trouble !== 'lead') setTimeout(() => this.leadAnswers(n), 900);
  }
  // A question gets an answer. A wish becomes a proposal at the top of the list; nothing changes before the person says yes.
  leadAnswers(n) {
    const S = this.state, m = (S.hsaid || []).find((x) => x.n === n); if (!m) return;
    const asks = /\?$|^(why|how|what|when|who|which)\b/i.test(m.text), rule = m.about && this.healthInEffect().find((r) => r.id === m.about.id), sug = m.about && this.PATTERNS.find((p) => p.id === m.about.id), id = 'say' + n;
    let say = '', add = null; const more = {};
    if (asks) say = sug ? sug.cause.replace(/`/g, '') : rule ? 'It is there because ' + (rule.suggested || /approved/.test(rule.by) ? 'I suggested it from the record and you approved it' : 'you told me so') + '. I am reading the tasks since then and will answer here.' : 'I am reading the record of the last 7 days and will answer here.';
    else if (rule) { const alt = rule.alt && rule.alt.ask.test(m.text) ? rule.alt : null; say = alt ? alt.say : 'I wrote it into the rule. The new wording is at the top of the suggestions.'; add = { id, isNew: false, rule: rule.id, name: rule.name, text: alt ? alt.text : rule.text + ' ' + this.sentence(m.text) }; }
    else if (sug) { say = 'I added that to the suggestion. It still waits for your answer.'; more.hsug = Object.assign({}, S.hsug || {}, { [sug.id]: ((S.hsug || {})[sug.id] || sug.text) + ' ' + this.sentence(m.text) }); more.hopen = sug.id; }
    else { say = 'I made a rule of it. It is at the top of the suggestions.'; add = { id, isNew: true, name: this.sentence(m.text.split(/\s+/).slice(0, 4).join(' ')).replace(/[.,;:]+$/, ''), text: this.sentence(m.text) }; }
    if (add) { more.hprops = [Object.assign(add, { from: m.text, at: m.at })].concat((S.hprops || []).filter((p) => add.isNew || p.rule !== add.rule || (S.hdone || {})[p.id])); more.hopen = add.id; }
    this.set(Object.assign({ hsaid: S.hsaid.map((x) => (x.n === n ? Object.assign({}, x, { say, made: add ? add.id : sug && !asks ? sug.id : '' }) : x)) }, more));
    if (add) setTimeout(() => this.toPart('suggest'), 40);
  }
  settle(p, yes) {
    const was = { hdone: this.state.hdone || {}, hwords: this.state.hwords || {}, hsaid: this.state.hsaid || [] };
    const next = { hdone: Object.assign({}, was.hdone, { [p.id]: yes ? 'yes' : 'no' }), hopen: null, hsaid: was.hsaid.map((m) => (m.made === p.id ? Object.assign({}, m, { then: !yes ? 'Nothing changed.' : 'Done. Every agent reads it from the next task.' }) : m)) };
    if (yes && !p.isNew) next.hwords = Object.assign({}, was.hwords, { [p.rule]: p.text });
    this.set(next);
    this.toast(!yes ? (p.isNew ? 'Not added. The Lead is told.' : 'The old wording stays. The Lead is told.') : p.isNew ? 'Added. It applies from the next task.' : 'The new wording applies from the next task.', () => this.set(was));
  }
  toPart(id) { const el = document.querySelector(id === 'edit' ? '.fedit' : '[data-part="' + id + '"]'), box = el && el.closest('.scol'); if (box) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - (id === 'edit' ? 260 : 6); }
  // The words that differ between two wordings, by the longest run they share.
  compare(a, b) {
    const cut = (t) => t.match(/`[^`]+`|\S+/g) || [], A = cut(a), B = cut(b), n = A.length, m = B.length, T = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = A[i] === B[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
    const runs = []; let i = 0, j = 0;
    const put = (same, x, y) => { let last = runs[runs.length - 1]; if (!last || last.same !== same) runs.push(last = { same, a: [], b: [] }); if (x) last.a.push(x); if (y) last.b.push(y); };
    while (i < n || j < m) {
      if (i < n && j < m && A[i] === B[j]) put(true, A[i++], B[j++]);
      else if (j < m && (i === n || T[i][j + 1] >= T[i + 1][j])) put(false, null, B[j++]);
      else put(false, A[i++], null);
    }
    // One or two words left alone between two changes read as noise: they belong to the change.
    runs.forEach((r, k) => { if (r.same && r.a.length < 3 && k && k < runs.length - 1) r.same = false; });
    const draw = (key, tint) => { const list = []; runs.forEach((r) => { if (!r[key].length) return; const last = list[list.length - 1]; if (last && last.on === !r.same) last.t += ' ' + r[key].join(' '); else list.push({ on: !r.same, t: r[key].join(' ') }); });
      return [].concat(...list.map((x, k) => (k ? this.hread(' ') : []).concat(this.hread(x.t, x.on ? tint : '')))); };
    return { old: draw('a', 'color-mix(in srgb, var(--bad) 18%, transparent)'), now: draw('b', 'color-mix(in srgb, var(--ok) 20%, transparent)') };
  }
  // Reading text: #tasks, tickets, `code` and addresses. An address shows its host; the whole of it is in the tooltip.
  hread(text, tint) {
    const out = [], re = /(https?:\/\/[^\s`]*[^\s`.,;:!?)]|`[^`]+`|#\d+|CRT-\d+)/g; let last = 0, m;
    const word = (t, o) => out.push(Object.assign({ isText: true, isLink: false, isUrl: false, t, tip: '', c: 'inherit', w: 'inherit', f: 'inherit', s: 'inherit', bg: tint || 'transparent', pad: '0' }, o || {}));
    const link = (t, go, o) => out.push(Object.assign({ isText: false, isLink: true, isUrl: false, t, go, tip: '' }, o || {}));
    while ((m = re.exec(text))) {
      if (m.index > last) word(text.slice(last, m.index));
      const t = m[0];
      if (t[0] === 'h') link(t.replace(/^https?:\/\//, '').split('/')[0], () => this.toast('The guide opens in the browser.'), { isLink: false, isUrl: true, tip: t });
      else if (t[0] === '#') link(this.TASKS[+t.slice(1)] ? this.ref(+t.slice(1)) : t, () => this.openTask(+t.slice(1)));
      else if (t[0] === 'C') link(t, () => this.openTicket(t));
      else word(t.slice(1, -1), { f: "'JetBrains Mono', ui-monospace, Menlo, monospace", s: '12px', bg: tint || 'var(--code-bg)', pad: '1px 4px' });
      last = m.index + t.length;
    }
    if (last < text.length) word(text.slice(last));
    return out;
  }
  readLength(t) { return t.replace(/https?:\/\/([^\s/]+)\S*/g, '$1').length; }
  vHealthTalk() {
    const S = this.state, said = S.hsaid || [], m = said[said.length - 1], draft = S.hdraft || '', about = S.habout, down = S.trouble === 'lead';
    return {
      my: m ? 'hy' + m.n : '', ma: m ? 'ha' + m.n : '', mb: about ? 'hq:' + about.id : '', hasLast: !!m, you: m ? m.text : '', who: this.who('L'), isSaid: !!m && !!m.say, isBusy: !!m && !m.say && !down, isStuck: !!m && !m.say && down, say: m ? m.then || m.say : '',
      tip: m ? 'You: ' + m.text + (m.say ? '\nLead: ' + (m.then || m.say) : '') : '',
      openTalk: () => { this.set({ leadShut: false }); setTimeout(() => { const el = document.getElementById('stream'), box = document.querySelector('.side textarea'); if (el) el.scrollTop = 0; if (box) box.focus(); }, 30); },
      hasAbout: !!about, about: about ? about.name : '', drop: () => { this.set({ habout: null }); this.focusTalk(); },
      ph: about ? 'What should change, or what do you want to know?' : 'Tell the Lead a rule, or ask why something keeps happening', draft,
      type: (e) => this.set({ hdraft: e.target.value }), send: (e) => this.tellLead(e),
      key: (e) => { if (e.key === 'Enter' && !e.shiftKey) this.tellLead(e); else if (e.key === 'Escape' && about) { e.stopPropagation(); this.set({ habout: null }); } else if (e.key === 'Backspace' && about && !draft) this.set({ habout: null }); },
      bg: draft.trim() ? 'var(--accent)' : 'var(--track)', fg: draft.trim() ? 'var(--on-accent)' : 'var(--muted)',
    };
  }
  // The Lead window holds the whole exchange. It says where a message was written, and what is on the screen now.
  leadWithHealth() {
    const S = this.state, said = S.hsaid || [], here = S.at === 'work' && S.view === 'health', out = S.leadShut ? { showSide: false } : {};
    if (!said.length && !here) return out;
    const talk = this.vTalk().talk, items = talk.items.slice();
    said.forEach((m) => {
      const put = (x, k, from) => items.push(Object.assign(x, { mk: 'h' + m.n + k, mf: from }));
      put(this.mYou((m.about ? 'About \u201c' + m.about.name + '\u201d: ' : '') + m.text, S.trouble === 'lead' ? 'Not delivered yet. It is sent when the Lead answers again' : '', true, m.at + ', from Health'), 'y');
      if (m.say) put(this.mSay('L', m.at, m.say, m.made && this.healthOpen().some((p) => p.id === m.made) ? { plainActs: true, acts: [['Show in Health', () => { this.set({ at: 'work', view: 'health', fsec: 'health', hopen: m.made }); setTimeout(() => this.toPart('suggest'), 40); }]] } : {}), 'a', 'h' + m.n + 'w');
      if (m.then) put(this.mSay('L', m.at, m.then), 't');
      if (!m.say && S.trouble !== 'lead') put(this.mWriting('L'), 'w');
    });
    return Object.assign(out, { talk: Object.assign({}, talk, { items }, here && this.section() === 'health' ? { hasCtx: true, ctx: 'Health' } : {}) });
  }
  DAYS = ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Today'];
  PERIODS = [
    { label: 'Last 7 days', tip: '17 to 23 December', from: 0, to: 7 },
    { label: 'Today', tip: '23 December', from: 6, to: 7 },
    { label: 'Tasks #33 to #41', tip: 'The first six tasks, 17 to 22 December', from: 0, to: 6 },
  ];
  vHealth() {
    const S = this.state, L = S.learned || {}, off = S.ruleOff || {};
    if (S.hjump && !this._jumped) { this._jumped = true; setTimeout(() => this.toPart(S.hjump), 60); }
    const chips = (p) => (p.tasks || []).map((id) => ({ ref: this.ref(id), tip: this.task(id).title, open: () => this.openTask(id) }));
    const pc = (x) => (x[1] ? Math.max(x[0] ? 4 : 0, Math.round((x[0] / x[1]) * 100)) : 0) + '%', say = (x) => x[0] + ' of ' + x[1];
    const open = this.healthOpen(), first = S.hopen || '';
    const askKey = (id, name) => (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); e.stopPropagation(); this.askAbout(id, name); } };
    const base = (p, i) => Object.assign({ mk: 'hl:' + p.id, mo: 'ho:' + p.id, mto: p.from && !p.isNew ? 'hl:' + p.rule : '', kUndo: false, kLock: false, kClock: false, kCheck: false, kChat: false, title: p.title, count: p.count, chips: chips(p), hasChips: !!(p.tasks || []).length,
      isOpen: first === p.id, isShut: first !== p.id, exp: first === p.id ? 'true' : 'false', ws: first === p.id ? 'normal' : 'nowrap', fold: () => this.set({ hopen: first === p.id ? '' : p.id }),
      c: 'var(--' + p.hue + ')', tintBg: 'color-mix(in srgb, var(--' + p.hue + ') 16%, transparent)', top: i ? '1px solid var(--line)' : '0' }, { [p.icon]: true });
    const asks = (id, name, more) => ({ ask: () => this.askAbout(id, name), askLabel: 'Ask the Lead About It: ' + name, moreLabel: 'More: ' + name, keys: askKey(id, name),
      more: (e) => this.openMenu(e, name, [this.item('Ask the Lead About It', () => this.askAbout(id, name), { key: '\u2318L' })].concat(more)) });
    const suggest = open.map((p, i) => {
      if (p.from) {
        const rule = p.isNew ? null : this.healthInEffect().find((r) => r.id === p.rule), two = rule ? this.compare(rule.text, p.text) : null, title = p.isNew ? 'New rule: ' + p.name : 'New wording: ' + p.name;
        return Object.assign(base(Object.assign({ icon: 'kChat', hue: 'link', title, count: 'From your message, ' + p.at }, p, { title }), i), asks(p.isNew ? p.id : p.rule, p.name, [this.SEP, this.item(p.isNew ? 'Not Now' : 'Keep the Old Wording', () => this.settle(p, false))]), {
          fromYou: true, fromLead: false, isTwo: !!two, isOne: !two, from: p.from, old: two ? two.old : [], now: two ? two.now : [], adds: 'Adds a rule for every task', text: this.hread(p.text), line: this.hread(p.text),
          parts: [], hasEv: false, evLines: [], evBars: [], hasBars: false, evMore: false, yes: p.isNew ? 'Add the Rule' : 'Use the New Wording', no: p.isNew ? 'Not Now' : 'Keep the Old', apply: () => this.settle(p, true), later: () => this.settle(p, false) });
      }
      const top = Math.max.apply(null, (p.bars || []).map((b) => b[1]).concat([1])), all = (S.hev || {})[p.id], ev = p.ev || [], cutAt = 3, text = (S.hsug || {})[p.id] || p.text;
      return Object.assign(base(p, i), asks(p.id, p.title, [this.SEP, this.item(p.no, () => this.putOff(p.id, true))]), { fromYou: false, fromLead: true, isTwo: false, isOne: true, from: '', old: [], now: [],
        parts: this.hread(p.cause), adds: p.adds, text: this.hread(text), line: this.hread(text), yes: p.yes, no: p.no, evNote: p.evNote, hasEv: true,
        evLines: (all ? ev : ev.slice(0, cutAt)).map(([k, t, id]) => ({ bad: k === '!', fine: k !== '!', c: k === '!' ? 'var(--bad)' : 'var(--ok)', parts: this.hread(t), ref: this.ref(id), tip: this.task(id).title, open: () => this.openTask(id) })),
        evMore: ev.length > cutAt, evLabel: all ? 'Show Less' : 'Show All ' + ev.length, evExp: all ? 'true' : 'false', evFlip: () => this.set({ hev: Object.assign({}, S.hev || {}, { [p.id]: !all }) }),
        hasBars: !!p.bars, evBars: (p.bars || []).map(([k, v]) => ({ k, v: v + ' min', w: Math.round((v / top) * 100) + '%', c: v > 30 ? 'var(--info)' : 'color-mix(in srgb, var(--info) 45%, var(--track))', tip: k + ': ' + v + ' min' })),
        apply: () => this.learn(p.id, true), later: () => this.putOff(p.id, true) }); });
    const healed = this.PATTERNS.filter((p) => p.kind === 'healed' && !off[p.id]).map((p, i) => Object.assign(base(p, i), { parts: this.hread(p.did), cause: p.cause, tech: p.tech, techNote: p.techNote, hasUndo: !!p.undo, undo: p.undo, runUndo: () => this.turnOff(p.id, true, 'Stopped. The Lead will ask next time.') }));
    // Rules: a few are read in full, folded to two lines when long. With more than eight, each is one line until it is opened.
    const kept = this.healthInEffect(), many = kept.length > 8, q = (S.hfind || '').trim().toLowerCase(), shown = kept.filter((r) => !many || !q || (r.name + ' ' + r.text).toLowerCase().includes(q)), E = S.hedit;
    const ruleOf = (r, i) => {
      const all = !!(S.hall || {})[r.id], long = this.readLength(r.text) > 192, edit = !!E && E.id === r.id, line = !all && !edit;
      const flip = () => this.set({ hall: Object.assign({}, S.hall || {}, { [r.id]: !all }) }), same = edit && (E.text.trim() === r.text || !E.text.trim());
      const start = () => { this.set({ hedit: { id: r.id, text: r.text } }); setTimeout(() => { const el = document.querySelector('.fedit textarea'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 30); };
      const save = () => { if (!same) this.saveWords(r.id, E.text.trim(), 'The new wording applies from the next task.'); };
      const back = () => { this.set({ hedit: null }); setTimeout(() => { const el = document.querySelector('[data-more="' + r.id + '"]'); if (el) el.focus(); }, 30); };
      const gone = r.suggested ? () => this.learn(r.id, false) : r.added ? () => this.set({ hdone: Object.assign({}, S.hdone, { [r.id]: undefined }) }) : () => this.turnOff(r.id, true, 'Removed. It no longer applies to new tasks.');
      const c = r.cmp;
      return Object.assign(asks(r.id, r.name, [this.item('Change the Wording\u2026', start), this.item('Copy Text', () => this.toast('Copied.')), this.SEP, this.item('Remove This Rule', gone)]), {
        mk: 'hl:' + r.id, mo: 'ho:' + r.id, me: 'he:' + r.id, id: r.id, name: r.name, top: i ? '1px solid var(--line)' : '0', isLine: line, isFull: !line && !edit, isEdit: edit, canFold: true, exp: line ? 'false' : 'true', flip,
        parts: this.hread(r.text), clamp: 'none', disp: 'block', hasMore: false, moreText: all ? 'Show Less' : 'Show All', allExp: all ? 'true' : 'false', when: r.by.replace(/^You (approved|decided) it (on |yesterday at |today at )?/, (x, a, b) => (/yesterday/.test(b || '') ? 'yesterday, ' : /today/.test(b || '') ? 'today, ' : '')),
        meta: r.by + (r.suggested ? '; the Lead suggested it' : '') + '.' + (c ? '' : ' ' + (r.runs || (r.changed ? 'No task has run under the new wording yet' : 'No task has run under it yet')) + '.'),
        hasCmp: !!c, metric: c ? c[0] : '', was: c ? say(c[1]) : '', wasW: c ? pc(c[1]) : '0%', now: c ? say(c[2]) : '', nowW: c ? pc(c[2]) : '0%',
        draft: edit ? E.text : '', type: (e) => this.set({ hedit: { id: r.id, text: e.target.value } }), rows: edit ? Math.min(136, Math.max(2, Math.ceil(E.text.length / 92)) * 20 + 14) + 'px' : '54px', save, back, saveOff: same ? 'true' : 'false', saveOn: same ? '.45' : '1',
        editKey: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); back(); } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } } });
    };
    const grouped = kept.length > 4;
    const groups = (grouped ? this.GROUPS : [['', '']]).map(([id, name]) => ({ name, id, list: shown.filter((r) => !id || r.group === id) })).filter((g) => g.list.length).map((g) => ({ name: g.name, label: g.name || 'Rules', hasName: !!g.name, count: String(g.list.length), rules: g.list.map(ruleOf) }));
    const later = this.PATTERNS.filter((p) => p.kind === 'suggest' && (S.later || {})[p.id] && !L[p.id]).map((p) => Object.assign(base(Object.assign({}, p, { hue: 'muted' }), 1), { line: this.hread(p.text), back: () => this.putOff(p.id, false) }));
    const per = this.PERIODS[S.hper || 0], cut = (d) => d.slice(per.from, per.to), sum = (d) => d.reduce((n, x) => n + x, 0), times = (n) => (n === 1 ? '1 time' : n + ' times');
    const tile = (k, v, note, hue, icon, all, unit) => { const days = cut(all), top = Math.max.apply(null, days.concat([1])), peak = days.indexOf(top);
      return Object.assign({ iDone: false, iBack: false, iRestart: false, iWait: false, iAsk: false, k, v, note, c: 'var(--' + hue + ')', tip: k + ': ' + v + ', ' + note,
        days: days.map((n, i) => ({ h: Math.max(2, Math.round((n / top) * 18)) + 'px', c: n && i === peak ? 'var(--' + hue + ')' : n ? 'color-mix(in srgb, var(--' + hue + ') 45%, var(--track))' : 'var(--track)', tip: this.DAYS[per.from + i] + ': ' + n + (unit || '') })) }, { [icon]: true }); };
    const done = [1, 1, 0, 0, 2, 2, 1], back = [1, 1, 0, 0, 1, 2, 1], edge = [1, 0, 0, 0, 1, 1, 1], rest = [0, 0, 0, 0, 1, 0, 1], wait = [12, 52, 0, 0, 61, 9, 56], ask = [2, 3, 0, 0, 2, 3, 1], perm = [1, 1, 0, 0, 1, 1, 1];
    const waits = cut(wait).filter((n) => n), nDone = sum(cut(done));
    const secs = ([['Building', 430], ['Testing', 140], ['Waiting for a Tester', 114], ['Waiting for you', 65], ['Building again', 48]]), sTop = secs[0][1];
    return Object.assign({ hv: {
      range: per.label, rangeTip: per.tip, rangeMenu: (e) => this.openMenu(e, 'Show Health of', [this.item('Last 7 days', () => this.set({ hper: 0 }), { checked: !S.hper }), this.item('Today', () => this.set({ hper: 1 }), { checked: S.hper === 1 }), this.SEP, { head: true, label: 'Look-backs' }, this.item('Tasks #33 to #41, yesterday', () => this.set({ hper: 2 }), { checked: S.hper === 2 })]),
      tiles: [
        tile('Done', nDone === 1 ? '1 task' : nDone + ' tasks', Math.max(1, nDone - 2) + ' at first try', 'ok', 'iDone', done),
        tile('Sent back', times(sum(cut(back))), sum(cut(edge)) + ' for a missed edge', 'warn', 'iBack', back),
        tile('Restarts', String(sum(cut(rest))), 'in a long test run', 'bad', 'iRestart', rest),
        tile('Wait for a Tester', Math.round(sum(waits) / waits.length) + ' min', 'at worst ' + Math.max.apply(null, waits), 'info', 'iWait', wait, ' min'),
        tile('Asked you', times(sum(cut(ask))), sum(cut(perm)) + ' for one thing', 'warn', 'iAsk', ask),
      ],
      hasSuggest: suggest.length > 0, noSuggest: suggest.length === 0, suggest, nSuggest: String(suggest.length), healed, hasHealed: healed.length > 0, nHealed: String(healed.length), hasRules: this.healthInEffect().length > 0,
      none: 'Nothing to suggest right now. The Lead writes here when something keeps happening.',
      keptPath: 'learned.md', keptNote: 'Kept with the project, in .openidea/factory/learned.md. Every agent reads it when it starts a task.', openKept: () => this.toast('learned.md opens in the editor.'),
      later, groups, many, grouped, find: S.hfind || '', typeFind: (e) => this.set({ hfind: e.target.value }), noFind: many && !!q && !groups.length,
      nRules: String(shown.length),
      backNote: '7 finished tasks, ' + (S.lookedNow ? 'made just now' : 'made today at 10:15'), look: () => { this.set({ lookedNow: true }); this.toast('The Lead looked back at 7 finished tasks. It found nothing new to suggest.'); },
      time: secs.map(([k, n]) => ({ k, w: Math.round((n / sTop) * 100) + '%', c: n < 120 && k !== 'Testing' ? 'var(--warn)' : 'var(--info)', v: n >= 60 ? Math.floor(n / 60) + ' h ' + (n % 60) + ' min' : n + ' min' })),
      models: [['Medium', 'Opus 5.6', [36, 41, 46], '2', '$30.40'], ['Small', 'Sonnet 5.6', [33, 35, 38, 40], '0', '$19.05+']].map(([work, model, ids, sent, cost]) => ({ work, model, tasks: String(ids.length), sent, cost, tip: cost.includes('+') ? 'At least: #35 did not report its cost' : cost })),
      late: this.rich('slow photos on #40, fixed by CRT-741'),
    }, ht: this.vHealthTalk() }, this.vFactory(), this.leadWithHealth());
  }
