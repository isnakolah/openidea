  /* ---------- flows: the HTTP client's API flow ---------- */
  METHOD = { GET: 'var(--info)', POST: 'var(--ok)', PUT: 'var(--warn)', DELETE: 'var(--bad)' };
  vFlows() {
    const S = this.state, pos = S.pos, failing = pos === 2, more = pos === 4;
    const flags = (s) => ({ isOk: s === 'ok', isBad: s === 'bad', isNone: s === 'none' });
    const STEPS = [
      { name: 'Sign in as a guest', m: 'POST', path: '/sessions', code: '200', ms: 48, clock: null },
      { name: 'While the shop is open', m: 'POST', path: '/orders', code: '201', ms: 62, clock: '12:30' },
      { name: 'After closing', m: 'POST', path: '/orders', code: '409', ms: 21, clock: '22:30' },
      { name: 'At closing time', m: 'POST', path: '/orders', code: failing ? '201' : '409', ms: failing ? 58 : 19, clock: '22:00', bad: failing },
      { name: 'The guest sees it', m: 'GET', path: '/orders/latest', code: '200', ms: 14, clock: null, skip: failing },
      { name: 'Clean up', m: 'DELETE', path: '/orders/{id}', code: '204', ms: 17, clock: null, skip: failing },
    ];
    const i = Math.max(0, Math.min(S.step, 5)), s = STEPS[i];
    const st = (x) => (x.skip ? 'none' : x.bad ? 'bad' : 'ok');
    const total = STEPS.filter((x) => !x.skip).reduce((n, x) => n + x.ms, 0);
    const refused = s.code === '409', created = s.code === '201';
    const J = (lines) => lines.map((src, n) => ({ n: n + 1, toks: this.toks(src, 'json'), bg: 'transparent' }));
    const Hh = (lines) => lines.map((src, n) => ({ n: n + 1, toks: this.toks(src, 'http'), bg: 'transparent' }));
    const Q = (lines) => lines.map((src, n) => ({ n: n + 1, toks: this.toks(src, 'sql'), bg: 'transparent' }));
    const req = s.m === 'POST' && s.path === '/orders' ? Hh(['POST {{host}}/orders', 'Authorization: Bearer {{token}}', 'X-Test-Clock: ' + s.clock, '', '{ "shopId": 7, "items": [{ "dish": "margherita", "count": 2 }] }'])
      : s.path === '/sessions' ? Hh(['POST {{host}}/sessions', '', '{ "phone": "+45 55 01 02 03" }']) : Hh([s.m + ' {{host}}' + s.path, 'Authorization: Bearer {{token}}']);
    const res = refused ? J(more ? ['{', '  "reason": "Shop is closed",', '  "opensAt": "11:00"', '}'] : ['{', '  "reason": "Shop is closed"', '}'])
      : created ? J(['{', '  "id": 4183,', '  "state": "placed",', '  "readyAt": "' + (s.clock === '22:00' ? '22:25' : '12:55') + '"', '}'])
      : s.path === '/sessions' ? J(['{', '  "token": "eyJhbGciOi\u2026",', '  "guest": 912', '}']) : s.m === 'GET' ? J(['{', '  "id": 4182,', '  "state": "placed"', '}']) : J(['']);
    const sql = s.path === '/sessions' ? Q(["select id from guests where phone = $1;"]) : s.m === 'GET' ? Q(['select id, state from orders', 'where guest_id = $1 order by placed_at desc limit 1;']) : s.m === 'DELETE' ? Q(['delete from orders where id = $1;'])
      : created ? Q(['select id, closes_at, is_away from shops where id = $1;', "insert into orders (shop_id, placed_at, state) values ($1, $2, 'placed');"]) : Q(['select id, closes_at, is_away from shops where id = $1;']);
    const checks = s.m === 'POST' && s.path === '/orders' && s.clock !== '12:30' ? [{ text: 'status is 409', s: s.bad ? 'bad' : 'ok' }, { text: 'body.reason is "Shop is closed"', s: s.bad ? 'bad' : 'ok' }].concat(more ? [{ text: 'body.opensAt is "11:00"', s: 'ok' }] : [])
      : [{ text: 'status is ' + s.code, s: 'ok' }];
    const ms = s.ms, T = (name, a, b, c) => ({ name, x: Math.round(a / ms * 100) + '%', w: Math.max(2, Math.round((b - a) / ms * 100)) + '%', ms: (b - a) + ' ms', c });
    const trace = [T('Sign-in check', 0, Math.round(ms * 0.14), 'var(--t-sign)'), T('OrdersController.Post', Math.round(ms * 0.14), ms, 'var(--t-code)'), T('OrderService.Place', Math.round(ms * 0.2), Math.round(ms * 0.9), 'var(--t-code)'), T('select shops', Math.round(ms * 0.25), Math.round(ms * 0.52), 'var(--t-sql)')].concat(created ? [T('insert orders', Math.round(ms * 0.56), Math.round(ms * 0.86), 'var(--t-sql)')] : []);
    const log = s.m === 'POST' && s.path === '/orders' ? [{ t: (s.clock || '12:30') + ':00.012', lvl: 'INFO', c: 'var(--info)', text: 'Placing an order for shop 7 (Trattoria Nove, closes 22:00)' }, refused ? { t: s.clock + ':00.019', lvl: 'INFO', c: 'var(--info)', text: 'Refused: Shop is closed' } : { t: (s.clock || '12:30') + ':00.051', lvl: s.bad ? 'WARN' : 'INFO', c: s.bad ? 'var(--warn)' : 'var(--info)', text: 'Order 4183 placed' + (s.bad ? ' at closing time' : '') }] : [{ t: '12:30:00.004', lvl: 'INFO', c: 'var(--info)', text: s.m + ' ' + s.path + ' answered ' + s.code }];
    const menu = (label, list, note) => (e) => this.openMenu(e, label, list.map((l, n) => this.item(l, n ? () => this.toast(note) : null, { checked: n === 0 })));
    return { flw: {
      name: 'Place an order', env: 'test', pickFlow: menu('Flow', ['Place an order', 'Book a table', 'Sign in'], 'This task only touches Place an order.'), pickEnv: menu('Environment', ['test', 'local', 'staging'], 'The team runs flows on test.'),
      run: () => this.toast('The Tester runs the flow again in the task\u2019s worktree.'),
      sum: failing ? 'Failed at step 4' : '6 passed, ' + total + ' ms', sumC: failing ? 'var(--bad)' : 'var(--sec)', by: 'Tester, ' + (pos === 2 ? '14:36' : pos === 4 ? '15:21' : '14:51'),
      openFile: () => this.set({ at: 'file', openFile: 2, bottom: null }), endpoints: () => this.toast('Endpoints opens on POST /orders.'), console: this.openConsole,
      debug: this.debugStep, handler: () => this.set({ at: 'file', openFile: 0, bottom: null }), ask: () => this.askLine('Flow step', i + 1),
      steps: STEPS.map((x, n) => Object.assign({ n: n + 1, name: x.name, m: x.m, mc: this.METHOD[x.m], path: x.path, code: x.skip ? '' : x.code, codeC: x.bad ? 'var(--bad)' : 'var(--sec)', ms: x.skip ? '' : x.ms + ' ms', bg: n === i ? 'var(--sel-off)' : 'none', cur: n === i ? 'step' : 'false', dim: x.skip ? 0.6 : 1, pick: () => this.set({ step: n }) }, flags(st(x)))),
      eps: [{ m: 'POST', path: '/orders', note: '3 steps', noteC: 'var(--muted)' }, { m: 'GET', path: '/orders/latest', note: '1 step', noteC: 'var(--muted)' }, { m: 'DELETE', path: '/orders/{id}', note: '1 step', noteC: 'var(--muted)' }, { m: 'POST', path: '/sessions', note: '1 step', noteC: 'var(--muted)' }].map((e) => Object.assign(e, { c: this.METHOD[e.m] })),
      s: { n: i + 1, title: (i + 1) + '. ' + s.name, status: s.skip ? 'Not run' : s.code + ' ' + ({ 200: 'OK', 201: 'Created', 204: 'No Content', 409: 'Conflict' })[s.code], codeC: s.skip ? 'var(--muted)' : s.bad ? 'var(--bad)' : 'var(--ok)', meta: s.skip ? '' : s.ms + ' ms' + (s.clock ? '   clock ' + s.clock : ''),
        notRun: !!s.skip, ran: !s.skip, failed: !!s.bad, expected: '409 Conflict', actual: '201 Created', ms: s.ms + ' ms',
        checks: checks.map((k) => Object.assign({ text: k.text }, flags(k.s))), req, res, sql, trace, log },
    } };
  }
