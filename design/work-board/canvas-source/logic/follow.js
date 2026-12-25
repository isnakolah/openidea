  /* ---------- follow: one place to look into what the team does ---------- */
  // Following is a tab and a line, never a mode of the window. A task is followed, and the member changes under it.
  FL_ICON = {
    edit: '<path d="M10.5 2.75L13.25 5.5L5.75 13H3V10.25L10.5 2.75Z"/>', read: '<path d="M3.5 2.5H9.5L12.5 5.5V13.5H3.5V2.5ZM5.75 7.5H10.25M5.75 10H10.25"/>', run: '<path d="M3 4L7 8L3 12M8 12.5H13"/>',
    tests: '<path d="M2.5 4.5L4 6L6.5 3M2.5 11L4 12.5L6.5 9.5M9 4.5H13.5M9 11H13.5"/>', build: '<path d="M2 12.5H14M3.5 12.5V8.5H7V12.5M7 12.5V4.5H12.5V12.5M9.75 7H9.76M9.75 9.75H9.76"/>', web: '<circle cx="8" cy="8" r="5.75"/><path d="M2.5 8H13.5M8 2.25C5 5.5 5 10.5 8 13.75C11 10.5 11 5.5 8 2.25Z"/>',
    sort: '<path d="M1.5 8H5M11 8H14.5"/><circle cx="8" cy="8" r="3"/>', review: '<path d="M2.5 3H13.5V11H7.5L4.5 13.75V11H2.5V3Z"/>', plan: '<path d="M4 14V2.5M4 3H12.5L10.5 5.75L12.5 8.5H4"/>', ask: '<path d="M3 11.5L4.25 9.75V6.25A3.75 3.75 0 0 1 11.75 6.25V9.75L13 11.5ZM6.5 13.75H9.5"/>',
    wait: '<path d="M4 2.5H12M4 13.5H12M5 2.5V5C5 6.5 6.6 7.2 8 8C9.4 7.2 11 6.5 11 5V2.5M5 13.5V11C5 9.5 6.6 8.8 8 8C9.4 8.8 11 9.5 11 11V13.5"/>', dec: '<path d="M3 8.5L6.25 11.5L13 4.5"/>', say: '<path d="M13 8H3M7 4L3 8L7 12"/>', hand: '<path d="M2.5 8H13M9 4L13 8L9 12"/>', fail: '<path d="M4 4L12 12M12 4L4 12"/>',
    lock: '<path d="M3.5 7H12.5V13.5H3.5V7ZM5.5 7V4.75A2.5 2.5 0 0 1 10.5 4.75V7"/>', gen: '<path d="M8 2L14 5L8 8L2 5ZM2 8L8 11L14 8M2 11L8 14L14 11"/>', fmt: '<path d="M2.5 5.5H12M9.5 3L12 5.5L9.5 8M13.5 10.5H4M6.5 8L4 10.5L6.5 13"/>',
  };
  // The one mark of a status, shape and colour, as the app draws it.
  FL_MARK = {
    building: ['var(--info)', 'Building', '<circle cx="8" cy="8" r="6.25" stroke="black" stroke-width="1.5" fill="none"/><path d="M8 1.75A6.25 6.25 0 0 1 8 14.25Z" fill="black"/>'],
    testing: ['var(--st-test)', 'Testing', '<path d="M4.75 1.75H11.25M5.75 1.75V6L2.25 14.25H13.75L10.25 6V1.75" stroke="black" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M4.265 9.5H11.735L13.75 14.25H2.25Z" fill="black"/>'],
    review: ['var(--st-review)', 'In review', '<path d="M1 8Q8 -0.5 15 8Q8 16.5 1 8Z" stroke="black" stroke-width="1.5" stroke-linejoin="round" fill="none"/><circle cx="8" cy="8" r="2" fill="black"/>'],
    needs: ['var(--warn)', 'Needs you', '<path d="M2.75 11.25L4 9.5V5.75A4 4 0 0 1 12 5.75V9.5L13.25 11.25Z" fill="black" stroke="black" stroke-width="1.5" stroke-linejoin="round"/><path d="M6.25 13H9.75A1.75 1.75 0 0 1 6.25 13Z" fill="black"/>'],
    stuck: ['var(--warn)', 'Stuck', '<path fill-rule="evenodd" d="M8 2L14.25 14.25L1.75 14.25ZM7.25 5.5h1.5v4h-1.5zM7.25 10.75h1.5v1.5h-1.5z" fill="black"/>'],
    failed: ['var(--bad)', 'Failed', '<path d="M3.75 3.75L12.25 12.25M12.25 3.75L3.75 12.25" stroke="black" stroke-width="2" stroke-linecap="round"/>'],
    done: ['var(--ok)', 'Done', '<path fill-rule="evenodd" d="M8 1A7 7 0 1 1 8 15A7 7 0 0 1 8 1ZM3.999 8.901L7.032 11.935L12.132 6.269L10.868 5.131L6.968 9.465L5.201 7.699Z" fill="black"/>'],
    aside: ['var(--muted)', 'Set aside', '<circle cx="8" cy="8" r="6.25" stroke="black" stroke-width="1.5" fill="none"/><path d="M5.5 5h1.5v6h-1.5zM9 5h1.5v6h-1.5z" fill="black"/>'],
    planned: ['var(--muted)', 'Planned', '<circle cx="8" cy="8" r="6.25" stroke="black" stroke-width="1.5" fill="none"/>'],
  };
  flSvg(inner) { return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' + inner + '</svg>') + '")'; }
  flIc(k, c) { return { mask: this.flSvg('<g fill="none" stroke="black" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">' + (this.FL_ICON[k] || this.FL_ICON.read) + '</g>'), c: c || 'var(--muted)', name: '' }; }
  flMk(k) { const m = this.FL_MARK[k] || this.FL_MARK.building; return { mask: this.flSvg(m[2]), c: m[0], name: m[1] }; }

  // The followed task, minute by minute. w who, k what kind of step, t what the member does, d the same when it is over.
  FL_STEPS = {
    52: [
      { w: 'B', at: '14:21', k: 'read', t: 'Reads 4 files', d: 'Read 4 files', say: 'The hours are only checked when the page loads. I look for the place where the order is made.', next: 'try it at 22:30',
        files: [['OrderService.cs', 'src/Orders', '82 lines'], ['Shop.cs', 'src/Shops', '36 lines'], ['OrdersController.cs', 'src/Orders', 'lines 20 to 48'], ['place-an-order.http', 'flows', '44 lines']] },
      { w: 'B', at: '14:23', k: 'run', t: 'Places an order at 22:30', d: 'Placed an order at 22:30', say: 'The order goes through after closing. That is the bug.', next: 'write a test that fails', app: true,
        cmd: 'shop order --at 22:30', more: '212 earlier lines', secs: '3 s', code: 'exit 0', out: [['s', 'info  Orders API on localhost:5002'], ['s', 'info  PAYMENTS_KEY=\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022', 1], ['f', 'POST /orders   X-Test-Clock: 22:30'], ['w', '201 Created'], ['f', '{ "id": 4182, "state": "placed" }']] },
      { w: 'B', at: '14:25', k: 'edit', t: 'Edits OrderServiceShould.cs', d: 'Edited OrderServiceShould.cs', add: 15, del: 0, say: 'Two tests first: half an hour after closing, and at closing time.', next: 'run them', file: 'OrderServiceShould.cs', path: 'tests/Orders',
        rows: [['', 88, '    }'], ['', 89, ''], ['+', 90, '    [Fact]'], ['+', 91, '    public void Refuses_an_order_after_closing()'], ['+', 92, '    {'], ['+', 93, '        clock.Now = new TimeOnly(22, 30);'], ['+', 94, '        var result = service.Place(AnOrder());'], ['+', 95, '        Assert.Equal("Shop is closed", result.Reason);'], ['+', 96, '    }'], ['+', 97, ''], ['+', 98, '    [Fact]'], ['+', 99, '    public void Refuses_an_order_at_closing_time()'], ['+', 100, '    {'], ['+', 101, '        clock.Now = new TimeOnly(22, 0);'], ['+', 102, '        var result = service.Place(AnOrder());'], ['+', 103, '        Assert.Equal("Shop is closed", result.Reason);'], ['+', 104, '    }'], ['', 105, '}']] },
      { w: 'B', at: '14:27', k: 'tests', t: 'Runs the tests', d: '2 of 63 tests fail', bad: true, say: 'Both new tests fail, as they should.', next: 'refuse the order in OrderService.cs', ran: 63, all: 63, failed: 2, secs: '8 s', rows: [['x', 'Refuses_an_order_after_closing', 'Expected "Shop is closed", got nothing', '14 ms'], ['x', 'Refuses_an_order_at_closing_time', 'Expected "Shop is closed", got nothing', '2 ms'], ['o', '61 other tests', '', '7.6 s']] },
      { w: 'B', at: '14:29', k: 'edit', t: 'Edits OrderService.cs', d: 'Edited OrderService.cs', add: 4, del: 1, say: 'The hours belong where the order is placed, so no page can get around them.', next: 'build it, then run the tests', file: 'OrderService.cs', path: 'src/Orders', joined: '3 edits in 40 s, shown as one',
        rows: [['', 53, '    /// <summary>Places an order, or says why it cannot be placed.</summary>'], ['', 54, '    public Result<Order> Place(NewOrder order)'], ['', 55, '    {'], ['', 56, '        var shop = shops.Get(order.ShopId);'], ['+', 57, '        var now = clock.Now;'], ['+', 58, '        if (now > shop.ClosesAt)'], ['+', 59, '            return Refuse("Shop is closed");', 1], ['', 60, '        if (shop.IsAway)'], ['', 61, '            return Refuse("Shop is away");'], ['', 62, ''], ['-', 60, '        return Accept(order, \u00abclock.Now\u00bb);'], ['+', 63, '        return Accept(order, \u00abnow\u00bb);'], ['', 64, '    }']] },
      { w: 'B', at: '14:30', k: 'build', t: 'Builds Orders API', d: 'Built Orders API', say: 'It has to build before the tests can say anything.', next: 'run the tests', pct: 64, secs: '9 s', out: [['s', 'Shop.Domain       up to date'], ['s', 'Shop.Orders       1.8 s'], ['f', 'Orders API        compiling 41 files']] },
      { w: 'B', at: '14:31', k: 'tests', t: 'Runs the tests', d: 'All 63 tests pass', say: 'The refusal is in. I run everything once before I hand it over.', next: 'hand over to the Committer', ran: 41, all: 63, failed: 0, secs: '5 s', cov: 'New lines covered: 4 of 4', rows: [['o', 'Refuses_an_order_after_closing', '', '11 ms'], ['o', 'Refuses_an_order_at_closing_time', '', '2 ms'], ['r', 'Accepts_an_order_while_open', '', ''], ['o', '38 other tests', '', '4.9 s']] },
      { w: 'C', at: '14:32', k: 'sort', t: 'Sorts 6 changed files', d: 'Made 2 commits, left 3 files out', say: 'Three files belong to the task. The other three do not, and stay where they are.', next: 'hand over to the Tester', undo: 'OrderMapper.cs left out',
        commits: [['Refuse orders once the shop has closed', [['OrderService.cs', '+4', '\u22121'], ['OrderServiceShould.cs', '+15', '']]], ['Try closing time in the order flow', [['place-an-order.http', '+8', '\u22121']]]], left: [['fmt', 'OrderMapper.cs', 'Only reformatted'], ['lock', '.env.test', 'Holds a key'], ['gen', 'app.js', 'Build output, 1.4 MB']] },
      { w: 'T', at: '14:33', k: 'run', t: 'Runs the order flow', d: 'Ran the order flow, 6 steps', say: 'First the flow as a guest\u2019s phone would send it.', next: 'order at closing time in the browser', cmd: 'flow place-an-order', secs: '4 s', code: '4 of 6', out: [['o', '1  Read the shop                 200   31 ms'], ['o', '2  While the shop is open        201   44 ms'], ['o', '3  After closing                 409   12 ms'], ['f', '4  At closing time               \u2026']] },
      { w: 'T', at: '14:34', k: 'web', t: 'Orders at 22:00 in the browser', d: 'Ordered at 22:00 in the browser', say: 'The clock stands at 22:00:00. The page should say that the shop is closed.', next: 'compare with the second criterion', url: 'localhost:5174/checkout', crit: 1, shows: 'Order 4183 is placed', wrong: true },
      { w: 'T', at: '14:35', k: 'tests', t: 'Checks the 3 criteria', d: '1 of 3 criteria fails', bad: true, crit: 1, say: 'At 22:00 on the dot the order still goes through. The task goes back to the Builder.', next: 'hand it back to the Builder', ran: 3, all: 3, failed: 1, what: 'criteria', secs: '41 s', cov: 'New lines covered: 3 of 4, the case of line 58 is not', rows: [['x', 'An order at closing time exactly is refused', 'Expected 409, got 201 Created', 'flow, step 4'], ['o', 'An order after closing is refused', '', 'flow, step 3'], ['o', 'Open shops still accept orders', '', 'flow, step 2']] },
      { w: 'B', at: '14:38', k: 'edit', t: 'Edits OrderService.cs', d: 'Edited OrderService.cs', add: 1, del: 1, crit: 1, say: 'Closing time itself counts as closed.', next: 'run the tests', dec: ['Lead: 22:00 counts as closed', '14:37'], file: 'OrderService.cs', path: 'src/Orders', rows: [['', 56, '        var shop = shops.Get(order.ShopId);'], ['', 57, '        var now = clock.Now;'], ['-', 58, '        if (now \u00ab>\u00bb shop.ClosesAt)'], ['+', 58, '        if (now \u00ab>=\u00bb shop.ClosesAt)', 1], ['', 59, '            return Refuse("Shop is closed");']] },
      { w: 'T', at: '14:51', k: 'tests', t: 'Checks the 3 criteria', d: 'All 3 criteria pass', crit: 3, say: 'All three hold now, in the flow and in the browser.', next: 'hand over to the Reviewer', ran: 3, all: 3, failed: 0, what: 'criteria', secs: '38 s', cov: 'New lines covered: 4 of 4', rows: [['o', 'An order at closing time exactly is refused', '', 'flow, step 4'], ['o', 'An order after closing is refused', '', 'flow, step 3'], ['o', 'Open shops still accept orders', '', 'flow, step 2']] },
      { w: 'R', at: '15:05', k: 'review', t: 'Reads OrderService.cs', d: 'Left 1 note', crit: 3, say: 'The check is in the right place. One note, and it does not block.', next: 'read the tests, then open the pull request', file: 'OrderService.cs', path: 'src/Orders', seen: '1 of 3 files read', add: 4, del: 1,
        rows: [['', 56, '        var shop = shops.Get(order.ShopId);'], ['+', 57, '        var now = clock.Now;'], ['+', 58, '        if (now >= shop.ClosesAt)'], ['+', 59, '            return Refuse("Shop is closed");']], note: 'The text for a closed shop is written here and in the page. One place would keep them the same.', noteAt: 'OrderService.cs:59', after: [['', 60, '        if (shop.IsAway)'], ['', 61, '            return Refuse("Shop is away");'], ['', 62, ''], ['-', 60, '        return Accept(order, \u00abclock.Now\u00bb);'], ['+', 63, '        return Accept(order, \u00abnow\u00bb);'], ['', 64, '    }']] },
    ],
    49: [
      { w: 'B', at: '14:52', k: 'edit', t: 'Edits WaitingList.cs', d: 'Edited WaitingList.cs', add: 38, del: 6, say: 'The queue keeps the order guests joined in.', next: 'build it', file: 'WaitingList.cs', path: 'src/Tables', rows: [['', 28, '    public Guest? Next()'], ['', 29, '    {'], ['+', 30, '        var first = queue.OrderBy(g => g.JoinedAt).FirstOrDefault();'], ['+', 31, '        return first;', 1], ['', 32, '    }']] },
      { w: 'B', at: '15:04', k: 'build', t: 'Builds Orders API', d: 'The build failed, 2 errors', bad: true, say: 'Two names changed on main. I follow them.', next: 'fix both, then build again', pct: 100, secs: '6 s', errs: [['WaitingList.cs:31', '\u2018Queue\u2019 has no member \u2018First\u2019'], ['WaitingListController.cs:18', 'Cannot convert \u2018Guest\u2019 to \u2018GuestId\u2019']], out: [] },
      { w: 'B', at: '15:05', k: 'edit', t: 'Fixes 2 build errors', d: 'Fixed 2 build errors', add: 2, del: 2, crit: 1, say: 'The queue has Peek now, not First.', next: 'build again', file: 'WaitingList.cs', path: 'src/Tables', rows: [['', 30, '    {'], ['-', 31, '        return queue.\u00abFirst\u00bb;'], ['+', 31, '        return queue.\u00abPeek()\u00bb;', 1], ['', 32, '    }']] },
    ],
    48: [
      { w: 'B', at: '14:58', k: 'edit', t: 'Edits menu.css', d: 'Edited menu.css', add: 6, del: 2, say: 'The menu wraps instead of cutting off.', next: 'run the tests', file: 'menu.css', path: 'web/Menu', rows: [['', 12, '.menu {'], ['-', 13, '  white-space: \u00abnowrap\u00bb;'], ['+', 13, '  flex-wrap: \u00abwrap\u00bb;', 1], ['', 14, '}']] },
      { w: 'B', at: '15:05', k: 'tests', t: 'Runs the tests', d: 'All 61 tests pass', crit: 3, say: 'Both review comments are in.', next: 'hand over to the Committer', ran: 14, all: 61, failed: 0, secs: '3 s', rows: [['o', 'The_menu_wraps_at_320_px', '', '210 ms'], ['r', 'Buttons_are_44_px_tall', '', ''], ['o', '12 other tests', '', '2.4 s']] },
    ],
    45: [{ w: 'T', at: '15:01', k: 'web', t: 'Opens the menu on slow 3G', d: 'Opened the menu on slow 3G', crit: 3, say: 'The first photos are there after 1.7 s. I scroll to the end.', next: 'switch images off', url: 'localhost:5176/menu', shows: 'menu' }],
    44: [{ w: 'B', at: '15:05', k: 'build', t: 'Builds Shop Web', d: 'Built Shop Web', crit: 2, say: 'The Pay button keeps its place at 200%.', next: 'hand over to the Committer', pct: 57, secs: '7 s', out: [['s', 'styles            0.4 s'], ['f', 'pages             112 of 196']] }],
    50: [
      { w: 'B', at: '14:59', k: 'read', t: 'Reads 3 files', d: 'Read 3 files', say: 'The deposit is taken when the guest arrives.', next: 'change when it is held', files: [['PaymentRules.cs', 'src/Payments', '61 lines'], ['Booking.cs', 'src/Tables', '40 lines'], ['docs/decisions/0004-payments.md', '', '18 lines']] },
      { w: 'B', at: '15:04', k: 'edit', t: 'Asks you', d: 'Asked you', ask: true, crit: 2, add: 2, del: 1, say: 'I have the change ready, and wait before I touch a payment rule.', next: 'your answer', file: 'PaymentRules.cs', path: 'src/Payments', wouldBe: 'Not written yet', rows: [['', 21, '    public Deposit HoldFor(Booking booking)'], ['', 22, '    {'], ['-', 23, '        return Deposit.When(\u00abbooking.Arrives\u00bb);'], ['+', 23, '        return Deposit.When(\u00abbooking.Placed\u00bb);'], ['', 24, '    }']] },
    ],
    43: [{ w: 'R', at: '14:57', k: 'review', t: 'Asks you', d: 'Asked you', ask: true, crit: 4, say: 'All four hold, and I have no notes left.', next: 'open the pull request', file: 'TablePlan.cs', path: 'src/Tables', seen: '9 of 9 files read', add: 212, del: 40, rows: [['', 74, '    public bool Overlaps(Table other)'], ['+', 75, '        => Area.Intersects(other.Area) && other.Id != Id;']], after: [] }],
    L: [{ w: 'L', at: '15:05', k: 'plan', t: 'Writes the criteria of CRT-820', d: 'Wrote the criteria of CRT-820', say: 'CRT-820 needs four criteria before anybody can build it.', next: 'give #53 to the next free Builder', rows: [['o', 'Read CRT-820 and its 2 comments', '15:04'], ['o', 'Found 3 files it touches', '15:05'], ['r', 'Write what must hold, 3 of 4', 'now'], ['n', 'Put it after #53', '']] }],
  };
  FL_ORDER = [50, 43, 52, 49, 48, 45, 44, 'L'];
  FL_FACTS = { 52: ['14:18', '124k', 3], 49: ['14:48', '96k', 4], 48: ['14:54', '71k', 3], 45: ['14:35', '140k', 5], 44: ['15:02', '58k', 4], 50: ['14:52', '44k', 4], 43: ['14:57', '210k', 4], L: ['15:04', '18k', 0] };

  // The sample's last step is always about now, so its times fit what stands around it.
  flMin(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
  flTm(id, t) { if (id !== 52) return t; if (this._flOff === undefined) this._flOff = Math.max(0, 905 - this.flMin(this.flSteps(52)[this.flLen(52) - 1].at)); const m = this.flMin(t) + this._flOff; return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); }
  // An answer changes what the member does next.
  FL_AFTER = {
    'Allow for #50 Only': { t: 'Edits PaymentRules.cs', d: 'Edited PaymentRules.cs', say: 'Allowed for #50. The deposit is held when the table is booked.', next: 'build it, then run the tests' }, Decline: { t: 'Reads the plan again', d: 'Read the plan again', say: 'Declined. I leave the rule as it is, and the Lead plans it another way.', next: 'the new plan' },
    'Open Pull Request': { t: 'Opens the pull request', d: 'Opened the pull request', say: 'The pull request goes to the booking team.', next: 'wait for its checks' }, 'Not Yet': { t: 'Keeps it ready', d: 'Kept it ready', say: 'Nothing is opened until you say so.', next: 'your go-ahead' },
  };
  flSteps(id) { const st = this.FL_STEPS[id] || [], a = this.FL_AFTER[this.state.answers[id]]; return a && id !== 52 ? st.map((s) => (s.ask ? Object.assign({}, s, a, { ask: false }) : s)) : st; }
  flLen(id) { const n = (this.state.flN || {})[id]; return Math.max(1, Math.min(n === undefined ? (id === 52 ? 5 : 99) : n, this.flSteps(id).length)); }
  flCaseOf(id) { const S = this.state; return id === 52 ? S.flCase || null : null; }
  flAsks(id) { const l = this.flSteps(id)[this.flLen(id) - 1]; return !!(l && l.ask) && !this.state.answers[id]; }
  flWho() { const w = this.state.flWho; return w === undefined || w === null ? 'all' : w; }
  flRef(id) { return id === 'L' ? 'Lead' : this.ref(id); }
  flNobody() { return this.state.flCase === 'nobody'; }

  /* moving */
  flOpen(who) {
    const S = this.state; clearTimeout(this._flT); const to = who === undefined || who === null ? this.flWho() : who;
    this.set({ at: 'follow', flBack: S.at === 'follow' ? S.flBack : { at: S.at, view: S.view, task: S.task, tview: S.tview, ticket: S.ticket, openFile: S.openFile }, flOn: true, flWho: to, flSee: to === this.flWho() ? S.flSee : null, flPeek: false, flSayOpen: false, menu: null, mention: false, askPop: null, limitsOpen: false, rwPop: null, bottom: null });
    this.flFocus();
  }
  flFocus() { setTimeout(() => { const el = document.getElementById('fl-page'); if (el) el.focus({ preventScroll: true }); }, 60); }
  // Back to my own work. Following goes on as one line under it, and counts what I have not seen.
  flLeave = () => { const S = this.state, b = S.flBack || { at: 'work' }, id = this.flWho(); this.set(Object.assign({}, b, { flSayOpen: false, flList: false, flSee: id === 'all' ? null : S.flSee === null || S.flSee === undefined ? this.flLen(id) - 1 : S.flSee })); };
  flStop = () => { const S = this.state, was = { flOn: true, flWho: S.flWho, flSee: S.flSee, flPeek: S.flPeek }; this.set(Object.assign(S.at === 'follow' ? S.flBack || { at: 'work' } : {}, { flOn: false, flPeek: false, flList: false })); this.toast('You no longer follow ' + (was.flWho === 'all' || !was.flWho ? 'the team' : this.flRef(was.flWho)) + '. The work goes on.', () => this.set(was)); };
  flToggle() { const S = this.state; if (S.at === 'follow') return this.flLeave(); this.flOpen(S.flOn ? undefined : S.at === 'task' && this.FL_STEPS[S.task] ? S.task : 'all'); }
  flGo(i) { const id = this.flWho(), n = this.flLen(id); i = Math.max(0, Math.min(n - 1, i)); this.set({ flSee: i >= n - 1 ? null : i, flList: false, flAway: false }); this.flShow(); }
  flShow() { setTimeout(() => { const el = document.querySelector('[data-fl-step][aria-current="true"]'); if (el) el.scrollIntoView({ block: 'nearest' }); }, 30); }
  flAt() { const id = this.flWho(), n = this.flLen(id), s = this.state.flSee; return s === null || s === undefined ? n - 1 : Math.min(s, n - 1); }
  flCatch = () => { this.set({ flSee: null, flAway: false }); this.flShow(); };
  // Looking closer holds the picture. Nothing is lost: what happens meanwhile is counted.
  flHold = () => { const S = this.state; if (S.at !== 'follow' || this.flWho() === 'all' || (S.flSee !== null && S.flSee !== undefined)) return; this.set({ flSee: this.flLen(this.flWho()) - 1 }); };
  flSend = (e) => { if (e && e.preventDefault) e.preventDefault(); const S = this.state, t = (S.flDraft || '').trim(); if (!t) return; const id = this.flWho(); this.set({ flSaid: { id, t, i: this.flLen(id) - 1, read: false }, flDraft: '', flSayOpen: false }); setTimeout(() => { const w = this.state.flSaid; if (w && w.t === t) this.set({ flSaid: Object.assign({}, w, { read: true }) }); }, 2600); this.flFocus(); };
  flHoldMember = () => { const S = this.state, id = this.flWho(), h = Object.assign({}, S.flHeld || {}); if (h[id]) delete h[id]; else h[id] = true; this.set({ flHeld: h }); };
  flTake = () => { const S = this.state; this.set({ flTaken: S.flTaken ? null : { id: this.flWho() } }); };
  flStepOpen(id, s) {
    const go = { read: () => this.set({ at: 'file', openFile: 0 }), edit: () => (id === 52 ? this.set({ at: 'file', openFile: 0 }) : this.toast(s.file + ' opens in the editor.')), run: () => this.toast('The console opens in the Run window.'), tests: () => (id === 52 ? this.openChecks('tests') : this.openTask(id)), build: () => this.toast('The Build window opens.'), web: () => this.toBrowser(), sort: () => this.openChanges(0), review: () => (id === 52 ? this.openChanges(0) : this.openTask(id)), plan: () => this.openTicket('CRT-820') }[s.k];
    this.flLeave(); if (go) go();
  }
  flMore = (e) => {
    const id = this.flWho(), I = (l, r, o) => this.item(l, r, o), who = this.flNow(id).name;
    if (id === 'L') return this.openMenu(e, 'More', [I('Open the Plan', () => this.toHealth()), this.SEP, I('Stop Following', this.flStop)]);
    this.openMenu(e, 'More', [I('Open the Task', () => { this.flLeave(); this.openTask(id); }, { key: '\u21b5' }), I('Edit There', () => this.toast('The window switches to the task\u2019s worktree.')), this.SEP, I('Give to Another ' + who, () => this.toast(this.ref(id) + ' goes to another ' + who + ' with everything done so far.', () => {})), I('Set the Task Aside', () => this.toast(this.ref(id) + ' is set aside. What is done is kept.', () => {})), this.SEP, I('Stop Following', this.flStop)]);
  };
  flNow(id) { const s = this.flSteps(id)[this.flLen(id) - 1] || { w: 'B' }; return this.who(s.w); }
  flAnswer(id, label) { this.answer(id, label); }

  // The sample goes on by itself once somebody moves over it: the picture is alive, a printed one stands still.
  flStart() {
    const wrap = (name, fn) => { const old = this[name].bind(this); this[name] = (...a) => fn(old, ...a); };
    wrap('rwTabPlace', (old) => { const S = this.state, w = this.flWho(); return S.at === 'follow' ? (w !== 'all' && this.rwHasTree(w) ? w : 'main') : S.at === 'file' && S.flMine ? 'main' : old(); });
    wrap('mTyping', (old, code, text, follow) => { const r = old(code, text, follow); if (follow) r.follow = () => this.flOpen(this.state.at === 'task' && this.FL_STEPS[this.state.task] ? this.state.task : 52); return r; });
    wrap('vTabs', (old) => {
      const S = this.state, on = { bg: 'var(--tab)', edge: 'var(--tab-edge)', fg: 'var(--strong)', cur: 'page' }, off = { bg: 'transparent', edge: 'transparent', fg: 'var(--sec)', cur: 'false' }, t = old(), here = S.at === 'follow';
      if (here && S.flBack && S.flBack.at === 'task') { t.hasTask = true; t.task = off; }
      return Object.assign(t, { hasFollow: here || !!S.flOn, follow: here ? on : off, followIn: here || !!S.flOn });
    });
    wrap('vBoard', (old) => { const r = old(); const add = (c) => { const id = /^t?(\d+)$/.exec(String(c.key)); const n = id && +id[1], t = n && this.FL_STEPS[n] && this.task(n); c.canFollow = !!t && t.stage > 0 && t.stage < 4; c.demo = !!this.state.flDemoCard && n === 52 ? '1' : undefined; if (this.state.flNames && c.tag === 'Following') c.tag = 'Watching'; c.follow = (e) => { if (e && e.stopPropagation) e.stopPropagation(); this.flOpen(n); }; }; (r.columns || r.cols || []).forEach((col) => (col.cards || []).forEach(add)); return r; });
    wrap('vLimits', (old) => { const r = old(); if (this.flNobody()) r.sb = Object.assign({}, r.sb, { hasNeeds: false, hasTeam: false }); return r; });
    wrap('vTools', (old) => {
      const r = old(); if (!this.state.flMine || this.state.at !== 'file') return r;
      const src = ['    public bool IsAway { get; init; }', '', '    public TimeOnly OpensAt { get; init; }', '', '    public TimeOnly ClosesAt { get; init; }', '', '    // Holidays close earlier. The kitchen sets it a week ahead.', '    public TimeOnly? ClosesEarlyAt { get; init; }', '', '    public bool IsOpen(TimeOnly now) =>', '        now >= OpensAt && now < (ClosesEarlyAt ?? ClosesAt);', '}'], base = r.ed.lines[0];
      r.ed = Object.assign({}, r.ed, { fromTask: false, lines: ['namespace Trattoria.Shops;', '', 'public sealed record Shop', '{', '    public int Id { get; init; }', '    public string Name { get; init; } = "";', ''].concat(src).map((s, i) => Object.assign({}, base, { n: i + 1, toks: this.toks(s, 'cs'), bg: i === 16 ? 'var(--cur)' : 'transparent', nC: i === 16 ? 'var(--ln-cur)' : 'var(--ln)', bp: false, noBp: true, vcs: i >= 13 && i <= 14 || i === 17 ? 'var(--g-add)' : 'transparent', hasInlay: false })) });
      return r;
    });
    const key = this.onKey;
    this.onKey = (e) => { if (this.flKey(e)) { e.preventDefault(); return; } key(e); };
    const more = this.cardMenu.bind(this);
    this.cardMenu = (e, id) => { const open = this.openMenu; this.openMenu = (ev, label, items) => { if (this.FL_STEPS[id]) items.splice(1, 0, this.item('Follow', () => this.flOpen(id), { key: '\u2303\u2325F' })); items.forEach((x) => { if (x.label) x.label = x.label.replace('#' + id, this.ref(id)); }); open.call(this, ev, label, items); }; try { more(e, id); } finally { this.openMenu = open; } };
    wrap('vTalk', (old) => { const r = old(), S = this.state; if (r.talk && S.at === 'file' && S.flMine) r.talk.ctx = 'Shop.cs'; if (r.talk && S.at === 'follow') { r.talk.hasCtx = true; r.talk.ctx = this.flWho() === 'all' ? 'Follow, everyone' : 'Follow, ' + this.flRef(this.flWho()); } return r; });
    const ofTask = this.taskMenu; this.taskMenu = (e) => { const open = this.openMenu, id = this.state.task; this.openMenu = (ev, label, items) => { if (this.FL_STEPS[id] && this.state.pos !== 4) items.unshift(this.item('Follow', () => this.flOpen(id), { key: '\u2303\u2325F' })); open.call(this, ev, label, items); }; try { ofTask(e); } finally { this.openMenu = open; } };
    if (this.state.flDemoCard && typeof document !== 'undefined') setTimeout(() => { const b = document.querySelector('[aria-label="More actions for Refuse orders after closing"]'); if (b && this.state.at === 'work' && !this.state.menu) b.click(); }, 500);
    if (typeof window !== 'undefined') window.addEventListener('pointermove', () => { if (!this._flTimer) this._flTimer = setInterval(() => this.flTick(), 5000); }, { once: true });
    return true;
  }
  flTick() {
    const S = this.state; if (!S.flOn || S.trouble === 'paused' || S.flStill || S.menu || this.flNobody()) return;
    const id = this.flWho(), p = { flT: (S.flT || 0) + 1 };
    if (id !== 'all' && !(S.flHeld || {})[id] && !(S.flTaken) && !this.flCaseOf(id) && this.flLen(id) < this.flSteps(id).length) p.flN = Object.assign({}, S.flN || {}, { [id]: this.flLen(id) + 1 });
    this.set(p); if (S.at === 'follow' && (S.flSee === null || S.flSee === undefined)) this.flShow();
  }
  flKey(e) {
    const S = this.state, inBox = /^(INPUT|TEXTAREA)$/.test((e.target || {}).tagName || '');
    if (e.ctrlKey && e.altKey) {
      if (e.code === 'KeyF') { this.flToggle(); return true; }
      if (S.flOn && this.flWho() !== 'all') { if (e.code === 'BracketLeft') { this.flGo(this.flAt() - 1); return true; } if (e.code === 'BracketRight') { this.flGo(this.flAt() + 1); return true; } if (e.code === 'KeyP') { this.flHoldMember(); return true; } }
      return false;
    }
    if (S.at !== 'follow') return false;
    if (e.key === 'Escape') { if (S.menu || S.limitsOpen || S.askPop) return false; if (S.flSayOpen) { this.set({ flSayOpen: false }); this.flFocus(); return true; } if (S.flList) { this.set({ flList: false }); return true; } this.flLeave(); return true; }
    if (inBox || e.metaKey || e.ctrlKey || e.altKey) return false;
    if (/^[0-9]$/.test(e.key)) { const l = this.FL_ORDER[+e.key - 1]; if (e.key === '0' || l !== undefined) this.flOpen(e.key === '0' ? 'all' : l); return true; }
    if (this.flWho() === 'all') { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return false; const all = [...document.querySelectorAll('[data-fl-row]')], i = all.indexOf(document.activeElement), n = all[i < 0 ? 0 : Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) n.focus(); return true; }
    if (e.key === 'ArrowLeft') { this.flGo(this.flAt() - 1); return true; }
    if (e.key === 'ArrowRight') { this.flGo(this.flAt() + 1); return true; }
    if (e.key === 'End') { this.flCatch(); return true; }
    if (e.key === ' ' && (e.target || {}).tagName !== 'BUTTON') { if (S.flSee === null || S.flSee === undefined) this.flHold(); else this.flCatch(); return true; }
    if (e.key === 'm') { this.flSay(); return true; }
    return false;
  }
  flSay = () => { this.set({ flSayOpen: !this.state.flSayOpen }); setTimeout(() => { const el = document.getElementById('fl-say'); if (el) el.focus(); }, 60); };

  /* what a step shows */
  flStage(id, i, small) {
    const S = this.state, st = this.flSteps(id), n = this.flLen(id), s = st[i] || st[0], live = i === n - 1, T = S.flT || 0;
    const C = { o: 'var(--ok)', x: 'var(--bad)', s: 'var(--muted)', f: 'var(--fg)', w: 'var(--warn)' };
    const css = /\.css$/.test(s.file || '');
    const line = ([sg, num, src, cur]) => ({ sg: sg === '-' ? '\u2212' : sg, n: num, toks: this.toks(src, css ? 'http' : 'cs', sg === '-' ? 'var(--d-del)' : 'var(--d-mod)'), bg: sg === '+' ? 'var(--d-ins-w)' : sg === '-' ? 'color-mix(in srgb, var(--d-del) 45%, transparent)' : 'transparent', sc: sg === '+' ? 'var(--ok)' : 'var(--muted)', caret: !!cur && live && !s.ask && !(S.flHeld || {})[id] && !this.flCaseOf(id) && S.trouble !== 'paused' });
    const is = (k) => s.k === k, sec = parseInt(s.secs, 10) || 0;
    const failed = s.failed || 0, ran = live && s.ran < s.all ? Math.min(s.all, s.ran + T * 6) : s.all || 0;
    const running = live && ran < (s.all || 0), pct = live ? Math.min(100, (s.pct || 0) + T * 12) : 100;
    const take = S.flTaken && S.flTaken.id === id, run = is('run') || is('web') || (is('tests') && s.what !== 'criteria');
    const title = { read: s.d, edit: s.file, run: s.cmd, tests: s.what === 'criteria' ? 'Acceptance criteria' : 'Order Tests', build: s.t.replace(/^Builds /, ''), web: s.url, sort: 'What goes in', review: s.file, plan: 'CRT-820 Guests can cancel an order' }[s.k];
    const web = s.shows === 'menu';
    return {
      isRead: is('read'), isLines: is('edit') || is('review'), isRun: is('run'), isTests: is('tests'), isBuild: is('build'), isWeb: is('web'), isSort: is('sort'), isPlan: is('plan'),
      icon: this.flIc(s.k), title, titleF: is('edit') || is('review') || is('run') || is('web') ? "'JetBrains Mono', ui-monospace, Menlo, monospace" : 'inherit', titleS: is('edit') || is('review') || is('run') || is('web') ? '12px' : '13px', dir: s.path || '', hasDir: !!s.path && !small,
      hasAdd: s.add !== undefined, add: '+' + (s.add || 0), del: s.del ? '\u2212' + s.del : '', open: () => this.flStepOpen(id, s), openTip: { read: 'Open OrderService.cs', edit: 'Open the File  F4', run: 'Open the Console', tests: 'Open the Checks', build: 'Open the Build Window', web: 'Open in the Browser', sort: 'Open the Changes', review: 'Open the Changes', plan: 'Open the Ticket' }[s.k],
      hint: s.joined && live ? s.joined : s.wouldBe && this.flAsks(id) ? s.wouldBe : s.seen || (is('web') ? 'Picture of ' + this.flTm(id, s.at) : is('build') ? (live && pct < 100 ? pct + '%' : s.bad ? '2 errors' : s.secs) : is('run') ? (live ? 'running, ' + (sec + T * 5) + ' s' : s.code + ', ' + s.secs) : is('tests') && !live ? s.secs : ''),
      canTake: run && live && !take, take: this.flTake, takeTip: is('web') ? 'Take Over the Page: the ' + this.who(s.w).name + ' stops at its next step' : 'Take Over the Run: the ' + this.who(s.w).name + ' leaves it alone', taken: !!take,
      files: (s.files || []).map(([name, dir, what]) => ({ name, dir, what })),
      lines: (s.rows && (is('edit') || is('review')) ? s.rows.slice(small ? Math.max(0, s.rows.findIndex((x) => x[0]) - 1) : 0) : []).map(line), after: (s.after || []).map(line), hasNote: !!s.note, note: s.note || '', noteAt: s.noteAt || '', face: this.who(s.w), noteTime: this.flTm(id, s.at),
      more: s.more || '', hasMore: !!s.more, out: (s.out || []).map(([c, t, hid]) => ({ c: C[c] || C.f, t, hid: !!hid })), going: live && (is('run') || is('build')) && !take, prompt: s.cmd || '',
      ran: running ? ran + ' of ' + s.all : String(s.all || 0), what: s.what || 'tests', okN: Math.max(0, ran - failed), badN: failed, hasBad: failed > 0, isGood: !failed && !running, running, wOk: s.all ? ((ran - failed) / s.all) * 100 + '%' : '0%', wBad: s.all ? (failed / s.all) * 100 + '%' : '0%', cov: s.cov || '', hasCov: !!s.cov,
      rows: (is('tests') || is('plan') ? s.rows : []).map(([k, name, msg, time]) => ({ ok: k === 'o' || (k === 'r' && !live), bad: k === 'x', now: k === 'r' && live, none: k === 'n', name, msg: is('plan') ? '' : msg, hasMsg: !is('plan') && !!msg, time: is('plan') ? msg : time, c: k === 'x' ? 'var(--strong)' : k === 'n' ? 'var(--muted)' : 'var(--fg)' })),
      pct: pct + '%', building: is('build') && live && pct < 100, errs: (s.errs || []).map(([at, text]) => ({ at, text })), hasErrs: !!s.errs, built: is('build') && !s.errs && (!live || pct >= 100),
      url: s.url || '', isMenu: web, isOrder: !web, shows: s.shows || '', wrong: !!s.wrong,
      commits: (s.commits || []).map(([msg, files]) => ({ msg, files: files.map(([name, a, d]) => ({ name, a, d })) })), left: (s.left || []).map(([k, name, why]) => ({ icon: this.flIc(k), name, why })),
    };
  }
  // Every member with work, in the order that says what to do first: who waits for you, who works, who waits.
  flRows() {
    const T = this.state.flT || 0, paused = this.state.trouble === 'paused', now = 15 * 60 + 6;
    const row = (id, i) => {
      const n = this.flLen(id), st = this.flSteps(id), s = st[n - 1], ask = this.flAsks(id) ? this.task(id).ask : null, w = this.who(s.w), f = this.FL_FACTS[id], kase = this.flCaseOf(id), limit = kase === 'limit', bad = kase === 'model', end = id === 52 ? Math.max(now, this.flMin(this.flTm(id, s.at)) + 1) : now, mins = Math.max(1, end - this.flMin(this.flTm(id, ask ? s.at : f[0])));
      const ev = ask || limit || bad ? '' : s.k === 'edit' ? '+' + s.add + (s.del ? ' \u2212' + s.del : '') : s.k === 'tests' && s.what !== 'criteria' ? Math.min(s.all, s.ran + T * 6) + ' of ' + s.all : s.k === 'build' && !s.errs ? Math.min(100, s.pct + T * 12) + '%' : s.k === 'web' ? s.url.replace('localhost', '') : s.k === 'sort' ? '2 commits' : s.k === 'review' ? s.seen.replace(' files read', '') : '';
      const mark = ask ? 'needs' : limit ? 'planned' : bad ? 'failed' : { B: 'building', C: 'building', T: 'testing', R: 'review', L: 'building' }[s.w];
      return { id, key: String(i + 1), who: w, ref: id === 'L' ? '' : this.ref(id), hasRef: id !== 'L', name: id === 'L' ? 'the whole board' : this.task(id).title, doing: ask ? ask.q : paused ? s.d : limit ? 'Waits for memory: 2 starts are ahead of it' : bad ? 'Its model is not allowed here' : (this.state.flHeld || {})[id] ? 'Stopped, waits for you to hand it back' : s.t, say: s.say, doC: ask ? 'var(--strong)' : bad ? 'var(--bad)' : 'var(--fg)', evid: ev, hasEv: !!ev, isAsk: !!ask, isWork: !ask, mk: this.flMk(mark), mkOn: id !== 'L', icon: this.flIc(ask ? 'ask' : limit ? 'wait' : bad ? 'fail' : s.k, ask || limit ? 'var(--warn)' : bad ? 'var(--bad)' : 'var(--muted)'), mins: mins + ' min', live: !ask && !limit && !bad && !paused, limit, bad,
        acts: ask ? ask.full.slice(0, 2).map((label, k) => ({ label, first: k === 0, rest: k > 0, run: () => this.flAnswer(id, label) })) : [], open: () => this.flOpen(id), tip: 'Follow ' + this.flRef(id) + '  ' + (i + 1) };
    };
    return this.FL_ORDER.map(row);
  }

  vFollow() {
    const S = this.state, here = S.at === 'follow', id = this.flWho(), rows = here || S.flOn ? this.flRows() : [], all = id === 'all', nobody = this.flNobody(), paused = S.trouble === 'paused';
    const chip = (r) => { const on = id === r.id; return { who: r.who, ref: r.hasRef ? r.ref : 'Lead', f: r.hasRef ? "'JetBrains Mono', ui-monospace, Menlo, monospace" : 'inherit', sz: r.hasRef ? '12px' : '13px', go: r.open, tip: r.who.name + (r.hasRef ? ', ' + r.ref + ' ' + r.name : '') + ': ' + r.doing + '  ' + r.key, on: on ? 'page' : 'false', bg: on ? 'var(--tab)' : 'transparent', edge: on ? 'var(--tab-edge)' : 'transparent', fg: on ? 'var(--strong)' : 'var(--sec)', flag: r.isAsk || r.limit || r.bad, icon: r.isAsk ? this.flMk('needs') : r.bad ? this.flMk('failed') : this.flIc('wait', 'var(--warn)') }; };
    const needs = rows.filter((r) => r.isAsk || r.bad), waits = rows.filter((r) => r.limit), works = rows.filter((r) => !r.isAsk && !r.limit && !r.bad);
    const planned = { id: 53, key: '', who: this.who('B'), ref: '#53', hasRef: true, name: 'Staff view of the day', doing: 'Starts when a Builder is free, about 20 min', doC: 'var(--fg)', evid: '', hasEv: false, isAsk: false, isWork: true, mk: this.flMk('planned'), mkOn: true, icon: this.flIc('wait'), mins: '', live: false, acts: [], open: () => this.openTask(53), tip: 'Open #53' };
    const groups = [['Needs you', needs], [paused ? 'Paused' : 'Working', works], ['Waits', waits.concat([planned])]].filter((g) => g[1].length).map(([name, list]) => ({ name, n: list.length, rows: list }));
    const fl = {
      isAll: here && all && !nobody, isOne: here && !all && !nobody, isNone: here && nobody, on: here ? 'page' : 'false', chips: nobody ? [] : rows.map(chip), all: { go: () => this.flOpen('all'), on: all ? 'page' : 'false', bg: all ? 'var(--tab)' : 'transparent', edge: all ? 'var(--tab-edge)' : 'transparent', fg: all ? 'var(--strong)' : 'var(--sec)' },
      groups, leave: this.flLeave, stop: this.flStop, start: () => this.flOpen(S.at === 'task' && this.FL_STEPS[S.task] ? S.task : 'all'), toggle: () => this.flToggle(),
      sum: nobody ? 'Nobody is working' : paused ? 'Paused' : works.length + ' working, ' + needs.length + (needs.length === 1 ? ' needs you' : ' need you'), sumOn: here && all,
      none: { title: paused ? 'The factory is paused' : 'Nobody is working right now', text: paused ? 'Every step so far is saved. Builders go on where they stopped.' : 'The last step was the Reviewer\u2019s on CRT-733, at 15:31. 2\u00a0tasks are planned.', act: paused ? 'Resume' : 'Start #53', run: () => { this.set({ flCase: null, trouble: null, flWho: 'all' }); }, back: () => { this._flOff = 0; this.set({ flCase: 'done', flWho: 52, flN: Object.assign({}, S.flN || {}, { 52: 99 }), flSee: 0, flStill: true }); } },
      line: false, peek: false, chipsOn: here && !nobody, now: null, st: null, rail: [], ticks: [], acts: [], note: { on: false, acts: [] }, q: { on: false, acts: [] }, away: { on: false, rows: [] }, foot: {}, sayOn: false, listOn: false,
    };
    if (!all && this.FL_STEPS[id] && (here || S.flOn)) {
      const st = this.flSteps(id), n = this.flLen(id), i = this.flAt(), s = st[i], last = st[n - 1], live = i === n - 1, fresh = n - 1 - i, w = this.who(s.w), lw = this.who(last.w), row = rows.find((r) => r.id === id), kase = this.flCaseOf(id), held = !!(S.flHeld || {})[id], F = this.FL_FACTS[id], ask = this.flAsks(id) ? this.task(id).ask : null, said = S.flSaid && S.flSaid.id === id ? S.flSaid : null;
      const rail = []; let prev = '';
      st.slice(0, n).forEach((x, k) => {
        if (x.dec) rail.push({ isDec: true, isHead: false, isStep: false, t: x.dec[0], undo: () => this.toast('The Lead is told that ' + x.dec[0].replace(/^Lead: /, '') + ' no longer holds. The Builder changes it back.', () => {}) });
        if (x.w !== prev) { rail.push({ isHead: true, isStep: false, isDec: false, who: this.who(x.w), name: this.who(x.w).name }); prev = x.w; }
        const cur = k === i, isNow = k === n - 1; rail.push({ isStep: true, isHead: false, isDec: false, cur: cur ? 'true' : 'false', bg: cur ? 'var(--sel)' : 'none', t: isNow && !kase && !held && !paused ? x.t : x.d, tc: k > i ? 'var(--strong)' : cur ? 'var(--strong)' : 'var(--sec)', icon: this.flIc(x.k, x.bad ? 'var(--bad)' : 'var(--muted)'), at: isNow && !kase && !held && !ask && !paused ? 'now' : this.flTm(id, x.at), isNew: k > i, go: () => this.flGo(k), hasUndo: false });
        if (x.undo && !isNow) rail.push({ isDec: true, isHead: false, isStep: false, t: x.undo, undo: () => this.toast('OrderMapper.cs goes in. The Committer adds a commit.', () => {}) });
        if (said && said.i === k) rail.push({ isDec: false, isSaid: true, isHead: false, isStep: false, t: said.t, at: said.read ? 'Read' : 'Goes with the next step', icon: this.flIc('say', 'var(--link)') });
      });
      rail.forEach((r) => { r.isSaid = !!r.isSaid; });
      const A = (label, go, first) => ({ label, run: go, first: !!first, rest: !first }), hand = i > 0 && st[i - 1].w !== s.w ? this.who(st[i - 1].w).name : '', taken = S.flTaken && S.flTaken.id === id;
      const plain = { bg: 'transparent', edge: 'var(--line)' }, warn = { bg: 'var(--warn-bg)', edge: 'var(--warn-edge)' }, badT = { bg: 'var(--bad-bg)', edge: 'var(--bad-edge)' }, info = { bg: 'var(--info-bg)', edge: 'var(--info-edge)' };
      const note = !live ? null
        : kase === 'limit' ? Object.assign({ title: 'Waits for memory.', text: 'Two starts are ahead of it. It goes on by itself, in about 4 min.', icon: this.flIc('wait', 'var(--warn)'), acts: [A('Go On Now', () => { this.set({ flCase: null }); this.toast('The Builder goes on. Memory may run short.', () => this.set({ flCase: 'limit' })); }), A('Limits', () => this.set({ limitsOpen: true }))] }, warn)
        : kase === 'model' ? Object.assign({ title: 'Opus 5.6 is not allowed here.', text: 'Your organization restricts it. It was not tried again.', icon: this.flMk('failed'), acts: [A('Go On With Opus 5.5', () => { this.set({ flCase: null }); this.toast('The Builder goes on with Opus 5.5, from the last step.', () => this.set({ flCase: 'model' })); }, true), A('Choose\u2026', (e) => this.openMenu(e, 'Model', ['Opus 5.5', 'Haiku 5.5'].map((l) => this.item(l, () => this.set({ flCase: null })))))] }, badT)
        : paused ? null
        : taken ? Object.assign({ title: 'This run is yours.', text: 'The ' + w.name + ' neither stops nor starts it.', icon: this.flIc('run', 'var(--info)'), acts: [A('Hand It Back', this.flTake)] }, info)
        : held ? Object.assign({ title: 'The ' + w.name + ' stopped after this step.', text: 'Everything is saved. The rest of the team goes on.', icon: this.flMk('aside'), acts: [A('Hand It Back', this.flHoldMember, true)] }, info)
        : hand ? Object.assign({ title: hand + ' \u2192 ' + w.name, text: s.w === 'B' ? 'sent back, 1 criterion fails. You stay with ' + this.ref(id) + '.' : 'handed over at ' + this.flTm(id, s.at) + '. You stay with ' + this.ref(id) + '.', icon: this.flIc('hand'), acts: [] }, plain) : null;
      const tok = id === 52 ? [14, 27, 41, 52, 68, 74, 86, 91, 104, 118, 131, 147, 166, 198][i] + 'k' : F[1];
      const crit = F[2], ok = s.crit || 0, x = here ? this.flStage(id, i) : null, blocked = held || !!kase || paused;
      Object.assign(fl, {
        st: x || this.flStage(id, n - 1, true), rail, now: { who: here ? w : lw, name: here ? w.name : lw.name, act: { off: false }, ref: this.flRef(id), hasRef: id !== 'L', title: id === 'L' ? 'the whole board' : this.task(id).title, tip: 'Open the Task. Its folder is orders.worktrees/' + (id === 52 ? 'CRT-733' : 'task-' + id), openTask: () => { this.flLeave(); if (id !== 'L') this.openTask(id); },
          doing: live || !here ? (blocked && kase === 'limit' ? 'waits' : (here ? s : last).t) : s.d, say: s.say, next: live && !ask && !kase && !paused ? s.next : '', hasNext: live && !ask && !kase && !paused, mk: ask ? this.flMk('needs') : kase === 'model' ? this.flMk('failed') : kase === 'done' ? this.flMk('done') : this.flMk({ B: 'building', C: 'building', T: 'testing', R: 'review', L: 'building' }[here ? s.w : last.w]), mkOn: id !== 'L' },
        facts: [{ t: row.mins, tip: 'Since ' + this.flTm(id, F[0]), icon: this.flSvg('<g fill="none" stroke="black" stroke-width="1.25" stroke-linecap="round"><circle cx="8" cy="8" r="5.75"/><path d="M8 4.75V8L10.25 9.5"/></g>') }, { t: tok, tip: tok + ' tokens on this task', icon: this.flSvg('<g fill="none" stroke="black" stroke-width="1.25"><ellipse cx="8" cy="4.5" rx="5" ry="2"/><path d="M3 4.5V11.5C3 12.6 5.2 13.5 8 13.5S13 12.6 13 11.5V4.5M3 8C3 9.1 5.2 10 8 10S13 9.1 13 8"/></g>') }].concat(crit ? [{ t: ok + '/' + crit, tip: ok + ' of ' + crit + ' acceptance criteria hold', icon: this.flSvg('<path fill="none" stroke="black" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M2.5 8.25L6 11.75L13.5 4.25"/>') }] : []),
        note: note ? Object.assign({ on: true }, note) : { on: false, acts: [] },
        q: ask && live ? { on: true, q: ask.q, why: ask.why, acts: ask.full.map((l, k) => A(l, () => this.flAnswer(id, l), k === 0)) } : { on: false, acts: [] },
        away: here && S.flAway && !live ? { on: true, title: 'While you were away, 25 min', rows: [['B', 'Refused late orders in OrderService.cs, all tests pass', 4], ['C', 'Made 2 commits, left 3 files out', 7], ['T', 'One criterion failed at 22:00, sent back once', 10], ['T', 'All 3 criteria pass', 12]].map(([c, t, k]) => ({ who: this.who(c), t, at: this.flTm(id, st[k].at), go: () => this.flGo(k) })), close: () => this.set({ flAway: false }), go: this.flCatch } : { on: false, rows: [] },
        held, holdOn: held ? 'true' : 'false', notHeld: !held, holdTip: held ? 'Hand It Back  \u2303\u2325P' : 'Stop at Its Next Step  \u2303\u2325P', hold: this.flHoldMember, canHold: id !== 'L' && (last.w !== 'C' || held), canDiff: id !== 'L', diff: () => { this.flLeave(); if (id === 52) this.openChanges(0); else this.openTask(id, 'changes'); }, more: this.flMore,
        sayOpen: !!S.flSayOpen, saySt: S.flSayOpen ? 'true' : 'false', say: this.flSay, sayTo: 'Write to the ' + lw.name, sayHint: last.w === 'C' ? 'The Lead passes it on' : 'Read at its next step', draft: S.flDraft || '', type: (e) => this.set({ flDraft: e.target.value }), send: this.flSend, sendOn: (S.flDraft || '').trim() ? 'var(--accent)' : 'var(--track)', sendFg: (S.flDraft || '').trim() ? 'var(--on-accent)' : 'var(--muted)',
        ticks: st.slice(0, n).map((k, j) => ({ go: () => this.flGo(j), tip: this.flTm(id, k.at) + '  ' + this.who(k.w).name + ': ' + k.d, gap: j && st[j - 1].w !== k.w ? '8px' : '2px', c: j === i ? 'var(--accent)' : k.bad ? 'var(--bad)' : j > i ? 'var(--link)' : 'var(--edge)', h: j === i ? '12px' : '6px', cur: j === i ? 'true' : 'false' })),
        prev: () => this.flGo(i - 1), next: () => this.flGo(i + 1), prevO: i > 0 ? '1' : '.35', nextO: live ? '.35' : '1', live, behind: !live, count: 'Step ' + (i + 1) + ' of ' + n, fresh: fresh + ' new', freshN: String(fresh), catchUp: this.flCatch, liveT: blocked ? (paused ? 'Paused' : kase === 'limit' ? 'Waiting' : kase === 'done' ? 'Done' : 'Stopped') : ask ? 'Waits for you' : 'Live', isLive: !blocked && !ask, holdPic: this.flHold,
        listOn: !!S.flList, list: () => this.set({ flList: !S.flList }), listEx: S.flList ? 'true' : 'false',
        line: !here && !!S.flOn, peek: !here && !!S.flOn && !!S.flPeek, togglePeek: () => this.set({ flPeek: !S.flPeek }), peekEx: S.flPeek ? 'true' : 'false', peekTip: S.flPeek ? 'Close the Look' : 'Take a Look', open: () => this.flOpen(id), lineEv: row.evid, hasLineEv: row.hasEv, lineAsk: row.isAsk, lineMins: row.mins, lineNew: !here && fresh > 0 ? fresh + ' new' : '', hasLineNew: !here && fresh > 0, liveCls: row.live ? 'live' : '',
      });
      if (!here) { fl.note = { on: false, acts: [] }; fl.q = { on: false, acts: [] }; }
    }
    Object.assign(fl, { canStart: S.at === 'task' && !!this.FL_STEPS[S.task] && !(S.task === 52 && (S.pos === 0 || S.pos === 4)), openAll: () => this.flOpen('all'), noPeek: !fl.peek, listCls: S.flList ? 'fl-open' : '', hands: ['B', 'C', 'T', 'R'].map((c, i) => Object.assign({ more: i < 3 }, this.who(c))) });
    return { isFollow: here, fl, toFollow: () => this.flOpen(), closeFollow: this.flStop };
  }
  flStarted = this.flStart();
