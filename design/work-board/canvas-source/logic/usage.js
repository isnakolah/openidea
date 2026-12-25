  /* ---------- what a task used: tokens, cost and time, as the agent chat's session info counts them ---------- */
  kTok(n) { return n < 1000 ? String(n) : n < 1000000 ? Math.round(n / 1000) + 'k' : (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M'; }
  usageOf() {
    const f = [0, 0.3, 0.6, 1, 1.12][this.state.pos];
    const r = (n) => Math.round(n * f);
    const agents = [['B', 'Opus 5.6', 231, 148, 1.52, 9], ['T', 'Sonnet 5.6', 96, 52, 0.48, 6], ['L', 'Opus 5.6', 58, 31, 0.44, 5], ['R', 'Sonnet 5.6', 27, 9, 0.16, 2]]
      .map(([code, model, tok, cached, cost, turns]) => ({ code, model, tok: r(tok * 1000), cached: r(cached * 1000), cost: cost * f, turns: Math.max(1, Math.round(turns * f)) }));
    const total = agents.reduce((n, a) => n + a.tok, 0), cached = agents.reduce((n, a) => n + a.cached, 0), cost = agents.reduce((n, a) => n + a.cost, 0);
    return { agents, total, cached, cost, f };
  }
  vUsage() {
    const S = this.state, U = this.usageOf(), k = (n) => this.kTok(n), pct = (n, of) => (of ? Math.max(0.5, (n / of) * 100).toFixed(1) + '%' : '0%');
    const top = Math.max.apply(null, U.agents.map((a) => a.tok).concat([1]));
    const agents = U.agents.map((a) => ({ who: this.who(a.code), model: a.model, tok: k(a.tok), cost: '$' + a.cost.toFixed(2), wNew: pct(a.tok - a.cached, top), wCached: pct(a.cached, top),
      tip: this.who(a.code).name + ': ' + (a.tok - a.cached).toLocaleString() + ' new and ' + a.cached.toLocaleString() + ' cached tokens in ' + a.turns + ' turns' }));
    const steps = [['Planned', 22], ['Building', 138], ['Testing', 71], ['Building again', 61], ['Testing again', 54], ['In review', 66]].slice(0, [1, 2, 3, 6, 6][S.pos]).map(([name, n]) => ({ name, n: n * 1000 }));
    const stepTop = Math.max.apply(null, steps.map((s) => s.n).concat([1])), stepSum = steps.reduce((n, s) => n + s.n, 0);
    const rework = steps.filter((s) => / again$/.test(s.name)).reduce((n, s) => n + s.n, 0);
    const turns = [6, 9, 14, 8, 11, 17, 12, 9, 21, 15, 10, 13, 18, 38, 16, 12, 22, 19, 9, 14, 26, 11].slice(0, Math.max(3, Math.round(22 * Math.min(1, U.f))));
    const tMax = Math.max.apply(null, turns), tTop = turns.indexOf(tMax);
    const tools = [['Read', 48, 96], ['Run Tests', 12, 71], ['Edit', 22, 34], ['Search', 31, 28], ['API Flow', 6, 19]].map(([name, calls, n]) => ({ name, calls: Math.max(1, Math.round(calls * U.f)), n: Math.round(n * 1000 * U.f) }));
    const toolTop = Math.max.apply(null, tools.map((t) => t.n).concat([1]));
    const ctx = [['System and tools', 18, 'var(--muted)'], ['MCP servers', 9, 'var(--info)'], ['Memory and instructions', 12, 'var(--pr)'], ['Conversation', 47, 'var(--ok)']];
    const ctxSum = ctx.reduce((n, c) => n + c[1], 0), ctxMax = 200;
    const onTask = S.at === 'task';
    const scope = S.usageScope || 'Whole task', one = U.agents.filter((a) => this.who(a.code).name === scope)[0] || null;
    const tk = onTask && this.TASKS[S.task] ? this.task(S.task) : null, tree = tk && tk.stage >= 1 && tk.stage < 4 ? (tk.ticket || 'task-' + S.task) : '';
    const mins = [0, 31, 58, 82, 101][S.pos], split = [[0.55, 'Model', 'var(--info)'], [0.21, 'Tools and tests', 'color-mix(in srgb, var(--info) 45%, var(--track))'], [S.pos >= 3 ? 0.12 : 0.04, 'Waiting for you', 'var(--warn)'], [0.03, 'Waiting in line', 'var(--muted)']];
    const sSum = split.reduce((n, x) => n + x[0], 0), dur = (m) => (m >= 60 ? Math.floor(m / 60) + ' h ' + Math.round(m % 60) + ' min' : Math.max(1, Math.round(m)) + ' min');
    const off = !!(S.mcpOff || {})[S.task];
    const loaded = [
      { name: 'MCP servers', what: 'OpenIDEA, Jira, Azure DevOps, Browser', used: off ? '2 of 2' : '2 of 4', n: off ? 3 : 9, idle: !off },
      { name: 'Skills', what: 'pr, verify, review-style', used: '2 of 3', n: 2, idle: false },
      { name: 'Memory', what: '3 notes read, 1 written', used: '3 of 5', n: 4, idle: false },
      { name: 'Plugins', what: 'http-flows', used: '1 of 1', n: 1, idle: false },
    ];
    const mach = (name, now, peak, of, unit) => ({ name, w: ((now / of) * 100).toFixed(1) + '%', peak: ((peak / of) * 100).toFixed(1) + '%', now: now + ' ' + unit, note: 'peak ' + peak + ' of ' + of, tip: name + ': ' + now + ' ' + unit + ' now, at most ' + peak + ' ' + unit + ' today, limit ' + of + ' ' + unit });
    return { usageOn: onTask && S.tview === 'usage', us: {
      scope, asOf: 'as the agents report it, read at 14:52', scopeMenu: (e) => this.openMenu(e, 'Show usage of', ['Whole task'].concat(U.agents.map((a) => this.who(a.code).name)).map((n) => this.item(n, () => this.set({ usageScope: n }), { checked: n === scope }))),
      otel: () => this.toast('The trace is copied in OpenTelemetry format.'),
      turnCount: turns.length + ' turns',
      timeNote: dur(mins) + ' open', time: split.map(([f, name, c]) => ({ name, c, w: 'calc(' + ((f / sSum) * 100).toFixed(1) + '% - 2px)', v: dur(mins * f / sSum), tip: name + ': ' + dur(mins * f / sSum) })),
      tree: tree || 'no worktree', treeTip: tree ? 'What this task\u2019s worktree uses: its agents, runs, tests, builds and terminals' : 'The task has no worktree now', openLimits: () => this.set({ limitsOpen: true }),
      machine: tree ? [mach('Processor', 0.8, 2.1, 4, 'cores'), mach('Memory', 1.1, 1.9, 4, 'GB'), mach('Disk', 1.2, 1.2, 40, 'GB')] : [mach('Processor', 0, 2.1, 4, 'cores'), mach('Memory', 0, 1.9, 4, 'GB'), mach('Disk', 0, 1.2, 40, 'GB')],
      machineNote: tree ? 'Counted in the workspace limits. Waited 2 min in line once.' : 'The worktree is gone, and its 1.2 GB of disk came back.',
      loaded: loaded.map((l) => ({ name: l.name, what: l.what, used: l.used, c: l.idle ? 'var(--warn)' : 'var(--muted)', tok: l.n + 'k', tip: l.name + ': ' + l.used + ' used, about ' + l.n + 'k tokens in every turn' })),
      hasUnused: !off, unused: 'Jira and Browser were never called here: about 6k tokens in every turn.', dropUnused: () => { this.set({ mcpOff: Object.assign({}, S.mcpOff || {}, { [S.task]: true }) }); this.toast('Jira and Browser are off for #' + S.task + '.', () => this.set({ mcpOff: Object.assign({}, this.state.mcpOff || {}, { [S.task]: false }) })); },
      tiles: [
        { k: 'Tokens', v: k(one ? one.tok : U.total), note: k(one ? one.cached : U.cached) + ' from cache' },
        { k: 'Cost', v: '$' + (one ? one.cost : U.cost).toFixed(2), note: one ? 'the ' + scope + ' alone' : 'as the agents report it' },
        { k: 'Working', v: ['0 min', '26 min', '51 min', '1 h 12 min', '1 h 28 min'][S.pos], note: 'of ' + ['0 min', '31 min', '58 min', '1 h 22 min', '1 h 41 min'][S.pos] + ' open' },
        { k: 'Tool calls', v: String(tools.reduce((n, t) => n + t.calls, 0) + Math.round(29 * U.f)), note: tools[0].calls + ' of them Read' },
        { k: 'Sent back', v: S.pos >= 3 ? '1 time' : S.pos === 2 ? '1 time' : 'Not yet', note: S.pos >= 3 ? k(rework) + ' tokens, ' + Math.round((rework / stepSum) * 100) + '% of all' : '' },
      ],
      agents, steps: steps.map((s) => ({ name: s.name, tok: k(s.n), w: pct(s.n, stepTop), again: / again$/.test(s.name), c: / again$/.test(s.name) ? 'var(--warn)' : 'var(--info)', tip: s.name + ': ' + s.n.toLocaleString() + ' tokens' })),
      hasRework: rework > 0, rework: 'Being sent back cost ' + k(rework) + ' tokens, ' + Math.round((rework / stepSum) * 100) + '% of the task.',
      ctxWho: this.who('B'), ctxPct: Math.round((ctxSum / ctxMax) * 100) + '%', ctxDetail: ctxSum + 'k of ' + ctxMax + 'k', ctx: ctx.map(([name, n, c]) => ({ name, tok: n + 'k', c, w: ((n / ctxMax) * 100).toFixed(1) + '%', tip: name + ': ' + (n * 1000).toLocaleString() + ' tokens' })),
      turns: turns.map((n, i) => ({ h: Math.max(7, Math.round((n / tMax) * 100)) + '%', c: i === tTop ? 'var(--info)' : 'var(--track)', tip: 'Turn ' + (i + 1) + ', ' + n + 'k tokens' })),
      turnNote: 'Turn ' + (tTop + 1) + ' used the most: it read 9 files to find where orders are accepted.', trace: () => this.toast('The trace opens in Session Usage and Trace: every turn, tool call and wait on a timeline.'),
      tools: tools.map((t) => ({ name: t.name, calls: t.calls + (t.calls === 1 ? ' call' : ' calls'), tok: k(t.n), w: pct(t.n, toolTop), tip: t.name + ': ' + t.n.toLocaleString() + ' tokens in ' + t.calls + ' calls' })),
    } };
  }
  /* ---------- limits of the machine and the plan, in one small popup ---------- */
  vLimits() {
    const S = this.state, full = !!S.limitsFull;
    const res = (name, used, held, peak, of, unit, tone) => ({ name, value: used + ' of ' + of + ' ' + unit, wUsed: ((used / of) * 100).toFixed(1) + '%', wHeld: ((held / of) * 100).toFixed(1) + '%', peak: ((peak / of) * 100).toFixed(1) + '%', c: tone || 'var(--info)',
      tip: used + ' ' + unit + ' in use, ' + held + ' ' + unit + ' reserved for running tasks, peak today ' + peak + ' ' + unit });
    const plan = (name, used, pace, resets) => ({ name, value: used + '%', w: used + '%', pace: pace + '%', resets, c: used >= 90 ? 'var(--bad)' : used >= 75 ? 'var(--warn)' : 'var(--info)', tip: used + '% used. An even pace would be at ' + pace + '%' });
    const days = [9.4, 14.1, 6.2, 18.6, 21.3, 12.8, 25.5], dMax = Math.max.apply(null, days), names = ['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Today'];
    const tIds = Object.keys(this.TASKS).map(Number), quiet = S.mode === 'empty' || S.mode === 'loading';
    const nNeeds = quiet ? 0 : tIds.filter((id) => this.needsYou(id)).length;
    const nBuild = tIds.filter((id) => this.task(id).stage === 1).length, nTest = tIds.filter((id) => this.task(id).stage === 2).length;
    const inTask = S.at === 'task' && this.TASKS[S.task], tt = inTask ? this.task(S.task) : null;
    const tree = tt && tt.stage >= 1 && tt.stage < 4 ? (tt.ticket || 'task-' + S.task) : '';
    const crumb = (t, o) => Object.assign({ t, sep: true, c: 'var(--muted)', font: 'inherit' }, o || {});
    const sb = {
      crumbs: [crumb('orders', { sep: false })].concat(tree ? [crumb('orders.worktrees'), crumb(tree, { c: 'var(--sec)', font: "'JetBrains Mono', ui-monospace, Menlo, monospace" })] : []),
      hasNeeds: nNeeds > 0, needs: nNeeds === 1 ? '1 decision' : nNeeds + ' decisions', openNeeds: () => { this.set({ at: 'work', view: 'board', onlyNeeds: true, menu: null }); },
      hasTeam: !quiet, team: S.trouble === 'paused' ? 'Factory paused' : (nBuild + nTest) + ' tasks', teamTip: S.trouble === 'paused' ? 'Nothing new starts, and every step so far is saved' : nBuild + ' building, ' + nTest + ' testing, ' + nNeeds + ' waiting for you',
      branch: tree ? (tt.hero ? 'fix/CRT-733-refuse-late-orders' : 'task/' + tree) : 'main', branchTip: tree ? 'The branch of this task\u2019s worktree' : 'The branch of the project',
    };
    return { sb, lim: {
      open: !!S.limitsOpen, toggle: () => this.set({ limitsOpen: !S.limitsOpen, menu: null }), close: () => this.set({ limitsOpen: false }), expanded: S.limitsOpen ? 'true' : 'false',
      ring: full ? '100%' : '73%', ringC: full ? 'var(--warn)' : 'var(--info)', ringTip: full ? 'Limits: memory is at its limit, 2 starts wait' : 'Limits: memory is the fullest, at 73%',
      scope: 'enforced in every worktree', scopeTip: 'For the whole workspace, read at 20:57',
      hasWait: full, wait: 'Memory is at its limit. 2 starts wait and go on by themselves: #53 Staff view of the day, and the tests of CRT-741.',
      // Everything the project needs is counted, the IDE and its own helpers included, so the bars are the real load.
      trees: [['', 'OpenIDEA', 'editor, servers, index', '0.3', '0.7 GB', '0.5 GB'], ['B', 'CRT-733', 'building', full ? '1.4' : '0.8', full ? '1.6 GB' : '1.1 GB', '1.2 GB'], ['B', 'task-49', 'tests', full ? '1.2' : '0.5', full ? '1.1 GB' : '0.7 GB', '0.9 GB'], ['R', 'pr-8790', 'review', '0.2', full ? '0.3 GB' : '0.4 GB', '0.6 GB'], ['Y', 'main', 'you', '0', full ? '0.3 GB' : '0 GB', '0.6 GB']]
        .map(([c, name, what, cpu, mem, disk]) => ({ who: this.who(c || 'L'), isIde: !c, isTree: !!c, font: c ? '\'JetBrains Mono\', ui-monospace, Menlo, monospace' : 'inherit', name, what, cpu, mem, disk })),
      rule: 'Everything the project needs is counted: the IDE with its language servers and index, and in every worktree the agents, runs, tests, builds and terminals. At a limit, new starts wait in line. Nothing that runs is stopped.',
      res: full ? [res('Processor', 3.1, 0.5, 3.6, 4, 'cores'), res('Memory', 4, 0, 4, 4, 'GB', 'var(--warn)'), res('Disk', 3.8, 0, 3.8, 40, 'GB')] : [res('Processor', 1.8, 1, 3.4, 4, 'cores'), res('Memory', 2.9, 0.6, 3.3, 4, 'GB'), res('Disk', 3.8, 0, 3.8, 40, 'GB')],
      plan: [plan('5 hours', 38, 52, 'resets 16:10'), plan('Week', 61, 44, 'resets Mon 09:00')],
      spend: '$25.50', spendNote: 'today, no limit is set', missing: 'At least: 3 tasks did not report their cost.',
      days: days.map((n, i) => ({ h: Math.round((n / dMax) * 100) + '%', c: i === days.length - 1 ? 'var(--info)' : 'var(--track)', tip: names[i] + ': $' + n.toFixed(2) })),
      byDay: () => this.toast('The record by day and task opens as a table.'),
    } };
  }
