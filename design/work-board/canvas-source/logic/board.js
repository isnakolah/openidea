  /* ---------- board ---------- */
  ORDER = [53, 47, 57, 50, 49, 45, 44, 52, 43, 48, 46, 41, 40, 38, 36, 35, 33];
  MIRRORS = ['CRT-820', 'CRT-806'];
  needsYou(id) { const t = this.task(id); return !!t.ask && !this.state.answers[id]; }
  openAsk(e, id) {
    e.stopPropagation();
    this._trigger = e.currentTarget;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.max(8, Math.min(r.left - 9, window.innerWidth - 312)), y = r.bottom + 190 > window.innerHeight ? Math.max(8, r.top - 176) : r.bottom + 6;
    this.set({ askPop: { id, x: x + 'px', y: y + 'px' }, menu: null, limitsOpen: false });
  }
  vAskPop() {
    const S = this.state, p = S.askPop, off = { open: false, x: '0', y: '0', ref: '', title: '', waited: '', q: '', why: '', answers: [], close: () => {}, openTask: () => {} };
    if (!p || !this.needsYou(p.id)) return off;
    const t = this.task(p.id), close = () => { this.set({ askPop: null }); if (this._trigger && this._trigger.focus) this._trigger.focus(); };
    return { open: true, x: p.x, y: p.y, ref: this.ref(p.id), title: t.title, waited: t.when ? 'waits ' + t.when : '', q: t.ask.q, why: t.ask.why || '', close,
      openTask: () => { this.set({ askPop: null }); this.openTask(p.id); },
      answers: (t.ask.full || t.ask.answers).map((label, i) => ({ label, first: i === 0, rest: i > 0, pick: () => { this.set({ askPop: null }); this.answer(p.id, label); } })) };
  }
  answer(id, label) {
    const S = this.state;
    if (id === 50 && label === 'Review') return this.openTask(50);
    if (id === 43 && label === 'Open') label = 'Open Pull Request';
    const answers = Object.assign({}, S.answers, { [id]: label });
    this.set({ answers, menu: null });
    if (this.state.moStory && id === 52 && label === 'Add It') this.moStory();
    this.toast(this.ref(id) + ': ' + label + '. The Lead has it.', () => { const a = Object.assign({}, this.state.answers); delete a[id]; this.set({ answers: a }); });
  }
  cardMenu(e, id) {
    const t = this.task(id), I = (l, r, o) => this.item(l, r, o);
    const items = [I('Open', () => this.openTask(id), { key: '\u21b5' })];
    if (t.ask && !this.state.answers[id]) { items.push(this.SEP); (t.ask.full || []).forEach((a) => items.push(I(a, () => this.answer(id, a)))); items.push(I('Answer on Its Page', () => this.openTask(id))); }
    items.push(this.SEP, I('Ask the Lead About #' + id, () => this.askLead(id), { key: '\u2318L' }));
    if (t.pr) items.push(I('Open Pull Request', () => this.toast('Pull request ' + t.pr + ' opens in the Pull Requests window.')));
    if (t.ticket) items.push(I('Open ' + t.ticket + ' in Jira', () => this.toast(t.ticket + ' opens in your browser.')));
    if (t.stage === 0) items.push(this.SEP, I('Do First', () => this.toast(this.ref(id) + ' is first in Planned.')), I('Move Up', null, { key: '\u2325\u2191' }), I('Move Down', null, { key: '\u2325\u2193' }));
    items.push(this.SEP, I('Links to Other Tasks\u2026', null), I('Copy Name', () => this.toast('Copied \u201c' + t.title + '\u201d.')), this.SEP, I('Set Aside', () => this.toast(this.ref(id) + ' is set aside.', () => {})));
    this.openMenu(e, 'Actions for ' + t.title, items);
  }
  mirrorMenu(e, key) {
    const t = this.TICKETS[key], I = (l, r, o) => this.item(l, r, o);
    const items = [I('Open', () => this.openTicket(key), { key: '\u21b5' })];
    if (t.mine) items.push(I('Hand to Team', () => this.hand()));
    items.push(I('Open in Jira', () => this.toast(key + ' opens in your browser.')), this.SEP, I('Copy Name', () => this.toast('Copied \u201c' + t.title + '\u201d.')));
    if (!t.mine) items.push(I('Stop Following', () => this.toast('You no longer follow ' + key + '.', () => {})));
    this.openMenu(e, 'Actions for ' + t.title, items);
  }
  hand() { this.set({ handed: true, menu: null, at: this.state.at === 'ticket' ? 'task' : this.state.at, task: this.state.at === 'ticket' ? 57 : this.state.task, tview: 'overview' }); this.toast('CRT-820 is handed to the team.', () => this.set({ handed: false, at: 'work' })); }
  askLead(id) { const d = Object.assign({}, this.state.drafts, { lead: 'About #' + id + ': ' }); this.set({ drafts: d, menu: null }); setTimeout(() => { const el = document.querySelector('.side textarea'); if (el) el.focus(); }, 0); }
  newTask = () => { const d = Object.assign({}, this.state.drafts); if (!d.lead) d.lead = ''; this.set({ drafts: d, at: 'work' }); const el = document.querySelector('.talk textarea'); if (el) el.focus(); };
  toggleDone = () => this.set({ doneOpen: !this.state.doneOpen });
  asideMenu = (e) => this.openMenu(e, 'Set aside', [{ head: true, label: 'Set aside' }, this.item('Polish  #51', () => this.toast('#51 is back in Planned.')), this.item('Gift cards  #39', () => this.toast('#39 is back in Planned.')), this.SEP, this.item('Take Back All', null)]);
  filterMenu = (e) => {
    const S = this.state, F = (l) => this.item(l, () => this.set({ only: l === 'All Cards' ? null : l }), { checked: (S.only || 'All Cards') === l });
    this.openMenu(e, 'Filter cards', [F('All Cards'), F('Being Worked On'), F('From Jira'), F('Mine in Jira'), this.SEP, this.item('Show Done', this.toggleDone, { checked: S.doneOpen })]);
  };

  // What changed in Jira or Azure DevOps since the person last looked at a card. Opening the card clears it.
  UPDATES = {
    // A priority change shows as the card's priority mark, not as a line.
    t45: { quiet: true, tip: 'CRT-741: priority changed from Medium to High by Noor Bakr' },
    t46: { kind: 'merge', text: 'Merged, moved here by itself', when: '', tip: 'Pull request 8755 was merged in Azure DevOps at 10:12. The card moved to Done without a click' },
    'CRT-820': { kind: 'comment', who: 'Noor Bakr', text: 'Support gets about ten of these calls a week.', when: '2 h', tip: 'CRT-820: a new comment in Jira' },
    'CRT-806': { kind: 'edit', who: 'Ida Holm', text: 'edited the description', when: '1 d', tip: 'CRT-806: the description changed in Jira' },
  };
  updateOf(key) {
    const S = this.state;
    if ((S.seen || {})[key] || S.mode === 'empty' || S.mode === 'loading' || S.trouble === 'jira') return null;
    if (key === 't52') return S.pos === 3 && !this.heroAnswer() ? { kind: 'comment', who: 'Ida Holm', text: 'Can the message tell guests when the shop opens again?', when: '2 min', tip: 'CRT-733: a new comment in Jira' } : S.pos === 4 ? { kind: 'merge', text: 'Merged, moved here by itself', when: '', tip: 'Pull request 8768 was merged in Azure DevOps at 15:30. The card moved to Done without a click' } : null;
    const u = this.UPDATES[key];
    return u && !u.quiet ? u : null;
  }
  // The Jira priority, shown only when it is not the usual one.
  prioOf(key, id) {
    const p = key && this.TICKETS[key] ? this.TICKETS[key].priority : '', u = id ? this.UPDATES['t' + id] : null;
    return { hasPrio: p === 'High' || p === 'Low', pHigh: p === 'High', pLow: p === 'Low', prioC: p === 'High' ? 'var(--warn)' : 'var(--info)', prioTip: p + ' priority in Jira' + (u && u.quiet ? '. Raised from Medium 6 min ago by Noor Bakr' : '') };
  }
  syncMenu = (e) => {
    const off = this.state.trouble === 'jira';
    this.openMenu(e, 'Where tickets come from', [
      this.item(off ? 'Jira: not reachable, last read 12 min ago' : 'Jira: 5 tickets, read 1 min ago', null), this.item('Azure DevOps: 4 pull requests, read 1 min ago', null), this.SEP,
      this.item('Read Now', () => this.toast(off ? 'Jira still does not answer. Trying again every minute.' : 'Read. Nothing new.')), this.item('Mark Everything as Seen', () => { const seen = {}; ['t45', 't52', 'CRT-820', 'CRT-806'].forEach((k) => { seen[k] = true; }); this.set({ seen }); }),
    ]);
  };
  segs(t) { const n = t.total || (t.checks || []).length; const out = []; for (let i = 0; i < n; i++) out.push({ c: i < (t.passed || 0) ? 'var(--ok)' : i < (t.passed || 0) + (t.failed || 0) ? 'var(--bad)' : 'var(--track)' }); return out; }
  // Where the code of a task is: only in its worktree, in an open pull request (waiting, approved, changes asked), or merged.
  codeOf(id) {
    const none = { hasCode: false, cTree: false, cPr: false, cMerged: false, cOk: false, cChanges: false, codeText: '', codeTip: '', codeC: 'var(--muted)' };
    const t = id ? this.task(id) : null;
    if (!t || t.stage === 0) return none;
    const tree = t.ticket || 'task-' + id;
    if (t.stage === 4) return t.pr ? Object.assign(none, { hasCode: true, cMerged: true, codeText: t.pr, codeC: 'var(--ok)', codeTip: 'Pull request ' + t.pr + ' is merged into main. Its worktree is removed' }) : none;
    if (!t.pr) return Object.assign(none, { hasCode: true, cTree: true, codeC: 'var(--sec)', codeTip: 'In worktree ' + tree + '. No pull request yet' });
    const st = t.prState || 'review';
    return Object.assign(none, { hasCode: true, cPr: true, codeText: t.pr, codeC: 'var(--pr)', cOk: st === 'approved', cChanges: st === 'changes',
      codeTip: 'Pull request ' + t.pr + ' in Azure DevOps: ' + { review: 'open, waits for review', approved: 'approved, not merged yet', changes: 'open, changes were asked for' }[st] + '. Worktree ' + tree });
  }
  vCard(id) {
    const t = this.task(id), S = this.state, ask = this.needsYou(id) ? t.ask : null;
    const paused = S.trouble === 'paused';
    const done = t.stage === 4, n = t.total || (t.checks || []).length, who = t.people || [];
    const notes = done ? [] : this.notesOf(id), toAnswer = notes.filter((n) => n.state === 'open' || n.state === 'you' || n.state === 'confirm').length;
    const u = this.updateOf('t' + id), pass = t.passed || 0, fail = t.failed || 0;
    return Object.assign(this.codeOf(id), this.prioOf(S.unlinked && t.hero ? '' : t.ticket, id), {
      hasJira: false, jg: this.glyph(0), jiraName: '', jiraOwner: '', jiraC: 'var(--muted)', jiraTip: '', uComment: !!u && u.kind === 'comment', uEdit: !!u && u.kind === 'edit', uMerge: !!u && u.kind === 'merge', updWho: u && u.who ? u.who + ' ' : '',
      compact: done, clamp: u ? '1' : '2', hasUpd: !!u, upd: u ? u.text : '', updWhen: u ? u.when : '', updTip: u ? u.tip : '', askTip: ask ? 'Waiting ' + (t.when || '') : '',
      p1: n ? Math.round((pass / n) * 100) + '%' : '0%', p2: n ? Math.round(((pass + fail) / n) * 100) + '%' : '0%', showWhen: !!t.when,
      hasNotes: notes.length > 0, notes: String(toAnswer || notes.length), notesC: toAnswer ? 'var(--warn)' : 'var(--muted)', notesTip: toAnswer ? toAnswer + (toAnswer === 1 ? ' comment to answer' : ' comments to answer') : notes.length + (notes.length === 1 ? ' comment' : ' comments'), openNotes: (e) => { e.stopPropagation(); this.openComments(id); },
      key: 't' + id, title: t.title, ref: this.ref(id), stage: t.stage,
      full: !done, lineH: done && !u ? '15px' : '30px', count: n ? (t.passed || 0) + '/' + n : '', countTip: n ? (t.passed || 0) + ' of ' + n + ' checks pass' + (t.failed ? ', ' + t.failed + ' failed' : '') : '',
      
      bg: 'var(--elev)', rule: 'solid', edge: ask ? 'var(--warn-edge)' : t.failed ? 'var(--bad-edge)' : 'var(--line)', dim: paused && !ask ? 0.6 : 1,
      hasAsk: !!ask, hasActs: false, wait: '', hasFoot: !done, ask: ask ? ask.q : '', askKind: ask ? 'Needs your ' + (ask.kind || 'decision') : '', askOpen: (e) => this.openAsk(e, id), answers: [],
      menu: (e) => this.cardMenu(e, id), plainMenu: !ask,
      hasLine: !ask && !!t.line, line: t.line || '', lineC: t.lineC || 'var(--sec)',
      hasSegs: !done && n > 0, segs: this.segs(t),
      people: who.map((p) => this.who(p)),
      fromJira: !!t.ticket, refTip: t.ticket ? t.ticket + ' in Jira, linked automatically' : 'A task of the team, not in Jira', hasTicket: false, ticket: t.ticket || '', ticketTitle: '', openTicket: (e) => { e.stopPropagation(); this.openTicket(t.ticket); },
      hasTag: !ask && (!!t.tag || (!who.length && !!t.size)), tag: t.tag || t.size || '', tagC: t.tag && t.tag.indexOf('Sent') === 0 ? 'var(--warn)' : 'var(--muted)',
      when: t.when || '',
      open: () => this.openTask(id),
    });
  }
  vMirror(key) {
    const t = this.TICKETS[key];
    const u = this.updateOf(key);
    const js = { 'To Do': 0, 'In Progress': 1, Review: 3, Testing: 4, Done: 4 }[t.status] || 0;
    return Object.assign(this.codeOf(0), this.prioOf(key, 0), {
      hasJira: true, jg: this.glyph(js), jiraName: t.status, jiraC: js === 0 ? 'var(--muted)' : js === 4 ? 'var(--ok)' : 'var(--info)', jiraOwner: t.mine ? 'yours' : t.owner, jiraTip: t.status + ' in Jira, ' + (t.mine ? 'assigned to you' : 'assigned to ' + t.owner), uComment: !!u && u.kind === 'comment', uEdit: !!u && u.kind === 'edit', uMerge: !!u && u.kind === 'merge', updWho: u && u.who ? u.who + ' ' : '',
      key: key, title: t.title, ref: key, stage: t.stage,
      compact: false, clamp: u ? '1' : '2', hasUpd: !!u, upd: u ? u.text : '', updWhen: u ? u.when : '', updTip: u ? u.tip : '', askTip: '', p1: '0%', p2: '0%', showWhen: !u,
      full: true, lineH: '30px', count: '', countTip: '',
      hasNotes: t.comments.length > 0, notes: String(t.comments.length), notesC: 'var(--muted)', notesTip: t.comments.length + ' in Jira', openNotes: (e) => { e.stopPropagation(); this.openTicket(key); },
      bg: 'transparent', rule: 'dashed', edge: 'var(--edge)', dim: 1,
      askKind: '', askOpen: () => {}, hasAsk: false, hasActs: t.mine, wait: t.updated, hasFoot: !t.mine, ask: '', answers: t.mine ? [{ label: 'Hand to Team', pick: (e) => { e.stopPropagation(); this.hand(); } }] : [],
      menu: (e) => this.mirrorMenu(e, key), plainMenu: !t.mine,
      hasLine: false, line: '', lineC: 'var(--sec)',
      hasSegs: false, segs: [], people: [],
      refTip: 'A Jira issue the team does not have', hasTicket: false, hasTag: !t.mine, tag: 'Following', tagC: 'var(--muted)',
      when: t.updated, open: () => this.openTicket(key),
    });
  }
  vBoard() {
    const S = this.state, q = S.q.trim().toLowerCase();
    const empty = S.mode === 'empty', loading = S.mode === 'loading';
    const names = S.doneOpen ? this.STAGES : this.STAGES.slice(0, 4);
    const ids = empty ? [] : this.ORDER.filter((id) => !this.TASKS[id].hidden || (id === 57 && S.handed));
    const mirrors = empty || loading ? [] : this.MIRRORS.filter((k) => !(k === 'CRT-820' && S.handed));
    const keep = (c, id) => (!q || (c.title + ' ' + c.ref + ' ' + (c.ticket || '')).toLowerCase().includes(q))
      && (!S.onlyNeeds || (typeof id === 'number' ? this.needsYou(id) : this.TICKETS[id].mine))
      && (!S.onlyUpd || !!this.updateOf(typeof id === 'number' ? 't' + id : id))
      && (!S.only || (S.only === 'Being Worked On' ? c.stage === 1 || c.stage === 2 : S.only === 'From Jira' ? !!c.fromJira || typeof id !== 'number' : S.only === 'Mine in Jira' ? typeof id !== 'number' && this.TICKETS[id].mine : true));
    let needs = 0;
    ids.forEach((id) => { if (this.needsYou(id)) needs++; });
    const upds = loading ? 0 : ids.filter((id) => this.task(id).stage < 4 && this.updateOf('t' + id)).length + mirrors.filter((k) => this.updateOf(k)).length;
    const jiraOff = S.trouble === 'jira';
    const cols = names.map((name, i) => {
      let cards = ids.map((id) => [this.vCard(id), id]).filter(([c, id]) => c.stage === i && keep(c, id)).map(([c]) => c);
      cards = cards.concat(mirrors.map((k) => [this.vMirror(k), k]).filter(([c, k]) => c.stage === i && keep(c, k)).map(([c]) => c));
      // A pull request that waits for the person's review sits with the work that is in review.
      if (i === 3 && !empty && !loading && !S.onlyUpd && !S.only && (!q || this.REVIEW.title.toLowerCase().includes(q))) cards.push(this.vReviewCard());
      if (loading) cards = cards.filter((c) => c.ref === '#49' || c.ref === 'CRT-741' || c.ref === '#53');
      cards.forEach((c, r) => { c.col = i; c.row = r; });
      const note = i === 0 && !empty && !q && !S.onlyNeeds && !S.onlyUpd && !S.only ? 'in the Lead\u2019s order' : '';
      const noMatch = !empty && !loading && cards.length === 0 && (!!q || S.onlyNeeds || S.onlyUpd || !!S.only) && i === 0;
      return {
        name, count: empty || loading ? '' : String(cards.length), hasClear: noMatch, clear: () => this.set({ q: '', searchOpen: false, onlyNeeds: false, onlyUpd: false, only: null }), note: loading ? '' : note,
        canAdd: i === 0, canFold: i === 4, cards, g: this.glyph(i),
        ghosts: loading ? [{ w: '72%' }, { w: '58%' }].slice(0, i === 3 ? 1 : 2) : [],
        hasEmpty: empty && i === 0 || noMatch,
        empty: empty ? 'Nothing planned. Ask the Lead for something. It turns your sentence into cards with checks.' : 'No card matches.',
        hasAside: i === 0 && !empty && !loading && !q && !S.onlyNeeds && !S.onlyUpd, aside: 2,
      };
    });
    const doneCount = ids.filter((id) => this.task(id).stage === 4).length;
    const tabOn = { on: true, bg: 'var(--tb-press)', fg: 'var(--strong)', cur: 'page' }, tabOff = { on: false, bg: 'transparent', fg: 'var(--sec)', cur: 'false' };
    const v = (name, extra) => Object.assign({ hasDot: false, dotTitle: '', dotC: 'var(--warn)' }, S.view === name ? tabOn : tabOff, extra || {});
    return {
      cols, ap: this.vAskPop(),
      done: { closed: !S.doneOpen, count: doneCount, hasNew: !loading && !empty && ids.some((id) => this.task(id).stage === 4 && !!this.updateOf('t' + id)), newTip: 'A pull request was merged, and its card moved to Done by itself' },
      views: { board: v('board'), standup: v('standup'), onStandup: S.view === 'standup', design: v('design', { hasDot: !S.choice && !empty && !loading, dotTitle: 'One design waits for your choice' }), browser: v('browser'), health: v('health', this.factoryTab(empty || loading)), onHealth: S.view === 'health', onBoard: S.view === 'board', onDesign: S.view === 'design', onBrowser: S.view === 'browser' },
      needs: { some: needs > 0 && !loading, on: S.onlyNeeds ? 'true' : 'false', bg: S.onlyNeeds ? 'var(--tb-sel)' : 'transparent', n: String(needs), label: needs === 1 ? '1 needs you' : needs + ' need you', toggle: () => this.set({ onlyNeeds: !S.onlyNeeds }) },
      upd: { some: upds > 0 || !!S.onlyUpd, on: S.onlyUpd ? 'true' : 'false', bg: S.onlyUpd ? 'var(--tb-sel)' : 'transparent', n: String(upds), label: upds === 1 ? '1 update' : upds + ' updates', toggle: () => this.set({ onlyUpd: !S.onlyUpd }) },
      sync: { on: !empty, menu: this.syncMenu, c: jiraOff ? 'var(--warn)' : 'var(--muted)', label: loading ? 'Reading Jira' : jiraOff ? 'Jira not reachable' : '1 min ago', tip: jiraOff ? 'Jira does not answer. Cards show what was read 12 minutes ago.' : 'Jira and Azure DevOps are read every minute. A card that changed gets a blue line until you open it.' },
      search: { open: S.searchOpen, q: S.q, type: (e) => this.set({ q: e.target.value }), toggle: () => this.set({ searchOpen: !S.searchOpen, q: '' }) },
    };
  }
