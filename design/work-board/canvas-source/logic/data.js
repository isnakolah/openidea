  /* ---------- sample work: a restaurant ordering app. All of it is made up. ---------- */
  FILES = [
    { name: 'OrderService.cs', kind: 'C#', tint: 'var(--ok)' },
    { name: 'Shop.cs', kind: 'C#', tint: 'var(--ok)' },
    { name: 'place-an-order.http', kind: 'API', tint: 'var(--info)' },
  ];

  TASKS = {
    53: { title: 'Staff view of the day', stage: 0, line: 'Starts when a Builder is free', size: 'Medium', tag: 'Next', when: '', checks: ['Staff see today\u2019s bookings by hour', 'A table that is late is marked', 'It reads well on a tablet'], goal: 'Staff open one page in the morning and see who comes when.' },
    47: { title: 'Email confirmation', stage: 0, line: 'After CRT-733', size: 'Small', ticket: 'CRT-719', when: '', checks: ['A guest gets one email per order', 'The email names the shop and the time', 'A refused order sends none'], goal: 'A guest who orders gets an email that says what was ordered and when it is ready.' },
    50: { title: 'Card deposits', stage: 1, people: ['B'], passed: 2, failed: 0, when: '2 min', size: 'Medium',
      ask: { kind: 'permission', q: 'Allow a change to a payment rule?', why: 'A deposit is held when the table is booked, not when the guest arrives. Payment rules are yours to decide.', answers: ['Review'], full: ['Allow for #50 Only', 'Decline'] },
      line: 'Waits for you before it touches payments', checks: ['A deposit is held when the table is booked', 'It is released if the shop cancels', 'A declined card keeps the table for 10 minutes', 'The receipt shows the deposit'], goal: 'Shops can ask for a deposit so that no-shows cost less.' },
    49: { title: 'Waiting list', stage: 1, line: 'Writing the queue rules', people: ['B'], passed: 1, failed: 0, when: '18 min', size: 'Medium', checks: ['A full shop offers the waiting list', 'The first in line is told when a table frees up', 'A guest can leave the list', 'Nobody is told twice'], goal: 'When a shop is full, guests can wait in line and are told when a table is free.' },
    45: { title: 'Photo menu', stage: 2, line: 'Loading it on a slow connection', people: ['T'], passed: 3, failed: 0, when: '31 min', size: 'Medium', ticket: 'CRT-741', checks: ['Every dish shows its photo', 'A missing photo leaves no gap', 'The first screen shows in 2 s on 3G', 'Photos are not stretched', 'It works with images switched off'], goal: 'The menu shows a photo of each dish and still opens fast.' },
    44: { title: 'Zoom on phones', stage: 2, line: '1 check failed, sent back to the Builder', lineC: 'var(--bad)', people: ['B'], passed: 2, failed: 1, when: '4 min', size: 'Small', tag: 'Sent back 1\u00d7', checks: ['Pinching zooms the floor plan', 'Text stays readable at 200%', 'The Pay button stays in view', 'Zoom resets on a new page'], goal: 'Guests who zoom in can still read and pay.' },
    52: { title: 'Refuse orders after closing', hero: true, size: 'Small', ticket: 'CRT-733', goal: 'An order placed when the shop is closed is refused, and the guest is told so.' },
    43: { title: 'Table plan', stage: 3, people: ['R'], passed: 4, failed: 0, when: '9 min', size: 'Large',
      ask: { kind: 'go-ahead', q: 'Open its pull request?', why: 'Four of four checks pass. The pull request would go to the booking team.', answers: ['Open'], full: ['Open Pull Request', 'Not Yet'] },
      line: 'Ready, the pull request is not open yet', checks: ['Staff drag a table to a new place', 'Two tables cannot overlap', 'The plan is saved per floor', 'It can be undone'], goal: 'Staff arrange the tables of each floor by dragging them.' },
    48: { title: 'Narrow-screen fixes', stage: 3, line: 'Fixing 2 review comments', people: ['B'], passed: 3, failed: 0, when: '12 min', size: 'Small', pr: '8761', prState: 'changes', checks: ['Nothing scrolls sideways at 320 px', 'Buttons are at least 44 px tall', 'The menu wraps instead of cutting off'], goal: 'Every page works on the narrowest phones.' },
    57: { title: 'Guests can cancel an order', stage: 0, line: 'The Lead is writing its checks', size: 'Medium', ticket: 'CRT-820', when: 'now', tag: 'New', hidden: true, checks: ['A guest cancels before cooking starts', 'The shop sees the cancellation at once', 'A cancelled order is refunded in full', 'An order being cooked cannot be cancelled'], goal: 'A guest can cancel an order until the kitchen starts on it.' },
    46: { title: 'Mobile checkout', stage: 4, line: 'Version 7', when: '10:12', pr: '8755', checks: [], goal: '' },
    41: { title: 'Book a table', stage: 4, line: 'Version 6', when: 'yesterday', pr: '8749', checks: [], goal: '' },
    40: { title: 'Menu page', stage: 4, line: 'Version 5', when: 'yesterday', pr: '8742', checks: [], goal: '' },
    38: { title: 'Home page', stage: 4, line: 'Version 4', when: 'Monday', pr: '8731', checks: [], goal: '' },
    36: { title: 'Sign in with a phone number', stage: 4, line: 'Version 3', when: 'Monday', pr: '8726', checks: [], goal: '' },
    35: { title: 'Opening hours editor', stage: 4, line: 'Version 2', when: '18 Dec', pr: '8719', checks: [], goal: '' },
    33: { title: 'Shop page', stage: 4, line: 'Version 1', when: '17 Dec', pr: '8712', checks: [], goal: '' },
  };

  // Jira tickets as Jira has them. The team leaves one alone until it is handed over.
  TICKETS = {
    'CRT-820': { title: 'Guests can cancel an order', status: 'To Do', stage: 0, mine: true, type: 'Story', priority: 'High', assignee: 'You', reporter: 'Ida Holm', sprint: 'Sprint 31', updated: '2 h ago',
      body: ['Guests sometimes order twice by mistake, or the plans change. Today they have to call the shop.', 'Let a guest cancel an order from the order page until the kitchen starts cooking. After that the shop decides.'],
      criteria: ['A guest cancels before cooking starts', 'The shop sees the cancellation at once', 'A cancelled order is refunded in full', 'An order being cooked cannot be cancelled'],
      touches: [{ m: 'DELETE', path: '/orders/{id}', note: 'no flow covers it', c: 'var(--bad)' }, { m: 'GET', path: '/orders/{id}', note: 'in 2 flows', c: 'var(--info)' }],
      files: ['OrderService.cs', 'OrdersController.cs', 'RefundService.cs'],
      links: [{ k: 'Blocks', v: 'CRT-806 Refund report for shops' }],
      comments: [{ who: 'Ida Holm', time: 'yesterday', text: 'Partly started orders are the hard case. If the starter is cooked and the main is not, who decides? This is what support sees today.', more: [
        { k: 'h', t: 'What happens now' },
        { k: 'table', head: ['Order', 'Guest can cancel', 'Refund', 'Calls a week'], rows: [['Placed, not accepted', 'In the app', 'Full', '2'], ['Accepted, nothing cooked', 'By phone only', 'Full', '6'], ['Partly cooked', 'By phone only', 'The shop decides', '3'], ['Ready or on its way', 'No', 'None', '1']] },
        { k: 'h', t: 'What I suggest' },
        { k: 'list', items: ['Let the guest cancel in the app until the kitchen accepts.', 'After that, show the shop\u2019s phone number and the order number.', 'For a partly cooked order, refund the dishes that were not started.'] },
        { k: 'quote', t: 'A guest who cancels in the first two minutes should never have to call.', by: 'Support review, March' },
        { k: 'p', t: 'Today the app answers a late cancel like this, which tells the guest nothing:' },
        { k: 'code', lines: [[['POST', 't-code'], [' /orders/1042/cancel', 'fg']], [['409', 'warn'], [' Conflict', 'sec']], [['{ ', 't-sign'], ['"reason"', 't-code'], [': ', 't-sign'], ['"kitchen_started"', 't-sql'], [' }', 't-sign']]] },
        { k: 'files', files: [['cancel-flow.png', '184 KB'], ['support-calls-march.xlsx', '42 KB']] },
      ] }, { who: 'Noor Bakr', time: '2 h ago', text: 'Support gets about ten of these calls a week. Before cooking starts would already cover most of them.' }] },
    'CRT-806': { title: 'Refund report for shops', status: 'In Progress', stage: 1, mine: false, owner: 'Ida Holm', type: 'Task', priority: 'Medium', assignee: 'Ida Holm', reporter: 'You', sprint: 'Sprint 31', updated: 'yesterday',
      body: ['Shops ask for one list of the refunds of a month, with the reason for each.'], criteria: ['One row per refund', 'It can be downloaded as CSV'],
      touches: [{ m: 'GET', path: '/shops/{id}/refunds', note: 'in 1 flow', c: 'var(--info)' }], files: ['RefundReport.cs'], links: [{ k: 'Is blocked by', v: 'CRT-820 Guests can cancel an order' }],
      comments: [{ who: 'Ida Holm', time: 'yesterday', text: 'First draft is up. The reason column is empty for refunds older than March.' }] },
    'CRT-733': { title: 'Late orders are accepted after closing', status: 'In Progress', stage: 3, mine: true, task: 52, type: 'Bug', priority: 'High', assignee: 'You', reporter: 'Ida Holm', sprint: 'Sprint 31', updated: '5 min ago',
      body: ['Trattoria Nove closes at 22:00. Last Friday three orders came in after that and were accepted. The kitchen had gone home.'], criteria: ['An order after closing is refused', 'The guest is told the shop is closed'],
      touches: [{ m: 'POST', path: '/orders', note: 'in 1 flow', c: 'var(--ok)' }], files: ['OrderService.cs'], links: [],
      comments: [{ who: 'Ida Holm', time: '15:02', text: 'Can the message tell guests when the shop opens again?' }] },
    'CRT-719': { title: 'Send a confirmation email', status: 'To Do', stage: 0, mine: true, task: 47, type: 'Story', priority: 'Medium', assignee: 'You', reporter: 'Noor Bakr', sprint: 'Sprint 31', updated: 'Monday',
      body: ['Guests ask whether the order went through. Send one email when it is accepted.'], criteria: ['One email per accepted order'], touches: [{ m: 'POST', path: '/orders', note: 'in 1 flow', c: 'var(--ok)' }], files: ['OrderService.cs', 'Mailer.cs'], links: [], comments: [] },
    'CRT-741': { title: 'Menu needs photos', status: 'In Progress', stage: 2, mine: true, task: 45, type: 'Story', priority: 'High', assignee: 'You', reporter: 'Noor Bakr', sprint: 'Sprint 31', updated: 'today',
      body: ['Guests order more when they see the dish.'], criteria: ['Every dish shows its photo'], touches: [{ m: 'GET', path: '/shops/{id}/menu', note: 'in 1 flow', c: 'var(--info)' }], files: ['MenuService.cs'], links: [], comments: [] },
  };

  // The task every page follows. `pos` is how far it is: 0 Planned, 1 Building, 2 Testing (a check fails), 3 In review (asks you), 4 Done.
  heroAnswer() { return this.state.answers[52]; }
  hero() {
    const S = this.state, pos = S.pos, ans = this.heroAnswer();
    const back = pos === 3 && ans === 'Add It';
    const base = { stage: back ? [1, 1, 2, 3, 3, 3][S.moStep || 0] : pos, people: [], passed: 0, failed: 0, total: 3, pr: null };
    if (pos === 0) return Object.assign(base, { line: 'Starts when a Builder is free', when: '3 min' });
    if (pos === 1) return Object.assign(base, { line: 'Writing the check in OrderService', people: ['B'], when: '12 min' });
    if (pos === 2) return Object.assign(base, { line: '1 check failed, sent back to the Builder', lineC: 'var(--bad)', people: ['B'], passed: 1, failed: 1, when: '4 min', tag: 'Sent back 1\u00d7' });
    if (pos === 3 && !ans) return Object.assign(base, { people: ['R'], passed: 3, pr: '8768', when: '4 min', line: 'In review, one note is open',
      ask: { q: 'Add opensAt to the refusal?', why: 'Ida Holm asked in Jira for the next opening time. That adds a field to the response of POST /orders, and changes to the API are yours to decide.', answers: ['Add It', 'Keep As Is'], full: ['Add It', 'Keep As Is'] } });
    if (back && S.moStep === 2) return Object.assign(base, { line: 'Testing the new field', people: ['T'], passed: 3, total: 4, pr: '8768', when: 'now' });
    if (back && S.moStep > 2) return Object.assign(base, { line: 'In review, 2 approvals', people: ['R'], passed: 4, total: 4, pr: '8768', prState: 'approved', when: 'now' });
    if (back) return Object.assign(base, { line: 'Adding opensAt to the refusal', people: ['B'], passed: 3, total: 4, pr: '8768', when: 'now', tag: 'From review' });
    if (pos === 3) return Object.assign(base, { line: 'In review, 1 approval', people: ['R'], passed: 3, pr: '8768', prState: 'approved', when: '6 min' });
    return Object.assign(base, { line: 'Version 8', passed: 4, total: 4, pr: '8768', when: '15:30' });
  }
  // A task that is a Jira issue is called by its key, everywhere; the team's own number names the rest.
  ref(id) { const t = this.TASKS[id]; return t && t.ticket && !(t.hero && this.state.unlinked) ? t.ticket : '#' + id; }
  task(id) {
    const t = this.TASKS[id];
    if (t.hero) return Object.assign({}, t, this.hero(), { ticket: this.state.unlinked ? null : t.ticket });
    const a = this.state.answers[id];
    if (id === 43 && a) return Object.assign({}, t, { ask: null, line: 'Pull request 8770 is open', pr: '8770', when: 'now' });
    if (id === 50 && a === 'Allow for #50 Only') return Object.assign({}, t, { ask: null, line: 'Changing the deposit rule', when: 'now' });
    if (id === 50 && a === 'Decline') return Object.assign({}, t, { ask: null, line: 'Declined. The Lead plans it without the rule change', when: 'now' });
    if (id === 49 && this.state.taskTrouble && !a) return Object.assign({}, t, this.TROUBLE[this.state.taskTrouble]);
    if (id === 49 && a) return Object.assign({}, t, { line: a === 'Stop Here' ? 'Stopped. The branch is kept as it is' : 'Going on', when: 'now' });
    return t;
  }
  HERO_CHECKS = ['An order after closing is refused', 'An order at closing time exactly is refused', 'Open shops still accept orders', 'The refusal says when the shop opens again'];
  checksOf(id) {
    const t = this.task(id), S = this.state;
    if (!t.hero) return (t.checks || []).map((text, i) => ({ text, state: i < (t.passed || 0) ? 'ok' : i < (t.passed || 0) + (t.failed || 0) ? 'bad' : 'none', proof: i < (t.passed || 0) ? 'Tested' : '' }));
    const pos = S.pos, four = pos === 4 || this.heroAnswer() === 'Add It';
    const st = pos < 2 ? ['none', 'none', 'none'] : pos === 2 ? ['ok', 'bad', 'none'] : ['ok', 'ok', 'ok'];
    const proof = ['Flow, step 3', 'Flow, step 4', 'Flow, step 2'];
    const out = this.HERO_CHECKS.slice(0, 3).map((text, i) => ({ text, state: st[i], proof: st[i] === 'none' ? 'Not run' : proof[i], go: () => this.openFlow(i === 2 ? 1 : i + 2) }));
    if (four) out.push({ text: this.HERO_CHECKS[3], state: pos === 4 || S.moStep > 2 ? 'ok' : 'none', proof: pos === 4 || S.moStep > 2 ? 'Flow, step 4' : 'Not run', go: () => this.openFlow(3) });
    return out;
  }
