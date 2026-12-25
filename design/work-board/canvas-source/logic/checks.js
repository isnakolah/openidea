  /* ---------- checks: the test run and coverage ---------- */
  TESTS = {
    open: { name: 'Accepts_an_order_when_open', time: '12 ms', n: 61, src: ['[Fact]', 'public void Accepts_an_order_when_open()', '{', '    clock.Now = new TimeOnly(12, 30);', '    var result = service.Place(AnOrder());', '    Assert.True(result.IsAccepted);', '}'], proves: 2 },
    after: { name: 'Refuses_an_order_after_closing', time: '3 ms', n: 90, isNew: true, src: ['[Fact]', 'public void Refuses_an_order_after_closing()', '{', '    clock.Now = new TimeOnly(22, 30);', '    var result = service.Place(AnOrder());', '    Assert.Equal("Shop is closed", result.Reason);', '}'], proves: 0 },
    closing: { name: 'Refuses_an_order_at_closing_time', time: '4 ms', n: 98, isNew: true, src: ['[Fact]', 'public void Refuses_an_order_at_closing_time()', '{', '    clock.Now = new TimeOnly(22, 0);', '    var result = service.Place(AnOrder());', '    Assert.Equal("Shop is closed", result.Reason);', '}'], proves: 1 },
    away: { name: 'Refuses_an_order_when_away', time: '2 ms', n: 74, src: ['[Fact]', 'public void Refuses_an_order_when_away()', '{', '    shop = shop with { IsAway = true };', '    var result = service.Place(AnOrder());', '    Assert.Equal("Shop is away", result.Reason);', '}'] },
    opens: { name: 'Says_when_the_shop_opens_again', time: '3 ms', n: 106, isNew: true, src: ['[Fact]', 'public void Says_when_the_shop_opens_again()', '{', '    clock.Now = new TimeOnly(22, 30);', '    var result = service.Place(AnOrder());', '    Assert.Equal(new TimeOnly(11, 0), result.OpensAt);', '}'], proves: 3 },
  };
  testCount() { const p = this.state.pos; return p === 4 ? 313 : 312; }
  vChecks() {
    const S = this.state, pos = S.pos, failing = pos === 2;
    const tOn = { on: 'true', bg: 'var(--tb-sel)', fg: 'var(--strong)' }, tOff = { on: 'false', bg: 'transparent', fg: 'var(--muted)' };
    const isCov = S.check === 'coverage', total = this.testCount();
    const keys = ['open', 'after', 'closing', 'away'].concat(pos === 4 ? ['opens'] : []);
    const cur = keys.indexOf(S.test) >= 0 ? S.test : 'closing';
    const st = (k) => (failing && k === 'closing' ? 'bad' : 'ok');
    const flags = (s) => ({ isOk: s === 'ok', isBad: s === 'bad', isNone: s === 'none' });
    const showPassed = S.showPassed !== false;
    const tree = [Object.assign({ isGroup: true, name: 'OrderServiceShould', time: failing ? '13 passed, 1 failed' : (pos === 4 ? '15' : '14') + ' tests', pad: '4px', rot: '90deg', bg: 'none', c: 'var(--fg)', sel: 'false', pick: this.noop, isNew: false }, flags(failing ? 'bad' : 'ok'))];
    keys.forEach((k) => { const t = this.TESTS[k], s = st(k); if (!showPassed && s === 'ok') return; tree.push(Object.assign({ isGroup: false, name: t.name, time: t.time, pad: '24px', rot: '0deg', bg: k === cur ? 'var(--sel-off)' : 'none', c: s === 'bad' ? 'var(--bad)' : 'var(--fg)', sel: k === cur ? 'true' : 'false', isNew: !!t.isNew, pick: () => this.set({ test: k }) }, flags(s))); });
    if (showPassed) {
      tree.push(Object.assign({ isGroup: false, name: (pos === 4 ? 10 : 10) + ' more', time: '', pad: '24px', rot: '0deg', bg: 'none', c: 'var(--muted)', sel: 'false', isNew: false, pick: this.noop }, flags('ok')));
      [['ShopShould', pos === 4 ? '11 tests' : '9 tests'], ['MenuServiceShould', '22 tests'], ['BookingServiceShould', '31 tests'], ['CheckoutShould', '18 tests'], ['28 more classes', '218 tests']].forEach(([name, time]) => tree.push(Object.assign({ isGroup: true, name, time, pad: '4px', rot: '0deg', bg: 'none', c: name.indexOf('more') > 0 ? 'var(--muted)' : 'var(--fg)', sel: 'false', isNew: false, pick: this.noop }, flags('ok'))));
    }
    const t = this.TESTS[cur], bad = st(cur) === 'bad';
    const tv = Object.assign({ name: t.name, time: t.time, failed: bad, expected: '"Shop is closed"', actual: 'null', at: 'OrderServiceShould.cs:' + (t.n + 5),
      hasProves: t.proves !== undefined, proves: t.proves !== undefined ? this.HERO_CHECKS[t.proves] : '',
      lines: t.src.map((src, i) => ({ n: t.n + i, toks: this.toks('    ' + src, 'cs'), bg: bad && i === 5 ? 'color-mix(in srgb, var(--bad) 14%, transparent)' : 'transparent' })),
      out: bad ? 'Assert.Equal() Failure: values differ. Failed in 4 ms.' : 'Passed in ' + t.time + '.' }, flags(st(cur)));
    // Coverage
    const part = failing;
    const C = [
      { name: 'src', isDir: true, pad: '12px', line: failing ? '87% (1 913/2 199)' : '87% (1 914/2 199)', branch: '79% (402/509)' },
      { name: 'Orders', isDir: true, pad: '28px', line: failing ? '93% (211/227)' : '93% (212/227)', branch: '88% (51/58)' },
      { key: 'svc', name: 'OrderService.cs', pad: '44px', changed: true, line: part ? '95% (41/43)' : '98% (42/43)', branch: part ? '90% (9/10)' : '100% (10/10)' },
      { key: 'ctl', name: 'OrdersController.cs', pad: '44px', line: '91% (62/68)', branch: '83% (10/12)' },
      { name: 'Shops', isDir: true, pad: '28px', line: '90% (118/131)', branch: '81% (22/27)' },
      { key: 'shop', name: 'Shop.cs', pad: '44px', changed: pos === 4, line: pos === 4 ? '96% (27/28)' : '96% (24/25)', branch: pos === 4 ? '75% (3/4)' : '100% (2/2)' },
      { name: 'Menu', isDir: true, pad: '28px', line: '84% (310/369)', branch: '72% (88/122)' },
      { name: 'Bookings', isDir: true, pad: '28px', line: '86% (455/529)', branch: '78% (120/154)' },
    ];
    const cf = S.covFile === 'shop' && pos === 4 ? 'shop' : 'svc';
    const g = (c) => (c === 'ok' ? 'var(--g-add)' : c === 'part' ? 'var(--warn)' : c === 'bad' ? 'var(--bad)' : 'transparent');
    const cmp = pos < 3 ? '>' : '>=';
    const svcLines = [[54, '    public Result<Order> Place(NewOrder order)', ''], [55, '    {', ''], [56, '        var shop = shops.Get(order.ShopId);', 'ok'], [57, '        var now = clock.Now;', 'ok'], [58, '        if (now ' + cmp + ' shop.ClosesAt)', part ? 'part' : 'ok'], [59, pos === 4 ? '            return Refuse("Shop is closed", shop.NextOpening(now));' : '            return Refuse("Shop is closed");', 'ok'], [60, '        if (shop.IsAway)', 'ok'], [61, '            return Refuse("Shop is away");', 'ok'], [62, '', ''], [63, '        return Accept(order, now);', 'ok'], [64, '    }', '']];
    const shopLines = [[28, '    public TimeOnly ClosesAt { get; init; }', 'ok'], [29, '', ''], [30, '    /// <summary>The next time the shop opens, seen from now.</summary>', ''], [31, '    public TimeOnly NextOpening(TimeOnly now) =>', 'ok'], [32, '        now < OpensAt ? OpensAt : Tomorrow.OpensAt;', 'part'], [33, '', ''], [34, '    public bool IsAway { get; init; }', 'ok']];
    const L = cf === 'shop' ? shopLines : svcLines;
    return { ck: {
      isTests: !isCov, isCov,
      segTests: Object.assign({ label: 'Tests', count: failing ? '1 failed' : String(total), countC: failing ? 'var(--bad)' : 'var(--muted)', go: () => this.set({ check: 'tests' }) }, isCov ? tOff : tOn, { fg: isCov ? 'var(--sec)' : 'var(--strong)' }),
      segCov: Object.assign({ label: 'Coverage', count: part ? '92%' : '100%', countC: 'var(--muted)', go: () => this.set({ check: 'coverage' }) }, isCov ? tOn : tOff, { fg: isCov ? 'var(--strong)' : 'var(--sec)' }),
      passed: showPassed ? tOn : tOff, togglePassed: () => this.set({ showPassed: !showPassed }),
      rerun: () => this.toast('The Tester runs them again in the task\u2019s worktree.'),
      sum: isCov ? (part ? '92% of changed lines, 1 branch missed' : '100% of changed lines') : failing ? (total - 1) + ' passed, 1 failed' : total + ' passed', sumC: failing && !isCov ? 'var(--bad)' : 'var(--sec)',
      by: isCov ? 'whole project 87%' : 'Tester, ' + (pos === 2 ? '14:36' : pos === 4 ? '15:21' : '14:51') + ', 4.2 s',
      tree, t: tv, toOverview: () => this.set({ tview: 'overview' }), source: () => this.set({ at: 'file', openFile: 0, bottom: null }), debug: this.debugStep,
      cov: C.map((r) => ({ name: r.name, isDir: !!r.isDir, isFile: !r.isDir, pad: r.pad, line: r.line, branch: r.branch, changed: !!r.changed, c: r.isDir ? 'var(--fg)' : 'var(--fg)', bg: r.key === cf ? 'var(--sel-off)' : 'transparent', pick: r.key === 'svc' || (r.key === 'shop' && pos === 4) ? () => this.set({ covFile: r.key }) : this.noop })),
      cf: { name: cf === 'shop' ? 'Shop.cs' : 'OrderService.cs', sum: cf === 'shop' ? 'changed lines 2 of 2, 1 branch of 2' : part ? 'changed lines 4 of 4, 1 branch of 2' : 'changed lines 4 of 4, every branch',
        lines: L.map(([n, src, c]) => ({ n, toks: this.toks(src, 'cs'), cov: g(c), bg: 'transparent' })),
        hasNote: cf === 'shop' || part, note: cf === 'shop' ? 'Line 32: no test places an order before the shop opens, so the first branch never runs.' : 'Line 58: no test reaches it at exactly 22:00 with the right answer yet, so one branch is missed.' },
    } };
  }
