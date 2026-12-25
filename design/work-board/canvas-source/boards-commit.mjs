// The Committer: at every hand-over it keeps what the task needs, leaves the rest out and writes the commits.
const T = { at: 'task', task: 52, pos: 1 }, OWN = { bar: true, at: 'file', openFile: 0, leadShut: true, rwRuns: [] };
export const COMMIT = [
  { name: 'Commits: only what the task needs goes in, and what stays out says why', boards: [
    { file: 'CommitTask.dc.html', title: '1. A task just handed over: 2 commits, 5 files left out. Click \u201c2 commits\u201d or the Left out chip to see them', init: { ...T, cm: 'left' } },
    { file: 'CommitLeft.dc.html', title: '2. Changes: what is in each commit, and what is not. The line above the diff says why, with Include, Move to Its Own Task and Discard', init: { ...T, cm: 'left', tview: 'changes', file: 3 } },
    { file: 'CommitLeftLight.dc.html', title: '3. The same in Islands Light, on a key that was found: it never goes in, and it is not shown', init: { ...T, cm: 'left', tview: 'changes', file: 5 }, light: true },
    { file: 'CommitWork.dc.html', title: '4. While it sorts: an hourglass on Commits, and the task is with the Committer', init: { ...T, cm: 'work' } },
    { file: 'CommitClean.dc.html', title: '5. Nothing left out, in Islands Light: one row and one line of history, no message', init: { ...T, cm: 'clean' }, light: true },
  ] },
  { name: 'When only you can say: one question, where all questions are', boards: [
    { file: 'CommitAsk.dc.html', title: '1. A file that could go either way. It stays out until you answer, so nothing waits', init: { pos: 1, cm: 'ask', waitOpen: 'CRT-733' } },
    { file: 'CommitSecret.dc.html', title: '2. A key inside a file the task needs: held back, with the way out as the first answer', init: { ...T, cm: 'secret', tview: 'changes', file: 0, unified: true } },
  ] },
  { name: 'The Committer in the Factory tab', boards: [
    { file: 'CommitTeam.dc.html', title: '1. A member of the team like the others, with the rules it keeps to. Press Edit', init: { view: 'health', fsec: 'team', pos: 1, cm: 'left' } },
    { file: 'CommitRules.dc.html', title: '2. The rules are changed where they stand. The message shows an example of each style', init: { view: 'health', fsec: 'team', pos: 1, cm: 'left', cmEditAt: true } },
    { file: 'CommitHealth.dc.html', title: '3. Left out again and again: Health offers one line in .gitignore', init: { view: 'health', pos: 1, cm: 'left', hopen: 'ignore' } },
  ] },
  { name: 'Your own changes: the same help in the Commit window', boards: [
    { file: 'CommitOwn.dc.html', title: '1. The Commit window with your changes. Press Sort and Commit', init: { ...OWN, cmOwn: 'open' } },
    { file: 'CommitOwnPlan.dc.html', title: '2. Two commits are proposed, in Islands Light. Edit a message, move a file, then one press. Nothing is pushed', init: { ...OWN, cmOwn: 'plan' }, light: true },
  ] },
];
