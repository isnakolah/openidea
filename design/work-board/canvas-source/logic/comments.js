  /* ---------- comments: Jira and the pull request, in one list ---------- */
  face(name, code, src) {
    if (code) return this.who(code);
    return Object.assign({ name, code: name.split(' ').map((w) => w[0]).join('').slice(0, 2), isAgent: false, isPerson: true, mask: 'none' }, this.tint(src === 'jira' ? 'info' : 'pr'));
  }
  // What the Lead would write for the person. It lands in the box to be read and changed before it is posted.
  LEAD_DRAFTS = {
    n1: 'Good idea. It adds a field to the API, so I am deciding that today and will answer here.',
    n2: 'Agreed. The Tester is adding a case for a shop that closes at 01:00.',
    'CRT-8200': 'Proposal: a guest can cancel until the kitchen starts on any dish. After that the shop decides, as today. Would that cover it?',
    'CRT-8201': 'Thanks, that settles the first version: cancelling before cooking starts.',
    'box:CRT-820': 'Summary so far: a guest can cancel until the kitchen starts on any dish, and partly started orders stay with the shop. I am handing this to the team with those four criteria.',
  };
  LEAD_CHECKS = {
    n1: '!The Lead checked it: the refusal has no opening time today, so this promises something that is not decided yet.',
    n2: 'The Lead checked it: no test covers a shop that closes after midnight yet. The Tester takes it when you post.',
  };
  leadDraft(id) { const S = this.state; this.set({ cdrafts: Object.assign({}, S.cdrafts || {}, { [id]: this.LEAD_DRAFTS[id] || 'Thanks. I will look at it today and answer here.' }), drafted: Object.assign({}, S.drafted || {}, { [id]: true }) }); }
  // Every comment about a task, whoever wrote it and wherever it was written.
  notesOf(id) {
    const S = this.state, t = this.task(id), raw = this.TASKS[id];
    let out = [];
    if (raw.hero && S.pos >= 3) {
      const pos = S.pos, ans = this.heroAnswer(), yes = pos === 4 || ans === 'Add It';
      const ida = { id: 'n1', who: 'Ida Holm', src: 'jira', ref: 'CRT-733', time: '15:02', text: 'Can the message tell guests when the shop opens again?', canSend: false, replies: [] };
      if (pos === 3 && !ans) Object.assign(ida, { state: 'you', doing: 'The Lead picked it up. It changes the API, so it asks you: add `opensAt` to the refusal?', doingTalk: 'The Lead picked it up and asks you.', answers: ['Add It', 'Keep As Is'] });
      else if (yes) Object.assign(ida, { state: pos === 4 ? 'done' : 'work', doing: pos === 4 ? 'Built and merged as Version 8.' : 'The Builder is adding it.', go: { label: 'See the change', run: () => this.openChanges(0) }, replies: [{ who: 'Lead', code: 'L', where: 'for you, in Jira', time: '15:07', text: 'Yes. It is part of this change.' }] });
      else Object.assign(ida, { state: 'answered', doing: 'Not in this change. The Lead noted the idea for later.', replies: [{ who: 'Lead', code: 'L', where: 'for you, in Jira', time: '15:07', text: 'Not in this change. It is noted for later.' }] });
      const noor = { id: 'n2', who: 'Noor Bakr', src: 'pr', ref: '8768', at: 'OrderServiceShould.cs:101', time: '15:00', text: 'Please add a case for a shop that closes after midnight.', state: 'open', canSend: true, sendTo: 'Tester', replies: [] };
      if (pos === 4) Object.assign(noor, { state: 'done', canSend: false, doing: 'The Tester added the case.', go: { label: 'See the test', run: () => this.openChecks('tests') }, replies: [{ who: 'Tester', code: 'T', where: 'on the pull request', time: '15:19', text: 'Added. A shop that closes at 01:00 refuses an order at 01:00.' }] });
      // What the team's Reviewer wrote on a line comes in the same way as what people write on the pull request.
      const shut = !S.noteOpen;
      const rev = { id: 'n0', who: 'Reviewer', code: 'R', src: 'review', ref: '', at: 'OrderService.cs:57', time: '14:58', tag: 'Not blocking', tagC: 'var(--info)', text: 'Is the `now` variable needed? Nothing else here goes beyond the task.', state: shut ? 'closed' : 'answered', thread: shut ? 'Resolved' : 'Active', canSend: false,
        setThread: (on) => this.set({ noteOpen: !on, menu: null }), replies: [{ who: 'Builder', code: 'B', where: 'here', time: '15:00', text: 'Yes. The line that accepts the order uses the same reading of the clock.' }] };
      out = [rev, noor, ida];
    } else if (id === 48) {
      out = [
        { id: 'n4', who: 'Noor Bakr', src: 'pr', ref: '8761', at: 'Menu.css:212', time: '13:40', text: 'The menu still cuts off at 320 px when a dish name is long.', state: 'work', doing: 'The Builder is fixing it.', canSend: false, replies: [] },
        { id: 'n5', who: 'Noor Bakr', src: 'pr', ref: '8761', at: 'Checkout.css:88', time: '13:42', text: 'The Pay button is 40 px tall here, not 44.', state: 'work', doing: 'The Builder is fixing it.', canSend: false, replies: [] },
      ];
    } else if (t.ticket && this.TICKETS[t.ticket]) {
      out = this.TICKETS[t.ticket].comments.map((c, i) => ({ id: t.ticket + i, who: c.who, src: 'jira', ref: t.ticket, time: c.time, text: c.text, more: c.more, state: 'open', canSend: true, sendTo: 'Lead', replies: [] }));
    }
    return out.map((n) => this.noteNow(n));
  }
  ticketNotes(key) {
    const t = this.TICKETS[key];
    const own = ((this.state.posted || {})[key] || []).map((text, i) => ({ id: key + 'p' + i, who: 'You', code: 'Y', src: 'jira', ref: key, time: 'now', text, state: 'posted', own: true, canSend: false, replies: [] }));
    if (t.task && this.TASKS[t.task]) { const mine = this.notesOf(t.task).filter((n) => n.src === 'jira'); if (mine.length) return mine.concat(own); }
    return t.comments.map((c, i) => this.noteNow({ id: key + i, who: c.who, src: 'jira', ref: key, time: c.time, text: c.text, more: c.more, state: 'open', canSend: !!t.task, sendTo: 'Lead', replies: [] })).concat(own);
  }
  // What the person did to a comment in this session.
  noteNow(n) {
    const d = (this.state.cmt || {})[n.id];
    if (!d) return n;
    const replies = n.replies.concat((d.replies || []).map((text) => ({ who: 'You', code: 'Y', where: n.src === 'jira' ? 'in Jira' : 'on the pull request', time: 'now', text })));
    const x = Object.assign({}, n, { replies });
    if (d.sent) Object.assign(x, { state: 'work', canSend: false, doing: 'Sent to the team. The Lead gave it to the ' + (n.sendTo === 'Lead' ? 'Builder' : n.sendTo || 'Builder') + '.' + (d.note ? ' Your note: ' + d.note : '') });
    else if (d.replies && d.replies.length && n.state === 'open') Object.assign(x, { state: 'answered' });
    if (d.pending) Object.assign(x, { state: 'confirm', pending: d.pending, doing: '' });
    if (d.status) { x.thread = d.status; if (this.CLOSED.includes(d.status) && !d.pending) Object.assign(x, { state: 'closed', canSend: false }); }
    return x;
  }
  // A long comment shows its first paragraph and says what else it holds; opened, it is whole, as written.
  foldNote(more) {
    const n = (k) => more.filter((b) => b.k === k).length, parts = [];
    if (n('table')) parts.push(n('table') === 1 ? 'a table' : n('table') + ' tables');
    more.filter((b) => b.k === 'list').forEach((b) => parts.push(b.items.length + ' steps'));
    if (n('quote')) parts.push('a quote');
    if (n('code')) parts.push('code');
    more.filter((b) => b.k === 'files').forEach((b) => parts.push(b.files.length + ' files'));
    return 'and ' + parts.slice(0, -1).join(', ') + (parts.length > 1 ? ' and ' : '') + parts[parts.length - 1];
  }
  noteBlocks(n) {
    if (!n.more || !(this.state.openNotes || {})[n.id]) return [];
    const num = (t) => /^[\d.,]+( %)?$/.test(t);
    const kinds = { h: 'isH', p: 'isP', list: 'isList', table: 'isTable', quote: 'isQuote', code: 'isCode', files: 'isFiles' };
    return n.more.map((b) => Object.assign({ isH: false, isP: false, isList: false, isTable: false, isQuote: false, isCode: false, isFiles: false, t: b.t || '', by: b.by || '', parts: [], items: [], head: [], rows: [], lines: [], files: [], label: '' }, { [kinds[b.k]]: true },
      b.k === 'p' ? { parts: this.rich(b.t) } : {},
      b.k === 'list' ? { items: b.items.map((t, i) => ({ t, mark: (i + 1) + '.' })) } : {},
      b.k === 'table' ? { label: 'Table: ' + b.head.join(', '), head: b.head.map((t, i) => ({ t, al: i && num(b.rows[0][i]) ? 'right' : 'left' })), rows: b.rows.map((r) => ({ cells: r.map((t, i) => ({ t, al: i && num(t) ? 'right' : 'left', c: i ? 'var(--fg)' : 'var(--strong)' })) })) } : {},
      b.k === 'code' ? { lines: b.lines.map((l) => ({ toks: l.map(([t, c]) => ({ t, c: 'var(--' + (c || 'fg') + ')' })) })) } : {},
      b.k === 'files' ? { files: b.files.map(([name, size]) => ({ name, size, tip: 'Attached in Jira. Opens in a tab', open: () => this.toast(name + ' opens in a tab.') })) } : {}));
  }
  patchNote(id, patch) { const cm = Object.assign({}, this.state.cmt || {}); cm[id] = Object.assign({}, cm[id] || {}, patch); return cm; }
  // A pull request thread has its own status in Azure DevOps. It is shown and can be set here.
  THREADS = ['Active', 'Pending', 'Resolved', 'Won\u2019t Fix', 'Closed'];
  CLOSED = ['Resolved', 'Won\u2019t Fix', 'Closed'];
  fileKind(name) { const ext = (/\.(\w+)(?::\d+)?$/.exec(name || '') || [])[1]; return ({ cs: { kind: 'C#', tint: 'var(--ok)' }, http: { kind: 'API', tint: 'var(--info)' }, css: { kind: 'CSS', tint: 'var(--pr)' }, sql: { kind: 'SQL', tint: 'var(--warn)' }, json: { kind: '{ }', tint: 'var(--warn)' }, md: { kind: 'MD', tint: 'var(--muted)' } })[ext] || { kind: '', tint: 'var(--muted)' }; }
  askLeadAbout(text) { this.set({ leadAbout: text }); setTimeout(() => { const box = document.querySelector('aside[aria-label="Agents"] textarea'); if (box) box.focus({ preventScroll: true }); }, 30); }
  STATES = { closed: ['Resolved', 'var(--ok)'], theirs: ['Waits for the author', 'var(--muted)'], replied: ['Replied to you', 'var(--info)'], other: ['From another reviewer', 'var(--muted)'], open: ['New', 'var(--info)'], you: ['Waits for you', 'var(--warn)'], work: ['Being worked on', 'var(--info)'], answered: ['Answered', 'var(--muted)'], posted: ['Posted in Jira', 'var(--muted)'], confirm: ['Reply waits for you', 'var(--warn)'], done: ['Done', 'var(--ok)'] };
  vNotes(list, taskId) {
    const S = this.state, r = S.reply || {};
    const tOn = { on: 'true', bg: 'var(--tb-sel)', fg: 'var(--strong)' }, tOff = { on: 'false', bg: 'transparent', fg: 'var(--sec)' };
    return list.map((n) => {
      const st = this.STATES[n.state], open = r.id === n.id, team = open && r.mode === 'team';
      const thread = n.thread || (n.state === 'done' ? 'Resolved' : 'Active'), shut = this.CLOSED.includes(thread);
      const setThread = n.setThread ? (v, say) => { n.setThread(this.CLOSED.includes(v)); if (say) this.toast(say.replace(' on the pull request', ''), () => n.setThread(!this.CLOSED.includes(v))); } : (v, say) => { const was = ((S.cmt || {})[n.id] || {}).status; this.set({ cmt: this.patchNote(n.id, { status: v }), menu: null }); if (say) this.toast(say, () => this.set({ cmt: this.patchNote(n.id, { status: was }) })); };
      const draft = (S.cdrafts || {})[n.id] || '';
      const rv = n.src === 'review';
      const where = n.src === 'jira' ? 'in Jira' : rv ? 'to the Reviewer' : 'on the Pull Request';
      // Nothing reaches Jira or the pull request before the person has seen the final words here.
      const place = n.src === 'jira' ? 'Jira' : 'the pull request';
      const clear = { reply: null, cdrafts: Object.assign({}, S.cdrafts || {}, { [n.id]: '' }), drafted: Object.assign({}, S.drafted || {}, { [n.id]: false }) };
      const submit = (e) => {
        if (e && e.preventDefault) e.preventDefault();
        const text = draft.trim();
        if (team) { this.set(Object.assign({ cmt: this.patchNote(n.id, { sent: true, note: text, pending: { by: 'team', text: this.LEAD_DRAFTS[n.id] || 'Thanks. We are looking at it and will answer here.' } }) }, clear)); return; }
        if (!text) return;
        this.set(Object.assign({ cmt: this.patchNote(n.id, { pending: { by: 'you', text } }) }, clear));
      };
      const p = n.pending || null;
      const post = () => {
        const prev = ((S.cmt || {})[n.id] || {}).replies || [];
        this.set({ cmt: this.patchNote(n.id, { replies: prev.concat([p.text]), pending: null }) });
        this.toast('Posted ' + (n.src === 'jira' ? 'in Jira' : 'on the pull request') + ' as you.', () => this.set({ cmt: this.patchNote(n.id, { replies: prev, pending: p }) }));
      };
      const pend = p ? {
        face: this.who(p.by === 'team' ? 'L' : 'Y'), title: p.by === 'team' ? 'Drafted by the Lead' : 'Your reply', sub: 'not posted yet', text: p.text,
        check: p.by === 'team' ? 'The ' + (n.sendTo && n.sendTo !== 'Lead' ? n.sendTo : 'Builder') + ' has the work. This goes to ' + place + ' as you.' : (this.LEAD_CHECKS[n.id] || 'The Lead checked it against the work: nothing in it is wrong.').replace(/^!/, ''), isWarn: p.by !== 'team' && (this.LEAD_CHECKS[n.id] || '')[0] === '!', isFine: !(p.by !== 'team' && (this.LEAD_CHECKS[n.id] || '')[0] === '!'),
        postLabel: 'Post ' + where, post, postResolve: () => { const prev = ((S.cmt || {})[n.id] || {}).replies || []; this.set({ cmt: this.patchNote(n.id, { replies: prev.concat([p.text]), pending: null, status: 'Resolved' }) }); this.toast('Posted on the pull request as you, and the thread is resolved.', () => this.set({ cmt: this.patchNote(n.id, { replies: prev, pending: p, status: null }) })); }, change: () => this.set({ cmt: this.patchNote(n.id, { pending: null }), reply: { id: n.id, mode: 'src' }, cdrafts: Object.assign({}, S.cdrafts || {}, { [n.id]: p.text }) }), drop: () => this.set({ cmt: this.patchNote(n.id, { pending: null, sent: false }) }),
      } : { face: this.who('L') };
      const closed = n.state === 'done' || n.state === 'closed';
      const link = n.src === 'jira' ? 'Open in Jira' : 'Open in Azure DevOps';
      return {
        who: n.who, face: this.face(n.who, n.code, n.src), boxEdge: 'color-mix(in srgb, var(--' + (n.src === 'jira' ? 'info' : 'pr') + ') 34%, var(--line))', isJira: n.src === 'jira', isPr: n.src === 'pr', isReview: n.src === 'review',
        srcName: n.src === 'jira' ? 'Jira' : n.src === 'pr' ? 'Pull request' : 'Team review', hasThread: n.src !== 'jira', ref: n.ref, srcC: n.src === 'jira' ? 'var(--info)' : 'var(--pr)',
        refTip: n.src === 'jira' ? 'Written in Jira, on ' + n.ref : rv ? 'Written by the team\u2019s Reviewer, before the pull request went out' : 'Written on pull request ' + n.ref + ' in Azure DevOps',
        openRef: n.src === 'jira' ? () => this.openTicket(n.ref) : rv ? () => this.openChanges(0) : () => this.toast('Pull request ' + n.ref + ' opens in the Pull Requests window.'),
        hasAt: !!n.at, at: n.at || '', openAt: () => (taskId === 52 ? this.openChanges(n.at.indexOf('Should') > 0 ? 1 : 0) : this.toast(n.at + ' opens in Changes.')),
        hasTag: !!n.tag, tag: n.tag || '', tagC: n.tagC || 'var(--muted)', atType: this.fileKind(n.at), lead: this.who('L'),
        thread, threadC: shut ? 'var(--ok)' : 'var(--muted)', threadTip: rv ? 'The note is ' + thread.toLowerCase() : 'The thread\u2019s status on the pull request: ' + thread,
        canResolve: n.src !== 'jira' && !shut && !open && !p, canReopen: n.src !== 'jira' && shut && !open && (rv || !!((S.cmt || {})[n.id] || {}).status),
        resolve: () => setThread('Resolved', 'Resolved on the pull request.'), reopen: () => setThread('Active', 'Reopened on the pull request.'),
        askLead: () => this.askLeadAbout(n.who + (n.src === 'jira' ? ' in ' + n.ref : ' on pull request ' + n.ref) + ': ' + n.text),
        more: (e) => this.openMenu(e, 'More for this comment', rv ? [this.item('Open the Line in Changes', () => this.openChanges(0)), this.item('Copy Link', () => this.toast('The link to the note is copied.'))] : (n.src === 'pr' ? [{ head: true, label: 'Thread status' }].concat(this.THREADS.map((v) => this.item(v, () => setThread(v, v === thread ? '' : 'The thread is ' + v + ' on the pull request.'), { checked: v === thread })), [this.SEP, this.item('Like', () => this.toast('Liked on the pull request.'))]) : []).concat(n.own ? [this.item('Edit', () => this.toast('Your comment opens for editing. The change is posted when you save.')), this.item('Delete', () => this.toast('Deleted ' + (n.src === 'jira' ? 'in Jira.' : 'on the pull request.'), () => {}))] : [], [this.item('Copy Link', () => this.toast('The link to the comment is copied.')), this.item(link, () => this.toast((n.src === 'jira' ? n.ref : 'Pull request ' + n.ref) + ' opens in your browser, at this comment.'))])),
        time: n.time, state: n.state === 'closed' ? thread : st[0], stateC: st[1], stateDone: n.state === 'done' || n.state === 'answered' || n.state === 'posted', stateDot: !(n.state === 'done' || n.state === 'answered' || n.state === 'posted'),
        stNew: n.state === 'open' || n.state === 'replied', stYou: n.state === 'you' || n.state === 'confirm', stWork: n.state === 'work', stDone: n.state === 'done' || n.state === 'answered' || n.state === 'posted' || n.state === 'closed', openLabel: n.src === 'jira' ? 'Open in Jira' : 'Open in Azure DevOps',
        parts: this.rich(n.text),
        blocks: this.noteBlocks(n), hasFold: !!(n.more && n.more.length), foldOpen: (S.openNotes || {})[n.id] ? 'true' : 'false', foldLabel: (S.openNotes || {})[n.id] ? 'Show Less' : 'Show All', foldNote: (S.openNotes || {})[n.id] ? '' : this.foldNote(n.more || []),
        toggleFold: () => this.set({ openNotes: Object.assign({}, S.openNotes || {}, { [n.id]: !(S.openNotes || {})[n.id] }) }),
        replies: n.replies.map((x) => ({ who: x.who, face: this.face(x.who, x.code, n.src), where: x.where, time: x.time, parts: this.rich(x.text) })),
        hasDoing: !!n.doing, doing: (n.doing || '').replace(/`/g, ''), hasGo: !!n.go, goLabel: n.go ? n.go.label : '', go: n.go ? n.go.run : this.noop,
        answers: (n.answers || []).map((label, i) => ({ label, first: i === 0, rest: i > 0, pick: () => this.answer(taskId, label) })),
        showActs: !open && !closed && !p && (!n.own || n.replies.length > 0), hasPending: !!p && !open, pend, replyLabel: 'Reply ' + where, canSend: !!n.canSend,
        reply: rv ? () => this.askLine('OrderService.cs', 57) : () => this.set({ reply: { id: n.id, mode: 'src' } }), send: () => this.set({ reply: { id: n.id, mode: 'team' } }),
        composing: open, tsrc: team ? tOff : tOn, team: team ? tOn : tOff, toSrc: () => this.set({ reply: { id: n.id, mode: 'src' } }), toTeam: () => this.set({ reply: { id: n.id, mode: 'team' } }),
        draft, type: (e) => this.set({ cdrafts: Object.assign({}, S.cdrafts || {}, { [n.id]: e.target.value }) }),
        goesTo: team ? 'The team does the work and drafts the reply. You confirm it here' : 'The team checks it first. You confirm it here before it posts',
        placeholder: team ? 'A note for the team (optional)' : 'Reply to ' + n.who.split(' ')[0],
        sendLabel: team ? 'Send to the Team' : 'Reply', submit, cancel: () => this.set({ reply: null }),
      };
    });
  }
  needsOf(id) {
    const S = this.state, out = [];
    if (!id || !this.TASKS[id]) return out;
    if (this.needsYou(id)) { const ask = this.task(id).ask; out.push({ text: ask.q, sub: 'Blocks #' + id + ' until you answer', c: 'var(--warn)', pop: 'dialog', tip: 'Answer it here', run: (e) => this.openAsk(e, id) }); }
    this.notesOf(id).forEach((n) => {
      const at = n.src === 'jira' ? 'in Jira' : 'on the pull request';
      if (n.state === 'confirm') out.push({ text: 'Your reply to ' + n.who + ' waits for your OK', sub: 'Not posted ' + at + ' yet', c: 'var(--warn)', pop: 'false', tip: 'Open it in #' + id, run: () => this.openComments(id) });
      else if (n.state === 'open' && !(S.later || {})[n.id]) out.push({ text: n.who + ' asks ' + at, sub: 'Not blocking', c: 'var(--info)', pop: 'false', tip: n.text.replace(/`/g, ''), run: () => { this.openComments(id); this.set({ reply: { id: n.id, mode: 'src' } }); } });
    });
    return out;
  }
  openComments(id) { this.set({ at: 'task', task: id, tview: 'overview', filter: 'All', bottom: null, menu: null }); }
  mNote(n, taskId) { return Object.assign(this.vNotes([Object.assign({}, n, { answers: null, doing: n.doingTalk || n.doing })], taskId)[0], { isNote: true, waiting: n.state === 'you' || n.state === 'open' || n.state === 'confirm', nw: n.state === 'you' || n.state === 'confirm' ? 'true' : 'false' }); }
