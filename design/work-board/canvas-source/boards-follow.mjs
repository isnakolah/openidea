// Follow: look into what the team does, without your own window moving.
const F = { bar: true, at: 'follow', flOn: true, flBack: { at: 'work', view: 'board' } };
const at = (n, who = 52, pos) => ({ ...F, flWho: who, flN: { 52: n }, pos: pos === undefined ? (n < 9 ? 1 : n < 14 ? 2 : 3) : pos });
export const FOLLOW = [
  { name: 'Follow: how it works', boards: [
    { file: 'FollowModel.dc.html', title: '1. The model on one sheet: a tab, a line, a key. What moves by itself, and what never does', page: 'follow', init: {} },
    { file: 'FollowStart.dc.html', title: '2. Where it starts: the viewfinder on a card, in the card\u2019s menu, on the head of a task, beside \u201cBuilder is writing\u201d. Click any of them', init: { bar: true, pos: 1, flN: { 52: 5 }, flDemoCard: true, flNames: true } },
    { file: 'FollowTeam.dc.html', title: '3. Everyone: who needs you, who works on what, who waits for what. A row, or its number, goes there', init: { ...at(5, 'all') } },
  ] },
  { name: 'Follow a task: what its member does, as it happens', boards: [
    { file: 'FollowEdit.dc.html', title: '1. The Builder writes: the lines as they change, why in its own words, and what comes next. Move the mouse and it goes on by itself', init: at(5) },
    { file: 'FollowEditLight.dc.html', title: '2. The same in Islands Light', init: at(5), light: true },
    { file: 'FollowRun.dc.html', title: '3. It runs a command: the end of the output, a key is hidden, the hand icon takes the run over', init: at(2) },
    { file: 'FollowTests.dc.html', title: '4. It runs the tests: counts first, then what fails', init: at(7) },
    { file: 'FollowBehind.dc.html', title: '5. You look closer, so the picture stands still. Three steps are new; Catch Up, or End, goes on', init: { ...at(7), flSee: 3 } },
    { file: 'FollowBeside.dc.html', title: '6. Back in your own file: the line under it goes on, opened for a look. The place in the title bar is yours, not the Builder\u2019s', init: { ...at(5), at: 'file', openFile: 1, flMine: true, flPeek: true, flSee: 2, flBack: null } },
  ] },
  { name: 'The task goes on to the next member, and you go with it', boards: [
    { file: 'FollowCommitter.dc.html', title: '1. The Committer: what goes in, what stays out and why. One line says it was handed over', init: at(8) },
    { file: 'FollowTester.dc.html', title: '2. The Tester in its browser, in Islands Light: a picture with its time, and what the criterion asks for', init: at(10), light: true },
    { file: 'FollowReviewer.dc.html', title: '3. The Reviewer: the diff it reads, and its note on the line', init: { ...at(14), answers: { 52: 'Keep As Is' } } },
  ] },
  { name: 'Step in, and look back', boards: [
    { file: 'FollowAsks.dc.html', title: '1. It asks you: the answer is given here, above the change it is about', init: at(5, 50) },
    { file: 'FollowHeld.dc.html', title: '2. You wrote to the Builder and stopped it at its next step. Hand it back with one press', init: { ...at(5), flSaid: { id: 52, t: 'Keep the text for a closed shop in one place.', i: 4, read: true }, flHeld: { 52: true }, flSayOpen: true } },
    { file: 'FollowAway.dc.html', title: '3. Back after 25 minutes or a restart, in Islands Light: four lines say what happened, each leads to its step', init: { ...at(13), flSee: 3, flAway: true }, light: true },
  ] },
  { name: 'When it does not go on', boards: [
    { file: 'FollowWaits.dc.html', title: '1. It waits at a limit: for what, how long, and the way around it', init: { ...at(5), flCase: 'limit' } },
    { file: 'FollowFailed.dc.html', title: '2. Its model is not allowed: said once, not tried again, with the next best one ready', init: { ...at(3), flCase: 'model' } },
    { file: 'FollowNobody.dc.html', title: '3. Nobody works, in Islands Light: what is next, or a look back', init: { ...at(5, 'all'), flCase: 'nobody', leadShut: true, rwRuns: [] }, light: true },
    { file: 'FollowNarrow.dc.html', title: '4. A window of 900 px: the steps are behind an icon, everything else stays', w: 900, init: { ...at(7), leadShut: true } },
  ] },
];
