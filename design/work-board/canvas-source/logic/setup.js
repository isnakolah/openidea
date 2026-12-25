  /* ---------- making an existing project a factory (names start with su) ---------- */
  // suAt: start, read, stopped, ready, on. suN: how far reading is. suCase: what is different in this project.
  suOf(step) { const S = this.state; return S.suAt !== 'start' && (S.suAt === 'ready' || S.suAt === 'on' || (S.suN || 0) >= step); }
  SU_STEPS = [
    ['Branches and worktrees', 'I am looking at the branches and worktrees'],
    ['Build files, documents and skills', 'I am reading how it is built and what you agreed on'],
    ['Pull requests in Azure DevOps', 'I am reading the open pull requests'],
    ['Jira tickets, 14 of 31', 'I am reading the Jira tickets'],
    ['Conversations with agents, 3 of 9', 'I am reading earlier conversations with agents'],
    ['Finished work, 412 commits', 'I am reading what is finished'],
    ['Building a copy of main', 'I am building a copy of main'],
    ['Running the tests in the copy', 'I am running the tests and writing the plan'],
  ];

  // Work that is there already. `at` is when reading finds it; `plan` is its place in the Lead's plan.
  SU_CARDS = [
    { id: 't52', task: 52, plan: 1, at: 3, key: 'CRT-733', high: true, title: 'Refuse orders after closing', line: 'Orders still come in at night, and the ticket says what should happen', checks: 3, status: 'To Do', own: 'yours',
      say: 'First, because orders still come in at night and the ticket says what should happen.', rows: [['iTicket', 'CRT-733 Late orders are accepted after closing', 'yours'], ['iChat', 'Ida Holm asks when the shop opens again', 'in Jira'], ['iTalk', 'Conversation \u201cClosing time\u201d, 9 December', 'same files']] },
    { id: 't47', task: 47, plan: 2, at: 3, key: 'CRT-719', title: 'Email confirmation', line: 'After CRT-733, both change OrderService', checks: 3, status: 'To Do', own: 'yours',
      say: 'After CRT-733, because both change OrderService.', rows: [['iTicket', 'CRT-719 Send a confirmation email', 'yours'], ['iFile', 'Mailer.cs is there, and nothing calls it', '']] },
    { id: 't53', task: 53, plan: 3, at: 5, title: 'Staff view of the day', line: 'Next on the list in docs/next.md', checks: 3, plain: 'Listed in docs/next.md', ref: 'docs/next.md',
      say: 'It is the next open point in your own list, and no ticket has it.', rows: [['iFile', 'docs/next.md, line 12', ''], ['iFile', 'A note in StaffController.cs', '']] },
    { id: 'cancel', at: 4, key: 'CRT-820', high: true, title: 'Guests can cancel an order', status: 'To Do', own: 'yours', checks: 4,
      say: 'Not in the plan yet: Ida Holm and Noor Bakr still discuss partly cooked orders.', rows: [['iTicket', 'CRT-820 Guests can cancel an order', 'yours'], ['iChat', '2 comments, the last one 2 h ago', '']] },
    { id: 'deposits', at: 0, col: 1, ref: 'card-deposits', tree: true, title: 'Card deposits', plain: 'Your branch, 6 commits, the last one 9 days ago', taken: 'Goes on from your 6 commits, in its own copy', checks: 4, money: true,
      say: 'Unfinished, and it changes payments, so the team would ask you first. It would go on from your commits in its own copy.', rows: [['iBranch', 'card-deposits', '6 commits', 1], ['iFolder', 'orders-deposits', '4 files not committed', 1], ['iTalk', 'Conversation \u201cHold a deposit\u201d, 12 December', 'same branch'], ['iCommit', 'Round amounts to cents', 'same folder']] },
    { id: 'queue', at: 4, col: 1, ref: 'Conversation', title: 'Waiting list', plain: 'You and Claude on Friday, 3 files not committed', taken: 'Starts from what you agreed on Friday', checks: 4,
      say: 'You stopped after the queue rules. The 3 files stay in your worktree; the team starts from what you agreed.', rows: [['iTalk', 'Conversation \u201cWaiting list\u201d, Friday', '38 min'], ['iFolder', 'orders-queue', '3 files not committed', 1]] },
    { id: 'refund', at: 4, col: 1, key: 'CRT-806', title: 'Refund report for shops', status: 'In Progress', own: 'Ida Holm', other: true, tag: 'Following',
      say: 'Ida Holm works on it. It is here because you reported it, and the team leaves it alone.', rows: [['iTicket', 'CRT-806 Refund report for shops', 'Ida Holm'], ['iBranch', 'refund-report', '3 commits', 1]] },
    { id: 'allergens', at: 2, col: 3, ref: 'PR 8790', title: 'Show allergens on the menu', plain: 'Noor Bakr asks for your review', other: true, review: true,
      say: 'Noor Bakr waits for your review. Once the team runs, its Reviewer reads it before you do.', rows: [['iPr', 'Pull request 8790', '6 files'], ['iTicket', 'CRT-815', 'Noor Bakr']] },
    { id: 'narrow', at: 2, col: 3, ref: 'PR 8761', title: 'Narrow-screen fixes', plain: 'Your pull request, 2 comments to answer', taken: 'Answers the 2 comments in its own copy', checks: 3,
      say: 'Open since Monday, with 2 comments to answer.', rows: [['iPr', 'Pull request 8761', 'yours'], ['iChat', '2 comments from Noor Bakr', '']] },
  ];
  SU_FIX = { id: 'fix', plan: 0, at: 7, num: 58, title: 'Repair 2 failing tests', line: 'They fail on main today, before anybody changes anything', checks: 2, say: 'First, so that the next red test means something.', rows: [['iFail', 'Refund_rounds_half_a_cent', '', 1], ['iFail', 'Closes_early_on_holidays', '', 1]] };
  suCards() {
    const S = this.state, c = S.suCase;
    if (c === 'nothing') return (S.suOwn || []).map((t, i) => ({ id: 'own' + i, num: i + 1, plan: i + 1, at: 0, title: t, line: 'The Lead is writing its checks', say: 'You asked for it.', rows: [['iChat', 'What you told the Lead', 'now']] }));
    if (c === 'nogit') return this.SU_CARDS.filter((x) => ['t52', 't47', 't53', 'cancel'].includes(x.id));
    return (c === 'failing' ? [this.SU_FIX] : []).concat(this.SU_CARDS);
  }
  suName(c) { return c.task ? this.ref(c.task) : c.key || (c.num ? '#' + c.num : c.title); }
  suTaken(c) { const m = (this.state.suMine || {})[c.id]; return m === undefined ? c.plan !== undefined && (this.state.suAt === 'ready' || this.state.suAt === 'on') : m; }
  suTeam() { return this.suCards().filter((c) => !(this.state.suGone || {})[c.id] && this.suTaken(c)).sort((a, b) => (a.plan === undefined ? 50 : a.plan) - (b.plan === undefined ? 50 : b.plan)); }
  suHand(c, on) {
    const was = Object.assign({}, this.state.suMine || {});
    this.set({ suMine: Object.assign({}, was, { [c.id]: on }), suPop: null, menu: null });
    this.toast(on ? c.title + ' is in the plan.' + (c.tree ? ' Your branch stays as it is.' : '') : 'The team leaves ' + c.title + ' alone.', () => this.set({ suMine: was }));
    this.suFocus('su-go');
  }
  suDrop(c) {
    const was = Object.assign({}, this.state.suGone || {});
    this.set({ suGone: Object.assign({}, was, { [c.id]: true }), suPop: null, menu: null });
    this.toast(c.title + ' is off the board. Nothing else changed.', () => this.set({ suGone: was }));
    this.suFocus('su-go');
  }
  suCardMenu(e, c) {
    const items = [this.item('Show Where It Came From', () => this.suOpenCard(c.id), { key: '\u21b5' }), this.SEP], mine = this.suTaken(c);
    if (!c.other) items.push(this.item(mine ? 'Leave It Alone' : 'Hand to Team', () => this.suHand(c, !mine)));
    if (mine) items.push(this.item('Do First', () => this.toast(c.title + ' goes first.')));
    items.push(this.item('Same as Another Card\u2026', () => this.toast('Pick the card that is the same work.')), this.SEP, this.item('Take Off the Board', () => this.suDrop(c)));
    this.openMenu(e, 'Actions for ' + c.title, items);
  }

  suCard(c) {
    const S = this.state, mine = this.suTaken(c), on = S.suAt === 'on', order = this.suTeam().findIndex((x) => x.id === c.id);
    const live = on && mine && order === 0, num = c.task || c.num, jira = !mine && !!c.key;
    const js = c.status === 'In Progress' ? 1 : 0, openIt = () => (on && mine && c.task ? this.openTask(c.task) : this.suOpenCard(c.id));
    const line = live ? 'Writing the check in OrderService' : mine ? (on && order > 0 && c.task === 53 ? 'The Lead is writing its checks' : c.line || c.taken || c.plain) : c.plain;
    return Object.assign(this.codeOf(0), {
      hasCode: live || (!mine && !!c.tree), cTree: live || (!mine && !!c.tree), codeC: 'var(--muted)', codeTip: live ? 'In its own copy of the project' : 'A branch of yours',
      hasPrio: !!c.high, pHigh: !!c.high, pLow: false, prioC: 'var(--warn)', prioTip: 'High priority in Jira',
      hasJira: jira, jg: this.glyph(js), jiraName: c.status || '', jiraC: js ? 'var(--info)' : 'var(--muted)', jiraOwner: c.own || '', jiraTip: (c.status || '') + ' in Jira',
      hasUpd: false, uComment: false, uEdit: false, uMerge: false, updWho: '', upd: '', updWhen: '', updTip: '', askTip: '',
      key: c.id, title: c.title, stage: live ? 1 : mine ? 0 : c.col || 0, ref: c.key || (mine ? (num ? this.suName(c) : 'New') : c.ref || 'New'), fromJira: !!c.key, refTip: c.key ? c.key + ' in Jira' : mine ? 'A task of the team, not in Jira' : c.title,
      compact: false, full: true, clamp: '2', lineH: '30px', showWhen: live, when: live ? 'now' : '',
      bg: mine ? 'var(--elev)' : 'transparent', rule: mine ? 'solid' : 'dashed', edge: mine ? 'var(--line)' : 'var(--edge)', dim: 1,
      hasAsk: false, ask: '', askKind: '', askOpen: this.noop, hasNotes: false, notes: '', notesC: '', notesTip: '', openNotes: this.noop,
      hasLine: !jira, line: line || '', lineC: 'var(--sec)',
      hasTicket: false, ticket: c.key || '', ticketTitle: '', openTicket: (e) => { e.stopPropagation(); openIt(); },
      answers: mine || S.suAt === 'read' || S.suAt === 'stopped' ? [] : c.review ? [{ label: 'Review', pick: (e) => { e.stopPropagation(); this.toast('Pull request 8790 opens for review.'); } }] : c.other ? [] : [{ label: 'Hand to Team', pick: (e) => { e.stopPropagation(); this.suHand(c, true); } }],
      people: live ? [this.who('B')] : [], hasTag: mine && !live || !!c.tag, tag: mine ? (on ? (order === 1 ? 'Next' : '') : ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh'][order] || '') : c.tag || '', tagC: 'var(--muted)',
      hasSegs: mine && !!c.checks, count: '0/' + (c.checks || 0), countTip: (c.checks || 0) + ' checks are drafted', p1: '0%', p2: '0%',
      menu: (e) => this.suCardMenu(e, c), open: openIt,
    });
  }
  suCols() {
    const S = this.state, reading = S.suAt === 'read' || S.suAt === 'stopped', none = S.suCase === 'nothing';
    const names = S.doneOpen ? this.STAGES : this.STAGES.slice(0, 4), team = this.suTeam().map((c) => c.id);
    const seen = this.suCards().filter((c) => this.suOf(c.at) && !(S.suGone || {})[c.id]);
    seen.sort((a, b) => (team.indexOf(a.id) < 0 ? 99 : team.indexOf(a.id)) - (team.indexOf(b.id) < 0 ? 99 : team.indexOf(b.id)));
    const cards = seen.map((c) => this.suCard(c)), done = none || S.suCase === 'nogit' ? 0 : this.suOf(6) ? 38 : this.suOf(5) ? 21 : 0;
    const old = none || S.suCase === 'nogit' || !this.suOf(5) ? [] : [46, 41, 40, 38, 36, 35, 33].map((id) => Object.assign(this.vCard(id), { hasUpd: false, lineH: '15px', line: 'Finished before the factory', open: () => this.toast(this.ref(id) + ' was finished before the factory. Its commits open in the Git window.') }));
    return { done, cols: names.map((name, i) => {
      const list = i === 4 ? old : cards.filter((c) => c.stage === i);
      list.forEach((c, r) => { c.col = i; c.row = r; });
      const wait = reading && S.suAt === 'read' && i < 4 && i !== 2 ? Math.max(0, 2 - list.length) : 0;
      const empty = reading ? '' : i === 2 ? (S.suAt === 'on' ? 'Work comes here when a Builder hands it over.' : '') : i === 0 && none && !list.length ? 'Nothing is planned. Tell the Lead what should come first.' : i === 4 && done > 7 ? 'And ' + (done - 7) + ' older ones.' : '';
      return { name, count: i === 4 ? String(done) : list.length ? String(list.length) : '', note: i === 0 && team.length > 1 && !reading ? 'in the Lead\u2019s order' : '', canAdd: false, canFold: i === 4, cards: list, g: this.glyph(i), ghosts: [{ w: '72%' }, { w: '58%' }].slice(0, wait), hasEmpty: !!empty, empty, hasClear: false, clear: this.noop, hasAside: false, aside: 0 };
    }) };
  }

  /* what was found */
  SU_PATHS = ['src/Orders.Payments', 'deploy', 'src/Orders.Api/Auth'];
  suFacts() {
    const S = this.state, k = S.suCase, tool = k === 'tool' && !S.suFixed, bad = k === 'failing', none = k === 'nothing', E = S.suCmd || {}, trying = S.suTry, there = k === 'remote', bare = k === 'nogit';
    const mono = "'JetBrains Mono', ui-monospace, Menlo, monospace", paths = (S.suPaths || this.SU_PATHS).length;
    const tried = (id, okText) => (trying === id || trying === 'both' ? { meta: 'trying it', busy: true } : this.suOf(id === 'build' ? 7 : 8) ? { meta: okText, ok: true } : this.suOf(id === 'build' ? 6 : 7) ? { meta: 'trying it', busy: true } : { meta: 'not tried yet' });
    const warn = (meta) => ({ meta, warn: true });
    const F = [
      ['build', 'Build', 1, E.build || 'dotnet build', tool && !trying ? warn('.NET 9 is missing') : tried('build', '41 s'), 1],
      ['finish', 'Finished work', 0, S.suFinish || (bare ? 'You decide each time' : 'Pull request to main'), {}, 0, 'menu'],
      ['follow', 'Follows', 1, none ? 'README.md' : 'CLAUDE.md, 3 skills', {}],
      ['tests', 'Tests', 1, none ? 'None found' : E.tests || 'dotnet test', none ? { warn: true, meta: '' } : tool && !trying ? warn('can\u2019t run yet') : bad && !trying && !S.suTried && this.suOf(8) ? warn('2 of 311 fail') : tried('tests', '311 pass'), none ? 0 : 1],
      ['only', 'Only you', 1, paths ? 'Payments, deploy' + (paths > 2 ? ', ' + (paths - 2) + ' more' : '') : 'Publishing, deleting', {}],
      ['tickets', 'Tickets', 3, none ? 'No tracker is connected' : this.suOf(4) ? 'Jira, 5 of 31 for you' : 'Jira', none ? {} : this.suOf(4) ? {} : { meta: '14 of 31', busy: true }],
      ['run', 'Run', 1, none ? 'Orders API' : 'Orders API, Web Shop', {}],
      ['limits', 'Limits', 0, S.suLimit || '3 Builders, 2 Testers, $40', there ? { meta: 'on shop-server' } : {}, 0, 'menu'],
      ['left', 'Left alone', 0, none || bare ? 'This folder' : '3 folders you changed', {}],
    ];
    return F.map(([id, name, at, value, o, code, pop], i) => {
      const known = this.suOf(at);
      return { id, i, dom: 'su-f-' + id, name, known, waits: !known, w: [96, 128, 112][i % 3] + 'px', value, font: code ? mono : 'inherit', size: code ? '12px' : '13px', hasMeta: !!o.meta, meta: o.meta || '', ok: !!o.ok, busy: !!o.busy && S.suAt !== 'stopped', metaC: o.warn ? 'var(--warn)' : 'var(--sec)', pop: pop || 'dialog', exp: S.suPop && S.suPop.fact === id ? 'true' : 'false',
        say: name + ': ' + (known ? value + (o.meta ? ', ' + o.meta : '') : 'not read yet'), open: (e) => { if (!known) return; if (id === 'finish') return this.suFinishMenu(e); if (id === 'limits') return this.suLimitMenu(e); this.suOpen(e, { fact: id }); } };
    });
  }
  suGroups() { const f = this.suFacts(), by = (ids) => ({ facts: ids.map((id) => f.find((x) => x.id === id)) }); return [by(['build', 'tests', 'run']), by(['finish', 'only', 'limits']), by(['follow', 'tickets', 'left'])]; }
  suFinishMenu(e) {
    const cur = this.state.suFinish || (this.state.suCase === 'nogit' ? 'You decide each time' : 'Pull request to main');
    this.openMenu(e, 'What happens to finished work', [['Pull Request to main', 'Pull request to main'], ['Merge Into main When Every Check Passes', 'Merged into main'], ['Ask Me Each Time', 'You decide each time']].map(([l, v]) => this.item(l, () => this.set({ suFinish: v }), { checked: cur === v })));
  }
  suLimitMenu(e) {
    const cur = this.state.suLimit || '3 Builders, 2 Testers, $40';
    this.openMenu(e, 'How much runs at once', ['1 Builder, 1 Tester, $15', '3 Builders, 2 Testers, $40', '5 Builders, 3 Testers, $80'].map((v) => this.item(v, () => this.set({ suLimit: v }), { checked: cur === v })).concat([this.SEP, this.item('Set Each Limit\u2026', () => this.toast('Factory, Limits opens. Your numbers are used from the start.'))]));
  }

  /* the popover of a fact or a card */
  suOpen(e, what) {
    e.stopPropagation();
    this._suFrom = e.currentTarget.id || '';
    const r = e.currentTarget.getBoundingClientRect(), h = what.fact ? 250 : 240;
    const x = Math.max(8, Math.min(r.left, window.innerWidth - 400)), y = r.bottom + h > window.innerHeight ? Math.max(8, window.innerHeight - h - 8) : r.bottom + 4;
    this.set({ suPop: Object.assign({ x: x + 'px', y: y + 'px' }, what), suDraft: null, menu: null });
    this.suFocus('su-pop');
  }
  suOpenCard(id) {
    const el = document.querySelector('[data-card="' + id + '"]'), r = (el ? el.closest('.card') || el : document.body).getBoundingClientRect();
    this._suFrom = id;
    const right = r.right + 398 < window.innerWidth;
    this.set({ suPop: { card: id, x: (right ? r.right + 4 : Math.max(8, Math.min(r.left, window.innerWidth - 400))) + 'px', y: Math.max(8, Math.min(right ? r.top : r.bottom + 4, window.innerHeight - 270)) + 'px' }, menu: null });
    this.suFocus('su-pop');
  }
  suClose() { const from = this._suFrom; this.set({ suPop: null, suDraft: null }); if (from) this.suFocus(from); }
  // Focus goes to the part named, once it is drawn: an element, the first control of a popover, or a card.
  suFocus(id) {
    setTimeout(() => {
      if (!document.hasFocus()) return;
      if (id === 'su-ask-first') { const box = document.querySelector('.side textarea'); if (box) return box.focus(); }
      const box = document.getElementById(id), el = id === 'su-pop' ? document.getElementById('su-in') || (box && (box.querySelector('.pri, .btn') || box.querySelector('button'))) : box || document.querySelector('[data-card="' + id + '"]') || (id !== 'su-pop' && document.querySelector('[data-su-cell]'));
      if (el) el.focus({ preventScroll: true });
    }, 60);
  }
  suTryIt(id, after) {
    clearTimeout(this._suT);
    const d = this.state.suDraft, cmd = Object.assign({}, this.state.suCmd || {}); if (d !== null && d !== undefined && d.trim() && id !== 'both') cmd[id] = d.trim();
    this.set({ suTry: id, suCmd: cmd, suPop: null, suDraft: null }); this.suFocus(this._suFrom || 'su-go');
    this._suT = setTimeout(() => this.set(Object.assign({ suTry: null }, after || {})), 1800);
  }
  vSuPop() {
    const S = this.state, p = S.suPop, off = { open: false, x: '0', y: '0', title: '', say: '', rows: [], acts: [] };
    if (!p) return off;
    const mono = "'JetBrains Mono', ui-monospace, Menlo, monospace", offs = S.suOff || {};
    const row = ([icon, text, meta, code, x], i) => Object.assign({ [icon]: true, text, meta: meta || '', metaC: icon === 'iFail' ? 'var(--bad)' : 'var(--sec)', font: code ? mono : 'inherit', size: code ? '12px' : '13px', hasX: !!x, x: x || this.noop, xTip: x && x.tip || 'Not part of this' });
    const act = (list) => list.map(([label, run, plain], i) => ({ label, run, first: i === 0 && !plain, rest: i > 0 || !!plain }));
    const make = (o) => Object.assign({ open: true, x: p.x, y: p.y, close: () => this.suClose(), hasSay: !!o.say, say: '', hasInput: !!o.label, label: '', draft: S.suDraft !== null && S.suDraft !== undefined ? S.suDraft : o.value || '', type: (e) => this.set({ suDraft: e.target.value }), enter: (e) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); if (o.run) o.run(); } } }, o, { rows: (o.rows || []).map(row), hasActs: !!(o.acts && o.acts.length), acts: act(o.acts || []) });
    if (p.card) {
      const c = this.suCards().find((x) => x.id === p.card); if (!c) return off;
      const mine = this.suTaken(c), take = (i) => Object.assign(() => { const was = Object.assign({}, offs); this.set({ suOff: Object.assign({}, offs, { [c.id + i]: true }) }); this.toast('Taken off ' + c.title + '. The Lead sorts it out.', () => this.set({ suOff: was })); this.suFocus('su-pop'); }, { tip: 'Not part of this' });
      return make({ title: c.title, say: c.say, rows: c.rows.map((r, i) => (i ? [r[0], r[1], r[2], r[3], take(i)] : r)).filter((r, i) => !offs[c.id + i]),
        acts: c.review ? [['Review', () => { this.suClose(); this.toast('Pull request 8790 opens for review.'); }]] : c.other ? [] : [[mine ? 'Leave It Alone' : 'Hand to Team', () => this.suHand(c, !mine), mine], ['Take Off the Board', () => this.suDrop(c)]] });
    }
    const none = S.suCase === 'nothing', tool = S.suCase === 'tool' && !S.suFixed, bad = S.suCase === 'failing' && !S.suTried, cmd = S.suCmd || {};
    if (p.fact === 'build' && tool || p.fact === 'tests' && tool) return make({ title: '.NET 9 is missing', say: 'global.json asks for .NET 9, and this computer has 8. The team can plan and write, but nothing counts as checked until this runs.', label: 'Command that installs it', value: 'dotnet-install --channel 9.0', rows: [['iRun', 'Runs once, in a terminal you can watch', '']], run: () => this.suTryIt('both', { suFixed: true }), acts: [['Install', () => this.suTryIt('both', { suFixed: true })], ['Not Now', () => this.suClose()]] });
    if (p.fact === 'build') return make({ title: 'Build', label: 'Build command', value: cmd.build || 'dotnet build', run: () => this.suTryIt('build'), rows: [['iFile', 'From orders.sln', ''], ['iOk', 'Built in a copy of main', '41 s']], acts: [['Try It', () => this.suTryIt('build')]] });
    if (p.fact === 'tests' && none) return make({ title: 'Tests', say: 'No test project and no test command were found. The team tries its work out by hand and adds tests on the way.', label: 'Test command', value: '', run: () => this.suClose(), acts: [['Try It', () => { if ((this.state.suDraft || '').trim()) this.suClose(); }]] });
    if (p.fact === 'tests' && bad) {
      const fix = this.suTaken(this.SU_FIX) && !(S.suGone || {}).fix;
      return make({ title: '2 of 311 tests fail on main', say: 'They failed before anybody changed anything, so no task is blamed for them.' + (fix ? ' Repairing them is first in the plan.' : ''), label: 'Test command', value: cmd.tests || 'dotnet test', run: () => this.suTryIt('tests'), rows: [['iFail', 'Refund_rounds_half_a_cent', '12.34, not 12.35', 1], ['iFail', 'Closes_early_on_holidays', 'timed out', 1]], acts: [['Try Again', () => this.suTryIt('tests', { suTried: false }), true]].concat(fix ? [['Leave Them', () => this.suDrop(this.SU_FIX)]] : []) });
    }
    if (p.fact === 'tests') return make({ title: 'Tests', label: 'Test command', value: cmd.tests || 'dotnet test', run: () => this.suTryIt('tests'), rows: [['iOk', '311 pass in a copy of main', '1 min 12 s'], ['iWarn', 'The web shop has no tests', 'added on the way']], acts: [['Try It', () => this.suTryIt('tests')]] });
    if (p.fact === 'run') return make({ title: 'Run', say: 'Your run configurations. The team starts them on ports of its own.', rows: (none ? ['Orders API'] : ['Orders API', 'Web Shop', 'API and Web Shop']).map((n) => ['iRun', n, '']), acts: [['Edit Configurations\u2026', () => { this.suClose(); this.toast('Run/Debug Configurations opens.'); }, true]] });
    if (p.fact === 'only') {
      const list = S.suPaths || this.SU_PATHS, add = () => { const d = (this.state.suDraft || '').trim(); if (d) this.set({ suPaths: list.concat([d]), suDraft: '' }); };
      return make({ title: 'Only you', say: 'The team asks you before it changes anything here.', rows: list.map((x) => ['iLock', x, '', 1, Object.assign(() => { this.set({ suPaths: list.filter((y) => y !== x) }); this.suFocus('su-pop'); }, { tip: 'The team may change ' + x })]).concat([['iLock', 'Publish, send, pay, delete for good', 'always']]), label: 'Add a folder or file', value: '', run: add, acts: [['Add', add, true]] });
    }
    if (p.fact === 'follow') return make({ title: 'Follows', say: 'Read by everyone on the team before they work.', rows: none ? [['iFile', 'README.md', '', 1]] : [['iFile', 'CLAUDE.md', '42 lines', 1], ['iFile', 'docs/decisions', '4 documents', 1], ['iTalk', 'pr, verify, review-style', 'skills', 1]], acts: [['Add a File\u2026', () => { this.suClose(); this.toast('Pick a file or folder. It is only read.'); }, true]] });
    if (p.fact === 'tickets') return make(none ? { title: 'Tickets', say: 'Connect a tracker, and its tickets come onto the board.', acts: [['Connect Jira\u2026', () => { this.suClose(); this.toast('Settings, Jira opens.'); }], ['GitHub\u2026', () => { this.suClose(); this.toast('Settings, GitHub opens.'); }], ['Azure DevOps\u2026', () => { this.suClose(); this.toast('Settings, Azure DevOps opens.'); }]] } : { title: 'Tickets', say: 'Tickets of other people are not shown, and the team never takes one. Nothing is written to Jira before you hand a ticket over.', rows: [['iTicket', 'Jira, yours or followed', '5'], ['iTicket', 'Jira, of other people', '26']].concat(S.suCase === 'nogit' ? [] : [['iPr', 'Azure DevOps, open pull requests', '4']]), acts: [['Read Again', () => { this.suClose(); this.toast('Read. Nothing new.'); }, true], ['Add a Folder or File\u2026', () => { this.suClose(); this.toast('Pick notes or an export to read as well. It is only read.'); }]] });
    return make({ title: 'Left alone', say: 'The team works in copies of its own and never writes in these folders. Starting adds one folder to the project, .openidea/factory.', rows: none || S.suCase === 'nogit' ? [['iFolder', 'orders', 'this folder', 1]] : [['iFolder', 'orders', '2 files not committed', 1], ['iFolder', 'orders-deposits', '4 files not committed', 1], ['iFolder', 'orders-queue', '3 files not committed', 1], ['iBranch', '3 branches older than 60 days', 'not on the board']] });
  }

  /* the steps */
  suBegin = () => { this.set({ suAt: 'read', suN: 0, suMine: {}, suGone: {}, suPop: null, toast: null }); this.suFocus('su-stop'); this.suPlay(); };
  suPlay() {
    clearTimeout(this._suP);
    this._suP = setTimeout(() => {
      const S = this.state; if (S.suAt !== 'read') return;
      const n = (S.suN || 0) + 1, last = n >= this.SU_STEPS.length, had = document.activeElement && (document.activeElement.id === 'su-stop' || document.activeElement.id === 'wb');
      this.set(last ? { suAt: 'ready', suN: n } : { suN: n });
      if (!last) this.suPlay(); else if (had) this.suFocus(S.suCase === 'nothing' ? 'su-ask-first' : 'su-go');
    }, 1100);
  }
  suStop = () => { clearTimeout(this._suP); this.set({ suAt: 'stopped' }); this.suFocus('su-resume'); };
  suResume = () => { this.set({ suAt: 'read' }); this.suFocus('su-stop'); this.suPlay(); };
  suStart = () => {
    if (!this.suTeam().length) return this.toast(this.state.suCase === 'nothing' ? 'Tell the Lead what should come first.' : 'Hand a card to the team first.');
    this.set({ suAt: 'on', suStrip: true, suPop: null, suFound: false, view: 'board', toast: null }); this.suFocus('su-found');
  };
  suUndo = () => { this.set({ suAt: 'ready', suAsk: false, suFound: false }); this.toast('The factory is gone. orders is as it was.'); this.suFocus('su-go'); };
  suForget = () => { this.set({ suAt: 'start', suN: 0, suMine: {}, suGone: {}, suOff: {}, suPop: null, sent: {} }); this.toast('Forgotten. Nothing was changed.'); this.suFocus('su-begin'); };
  // A project without a factory has no Work tab. The command and the Settings button both open it on the first page.
  suMake = () => { this.set({ suFind: false, suSet: false, at: 'work', suAt: 'start', pos: 1, toast: null }); this.suFocus('su-begin'); };
  suLater = () => this.set({ at: 'file', openFile: 0, suAt: 'none', pos: 0 });
  suFindOpen = () => { this.set({ suFind: true, suSet: false, suQ: 'factory', suSel: 0, menu: null }); setTimeout(() => { const el = document.getElementById('su-q'); if (el) { el.focus(); el.select(); } }, 30); };
  suHits() {
    const q = (this.state.suQ === undefined ? 'factory' : this.state.suQ).trim().toLowerCase();
    const all = [
      { group: 'Actions', iBoard: true, label: 'Make orders a Factory', note: 'A team of agents works on this project', where: 'Software Factory', run: this.suMake },
      { group: 'Actions', iPlus: true, label: 'New Factory Project\u2026', note: '', where: 'Software Factory', run: () => { this.set({ suFind: false }); this.toast('New Factory Project opens.'); } },
      { group: 'Settings', iGear: true, label: 'Software Factory', note: '', where: 'Settings', run: () => { this.set({ suFind: false, suSet: true }); this.suFocus('su-make'); } },
      { group: 'Files', iFile: true, label: 'OrderFactory.cs', note: 'src/orders', where: '', run: () => this.set({ suFind: false, at: 'file', openFile: 0 }) },
    ];
    return all.filter((h) => !q || (h.label + ' ' + h.where).toLowerCase().includes(q));
  }
  suMore = (e) => this.openMenu(e, 'More actions', [this.item('Read Again', this.suBegin), this.item('Show the Files It Adds\u2026', () => this.toast('5 files in .openidea/factory open as a preview.')), this.SEP, this.item('Forget What Was Found', this.suForget)]);
  suAdd(title) { this.set({ suOwn: (this.state.suOwn || []).concat([title]) }); this.suFocus('su-go'); }
  suKey = (e) => {
    const S = this.state, next = () => (S.bar ? this.rwKey(e) : this.onKey(e));
    if (S.suFind) {
      const hits = this.suHits(), at = Math.min(S.suSel || 0, Math.max(0, hits.length - 1));
      if (e.key === 'Escape') { e.preventDefault(); return this.set({ suFind: false }); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); return this.set({ suSel: hits.length ? (at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length : 0 }); }
      if (e.key === 'Enter') { e.preventDefault(); if (hits[at]) hits[at].run(); return; }
      return;
    }
    if (S.suSet) {
      if (e.key === 'Escape') { e.preventDefault(); return this.set({ suSet: false }); }
      if (e.key === 'Tab') { const all = Array.from(document.querySelectorAll('#su-set button')), i = all.indexOf(document.activeElement); e.preventDefault(); if (all.length) all[(i + (e.shiftKey ? all.length - 1 : 1)) % all.length].focus(); }
      return;
    }
    // Shift pressed twice opens Search Everywhere, as everywhere in the IDE.
    if (S.suAt === 'none' && e.key === 'Shift' && !e.repeat) { const now = Date.now(), twice = now - (this._suShift || 0) < 400; this._suShift = twice ? 0 : now; if (twice) return this.suFindOpen(); }
    const box = S.suAsk ? document.getElementById('su-ask') : S.suPop && !S.menu ? document.getElementById('su-pop') : null;
    if (e.key === 'Escape' && !S.menu && (S.suAsk || S.suPop)) { e.preventDefault(); if (S.suAsk) { this.set({ suAsk: false }); this.suFocus('su-undo'); } else this.suClose(); return; }
    if (e.key === 'Tab' && box) {
      const all = Array.from(box.querySelectorAll('button, input')), at = all.indexOf(document.activeElement), to = e.shiftKey ? at - 1 : at + 1;
      if (at < 0 || to < 0 || to >= all.length) { e.preventDefault(); all[to < 0 || (at < 0 && e.shiftKey) ? all.length - 1 : 0].focus(); }
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && S.at === 'work' && !S.suAsk && !S.menu) {
      if (S.suAt === 'start') { e.preventDefault(); return this.suBegin(); }
      if (S.suAt === 'ready') { e.preventDefault(); return this.suStart(); }
    }
    const cell = e.target && e.target.getAttribute && e.target.getAttribute('data-su-cell');
    if (cell && /^Arrow/.test(e.key)) {
      const at = e.target.getBoundingClientRect(), across = e.key === 'ArrowLeft' || e.key === 'ArrowRight', sign = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      const far = (r) => (across ? (r.left - at.left) * sign : (r.top - at.top) * sign), off = (r) => Math.abs(across ? r.top - at.top : r.left - at.left);
      const to = Array.from(document.querySelectorAll('[data-su-cell]')).map((el) => ({ el, r: el.getBoundingClientRect() })).filter((x) => far(x.r) > 4 && off(x.r) < 8).sort((x, y) => far(x.r) - far(y.r))[0];
      e.preventDefault(); if (to) to.el.focus(); else if (e.key === 'ArrowDown') { const c = document.querySelector('[data-card]'); if (c) c.focus(); }
      return;
    }
    return next();
  };

  suTalk() {
    const S = this.state, k = S.suCase, out = [], reading = S.suAt === 'read' || S.suAt === 'stopped', say = (t, x) => this.mSay('L', S.suAt === 'on' ? '14:06' : '14:02', t, x);
    if (reading) {
      out.push(say('I am reading `orders`. What is under way comes onto the board as I find it, and it stays yours.'));
      if (S.suAt === 'read') out.push(this.mTyping('L', this.SU_STEPS[Math.min(S.suN || 0, 7)][1])); else out.push(say('I stopped. What I read is kept.'));
    } else if (k === 'nothing') {
      out.push(say('`orders` takes restaurant orders. I know how it is built, but I found no ticket, branch or list that says what is next.'));
      const asks = ['Add tests for ordering', 'Look for faults and list them'], own = S.suOwn || [];
      out.push(say('What should come first?', own.length ? { delivery: this.ok('You answered') } : { waiting: true, plainActs: true, acts: asks.map((t) => [t === asks[0] ? 'Add Tests for Ordering' : 'Look for Faults and List Them', () => this.suAdd(t)]) }));
      own.forEach((t, i) => out.push(this.mYou(t, '', false, 'now'), say('Planned as #' + (i + 1) + '. I am writing its checks. Start when you like.')));
    } else {
      out.push(say('`orders` takes restaurant orders: an API in C# and a web shop. The API is well tested, the web shop is not tested at all.'));
      if (k === 'tool' && !S.suFixed) out.push(say('.NET 9 is missing here, so I could not build it. You can start, but nothing counts as checked until it is installed.'));
      const first = this.suTeam().slice(0, 3).map((c) => this.suName(c));
      if (S.suAt === 'ready') {
        if (first.length) out.push(say('I would start with ' + (first.length > 1 ? first.slice(0, -1).join(', ') + ' and ' + first[first.length - 1] : first[0]) + '. ' + (k === 'failing' && first[0] === '#58' ? 'Two tests fail today, so they come first.' : 'They are small, clear and nobody else has them.')));
        out.push(say('Dashed cards stay with whoever has them. Hand me one, click what I got wrong, or tell me here.'));
      } else {
        out.push(this.mEvent('You started the team.'), say('A Builder has ' + (first[0] || 'the first card') + '. I ask you here when something is yours to decide.'));
      }
      (S.sent.lead || []).forEach((x) => out.push(this.mYou(x.text, '', false, 'now'), say('I will change the plan. You see it on the board before anything starts.')));
    }
    // A number or a key in a sentence shows the card it names.
    out.forEach((m) => (m.parts || []).forEach((p) => { if (!p.isLink) return; const c = this.suCards().find((x) => p.t === x.key || p.t === this.suName(x)); p.go = () => { if (c) { if (S.suAt === 'on' && c.task) this.openTask(c.task); else this.suOpenCard(c.id); } }; }));
    return out;
  }

  vSetup() {
    const S = this.state;
    if (!S.suAt) return { su: { on: false } };
    const k = S.suCase, work = S.at === 'work', plan = S.suAt === 'read' || S.suAt === 'stopped' || S.suAt === 'ready', onBoard = work && S.suAt === 'on' && S.view === 'board', none = S.suAt === 'none', begun = S.suAt !== 'start' && !none;
    const team = this.suTeam().length, n = Math.min(S.suN || 0, 7), step = this.SU_STEPS[n], pct = Math.round(((n + 1) / 9) * 100), b = this.suCols(), base = this.vLimits(), views = this.vBoard();
    const here = (icon, text, more, act, run) => Object.assign({ [icon]: true, text, hasMore: !!more, more: more || '', hasAct: !!act, act: act || '', run: run || this.noop, c: icon === 'iWarn' ? 'var(--strong)' : 'var(--fg)' });
    const list = k === 'nogit' ? [
      here('iWarn', 'Not in Git', 'The team works in copies, which need a repository. The first commit takes 214 files, without bin, obj and .env.', 'Choose Files\u2026', () => this.toast('The Commit window opens with the 214 files.')), here('iOk', 'C# and TypeScript'), here('iOk', 'Jira, signed in'), here('iOk', 'Claude Code, signed in')]
      : k === 'remote' ? [here('iWarn', 'Claude Code is not installed on shop-server', 'It is installed for your user there. You sign in once in the browser.', 'Another Agent\u2026', () => this.toast('Settings, Agents opens for shop-server.')), here('iHost', 'On shop-server over SSH', 'The team lives there and goes on while this computer sleeps.'), here('iOk', 'C# and TypeScript, 5 branches with open work'), here('iOk', 'Jira and Azure DevOps, signed in')]
      : [here('iOk', 'C# and TypeScript, 5 branches with open work'), here('iOk', 'Jira and Azure DevOps, signed in'), here('iOk', 'Claude Code, signed in')];
    const shut = !!S.leadShut, sub = S.suAt === 'read' ? step[0] : S.suAt === 'stopped' ? 'What was read is kept.' : S.suAt === 'on' ? 'Started just now. Your files and branches are as they were.' : !team ? (k === 'nothing' ? 'The Lead asks what should come first.' : 'Hand a card to the team to start.') : k === 'nogit' ? 'The repository is made. Starting adds one folder, .openidea/factory.' : 'Nothing is changed yet. Starting adds one folder, .openidea/factory.';
    const out = {
      onKey: this.suKey, note: { on: false },
      pause: S.suAt === 'on' ? this.pause : S.suAt === 'read' ? this.suStop : () => this.toast('Nobody works yet, so there is nothing to pause.'),
      su: {
        on: true, isStart: work && S.suAt === 'start', isPlan: work && plan, isOn: onBoard, hasStrip: S.suStrip !== false, reading: S.suAt === 'read', stopped: S.suAt === 'stopped', ready: S.suAt === 'ready' && team > 0, canMore: S.suAt === 'ready' || S.suAt === 'stopped',
        begin: k === 'nogit' ? 'Create a Repository and Continue' : k === 'remote' ? 'Install Claude Code and Continue' : 'Make It a Factory', hasAlt: true, alt: 'Not Now', altGo: this.suLater, here: list,
        go: () => (S.suAt === 'start' ? this.suBegin() : this.suStart()), title: S.suAt === 'read' ? 'Reading orders' : S.suAt === 'stopped' ? 'Stopped' : team ? 'Ready to start' : k === 'nothing' ? 'One question left' : 'Nothing for the team', sub, pct: pct + '%', pctN: String(pct),
        start: team ? 'Start on ' + team + (team === 1 ? ' Task' : ' Tasks') : 'Start', startTip: 'Start the team', groups: this.suGroups(), noLead: shut, showLead: () => { this.set({ leadShut: false }); setTimeout(() => { const el = document.querySelector('.side textarea'); if (el) el.focus(); }, 60); },
        more: this.suMore, stop: this.suStop, resume: this.suResume, foundOpen: !!S.suFound, foundExp: S.suFound ? 'true' : 'false', found: () => this.set({ suFound: !S.suFound, suPop: null }), hideStrip: () => { this.set({ suStrip: false }); const c = document.querySelector('[data-card]'); if (c) c.focus(); },
        asking: !!S.suAsk, first: team ? this.suName(this.suTeam()[0]) : 'its first task', undoAsk: () => { this.set({ suAsk: true }); this.suFocus('su-no'); }, undoNo: () => { this.set({ suAsk: false }); this.suFocus('su-undo'); }, undoYes: this.suUndo,
        pop: work ? this.vSuPop() : { open: false, rows: [], acts: [] },
        finding: !!S.suFind, q: S.suQ === undefined ? 'factory' : S.suQ, typeQ: (e) => this.set({ suQ: e.target.value, suSel: 0 }), findShut: () => this.set({ suFind: false }), hold: (e) => e.stopPropagation(), noHits: !!S.suFind && !this.suHits().length,
        findTabs: ['All', 'Classes', 'Files', 'Symbols', 'Actions', 'Text'].map((label, i) => ({ label, on: i === 0 ? 'true' : 'false', bg: i === 0 ? 'var(--tb-sel)' : 'transparent', fg: i === 0 ? 'var(--strong)' : 'var(--sec)' })),
        hits: this.suHits().map((h, i, l) => { const on = i === Math.min(S.suSel || 0, l.length - 1); return Object.assign({ iBoard: false, iPlus: false, iGear: false, iFile: false }, h, { dom: 'su-hit-' + i, head: i === 0 || l[i - 1].group !== h.group, on: on ? 'true' : 'false', bg: on ? 'var(--sel)' : 'transparent', ic: on ? 'var(--strong)' : 'var(--muted)', aim: () => this.set({ suSel: i }) }); }),
        setting: !!S.suSet, setShut: () => this.set({ suSet: false }), make: this.suMake,
        setPages: ['Appearance', 'Editor', 'Keymap', 'Agents', 'Software Factory', 'Tools', 'Plugins'].map((label) => ({ label, cur: label === 'Software Factory' ? 'page' : 'false', bg: label === 'Software Factory' ? 'var(--tb-sel)' : 'transparent', fg: label === 'Software Factory' ? 'var(--strong)' : 'var(--fg)' })),
      },
      sb: Object.assign({}, base.sb, { crumbs: [{ t: k === 'remote' ? 'shop-server' : 'orders', sep: false, c: 'var(--muted)', font: 'inherit' }].concat(k === 'remote' ? [{ t: 'orders', sep: true, c: 'var(--muted)', font: 'inherit' }] : []).concat(work ? [] : (base.sb.crumbs || []).slice(1)), hasNeeds: false, hasTeam: begun, team: S.suAt === 'read' ? 'Reading orders' : S.suAt === 'stopped' ? 'Reading stopped' : S.suAt === 'ready' ? (team ? 'Plan ready, not started' : 'Nothing planned yet') : '1 task', teamTip: 'Open the board' }),
      showSide: begun && !shut && (work || S.at === 'task' || S.at === 'ticket'),
    };
    if (work && (plan || S.suAt === 'start' || onBoard)) Object.assign(out, { isWork: false, isBoard: false });
    if (none) { out.tabs = Object.assign({}, this.vTabs(), { hasWork: false }); if (S.bar) out.rw = Object.assign({}, this.vRun().rw, { search: this.suFindOpen }); }
    if (k === 'nogit' && !begun) out.rw = Object.assign({}, this.vRun().rw, { branch: 'No Git Repository' });
    if (begun) {
      out.cols = b.cols; out.done = { closed: !S.doneOpen, count: b.done || '', hasNew: false, newTip: '' };
      out.needs = Object.assign({}, views.needs, { some: false }); out.upd = Object.assign({}, views.upd, { some: false }); out.sync = Object.assign({}, views.sync, { label: 'just now' });
      out.views = Object.assign({}, views.views, { health: Object.assign({}, views.views.health, { hasDot: false, label: 'Factory' }), design: Object.assign({}, views.views.design, { hasDot: false }) });
      const box = this.composerOf('lead', { placeholder: k === 'nothing' ? 'Say what should come first' : plan ? 'Ask about the plan, or change it' : 'Message the Lead', hint: '', ctx: '' });
      if (k === 'nothing' && S.suAt === 'ready') {
        const send = (e) => { if (e && e.preventDefault) e.preventDefault(); const t = (this.state.drafts.lead || '').trim(); if (!t) return; this.set({ drafts: Object.assign({}, this.state.drafts, { lead: '' }) }); this.suAdd(t.charAt(0).toUpperCase() + t.slice(1).replace(/[.!]$/, '')); };
        box.send = send; box.key = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) send(e); };
      }
      out.talk = Object.assign({ dot: S.suAt === 'stopped' ? 'var(--muted)' : 'var(--ok)', sub: S.suAt === 'on' ? 'the whole board' : 'only reads until you start', hasPlan: false, items: this.suTalk(), hasWaits: false, waits: [], blocks: '', soft: '' }, box);
    }
    return out;
  }
