  /* ---------- what keeps going wrong, what the Lead fixed by itself, what it suggests ---------- */
  // Counted from the record: every line names the tasks it comes from. A suggestion changes one
  // setting, the person approves it, and it can be taken back.
  PATTERNS = [
    { id: 'edge', kind: 'suggest', icon: 'kUndo', hue: 'bad', title: 'Sent back for the same reason', count: '4 times this week', tasks: [44, 49, 52, 45], who: 'B',
      cause: 'The Builder tests the middle of a range and misses its edge: closing time, the last table, an empty basket.',
      propose: 'Add a check to every new task: \u201cTested at each edge of a range it changes\u201d.', yes: 'Add the Check', no: 'Not Now',
      evNote: '4 of 9 tasks', ev: [['!', 'OrderServiceShould.Refuses_at_closing_time', '#52'], ['!', 'FloorPlanShould.Keeps_pay_button_at_200', '#44'], ['!', 'WaitingListShould.Holds_the_last_table', '#49'], ['!', 'MenuShould.Shows_an_empty_basket', '#45']],
      diff: 'check: tested at each edge of a range', diffIn: 'new tasks',
      done: 'In every new task since today', effect: 'Sent back for a missed edge: 0 since. Before: 4 of 9 tasks.', metric: 'Sent back for a missed edge', was: [4, 9], now: [0, 3] },
    { id: 'perm', kind: 'suggest', icon: 'kLock', hue: 'warn', title: 'Asks you for the same permission', count: '5 times in two weeks', tasks: [43, 45, 49], who: 'B',
      cause: 'To edit files under `flows/`. You allowed it every time.',
      propose: 'Let Builders edit `flows/**` without asking.', yes: 'Allow It', no: 'Keep Asking',
      evNote: '5 asked, 5 allowed', ev: [['', 'Edit flows/table-plan.http', '#43'], ['', 'Edit flows/menu.http', '#45'], ['', 'Edit flows/menu-photos.http', '#45'], ['', 'Edit flows/waiting-list.http', '#49']],
      diff: 'allow  Builder  Edit  flows/**', diffIn: 'permissions',
      done: 'Allowed since today', effect: 'Asked for it: 0 times since.', metric: 'Asked you to edit flows/', was: [5, 5], now: [0, 2] },
    { id: 'wait', kind: 'suggest', icon: 'kClock', hue: 'info', title: 'Finished work waits for a Tester', count: '38 min on average', tasks: [45, 44, 50], who: 'T',
      cause: 'There are two Testers, and on three days four tasks reached testing at once.',
      propose: 'Add a third Tester.', yes: 'Add One', no: 'Not Now',
      evNote: 'minutes waited, by day', bars: [['Mon', 12], ['Tue', 52], ['Wed', 61], ['Thu', 9], ['Fri', 56]],
      diff: 'testers  3', diffIn: 'team, was 2',
      done: 'Three Testers since today', effect: 'Waiting for a Tester: 6 min on average since.', metric: 'Minutes a task waits for a Tester', was: [38, 61, '38 min'], now: [6, 61, '6 min'] },
    { id: 'db', kind: 'healed', icon: 'kCheck', hue: 'ok', title: 'The Tester could not run the flows', count: '3 times on Monday', tasks: [45, 50], who: 'T',
      cause: 'The test database was not running.', did: 'I start it before every run now. It has not failed since.', undo: 'Stop Doing That',
      tech: 'start orders-test-db', techNote: 'before every flow run. Connection refused on :5433 three times, 0 in 11 runs since' },
    { id: 'stuck', kind: 'healed', icon: 'kCheck', hue: 'ok', title: 'A Builder stopped answering', count: 'twice this week', tasks: [49], who: 'B',
      cause: 'Both times during a long test run.', did: 'I restarted it from its last saved step. Nothing was lost.', undo: '',
      tech: 'restart from step 4 of 6', techNote: 'no output for 6 min, 12:38 on Monday and 10:02 today' },
    { id: 'lint', kind: 'rule', icon: 'kRule', hue: 'ok', title: 'Run the linter before handing over', count: 'since 12 Dec', tasks: [], who: 'B',
      effect: 'Sent back for lint: 0 of 9 tasks. Before: 4 of 11.', metric: 'Sent back for lint', was: [4, 11], now: [0, 9] },
    { id: 'split', kind: 'rule', icon: 'kRule', hue: 'ok', title: 'Split a task that touches more than 8 files', count: 'since 8 Dec', tasks: [], who: 'L',
      effect: 'Sent back: 1 of 7 tasks. Before: 5 of 9.', metric: 'Large tasks sent back', was: [5, 9], now: [1, 7] },
  ];
  toHealth = () => this.set({ at: 'work', view: 'health', menu: null });
  learn(id, on) {
    const p = this.PATTERNS.find((x) => x.id === id), learned = Object.assign({}, this.state.learned || {}, { [id]: on });
    this.set({ learned });
    if (on) this.toast(p.done + '.', () => this.learn(id, false));
  }
  healthOpen() { const S = this.state; return this.PATTERNS.filter((p) => p.kind === 'suggest' && !(S.learned || {})[p.id] && !(S.later || {})[p.id]); }
  vHealth() {
    const S = this.state, L = S.learned || {};
    const chips = (p) => p.tasks.map((id) => ({ ref: '#' + id, tip: this.task(id).title, open: () => this.openTask(id) }));
    const pc = (x) => Math.max(x[0] ? 4 : 0, Math.round((x[0] / x[1]) * 100)) + '%', say = (x) => x[2] || x[0] + ' of ' + x[1];
    const base = (p, i) => Object.assign({ kUndo: false, kLock: false, kClock: false, kCheck: false, kRule: false, title: p.title, count: p.count, chips: chips(p), hasChips: p.tasks.length > 0,
      c: 'var(--' + p.hue + ')', tintBg: 'color-mix(in srgb, var(--' + p.hue + ') 16%, transparent)', top: i ? '1px solid var(--line)' : '0' }, { [p.icon]: true });
    const cmp = (p) => ({ metric: p.metric, was: say(p.was), wasW: pc(p.was), now: say(p.now), nowW: pc(p.now), effect: p.effect });
    const suggest = this.healthOpen().map((p, i) => { const top = Math.max.apply(null, (p.bars || []).map((b) => b[1]).concat([1]));
      return Object.assign(base(p, i), { parts: this.rich(p.cause), propose: this.rich(p.propose), yes: p.yes, no: p.no, evNote: p.evNote, diff: p.diff, diffIn: p.diffIn,
        evLines: (p.ev || []).map(([k, t, ref]) => ({ bad: k === '!', fine: k !== '!', c: k === '!' ? 'var(--bad)' : 'var(--ok)', t, ref, tip: (k === '!' ? 'Failed in ' : 'Allowed in ') + ref + ': ' + t })),
        evBars: (p.bars || []).map(([k, v]) => ({ k, v: v + ' min', w: Math.round((v / top) * 100) + '%', c: v > 30 ? 'var(--info)' : 'color-mix(in srgb, var(--info) 45%, var(--track))', tip: k + ': ' + v + ' min on average' })),
        apply: () => this.learn(p.id, true), later: () => this.set({ later: Object.assign({}, S.later || {}, { [p.id]: true }) }), show: () => this.toast('The ' + p.tasks.length + ' tasks open as a filtered board.') }); });
    const healed = this.PATTERNS.filter((p) => p.kind === 'healed').map((p, i) => Object.assign(base(p, i), { parts: this.rich(p.cause + ' ' + p.did), tech: p.tech, techNote: p.techNote, hasUndo: !!p.undo, undo: p.undo, runUndo: () => this.toast('Stopped. The Lead asks you the next time it happens.', () => {}) }));
    const rules = this.PATTERNS.filter((p) => p.kind === 'rule' || (p.kind === 'suggest' && L[p.id])).map((p, i) => Object.assign(base(Object.assign({}, p, { icon: 'kRule', hue: 'ok' }), i), cmp(p), { title: p.kind === 'rule' ? p.title : p.propose.replace(/`/g, ''), count: (p.kind === 'rule' ? p.count : 'since today') + ', decided by you',
      remove: () => (p.kind === 'rule' ? this.toast('Removed. It no longer applies to new tasks.', () => {}) : this.learn(p.id, false)) }));
    const later = this.PATTERNS.filter((p) => p.kind === 'suggest' && (S.later || {})[p.id] && !L[p.id]).map((p, i) => Object.assign(base(Object.assign({}, p, { hue: 'muted' }), i), { propose: this.rich(p.propose),
      back: () => this.set({ later: Object.assign({}, S.later || {}, { [p.id]: false }) }) }));
    const tile = (k, v, note, hue, icon, days, unit) => { const top = Math.max.apply(null, days.concat([1])), peak = days.indexOf(top);
      return Object.assign({ iDone: false, iBack: false, iRestart: false, iWait: false, iAsk: false, k, v, note, c: 'var(--' + hue + ')', tip: k + ', this week: ' + v + '. ' + note,
        days: days.map((n, i) => ({ h: Math.max(2, Math.round((n / top) * 18)) + 'px', c: n && i === peak ? 'var(--' + hue + ')' : n ? 'color-mix(in srgb, var(--' + hue + ') 45%, var(--track))' : 'var(--track)', tip: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i] + ': ' + n + (unit || '') })) }, { [icon]: true }); };
    return { hv: {
      range: 'This week, 14 to 22 December',
      tiles: [
        tile('Done', '14 tasks', '8 went through first time', 'ok', 'iDone', [2, 3, 2, 3, 2, 0, 2]),
        tile('Sent back', '6 of 14', '4 for a missed edge', 'warn', 'iBack', [1, 2, 0, 1, 2, 0, 0]),
        tile('Restarts', '2', 'both in a long test run', 'bad', 'iRestart', [1, 0, 0, 0, 0, 0, 1]),
        tile('Wait for a Tester', '38 min', 'on average, 61 at worst', 'info', 'iWait', [12, 52, 61, 9, 56, 0, 14], ' min'),
        tile('Asked you', '11 times', '5 for the same permission', 'warn', 'iAsk', [2, 3, 1, 2, 2, 0, 1]),
      ],
      hasSuggest: suggest.length > 0, noSuggest: suggest.length === 0, suggest, nSuggest: String(suggest.length), healed, nHealed: String(healed.length), rules, nRules: String(rules.length),
      none: 'Nothing to suggest right now. The Lead writes it here when something keeps happening, and says so in its window.',
      kept: 'Kept with the project, in', keptPath: '.openidea/factory/learned.md', keptNote: 'Every agent reads it when it starts a task, in every worktree.', openKept: () => this.toast('learned.md opens in the editor.'),
      hasLater: later.length > 0, later, nLater: String(later.length),
    } };
  }
