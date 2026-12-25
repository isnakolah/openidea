// The title bar of the factory's way of working: where, Build, Run.
const B = { bar: true };
const SAME = [
  { id: 'a', at: 52, conf: 'api', who: 'T', mins: 12 },
  { id: 'e', at: 43, conf: 'api', who: 'R', mins: 6 },
  { id: 'b', at: 45, conf: 'web', who: 'T', mins: 31 },
  { id: 'c', at: 48, conf: 'tests', who: 'B', mins: 1, note: '14 of 61' },
  { id: 'y', at: 'main', conf: 'api', who: 'Y', mins: 48 },
];
export const RUN = [
  { name: 'Title bar: where, Build, Run', boards: [
    { file: 'RunBoard.dc.html', title: '1. On the board: Build and Run work in the project itself, so the place is only an icon. It changed after its last build. Three more run elsewhere', init: { ...B } },
    { file: 'RunTask.dc.html', title: '2. On the tab of CRT-733: the same buttons work in its worktree. It is built, and the Tester runs the API there', init: { ...B, at: 'task' } },
    { file: 'RunTaskLight.dc.html', title: '3. The same in Islands Light', init: { ...B, at: 'task' }, light: true },
    { file: 'RunPlaces.dc.html', title: '4. Where: it follows the tab, or stays at one place. What is wrong or runs in a place is said beside it', init: { ...B, at: 'task', rwPop: 'place' } },
    { file: 'RunNarrow.dc.html', title: '5. A window of 1000 px: everything still fits. Narrower than this, the branch is cut first, then the port and the count go, and the buttons stay', w: 1000, init: { ...B, at: 'task', leadShut: true } },
  ] },
  { name: 'The Run dropdown: what runs in every worktree, then what can be started here', boards: [
    { file: 'RunOpen.dc.html', title: '1. The API runs in two worktrees and in the project itself, each on its own port; below, what CRT-733 can start, its own API flow and checks included', init: { ...B, at: 'task', rwPop: 'run', rwRuns: SAME } },
    { file: 'RunOpenLight.dc.html', title: '2. From the board, in Islands Light: the same list, and a start goes to the project itself', init: { ...B, rwPop: 'run' }, light: true },
    { file: 'RunTaken.dc.html', title: '3. Taken over: the Tester\u2019s run is yours now, its console is open, and you can hand it back', init: { ...B, at: 'task', rwWin: { kind: 'run', run: 'a' }, rwRuns: [{ id: 'a', at: 52, conf: 'api', who: 'Y', was: 'T', mins: 12 }, ...SAME.slice(2, 4)], toast: { text: 'It is yours now. The Tester leaves it alone.', undo: null } } },
    { file: 'RunWaits.dc.html', title: '4. Memory is at its limit: your start waits in line and goes by itself, or now if you say so', init: { ...B, rwPop: 'run', limitsFull: true, rwBuilds: { main: { s: 'ok', who: 'Y', when: '15:06' } }, rwRuns: [{ id: 'w', at: 'main', conf: 'api', who: 'Y', mins: 0, wait: true }, { id: 'a', at: 52, conf: 'api', who: 'T', mins: 12 }, { id: 'b', at: 45, conf: 'web', who: 'T', mins: 31 }, { id: 'c', at: 45, conf: 'tests', who: 'T', mins: 1, wait: true }] } },
  ] },
  { name: 'Build, on its own at the left', boards: [
    { file: 'BuildRunning.dc.html', title: '1. Run was pressed and the code had changed: Build shows how far it is, Run starts after it', init: { ...B, rwLaunch: { at: 'main', conf: 'api' }, rwBuilds: { main: { s: 'now', who: 'Y', pct: 57 } } } },
    { file: 'BuildFailed.dc.html', title: '2. The Builder\u2019s build of #49 failed: the hammer carries a red mark in the title bar, and the Build window has the errors', init: { ...B, at: 'task', task: 49, rwWin: { kind: 'build', at: 49 } } },
    { file: 'BuildFailedLight.dc.html', title: '3. The same in Islands Light', init: { ...B, at: 'task', task: 49, rwWin: { kind: 'build', at: 49 } }, light: true },
  ] },
];
