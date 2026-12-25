// Several repositories in one factory: how the agents learn them, the brief on a ticket, and one window for all.
const P = { rp: true, at: 'work', view: 'health', fsec: 'repos', leadShut: true };
const W = { rpWork: { payments: true, 'kitchen-screen': true, 'shared-contracts': true } };
const T = (id, o = {}) => ({ rp: true, ...W, at: 'task', task: id, tview: 'overview', leadShut: true, bar: true, ...o });
export const REPOS = [
  { name: 'Several repositories: how it works, and how the agents learn them', boards: [
    { file: 'ReposModel.dc.html', title: '1. The model on one sheet: what they know, a brief before work, one task in one repository. Who reads what, and where it stops', page: 'repos', init: {} },
    { file: 'ReposFirst.dc.html', title: '2. The first time: orders alone was read, by rules, and works with six others. You tick the list once', init: { ...P, rpAt: 'first' } },
    { file: 'ReposReading.dc.html', title: '3. While it reads: what is known so far can be corrected at once. You can leave, or stop and keep what is there', init: { ...P, rpAt: 'reading' } },
    { file: 'ReposList.dc.html', title: '4. What they know: a list, seen from orders. What has no owner stays in sight; one step further is only a name', init: { ...P, ...W, rpAt: 'list' } },
    { file: 'ReposChanged.dc.html', title: '5. Later, in Islands Light: what changed since you last looked. Your word stands until you change it', init: { ...P, ...W, rpAt: 'list', rpNews: true }, light: true },
    { file: 'ReposOne.dc.html', title: '6. One repository: who uses it, what it uses, what it provides, where things are, and what the team learned', init: { ...P, ...W, rpAt: 'list', rpRepo: 'payments' } },
    { file: 'ReposEvidence.dc.html', title: '7. One connection: the line of code at both ends, and how the two were matched', init: { ...P, ...W, rpAt: 'list', rpRepo: 'payments', rpEv: true } },
    { file: 'ReposLearned.dc.html', title: '8. While building: the Builder asks the Architect, a neighbour nobody had seen is read, and what was learned goes back', init: T(58, { rpTold: true }) },
  ] },
  { name: 'The brief on a ticket: which repositories, and why', boards: [
    { file: 'BriefClear.dc.html', title: '1. One repository and clear evidence, in Islands Light: one line with its reasons and Undo. The work has started', init: T(58, { rpBOpen: { 'CRT-840': true } }), light: true },
    { file: 'BriefWaits.dc.html', title: '2. Several change, so it waits for you: a word for each repository, its evidence under it, and how it lands. Everything can be changed', init: T(57, { rpStage: 'waits', rpBOpen: { 'CRT-820kitchen-screen': true } }) },
    { file: 'BriefCard.dc.html', title: '3. The same on the board: the bell on the card asks, and can be answered there', init: { rp: true, ...W, rpStage: 'waits', leadShut: true, bar: true, rpDemo: '[data-card="t57"] ~ div [aria-haspopup="dialog"]' } },
    { file: 'BriefUnread.dc.html', title: '4. Something it needs could not be read, and a queue has no owner, in Islands Light: settle both in place, then approve', init: T(47, { rp719: true }), light: true },
    { file: 'BriefSubTasks.dc.html', title: '5. Approved: three sub-tasks in Jira, one for each repository. A sub-task carries its parent\u2019s key; two wait for the first', init: { rp: true, ...W, rpStage: 'split', leadShut: true, bar: true } },
    { file: 'BriefParent.dc.html', title: '6. The parent: where each part stands, and the brief folded to a line. It is Building as soon as one part is, and Done when all are', init: T(57, { rpStage: 'split' }) },
  ] },
  { name: 'One window for all of them', boards: [
    { file: 'ReposBoard.dc.html', title: '1. One board, in Islands Light: a repository is named only where it is not orders. The icon narrows the board to one', init: { rp: true, ...W, leadShut: true, bar: true, rpDemo: '#rp-filter' }, light: true },
    { file: 'ReposPlace.dc.html', title: '2. Open a task and the window goes to its worktree, in its repository. The title bar says which, and lists the others', init: T(58, { rpTree: true, rwPop: 'place' }) },
    { file: 'ReposTeam.dc.html', title: '3. The team: one Lead and one Architect, Builders and Testers per repository, one limit for the machine', init: { ...P, ...W, fsec: 'team' } },
    { file: 'ReposNew.dc.html', title: '4. The first work in a repository asks once: where it is cloned, commands, team. The commands were tried already', init: T(58, { rpNew: true, rpWork: {} }) },
  ] },
  { name: 'When it is not so simple', boards: [
    { file: 'ReposWrong.dc.html', title: '1. In the wrong repository, found halfway: the Builder stops and says why. What was written is kept', init: T(59, { rpWrong: true }) },
    { file: 'ReposUpgrade.dc.html', title: '2. A factory you have already, in Islands Light: one line, once. Nothing changes until you say so', init: { rp: true, rpHello: true, rpAlone: true, bar: true }, light: true },
    { file: 'ReposAlone.dc.html', title: '3. No neighbours: the page is one line, and no card, filter or bar shows any of this', init: { ...P, rpAt: 'alone', rpAlone: true } },
    { file: 'ReposNarrow.dc.html', title: '4. A window of 900 px: the columns that can wait are gone, the rest reads the same', w: 900, init: { ...P, ...W, rpAt: 'list', rpNews: true } },
  ] },
];
