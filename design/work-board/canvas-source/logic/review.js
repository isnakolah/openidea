  /* ---------- someone else's pull request, waiting for the person's review ---------- */
  // The review goes through the project's steps: intro, worktree, pre-review, comments, send.
  // The Reviewer drafts; nothing reaches Azure DevOps before the person sends it.
  REVIEW = {
    pr: '8790', title: 'Show allergens on the menu', author: 'Noor Bakr', ticket: 'CRT-752', ticketTitle: 'Guests cannot see allergens', branch: 'feature/CRT-752-menu-allergens', tree: 'pr-8790',
    goal: 'Each dish gets a list of allergens, and the menu shows it under the dish.',
    findings: [
      { id: 'f1', kind: 'Must fix', c: 'var(--bad)', at: 'MenuService.cs:41', text: 'A dish without allergens returns null here, and the menu page reads `.Length` on it. Return an empty list.' },
      { id: 'f2', kind: 'Suggestion', c: 'var(--info)', at: 'Dish.cs:18', text: 'The allergens are free text. The 14 allergens the label rules name would fit an enum, so that a typo cannot hide one.' },
      { id: 'f3', kind: 'Suggestion', c: 'var(--info)', at: 'MenuServiceShould.cs:77', text: 'No test covers a dish with no allergens. It is the case that fails above.' },
      { id: 'f4', kind: 'Question', c: 'var(--muted)', at: 'menu.http:12', text: 'Is the list in the order the kitchen entered it? The flow expects it sorted.' },
    ],
  };
  openReview = () => this.set({ at: 'review', menu: null, bottom: null, mention: false });
  reviewPicks() { const p = this.state.rpick || {}; return this.REVIEW.findings.filter((f) => (p[f.id] === undefined ? f.kind !== 'Question' : p[f.id])); }
  vReviewCard() {
    const R = this.REVIEW, sent = !!this.state.rsent, n = this.reviewPicks().length;
    return Object.assign(this.codeOf(0), this.prioOf('', 0), {
      hasJira: false, jg: this.glyph(0), jiraName: '', jiraOwner: '', jiraC: 'var(--muted)', jiraTip: '', uComment: false, uEdit: false, uMerge: false, updWho: '',
      key: 'PR-' + R.pr, title: R.title, ref: 'PR ' + R.pr, stage: 3,
      compact: false, clamp: '2', hasUpd: false, upd: '', updWhen: '', updTip: '', askTip: '', p1: '0%', p2: '0%', showWhen: true,
      full: true, lineH: '30px', count: '', countTip: '',
      hasNotes: false, notes: '', notesC: 'var(--muted)', notesTip: '', openNotes: this.noop,
      bg: 'transparent', rule: 'dashed', edge: 'var(--edge)', dim: 1,
      askKind: '', askOpen: () => {}, hasAsk: false, hasActs: !sent, wait: '12 min', hasFoot: sent, ask: '', answers: sent ? [] : [{ label: 'Review', pick: (e) => { e.stopPropagation(); this.openReview(); } }],
      menu: (e) => this.openMenu(e, 'More actions for pull request ' + R.pr, [this.item('Open', this.openReview, { key: '\u21b5' }), this.item('Open in Azure DevOps', () => this.toast('Pull request ' + R.pr + ' opens in your browser.')), this.SEP, this.item('Copy Name', () => this.toast('Copied.'))]), plainMenu: true,
      hasLine: true, line: sent ? 'You sent ' + n + ' comments. ' + R.author + ' has them' : R.author + ' asks for your review. ' + R.findings.length + ' comments are drafted', lineC: 'var(--sec)',
      hasSegs: false, segs: [], people: [],
      refTip: 'A pull request', hasTicket: false, hasTag: sent, tag: 'Reviewed', tagC: 'var(--muted)',
      when: '12 min', open: this.openReview,
    });
  }
  reviewTalk() {
    const R = this.REVIEW, S = this.state, out = [];
    out.push(this.mEvent(R.author + ' asked for your review of pull request `' + R.pr + '`.'));
    out.push(this.mSay('R', '15:03', 'In short: each dish gets an `allergens` list and the menu shows it. 6 files, all in the menu module. It belongs to `' + R.ticket + '`.'));
    out.push(this.mEvent('Worktree `' + R.tree + '` made on `' + R.branch + '`. This tab works in it.'));
    out.push(this.mSay('R', '15:09', 'Pre-review done: 1 must fix, 2 suggestions and 1 question. I drafted a comment for each. Pick the ones to send, and change any of them first.'));
    if (S.rsent) out.push(this.mYou('Sent ' + this.reviewPicks().length + ' comments and voted ' + (S.rvote || 'Approve with Suggestions') + '.', R.author + ' was told in Azure DevOps', false, 'now'), this.mEvent('Worktree `' + R.tree + '` is kept until the pull request is merged.'));
    return out;
  }
  // Everything written on the pull request, by anyone: what the person sent, the answers, and the other reviewers.
  reviewThreads() {
    const S = this.state, R = this.REVIEW, out = [];
    if (S.rsent) this.reviewPicks().forEach((f, i) => out.push({ id: 'rv' + f.id, who: 'You', code: 'Y', src: 'pr', ref: R.pr, at: f.at, time: '15:14', tag: f.kind, tagC: f.c, text: (S.redit || {})[f.id] || f.text, own: true, canSend: false, state: i ? 'theirs' : 'replied',
      replies: i ? [] : [{ who: R.author, where: 'on the pull request', time: '15:21', text: 'Good catch. It returns an empty list in the next push.' }] }));
    (S.rposted || []).forEach((text, i) => out.push({ id: 'rvp' + i, who: 'You', code: 'Y', src: 'pr', ref: R.pr, time: 'now', text, own: true, canSend: false, state: 'theirs', replies: [] }));
    out.push({ id: 'rv0', who: 'Ida Holm', src: 'pr', ref: R.pr, time: '14:40', text: 'Approved from my side. The allergen names will need translating later, not in this pull request.', state: 'other', canSend: false, replies: [] });
    return out.map((n) => this.noteNow(n));
  }
  vReview() {
    const S = this.state, R = this.REVIEW, sent = !!S.rsent, picks = this.reviewPicks(), vote = S.rvote || 'Approve with Suggestions';
    const VOTES = ['Approve', 'Approve with Suggestions', 'Wait for the Author', 'Reject'];
    const mustOpen = picks.some((f) => f.kind === 'Must fix');
    const threads = this.reviewThreads(), mineOpen = threads.filter((n) => n.own && !this.CLOSED.includes(n.thread || 'Active')).length;
    const VOTE = { 'Approve': ['Approved', 'ok', 'vOk'], 'Approve with Suggestions': ['Approved with suggestions', 'ok', 'vOk'], 'Wait for the Author': ['Waiting for the author', 'warn', 'vWait'], 'Reject': ['Rejected', 'bad', 'vBad'], '': ['No vote yet', 'muted', 'vNone'] };
    const rev = (face, name, v, req) => { const x = VOTE[v]; return Object.assign({ face, name, vote: x[0], c: 'var(--' + x[1] + ')', req, tip: name + ': ' + x[0] + (req ? ', ' + req.toLowerCase() : ''), vOk: false, vWait: false, vBad: false, vNone: false }, { [x[2]]: true }); };
    const approved = 1 + (sent && /^Approve/.test(vote) ? 1 : 0), ready = approved >= 2 && mineOpen === 0;
    return { isReview: S.at === 'review', rv: {
      pr: 'PR ' + R.pr, title: R.title, goal: R.goal, step: sent ? 'Sent' : 'Comments drafted', stepC: sent ? 'var(--ok)' : 'var(--pr)', tree: R.tree,
      treeTip: 'This tab works in the pull request\u2019s worktree, orders.worktrees/' + R.tree + ', on ' + R.branch,
      menu: (e) => this.openMenu(e, 'More about this pull request', [this.item('Open in Azure DevOps', () => this.toast('Pull request ' + R.pr + ' opens in your browser.')), this.item('Run the Pre-review Again', () => this.toast('The Reviewer reads the pull request again.')), this.SEP, this.item('Stop Reviewing', () => { this.toWork(); this.toast('You are no longer a reviewer of pull request ' + R.pr + '.', () => {}); })]),
      ticket: R.ticket, ticketTitle: R.ticketTitle, ticketMeta: 'Story, Review', openTicket: () => this.toast(R.ticket + ' opens here, as any ticket does.'),
      count: sent ? picks.length + ' sent' + (picks.length < R.findings.length ? ', ' + (R.findings.length - picks.length) + ' kept back' : '') : R.findings.length + ' drafted, ' + picks.length + ' to send',
      threads: this.vNotes(threads, null), threadCount: threads.length === 1 ? '1 comment' : threads.length + ' comments' + (mineOpen ? ', ' + mineOpen + ' of yours open' : ''),
      findings: R.findings.filter((f) => !sent || picks.indexOf(f) < 0).map((f, i) => {
        const on = picks.indexOf(f) >= 0, text = (S.redit || {})[f.id] || f.text;
        return { kind: f.kind, c: f.c, at: f.at, type: this.fileKind(f.at), parts: this.rich(text), top: i ? '1px solid var(--line)' : '0', on: on ? 'true' : 'false', isOn: on, isOff: !on, dim: on ? 1 : 0.55,
          canPick: !sent, wasSent: sent && on, skipped: sent && !on, tip: on ? 'Do not send this one' : 'Send this one',
          toggle: () => this.set({ rpick: Object.assign({}, S.rpick || {}, { [f.id]: !on }) }),
          openAt: () => this.toast(f.at + ' opens in the diff viewer, in the pull request\u2019s worktree.'),
          change: () => this.toast('The comment opens for editing in place.') };
      }),
      canSend: !sent, sent, sentNote: 'Sent to Azure DevOps at 15:14. You voted ' + vote + '.', vote, voteC: mustOpen && vote === 'Approve' ? 'var(--warn)' : 'var(--fg)',
      voteMenu: (e) => this.openMenu(e, 'Your vote', VOTES.map((v) => this.item(v, () => this.set({ rvote: v }), { checked: v === vote }))),
      sendLabel: 'Send ' + picks.length + (picks.length === 1 ? ' Comment' : ' Comments'), hint: mustOpen && vote === 'Approve' ? 'A must fix is among them. Approve anyway?' : 'Posts to pull request ' + R.pr + ' in Azure DevOps, as you',
      send: () => { this.set({ rsent: true }); this.toast('Sent to pull request ' + R.pr + '.', () => this.set({ rsent: false })); },
      props: {
        author: this.face(R.author, '', 'pr'), authorName: R.author,
        reviewers: [rev(this.who('Y'), 'You', sent ? vote : '', 'Required'), rev(this.face('Ida Holm', '', 'pr'), 'Ida Holm', 'Approve', 'Required'), rev(this.face('Omar Reyes', '', 'pr'), 'Omar Reyes', 'Wait for the Author', '')],
        approvals: approved + ' of 2', pips: [0, 1].map((i) => ({ c: i < approved ? 'var(--ok)' : 'var(--track)' })),
        ready, notReady: !ready, merge: ready ? 'Ready' : approved < 2 ? '1 approval missing' : mineOpen + (mineOpen === 1 ? ' comment open' : ' comments open'), mergeC: ready ? 'var(--ok)' : 'var(--warn)',
        policies: [['Build', 'Validation passed, 14:52', true], ['Work item', R.ticket + ' linked', true], ['Approvals', approved + ' of 2', approved >= 2], ['Comments', mineOpen ? mineOpen + ' to resolve' : 'None open', mineOpen === 0]].map(([name, note, ok]) => ({ name, note, ok, open: !ok, c: ok ? 'var(--ok)' : 'var(--warn)' })),
        branch: R.branch, files: '6 files, +142 \u221218', openFiles: () => this.toast('The pull request\u2019s changes open in the diff viewer, grouped by layer.'),
      },
    } };
  }
