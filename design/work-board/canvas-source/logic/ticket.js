  /* ---------- a Jira ticket ---------- */
  vTicket() {
    const S = this.state, key = S.ticket, t = this.TICKETS[key], off = S.trouble === 'jira';
    const linked = !!t.task, task = linked ? this.task(t.task) : null;
    const done = linked && task.stage === 4;
    const head = linked ? 'The team works on it as #' + t.task : t.mine ? 'Yours in Jira, not started' : t.owner + ' works on it. You follow it';
    const sub = linked ? (task.ask && !S.answers[t.task] ? 'It waits for you: ' + task.ask.q : this.STAGES[task.stage] + '. ' + (task.line || '')) + (linked && !this.TASKS[t.task].hero ? '' : '')
      : t.mine ? 'The team leaves it alone until you hand it over. Its ' + t.criteria.length + ' criteria become the task\u2019s checks.' : 'The team does not touch it. New comments show here and on its card.';
    const checks = linked ? this.checksOf(t.task) : [];
    const notes = this.ticketNotes(key);
    const bk = 'box:' + key, bdraft = (S.cdrafts || {})[bk] || '', byLead = !!(S.drafted || {})[bk] && !!bdraft;
    const post = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      const text = bdraft.trim(); if (!text) return;
      if (/@lead\b/i.test(text)) return this.leadDraft(bk);
      const prev = (S.posted || {})[key] || [];
      this.set({ posted: Object.assign({}, S.posted || {}, { [key]: prev.concat([text]) }), cdrafts: Object.assign({}, S.cdrafts || {}, { [bk]: '' }), drafted: Object.assign({}, S.drafted || {}, { [bk]: false }) });
      this.toast('Posted in Jira as you.', () => this.set({ posted: Object.assign({}, this.state.posted || {}, { [key]: prev }) }));
    };
    const needs = linked ? this.needsOf(t.task) : [];
    return { isTicket: S.at === 'ticket', tk: {
      hasNeeds: needs.length > 0, needs, nNeeds: String(needs.length),
      key, title: t.title, status: t.status, read: off ? 'as read at 14:40' : 'read ' + (t.updated === '5 min ago' ? 'just now' : '1 min ago'),
      head, sub, edge: linked && task.ask && !S.answers[t.task] ? 'var(--warn-edge)' : 'var(--line)',
      canHand: t.mine && !linked, hand: () => this.hand(), hasTask: linked, taskLabel: linked ? 'Open #' + t.task : '', openTask: () => this.openTask(t.task),
      follows: !t.mine, unfollow: () => { this.set({ at: 'work' }); this.toast('You no longer follow ' + key + '.', () => {}); },
      openJira: () => this.toast(key + ' opens in your browser.'),
      menu: (e) => this.openMenu(e, 'More about this ticket', [this.item('Open in Jira', () => this.toast(key + ' opens in your browser.')), this.item('Copy Key', () => this.toast('Copied ' + key + '.')), this.item('Copy Name', () => this.toast('Copied.')), this.SEP, this.item('Read Again from Jira', () => this.toast(off ? "Jira can't be read right now." : 'Read again. Nothing changed.'))]),
      canComment: !off, box: { draft: bdraft, type: (e) => this.set({ cdrafts: Object.assign({}, S.cdrafts || {}, { [bk]: e.target.value }) }), key: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) post(e); },
        placeholder: 'Comment in Jira, or write @Lead and what to say', h: byLead ? '70px' : '52px', hint: byLead ? 'Drafted by the Lead. Change it, then post' : 'Posts to ' + key + ' as you', label: 'Comment in Jira', draftIt: () => this.leadDraft(bk), submit: post },
      body: t.body.map((x) => ({ t: x })),
      notes: this.vNotes(notes, t.task || 0), noNotes: notes.length === 0, notesNote: notes.length ? 'from Jira' + (linked ? '. Pull request comments are in #' + t.task : '') : '',
      critNote: linked ? 'checked by #' + t.task : t.mine ? 'become the task\u2019s checks' : '',
      criteria: t.criteria.map((x, i) => { const ok = linked && checks[i] && checks[i].state === 'ok'; return { t: x, done: ok, open: !ok, c: ok ? 'var(--ok)' : 'var(--faint)' }; }),
      touches: t.touches.map((e) => ({ m: e.m, mc: this.METHOD[e.m], path: e.path, note: e.note, c: e.c === 'var(--bad)' ? 'var(--bad)' : 'var(--muted)', go: () => this.toast('Endpoints opens on ' + e.m + ' ' + e.path + '.') })),
      files: t.files.map((name) => ({ name, go: () => (name === 'OrderService.cs' ? this.set({ at: 'file', openFile: 0, bottom: null }) : this.toast(name + ' opens in the editor.')) })),
      facts: [
        { k: 'Status', v: t.status, isStatus: true, g: this.glyph({ 'To Do': 0, 'In Progress': 1, Review: 3, Testing: 4, Done: 4 }[t.status] || 0) },
        { k: 'Type', v: t.type, isBug: t.type === 'Bug', isStory: t.type === 'Story', isTask: t.type === 'Task', c: t.type === 'Bug' ? 'var(--bad)' : t.type === 'Story' ? 'var(--ok)' : 'var(--info)' },
        { k: 'Priority', v: t.priority, isUp: t.priority === 'High', isMid: t.priority === 'Medium', isDown: t.priority === 'Low', c: t.priority === 'High' ? 'var(--warn)' : t.priority === 'Low' ? 'var(--info)' : 'var(--muted)' },
        { k: 'Assignee', v: t.assignee, isFace: true, face: t.assignee === 'You' ? this.who('Y') : this.face(t.assignee, '', 'jira') },
        { k: 'Reporter', v: t.reporter, isFace: true, face: t.reporter === 'You' ? this.who('Y') : this.face(t.reporter, '', 'jira') },
        { k: 'Sprint', v: t.sprint, isSprint: true, c: 'var(--muted)' },
        { k: 'Updated', v: t.updated, isClock: true, c: 'var(--muted)' },
      ],
      hasLinks: t.links.length > 0, links: t.links.map((l) => { const k = l.v.split(' ')[0]; return { k: l.k, v: l.v, go: () => this.openTicket(k) }; }),
    } };
  }
