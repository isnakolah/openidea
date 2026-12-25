  /* ---------- standup: what was done, what it is about, where it is and why, in plain words ---------- */
  // The Lead writes it from the record. The person can ask for more or have a part rewritten, and the
  // standup itself changes: the answer lands under the task it is about.
  toStandup = () => this.set({ at: 'work', view: 'standup', menu: null });
  STANDUP = {
    done: [
      { id: 46, title: 'Phone checkout takes three steps instead of five', what: 'The checkout page was rebuilt for narrow screens: one column, and the Pay button stays in view.', where: 'Released today, Version 7',
        meta: [['pr', '8755 merged'], ['check', '5 of 5 checks'], ['diff', '6 files, +212 \u2212148']], people: ['B', 'T'] },
      { id: 41, title: 'Guests can book a table for a day and a time', what: 'A new booking page and endpoint. The guest sees the booking confirmed straight away.', where: 'Released yesterday, Version 6',
        meta: [['pr', '8749 merged'], ['check', '4 API flows pass'], ['diff', '9 files, +340 \u221212']], people: ['B', 'T'] },
    ],
    moving: [
      { id: 52, title: 'Orders placed after closing are refused, and the guest is told why', what: 'It went back once: an order placed exactly at closing time still got through. That is fixed and has its own test.', where: 'In review',
        meta: [['pr', '8768, waits for 1 reviewer'], ['check', '3 of 3 checks'], ['diff', '3 files, +27 \u22122']], people: ['R'],
        ask: ['Ida Holm', 'Should the refusal also say when the shop opens again? It adds a field to the API, so it needs a yes.'] },
      { id: 48, title: 'Pages fit small phones: nothing scrolls sideways, buttons are big enough to tap', what: 'Layout fixes at 320 px in five components. Two review comments are being fixed now.', where: 'In review, changes asked',
        meta: [['pr', '8761, 2 comments open'], ['check', '3 of 3 checks']], people: ['B'],
        note: ['You asked what is still open.', 'Two comments from Noor Bakr on pull request 8761: the menu cuts off at 320 px when a dish name is long, and the Pay button is 40 px tall instead of 44. The Builder is fixing both and expects to hand over before noon.'] },
      { id: 45, title: 'Every dish on the menu shows a photo', what: 'Photos load as they scroll into view and keep their shape. It moved ahead of other work because Noor Bakr raised it to High in Jira.', where: 'Being tested',
        meta: [['check', '3 of 5 checks'], ['tree', 'worktree CRT-741, no pull request yet']], people: ['T'],
        ask: ['Noor Bakr', 'Photo menu went to High. Does it still come before Zoom on phones?'] },
      { id: 49, title: 'Guests can join a waiting list when a shop is full', what: 'They are told when a table frees up. The queue rules are being written now.', where: 'Being built',
        meta: [['check', '1 of 4 checks'], ['tree', 'worktree task-49, no pull request yet']], people: ['B'] },
    ],
    held: [
      { id: 50, title: 'Shops can take a deposit when a table is booked', what: 'So that no-shows cost less. It needs a change to a payment rule, and only you allow those.', c: 'warn',
        meta: [['check', '2 of 4 checks'], ['tree', 'stopped in worktree task-50']], people: ['B'] },
      { id: 43, title: 'Staff arrange the tables of each floor by dragging them', what: 'It is ready. Its pull request goes to the booking team and is not open yet.', c: 'warn',
        meta: [['check', '4 of 4 checks'], ['tree', 'worktree task-43, no pull request yet']], people: ['R'],
        ask: ['Booking team', 'Who reviews the Table plan pull request? It changes the floor model.'] },
      { id: 44, title: 'Guests can zoom the floor plan on a phone', what: 'One check failed: the Pay button leaves the screen when zoomed in to 200%. It is back with the Builder.', where: 'Sent back once', c: 'bad',
        meta: [['fail', '1 of 4 checks failed'], ['tree', 'worktree task-44']], people: ['B'] },
    ],
    next: [
      { id: 53, title: 'Staff see the orders and bookings of the day on one page', where: 'Waits for a free Builder', what: '', meta: [] },
      { id: 47, title: 'Guests get an email when their order is confirmed', where: 'After CRT-733', what: '', meta: [] },
    ],
  };
  vStandup() {
    const S = this.state, U = this.STANDUP, notes = S.sdNotes || {}, short = !!S.sdShort, who = !!S.sdWho;
    const scope = S.sdScope || 'Whole standup', draft = S.sdDraft || '';
    const about = (name) => () => { this.set({ sdScope: scope === name ? 'Whole standup' : name }); setTimeout(() => { const box = document.querySelector('input[aria-label^="Ask about the standup"]'); if (box) box.focus({ preventScroll: true }); }, 30); };
    const ICON = { pr: ['isPr', 'var(--pr)'], check: ['isCheck', 'var(--ok)'], fail: ['isFail', 'var(--bad)'], diff: ['isDiff', 'var(--muted)'], tree: ['isTree', 'var(--muted)'] };
    const item = (x, i) => { const t = this.task(x.id), ask = this.needsYou(x.id) ? t.ask : null, note = x.note && notes[x.id];
      return { g: this.glyph(t.stage, !!ask, !!t.failed), id: this.ref(x.id), hasTicket: false, ticket: t.ticket || '', openTicket: () => this.openTicket(t.ticket), title: x.title, open: () => this.openTask(x.id),
        hasBadge: !!ask, askKind: ask ? 'Needs your ' + (ask.kind || 'decision') : '', askQ: ask ? ask.q : '', askOpen: (e) => this.openAsk(e, x.id),
        hasWhere: !ask && !!x.where, where: x.where || '', whereC: x.c ? 'var(--' + x.c + ')' : 'var(--sec)',
        hasWhat: !short && !!x.what, what: x.what || '', hasMeta: !short && x.meta.length > 0,
        meta: x.meta.map(([k, text]) => Object.assign({ isPr: false, isCheck: false, isFail: false, isDiff: false, isTree: false, t: text, c: ICON[k][1] }, { [ICON[k][0]]: true })),
        hasPeople: who && !!x.people, people: who ? (x.people || []).map((c) => this.who(c)) : [],
        hasAsk: !!x.ask, ask: x.ask ? { face: this.face(x.ask[0], '', 'jira'), who: x.ask[0], text: x.ask[1] } : { face: this.who('L'), who: '', text: '' },
        hasNote: !!note, noteQ: x.note ? x.note[0] : '', note: x.note ? x.note[1] : '', dropNote: () => this.set({ sdNotes: Object.assign({}, notes, { [x.id]: false }) }),
        askAbout: about('#' + x.id), on: scope === '#' + x.id, pressed: scope === '#' + x.id ? 'true' : 'false', bg: scope === '#' + x.id ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : 'transparent', pickTip: scope === '#' + x.id ? 'In the question. Click to take it out' : 'Ask about #' + x.id, top: i ? '1px solid var(--line)' : '0' }; };
    const sec = (name, list, c) => ({ name, n: String(list.length), c: 'var(--' + c + ')', items: list.map(item), askAbout: about(name) });
    const range = S.standupRange || 'Since yesterday, 09:15';
    const tries = [
      !notes[48] && { label: 'What is still open on #48?', run: () => { this.set({ sdNotes: Object.assign({}, notes, { 48: true }) }); this.toast('The answer is under #48.', () => this.set({ sdNotes: Object.assign({}, this.state.sdNotes, { 48: false }) })); } },
      { label: short ? 'Show the detail again' : 'Make it shorter', run: () => this.set({ sdShort: !short }) },
      { label: who ? 'Leave out who worked on it' : 'Add who worked on each', run: () => this.set({ sdWho: !who }) },
    ].filter(Boolean);
    return { sd: {
      date: 'Tuesday, 22 December', range, rangeMenu: (e) => this.openMenu(e, 'What the standup covers', ['Since yesterday, 09:15', 'Today', 'This week'].map((r) => this.item(r, () => this.set({ standupRange: r, menu: null }), { checked: r === range }))),
      written: 'Written by the Lead, 09:12', schedule: 'The Lead writes it from the record every weekday at 09:15 and posts it in its window. The time is set in Settings', refresh: () => this.toast('Written again from the record, 09:14.'),
      copy: () => this.toast('The standup is copied as text.'),
      summary: 'Two things were released and four are moving. Three are held up, and two of those wait for you. There are three questions to take to standup.',
      sections: [sec('Done', U.done, 'ok'), sec('Moving', U.moving, 'info'), sec('Held up', U.held, 'warn'), sec('Next', U.next, 'muted')],
      hasTries: !draft, tries,
      draft, type: (e) => this.set({ sdDraft: e.target.value }), placeholder: scope === 'Whole standup' ? 'Ask about the standup, or say what to change' : /^#/.test(scope) ? 'Ask about it, or say what to change' : 'Ask about ' + scope + ', or say what to change',
      hasCtx: /^#/.test(scope), ctx: /^#/.test(scope) ? this.ref(Number(scope.slice(1))) + ' ' + (this.task(Number(scope.slice(1))) || {}).title : '', dropCtx: () => this.set({ sdScope: 'Whole standup' }),
      scope, scopeMenu: (e) => this.openMenu(e, 'What the question is about', ['Whole standup', 'Done', 'Moving', 'Held up', 'Next'].concat(/^#/.test(scope) ? [scope] : []).map((n) => this.item(n, () => this.set({ sdScope: n }), { checked: n === scope }))),
      send: (e) => { if (e && e.preventDefault) e.preventDefault(); if (!draft.trim()) return; this.set({ sdDraft: '' }); this.toast('The Lead is updating ' + (scope === 'Whole standup' ? 'the standup' : scope) + ' from the record.'); },
      sendBg: draft.trim() ? 'var(--accent)' : 'var(--track)', sendFg: draft.trim() ? 'var(--on-accent)' : 'var(--muted)',
    } };
  }
