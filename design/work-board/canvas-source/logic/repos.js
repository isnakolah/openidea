  /* ---------- repositories: what the agents know, the brief on a ticket, one task in one repository ---------- */
  // Everything here shows only on boards that ask for it with `rp`. The names are all made up.
  RP = {
    orders: { what: 'Takes orders, bookings and payments from guests', owner: 'You', out: 0, inn: 0, age: '2 min', team: true, home: true, b: '3', t: '2', build: 'dotnet build orders.sln', test: 'dotnet test tests/Orders.Tests' },
    payments: { what: 'Holds, charges and refunds card payments', owner: 'Noor Bakr', out: 3, inn: 0, age: '12 min', b: '1', t: '1', build: 'dotnet build payments.sln', test: 'dotnet test' },
    'infra-config': { what: 'Pipelines, queues and addresses of every service', owner: 'Noor Bakr', out: 3, inn: 0, age: '12 min' },
    'shared-contracts': { what: 'The event and API types everyone shares', owner: 'Sam Okoro', out: 1, inn: 0, age: '12 min', b: '1', t: '1', build: 'dotnet build', test: 'dotnet test' },
    'kitchen-screen': { what: 'What the kitchen sees of an order', owner: 'Sam Okoro', out: 0, inn: 2, age: '11 min', b: '1', t: '1', build: 'npm run build', test: 'npm test' },
    notify: { what: 'Sends emails and text messages to guests', owner: 'Ida Holm', out: 0, inn: 2, age: '11 min' },
    'customer-data': { what: 'Not read: you have no access', owner: '', out: 1, inn: 0, age: '', locked: true },
  };
  // Seen from orders: name, kind, its other end, how sure, what it is for.
  RP_LINKS = [
    ['POST /charges', 'API', 'payments', 'both', 'Holds the amount of an order'], ['POST /refunds', 'API', 'payments', 'both', 'Pays an order back, in full or in part'], ['PaymentSettled', 'Event', 'payments', 'both', 'An amount was paid out'],
    ['Trattoria.Contracts 4.2', 'Package', 'shared-contracts', 'both', 'Types of every event and answer'],
    ['orders-events', 'Queue', 'infra-config', 'both', 'Where orders tells what happened'], ['Payments:BaseUrl', 'Setting', 'infra-config', 'both', 'The address of payments'], ['service-pipeline.yml', 'Pipeline', 'infra-config', 'both', 'Builds and releases orders'],
    ['OrderAccepted', 'Event', 'notify', 'both', 'Sends the confirmation'], ['OrderRefused', 'Event', 'notify', 'half', 'Seen in notify only as a name built in code'],
    ['OrderPlaced', 'Event', 'kitchen-screen', 'both', 'Puts the order on the screen'], ['GET /orders?state=open', 'API', 'kitchen-screen', 'both', 'What is open when the screen starts'],
    ['GET /customers/{id}', 'API', 'customer-data', 'half', 'Name and email of a guest'],
  ];
  RP_LOST = [
    { id: 'maps', name: 'POST /geocode', why: 'Called at Maps:BaseUrl. No repository answers it', at: 'GeoClient.cs:22', opts: ['An Outside Service'] },
    { id: 'guest', name: 'guest-mail', why: 'orders writes to this queue. Nobody is seen reading it', at: 'GuestMail.cs:41', opts: ['notify', 'customer-data'] },
  ];
  RP_SURE = { both: ['Read at both ends', 'var(--ok)'], half: ['Read at one end only', 'var(--sec)'], you: ['You said so', 'var(--link)'], none: ['No owner found', 'var(--warn)'] };
  rpSure(k) { const [t, c] = this.RP_SURE[k]; return { sureT: t, sureC: c, sBoth: k === 'both', sHalf: k === 'half', sYou: k === 'you', sNone: k === 'none' }; }
  RP_V = { change: ['Changes here', 'var(--info)', 'vChange'], check: ['Affected, check it', 'var(--st-test, var(--info))', 'vCheck'], reuse: ['Reuse from here', 'var(--ok)', 'vReuse'], none: ['Not affected', 'var(--muted)', 'vNone'], lock: ['Could not be read', 'var(--warn)', 'vLock'], ask: ['No owner found', 'var(--warn)', 'vAsk'] };
  F(at, t) { return { at, t }; }
  RP_BRIEFS = {
    'CRT-820': { by: 'read 7 repositories in 3 min, 14:12', land: 'In order', rows: [
      ['shared-contracts', 'change', 'A new event, `OrderCancelled`', [['src/Contracts/OrderEvents.cs:12', 'Where the order events are'], ['CRT-820', '\u201cThe shop sees the cancellation at once\u201d', 'j']]],
      ['orders', 'change', '`DELETE /orders/{id}`, refused once the kitchen has started', [['src/Orders.Api/OrdersController.cs:58', 'Orders are placed here, none can be cancelled'], ['src/Orders.Domain/Order.cs:33', 'KitchenStartedAt is known already']]],
      ['kitchen-screen', 'change', 'Takes the cancelled order off the screen', [['src/state/openOrders.ts:27', 'Adds on OrderPlaced, never removes'], ['CRT-820', '\u201cThe shop sees the cancellation at once\u201d', 'j']]],
      ['notify', 'check', 'Would still send \u201cYour order is ready\u201d', [['src/Handlers/OrderReady.cs:19', 'Sends without asking whether the order stands']]],
      ['payments', 'reuse', '`POST /refunds` pays back in full already', [['src/Payments.Api/RefundsController.cs:18', 'Takes an order and an amount'], ['CRT-611', 'Built for refused orders, last month', 'p']]],
      ['customer-data', 'lock', 'It may list past orders. Nothing here depends on it', [['src/Orders.Api/CustomersClient.cs:14', 'The only call to it: GET /customers/{id}']]],
      ['infra-config', 'none', 'The queue and the addresses are there', [['queues/orders-events.yaml:3', 'Any order event may use it']]],
    ], asks: [{ id: 'refund', t: 'If the refund fails, is the order still cancelled?', opts: ['Yes, Retry the Refund', 'No'], pre: 0 }] },
    'CRT-719': { by: 'read 7 repositories in 2 min, 13:40', land: 'On its own', rows: [
      ['notify', 'change', 'A new email on `OrderAccepted`', [['src/Handlers/OrderAccepted.cs:11', 'Sends a text message today, no email'], ['src/Templates/', '4 templates, one can be copied']]],
      ['guest-mail', 'ask', 'orders writes guest emails to this queue. Who reads it?', [['src/Orders.Api/GuestMail.cs:41', 'Writes the address of a guest to it']]],
      ['customer-data', 'lock', 'The guest\u2019s address comes from here', [['src/Orders.Api/CustomersClient.cs:14', 'GET /customers/{id}, answer not known']]],
      ['orders', 'none', 'Tells it already when an order is accepted', [['src/Orders.Domain/OrderEvents.cs:21', 'Publishes OrderAccepted']]],
    ], asks: [] },
    'CRT-840': { line: 'The Architect placed this in **payments**.', ev: [['CRT-810', 'Its epic is Refunds, and refunds are in payments', 'j'], ['src/Payments/Receipts/RefundReceipt.cs:44', 'Writes the currency of the shop, not of the card'], ['CRT-795', 'The last receipt fault was fixed in the same file', 'p']] },
    'CRT-846': { line: 'The Architect placed this in **orders**.', ev: [['CRT-846', 'The ticket names the order page', 'j'], ['src/Orders.Web/OrderPage.razor:71', 'Shows the total of an order']] },
  };
  RP_CODE = {
    a: { repo: 'orders', file: 'src/Orders.Api/PaymentsClient.cs', line: 31, from: 29, on: 31, src: ['public async Task<Refund> Refund(OrderId id, Money amount)', '{', '    var answer = await http.PostAsJsonAsync("refunds",', '        new RefundRequest(id, amount));', '    answer.EnsureSuccessStatusCode();', '    return await answer.Read<Refund>();', '}'] },
    b: { repo: 'payments', file: 'src/Payments.Api/RefundsController.cs', line: 18, from: 16, on: 18, src: ['[ApiController, Route("refunds")]', 'public sealed class RefundsController(RefundRunner runner)', '    [HttpPost]', '    public async Task<Refund> Create(RefundRequest request)', '    {', '        return await runner.Start(request);', '    }'] },
  };
  RP_NEWS = [
    { id: 'n1', icon: 'iYou', t: 'You said Sam Okoro owns `notify`. Its owners file says Ida Holm since Tuesday.', when: '09:00', you: true },
    { id: 'n2', icon: 'iNew', t: '`notify` listens to `OrderRefused` now', when: '09:00' },
    { id: 'n3', icon: 'iLearn', t: 'Learned in #50: a deposit is given back with `POST /deposits/{id}/release`, not as a refund', when: 'Tue', undo: true },
    { id: 'n4', icon: 'iNew', t: '`shared-contracts` joined, read only: `orders` takes its event types from there', when: 'Tue', undo: true },
    { id: 'n5', icon: 'iGone', t: '`payments` no longer has `GET /refunds/open`. Nothing here called it', when: 'Mon' },
  ];
  rpWorks(n) { const S = this.state; return n === 'orders' || !!(S.rpWork || {})[n]; }
  rpLater(id) { setTimeout(() => { const el = document.getElementById(id); if (el) el.focus(); }, 40); }
  rpOpen(name) { const r = this.RP[name]; if (!r) return this.toast(name + ' opens.'); this.set({ at: 'work', view: 'health', fsec: 'repos', rpAt: 'list', rpRepo: name, rpEv: null, menu: null }); }
  rpFile(at) { if (/^CRT-/.test(at)) return this.TICKETS[at] ? this.openTicket(at) : this.toast(at + ' opens in your browser.'); this.toast(at + ' opens in the editor, read only.'); }
  rpEvid(list) { return (list || []).map(([at, t, k]) => ({ at, t, isFile: !k, isJira: k === 'j', isPast: k === 'p', go: () => this.rpFile(at) })); }
  rpAsk = () => { const d = Object.assign({}, this.state.drafts, { lead: '@Architect ' }); this.set({ drafts: d, leadShut: false, menu: null }); setTimeout(() => { const el = document.querySelector('.side textarea'); if (el) el.focus(); }, 60); };
  rpAdd = (e) => this.openMenu(e, 'Add a repository', [{ head: true, label: 'Known, not in the list' }, ...['loyalty', 'delivery-routes', 'shop-admin'].map((n) => this.item(n, () => this.rpRead(n))), this.SEP, this.item('By Its Address\u2026', () => this.toast('Paste the address of a repository. It is read, never changed.')), this.item('From a Folder\u2026', null)]);
  rpRead(n) { this.set({ rpMore: ((this.state.rpMore || []).filter((x) => x !== n)).concat([n]) }); this.toast(n + ' is being read. It joins the list, read only.', () => this.set({ rpMore: (this.state.rpMore || []).filter((x) => x !== n) })); }
  rpAccess(n) { return (e) => this.openMenu(e, 'Access to ' + n, [this.item('Ask Its Owner\u2026', () => this.toast('A message to the owners is drafted. You send it.')), this.item('Sign In With Another Account\u2026', null), this.item('Try Again', () => this.toast('Still no access to ' + n + '.')), this.SEP, this.item('Leave It Out', () => this.toast(n + ' stays in the list as a name. Tickets that need it say so.', () => {}))]); }
  rpSet(k, v) { this.set({ [k]: Object.assign({}, this.state[k] || {}, v) }); }
  rpWorkIn(n) { this.rpSet('rpWork', { [n]: true }); }

  /* ---------- the page ---------- */
  rpPage() {
    const S = this.state, at = S.rpAt || 'list', q = (S.rpQ || '').trim().toLowerCase(), here = this.section() === 'repos' && S.at === 'work' && S.view === 'health';
    const names = Object.keys(this.RP), lost = this.RP_LOST.filter((l) => !(S.rpOwner || {})[l.id]), more = S.rpMore || [];
    const repoMenu = (n) => (e) => this.openMenu(e, n, [this.item('Open', () => this.rpOpen(n), { key: '\u21b5' }), this.item('Ask the Architect About It', this.rpAsk), this.SEP, this.item('Change What It Is\u2026', null), this.item('Change Its Owner\u2026', null)].concat(n === 'orders' ? [] : [this.item(this.rpWorks(n) ? 'Stop Work Here' : 'Let the Team Work Here\u2026', () => { if (!this.rpWorks(n)) return this.rpOpen(n); this.rpSet('rpWork', { [n]: false }); this.toast('Nothing new starts in ' + n + '.', () => this.rpWorkIn(n)); }), this.SEP, this.item('Not Connected With orders', () => this.toast(n + ' leaves the list. It does not come back by itself.', () => {}))]));
    const row = (n) => { const r = this.RP[n]; return { name: n, what: r.what, whatC: r.locked ? 'var(--warn)' : 'var(--fg)', locked: !!r.locked, out: r.out ? String(r.out) : '', inn: r.inn ? String(r.inn) : '', owner: r.owner || 'Not known', team: r.home ? 'Home' : r.locked ? '' : this.rpWorks(n) ? 'Works here' : 'Read only', teamC: this.rpWorks(n) ? 'var(--fg)' : 'var(--muted)', iconC: r.home ? 'var(--info)' : 'var(--sec)', age: r.age, ageC: 'var(--muted)', tip: r.what + (r.age ? '. Read ' + r.age + ' ago, at the last commit of main' : ''), open: () => this.rpOpen(n), canAccess: !!r.locked, access: this.rpAccess(n), canMenu: !r.locked, again: () => this.toast(n + ' is up to date. Nothing changed since ' + r.age + ' ago.'), menu: repoMenu(n) }; };
    const rows = names.filter((n) => !q || (n + ' ' + this.RP[n].what).toLowerCase().includes(q)).map(row).concat(q ? [] : more.map((n) => Object.assign(row('notify'), { name: n, what: 'Being read', whatC: 'var(--muted)', out: '', inn: '', owner: '', team: 'Read only', age: 'now', tip: 'Being read', canMenu: false, open: () => this.toast(n + ' is still being read.') })));
    const hits = q ? this.RP_LINKS.filter((l) => l[0].toLowerCase().includes(q)).map((l) => Object.assign(this.rpSure(l[3]), { name: l[0], t: l[1] + ', ' + l[2] + '. ' + l[4], go: () => (l[0] === 'POST /refunds' ? this.set({ rpRepo: 'payments', rpEv: true }) : this.rpOpen(l[2])) })) : [];
    const flip = (n) => () => this.rpSet('rpOff', { [n]: !(S.rpOff || {})[n] });
    const found = [['payments', 'Two addresses it calls', 'appsettings.json:14', 'Azure DevOps'], ['infra-config', 'Its pipeline is taken from there', 'azure-pipelines.yml:3', 'Azure DevOps'], ['shared-contracts', 'A package it builds with', 'Directory.Packages.props:9', 'on this machine'], ['kitchen-screen', 'Calls orders, found by searching the Git host', 'src/api/orders.ts:8', 'Azure DevOps'], ['notify', 'Listens to two of its events', 'src/Handlers/OrderAccepted.cs:11', 'Azure DevOps'], ['customer-data', 'An address it calls', 'appsettings.json:17', 'no access']]
      .map(([name, why, where, src]) => ({ name, why, at: where, where: src, locked: src === 'no access', on: src !== 'no access' && !(S.rpOff || {})[name], dim: src === 'no access' || (S.rpOff || {})[name] ? '.55' : '1', flip: src === 'no access' ? this.noop : flip(name) }));
    const nOn = found.filter((f) => f.on).length;
    const D = (name, k, t, o) => Object.assign({ name, done: k === 'done', now: k === 'now', wait: k === 'wait', lock: k === 'lock', c: { done: 'var(--ok)', now: 'var(--info)', wait: 'var(--faint)', lock: 'var(--warn)' }[k], tc: k === 'wait' ? 'var(--muted)' : 'var(--fg)', parts: this.rich(t), hasWho: false, who: this.who('A'), doing: '', canFix: k === 'done', fix: (e) => this.openMenu(e, 'Not right?', [this.item('Say What It Is\u2026', () => this.toast('Write it in one sentence. It is kept as yours.')), this.item('Another Owner\u2026', null), this.item('Not Connected With orders', () => this.toast(name + ' leaves the list.', () => {}))]), canAccess: k === 'lock', access: this.rpAccess(name) }, o || {});
    const stopped = at === 'reading' && !!S.rpHalt;
    const steps = [D('orders', 'done', 'Takes orders, bookings and payments from guests. 14 addresses, 5 events.', { canFix: true }), D('payments', 'done', 'Holds, charges and refunds card payments. `orders` uses 3 things of it.'), D('infra-config', 'done', 'Pipelines, queues and addresses of every service. `orders` uses 3 things of it.'),
      stopped ? D('shared-contracts', 'wait', 'Stopped before its end') : D('shared-contracts', 'now', 'The event and API types everyone shares, as a package', { hasWho: true, doing: 'Reads which of the 31 types orders uses' }),
      D('kitchen-screen', 'wait', 'Rules are done: 2 connections. The Architect is next'), D('notify', 'wait', 'Rules are done: 2 connections, one seen from one end. A second reader checks it'), D('customer-data', 'lock', 'You have no access. It stays in the list, and tickets that need it wait for you.')];
    const rn = S.rpRepo && this.RP[S.rpRepo] ? S.rpRepo : 'payments', R = this.RP[rn], mineL = this.RP_LINKS.filter((l) => (rn === 'orders' ? true : l[2] === rn));
    const N = (name, n, o) => Object.assign({ name, n: n ? n + (n === 1 ? ' thing' : ' things') : '', rule: 'solid', c: 'var(--fg)', iconC: name === 'orders' ? 'var(--info)' : 'var(--sec)', tip: 'Open ' + name, open: () => this.rpOpen(name) }, o || {});
    const far = (name) => N(name, 0, { n: 'not read', rule: 'dashed', c: 'var(--sec)', tip: name + ' is one step further. Only its name is known', open: () => this.rpRead(name) });
    const left = rn === 'orders' ? names.filter((n) => this.RP[n].inn).map((n) => N(n, this.RP[n].inn)) : R.out ? [N('orders', R.out)].concat(rn === 'payments' ? [far('loyalty')] : rn === 'shared-contracts' ? [far('shop-admin')] : []) : [N('delivery-routes', 0, { n: 'not read', rule: 'dashed', c: 'var(--sec)', open: () => this.rpRead('delivery-routes') })];
    const right = rn === 'orders' ? names.filter((n) => this.RP[n].out).map((n) => N(n, this.RP[n].out)) : R.inn ? [N('orders', R.inn)] : rn === 'payments' ? [N('shared-contracts', 1), N('infra-config', 2)] : [N('infra-config', 1)];
    const G = (l) => Object.assign(this.rpSure(l[3]), { name: l[0], kind: l[1], t: l[4], by: rn === 'orders' ? l[2] : 'orders', open: () => (l[0] === 'POST /refunds' ? this.set({ rpEv: true }) : this.toast('Shows both ends of ' + l[0] + ', as POST /refunds does.')) });
    const gone = S.rpNote || {}, say = (id, code, t) => ({ id, who: this.who(code), parts: this.rich(t), off: () => { this.rpSet('rpNote', { [id]: true }); this.toast('Taken out. The agents no longer read it.', () => this.rpSet('rpNote', { [id]: false })); } });
    const e = this.RP_CODE, pane = (p) => ({ repo: p.repo, file: p.file, line: p.line, go: () => this.rpFile(p.file + ':' + p.line), code: p.src.map((t, i) => ({ n: p.from + i, bg: p.from + i === p.on ? 'var(--d-mod-w)' : 'transparent', toks: this.toks(t, 'cs') })) });
    const newsAll = (S.rpNews ? this.RP_NEWS : []).filter((n) => !(S.rpNewsOff || {})[n.id]), drop = (id, t) => () => { this.rpSet('rpNewsOff', { [id]: true }); this.toast(t, () => this.rpSet('rpNewsOff', { [id]: false })); };
    const links = this.RP_LINKS.length;
    return {
      on: here, first: here && at === 'first', reading: here && at === 'reading', alone: here && at === 'alone', list: here && at === 'list' && !S.rpRepo, one: here && at === 'list' && !!S.rpRepo && !S.rpEv, ev: here && at === 'list' && !!S.rpRepo && !!S.rpEv,
      fact: names.length + ' repositories, ' + links + ' connections' + (lost.length ? ', ' + lost.length + ' with no owner' : ''), rows, hasHits: hits.length > 0, hits, noHits: !!q && !hits.length && !rows.length,
      finding: !!S.rpFind || !!q, q: S.rpQ || '', type: (ev) => this.set({ rpQ: ev.target.value }), find: () => { this.set({ rpFind: !S.rpFind, rpQ: '' }); this.rpLater('rp-q'); }, ask: this.rpAsk, add: this.rpAdd, again: () => this.toast('Read again. Nothing changed since 12 min ago.'),
      hasNews: newsAll.length > 0, seen: () => { this.set({ rpNews: false }); this.toast('Seen. New lines show here again.', () => this.set({ rpNews: true })); },
      news: newsAll.map((n) => Object.assign({ iNew: false, iEdit: false, iGone: false, iLearn: false, iYou: false }, { [n.icon]: true, t: n.t.replace(/`/g, ''), parts: this.rich(n.t), when: n.when, isYou: !!n.you, canUndo: !!n.undo, undo: drop(n.id, 'Taken back. The agents no longer read it.'), keep: drop(n.id, 'Sam Okoro stays the owner. It is not asked again.'), take: drop(n.id, 'Ida Holm owns notify now.') })),
      hasLost: !q && lost.length > 0, lost: lost.map((l) => ({ name: l.name, why: l.why, at: l.at, go: () => this.rpFile(l.at), ask: (ev) => this.openMenu(ev, 'Whose is ' + l.name + '?', l.opts.map((o) => this.item(o, () => { this.rpSet('rpOwner', { [l.id]: o }); this.toast(l.name + ': ' + o + '. It is kept as your word.', () => this.rpSet('rpOwner', { [l.id]: null })); })).concat([this.item('Another Repository\u2026', null), this.item('Not Used Any More', () => { this.rpSet('rpOwner', { [l.id]: 'none' }); this.toast(l.name + ' is not used any more.', () => this.rpSet('rpOwner', { [l.id]: null })); }), this.SEP, this.item('Ask the Architect to Look Closer', this.rpAsk)])) })),
      hasBeyond: !q, beyond: [['loyalty', 'payments'], ['delivery-routes', 'kitchen-screen'], ['shop-admin', 'shared-contracts']].filter(([n]) => !more.includes(n)).map(([name, by]) => ({ name, tip: 'Connected with ' + by + ', not with orders', menu: (ev) => this.openMenu(ev, name, [{ head: true, label: 'Connected with ' + by }, this.item('Read It', () => this.rpRead(name)), this.item('Never Read It', () => this.toast(name + ' stays a name.', () => {}))]) })),
      found, goLabel: nOn === 1 ? 'Read 1 Repository' : 'Read ' + nOn + ' Repositories', estimate: 'About 10 min and $4, within your limits', start: () => this.set({ rpAt: 'reading' }), later: () => { this.toast('The team works in orders only. You find this again under Repositories.'); this.toSection('health'); },
      readFact: stopped ? 'Stopped. 3 of 7 are read and can be used' : '3 of 7, $1.10 so far, about 6 min to go', runs: !stopped, stopped, pct: '46', stop: () => this.set({ rpHalt: true }), goOn: () => this.set({ rpHalt: false }), steps, leave: 'You can leave this page. It goes on, and work in orders does not wait for it.',
      toList: () => this.set({ rpRepo: null, rpEv: null }), toRepo: () => this.set({ rpEv: null }),
      r: { name: rn, what: R.what + '.', facts: [['Owner', R.owner || 'Not known', 'From the owners file'], ['Built with', rn === 'kitchen-screen' ? 'TypeScript' : rn === 'infra-config' ? 'YAML' : '.NET 10', ''], ['Team', R.home ? 'Home' : this.rpWorks(rn) ? 'Works here' : 'Read only', ''], ['Read', R.age ? R.age + ' ago' : 'Never', 'The last commit of main, 4e1c09b']].map(([k, v, tip]) => ({ k, v, tip, ff: 'inherit' })),
        left, right, gives: mineL.slice(0, 7).map(G).concat(rn === 'payments' ? [Object.assign(this.rpSure('both'), { name: 'GET /deposits/{id}', kind: 'API', t: 'What is held for a booking', by: 'nobody here', open: () => this.toast('Nobody that was read calls it.') })] : []),
        places: (rn === 'payments' ? [['Refunds', 'src/Payments/Refunds/'], ['Receipts', 'src/Payments/Receipts/RefundReceipt.cs'], ['Card rules', 'src/Payments/Rules/'], ['Deposits', 'src/Payments/Deposits/']] : [['Start here', 'README.md'], ['Code', 'src/'], ['Tests', 'tests/']]).map(([k, p]) => ({ k, at: p, go: () => this.rpFile(p) })),
        notes: (rn === 'payments' ? [say('p1', 'B', 'A deposit is given back with `POST /deposits/{id}/release`, not as a refund. Learned in #50.'), say('p2', 'Y', 'Ask Noor Bakr before a change to the card rules.')] : [say(rn, 'A', 'Nothing yet. What the team learns here is kept here.')]).filter((n) => !gone[n.id]),
        canWork: !R.home && !R.locked && !this.rpWorks(rn), work: () => this.toast('It is asked once, with its commands and its team, at the first ticket there.'), again: () => this.toast(rn + ' is up to date.'), web: () => this.toast(rn + ' opens in your browser.'), menu: repoMenu(rn), tell: () => this.toast('Write one line. Every agent that works with ' + rn + ' reads it.') },
      e: Object.assign(this.rpSure('both'), { when: 'orders at 9b20f7e, payments at 4e1c09b, 12 min ago', a: pane(e.a), b: pane(e.b), again: () => this.toast('Both ends are as they were.'),
        fix: (ev) => this.openMenu(ev, 'Not right?', [this.item('It Is Another Repository\u2026', null), this.item('Not Used Any More', () => this.toast('POST /refunds is no longer a connection.', () => {})), this.item('Ask the Architect to Look Closer', this.rpAsk)]),
        why: [['The client is given the address `Payments:BaseUrl`', 'orders/src/Orders.Api/Program.cs:47'], ['That address is `payments` in every environment', 'infra-config/addresses/production.yaml:12'], ['The path and the method are the same at both ends', 'payments/src/Payments.Api/RefundsController.cs:18']].map(([t, p], i) => ({ n: i + 1, parts: this.rich(t), at: p, go: () => this.rpFile(p) })) }),
      teamOn: this.section() === 'team', teams: ['orders'].concat(Object.keys(this.RP).filter((n) => n !== 'orders' && this.rpWorks(n))).map((n) => { const r = this.RP[n], ed = !!S.fedit, cur = S.rpTeam || {}, pick = (k, max) => (ev) => this.openMenu(ev, n, ['1', '2', '3'].slice(0, max).map((x) => this.item(x, () => this.rpSet('rpTeam', { [n + k]: x }), { checked: (cur[n + k] || r[k]) === x }))); return { name: n, iconC: r.home ? 'var(--info)' : 'var(--sec)', b: cur[n + 'b'] || r.b || '1', t: cur[n + 't'] || r.t || '1', bTip: 'At most, when there is room on this machine', show: !ed, edit: ed, pickB: pick('b', 3), pickT: pick('t', 2), build: r.build || 'dotnet build', test: r.test || 'dotnet test', now: this.rich({ orders: '#48 #49 CRT-741', payments: 'CRT-840', 'kitchen-screen': 'CRT-851', 'shared-contracts': S.rpStage === 'split' ? 'CRT-831' : 'Nothing' }[n] || 'Nothing') }; }),
    };
  }

  /* ---------- the brief ---------- */
  rpBriefOf(key) {
    const S = this.state, B = this.RP_BRIEFS[key], own = (S.rpV || {})[key] || {};
    return B && B.rows ? B.rows.concat((own._add || []).map((n) => [n, 'check', 'Added by you', [[n, 'The Architect reads it for this ticket now', 'p']]])).map(([n, v, t, ev]) => [n, own[n] || v, t, ev]).filter((r) => r[1] !== 'gone') : [];
  }
  rpLand(key, rows) {
    const S = this.state, ch = rows.filter((r) => r[1] === 'change').map((r) => r[0]), B = this.RP_BRIEFS[key], how = (S.rpHow || {})[key] || B.land;
    const steps = how === 'In order' && ch.includes('shared-contracts') && ch.length > 1 ? [['shared-contracts, publish it', 'Its package has to be there before the others can use it'], [ch.filter((n) => n !== 'shared-contracts').join(', '), 'In any order, each with its own pull request']] : how === 'Together' ? [[ch.join(' + '), 'One pull request each. None is merged until all are approved']] : ch.map((n) => [n, 'Its own pull request, whenever it is ready']);
    return { how, steps: steps.map(([t, tip], i) => ({ t, tip, after: i > 0 && how === 'In order' })) };
  }
  rpSplit() {
    this.set({ rpStage: 'split', rpSeen: true, menu: null, askPop: null });
    this.toast('3 sub-tasks of CRT-820 are made in Jira, as you.', () => this.set({ rpStage: 'waits' }));
  }
  vBrief() {
    const S = this.state, off = { any: false, full: false, quiet: false, isNew: false, isWrong: false, hasSubs: false, rows: [], ev: [], asks: [], steps: [], subs: [], kept: [], line: [], w: { parts: [], ev: [] }, n: {}, who: this.who('A') };
    if (!S.rp || (S.at !== 'task' && S.at !== 'ticket') || (S.at === 'task' && S.tview !== 'overview')) return off;
    const key = S.at === 'ticket' ? S.ticket : (this.task(S.task) || {}).ticket, B = this.RP_BRIEFS[key];
    if (!B) return off;
    const open = S.rpBOpen || {}, rowsRaw = this.rpBriefOf(key), split = key === 'CRT-820' && S.rpStage === 'split', settled = split || (key === 'CRT-719' && !!S.rpOk719);
    const put = (n, v) => this.set({ rpV: Object.assign({}, this.state.rpV || {}, { [key]: Object.assign({}, (this.state.rpV || {})[key] || {}, { [n]: v }) }) });
    const without = S.rpWithout || {};
    const rows = rowsRaw.map(([n, v, t, ev]) => {
      const okd = !!without[n], own = (S.rpOwner || {}).guest, vv = n === 'guest-mail' && own ? 'check' : v, [label, c, flag] = this.RP_V[vv], k = key + n, isOpen = !!open[k];
      const text = n === 'guest-mail' && own ? own + ' reads it, you said' : okd ? 'Goes on without it. The Tester uses made-up guests' : t;
      const acts = settled ? [] : vv === 'lock' && key === 'CRT-719' && !okd ? [{ label: 'Access\u2026', go: this.rpAccess(n) }, { label: 'Go On Without', go: () => { this.rpSet('rpWithout', { [n]: true }); } }] : vv === 'ask' ? [{ label: 'Choose\u2026', go: (e) => this.openMenu(e, 'Who reads guest-mail?', ['notify', 'customer-data'].map((o) => this.item(o, () => this.rpSet('rpOwner', { guest: o }))).concat([this.item('Another Repository\u2026', null), this.item('Nobody. It Is Not Used', () => this.rpSet('rpOwner', { guest: 'Nobody' }))])) }] : [];
      return Object.assign({ vChange: false, vCheck: false, vReuse: false, vNone: false, vLock: false, vAsk: false }, { [flag]: true, vC: okd ? 'var(--muted)' : c, name: n, label, labelC: vv === 'none' ? 'var(--muted)' : 'var(--sec)', t: text.replace(/`/g, ''), parts: this.rich(text), ev: this.rpEvid(ev), isOpen, isShut: !isOpen, exp: isOpen ? 'true' : 'false', flip: () => this.rpSet('rpBOpen', { [k]: !isOpen }),
        hasActs: acts.length > 0, acts, canMenu: !settled && vv !== 'lock' && vv !== 'ask', menu: (e) => this.openMenu(e, n, [{ head: true, label: 'In ' + n }].concat(['change', 'check', 'reuse', 'none'].map((x) => this.item(this.RP_V[x][0], () => put(n, x), { checked: vv === x })), [this.SEP, this.item('Open ' + n, () => this.rpOpen(n)), this.item('Take It Out of the Brief', () => put(n, 'gone'))])), _v: vv, _ok: okd });
    });
    const ch = rows.filter((r) => r._v === 'change'), blocked = key === 'CRT-719' ? rows.filter((r) => r._v === 'ask' || (r._v === 'lock' && !r._ok)).length : 0, land = B.rows ? this.rpLand(key, rowsRaw) : { how: '', steps: [] };
    const placed = (S.rpMoved || {})[key], isNew = key === 'CRT-840' && !!S.rpNew && !this.rpWorks('payments'), isWrong = key === 'CRT-846' && !!S.rpWrong && !placed;
    const lone = !B.rows, repo = placed || (key === 'CRT-846' ? 'orders' : 'payments'), whyOpen = !!open[key];
    const move = (r) => { const was = placed; this.rpSet('rpMoved', { [key]: r }); this.toast(r === 'both' ? 'Two sub-tasks, one in each repository. The brief waits for you.' : key + ' goes on in ' + r + '.', () => this.rpSet('rpMoved', { [key]: was || null })); };
    const F = Object.assign({ at: '~/dev/payments', build: 'dotnet build payments.sln', test: 'dotnet test' }, S.rpForm || {}), changed = (k, d) => F[k] !== d;
    const subs = split ? [61, 62, 63].map((id, i) => { const t = this.task(id), waits = !!t.after; return { key: t.ticket, title: t.title, repo: t.repo, top: i ? '1px solid var(--line)' : '0', g: this.glyph(t.stage), waits, hasWho: !waits && !!t.people, who: this.who('B'), st: waits ? 'waits for ' + this.ref(t.after) : this.STAGES[t.stage], stC: waits ? 'var(--muted)' : 'var(--sec)', open: () => this.openTask(id) }; }) : [];
    return Object.assign(off, {
      any: true, isNew, isWrong,
      kept: key === 'CRT-840' && S.rpTold ? [['k1', 'isNew', '`loyalty` joined Repositories, read only'], ['k2', 'isLearn', 'Kept for `payments`: a deposit given back has no receipt']].filter(([i]) => !(S.rpKept || {})[i]).map(([i, k, t]) => ({ isNew: k === 'isNew', isLearn: k === 'isLearn', t: t.replace(/`/g, ''), parts: this.rich(t), undo: () => { this.rpSet('rpKept', { [i]: true }); this.toast('Taken back.', () => this.rpSet('rpKept', { [i]: false })); } })) : [],
      quiet: (lone && !isWrong) || settled, lone, hasRows: settled, full: !lone && !settled, isOpen: whyOpen, whyT: settled ? (whyOpen ? 'Hide' : 'Show') : whyOpen ? 'Hide why' : 'Why', flip: () => this.rpSet('rpBOpen', { [key]: !whyOpen }), ev: this.rpEvid(B.ev),
      line: this.rd(settled ? (split ? 'Brief approved by you, 14:20.' : 'Brief approved by you. The work is in **notify**.') : placed ? 'Moved to **' + repo + '** by you, 14:31.' : isNew ? 'The Architect placed this in **payments**.' : B.line || ''), canUndo: lone && !isNew,
      undoT: 'Not in ' + repo + '. Plan it again', undo: () => { this.toast('The Architect plans it again. Its worktree is kept until then.', () => {}); },
      by: B.by || '', edge: blocked || key === 'CRT-820' ? 'var(--warn-edge)' : 'var(--line)', rows,
      add: (e) => this.openMenu(e, 'Add a repository', ['loyalty', 'delivery-routes', 'shop-admin'].map((n) => this.item(n, () => put('_add', (((S.rpV || {})[key] || {})._add || []).concat([n]))))), ask: this.rpAsk,
      asks: settled ? [] : (B.asks || []).map((q) => { const cur = (S.rpQa || {})[q.id] !== undefined ? S.rpQa[q.id] : q.pre; return { t: q.t, open: false, done: true, c: 'var(--muted)', opts: q.opts.map((t, i) => ({ t, tip: i === q.pre ? 'The Architect suggests this' : '', on: cur === i ? 'true' : 'false', edge: cur === i ? 'var(--accent)' : 'var(--edge)', bg: cur === i ? 'var(--accent-soft)' : 'transparent', c: cur === i ? 'var(--strong)' : 'var(--sec)', pick: () => this.rpSet('rpQa', { [q.id]: i }) })) }; }),
      hasLand: !settled && ch.length > 1, land: land.how, steps: land.steps, pickLand: (e) => this.openMenu(e, 'How it lands', ['In order', 'On its own', 'Together'].map((x) => this.item(x, () => this.rpSet('rpHow', { [key]: x }), { checked: land.how === x }))),
      goLabel: ch.length > 1 ? 'Approve, Make ' + ch.length + ' Sub-tasks' : ch.length ? 'Approve, Start in ' + ch[0].name : 'Approve', off: blocked || !ch.length ? 'true' : 'false', op: blocked || !ch.length ? '.5' : '1',
      goTip: blocked ? 'First settle what is marked' : ch.length > 1 ? 'Sub-tasks of ' + key + ' in Jira, one for each repository that changes' : 'Start', goNote: blocked ? (blocked === 2 ? 'Two things it depends on are open' : 'One thing it depends on is open') : ch.length > 1 ? 'In Jira, as you. Nothing starts before.' : 'Nothing starts before.',
      go: () => { if (blocked || !ch.length) return; if (key === 'CRT-820') return this.rpSplit(); this.set({ rpOk719: true }); this.toast(key + ' starts in ' + ch[0].name + '.', () => this.set({ rpOk719: false })); },
      hasSubs: split, subFact: '0 of 3 done, one repository each', subs,
      n: { at: F.at, build: F.build, test: F.test, atNote: changed('at', '~/dev/payments') ? 'Cloned there when you approve' : 'Not on this machine. Cloned when you approve', buildNote: changed('build', 'dotnet build payments.sln') ? 'Tried when you approve' : 'Tried in a copy: 41 s', testNote: changed('test', 'dotnet test') ? 'Tried when you approve' : 'Tried in a copy: 212 pass',
        typeAt: (e) => this.rpSet('rpForm', { at: e.target.value }), typeBuild: (e) => this.rpSet('rpForm', { build: e.target.value }), typeTest: (e) => this.rpSet('rpForm', { test: e.target.value }),
        go: () => { this.set({ rpNew: false, rpWork: Object.assign({}, S.rpWork || {}, { payments: true }) }); this.toast('payments is cloned. The team works there now, and CRT-840 starts.', () => this.set({ rpNew: true, rpWork: S.rpWork || {} })); }, no: () => this.toast('The Architect plans CRT-840 again, without payments.', () => {}) },
      w: { parts: this.rd('The order page shows the total it is given. The wrong one comes from `POST /charges`, where the deposit is taken off twice.'), ev: this.rpEvid([['src/Orders.Web/OrderPage.razor:71', 'orders: shows charge.Total as it is'], ['src/Payments/Charges/ChargeTotal.cs:28', 'payments: takes the deposit off, and so does line 41']]), look: () => this.toast('Changes opens on the 2 files in orders.'), move: () => move('payments'), both: () => move('both'), stay: () => move('orders') },
    });
  }
  // What the Builder and the Architect said to each other, in the activity of the task.
  rpActs(key, acts) {
    const S = this.state; if (!S.rp) return acts;
    if (this.RP_BRIEFS[key]) acts = acts.filter((a) => a.k !== 'ask');
    if (['CRT-831', 'CRT-832', 'CRT-833'].includes(key)) acts = acts.map((a) => (a.i === 'ticket' ? Object.assign({}, a, { t: '**You** created the ticket, from the brief of CRT-820', day: 'Today', time: '14:20' }) : a));
    if (key === 'CRT-820' && S.rpStage === 'split') return acts.filter((a) => a.id !== 'g0' && a.i !== 'status').concat([{ k: 'h', i: 'you', w: 'You', t: 'Approved the brief: **3 sub-tasks** made in Jira', day: 'Today', time: '14:20' }]);
    if (key !== 'CRT-840' || !S.rpTold) return acts;
    const M = (id, by, time, text) => ({ k: 'm', id, by, day: 'Today', time, text });
    return acts.filter((a) => a.id !== 'g0').concat([M('q1', 'B', '14:22', '@Architect the receipt takes the currency of the shop. Does anybody else read `RefundReceipt.Currency`?'), M('q2', 'A', '14:23', 'Yes, `loyalty` does, to give points back. Only its name was known, so I read it. It stays right with the change.'), M('q3', 'B', '14:41', 'Fixed. A receipt has the currency of the card now. A deposit given back has no receipt at all, which is easy to miss.')]);
  }

  /* ---------- the Project window ---------- */
  rpTreeOf() {
    const S = this.state; if (!S.rpTree) return { on: false, rows: [] };
    const all = !!S.rpTreeAll, R = (name, d, k, o) => Object.assign({ name, in: 6 + d * 16 + 'px', isRepo: k === 'repo', isDir: k === 'dir', isFile: k === 'file', isOpen: false, isShut: false, note: '', w: '400', c: 'var(--fg)', bg: 'transparent', tip: name, go: this.noop }, o || {});
    const repo = (name, note, isOpen, tip) => R(name, 0, 'repo', { isOpen, isShut: !isOpen, w: '600', c: 'var(--strong)', note, tip });
    return { on: true, menu: (e) => this.openMenu(e, 'Project window', [this.item('Home and Where I Am', () => this.set({ rpTreeAll: false }), { checked: !all }), this.item('Every Repository', () => this.set({ rpTreeAll: true }), { checked: all })]),
      rows: [repo('payments', 'CRT-840', true, 'payments.worktrees/CRT-840, the worktree of this task'), R('src', 1, 'dir', { isOpen: true }), R('Payments', 2, 'dir', { isOpen: true }), R('Receipts', 3, 'dir', { isOpen: true }), R('RefundReceipt.cs', 4, 'file', { bg: 'var(--sel-off)', c: 'var(--v-mod)' }), R('Refunds', 3, 'dir', { isShut: true }), R('Payments.Api', 2, 'dir', { isShut: true }), R('tests', 1, 'dir', { isShut: true }), repo('orders', 'main', false, 'Home, on main')].concat(all ? [repo('kitchen-screen', 'main', false, ''), repo('shared-contracts', 'main', false, '')] : []) };
  }
  vRepos() {
    const S = this.state; if (!S.rp) return { rpA: this.who('A'), rp: { on: false }, bf: { any: false }, rpFilter: { on: false }, rpTree: { on: false, rows: [] } };
    const f = S.rpOnly;
    const names = ['orders', 'payments', 'kitchen-screen', 'shared-contracts', 'notify'];
    const count = (n) => this.ORDER.filter((id) => !this.TASKS[id].hidden && this.task(id).stage < 4 && (this.task(id).repo || 'orders') === n && id !== 57).length;
    return { rpA: this.who('A'), rp: this.rpPage(), bf: this.vBrief(), rpTree: this.rpTreeOf(),
      rpFilter: { on: !S.rpAlone && S.at === 'work' && S.view === 'board', has: !!f, name: f || '', label: f ? 'Repository: ' + f : 'Filter by Repository', bg: f ? 'var(--tb-sel)' : 'none', c: f ? 'var(--strong)' : 'var(--muted)', menu: (e) => this.openMenu(e, 'Repository', [this.item('Every Repository', () => this.set({ rpOnly: null }), { checked: !f }), this.SEP].concat(names.filter(count).map((n) => this.item(n, () => this.set({ rpOnly: n }), { checked: f === n, key: String(count(n)) })), [this.SEP, this.item('Open Repositories', () => this.toSection('repos'))])) } };
  }

  rpBegin() {
    this.WHO.A = Object.assign({ code: 'A', name: 'Architect' }, { bg: 'color-mix(in srgb, var(--link) 16%, transparent)', fg: 'color-mix(in srgb, var(--link) 76%, var(--strong))', edge: 'color-mix(in srgb, var(--link) 40%, transparent)' });
    this.AGENT_ICON.A = '<path fill="none" stroke="black" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M8 4.5L3.5 14M8 4.5L12.5 14M5.25 10.25C7 11.5 9 11.5 10.75 10.25"/><circle fill="black" cx="8" cy="3" r="1.75"/>';
    const S = this.state; if (!S.rp) return;
    const wrap = (name, fn) => { const old = this[name].bind(this); this[name] = (...a) => fn(old, ...a); };
    this.SECTIONS = this.SECTIONS.slice(0, 3).concat([{ id: 'repos', name: 'Repositories', icon: 'iRepos' }], this.SECTIONS.slice(3));
    wrap('vNote', (old) => (this.state.rpHello ? { on: true, title: 'The factory can work in more than one repository.', text: 'orders works with six others. Nothing changes until you say so.', hasAct: true, act: 'See Them', run: () => { this.set({ rpHello: false, rpAt: 'first' }); this.toSection('repos'); }, hasAlt: true, alt: 'Not Now', runAlt: () => { this.set({ rpHello: false }); this.toast('It is under Factory, Repositories, when you want it.'); }, bg: 'var(--info-bg)', edge: 'var(--info-edge)', tone: 'var(--info)' } : old()));
    if (S.rpAlone) return;
    const T = this.TASKS, K = this.TICKETS;
    T[58] = { title: 'Right currency on refund receipts', repo: 'payments', stage: 1, line: 'Changing the receipt', people: ['B'], passed: 0, failed: 0, when: '9 min', size: 'Small', ticket: 'CRT-840', checks: ['A receipt has the currency of the card', 'Older receipts stay as they are'], goal: 'A guest who pays in another currency sees it on the receipt of a refund.' };
    T[59] = { title: 'Total is wrong with a deposit', repo: 'orders', stage: 1, line: 'Looking at the order page', people: ['B'], passed: 0, failed: 0, when: '14 min', size: 'Small', ticket: 'CRT-846', checks: ['The deposit is taken off once'], goal: 'An order with a deposit shows what is left to pay.', hidden: !S.rpWrong };
    T[64] = { title: 'Bigger type on the kitchen list', repo: 'kitchen-screen', stage: 2, line: 'Looking at it on the real screen size', people: ['T'], passed: 1, failed: 0, when: '6 min', size: 'Small', ticket: 'CRT-851', checks: ['Dishes read well from two metres', 'Eight orders fit on one screen'], goal: 'Cooks read the list from where they stand.' };
    T[61] = { title: 'An event for a cancelled order', repo: 'shared-contracts', parent: 57, stage: 1, line: 'Adding OrderCancelled', people: ['B'], passed: 0, failed: 0, when: '2 min', size: 'Small', ticket: 'CRT-831', checks: ['OrderCancelled is in the package', 'Nobody who reads the old events breaks'], goal: 'Everybody who follows an order can hear that it was cancelled.', hidden: true };
    T[62] = { title: 'Cancel until the kitchen starts', repo: 'orders', parent: 57, after: 61, stage: 0, size: 'Medium', ticket: 'CRT-832', when: '', checks: ['A guest cancels before cooking starts', 'An order being cooked cannot be cancelled', 'A cancelled order is refunded in full'], goal: 'A guest cancels an order, and is paid back.', hidden: true };
    T[63] = { title: 'Take a cancelled order off the screen', repo: 'kitchen-screen', parent: 57, after: 61, stage: 0, size: 'Small', ticket: 'CRT-833', when: '', checks: ['It leaves the screen at once'], goal: 'The kitchen does not cook what nobody wants.', hidden: true };
    T[47].repo = 'notify';
    const tk = (id, epic, o) => { const t = T[id]; K[t.ticket] = Object.assign({ title: t.title, status: t.stage ? 'In Progress' : 'To Do', stage: t.stage, mine: true, task: id, type: 'Sub-task', priority: 'Medium', assignee: 'You', reporter: 'You', sprint: 'Sprint 31', updated: 'today', body: [t.goal], criteria: t.checks, touches: [], files: [], links: [{ k: 'Sub-task of', v: 'CRT-820 Guests can cancel an order', st: 'In Progress' }], comments: [] }, o || {}); };
    [61, 62, 63].forEach((id) => tk(id, 'CRT-820'));
    tk(58, 'CRT-810 Refunds', { type: 'Bug', reporter: 'Noor Bakr', links: [], body: ['A guest paid in Swiss francs. The receipt of the refund says euros. The amount is right.'] });
    tk(59, '', { type: 'Bug', reporter: 'Ida Holm', links: [], body: ['The order page shows 32.00 to pay. With the deposit of 10.00 taken off once it should be 42.00.'] });
    tk(64, '', { type: 'Story', reporter: 'Sam Okoro', links: [], body: ['The list is read from two metres away.'] });
    const order = [53, 47, 57, 61, 62, 63, 59, 58, 50, 49, 64, 45, 44].concat(this.ORDER.filter((id) => ![53, 47, 57, 50, 49, 45, 44].includes(id)));
    Object.defineProperty(this, 'ORDER', { configurable: true, get: () => order });
    this.PEOPLE += '|Architect';
    // One checkout for each task, named by its repository too: the branch may be called the same in two of them.
    const repoOf = (p) => (typeof p === 'number' && this.TASKS[p] && this.TASKS[p].repo) || 'orders';
    this.rpRepoOf = repoOf;
    wrap('task', (old, id) => {
      const t = old(id), S = this.state, st = S.rpStage;
      if (id === 47) return Object.assign({}, t, S.rpOk719 ? { stage: 1, line: 'Writing the email', people: ['B'], when: 'now' } : { after: S.rp719 ? 0 : 52, line: '', ask: S.rp719 ? { kind: 'answer', q: 'Two things are open in its brief', why: 'customer-data could not be read, and nobody is seen reading the queue guest-mail.', answers: ['Open the Brief'], full: ['Open the Brief'] } : null });
      if (id === 57 && st === 'waits') return Object.assign({}, t, { hidden: false, tag: '', when: '8 min', ask: { kind: 'go-ahead', q: 'Three repositories change. Is the brief right?', why: 'shared-contracts first, then orders and kitchen-screen. customer-data could not be read; nothing depends on it.', answers: ['Approve, Make 3 Sub-tasks'], full: ['Approve, Make 3 Sub-tasks', 'Open the Brief'] } });
      if (id === 57 && st === 'split') return Object.assign({}, t, { hidden: false, stage: 1, tag: '', when: '2 min', line: '3 sub-tasks, shared-contracts first', total: 3, passed: 0, people: [] });
      if (S.rpWrong && id === 59 && !(S.rpMoved || {})['CRT-846']) return Object.assign({}, t, { when: '3 min', ask: { kind: 'decision', q: 'This belongs in payments. Move it?', why: 'The wrong total comes from POST /charges. What was written in orders is kept until the work in payments has landed.', answers: ['Move It'], full: ['Move It to payments', 'It Needs Both', 'Open It'] } });
      if (id === 59 && (S.rpMoved || {})['CRT-846'] === 'payments') return Object.assign({}, t, { repo: 'payments', line: 'Starts when a Builder is free', people: [], stage: 0 });
      if (id === 58 && S.rpNew && !this.rpWorks('payments')) return Object.assign({}, t, { stage: 0, people: [], when: '5 min', line: '' , ask: { kind: 'go-ahead', q: 'First work in payments. Let the team work there?', why: 'Its copy, commands and team are on the page of the task.', answers: ['Open'], full: ['Open'] } });
      if (id === 58 && S.rpNew === false) return Object.assign({}, t, { line: 'Making its worktree', when: 'now' });
      return t;
    });
    const mirrors = this.MIRRORS;
    const vis = () => { K['CRT-840'].status = this.state.rpNew && !this.rpWorks('payments') ? 'To Do' : 'In Progress'; K['CRT-820'].status = this.state.rpStage === 'split' ? 'In Progress' : 'To Do'; this.MIRRORS = this.state.rpStage ? mirrors.filter((k) => k !== 'CRT-820') : mirrors; const sp = this.state.rpStage === 'split', w = this.state.rpStage === 'waits'; [61, 62, 63].forEach((id) => { this.TASKS[id].hidden = !sp; }); this.TASKS[57].hidden = !(sp || w); };
    vis();
    wrap('answer', (old, id, label) => {
      if (label === 'Open the Brief' || (label === 'Open' && id === 58) || label === 'Open It') return this.openTask(id);
      if (id === 57) return this.rpSplit();
      if (id === 59) { this.rpSet('rpMoved', { 'CRT-846': label === 'It Needs Both' ? 'both' : 'payments' }); return this.toast(label === 'It Needs Both' ? 'Two sub-tasks, one in each repository.' : 'CRT-846 goes on in payments.', () => this.rpSet('rpMoved', { 'CRT-846': null })); }
      return old(id, label);
    });
    wrap('openTicket', (old, key) => (key === 'CRT-820' && this.state.rpStage ? this.openTask(57) : old(key)));
    this.hand = () => { this.set({ rpStage: 'waits', at: 'task', task: 57, tview: 'overview', menu: null }); this.toast('CRT-820 is handed to the team. The Architect wrote its brief.', () => this.set({ rpStage: null, at: 'work' })); };
    wrap('vCard', (old, id) => {
      const c = old(id), t = this.task(id), r = t.repo || 'orders', away = r !== 'orders', sub = !!t.parent, wait = t.after && t.stage === 0 && this.task(t.after).stage < 4 ? t.after : 0;
      const n = id === 57 && this.state.rpStage === 'split' ? { hasSegs: true, count: '0/3', countTip: '0 of 3 sub-tasks done', p1: '0%', p2: '0%', hasTag: false, hasCode: false } : {};
      return Object.assign(c, n, { hasWhere: (away || sub) && t.stage < 4, where: r, isSub: sub, parent: sub ? this.ref(t.parent) : '', parentTip: sub ? 'Sub-task of ' + this.ref(t.parent) + ' ' + this.task(t.parent).title : '', openParent: (e) => { e.stopPropagation(); this.openTask(t.parent); }, clamp: away || sub ? '1' : c.clamp, hasUpd: c.hasUpd && !(away || sub), hasWait: !!wait && !c.hasAsk, waitFor: wait ? 'Waits for ' + this.ref(wait) : '', waitTip: wait ? 'Starts when ' + this.ref(wait) + ' ' + this.task(wait).title + ' has landed' : '', hasLine: c.hasLine && !wait, codeTip: String(c.codeTip || '').replace('In worktree ', 'In worktree ' + r + '.worktrees/') });
    });
    wrap('vBoard', (old) => {
      vis(); const r = old(), f = this.state.rpOnly; if (!f) return r;
      const keep = (c) => { const m = /^t(\d+)$/.exec(String(c.key)); if (!m) return f === 'orders'; const id = +m[1]; return repoOf(id) === f || (id === 57 && [61, 62, 63].some((x) => !this.TASKS[x].hidden && repoOf(x) === f)); };
      r.cols.forEach((col, i) => { col.cards = col.cards.filter(keep); col.count = String(col.cards.length); col.cards.forEach((c, n) => { c.row = n; }); col.note = ''; col.hasAside = false; });
      return r;
    });
    wrap('vOne', (old) => {
      const r = old(), S = this.state, id = S.at === 'task' ? S.task : (this.TICKETS[S.ticket] || {}).task; if (!r.o || !id || !this.TASKS[id]) return r;
      const t = this.task(id), key = t.ticket; if (!t.repo && !t.parent && id !== 57) return r;
      const rep = t.repo, base = { isOk: false, isBad: false, isYou: false, isNow: false, isNone: true };
      if (id === 57 && S.rpStage === 'split') { r.o.ovw = r.o.ovw.slice(0, 1).map((w) => { const x = '**shared-contracts** is being built. The other two start when it has landed.'; return Object.assign({}, w, { raw: x, parts: this.rd(x), hasGo: false, isYou: false, isNone: true }); }); Object.assign(r.o, { hasWho: false, noWho: true, whoName: 'In its sub-tasks', whoC: 'var(--sec)', started: 'Today, 14:20', spent: '$0.40' }); }
      if (this.needsYou(id) && this.RP_BRIEFS[key]) r.o.ovw = [];
      const line = (label, text, o) => Object.assign({}, base, { mk: 'w:' + label, mm: 'wm:' + label, mt: 'wt:' + label, ms: text, mv: 'none', label, text, title: text, tip: '', c: 'var(--fg)', ff: 'inherit', fs: '13px', hasGo: false, noGo: true, hasSub: false, sub: '', canOff: false, off: this.noop, offLabel: '' }, o || {});
      const more = [];
      if (rep && id !== 57) more.push(line('Repository', rep, { hasGo: true, noGo: false, c: 'var(--link)', tip: 'Open ' + rep, go: () => this.rpOpen(rep) }));
      if (t.parent && t.stage === 0) r.o.ovw = r.o.ovw.slice(0, 1).map((w) => { const x = 'Starts by itself when ' + this.ref(t.after) + ' has landed in ' + this.task(t.after).repo + '.'; return Object.assign({}, w, { raw: x, parts: this.rd(x) }); });
      const rest = (r.o.work || []).filter((w) => w.label !== 'Repository').map((w) => (w.label === 'Branch' && t.stage > 0 ? Object.assign({}, w, { text: this.rwBranch(id), title: this.rwBranch(id) + ', in ' + this.rwFolder(id) }) : w));
      return Object.assign(r, { o: Object.assign(r.o, { work: more.concat(id === 57 ? [] : rest), hasWork: true, noWork: id === 57, noWorkText: S.rpStage === 'split' ? 'In its three sub-tasks, one repository each.' : 'Not started. Each repository gets a sub-task.', acts: r.o.acts }) });
    });
    wrap('vTask', (old) => { const r = old(), id = this.state.task, rep = repoOf(id); if (r.th && r.th.hasTree && rep !== 'orders') Object.assign(r.th, { tree: rep, treeTip: 'This tab works in ' + rep + '.worktrees/' + r.th.ref + '. Files, changes, runs and the terminal you open here are the task\u2019s.' }); if (id === 57 && r.th) r.th.hasTree = false; return r; });
    wrap('vLimits', (old) => { const r = old(), S = this.state, rep = S.at === 'task' ? repoOf(S.task) : 'orders'; if (r.sb && S.at === 'task' && S.task === 57) r.sb.crumbs = r.sb.crumbs.slice(0, 1); if (r.sb && rep !== 'orders' && r.sb.crumbs.length > 1) r.sb.crumbs = r.sb.crumbs.map((c, i) => Object.assign({}, c, i === 0 ? { t: rep } : i === 1 ? { t: rep + '.worktrees' } : {})); return r; });
    wrap('vFactory', (old) => { const r = old(), t = r.fac.team; const on = (x) => ({ on: this.rich(x), onC: 'inherit' }); if (t && t.length === 4) r.fac.team = [t[0], Object.assign({}, t[0], { who: this.who('A'), name: 'Architect', edit: false, show: true, canCount: false, fixCount: true, on: this.rich('Repositories and briefs'), onC: 'var(--sec)' }), Object.assign({}, t[1], on('#48 #49 CRT-840')), Object.assign({}, t[2], on('CRT-741 CRT-851')), t[3]]; return r; });
    wrap('rwHasTree', (old, id) => (id === 57 ? false : old(id)));
    wrap('rwFolder', (old, p) => (repoOf(p) === 'orders' ? old(p) : repoOf(p) + '.worktrees/' + (this.task(p).ticket || 'task-' + p)));
    wrap('rwWhere', (old, p) => (repoOf(p) === 'orders' ? old(p) : repoOf(p) + ', ' + this.ref(p)));
    wrap('rwConf', (old, id, p) => { const c = old(id, p), n = { payments: 'Payments API', 'kitchen-screen': 'Kitchen Screen', 'shared-contracts': 'Contract Tests' }[repoOf(p)]; return n && c.id === 'api' ? Object.assign({}, c, { name: n }) : c; });
    wrap('rwBranch', (old, p) => (p === 58 ? 'fix/CRT-840-receipt-currency' : p === 64 ? 'feature/CRT-851-type-size' : old(p)));
    wrap('vRun', (old) => {
      const r = old(); if (!r.rw || !r.rw.bar) return r; const tab = this.rwTabPlace(), rep = repoOf(tab);
      Object.assign(r.rw, { hasRepo: rep !== 'orders', repo: rep, repoTip: 'You are in ' + this.rwFolder(tab) + '. The window is still orders' });
      const known = [], ids = Object.keys(this.TASKS).map(Number), refOf = (p) => { const id = ids.find((x) => this.ref(x) === p.ref); return p.hasRef && id ? repoOf(id) : 'orders'; };
      const all = r.rw.places || []; all.forEach((p) => { const n = refOf(p); if (!known.includes(n)) known.push(n); p._r = n; if (!p.hasRef) p.title = 'main, your own checkout'; });
      if (known.length > 1) r.rw.places = known.flatMap((n) => all.filter((p) => p._r === n).map((p, i) => Object.assign(p, { hasHead: i === 0, head: n })));
      return r;
    });
    wrap('componentDidMount', (old) => { old(); if (this.state.rpDemo) setTimeout(() => { const el = document.querySelector(this.state.rpDemo); if (el) el.click(); }, 60); });
  }
  rpBegun = this.rpBegin();
