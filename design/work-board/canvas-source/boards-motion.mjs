// Motion: how things come, go and change places. First the sheet, a page of its own where every row has Play; then real pages, each set up so one click shows a moment.
const LEAD = { drafts: { lead: 'What is left before Friday?' } };
export const MOTION = [
  { name: 'Motion: a thing shows where it came from or where it went', boards: [
    { file: 'MotionSheet.dc.html', title: '1. The motion sheet: press Play on a row to see it again, or A Quarter Speed first to see how it moves', page: 'motion', init: { moSheet: true } },
    { file: 'MotionSheetLight.dc.html', title: '2. The same in Islands Light', page: 'motion', init: { moSheet: true }, light: true },
  ] },
  { name: 'Motion on the real pages: one click each', boards: [
    { file: 'MotionAsk.dc.html', title: 'Ask the Lead. Press the arrow in its box: your words go up into the conversation, it writes, and the answer lands', init: LEAD },
    { file: 'MotionChat.dc.html', title: 'Ask on a task. Press the arrow in the box at the bottom, wait for the answer, then press Close: both go up into Activity', init: { at: 'task', oAttach: 'n1', oDest: 'team', oBox: 'Can we do it without changing the API?' } },
    { file: 'MotionAttach.dc.html', title: 'Point at the comment of Ida Holm and press its speech bubble: the comment comes down to the box', init: { at: 'task', oFilter: 'Comments' } },
    { file: 'MotionStory.dc.html', title: 'Work that flows in. Press Add It in Waits for you: the fourth criterion comes in, then the Builder, the Tester and the merge, one after the other', init: { at: 'task', moStory: true, waitOpen: 'CRT-733' } },
    { file: 'MotionBoard.dc.html', title: 'A card that travels. Press Add It in Waits for you and watch CRT-733 go through the columns', init: { moStory: true, waitOpen: 'CRT-733' } },
    { file: 'MotionHand.dc.html', title: 'Press Hand to Team on CRT-820: the dashed ticket becomes a card of the team where it stands', init: {} },
    { file: 'MotionHealth.dc.html', title: 'Health. Press Add the Check: the suggestion goes to what is in effect, and every count follows', init: { view: 'health', hopen: 'edge' } },
    { file: 'MotionHealthAsk.dc.html', title: 'Health in Islands Light. Press the arrow in the box: the Lead answers with a new suggestion', init: { view: 'health', hdraft: 'Too long, I only read the first two lines. Keep it short.', habout: { id: 'guest', name: 'Start with what the guest notices' } }, light: true },
    { file: 'MotionTicket.dc.html', title: 'Opening in place. Press the expand button of the ticket, then a criterion', init: { at: 'task' } },
    { file: 'MotionRun.dc.html', title: 'Press the hammer, or open the run list with the arrow beside the name', init: { bar: true } },
    { file: 'MotionLead.dc.html', title: 'Press Hide on the Lead window, then Agents on the right to have it back. Islands Light', init: {}, light: true },
  ] },
];
