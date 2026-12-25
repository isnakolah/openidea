  /* ---------- the editor, Debug and a Database console ---------- */
  SOURCES() {
    const pos = this.state.pos, cmp = pos < 3 ? '>' : '>=', more = pos === 4;
    return [
      { lang: 'cs', first: 48, added: [57, 58, 59], changed: [63], lines: [
        'namespace Trattoria.Orders;', '', 'public sealed class OrderService(IShops shops, IClock clock, IOrders orders)', '{', '',
        '    /// <summary>Places an order, or says why it cannot be placed.</summary>', '    public Result<Order> Place(NewOrder order)', '    {',
        '        var shop = shops.Get(order.ShopId);', '        var now = clock.Now;', '        if (now ' + cmp + ' shop.ClosesAt)',
        more ? '            return Refuse("Shop is closed", shop.NextOpening(now));' : '            return Refuse("Shop is closed");',
        '        if (shop.IsAway)', '            return Refuse("Shop is away");', '', '        return Accept(order, now);', '    }', '',
        '    private Result<Order> Accept(NewOrder order, TimeOnly at)', '    {', '        var saved = orders.Add(order, at);', '        return Result<Order>.Accepted(saved);', '    }'] },
      { lang: 'cs', first: 20, added: more ? [30, 31, 32, 33] : [], changed: [], lines: [
        'public sealed record Shop', '{', '    public int Id { get; init; }', '    public string Name { get; init; } = "";', '', '    public TimeOnly OpensAt { get; init; }', '', '',
        '    public TimeOnly ClosesAt { get; init; }', ''].concat(more ? ['    /// <summary>The next time the shop opens, seen from now.</summary>', '    public TimeOnly NextOpening(TimeOnly now) =>', '        now < OpensAt ? OpensAt : Tomorrow.OpensAt;', ''] : []).concat(['    public bool IsAway { get; init; }', '}']) },
      { lang: 'http', first: 14, added: [26, 27, 28, 29, 30, 31, 32], changed: [24], lines: [
        '### 2. While the shop is open', 'POST {{host}}/orders', 'X-Test-Clock: 12:30', '', '> expect status 201', '', '', '',
        '### 3. After closing', 'POST {{host}}/orders', 'X-Test-Clock: 22:30', '', '### 4. At closing time', 'POST {{host}}/orders', 'X-Test-Clock: 22:00', '', '> expect status 409', '> expect body.reason "Shop is closed"', '',
        '### 5. The guest sees it', 'GET {{host}}/orders/latest'] },
    ];
  }
  vTools() {
    const S = this.state, isFile = S.at === 'file', debug = isFile && S.bottom === 'debug';
    const f = this.SOURCES()[debug ? 0 : S.openFile] || this.SOURCES()[0];
    const inlay = { 56: 'shop: Shop {Trattoria Nove}', 57: 'now: 22:00:00', 58: 'now: 22:00:00   shop.ClosesAt: 22:00:00' };
    const lines = f.lines.map((src, i) => {
      const n = f.first + i, exec = debug && n === 58, bp = debug && n === 58;
      return { n, toks: this.toks(src, f.lang), bg: exec ? 'var(--dbg)' : 'transparent', nC: 'var(--ln)', bp, noBp: !bp,
        vcs: S.pos === 0 ? 'transparent' : f.added.includes(n) ? 'var(--g-add)' : f.changed.includes(n) ? 'var(--v-mod)' : 'transparent',
        hasInlay: debug && !!inlay[n], inlay: inlay[n] || '' };
    });
    const tOn = { on: 'true', bg: 'var(--tb-press)', fg: 'var(--strong)' }, tOff = { on: 'false', bg: 'transparent', fg: 'var(--sec)' };
    const vars = S.dbgTab !== 'console';
    const V = (name, type, val, o) => Object.assign({ name, type, val, pad: '8px', tree: false, rot: '0deg', watch: false, bg: 'transparent', nameC: 'var(--pr)', valC: 'var(--fg)' }, o || {});
    const expr = S.expr === undefined ? '' : S.expr;
    const fixed = S.pos >= 3;
    return {
      isFile, isConsole: S.at === 'console', hasBottom: debug,
      ed: { lines, fromTask: S.pos > 0, editThere: () => this.toast('The window switches to the task\u2019s worktree. Your own checkout is left as it is.') },
      dbg: {
        act: () => this.toast('The session runs on the task\u2019s test server. Stepping works as in any debug session.'), stop: () => this.set({ bottom: null }),
        tabs: [Object.assign({ label: 'Threads & Variables', go: () => this.set({ dbgTab: 'vars' }) }, vars ? tOn : tOff), Object.assign({ label: 'Console', go: () => this.set({ dbgTab: 'console' }) }, vars ? tOff : tOn)],
        isVars: vars, isConsole: !vars, expr, typeExpr: (e) => this.set({ expr: e.target.value }),
        frames: [['Place:58', 'OrderService', true], ['Post:31', 'OrdersController'], ['Invoke:22', 'TestClockMiddleware'], ['14 more frames', '', false, true]].map(([name, where, sel, lib]) => ({ name, where, bg: sel ? 'var(--sel-off)' : 'none', c: lib ? 'var(--muted)' : 'var(--fg)', pick: this.noop })),
        vars: [
          V('now ' + (fixed ? '>=' : '>') + ' shop.ClosesAt', '{bool}', fixed ? 'true' : 'false', { watch: true, bg: fixed ? 'var(--ok-bg)' : 'var(--bad-bg)', nameC: 'var(--fg)', valC: 'var(--kw)' }),
          V('this', '{OrderService}', '', { tree: true }),
          V('order', '{NewOrder}', 'shop 7, 2 items', { tree: true }),
          V('shop', '{Shop}', 'Trattoria Nove', { tree: true, rot: '90deg' }),
          V('ClosesAt', '{TimeOnly}', '22:00:00', { pad: '28px', valC: 'var(--nu)' }),
          V('IsAway', '{bool}', 'false', { pad: '28px', valC: 'var(--kw)' }),
          V('now', '{TimeOnly}', '22:00:00', { valC: 'var(--nu)' }),
        ],
        out: [{ t: 'Connected to the test server of CRT-733 (port 5080).', c: 'var(--muted)' }, { t: 'info: POST /orders, X-Test-Clock 22:00', c: 'var(--fg)' }, { t: 'info: Placing an order for shop 7 (Trattoria Nove, closes 22:00)', c: 'var(--fg)' }, { t: 'Breakpoint reached: OrderService.cs, line 58', c: 'var(--info)' }],
      },
      db: {
        run: () => this.toast('3 rows retrieved in 12 ms.'), tx: (e) => this.openMenu(e, 'Transaction mode', [this.item('Auto', null, { checked: true }), this.item('Manual', null)]),
        sql: ['select id, shop_id, placed_at, state, refused_reason', 'from orders', "where shop_id = 7 and placed_at >= '2026-12-22'", 'order by placed_at;'].map((src, i) => ({ n: i + 1, mark: i === 0, plain: i !== 0, toks: this.toks(src, 'sql') })),
        sum: '3 rows, 12 ms',
        rows: [
          { n: 1, id: 4181, shop: 7, at: '2026-12-22 12:30:00', state: 'placed', why: null },
          { n: 2, id: 4182, shop: 7, at: '2026-12-22 22:30:00', state: 'refused', why: 'Shop is closed' },
          { n: 3, id: 4183, shop: 7, at: '2026-12-22 22:00:00', state: fixed ? 'refused' : 'placed', why: fixed ? 'Shop is closed' : null, mark: !fixed },
        ].map((r) => Object.assign(r, { bg: r.mark ? 'var(--bad-bg)' : 'transparent', stateC: r.mark ? 'var(--bad)' : 'var(--fg)', why: r.why || '<null>', whyC: r.why ? 'var(--st)' : 'var(--muted)', whyS: r.why ? 'normal' : 'italic' })),
        hasNote: !fixed, note: 'Row 3 was placed at 22:00:00, the moment the shop closes. It should have been refused.',
      },
    };
  }
