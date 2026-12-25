// Making an existing project a factory: the Work tab from one button to a running board, and what can go wrong on the way.
const S = { bar: true, rwRuns: [], rwBuilds: { main: { s: 'ok', who: 'Y', when: '13:20' } }, pos: 1 };
export const SETUP = [
  { name: 'Make an existing project a factory: one command, one button, and the Work tab fills in', boards: [
    { file: 'SetupFind.dc.html', title: '1. A project without a factory has no Work tab. Shift twice, type factory, Enter: the command opens it', init: { ...S, pos: 0, at: 'file', openFile: 0, suAt: 'none', suFind: true } },
    { file: 'SetupSettings.dc.html', title: '2. The same button in Settings, Software Factory', init: { ...S, pos: 0, at: 'file', openFile: 0, suAt: 'none', suSet: true } },
    { file: 'SetupStart.dc.html', title: '3. The Work tab opens on one button. Press Make It a Factory: the whole flow plays from here. Not Now closes the tab again', init: { ...S, suAt: 'start' } },
    { file: 'SetupReading.dc.html', title: '4. Reading: work that already exists comes onto the board as it is found, and the facts fill in above it. Press Stop, then Go On', init: { ...S, suAt: 'read', suN: 4 } },
    { file: 'SetupReady.dc.html', title: '5. The plan: three solid cards are the team\u2019s, dashed ones stay with their owners. Click any fact or card to correct it, then Start', init: { ...S, suAt: 'ready' } },
    { file: 'SetupReadyLight.dc.html', title: '6. The same in Islands Light', init: { ...S, suAt: 'ready' }, light: true },
    { file: 'SetupCard.dc.html', title: '7. A card says where it came from. A wrong match is taken off with its cross, and Hand to Team makes it the team\u2019s', init: { ...S, suAt: 'ready', suPop: { card: 'deposits', x: '483px', y: '242px' } } },
    { file: 'SetupStarted.dc.html', title: '8. Started: the same board, now running. What was found and the way back stay in one line', init: { ...S, suAt: 'on' } },
    { file: 'SetupUndoLight.dc.html', title: '9. Undo the Start, in Islands Light: what goes and what stays. Press it to be back at the plan', init: { ...S, suAt: 'on', suAsk: true }, light: true },
  ] },
  { name: 'When something is missing: said where it belongs, with the one thing to do', boards: [
    { file: 'SetupNoGit.dc.html', title: '1. Not in Git: the same button does that first, and says what goes in', init: { ...S, suAt: 'start', suCase: 'nogit' } },
    { file: 'SetupRemote.dc.html', title: '2. On a server over SSH where no agent is installed: the button installs it there and goes on', init: { ...S, suAt: 'start', suCase: 'remote' } },
    { file: 'SetupTool.dc.html', title: '3. A tool is missing: Build and Tests say so, and Install runs it where you can watch', init: { ...S, suAt: 'ready', suCase: 'tool', suPop: { fact: 'build', x: '18px', y: '150px' } } },
    { file: 'SetupFailing.dc.html', title: '4. Tests already fail on main: repairing them goes first, or Leave Them', init: { ...S, suAt: 'ready', suCase: 'failing', suPop: { fact: 'tests', x: '18px', y: '176px' } } },
    { file: 'SetupNothing.dc.html', title: '5. No open work was found: the Lead asks the one question left. Pick an answer or write your own, and Start appears', init: { ...S, suAt: 'ready', suCase: 'nothing' } },
    { file: 'SetupNarrow.dc.html', title: '6. A window of 1000 px with the Lead hidden: the button is above the board, so nothing is lost', w: 1000, init: { ...S, suAt: 'ready', leadShut: true } },
  ] },
];
