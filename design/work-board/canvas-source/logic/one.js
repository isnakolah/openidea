  /* ---------- one page for a task and its Jira ticket ---------- */
  // The whole ticket as Jira holds it: headings, paragraphs, lists, tables, code and files.
  DOCS = {
    'CRT-733': [
      ['p', 'Trattoria Nove closes at 22:00. Last Friday three orders came in after that and were accepted. The kitchen had gone home, and the guests waited for food that never came.'],
      ['h', 'What happens today'],
      ['p', 'The order page reads the opening hours **when it loads**, not when the guest pays. A page opened at 21:55 still takes an order at 22:20, and `POST /orders` answers `201 Created`.'],
      ['table', { id: 'late', cap: 'Orders after closing, last four weeks', head: ['Shop', 'Closes', 'Late orders', 'Refunded', 'Calls to support', 'What the guest saw'], al: ['l', 'r', 'r', 'r', 'r', 'l'], rows: [
        ['Trattoria Nove', '22:00', '3', '3', '4', 'Order accepted, then a refund email the next morning'],
        ['Bar Lumen', '01:00', '5', '2', '6', 'Order accepted. Three guests came to a closed door'],
        ['Casa Verde', '21:30', '1', '1', '1', 'Order accepted, the shop called the guest back'],
        ['Kitchen 14, lunch only', '15:00', '2', '2', '2', 'Order accepted, refunded the same day'],
      ] }],
      ['h', 'What we want'],
      ['ul', ['The order is checked against the opening hours at the moment it is placed.', 'A refused order is not charged.', 'The guest is told that the shop is closed, in the app and in the answer of `POST /orders`.']],
      ['h', 'Out of scope'],
      ['ul', ['Orders placed ahead for the next day.', 'Changing how a shop sets its opening hours.']],
      ['h', 'How to see it'],
      ['ol', ['Set the opening hours of a test shop to close in two minutes.', 'Open its order page and wait until it has closed.', 'Place the order. It is accepted today.']],
      ['code', [[['POST', 't-code'], [' /orders', 'fg']], [['201', 'ok'], [' Created', 'sec'], ['   expected ', 'muted'], ['409', 'warn'], [' Conflict', 'sec']]]],
      ['files', [['friday-orders.csv', '6 KB'], ['closed-door.png', '212 KB']]],
    ],
    'CRT-820': [
      ['p', 'Guests sometimes order twice by mistake, or the plans change. Today they have to call the shop.'],
      ['p', 'Let a guest cancel an order from the order page **until the kitchen starts cooking**. After that the shop decides.'],
      ['h', 'What a guest can do today'],
      ['table', { id: 'cancel', cap: 'Cancelling an order today', head: ['Order', 'Guest can cancel', 'Refund', 'Calls a week'], al: ['l', 'l', 'l', 'r'], rows: [['Placed, not accepted', 'In the app', 'Full', '2'], ['Accepted, nothing cooked', 'By phone only', 'Full', '6'], ['Partly cooked', 'By phone only', 'The shop decides', '3'], ['Ready or on its way', 'No', 'None', '1']] }],
      ['h', 'Out of scope'],
      ['ul', ['Changing an order instead of cancelling it.', 'Refunds for orders that were delivered.']],
    ],
  };
  // What happened to task CRT-733 and its ticket, oldest first. `p` is how far the task must be for the line to exist.
  // What comes back in the chat of a task. The words are samples; which one depends on what was attached.
  oAnswer(e) {
    const q = e.quote ? e.quote.id : '';
    if (q === 'n1') return { text: 'Yes, and without changing the API: the refusal text itself can say when the shop opens again. @Builder takes it, about 10 minutes, and the three checks run again. I drafted the answer to Ida Holm.', chips: [{ t: 'OrderService.cs', n: 'planned', go: 'diff' }],
      draft: { re: 'n1', who: 'Ida Holm', text: 'Yes. From the next version the refusal says when the shop opens again, for example: Closed. Opens tomorrow at 11:00.' } };
    if (q === 'n2') return { text: 'Bar Lumen closes at 02:00, so it is the case to add. @Tester puts it in the flow as step 7, and I answer on the pull request when it passes.', chips: [{ t: 'Flow place-an-order', n: 'step 7 added', go: 'flow' }] };
    if (e.by && e.by !== 'L') return { text: 'On it. I report here when it is done.' };
    return { text: 'Noted. I pass it to the Builder and report here when it is done.' };
  }
  HERO_ACT = [
    { k: 'h', w: '', i: 'ticket', t: '**Ida Holm** created the ticket', day: 'Friday 12 Dec', time: '09:14', p: 0, src: 'jira' },
    { k: 'm', id: 'j0', who: 'Noor Bakr', src: 'jira', day: 'Friday 12 Dec', time: '11:40', p: 0, state: 'done', stateText: 'Read by the Lead',
      text: 'What support saw on Friday night, so the fix covers all of it.', more: [
        ['h', 'The three orders'],
        ['table', { id: 'fri', head: ['Placed', 'Shop closed', 'Guest', 'Paid', 'What happened'], al: ['r', 'r', 'l', 'r', 'l'], rows: [['22:07', '22:00', 'Table app', '\u20ac38.50', 'Refunded on Saturday morning'], ['22:19', '22:00', 'Phone', '\u20ac21.00', 'Guest came to collect, door closed'], ['22:41', '22:00', 'Phone', '\u20ac64.20', 'Refunded after a call to support']] }],
        ['h', 'What I would check'],
        ['ol', ['An order at exactly 22:00. Is that still open, or closed?', 'A shop that closes after midnight, like Bar Lumen.', 'A page that was opened before closing and paid after.']],
        ['p', '**Not checked by us:** whether the card is charged before the refusal.'],
      ] },
    { k: 'h', w: '', i: 'up', t: 'Priority **Medium** \u2192 **High**, by Noor Bakr', day: 'Friday 12 Dec', time: '11:42', p: 0, src: 'jira' },
    { k: 'h', w: '', i: 'person', t: 'Assigned to **you**, by Ida Holm', day: 'Monday', time: '08:50', p: 0, src: 'jira' },
    { k: 'h', w: 'Lead', i: 'link', t: 'Linked by itself: the plan names **CRT-733**', day: 'Today', time: '14:04', p: 0 },
    { k: 'm', id: 'l0', by: 'L', day: 'Today', time: '14:05', p: 0, text: 'Plan: check the hours when the order is placed, in `OrderService.cs`. The ticket\u2019s two criteria become checks, and I added one: a refused order is not charged.' },
    { k: 'h', w: 'Lead', i: 'status', st: 1, t: 'Status **Planned** \u2192 **Building**', day: 'Today', time: '14:06', p: 1 },
    { k: 'h', w: 'Lead', i: 'branch', t: 'Worktree **CRT-733** created on `fix/CRT-733-refuse-late-orders`', day: 'Today', time: '14:06', p: 1 },
    { k: 'h', w: 'You', i: 'ticket', t: 'Jira **To Do** \u2192 **In Progress**, from here', day: 'Today', time: '14:06', p: 1, src: 'jira' },
    { k: 'm', id: 'b0', by: 'B', day: 'Today', time: '14:31', p: 2, text: 'Added the check where the order is placed. A closed shop now answers `409` with the reason `shop_closed`.', chips: [{ t: 'OrderService.cs', n: '+26 \u22121', go: 'diff' }] },
    { k: 'h', w: 'Builder', i: 'status', st: 2, t: 'Status **Building** \u2192 **Testing**', day: 'Today', time: '14:32', p: 2 },
    { k: 'm', id: 't0', by: 'T', day: 'Today', time: '14:36', p: 2, bad: true, text: 'Step 4 got `201`, expected `409`: an order at exactly 22:00 is still accepted. Sent back to @Builder.', chips: [{ t: 'Flow place-an-order', n: 'step 4 failed', bad: true, go: 'flow' }] },
    { k: 'h', w: 'Tester', i: 'back', t: 'Sent back to the Builder, once', day: 'Today', time: '14:36', p: 2 },
    { k: 'm', id: 'b1', by: 'B', day: 'Today', time: '14:44', p: 3, text: 'Changed `>` to `>=` in `IsOpenAt`. Closing time itself now counts as closed.', chips: [{ t: 'OrderService.cs', n: '+1 \u22121', go: 'diff' }] },
    { k: 'm', id: 't1', by: 'T', day: 'Today', time: '14:51', p: 3, text: 'All three checks pass.', chips: [{ t: 'Flow place-an-order', n: '6 of 6 steps', go: 'flow' }, { t: 'Tests', n: '14 of 14', go: 'checks' }] },
    { k: 'h', w: 'Lead', i: 'pr', t: 'Pull request **8768** opened', day: 'Today', time: '14:52', p: 3 },
    { k: 'h', w: 'Lead', i: 'status', st: 3, t: 'Status **Testing** \u2192 **In review**', day: 'Today', time: '14:52', p: 3 },
    { k: 'm', id: 'r0', by: 'R', day: 'Today', time: '14:58', p: 3, text: 'Simple, and nothing extra. One question on a line, not blocking.', at: 'OrderService.cs:57', state: 'done', stateText: 'Answered',
      replies: [{ by: 'R', time: '14:58', text: 'Is the `now` variable needed? Nothing else here goes beyond the task.' }, { by: 'B', time: '15:00', text: 'Yes. The line that accepts the order uses the same reading of the clock.' }] },
    { k: 'm', id: 'n2', who: 'Noor Bakr', src: 'pr', day: 'Today', time: '15:00', p: 3, x: 3, state: 'new', stateText: 'New', at: 'OrderServiceShould.cs:101', text: 'Please add a case for a shop that closes after midnight.' },
    { k: 'm', id: 'n1', who: 'Ida Holm', src: 'jira', day: 'Today', time: '15:02', p: 3, state: 'you', stateText: 'Waits for you', text: 'Can the message tell guests when the shop opens again?' },
    { k: 'ask', id: 'ask', by: 'L', day: 'Today', time: '15:03', p: 3, x: 3, text: '@You add `opensAt` to the refusal? Ida asks for the next opening time. It adds a field to `POST /orders`, and changes to the API are yours to decide.' },
    { k: 'h', w: '', i: 'you', t: 'You answered **Add It**', day: 'Today', time: '15:10', p: 4 },
    { k: 'm', id: 'b2', by: 'B', day: 'Today', time: '15:16', p: 4, text: 'Added `opensAt` to the refusal, with the shop\u2019s next opening time.', chips: [{ t: 'OrderService.cs', n: '+9 \u22120', go: 'diff' }] },
    { k: 'm', id: 'n3', who: 'Noor Bakr', src: 'pr', day: 'Today', time: '15:24', p: 4, state: 'done', stateText: 'Resolved', text: 'Approved. Thanks for the midnight case.' },
    { k: 'h', w: 'Noor Bakr', i: 'merge', t: 'Pull request **8768** merged into `main`', day: 'Today', time: '15:31', p: 4 },
    { k: 'h', w: 'Lead', i: 'status', st: 4, t: 'Status **In review** \u2192 **Done**, version 8', day: 'Today', time: '15:31', p: 4 },
    { k: 'h', w: 'You', i: 'ticket', t: 'Jira **In Progress** \u2192 **Testing**, from here', day: 'Today', time: '15:33', p: 4, src: 'jira' },
  ];
  PEOPLE = 'Ida Holm|Noor Bakr|Sam Okoro';
  // Reading text: **bold**, @people, #tasks, ticket keys and `code` in one sentence.
  rd(text) {
    const out = [], re = new RegExp('(\\*\\*[^*]+\\*\\*|@(?:Lead|Builder|Tester|Reviewer|Designer|You|' + this.PEOPLE + ')\\b|#\\d+|CRT-\\d+|`[^`]+`)', 'g');
    const plain = (t, o) => out.push(Object.assign({ isText: true, isLink: false, t, c: 'inherit', w: 'inherit', f: 'inherit', s: 'inherit', bg: 'transparent', pad: '0' }, o || {}));
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) plain(text.slice(last, m.index));
      const t = m[0];
      if (t[0] === '*') plain(t.slice(2, -2), { c: 'var(--strong)', w: 600 });
      else if (t[0] === '@') plain(t, { c: 'var(--link)', w: 600 });
      else if (t[0] === '#') { const id = +t.slice(1); out.push({ isLink: true, isText: false, t: this.TASKS[id] ? this.ref(id) : t, w: 'inherit', go: () => this.openTask(id) }); }
      else if (t[0] === 'C') out.push({ isLink: true, isText: false, t, w: 'inherit', go: () => this.openTicket(t) });
      else plain(t.slice(1, -1), { f: "'JetBrains Mono', ui-monospace, Menlo, monospace", s: '12px', bg: 'var(--code-bg)', pad: '1px 4px' });
      last = m.index + t.length;
    }
    if (last < text.length) plain(text.slice(last));
    return out;
  }
  // A column edge is dragged, or moved with the arrow keys. The first move pins every column at the width it has.
  colsOf(row) { return Array.prototype.map.call(row.children, (c) => c.offsetWidth); }
  setCol(key, widths, i, w) { const all = widths.slice(); all[i] = Math.max(56, Math.round(w)); this.set({ colw: Object.assign({}, this.state.colw || {}, { [key]: all }) }); }
  grabCol(key, i) {
    return (e) => {
      e.preventDefault();
      const row = e.currentTarget.closest('tr'), widths = (this.state.colw || {})[key] || this.colsOf(row), x0 = e.clientX, w0 = widths[i];
      const move = (ev) => this.setCol(key, widths, i, w0 + ev.clientX - x0);
      const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
      window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
    };
  }
  keyCol(key, i) {
    return (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault(); e.stopPropagation();
      const widths = (this.state.colw || {})[key] || this.colsOf(e.currentTarget.closest('tr'));
      this.setCol(key, widths, i, widths[i] + (e.key === 'ArrowRight' ? 16 : -16));
    };
  }
  vTable(t, key, wide) {
    const widths = (this.state.colw || {})[key], n = t.head.length;
    return {
      id: t.id, cap: t.cap || '', hasCap: !!t.cap, label: t.cap || 'Table', size: t.rows.length + ' rows',
      layout: widths ? 'fixed' : 'auto', tw: widths ? widths.reduce((a, b) => a + b, 0) + 'px' : '100%', resized: !!widths, minw: widths ? '0' : '100%',
      reset: () => { const c = Object.assign({}, this.state.colw || {}); delete c[key]; this.set({ colw: c }); },
      expand: () => this.set({ tbl: { id: t.id } }),
      head: t.head.map((h, i) => ({ t: h, al: t.al && t.al[i] === 'r' ? 'right' : 'left', w: widths ? widths[i] + 'px' : 'auto', last: i === n - 1, grab: this.grabCol(key, i), key: this.keyCol(key, i), label: 'Width of ' + h, pin: i === 0 && !wide ? 'sticky' : 'relative' })),
      rows: t.rows.map((r) => ({ cells: r.map((c, i) => ({ parts: this.rd(c), al: t.al && t.al[i] === 'r' ? 'right' : 'left', num: t.al && t.al[i] === 'r' ? 'tabular-nums' : 'normal', c: i === 0 ? 'var(--strong)' : 'var(--fg)', w: 400, nw: i === 0 || (t.al && t.al[i] === 'r') ? 'nowrap' : 'normal', mw: widths || i === 0 || (t.al && t.al[i] === 'r') || String(c).length < 24 ? '0' : '168px', pin: i === 0 && !wide ? 'sticky' : 'static' })) })),
    };
  }
  rdBlocks(list, scope) {
    this._tables = this._tables || {};
    let prev = '';
    return list.map((b, n) => {
      const k = b[0], mt = n === 0 ? '0' : k === 'h' ? '16px' : prev === 'h' ? '4px' : '8px';
      prev = k;
      const base = { isH: false, isP: false, isList: false, isTable: false, isQuote: false, isCode: false, isFiles: false, mt };
      if (k === 'h') return Object.assign(base, { isH: true, t: b[1] });
      if (k === 'p') return Object.assign(base, { isP: true, parts: this.rd(b[1]) });
      if (k === 'ul' || k === 'ol') return Object.assign(base, { isList: true, items: b[1].map((t, i) => ({ mark: k === 'ol' ? i + 1 + '.' : '\u2022', parts: this.rd(t) })) });
      if (k === 'table') { const id = scope + ':' + b[1].id; this._tables[id] = b[1]; return Object.assign(base, { isTable: true, tb: this.vTable(Object.assign({}, b[1], { id }), id, false) }); }
      if (k === 'quote') return Object.assign(base, { isQuote: true, parts: this.rd(b[1]), by: b[2] || '' });
      if (k === 'code') return Object.assign(base, { isCode: true, lines: b[1].map((l) => ({ toks: l.map(([t, c]) => ({ t, c: 'var(--' + c + ')' })) })) });
      return Object.assign(base, { isFiles: true, files: b[1].map(([name, size]) => ({ name, size, open: () => this.toast(name + ' opens in the editor.'), tip: 'Attached in Jira. Opens here' })) });
    });
  }
  oFoldNote(more) {
    const n = (k) => more.filter((b) => b[0] === k).length, out = [];
    if (n('table')) out.push(n('table') === 1 ? 'a table' : n('table') + ' tables');
    const steps = more.filter((b) => b[0] === 'ol').reduce((a, b) => a + b[1].length, 0);
    if (steps) out.push(steps + ' steps');
    if (n('code')) out.push('code');
    if (n('files')) out.push('files');
    return out.length ? 'and ' + out.join(', ') : 'and more text';
  }
  vOne() {
    const S = this.state, onTicket = S.at === 'ticket', key = onTicket ? S.ticket : null;
    const tk0 = onTicket ? this.TICKETS[key] : null;
    const id = onTicket ? (tk0 && tk0.task) || 0 : S.task, t = id ? this.task(id) : null, hero = !!(t && t.hero), pos = S.pos;
    const tkey = onTicket ? key : t && t.ticket, tk = tkey ? this.TICKETS[tkey] : null;
    const off = { isOne: false, o: { ovw: [], blocks: [], crit: [], filters: [], items: [], work: [], facts: [], links: [], hist: [], needs: [], tb: { head: [], rows: [] } } };
    if (S.at !== 'task' && !onTicket) return off;
    if (S.at === 'task' && S.tview !== 'overview') return off;
    const ask = id && this.needsYou(id) ? t.ask : null;
    const checks = id ? this.checksOf(id) : [], passed = checks.filter((c) => c.state === 'ok').length, failed = checks.filter((c) => c.state === 'bad').length;

    // The overview: what it is for, what the team did, what is still open. Written by the Lead, and it says when.
    const toAsk = () => { this.set({ oFilter: 'All', oOldest: false }); const el = document.getElementById('act'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); };
    const O = (st, text, goLabel, go) => ({ raw: text, isOk: st === 'ok', isBad: st === 'bad', isNone: st === 'none', isYou: st === 'you', isNow: false, parts: this.rd(text), hasGo: !!go, goLabel: goLabel || '', go: go || this.noop, mv: st });
    let ovw = [], ovwWhen = '';
    if (hero) {
      ovwWhen = ['14:05', '14:20', '14:36', '15:03', '15:33'][pos];
      if (pos === 0) ovw = [O('none', 'Nothing built yet. The Lead planned it in three checks and it starts when a Builder is free.')];
      if (pos === 1) ovw = [O('none', 'The Builder is adding the check of the opening hours where the order is placed, in `OrderService.cs`.')];
      if (pos === 2) ovw = [O('ok', 'The hours are now checked when the order is placed, not when the page loads.'), O('bad', 'An order at exactly 22:00 is still accepted. The Tester\u2019s flow caught it and sent it back to the Builder.', 'Open the Flow', () => this.openFlow(3))];
      if (pos === 3) ovw = [O('ok', 'The hours are now checked when the order is placed, not when the page loads.'), O('ok', 'An order at exactly closing time slipped through. Fixed after the Tester\u2019s flow caught it.'), ask ? O('you', 'Ida Holm asks for the next opening time in the refusal. It changes the API, so it waits for you.', 'Answer', toAsk) : O('none', 'The next opening time is being added to the refusal, as you answered.')];
      if (pos === 4) ovw = [O('ok', 'A closed shop refuses the order, charges nothing and says when it opens again.'), O('ok', 'Merged as version 8. CRT-733 is in Testing in Jira.')];
    } else if (t) {
      ovw = [O(ask ? 'you' : t.failed ? 'bad' : t.stage === 4 ? 'ok' : 'none', ask ? 'It waits for you: ' + ask.q : this.STAGES[t.stage] + '. ' + (t.line || ''), ask ? 'Answer' : '', ask ? toAsk : null)];
    } else if (tk) {
      ovw = [O('none', tk.mine ? 'Yours in Jira, not started. The team leaves it alone until you hand it over.' : tk.owner + ' works on it. You follow it, and the team does not touch it.')];
    }

    // The overview can be reworded, and talked about with the Lead, where it stands.
    const okey = tkey || id, word = (S.oWord || {})[okey] || '', talk = (S.oTalk || {})[okey] || [];
    const first1 = (x) => { const m = /^.*?[.?!](?=\s|$)/.exec(x); return m ? m[0] : x; };
    const base = ovw, raw = base.map((w) => w.raw);
    const WORDS = { short: 'Shorter', plain: 'Plainer Words', detail: 'More Detail' };
    const variants = { short: raw.map(first1) };
    if (hero && pos === 3) {
      variants.short = ['Orders after closing are refused, at the closing minute too.'].concat(ask ? ['Ida Holm asks for the next opening time in the refusal. Yours to decide.'] : ['The refusal says when the shop opens again.']);
      variants.plain = ['Guests can no longer order once the shop has closed.', 'One gap was left at the closing minute itself. The Tester found it and it is closed now.'].concat(ask ? ['Ida Holm wants the message to say when the shop opens again. Other programs read that message, so you decide.'] : ['The message now says when the shop opens again.']);
      variants.detail = ['The hours are checked in `OrderService.Place`, where the order is placed, not when the page loads: 3 files, +27 \u22122.', 'An order at exactly 22:00 passed, because the check allowed the closing minute. The Tester\u2019s flow `place-an-order.http` caught it and the Builder fixed it in one line.'].concat(ask ? ['Ida Holm asks for the next opening time in the refusal. It adds a field to `POST /orders`, so it waits for you.'] : ['The refusal carries `opensAt`, the next opening time.']);
    }
    const can = (k) => !!variants[k] && variants[k].join('|') !== raw.join('|');
    if (word && variants[word]) ovw = variants[word].map((x, i) => { const b = base[Math.min(i, base.length - 1)], last = i === variants[word].length - 1 && base.length > 1; const src = last ? base[base.length - 1] : b; return Object.assign({}, src, { parts: this.rd(x), raw: x }); });
    const setTalk = (list, w) => this.set({ oTalk: Object.assign({}, this.state.oTalk || {}, { [okey]: list }), oWord: Object.assign({}, this.state.oWord || {}, { [okey]: w }), oAsk: false, oAskDraft: '' });
    // What the person said is there at once; the Lead takes a moment, as a real agent does.
    const later = (said, reply, w) => { const n = talk.length + 1, mine = talk.concat([{ by: 'Y', text: said }]); setTalk(mine.concat([{ by: 'L', text: '', busy: true }]), word); setTimeout(() => { const now = (this.state.oTalk || {})[okey] || []; if (now.length === n + 1 && now[n].busy) this.set({ oTalk: Object.assign({}, this.state.oTalk || {}, { [okey]: mine.concat([reply]) }), oWord: Object.assign({}, this.state.oWord || {}, { [okey]: w }) }); }, 900); };
    const reword = (k, said) => later(said || WORDS[k] + '.', { by: 'L', text: 'Reworded. The facts are the same, and the old wording is one click away.', undo: word, w: k }, k);
    const askLead = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      const text = (S.oAskDraft || '').trim(); if (!text) return;
      const k = /short|brief|less/i.test(text) ? 'short' : /plain|simple|business|jargon/i.test(text) ? 'plain' : /detail|more|file|why|how/i.test(text) && !/\?$/.test(text) ? 'detail' : '';
      if (k && can(k)) return reword(k, text);
      later(text, { by: 'L', text: hero && pos === 3 ? 'It is in review because pull request 8768 has one of its two approvals, and Ida Holm\u2019s question waits for you. Nothing else is open.' : 'Nothing else is open on it. I keep this overview to what changed and what waits.' }, word);
    };
    const talkRows = talk.slice(-4).map((m, i, list) => ({ mk: 'ovl' + (talk.length - list.length + i) + (m.busy ? 'w' : ''), mf: m.by === 'Y' ? 'box:ov' : 'ovl' + (talk.length - list.length + i) + 'w', mi: m.by === 'Y' ? 'row' : m.busy ? 'fade' : 'say', busy: !!m.busy, face: this.who(m.by), who: this.who(m.by).name, parts: this.rd(m.text), canUndo: m.undo !== undefined && i === list.length - 1 && !!word, undo: () => setTalk(talk.concat([{ by: 'Y', text: 'Put the old wording back.' }, { by: 'L', text: 'Done.', w: m.undo || '' }]), m.undo || '') }));
    const ovwMenu = (e) => this.openMenu(e, 'Overview', [{ head: true, label: 'Ask the Lead to reword it' }].concat(['short', 'plain', 'detail'].filter(can).map((k) => this.item(WORDS[k], () => reword(k), { checked: word === k })), [this.item('Say How It Should Read\u2026', () => { this.set({ oAsk: true, oAskDraft: '' }); setTimeout(() => { const el = document.getElementById('ovask'); if (el) el.focus(); }, 30); }), this.SEP], word ? [this.item('Put the Lead\u2019s First Wording Back', () => setTalk(talk, ''))] : [], [this.item('Copy', () => this.toast('Copied.'))]));

    ovw = ovw.map((w, i) => Object.assign({}, w, { mk: 'ovw' + i, mm: 'ovwm' + i, mt: 'ovwt' + i }));

    // The ticket, folded to its first lines until it is asked for.
    const doc = tk ? this.DOCS[tkey] || tk.body.map((x) => ['p', x]) : [], open = onTicket && !id ? S.tkOpen !== false : !!S.tkOpen;
    const first = doc.find((b) => b[0] === 'p');
    const jira = !tk ? '' : !hero ? tk.status : pos === 0 ? 'To Do' : pos < 4 ? 'In Progress' : 'Testing';

    // The criteria are the ticket's; the proof is the team's.
    const crit = id ? this.vTask().ov.checks : tk ? tk.criteria.map((x, i) => ({ text: x, isOk: false, isBad: false, isNone: true, did: [], top: i ? '1px solid var(--line)' : '0', last: '', lastC: 'var(--muted)', time: '', faces: [], isOpen: false, open: 'false', tip: 'Not started', toggle: this.noop })) : [];
    const fromJira = tk ? tk.criteria.length : 0;
    crit.forEach((c, i) => { c.mk = 'k' + i; c.mm = 'km' + i; c.ml = 'kl' + i; c.mo = 'ko' + i; c.mv = c.isOk ? 'ok' : c.isBad ? 'bad' : 'none'; c.added = !!tk && i >= fromJira && !!id; });

    // Everything that happened, newest first unless asked otherwise.
    const answered = S.answers[52];
    let acts = [];
    if (hero) acts = this.HERO_ACT.filter((a) => a.p <= pos && (a.x === undefined || pos <= a.x || a.id === 'n2') || a.p === 4 && this.HERO_ACT.filter((b) => b.p === 4).indexOf(a) < (S.moStep || 0));
    else {
      const notes = tk ? tk.comments.map((c, i) => ({ k: 'm', id: tkey + i, who: c.who, src: 'jira', day: /\d\d:\d\d/.test(c.time) ? 'Today' : c.time, time: /\d\d:\d\d/.test(c.time) ? c.time : '', text: c.text, more: c.more ? c.more.map((b) => b.k === 'h' ? ['h', b.t] : b.k === 'table' ? ['table', { id: 't' + i, head: b.head, rows: b.rows, al: b.head.map((h, n) => (n === b.head.length - 1 && /week|\d/.test(h) ? 'r' : 'l')) }] : b.k === 'list' ? ['ol', b.items] : b.k === 'quote' ? ['quote', b.t, b.by] : b.k === 'code' ? ['code', b.lines] : b.k === 'files' ? ['files', b.files] : ['p', b.t]) : null, state: i === tk.comments.length - 1 && tk.mine ? 'new' : 'done', stateText: i === tk.comments.length - 1 && tk.mine ? 'New' : 'Read' })) : [];
      acts = [].concat(tk ? [{ k: 'h', i: 'ticket', t: '**' + tk.reporter + '** created the ticket', day: 'Last week', time: '', src: 'jira' }] : [], notes);
      if (t && t.stage > 0) acts.push({ k: 'h', i: 'status', st: 1, t: 'Status **Planned** \u2192 **Building**', day: 'Today', time: '11:20' }, { k: 'm', id: 'g0', by: (t.people && t.people[0]) || 'B', day: 'Today', time: '11:42', text: t.line || 'Working on it.' });
      if (t && ask) acts.push({ k: 'ask', id: 'ask', by: 'L', day: 'Today', time: '12:05', text: '@You ' + ask.q + ' ' + ask.why });
      if (t && t.stuck) acts.push({ k: 'm', id: 'stuck', by: 'L', day: 'Today', time: '12:44', text: 'The Builder has not answered since 12:38. I restart it from its last saved step, so you can simply wait. Nothing is lost.', acts: [['Restart It Now', 'The Builder is restarted from its last saved step.'], ['Give It to Another Builder', 'The Lead gives #49 to another Builder.']] });
      if (id === 50 && S.leadDemo) acts.push({ k: 'm', id: 'lead50', by: 'Y', srcLabel: 'through the Lead, from CRT-733', day: 'Today', time: '15:07', text: '@Builder cash stays as it is.', state: 'done', stateText: 'The Builder has read it' });
    }
    if (this.rpActs) acts = this.rpActs(tkey || id, acts);
    // What was said in the chat of this task. A reply to a Jira or pull request comment goes under that comment at once.
    // What you ask the team stays above the box with its answer until you close it or write again; then both are rows here.
    const k = tkey || id, saidList = (S.oSaid || {})[k] || [], under = {}, plain = (x) => String(x || '').replace(/[`*]/g, '');
    const chipView = (list) => (list || []).map((c) => ({ t: c.t, n: c.n, c: c.bad ? 'var(--bad)' : 'var(--muted)', isDiff: c.go === 'diff', isFlow: c.go === 'flow', isCheck: c.go === 'checks', go: () => (c.go === 'diff' ? this.openChanges(0) : c.go === 'flow' ? this.openFlow(3) : this.openChecks('tests')) }));
    const focusBox = () => setTimeout(() => { const el = document.getElementById('chatbox'); if (el) el.focus(); }, 30);
    const draftOf = (e, i) => {
      const an = this.oAnswer(e); if (!an.draft) return null;
      const key = k + ':' + i, sent = !!(S.oDraftSent || {})[key], mark = (on) => this.set({ oDraftSent: Object.assign({}, this.state.oDraftSent || {}, { [key]: on }) });
      return { mk: 'dt' + i, head: 'Reply drafted for ' + an.draft.who + ', in ' + tkey, text: an.draft.text, re: an.draft.re, open: !sent, sent, sentText: 'Posted in ' + tkey + ' as you', postLabel: 'Post in ' + tkey,
        post: () => { mark(true); this.toast('Posted in Jira as you.', () => mark(false)); }, edit: () => { this.set({ oBox: an.draft.text, oDest: 'jira', oAttach: an.draft.re }); focusBox(); } };
    };
    const lastSaid = saidList[saidList.length - 1], live = !!lastSaid && lastSaid.dest === 'team' && (S.oChatHide || {})[k] !== saidList.length;
    const posted = [];
    saidList.forEach((e, i) => {
      const mine = { by: 'Y', time: 'now', text: e.text, mk: 'me' + i, mf: 'box:chat' };
      if (e.quote && e.dest !== 'team' && e.dest === e.quote.src) { (under[e.quote.id] = under[e.quote.id] || []).push(mine); return; }
      if (live && i === saidList.length - 1 && e.state !== 'done') return;
      posted.push({ k: 'm', id: 'me' + i, by: 'Y', day: 'Today', time: 'now', text: e.text, srcLabel: e.dest === 'jira' ? 'Jira' : e.dest === 'pr' ? 'Pull request 8768' : '', re: e.quote ? e.quote.who + ': ' + e.quote.text : '' });
      if (e.dest !== 'team' || e.state !== 'done') return;
      const an = this.oAnswer(e), d = draftOf(e, i);
      if (d && d.sent) (under[d.re] = under[d.re] || []).push({ by: 'Y', time: 'now', text: d.text, mk: 'dr' + i, mf: 'dt' + i });
      if (live && i === saidList.length - 1) { posted.pop(); return; }
      posted.push({ k: 'm', id: 'an' + i, by: e.by || 'L', day: 'Today', time: 'now', text: an.text, chips: an.chips, draft: d });
    });
    acts = acts.concat(posted, talk.map((m, i) => (m.busy ? null : m.w !== undefined ? { k: 'h', i: 'you', w: 'Lead', day: 'Today', time: 'now', t: m.w ? 'Overview reworded for you: **' + WORDS[m.w].toLowerCase() + '**' : 'Overview put back to its first wording' } : talk[i + 1] && talk[i + 1].w !== undefined ? null : { k: 'm', id: 'ov' + i, by: m.by, day: 'Today', time: 'now', text: m.text, srcLabel: 'About the overview' })).filter(Boolean));
    const kindOf = (a) => (a.k === 'h' ? 'History' : a.by && a.by !== 'Y' ? 'Team' : 'Comments');
    // Who did it, and for a history line what kind of event it is: both can narrow the list.
    const EV = { status: 'Status', ticket: 'Jira', up: 'Jira', person: 'Jira', pr: 'Pull request', merge: 'Pull request', branch: 'Code', link: 'Code', back: 'Decisions', you: 'Decisions' };
    const people = new RegExp('(' + this.PEOPLE + ')');
    const actorOf = (a) => (a.k === 'h' ? a.w || (people.exec(a.t) || [])[1] || 'You' : a.by ? this.who(a.by).name : a.who);
    const f = S.oFilter || 'All', oldest = !!S.oOldest, byWho = S.oBy || '', ev = f === 'History' ? S.oEv || '' : '';
    const count = (name) => acts.filter((a) => kindOf(a) === name).length;
    const filters = ['All', 'Comments', 'Team', 'History'].filter((name) => name === 'All' || count(name) > 0).map((name) => ({ label: name, count: name === 'All' ? '' : String(count(name)), sel: f === name, mk: 'fn:' + name, on: f === name ? 'true' : 'false', bg: f === name ? 'var(--tb-press)' : 'transparent', fg: f === name ? 'var(--strong)' : 'var(--sec)', go: () => this.set({ oFilter: name }) }));
    const inTab = acts.filter((a) => f === 'All' || kindOf(a) === f);
    let shown = inTab.filter((a) => (!byWho || actorOf(a) === byWho) && (!ev || EV[a.i] === ev));
    const tally = (list, key) => { const m = []; list.forEach((a) => { const k = key(a); if (!k) return; const hit = m.find((x) => x.k === k); if (hit) hit.n++; else m.push({ k, n: 1 }); }); return m; };
    const pick = (list, key, cur, set) => tally(list, key).map((x) => this.item(x.k, () => set(cur === x.k ? '' : x.k), { checked: cur === x.k, key: String(x.n) }));
    const nOn = (byWho ? 1 : 0) + (ev ? 1 : 0);
    const filterMenu = (e) => this.openMenu(e, 'Filter the activity', [{ head: true, label: 'By whom' }].concat(
      pick(inTab.filter((a) => !ev || EV[a.i] === ev), actorOf, byWho, (k) => this.set({ oBy: k })),
      f === 'History' ? [this.SEP, { head: true, label: 'Kind of event' }].concat(pick(inTab.filter((a) => !byWho || actorOf(a) === byWho), (a) => EV[a.i], ev, (k) => this.set({ oEv: k }))) : [],
      nOn ? [this.SEP, this.item('Show Everything', () => this.set({ oBy: '', oEv: '' }))] : []));
    if (!oldest) shown = shown.slice().reverse();
    const HI = { ticket: 'isTicket', up: 'isUp', person: 'isPerson', link: 'isLink', status: 'isStatus', branch: 'isBranch', back: 'isBack', pr: 'isPr', you: 'isYou', merge: 'isMerge' };
    const folds = S.oFolds || {};
    let lastDay = '';
    const items = shown.map((a, n) => {
      const day = a.day !== lastDay ? a.day : ''; lastDay = a.day;
      const akey = a.id || 'h:' + a.t; const base = { mk: /^(me|an)\d/.test(akey) ? akey : 'a:' + akey, mf: /^me\d/.test(akey) ? 'box:chat' : undefined, md: 'day:' + a.day, mb: 'ab:' + akey, mr: 'ar:' + akey, isHist: false, isMsg: false, isAsk: false, hasDay: !!day && (n > 0 || day !== 'Today'), day, time: a.time, top: n === 0 || day ? '0' : '1px solid var(--line)' };
      if (a.k === 'h') {
        const flags = { isTicket: false, isUp: false, isPerson: false, isLink: false, isStatus: false, isBranch: false, isBack: false, isPr: false, isYou: false, isMerge: false };
        flags[HI[a.i]] = true;
        return Object.assign(base, flags, { isHist: true, parts: this.rd(a.t), g: this.glyph(a.st || 0), inJira: a.src === 'jira', by: a.w || '', top: '0' });
      }
      const agent = !!a.by, who = agent ? this.who(a.by) : this.face(a.who, '', a.src);
      const more = a.more || null, openMore = !!folds[a.id];
      const src = a.src === 'jira' ? { isJira: true, isPr: false, label: 'Jira', c: 'var(--info)' } : a.src === 'pr' ? { isJira: false, isPr: true, label: 'Pull request 8768', c: 'var(--pr)' } : { isJira: false, isPr: false, label: a.srcLabel || '', c: 'var(--muted)' };
      const st = (under[a.id] || []).length && a.state === 'you' ? { state: 'done', stateText: 'Answered by you' } : a.id === 'n1' && (answered || pos === 4) ? { state: 'done', stateText: 'Answered by you' } : a.id === 'n2' && pos === 4 ? { state: 'done', stateText: 'Resolved' } : a;
      const replies = (a.replies || []).concat(under[a.id] || []).map((r, q) => ({ mk: r.mk || 'r:' + a.id + q, mf: r.mf, face: this.who(r.by), who: this.who(r.by).name, time: r.time, parts: this.rd(r.text) }));
      return Object.assign(base, {
        isMsg: a.k === 'm', isAsk: a.k === 'ask', face: who, who: agent ? who.name : a.who, parts: this.rd(a.text),
        hasSrc: !!src.label, src, openSrc: () => this.toast(src.isJira ? tkey + ' opens in your browser at this comment.' : 'Pull request 8768 opens in the Pull Requests window.'),
        hasAt: !!a.at, at: a.at || '', openAt: () => this.openChanges(0),
        hasState: !!st.state, stNew: st.state === 'new', stYou: st.state === 'you', stDone: st.state === 'done', stateText: st.stateText || '', stateC: st.state === 'you' ? 'var(--warn)' : st.state === 'new' ? 'var(--info)' : 'var(--ok)',
        hasMore: !!more, moreOpen: openMore, blocks: more && openMore ? this.rdBlocks(more, a.id) : [], foldLabel: openMore ? 'Show Less' : 'Show All', foldNote: more && !openMore ? this.oFoldNote(more) : '', expanded: openMore ? 'true' : 'false', toggleMore: () => this.set({ oFolds: Object.assign({}, folds, { [a.id]: !openMore }) }),
        chips: chipView(a.chips), hasRe: !!a.re, re: a.re || '', hasDraft: !!a.draft, draft: a.draft || {},
        replies, hasReplies: replies.length > 0,
        // The speech bubble: the comment goes into the chat box below, addressed to where it came from.
        canAttach: a.k === 'm' && a.by !== 'Y', attach: () => { this.set({ oAttach: a.id, oDest: a.src === 'jira' ? 'jira' : a.src === 'pr' ? 'pr' : 'team', oBox: agent && !(S.oBox || '').trim() ? '@' + who.name + ' ' : S.oBox || '' }); focusBox(); },
        more: (e) => this.openMenu(e, 'More about this comment', [this.item('Copy Text', () => this.toast('Copied.')), this.item(src.isJira ? 'Open in Jira' : src.isPr ? 'Open on the Pull Request' : 'Copy Link', () => this.toast('Done.'))]),
        answers: a.k === 'ask' && ask ? (ask.full || ask.answers).map((label, i) => ({ label, first: i === 0, rest: i > 0, pick: () => this.answer ? this.answer(id, label) : this.set({ answers: Object.assign({}, S.answers, { [id]: label }) }) })) : [],
        plain: (a.acts || []).map(([label, say]) => ({ label, pick: () => { this.set({ taskTrouble: null }); this.toast(say); } })), hasPlain: !!a.acts,
        waits: a.k === 'ask' && !!ask, wasAsked: a.k === 'ask' && !ask, answerText: a.k === 'ask' && !ask ? 'You answered ' + (S.answers[id] || 'it') : '',
        edge: a.k === 'ask' && ask || st.state === 'you' ? 'var(--warn)' : a.bad ? 'var(--bad)' : 'transparent',
      });
    });
    const box = S.oBox || '', dest = S.oDest || 'team';
    const hasPr = hero && pos >= 3, dests = [{ k: 'team', label: 'Team', show: !!id }, { k: 'jira', label: 'Jira', tip: 'Comment on ' + (tkey || 'the ticket') + ' in Jira, as you', show: !!tk }, { k: 'pr', label: 'PR', tip: 'Comment on the pull request, as you', show: hasPr }].filter((d) => d.show).map((d) => ({ label: d.label, tip: d.tip || 'Write to the team. Nothing is posted outside', sel: dest === d.k, on: dest === d.k ? 'true' : 'false', bg: dest === d.k ? 'var(--tb-press)' : 'transparent', fg: dest === d.k ? 'var(--strong)' : 'var(--sec)', go: () => this.set({ oDest: d.k }) }));
    const realDest = dests.length && !dests.some((d) => d.on === 'true') ? (id ? 'team' : 'jira') : dest;
    const attRow = S.oAttach ? acts.find((a) => a.id === S.oAttach) : null;
    const att = attRow ? { id: attRow.id, who: attRow.by ? this.who(attRow.by).name : attRow.who, by: attRow.by || '', text: plain(attRow.text), src: attRow.src || 'team' } : null;
    const named = /@(Lead|Builder|Tester|Reviewer)/.exec(box), toWhom = named ? named[1][0] : att && att.by && att.by !== 'Y' ? att.by : 'L';
    const post = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      const text = box.trim(); if (!text) return;
      const n = saidList.length, team = realDest === 'team', put = (list) => this.set({ oSaid: Object.assign({}, this.state.oSaid || {}, { [k]: list }) });
      this.set({ oSaid: Object.assign({}, S.oSaid || {}, { [k]: saidList.concat([{ text, dest: realDest, quote: att ? { id: att.id, who: att.who, text: att.text, src: att.src } : null, by: toWhom, state: team ? 'writing' : 'posted' }]) }), oBox: '', oAttach: null, oChatHide: Object.assign({}, S.oChatHide || {}, { [k]: 0 }) });
      if (!team) return this.toast(realDest === 'jira' ? 'Posted in Jira as you.' : 'Posted on the pull request as you.', () => put(saidList));
      // The answer takes a moment, as it does from a real agent.
      setTimeout(() => { const all = (this.state.oSaid || {})[k] || []; if (all[n] && all[n].state === 'writing') put(all.map((x, j) => (j === n ? Object.assign({}, x, { state: 'done' }) : x))); }, 1600);
    };
    const last = lastSaid, lastAn = last ? this.oAnswer(last) : {}, lastDraft = last && last.state === 'done' ? draftOf(last, saidList.length - 1) : null;
    const lastBy = this.who((last && last.by) || 'L');
    const chat = !live ? { live: false } : { live: true, my: 'me' + (saidList.length - 1), mw: 'wr' + (saidList.length - 1), ma: 'an' + (saidList.length - 1), me: this.who('Y'), to: last.dest === 'jira' ? 'in ' + tkey : last.dest === 'pr' ? 'on pull request 8768' : 'to the ' + lastBy.name, hasRe: !!last.quote, re: last.quote ? last.quote.who + ': ' + last.quote.text : '', parts: this.rd(last.text),
      writing: last.state === 'writing', done: last.state === 'done', by: lastBy, byName: lastBy.name, answer: this.rd(lastAn.text || ''), chips: chipView(lastAn.chips), hasDraft: !!lastDraft, draft: lastDraft || {},
      hide: () => this.set({ oChatHide: Object.assign({}, S.oChatHide || {}, { [k]: saidList.length }) }) };

    // Where the work is: one row per thing that must be in place before it is done.
    const W = (st, label, text, o) => { o = o || {}; return Object.assign({ mk: 'w:' + label, mm: 'wm:' + label, mt: 'wt:' + label, ms: text + (o.sub || ''), mv: st, canOff: false, off: this.noop, offLabel: '', isOk: st === 'ok', isBad: st === 'bad', isNow: st === 'now', isNone: st === 'none', isYou: false, label, text, hasGo: !!o.go, noGo: !o.go, go: o.go || this.noop, tip: o.tip || '', title: o.tip || text, sub: o.sub || '', hasSub: !!o.sub, ff: o.mono ? "'JetBrains Mono', ui-monospace, Menlo, monospace" : 'inherit', fs: o.mono ? '12px' : '13px', c: o.go ? (st === 'bad' ? 'var(--bad)' : 'var(--link)') : st === 'none' ? 'var(--muted)' : st === 'bad' ? 'var(--bad)' : 'var(--fg)' }); };
    let work = [];
    if (hero) {
      const st = this.fileStats();
      work = [
        pos >= 1 ? W('ok', 'Branch', 'fix/CRT-733-refuse-late-orders', { mono: true, tip: 'In the worktree orders.worktrees/CRT-733' }) : W('none', 'Branch', 'Not created yet'),
        pos >= 1 ? W(pos === 1 ? 'now' : 'ok', 'Changes', (pos === 1 ? '1 file' : st.n + ' files') + ', +' + st.adds + ' \u2212' + st.dels, { go: () => this.openChanges(0) }) : W('none', 'Changes', 'None yet'),
        pos >= 2 ? W(failed ? 'bad' : 'ok', 'Checks', passed + ' of ' + checks.length + ' pass' + (failed ? ', ' + failed + ' failed' : ''), { go: () => this.openChecks('tests') }) : W('none', 'Checks', '0 of ' + checks.length + ' run'),
        pos >= 2 ? W(pos === 2 ? 'bad' : 'ok', 'Flows', pos === 2 ? 'Step 4 failed' : '6 of 6 steps pass', { go: () => this.openFlow(3) }) : W('none', 'Flows', 'Not run yet'),
        pos >= 3 ? W(pos === 4 ? 'ok' : 'now', 'Pull request', '8768', { mono: true, go: () => this.toast('Pull request 8768 opens in the Pull Requests window.'), sub: pos === 4 ? 'Merged, 2 approvals' : '1 of 2 approvals, 1 comment' }) : W('none', 'Pull request', 'Not open yet'),
        pos >= 3 ? W('ok', 'Build', 'Validation passed', { tip: 'The pull request validation build in Azure DevOps' }) : W('none', 'Build', 'Runs with the pull request'),
        pos === 4 ? W('ok', 'Merged', 'Into main, version 8') : W('none', 'Merged', pos === 3 ? (ask ? 'Waits for your answer' : 'Waits for 1 approval') : 'Not yet'),
      ];
    } else if (t) {
      work = [t.stage > 0 ? W('ok', 'Branch', 'task-' + id, { mono: true }) : W('none', 'Branch', 'Not created yet'), t.stage > 0 ? W(t.stage === 1 ? 'now' : 'ok', 'Changes', 'In its worktree') : W('none', 'Changes', 'None yet'), W(t.failed ? 'bad' : passed === checks.length && checks.length ? 'ok' : passed ? 'now' : 'none', 'Checks', passed + ' of ' + checks.length + ' pass' + (failed ? ', ' + failed + ' failed' : '')), t.pr ? W(t.stage === 4 ? 'ok' : 'now', 'Pull request', t.pr, { mono: true, go: () => this.toast('Pull request ' + t.pr + ' opens in the Pull Requests window.'), sub: t.stage === 4 ? 'Merged' : t.prState === 'changes' ? 'Changes asked for' : 'Open' }) : W('none', 'Pull request', 'Not open yet'), W(t.stage === 4 ? 'ok' : 'none', 'Merged', t.stage === 4 ? 'Into main, ' + (t.line || '').toLowerCase() : 'Not yet')];
    }

    // A ticket the team does not have still shows the work found on it: linked by itself, with the reason, and it can be taken off.
    const FOUND = {
      'CRT-806': [['ok', 'Branch', 'feature/CRT-806-refund-report', { mono: true, sub: 'Ida Holm, pushed yesterday', why: 'Linked because its name carries CRT-806' }], ['ok', 'Commits', '4 commits', { sub: 'Newest: Sum refunds per shop and day', why: 'Linked because their messages name CRT-806', go: () => this.toast('The newest commit opens in the Git log.') }], ['now', 'Pull request', '8790', { mono: true, sub: 'Draft, by Ida Holm', why: 'Linked because its branch is', go: () => this.toast('Pull request 8790 opens in the Pull Requests window.') }]],
      'CRT-820': [['none', 'Conversation', 'Cancel an order, first look', { sub: 'Claude Code in a terminal, yesterday', why: 'Linked because you named CRT-820 in it', go: () => this.toast('It ran outside the IDE, so it is brought in first, then opens.') }]],
    };
    if (!t && tk) {
      const off = (S.oOff || {})[tkey] || {};
      work = (FOUND[tkey] || []).filter((x) => !off[x[1]]).map(([st, label, text, o]) => Object.assign(W(st, label, text, Object.assign({ tip: o.why }, o)), { canOff: true, offLabel: 'Take the ' + label.toLowerCase() + ' off ' + tkey,
        off: () => { this.set({ oOff: Object.assign({}, this.state.oOff || {}, { [tkey]: Object.assign({}, off, { [label]: true }) }) }); this.toast('Taken off ' + tkey + '. It stays off unless new work names the ticket.', () => this.set({ oOff: Object.assign({}, this.state.oOff || {}, { [tkey]: off }) })); } }));
    }

    const whoNow = !t ? '' : ask ? 'Y' : t.stage === 0 || t.stage === 4 ? '' : t.stuck ? 'B' : ['', 'B', 'T', 'R'][t.stage];
    const moved = !!S.jiraMoved, next = hero && pos === 3 && !moved ? 'Review' : '';
    const F = (k, v, o) => Object.assign({ k, v, isStatus: false, isBug: false, isStory: false, isTask: false, isUp: false, isMid: false, isDown: false, isSprint: false, isClock: false, isFace: false, c: 'var(--muted)' }, o || {});
    const jstat = moved && hero && pos === 3 ? 'Review' : jira;
    const facts = !tk ? [] : [
      F('Status', jstat, { isStatus: true, g: this.glyph({ 'To Do': 0, 'In Progress': 1, Review: 3, Testing: 4, Done: 4 }[jstat] || 0) }),
      F('Type', tk.type, { isBug: tk.type === 'Bug', isStory: tk.type === 'Story', isTask: tk.type === 'Task', c: tk.type === 'Bug' ? 'var(--bad)' : tk.type === 'Story' ? 'var(--ok)' : 'var(--info)' }),
      F('Priority', tk.priority, { isUp: tk.priority === 'High', isMid: tk.priority === 'Medium', isDown: tk.priority === 'Low', c: tk.priority === 'High' ? 'var(--warn)' : 'var(--muted)' }),
      F('Assignee', tk.assignee, { isFace: true, face: tk.assignee === 'You' ? this.who('Y') : this.face(tk.assignee, '', 'jira') }),
      F('Reporter', tk.reporter, { isFace: true, face: tk.reporter === 'You' ? this.who('Y') : this.face(tk.reporter, '', 'jira') }),
      F('Sprint', tk.sprint, { isSprint: true }),
    ];
    const LINKS = { 'CRT-733': [{ k: 'Epic', v: 'CRT-700 Ordering works after hours', st: 'In Progress' }, { k: 'Relates to', v: 'CRT-741 Menu needs photos', st: 'In Progress' }], 'CRT-820': [{ k: 'Blocks', v: 'CRT-806 Refund report for shops', st: 'In Progress' }], 'CRT-806': [{ k: 'Is blocked by', v: 'CRT-820 Guests can cancel an order', st: 'To Do' }] };
    const links = (tk ? LINKS[tkey] || tk.links.map((l) => Object.assign({ st: 'To Do' }, l)) : []).map((l) => { const lk = l.v.split(' ')[0]; return { k: l.k, key: lk, title: l.v.slice(lk.length + 1), st: l.st, g: this.glyph({ 'To Do': 0, 'In Progress': 1, Review: 3, Testing: 4, Done: 4 }[l.st] || 0), go: () => (this.TICKETS[lk] ? this.openTicket(lk) : this.toast(lk + ' opens here, as any ticket does.')) }; });
    const hAll = acts.filter((a) => a.k === 'h'), hist = hAll.slice(-4).reverse().map((a) => ({ mk: 'hs:' + a.t, parts: this.rd(a.t), time: a.day === 'Today' ? a.time : a.day.replace(/^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day (?=\d)/, '') }));
    const needs = id ? this.needsOf(id) : [];
    const tsel = S.tbl ? this._tables && this._tables[S.tbl.id] : null;
    return { isOne: true, o: {
      canTalk: !!id, ovwMenu, asking: !!S.oAsk, askOpen: () => { this.set({ oAsk: !S.oAsk, oAskDraft: '' }); setTimeout(() => { const el = document.getElementById('ovask'); if (el) el.focus(); }, 30); }, askPressed: S.oAsk ? 'true' : 'false', askDraft: S.oAskDraft || '', askType: (e) => this.set({ oAskDraft: e.target.value }), askLead,
      askKey: (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.set({ oAsk: false, oAskDraft: '' }); } }, askBg: (S.oAskDraft || '').trim() ? 'var(--accent)' : 'var(--tb-hover)', askFg: (S.oAskDraft || '').trim() ? 'var(--on-accent)' : 'var(--muted)',
      talk: talkRows, hasTalk: talkRows.length > 0, talkMore: talk.length > 4, talkAll: () => { this.set({ oFilter: 'All', oBy: '' }); toAsk(); },
      quick: ['short', 'plain', 'detail'].filter(can).map((k) => ({ label: WORDS[k], go: () => reword(k) })),
      hasGoal: !!(t && t.goal), goal: t ? t.goal || '' : '', ovw, ovwWhen: ovwWhen ? 'by the Lead, ' + ovwWhen : '', hasWhen: !!ovwWhen,
      canHand: !!tk && tk.mine && !id, hand: () => this.hand(), follows: !!tk && !tk.mine && !id, unfollow: () => { this.set({ at: 'work' }); this.toast('You no longer follow ' + tkey + '.', () => {}); },
      hasTicket: !!tk, tkKey: tkey || '', tkTitle: tk ? tk.title : '', tkMeta: tk ? tk.type + ', ' + jstat : '', tkUpd: tk && hero && pos >= 3 ? 'Changed 5 min ago' : '', hasUpd: !!(tk && hero && pos >= 3),
      tkOpen: open, tkClosed: !open, tkToggle: () => this.set({ tkOpen: !open }), tkLabel: open ? 'Fold the Ticket' : 'Read the Whole Ticket', tkRot: open ? '90deg' : '0deg', tkExpanded: open ? 'true' : 'false',
      excerpt: first ? this.rd(first[1]) : [], blocks: open ? this.rdBlocks(doc, tkey) : [], openJira: () => this.toast(tkey + ' opens in your browser.'),
      hasCrit: crit.length > 0, critTitle: t && t.stage === 4 ? 'What works now' : 'Acceptance criteria', critCount: id ? passed + ' of ' + checks.length + ' pass' + (failed ? ', ' + failed + ' failed' : '') : tk && tk.mine ? 'They become the task\u2019s checks' : '', critC: failed ? 'var(--bad)' : 'var(--muted)', crit,
      filters, items, noItems: items.length === 0,
      order: oldest ? 'Oldest First' : 'Newest First', orderTip: oldest ? 'The oldest is on top. Show the newest first' : 'The newest is on top. Show the oldest first', orderRot: oldest ? '180deg' : '0deg', flip: () => this.set({ oOldest: !oldest }),
      filterMenu, narrowed: nOn > 0, nOn: String(nOn), filterC: nOn ? 'var(--link)' : 'var(--sec)', filterBg: nOn ? 'var(--accent-soft)' : 'transparent', filterTip: nOn ? 'Showing ' + shown.length + ' of ' + inTab.length + ': ' + [byWho, ev].filter(Boolean).join(', ') : 'Filter by who did it' + (f === 'History' ? ' or by kind of event' : ''),
      sideC: S.oSide ? 'props-open' : '', sideKey: (e) => { if (e.key === 'Escape' && S.oSide) { e.stopPropagation(); this.set({ oSide: false }); setTimeout(() => { const b = document.getElementById('th-side'); if (b) b.focus(); }, 0); } },
      box, typeBox: (e) => this.set({ oBox: e.target.value }), keyBox: (e) => { if (e.key === 'Enter' && !e.shiftKey) post(e); if (e.key === 'Escape' && att) { e.stopPropagation(); this.set({ oAttach: null }); } }, post, dests, hasDests: dests.length > 1,
      chat, hasAtt: !!att, att: att ? Object.assign({}, att, { mk: 'att:' + att.id, mf: 'a:' + att.id, drop: () => { this.set({ oAttach: null }); focusBox(); } }) : {},
      boxTip: realDest === 'jira' ? (att && att.src === 'jira' ? 'Replies to ' + att.who + ' in ' + tkey + ' as you' : 'Posts in ' + tkey + ' as you') : realDest === 'pr' ? (att && att.src === 'pr' ? 'Replies to ' + att.who + ' on pull request 8768 as you' : 'Posts on pull request 8768 as you') : named || (att && att.by) ? 'Goes to the ' + this.who(toWhom).name + (att ? ', with the comment' : '') : att ? 'Goes to the Lead, with the comment' : 'Goes to the Lead unless you @ someone',
      boxHint: realDest === 'jira' ? (att && att.src === 'jira' ? 'To ' + att.who : 'As you') : realDest === 'pr' ? (att && att.src === 'pr' ? 'To ' + att.who : 'As you') : 'To the ' + this.who(named || (att && att.by) ? toWhom : 'L').name,
      boxPh: realDest === 'jira' ? 'Comment in ' + tkey : realDest === 'pr' ? 'Comment on the pull request' : 'Write to the team about ' + (id ? this.ref(id) : 'it') + ', or @ someone', canPost: !!box.trim(), postBg: box.trim() ? 'var(--accent)' : 'var(--track)', postFg: box.trim() ? 'var(--on-accent)' : 'var(--muted)',
      hasNeeds: needs.length > 0, needs, nNeeds: String(needs.length),
      hasTask: !!t, g: t ? this.glyph(t.stage, false, !!t.failed) : this.glyph(0), status: t ? this.STAGES[t.stage] : '', hasWho: !!whoNow, noWho: !whoNow, who: whoNow ? this.who(whoNow) : this.who('L'), whoName: !t ? '' : ask ? 'You, to answer' : whoNow ? this.who(whoNow).name : t.stage === 4 ? 'Nobody, it is done' : 'Nobody yet', whoC: ask ? 'var(--warn)' : whoNow ? 'var(--fg)' : 'var(--muted)',
      hasWork: work.length > 0, work, noWork: !!tk && !t, noWorkText: work.length ? 'Found by itself. ' + (tk && tk.mine ? 'After Hand to Team, the team starts from it.' : 'The team does not work on it.') : tk && tk.mine ? 'Nothing yet. After Hand to Team, its branch, checks and pull request show here.' : 'The team does not work on it.',
      facts, hasNext: !!next, next: next ? 'Move to ' + next : '', nextTip: 'The pull request is open. Only you move a ticket in Jira', moveJira: () => { this.set({ jiraMoved: true }); this.toast(tkey + ' is in Review in Jira.', () => this.set({ jiraMoved: false })); },
      hasLinks: links.length > 0, links,
      hasHist: hist.length > 0, hist, histAll: 'Show All ' + hAll.length, showHist: () => { this.set({ oFilter: 'History' }); const el = document.getElementById('act'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); },
      hasCost: !!t, started: hero ? (pos === 0 ? 'Not yet' : 'Today, 14:05') : t && t.stage ? 'Today, 11:20' : 'Not yet', spent: hero ? '$' + this.usageOf().cost.toFixed(2) + (pos ? ', ' + this.kTok(this.usageOf().total) + ' tokens' : '') : t && t.stage ? '$2.20' : '$0.00', openUsage: () => (hero && pos ? this.set({ tview: 'usage' }) : this.toast('Nothing was used yet.')),
      tblOpen: !!tsel, tb: tsel ? this.vTable(Object.assign({}, tsel, { id: S.tbl.id }), S.tbl.id + ':wide', true) : { head: [], rows: [], cap: '', label: '', size: '' }, closeTbl: () => this.set({ tbl: null }), stopTbl: (e) => e.stopPropagation(), copyTbl: () => this.toast('The table is copied, as text with tabs.'),
    } };
  }
