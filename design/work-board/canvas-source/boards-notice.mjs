// Notices: what the IDE tells you in passing. In the status bar, where the path is, so nothing covers the work.
const BUILD = { tone: 'bad', head: 'Build failed', text: "'Queue' has no member 'First'", place: 'WaitingList.cs:31', act: 'Fix with Claude', go: 'fix' };
const MEM = { tone: 'warn', head: 'Memory is at its limit', text: '2 starts wait until something stops.', act: 'Open Limits', go: 'limits' };
const TOLD = { tone: 'info', text: 'Ida Holm commented on CRT-733.' };
export const NOTICE = [
  { name: 'Notices: a small island in the status bar, where the path was', boards: [
    { file: 'Notice.dc.html', title: '1. Something you did: one line with Undo. It unrolls from its icon in a fifth of a second and nothing beside it moves. Set a card aside to see one come in', init: { toast: { text: '#53 is set aside.', undo: true } } },
    { file: 'NoticeWarn.dc.html', title: '2. Something to act on: the icon carries the tone, the words stay in the bar\u2019s own ink, the action is one click. It stays until handled; 1 of 3 steps through the others', init: { limitsFull: true, toast: { ...MEM, n: 1, of: 3, others: [BUILD, TOLD] } } },
    { file: 'NoticeError.dc.html', title: '3. A failure on the tab of #49: what, where, and Fix with Claude', init: { at: 'task', task: 49, toast: { ...BUILD, n: 1, of: 2, others: [MEM] } } },
    { file: 'NoticeLight.dc.html', title: '4. The same in Islands Light', init: { limitsFull: true, toast: { ...MEM, n: 1, of: 3, others: [BUILD, TOLD] } }, light: true },
    { file: 'NoticeNarrow.dc.html', title: '5. A window of 1000 px: the sentence gives way, the place and the buttons keep their size, and the whole text is in the tooltip', w: 1000, init: { at: 'task', task: 49, leadShut: true, toast: { tone: 'bad', head: 'Build failed', text: "Cannot convert 'Guest' to 'GuestId' in the call that seats the next guest when a table frees up", place: 'WaitingListController.cs:18', act: 'Fix with Claude', go: 'fix', n: 2, of: 2, others: [BUILD] } } },
  ] },
];
