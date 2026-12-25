// Every artboard is the whole prototype, opened at one place.
export const SECTIONS = [
  { name: 'Board', boards: [
    { file: 'Main.dc.html', title: 'The board: a card that needs you says so, and opens its question' },
    { file: 'BoardDone.dc.html', title: 'Done opened: the board scrolls sideways', init: { doneOpen: true } },
    { file: 'BoardUpdates.dc.html', title: 'Only what changed in Jira or Azure DevOps since you looked', init: { onlyUpd: true } },
    { file: 'LightBoard.dc.html', title: 'Islands Light', light: true },
    { file: 'Limits.dc.html', title: 'Limits: the ring in the status bar opens it. The IDE and every worktree are counted, with the plan and the spend', init: { limitsOpen: true } },
    { file: 'LimitsFull.dc.html', title: 'At a limit: new starts wait in line, nothing running is stopped, Islands Light', init: { limitsOpen: true, limitsFull: true }, light: true },
    { file: 'Lead.dc.html', title: 'One Lead for the whole board: asked about another task while you are on this one', init: { at: 'task', leadDemo: true } },
    { file: 'LeadWorktree.dc.html', title: 'In a task\u2019s worktree: the Lead window is the same, and what waits for you stays on top of the message box', init: { at: 'file' } },
    { file: 'LeadHandover.dc.html', title: 'What the Lead passed on is in the other task\u2019s activity', init: { at: 'task', task: 50, leadDemo: true } },
  ] },
  { name: 'A task, from planned to done: what it is, its checks, its activity', boards: [
    { file: 'TaskPlanned.dc.html', title: '1. Planned, the Jira text read in full', init: { at: 'task', pos: 0, jiraOpen: true } },
    { file: 'TaskBuilding.dc.html', title: '2. Building, in its own worktree', init: { at: 'task', pos: 1 } },
    { file: 'TaskFailed.dc.html', title: '3. Testing: a check failed, sent back', init: { at: 'task', pos: 2 } },
    { file: 'Task.dc.html', title: '4. In review: the question is a comment in the activity', init: { at: 'task' } },
    { file: 'TaskDone.dc.html', title: '5. Done', init: { at: 'task', pos: 4 } },
  ] },
  { name: 'Changes: the IDE\u2019s diff viewer', boards: [
    { file: 'Changes.dc.html', title: 'Side by side: the team\u2019s note and the pull request\u2019s comments sit on their lines', init: { at: 'task', tview: 'changes' } },
    { file: 'ChangesUnified.dc.html', title: 'Unified, with coverage, Islands Light', init: { at: 'task', tview: 'changes', unified: true, cov: true, file: 2 }, light: true },
  ] },
  { name: 'Checks and flows: the IDE\u2019s own tools', boards: [
    { file: 'Checks.dc.html', title: 'Checks: the failing test', init: { at: 'task', pos: 2, tview: 'checks' } },
    { file: 'Coverage.dc.html', title: 'Checks: coverage of the changed lines', init: { at: 'task', tview: 'checks', check: 'coverage' } },
    { file: 'Flow.dc.html', title: 'Flow: step 4 fails', init: { at: 'task', pos: 2, tview: 'flows' } },
    { file: 'FlowLight.dc.html', title: 'Flow: all six pass, Islands Light', init: { at: 'task', tview: 'flows', step: 2 }, light: true },
    { file: 'Debug.dc.html', title: 'Debug This Step: stopped on the line', init: { at: 'file', pos: 2, bottom: 'debug' } },
    { file: 'Database.dc.html', title: 'Database: the step\u2019s rows in a console', init: { at: 'console', pos: 2 } },
  ] },
  { name: 'Usage: what a task used', boards: [
    { file: 'Usage.dc.html', title: 'Usage of a task: tokens, time, machine and what was loaded, by agent, status, tool and turn', init: { at: 'task', tview: 'usage' } },
    { file: 'UsageLight.dc.html', title: 'While it is still building, Islands Light', init: { at: 'task', pos: 2, tview: 'usage' }, light: true },
  ] },
  { name: 'Standup: what was done, where it is and what to ask, in plain words. Ask it for more', boards: [
    { file: 'Standup.dc.html', title: 'One list: number first, one line on what it does, where it is, what to ask', init: { view: 'standup' } },
    { file: 'StandupAsk.dc.html', title: 'After a question about #48: the answer is added under it, and the next one is about Moving, Islands Light', init: { view: 'standup', sdNotes: { 48: true }, sdScope: 'Moving', sdWho: true }, light: true },
  ] },
  { name: 'Jira tickets', boards: [
    { file: 'Ticket.dc.html', title: 'Yours, not started: Hand to Team', init: { at: 'ticket' } },
    { file: 'TicketLong.dc.html', title: 'A long Jira comment opened: its table, steps, quote, code and files are all kept', init: { at: 'ticket', ticket: 'CRT-820', openNotes: { 'CRT-8200': true } } },
    { file: 'TicketDraft.dc.html', title: 'Comment without leaving: the Lead drafted it, you post it', init: { at: 'ticket', ticket: 'CRT-820', cdrafts: { 'box:CRT-820': 'Summary so far: a guest can cancel until the kitchen starts on any dish, and partly started orders stay with the shop. I am handing this to the team with those four criteria.' }, drafted: { 'box:CRT-820': true } } },
    { file: 'TicketHanded.dc.html', title: 'After Hand to Team: it is a task', init: { at: 'task', task: 57, handed: true } },
    { file: 'TicketLinked.dc.html', title: 'Linked automatically to a task', init: { at: 'ticket', ticket: 'CRT-733' } },
    { file: 'TicketFollow.dc.html', title: 'Someone else\u2019s, you follow it', init: { at: 'ticket', ticket: 'CRT-806' }, light: true },
    { file: 'TicketOffline.dc.html', title: 'When Jira cannot be read', init: { at: 'ticket', trouble: 'jira' } },
  ] },
  { name: 'In the activity: Jira and pull request comments, replies and permissions', boards: [
    { file: 'Comments.dc.html', title: 'The whole activity, oldest first', init: { at: 'task', allAct: true } },
    { file: 'CommentsReply.dc.html', title: 'One Reply: write it yourself, or send it to the team', init: { at: 'task', reply: { id: 'n2', mode: 'src' }, cdrafts: { n2: 'Good catch, we will add that case.' } } },
    { file: 'CommentsSent.dc.html', title: 'Checked or drafted by the team: you confirm here before it posts, Islands Light', init: { at: 'task', cm: { n2: { sent: true, note: '', pending: { by: 'team', text: 'Agreed. The Tester is adding a case for a shop that closes at 01:00.' } }, n1: { pending: { by: 'you', text: 'Yes, the message will say when the shop opens again.' } } } }, light: true },
    { file: 'CommentsWrite.dc.html', title: 'Write from the task: to the team, to Jira or to the pull request, with Improve With Claude', init: { at: 'task', dest: { t52: 'jira' }, improved: { t52: 'thx ida, deciding today if refusal says when shop opens again, will answer here. the closing time edge is fixed in pr 8768' }, drafts: { t52: 'Thanks, Ida. I am deciding today whether the refusal also says when the shop opens again, and I will answer here.\n\nThe order placed exactly at closing time is fixed in pull request 8768.' } } },
    { file: 'CommentsResolved.dc.html', title: 'A pull request thread resolved from here, and a comment taken to the Lead', init: { at: 'task', cm: { n2: { status: 'Resolved' } }, leadAbout: 'Ida Holm in CRT-733: Can the message tell guests when the shop opens again?' } },
    { file: 'Permission.dc.html', title: 'A permission arrives as a comment, with its answers', init: { at: 'task', task: 50 } },
  ] },
  { name: 'Reviewing someone else\u2019s pull request', boards: [
    { file: 'Review.dc.html', title: 'The Reviewer drafted the comments: you pick, change and send. Votes and what blocks the merge are on the right', init: { at: 'review' } },
    { file: 'ReviewSent.dc.html', title: 'Sent: your comments are threads here, with the answers, and you write on the pull request from the box, Islands Light', init: { at: 'review', rsent: true }, light: true },
  ] },
  { name: 'The Lead learns: what keeps going wrong, what it fixed, what it suggests', boards: [
    { file: 'Health.dc.html', title: 'Health: the week in numbers, what the Lead suggests with what the record shows, and what it fixed', init: { view: 'health' } },
    { file: 'HealthApplied.dc.html', title: 'After Add the Check: in effect with before and since, and one put off, Islands Light', init: { view: 'health', learned: { edge: true }, later: { wait: true } }, light: true },
  ] },
  { name: 'Design and Browser', boards: [
    { file: 'Design.dc.html', title: 'Design: two options wait for your choice', init: { view: 'design' } },
    { file: 'DesignChosen.dc.html', title: 'Design: chosen, with notes', init: { view: 'design', choice: 'A' } },
    { file: 'DesignBuilt.dc.html', title: 'Design: next to what was built', init: { view: 'design', choice: 'A', pos: 4, dstep: 3 }, light: true },
    { file: 'Browser.dc.html', title: 'Browser: the Tester drives, you can take over', init: { view: 'browser', choice: 'A' } },
    { file: 'BrowserEmpty.dc.html', title: 'Browser: nothing is running', init: { view: 'browser', running: false } },
  ] },
  { name: 'Empty and loading', boards: [
    { file: 'Empty.dc.html', title: 'First day: nothing planned', init: { mode: 'empty' } },
    { file: 'Loading.dc.html', title: 'While Jira is read', init: { mode: 'loading' } },
    { file: 'NoMatch.dc.html', title: 'Search with no match', init: { searchOpen: true, q: 'invoice' } },
  ] },
  { name: 'When something is wrong', boards: [
    { file: 'LeadDown.dc.html', title: 'The Lead does not answer', init: { trouble: 'lead' } },
    { file: 'Paused.dc.html', title: 'The factory is paused', init: { trouble: 'paused' }, light: true },
    { file: 'Stuck.dc.html', title: 'A Builder stopped answering', init: { at: 'task', task: 49, taskTrouble: 'stuck' } },
    { file: 'Merge.dc.html', title: 'Main changed the same line', init: { at: 'task', task: 49, taskTrouble: 'merge' } },
  ] },
];
export const BOARDS = SECTIONS.flatMap((s) => s.boards);
// Earlier artboards that stay on the canvas until their new version is in.
export const KEEP_OLD = [];
