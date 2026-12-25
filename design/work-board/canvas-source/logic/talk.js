  /* ---------- the Lead's window and a task's activity ---------- */
  mDiv(stage, time) { return { isDiv: true, label: this.STAGES[stage], time, g: this.glyph(stage) }; }
  mSay(code, time, text, x) {
    x = x || {};
    const id = code + time, open = !!this.state.folds[id];
    return Object.assign({ mi: 'say',
      isSay: true, w: x.waiting ? 'true' : 'false', who: this.who(code), time, parts: this.rich(text), side: false, sideText: '',
      hasFold: !!x.fold, foldOpen: open, foldRot: open ? '90deg' : '0deg', toggleFold: () => this.set({ folds: Object.assign({}, this.state.folds, { [id]: !open }) }), trail: x.trail || [],
      hasDiff: !!x.diff, hasRun: !!x.run, hasRef: !!x.ref, hasDelivery: !!x.delivery, mentionsYou: text.indexOf('@You') >= 0,
      hasActs: !!(x.acts && x.acts.length), edge: x.waiting ? 'var(--warn-edge)' : x.soft ? 'color-mix(in srgb, var(--info) 34%, var(--line))' : 'transparent', pad: x.waiting || x.soft ? '8px 10px' : '0', bg: x.waiting || x.soft ? 'var(--elev)' : 'transparent',
    }, x, { acts: (x.acts || []).map(([label, run], i) => ({ label, run, first: i === 0 && !x.plainActs, rest: i > 0 || !!x.plainActs })) });
  }
  mYou(text, delivery, waits, time) { return Object.assign(this.mSay('Y', time || '', text, delivery ? { delivery: waits ? this.waits(delivery) : this.ok(delivery) } : {}), { isYou: true, mi: 'row' }); }
  // A question or a permission: the comment carries its own answers.
  mAsk(code, time, text, id, ask, answered) {
    return this.mSay(code, time, text, answered ? { delivery: this.ok(answered) } : { waiting: true, delivery: this.waits('Waits for you'), acts: (ask.full || ask.answers).map((label) => [label, () => this.answer(id, label)]) });
  }
  mGo(text, go, tip) { return { isGo: true, text, go, tip: tip || '' }; }
  mEvent(text, undoLabel, undo) { return { isEvent: true, parts: this.rich(text), hasUndo: !!undo, undoLabel: undoLabel || '', undo: undo || this.noop }; }
  mTyping(code, text, follow) { return { isTyping: true, isWriting: false, tcls: 'live', who: this.who(code), text, hasFollow: !!follow, follow: () => this.toast('Following the ' + this.who(code).name + '. Your caret stays where it is.') }; }
  mWriting(code) { return Object.assign(this.mTyping(code, this.who(code).name + ' is reading it'), { isWriting: true, tcls: '' }); }
  ok(text) { return { text, done: true, wait: false, c: 'var(--muted)' }; }
  waits(text) { return { text, done: false, wait: true, c: 'var(--warn)' }; }

  // A few lines of a change, drawn as the agent chat draws an edit.
  snip(file, adds, dels, rows, go) {
    return { file, adds, dels, open: go || (() => this.openChanges(0)), lines: rows.map(([n, sign, src]) => ({
      n, sign, signC: sign === '+' ? 'var(--ok)' : sign === '-' ? 'var(--bad)' : 'transparent',
      bg: sign === '+' ? 'color-mix(in srgb, var(--d-ins) 55%, transparent)' : sign === '-' ? 'color-mix(in srgb, var(--bad) 12%, transparent)' : 'transparent',
      toks: this.toks(src, 'cs'),
    })) };
  }
  runCard(title, state, good, rows, go) {
    return { title, state, failed: !good, passed: good, tone: good ? 'var(--ok)' : 'var(--bad)', edge: good ? 'var(--line)' : 'var(--bad-edge)', open: go, rows: rows.map(([k, v, c]) => ({ k, v, c: c || 'var(--fg)' })) };
  }

  heroTalk() {
    const S = this.state, pos = S.pos, ans = this.heroAnswer(), out = [];
    const N = pos >= 3 ? this.notesOf(52) : [];
    out.push(this.mDiv(0, '14:02'), this.mYou('Orders placed after a shop closes should be refused.', '', false, '14:02'));
    out.push(this.mSay('L', '14:03', 'Planned, with three checks. It starts when a Builder is free.'));
    out.push(S.unlinked
      ? this.mEvent('CRT-733 is no longer linked.', 'Link Again', () => this.set({ unlinked: false }))
      : this.mEvent('Linked CRT-733 automatically. It reports the same fault on `POST /orders`.', 'Unlink', () => this.set({ unlinked: true })));
    if (pos < 1) return out;
    out.push(this.mDiv(1, '14:05'), this.mSay('L', '14:05', '@Builder build it in `OrderService`. Keep the response as it is.', { delivery: this.ok('Builder picked up, 14:05') }));
    out.push(this.mEvent('Worktree `CRT-733` made on `fix/CRT-733-refuse-late-orders`. This tab works in it.'));
    if (pos === 1) { out.push(this.mTyping('B', 'Builder is writing OrderService.cs', true)); return out; }
    out.push(this.mSay('B', '14:31', 'Orders after closing are refused now. @Tester it is ready.', {
      fold: 'Worked 26 min, edited 2 files, ran 311 tests', trail: [{ k: 'Edit', v: 'OrderService.cs' }, { k: 'Edit', v: 'OrderServiceShould.cs' }, { k: 'Run', v: 'dotnet test, 311 passed' }],
      diff: this.snip('OrderService.cs', 3, 0, [[56, ' ', '    var shop = shops.Get(order.ShopId);'], [57, '+', '    var now = clock.Now;'], [58, '+', '    if (now > shop.ClosesAt)'], [59, '+', '        return Refuse("Shop is closed");'], [60, ' ', '    if (shop.IsAway)']]),
      delivery: this.ok('Tester picked up, 14:32'),
    }));
    out.push(this.mDiv(2, '14:32'), this.mSay('T', '14:36', '@Builder an order at exactly closing time still goes through. See step 4 of the flow.', {
      run: this.runCard('Place an order', 'Failed at step 4', false, [['Expected', '409 Conflict', 'var(--ok)'], ['Actual', '201 Created', 'var(--bad)']], () => this.openFlow(3)),
      delivery: pos === 2 ? this.waits('Queued. The Builder finishes a step on #49 first') : this.ok('Builder picked up, 14:37'),
    }));
    if (pos === 2) return out;
    out.push(this.mSay('B', '14:44', 'It compared with `>`, so 22:00 exactly got through. It is `>=` now. @Tester again please.', {
      fold: 'Worked 7 min, debugged step 4, edited 1 file', trail: [{ k: 'Debug', v: 'Flow step 4, stopped at OrderService.cs:58' }, { k: 'Edit', v: 'OrderService.cs' }, { k: 'Run', v: 'dotnet test, 312 passed' }],
      diff: this.snip('OrderService.cs', 1, 1, [[58, '-', '    if (now «>» shop.ClosesAt)'], [58, '+', '    if (now «>=» shop.ClosesAt)']]),
      delivery: this.ok('Tester picked up, 14:45'),
    }));
    out.push(this.mSay('T', '14:51', 'All three checks pass.', { run: this.runCard('Checks', '3 of 3 passed', true, [['Tests', '312 passed'], ['Flow', '6 of 6 steps'], ['Coverage', '100% of changed lines']], () => this.openChecks('tests')) }));
    out.push(this.mDiv(3, '14:52'), this.mSay('L', '14:52', 'Pull request 8768 is open. @Reviewer please read it.', { delivery: this.ok('Reviewer picked up, 14:53') }));
    out.push(this.mSay('R', '14:58', 'Simple, and nothing extra. One question on a line, not blocking.'));
    const later = pos === 4 || !!ans;
    N.forEach((n) => out.push(this.mNote(n, 52)));
    out.push(this.mAsk('L', '15:03', '@You add `opensAt` to the refusal? Ida asks for the next opening time. It adds a field to `POST /orders`, and changes to the API are yours to decide.', 52, { answers: ['Add It', 'Keep As Is'] }, later ? 'You answered, 15:07' : ''));
    if (S.jiraMoved) out.push(this.mEvent('You moved `CRT-733` to Review in Jira.'));
    if (pos === 3 && !ans) return out;
    if (ans === 'Keep As Is' && pos === 3) { out.push(this.mYou('Keep it as it is.', '', false, '15:07'), this.mSay('L', '15:07', 'Kept. I told Ida in Jira and noted the idea for later.')); return out; }
    out.push(this.mYou('Add it.', '', false, '15:07'), this.mSay('L', '15:07', '@Builder add `opensAt` to the refusal. @Tester add a check for it.', { delivery: this.ok('Builder picked up, 15:07') }));
    if (pos === 3) { out.push(this.mTyping('B', 'Builder is editing OrderService.cs', true)); return out; }
    out.push(this.mSay('B', '15:16', 'The refusal carries `opensAt` now. @Tester ready.', {
      fold: 'Worked 9 min, edited 3 files, ran 313 tests', trail: [{ k: 'Edit', v: 'OrderService.cs' }, { k: 'Edit', v: 'Shop.cs' }, { k: 'Edit', v: 'place-an-order.http' }],
      diff: this.snip('OrderService.cs', 1, 1, [[59, '-', '        return Refuse("Shop is closed");'], [59, '+', '        return Refuse("Shop is closed"«, shop.NextOpening(now)»);']]),
    }));
    out.push(this.mSay('T', '15:21', 'Four of four checks pass.', { run: this.runCard('Checks', '4 of 4 passed', true, [['Tests', '313 passed'], ['Flow', '6 of 6 steps'], ['Coverage', '100% of changed lines']], () => this.openChecks('tests')) }));
    out.push(this.mSay('R', '15:24', 'Approved.'), this.mDiv(4, '15:30'));
    out.push(this.mEvent('Pull request 8768 was merged in Azure DevOps. The card moved to Done by itself.'));
    out.push(this.mSay('L', '15:30', 'Merged as Version 8. It took 1 h 28 min and was sent back once. CRT-733 is closed and Ida has her answer.', { plainActs: true, acts: [['See What Changed', () => this.openChanges(0)], ['Try It Yourself', this.toBrowser]] }));
    out.push(this.mEvent('Worktree `CRT-733` removed, 1.3 GB freed. The branch is merged.'));
    return out;
  }
  otherTalk(id) {
    const t = this.task(id), out = [];
    if (id === 57) return [this.mDiv(0, 'now'), this.mYou('Take this one.', '', false, 'now'), this.mSay('L', 'now', 'I made its four acceptance criteria into checks. Before it is built I will ask you about partly started orders.'), this.mEvent('Linked CRT-820. Jira shows it as yours, in progress.')];
    out.push(this.mDiv(0, 'today'), this.mSay('L', '09:40', 'Planned as #' + id + '. ' + t.goal));
    if (t.ticket) out.push(this.mEvent('Linked ' + t.ticket + ' automatically.'));
    if (t.stage === 0) return out;
    out.push(this.mDiv(1, '11:20'), this.mSay('L', '11:20', '@Builder this one is yours.', { delivery: this.ok('Builder picked up, 11:20') }));
    if (t.stage >= 2) out.push(this.mSay('B', '12:05', 'Built. @Tester it is ready.', { fold: 'Worked 45 min, edited 5 files, ran 312 tests', trail: [{ k: 'Edit', v: '5 files' }, { k: 'Run', v: 'dotnet test, 312 passed' }], delivery: this.ok('Tester picked up, 12:06') }), this.mDiv(2, '12:06'));
    if (t.failed) out.push(this.mSay('T', '12:31', '@Builder one check fails: ' + t.checks[t.passed].toLowerCase() + '.', { delivery: this.ok('Builder picked up, 12:32') }));
    if (t.stage >= 3) out.push(this.mSay('T', '12:40', 'Every check passes.'), this.mDiv(3, '12:41'));
    const a = this.state.answers[id];
    if (t.ask || this.TASKS[id].ask) {
      const ask = t.ask || this.TASKS[id].ask;
      if (id === 50) out.push(this.mSay('B', '12:42', '@Lead the deposit has to be held at booking. That changes a payment rule, so I stopped before touching it.', { delivery: this.ok('Lead picked up, 12:43') }));
      out.push(this.mAsk('L', '12:44', '@You ' + ask.q.charAt(0).toLowerCase() + ask.q.slice(1) + ' ' + ask.why, id, ask, a ? 'You answered' : ''));
      if (a) out.push(this.mYou(a + '.', '', false, 'now'), this.mSay('L', 'now', 'Done. ' + t.line + '.'));
      if (id === 50 && this.state.leadDemo) out.push(Object.assign(this.mYou('@Builder cash stays as it is.', 'Builder picked up, 15:07', false, '15:07'), { side: true, sideText: 'through the Lead, from CRT-733' }));
    } else if (t.stuck) out.push(this.mSay('L', '12:44', 'The Builder has not answered since 12:38. I restart it from its last saved step, so you can simply wait. Nothing is lost.', { plainActs: true, acts: [['Restart It Now', () => { this.set({ taskTrouble: null }); this.toast('The Builder is restarted from its last saved step.'); }], ['Give It to Another Builder', () => { this.set({ taskTrouble: null }); this.toast('The Lead gives #49 to another Builder.'); }]] }));
    else if (t.people && t.people.length && t.stage < 4) out.push(this.mTyping(t.people[0], this.who(t.people[0]).name + ': ' + t.line.toLowerCase()));
    return out;
  }
  leadTalk() {
    const S = this.state;
    if (S.mode === 'empty') return [this.mSay('L', '09:00', 'Nothing is planned yet. Tell me what you want built, or hand me one of your Jira tickets.')];
    if (S.mode === 'loading') return [this.mSay('L', '09:00', 'I am reading your Jira tickets. Cards appear as I go, and I will say here when one needs you.')];
    const out = [this.mSay('L', '15:04', 'What waits for you stays on top of the message box until you answer it. Everything else keeps moving.')];
    out.push(this.mYou('what is holding up the staff view?', S.trouble === 'lead' ? 'Not delivered yet. It is sent when the Lead answers again' : '', true));
    if (S.trouble !== 'lead') out.push(this.mSay('L', '15:05', '#53 waits for a free Builder. #49 is closest to done, about 20 minutes.'));
    if (S.leadDemo) {
      out.push(this.mYou('how is the deposits task going? tell its Builder that cash stays as it is', '', false, '15:07'));
      out.push(this.mSay('L', '15:07', '#50 is in Building, as of 15:04. The card rule is written and its 4 tests pass. It waits for you: the Builder wants to change a payment rule.', { delivery: this.ok('Your note is on #50, for the Builder') }));
      return out;
    }
    if (!S.trouble) out.push(this.mSay('L', '15:06', 'Two things changed in Jira. CRT-741 was raised to High, so it goes ahead of #44. Ida Holm commented on CRT-733.'));
    if (!S.trouble) {
            const n = this.healthOpen().length;
      if (n) out.push(this.mGo(n === 1 ? '1 suggestion waits in Health' : n + ' suggestions wait in Health', this.toHealth, 'Open Health'));
    }
    return out;
  }
  // What is on the person's screen, so that a question can be about it without saying so.
  pageNow() {
    const S = this.state;
    if (S.at === 'ticket') return S.ticket + ' ' + this.TICKETS[S.ticket].title;
    if (S.at === 'review') return 'Pull request ' + this.REVIEW.pr + ', ' + this.REVIEW.title;
    if (S.at === 'file') return (S.bottom === 'debug' ? 'Debug, ' : '') + this.FILES[S.bottom === 'debug' ? 0 : S.openFile].name + (S.bottom === 'debug' ? ':58' : '') + ', in worktree CRT-733';
    if (S.at === 'console') return 'console [orders-test]';
    if (S.at === 'work') return S.view === 'standup' ? 'Standup, Tuesday 22 December' : S.view === 'design' ? 'Design, Shop closed message' : S.view === 'browser' ? 'Browser, ' + S.url : '';
    if (S.at === 'task' && S.tview === 'overview') return this.ref(S.task) + ' ' + this.task(S.task).title;
    if (S.tview === 'usage') return 'Usage of #' + S.task;
    if (S.tview === 'changes') return 'Changes, ' + this.DIFFS[Math.min(S.file, this.DIFFS.length - 1)].name;
    if (S.tview === 'checks') return S.check === 'coverage' ? 'Coverage' : 'Tests';
    if (S.tview === 'flows') return 'Flow, step ' + (S.step + 1);
    return '';
  }
  FILTERS = ['All', 'Needs you', 'Jira', 'Changes'];
  sendTo(key, e) {
    if (e && e.preventDefault) e.preventDefault();
    const S = this.state, text = (S.drafts[key] || '').trim();
    if (!text) return;
    const q = S.quote && key !== 'lead' ? S.quote + '  ' : '';
    if (key === 'lead' && S.leadAbout) setTimeout(() => this.set({ leadAbout: null }), 0);
    const to = (S.dest || {})[key] || 'team';
    if (key === 'review' && to === 'pr') setTimeout(() => this.set({ rposted: (this.state.rposted || []).concat([text]) }), 0);
    const n = (S.sent[key] || []).length, wait = to === 'team', sent = Object.assign({}, S.sent, { [key]: (S.sent[key] || []).concat([{ text: q + text, to, wait }]) });
    // The answer takes a moment, as it does from a real agent.
    if (wait) setTimeout(() => this.set({ sent: Object.assign({}, this.state.sent, { [key]: (this.state.sent[key] || []).map((x, i) => (i === n ? Object.assign({}, x, { wait: false }) : x)) }) }), 900);
    this.set({ sent, drafts: Object.assign({}, S.drafts, { [key]: '' }), improved: Object.assign({}, S.improved || {}, { [key]: null }), quote: key === 'lead' ? S.quote : null, mention: false });
  }
  replyTo(key, text) {
    if (key === 'review') return this.mSay('R', 'now', 'I am reading that part of the pull request and will answer here.');
    if (key === 'lead') {
      const S = this.state, m = /#(\d+)/.exec(text), id = m ? +m[1] : S.at === 'task' ? S.task : 0;
      if (id && this.TASKS[id]) return this.mSay('L', 'now', 'About #' + id + ' ' + this.task(id).title + ': I am reading its record and will answer here.');
      return this.mSay('L', 'now', S.at === 'ticket' ? 'About ' + S.ticket + ': I will look and answer here.' : 'Noted. I will put it on the board as a card with checks.');
    }
    const m = /@(Builder|Tester|Reviewer|Lead)/.exec(text), code = m ? m[1][0] : 'L';
    return this.mSay(code, 'now', code === 'L' ? 'I will look and answer here.' : 'Got it. I will answer here when this step is done.', m ? {} : {});
  }
  // Two conversations on a task's page: the task's own activity in the middle, and the one Lead
  // of the whole board in the side window.
  // Where a comment written on a task can go: the team here, the task's Jira ticket, or its pull request when it has one.
  destsOf(id) {
    const t = this.task(id), code = this.codeOf(id), out = [{ k: 'team', label: 'Team', menu: 'The Team, Here', hint: 'No @ goes to the Lead' }];
    if (t.ticket && !(this.state.unlinked && t.hero)) out.push({ k: 'jira', label: t.ticket, menu: 'Jira, ' + t.ticket, hint: 'Posts in Jira as you, after the team has checked it', place: 'Comment on ' + t.ticket + ' in Jira' });
    if (code.cPr || code.cMerged) out.push({ k: 'pr', label: 'PR ' + code.codeText, menu: 'Pull Request ' + code.codeText, hint: 'Posts on the pull request as you, after the team has checked it', place: 'Comment on pull request ' + code.codeText });
    return out;
  }
  composerOf(key, o) {
    const S = this.state, draft = S.drafts[key] || '';
    const dests = o.dests || [], to = dests.filter((d) => d.k === ((S.dest || {})[key] || 'team'))[0] || dests[0] || { k: 'team', label: '', hint: o.hint };
    const was = (S.improved || {})[key] || null;
    return {
      bk: 'box:' + key, hasDest: dests.length > 1, dest: to.label, dTeam: to.k === 'team', dJira: to.k === 'jira', dPr: to.k === 'pr',
      destMenu: (e) => this.openMenu(e, 'Where this comment goes', dests.map((d) => this.item(d.menu, () => this.set({ dest: Object.assign({}, S.dest || {}, { [key]: d.k }) }), { checked: d.k === to.k }))),
      canImprove: dests.length > 1, improveOn: draft.trim() ? '1' : '.45', hasImproved: !!was,
      improve: () => { const t = draft.trim(); if (!t) return; this.set({ improved: Object.assign({}, S.improved || {}, { [key]: t }), drafts: Object.assign({}, S.drafts, { [key]: this.improveText(t, to.k) }) }); },
      undoImprove: () => this.set({ improved: Object.assign({}, S.improved || {}, { [key]: null }), drafts: Object.assign({}, S.drafts, { [key]: was || '' }) }),
      boxH: draft.length > 150 ? '88px' : draft.length > 70 ? '52px' : '34px',
      draft, type: (e) => this.set({ drafts: Object.assign({}, S.drafts, { [key]: e.target.value }) }),
      key: (e) => { if (e.key === 'Enter' && !e.shiftKey) this.sendTo(key, e); }, send: (e) => this.sendTo(key, e),
      sendBg: draft.trim() ? 'var(--accent)' : 'var(--track)', sendFg: draft.trim() ? 'var(--on-accent)' : 'var(--muted)',
      placeholder: to.place || o.placeholder, hint: dests.length > 1 ? to.hint : o.hint, canMention: !!o.mention, hasCtx: !!o.ctx, ctx: o.ctx || '',
      hasQuote: key === 'lead' ? !!S.leadAbout : !!S.quote && !!o.mention, quote: key === 'lead' ? S.leadAbout || '' : S.quote || '', dropQuote: () => this.set(key === 'lead' ? { leadAbout: null } : { quote: null }), qFile: key !== 'lead', qNote: key === 'lead',
    };
  }
  // What Improve With Claude does to a draft: the same content, clearer and in the tone of the place it goes to.
  improveText(t, to) {
    const known = { 'thx ida, deciding today if refusal says when shop opens again, will answer here. the closing time edge is fixed in pr 8768': 'Thanks, Ida. I am deciding today whether the refusal also says when the shop opens again, and I will answer here.\n\nThe order placed exactly at closing time is fixed in pull request 8768.' };
    if (known[t]) return known[t];
    const s = t.replace(/\s+/g, ' ').trim();
    return s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.');
  }
  sentOf(key) {
    const out = [];
    (this.state.sent[key] || []).forEach((x, i) => {
      const id = 's:' + key + i, put = (m, k, from) => out.push(Object.assign(m, { mk: id + k, mf: from }));
      const text = x.text, m = /@(Builder|Tester|Reviewer|Lead)/.exec(text);
      if (key === 'review' && x.to === 'pr') { put(this.mYou(text, 'Posted on the pull request. It is in the list above', false, 'now'), 'y', 'box:' + key); return; }
      if (x.to === 'jira' || x.to === 'pr') { put(this.mYou(text, x.to === 'jira' ? 'The Lead is checking it. You confirm before it posts in Jira' : 'The Lead is checking it. You confirm before it posts on the pull request', true), 'y', 'box:' + key); put(this.mSay('L', 'now', 'Nothing in it is wrong. Post it as written?', { soft: true, acts: [[x.to === 'jira' ? 'Post in Jira' : 'Post on the Pull Request', () => this.toast(x.to === 'jira' ? 'Posted in Jira as you.' : 'Posted on the pull request as you.')], ['Change', () => this.set({ drafts: Object.assign({}, this.state.drafts, { [key]: text }) })]] }), 'a'); return; }
      put(this.mYou(text, m ? m[1] + ' picked up, now' : ''), 'y', 'box:' + key);
      const reply = this.replyTo(key, text);
      if (x.wait) put(this.mWriting(reply.who.code), 'w'); else put(reply, 'a', id + 'w');
    });
    return out;
  }
  vTalk() {
    const S = this.state, onTask = S.at === 'task', page = this.pageNow();
    const lead = this.leadTalk().map((m, i) => Object.assign(m, { mk: 'l' + i })).concat(this.sentOf('lead'));
    // What waits for the person is docked on top of the Lead's message box on every page. Amber blocks a task until it is
    // answered and cannot be put off; blue is for the person too, but the work goes on without it.
    const waits = [];
    if (S.mode !== 'empty' && S.mode !== 'loading') {
      this.ORDER.forEach((id) => {
        if (this.TASKS[id].hidden || !this.needsYou(id)) return;
        const t = this.task(id), ask = t.ask;
        waits.push({ blocking: true, hasWhy: !!ask.why, why: ask.why || '', tint: 'color-mix(in srgb, var(--warn) 7%, var(--elev))', ref: this.ref(id), title: t.title, q: ask.q, c: 'var(--warn)', edge: 'var(--warn-edge)', tag: 'Blocks it', tip: this.ref(id) + ' cannot go on until you answer', open: () => this.openTask(id),
          acts: (ask.full || ask.answers).map((label, i) => ({ label, first: i === 0, rest: i > 0, soft: false, run: () => this.answer(id, label) })) });
      });
      this.ORDER.forEach((id) => {
        const t = this.task(id); if (this.TASKS[id].hidden || t.stage === 4 || t.stage === 0) return;
        this.notesOf(id).filter((n) => n.state === 'open' && !(S.later || {})[n.id]).slice(0, 1).forEach((n) => {
          waits.push({ blocking: false, hasWhy: false, why: '', tint: 'color-mix(in srgb, var(--info) 7%, var(--elev))', ref: this.ref(id), title: t.title, q: n.who + (n.src === 'jira' ? ' asks in Jira: ' : ' asks on the pull request: ') + n.text.replace(/`/g, ''), c: 'var(--info)', edge: 'color-mix(in srgb, var(--info) 34%, var(--line))', tag: 'Not blocking', tip: 'The work goes on without your answer', open: () => this.openTask(id),
            acts: [{ label: 'Reply', first: false, rest: true, soft: false, run: () => { this.openTask(id); this.set({ reply: { id: n.id, mode: 'src' } }); } }, { label: 'Later', first: false, rest: false, soft: true, run: () => this.set({ later: Object.assign({}, S.later || {}, { [n.id]: true }) }) }] });
        });
      });
    }
    // They sit on top of the message box, one open at a time, until each is answered: nothing to scroll for.
    waits.forEach((w, i) => { w.key = w.ref + (w.blocking ? '' : ':note'); w.mk = 'wait:' + w.key; });
    const openKey = waits.some((w) => w.key === S.waitOpen) ? S.waitOpen : (waits[0] || {}).key;
    waits.forEach((w) => { w.isOpen = w.key === openKey; w.shut = !w.isOpen; w.pick = () => this.set({ waitOpen: w.key }); });
    const nBlock = waits.filter((w) => w.blocking).length, nSoft = waits.length - nBlock;
    const talk = Object.assign({
      dot: S.trouble === 'lead' ? 'var(--warn)' : 'var(--ok)', sub: S.trouble === 'lead' ? 'not answering' : 'the whole board',
      hasPlan: S.mode !== 'empty', items: lead,
      hasWaits: waits.length > 0, waits, blocks: nBlock ? nBlock + ' blocking' : '', soft: nSoft ? nSoft + ' not blocking' : '',
    }, this.composerOf('lead', { placeholder: S.leadAbout ? 'Ask the Lead about this comment' : S.mode === 'empty' ? 'What do you want built next?' : onTask ? 'Ask the Lead about ' + this.ref(S.task) + ', or any task' : S.at === 'ticket' ? 'Ask the Lead about ' + S.ticket : 'Message the Lead', hint: '', ctx: page }));
    let tt = { items: [] }, tmention = { open: false, toggle: this.noop, list: [] };
    if (onTask) {
      const key = 't' + S.task, t = this.task(S.task);
      let items = t.hero ? this.heroTalk() : this.otherTalk(S.task);
      const all = items.length; let folded = 0;
      if (S.filter !== 'All') items = items.filter((m) => S.filter === 'Jira' ? m.isNote : S.filter === 'Changes' ? m.hasDiff : m.mentionsYou || m.isYou || (m.isNote && m.waiting));
      else {
        // Older activity folds away: the page opens on what is happening now.
        let from = 0;
        items.forEach((m, i) => { if (m.isDiv) from = i; });
        from = Math.max(0, Math.min(from, items.length - 4));
        if (from >= 3) { folded = from; if (!S.allAct) items = items.slice(from); }
      }
      items = items.concat(this.sentOf(key));
      tt = Object.assign({
        items, count: all, hasFold: folded > 0, foldLabel: S.allAct ? 'Hide ' + folded + ' earlier' : 'Show ' + folded + ' earlier', foldOpen: S.allAct ? 'true' : 'false', foldRot: S.allAct ? '180deg' : '0deg', toggleFold: () => this.set({ allAct: !S.allAct }),
        filterName: S.filter, filtered: S.filter !== 'All', filterNote: S.filter === 'All' ? '' : S.filter === 'Jira' ? 'Only Jira and the pull request' : S.filter === 'Changes' ? 'Only changes' : 'Only what is for you',
        cycleFilter: (e) => this.openMenu(e, 'Show in the activity', this.FILTERS.map((f) => this.item(f === 'All' ? 'Everything' : f === 'Needs you' ? 'Only What Is for You' : f === 'Jira' ? 'Only Jira and Pull Requests' : 'Only Changes', () => this.set({ filter: f }), { checked: S.filter === f }))),
      }, this.composerOf(key, { placeholder: 'Leave a comment, or @ someone on the team', hint: 'No @ goes to the Lead', mention: true, dests: this.destsOf(S.task) }));
      tmention = {
        open: !!S.mention, toggle: () => this.set({ mention: !S.mention }),
        list: [['L', 'plans and decides'], ['B', 'has it in hand'], ['T', 'runs the checks'], ['R', 'keeps the code simple']].map(([c, doing]) => Object.assign({}, this.who(c), { doing, pick: () => { const d = (S.drafts[key] || ''); this.set({ drafts: Object.assign({}, S.drafts, { [key]: d + (d && !/\s$/.test(d) ? ' ' : '') + '@' + this.who(c).name + ' ' }), mention: false }); const el = document.querySelector('.issue textarea'); if (el) el.focus(); } })),
      };
    }
    if (S.at === 'review') tt = Object.assign({ items: this.reviewTalk().concat(this.sentOf('review')) }, this.composerOf('review', { placeholder: 'Ask the Reviewer about this pull request', hint: 'Goes to the Reviewer. Nothing is posted', mention: false, dests: [{ k: 'team', label: 'Reviewer', menu: 'The Reviewer, Here', hint: 'Goes to the Reviewer. Nothing is posted' }, { k: 'pr', label: 'PR ' + this.REVIEW.pr, menu: 'Pull Request ' + this.REVIEW.pr, hint: 'Posts on the pull request as you', place: 'Comment on pull request ' + this.REVIEW.pr }] }));
    return { talk, tt, tmention, mention: { open: false, toggle: this.noop, list: [] }, planOpen: S.planOpen, togglePlan: () => this.set({ planOpen: !S.planOpen }) };
  }
