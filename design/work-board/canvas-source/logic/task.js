  /* ---------- a task's page ---------- */
  TROUBLE = {
    merge: { when: '1 min', ask: { q: 'Main changed the same line. Which one stays?', why: 'Ida Holm changed line 41 of QueueRules.cs on main 20 minutes ago. The task changes it too.', answers: ['Open the Merge'], full: ['Open the Merge', 'Take Main', 'Take the Task\u2019s'] }, line: 'Cannot merge main by itself' },
    stuck: { when: '6 min', line: 'The Builder is not answering', lineC: 'var(--warn)', stuck: true },
  };
  openChanges(i) { this.set({ at: 'task', task: 52, tview: 'changes', file: i || 0, bottom: null, menu: null }); }
  openChecks(which) { this.set({ at: 'task', task: 52, tview: 'checks', check: which || 'tests', bottom: null, menu: null }); }
  openFlow(step) { this.set({ at: 'task', task: 52, tview: 'flows', step: step === undefined ? this.state.step : step, bottom: null, menu: null }); }
  debugStep = () => this.set({ at: 'file', openFile: 0, bottom: 'debug', menu: null });
  openConsole = () => this.set({ at: 'console', bottom: null, menu: null });
  jump(pos) { const a = Object.assign({}, this.state.answers); if (pos !== 3) delete a[52]; this.set({ pos, answers: a }); }
  taskMenu = (e) => {
    const S = this.state, id = S.task, t = this.task(id), I = (l, r, o) => this.item(l, r, o);
    const items = [I('Ask the Lead About ' + this.ref(id), () => this.askLead(id), { key: '\u2318L' }), I('Edit There', () => this.toast('The window switches to the task\u2019s worktree.'), {})];
    // The tools of the header are here too, so a narrow window that hides some of them loses nothing.
    const tools = this.vTaskHead ? [] : []; (this._thViews || []).forEach((v) => tools.push(I(v.label, v.go, { checked: v.cur === 'true' || v.on === 'true' }))); if (tools.length) items.unshift(...tools, this.SEP);
    if (t.ticket) items.push(this.SEP, I('Open ' + t.ticket + ' in Jira', () => this.toast(t.ticket + ' opens in your browser.')), I('Read Again from Jira', () => this.toast('Read again. Nothing changed.')));
    items.push(this.SEP, I('Copy Name', () => this.toast('Copied.')), I('Set It Aside', () => { this.set({ at: 'work' }); this.toast(this.ref(id) + ' is set aside.', () => {}); }));
    this.openMenu(e, 'More about this task', items);
  };
  fileStats() {
    const all = this.DIFFS.map((d) => this.diffOf(d)), adds = all.reduce((n, d) => n + d.adds, 0), dels = all.reduce((n, d) => n + d.dels, 0);
    return { n: all.length, adds, dels };
  }
  vTask() {
    const S = this.state, id = S.task, t = this.task(id), hero = !!t.hero, pos = S.pos, ask = this.needsYou(id) ? t.ask : null;
    const on = { sel: true, bg: 'var(--tb-press)', fg: 'var(--strong)', on: 'true' }, off = { sel: false, bg: 'transparent', fg: 'var(--sec)', on: 'false' };
    const checks = this.checksOf(id), passed = checks.filter((c) => c.state === 'ok').length, failed = checks.filter((c) => c.state === 'bad').length;
    const st = hero ? this.fileStats() : null;
    // A tool opens over the ticket and closes again, as a tool window does.
    const view = (key, label, count, countC) => Object.assign({ label, count: count || '', countC: countC || 'var(--muted)', tip: S.tview === key ? 'Back to the task' : 'Open ' + label, go: () => this.set({ tview: S.tview === key ? 'overview' : key, bottom: null }) }, S.tview === key ? on : off);
    const views = [];
    if (hero && pos >= 1) views.push(view('changes', 'Changes', pos === 1 ? '1' : String(st.n)));
    if (hero && pos >= 2) views.push(view('checks', 'Checks', passed + '/' + checks.length, failed ? 'var(--bad)' : 'var(--muted)'), view('flows', 'Flows', pos === 2 ? 'failed' : '6/6', pos === 2 ? 'var(--bad)' : 'var(--muted)'));
    if (hero && pos >= 1) views.push(view('usage', 'Usage', this.kTok(this.usageOf().total)));
    const tree = t.stage >= 1 && t.stage < 4 ? (t.ticket || 'task-' + id) : '';
    const th = {
      title: t.title, ref: this.ref(id), refIsKey: !!t.ticket, refPlain: !t.ticket, showTitle: S.tview !== 'overview', g: this.glyph(t.stage, !!ask || !!t.stuck, !!t.failed), stage: ask ? 'Needs you' : t.stuck ? 'Stuck' : this.STAGES[t.stage], stageTip: ask ? this.STAGES[t.stage] + ', waits for your answer' : 'Status',
      dot: ask || t.stuck ? 'var(--warn)' : t.failed ? 'var(--bad)' : this.stageDot(t.stage), pulse: !ask && !t.stuck && !t.failed && t.stage > 0 && t.stage < 4 ? 'live' : '',
      hasTree: !!tree, tree, treeTip: 'This tab works in the task\u2019s worktree, orders.worktrees/' + tree + (hero ? ', on fix/CRT-733-refuse-late-orders' : '') + '. Files, changes, runs and the terminal you open here are the task\u2019s.',
      menu: this.taskMenu, views: (this._thViews = views), canSide: S.tview === 'overview', side: () => this.set({ oSide: !S.oSide }), sideOn: S.oSide ? 'true' : 'false', hasKey: false, key: t.ticket || '', keyTip: 'A Jira issue, linked automatically. Opens ' + (t.ticket || '') + ' in Jira', openKey: () => this.toast(t.ticket + ' opens in your browser.'),
    };
    const ov = { goal: t.goal || '' };
    const jk = t.ticket && this.TICKETS[t.ticket] ? this.TICKETS[t.ticket] : null, open = !!S.jiraOpen;
    // Jira moves only when the person clicks: the task says which status is next.
    const moved = !!S.jiraMoved, jira = !jk ? { status: '' } : !hero ? { status: jk.status } : pos === 0 ? { status: 'To Do' } : pos < 3 ? { status: 'In Progress' } : pos === 3 ? (moved ? { status: 'Review' } : { status: 'In Progress', next: 'Review', why: 'The pull request is open' }) : (moved ? { status: 'Testing' } : { status: 'Review', next: 'Testing', why: 'The pull request is merged' });
    ov.hasJira = !!jk;
    ov.jira = jk ? {
      key: t.ticket, title: jk.title, meta: jk.type + ', ' + jira.status,
      open: () => this.openTicket(t.ticket), isOpen: open, closed: !open, toggle: () => this.set({ jiraOpen: !open }), toggleLabel: open ? 'Less' : 'Read', rot: open ? '90deg' : '0deg',
      hasUpd: !hero && !!this.UPDATES['t' + id], upd: !hero && this.UPDATES['t' + id] ? 'Changed 6 min ago: ' + this.UPDATES['t' + id].tip.replace(/^[A-Z]+-\d+: /, '') : '',
      first: jk.body[0], body: jk.body.map((x) => ({ t: x })), criteria: jk.criteria.map((x) => ({ t: x })), people: 'Reported by ' + jk.reporter + ', ' + jk.priority.toLowerCase() + ' priority, ' + jk.sprint,
    } : { body: [], criteria: [], hasUpd: false };
    // What each agent did for a check, as it said in the comments.
    const D = (code, text, time, go, tip) => ({ who: this.who(code), text, time: time || '', go: go || this.noop, tip: tip || '' });
    const flow = (n) => () => this.openFlow(n), diff = () => this.openChanges(0);
    let did = checks.map((c) => (c.state === 'ok' ? [D('T', 'Tested, it passes')] : c.state === 'bad' ? [D('T', 'Failed. Sent back to the Builder')] : []));
    if (hero) {
      const four = checks.length > 3;
      if (pos === 0) did = checks.map(() => []);
      if (pos === 1) did = [[D('B', 'Writing it in OrderService.cs', 'now', diff, 'Opens Changes')], [], []];
      if (pos === 2) did = [[D('B', 'Added the check in OrderService.cs', '14:31', diff, 'Opens Changes'), D('T', 'Flow step 3 passes', '14:36', flow(2), 'Opens the flow')], [D('T', 'Got 201, expected 409. Sent back to the Builder', '14:36', flow(3), 'Opens the flow')], []];
      if (pos >= 3) did = [[D('B', 'Added the check in OrderService.cs', '14:31', diff, 'Opens Changes'), D('T', 'Flow step 3 passes', '14:51', flow(2), 'Opens the flow')], [D('B', 'Changed > to >=', '14:44', diff, 'Opens Changes'), D('T', 'Flow step 4 passes', '14:51', flow(3), 'Opens the flow')], [D('T', 'Flow step 2 passes', '14:51', flow(1), 'Opens the flow')]];
      if (four) did.push(pos === 4 ? [D('B', 'Added opensAt to the refusal', '15:16', diff, 'Opens Changes'), D('T', 'Flow step 4 passes', '15:21', flow(3), 'Opens the flow')] : [D('B', 'Adding it now', 'now', diff, 'Opens Changes')]);
    }
    ov.checksTitle = t.stage === 4 ? 'What works now' : 'When this is done';
    ov.checksCount = checks.length ? passed + ' of ' + checks.length + (failed ? ', ' + failed + ' failed' : '') : '';
    ov.checksC = failed ? 'var(--bad)' : 'var(--muted)';
    ov.checks = checks.map((c, i) => {
      const d = did[i] || [], last = d[d.length - 1], open = d.length > 0 && (S.openCheck === undefined ? c.state === 'bad' : S.openCheck === i);
      return { text: c.text, isOk: c.state === 'ok', isBad: c.state === 'bad', isNone: c.state === 'none', did: d, top: i ? '1px solid var(--line)' : '0',
        last: open || !last || c.state !== 'bad' ? '' : last.text, lastC: c.state === 'bad' ? 'var(--bad)' : 'var(--muted)', time: last && !open ? last.time : '', faces: open ? [] : d.map((x) => x.who).filter((w, n, all) => all.findIndex((y) => y.name === w.name) === n),
        isOpen: open, open: open ? 'true' : 'false', tip: d.length ? (open ? 'Hide what was done' : (last && c.state !== 'bad' ? last.text + '. ' : '') + 'Show what each agent did') : 'Nothing done for it yet', toggle: () => this.set({ openCheck: open ? -1 : i }) };
    });
    // The properties: where the task is, who has it, and where its work lives.
    const whoNow = ask ? 'Y' : t.stage === 0 ? '' : t.stage === 4 ? '' : t.stuck ? 'B' : ['', 'B', 'T', 'R'][t.stage];
    const prNo = hero ? (pos >= 3 ? '8768' : '') : t.pr || '';
    const work = [];
    if (hero && pos >= 1) work.push({ label: 'Changes', text: (pos === 1 ? '1 file' : st.n + ' files') + ', +' + st.adds + ' \u2212' + st.dels, c: 'var(--link)', go: () => this.openChanges(0) });
    if (hero && pos >= 2) work.push({ label: 'Checks', text: passed + ' of ' + checks.length + ' pass' + (failed ? ', ' + failed + ' failed' : ''), c: failed ? 'var(--bad)' : 'var(--link)', go: () => this.openChecks('tests') }, { label: 'Flows', text: pos === 2 ? 'Step 4 failed' : '6 of 6 steps pass', c: pos === 2 ? 'var(--bad)' : 'var(--link)', go: () => this.openFlow(3) });
    const needs = this.needsOf(id);
    const pp = {
      hasNeeds: needs.length > 0, needs, nNeeds: String(needs.length),
      g: this.glyph(t.stage, false, !!t.failed), status: this.STAGES[t.stage],
      hasWho: !!whoNow, noWho: !whoNow, who: whoNow ? this.who(whoNow) : this.who('L'), whoName: ask ? 'You, to answer' : whoNow ? this.who(whoNow).name : t.stage === 4 ? 'Nobody, it is done' : 'Nobody yet', whoC: ask ? 'var(--warn)' : whoNow ? 'var(--fg)' : 'var(--muted)',
      hasJira: !!jk, jira: { text: t.ticket || '', go: () => this.openTicket(t.ticket), tip: 'Linked automatically. Opens the ticket' }, jiraState: jira.status, hasJiraNext: !!jira.next, jiraNext: jira.next ? 'Move to ' + jira.next : '', jiraNextTip: jira.next ? jira.why + '. Only you move a ticket in Jira' : '', moveJira: () => { this.set({ jiraMoved: true }); this.toast(t.ticket + ' is in ' + jira.next + ' in Jira.', () => this.set({ jiraMoved: false })); },
      hasBuild: hero && pos >= 3, build: 'Validation passed', buildTip: 'The pull request validation build in Azure DevOps',
      hasPr: !!prNo, pr: { text: prNo, go: () => this.toast('Pull request ' + prNo + ' opens in the Pull Requests window.'), tip: 'In Azure DevOps. Opens in the Pull Requests window' }, prState: hero ? (pos === 4 ? 'merged' : 'open, 1 comment') : 'open',
      hasBranch: hero && pos >= 1, branch: 'fix/CRT-733-refuse-late-orders', hasTree: !!tree,
      hasWork: work.length > 0, work,
      facts: [{ label: 'Started', isClock: true, text: hero ? (pos === 0 ? 'Not yet' : 'Today, 14:05') : t.stage === 0 ? 'Not yet' : 'Today, 11:20' }, { label: 'Spent', isCost: true, text: hero ? '$' + this.usageOf().cost.toFixed(2) + (pos ? ', ' + this.kTok(this.usageOf().total) + ' tokens' : '') : t.stage === 0 ? '$0.00' : '$2.20' }],
    };
    const onTask = S.at === 'task';
    return { th, ov, pp, isTask: onTask, showSide: true, tv: { overview: onTask && S.tview === 'overview', changes: onTask && S.tview === 'changes', checks: onTask && S.tview === 'checks', flows: onTask && S.tview === 'flows' } };
  }
