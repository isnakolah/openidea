# Test round 2: tracks G (Setup) and U (would you like it, browser part)

Picture folder: `scratch/test2/GU/` (written below as `GU/`). Screen pictures are named `<Scene>-<width>-<theme>.png`.

## What was tested
- Frozen copy `63532dbca` at `http://localhost:1462/?factory=<Scene>`, Playwright **Chromium**. WebKit is not installed (`webkit-2370` missing), so nothing here is proven for WebKit: line breaks and truncation need a second look there.
- G: all 16 names in `SCREENS.setupPage` (the plan says 15), at 1440, 1100 and 900, Islands Light and Dark. Focus recorded for each. Keyboard paths, the fact popovers, More Actions, Choose Files, Another Agent, Start, Undo the Start, Stop then Go On.
- U: `FactoryBoard Task TicketWork TaskFailed TaskBuilding CommitTask CommitWork Factory FactoryLimits Health StandupTask Paused BrowserLight BrowserEmptyLight Stuck`, shot at 1440/1100/900 in both themes (`TaskBuilding` and `Stuck` at 1440 only). I looked at a selection of the pictures, not every one.
- No uncaught page or console error was recorded in the screen runs.

## Not tested
- The "For testers" steps of `fix1-browser.md` (all need the installed app) and of `fix1-setup.md` "Stop, Go On on a large project" (needs a real host).
- "Open the Review": none of the Setup scenes reaches it (it is only for a new project from an idea). Not exercised.
- Motion, Lead window closed/open on each scene, compact density, High Contrast.
- `#53` cannot be opened from `FactoryBoard` ("The sample has no task 53"): a limit of the sample, not reported.
- Sample artefacts seen and not reported: "Cannot read data sources" toast on `SetupFind`, "reading 'invoke'" on Install Claude Code / Another Agent.

## G: answers to the plan's questions
**Focus when the page opens** (the same at 1440, 1100 and 900; raw data `GU/setup.json`):

| Scene | `document.activeElement` |
|---|---|
| SetupStart, SetupNoGit, SetupRemote, SetupReading, SetupReady, SetupReadyLight, SetupPlanNoGit, SetupStarted, SetupNothing, SetupNarrow | **the editor's wrapper DIV** (no ring) |
| SetupFind | search field "Search query" |
| SetupSettings | "Search settings" field |
| SetupCard | "Hand to Team" in the popover |
| SetupUndoLight | "Cancel" in the dialog |
| SetupTool | "Command that installs it" field |
| SetupFailing | "Test command" field |

**Keyboard from `SetupFind` to a board:** possible, with three stops to think (bug 1, bug 4, and finding Start). Path that worked: ↓ Enter, Tab, Enter (or ⌘↵ after the Tab), wait, then Enter on Start (checked from `SetupReady`).

**Branches before Start:** unsure (bug 3). **"Make … a Factory":** not the same everywhere (bug 8). **Overflow at 900:** no page-wide overflow; the board scrolls sideways (bug 13) and fact values are cut in `SetupNarrow` (bug 11). **Stop then Go On:** a card taken off before Stop stayed off after Go On and in the final plan. **Undo the Start:** dialog lists Removed and Stays, Cancel is focused, Esc returns to the link.

## Bugs, by severity

### wrong

**1. The main button shows ⌘↵, and ⌘↵ does nothing when the page opens.**
- Scene: `SetupStart`, `SetupNoGit`, `SetupReady` (checked); the same focus in the other scenes of the first table row. Any theme and width.
- Steps: open the scene, press ⌘↵ without clicking or tabbing. Also: click empty space on the page, press ⌘↵.
- Expected: focus on the main button, and ⌘↵ presses it.
- Actual: nothing happens. Focus is on a wrapper DIV around the page. After one Tab (focus on the button) ⌘↵ works.
- Picture: `GU/SetupStart-1440-light.png`. Always.

**2. "2 folders you changed", but three folders are listed.**
- Scene `SetupReady`, any theme and width.
- Steps: read "Left alone" in the head, then open it.
- Expected: the same number. Actual: `orders` (2 files not committed), `orders-deposits` (4), `orders-queue` (3).
- Picture: `GU/pop-Leftalone.png`. Always.

**3. Nothing before Start says what happens to your own branches.**
- Scene `SetupReady` / `SetupReadyLight`.
- Steps: read the head, open "Left alone", before pressing "Start on 3 Tasks".
- Expected: one sentence such as "Your branches and files stay as they are".
- Actual: the head says "Nothing is changed yet. Starting adds one folder". The popover speaks of folders ("never writes in these folders") and of "3 branches older than 60 days, not on the board". The sentence about branches appears only after Start ("Your files and branches are as they were"). "Finished work: Pull request to main" and a card "Your branch, 6 commits … Hand to Team" leave open whether the team will commit on it.
- Picture: `GU/pop-Leftalone.png`. Always.

**4. Search Everywhere "factory" + Enter opens Settings, not "Make orders a Factory".**
- Scene `SetupFind`.
- Steps: with "factory" in the field, press Enter.
- Expected: the project becomes a factory (the action that starts it is on top).
- Actual: "Factory Skills" (Settings) is first and selected; the settings dialog opens. "Make orders a Factory" is second.
- Picture: `GU/SetupFind-1440-light.png`, `GU/kb-find-enter.png`. Always.

**5. After Start, focus lands on "Undo the Start…".**
- Scene `SetupReady`.
- Steps: focus "Start on 3 Tasks", press Enter, wait for the board, press Enter again.
- Expected: focus on the board (first card) or the Lead's box.
- Actual: focus is on "Undo the Start…"; the second Enter opens "Undo the start?". (Cancel is focused there, so nothing is lost.)
- Picture: `GU/after-start.png`, `GU/after-start-enter.png`. Always.

**6. Counts of the same thing disagree on the task page** (may be the sample's data; check where the numbers come from).
- `CommitWork`: header tab "Changes 8", activity "Sorting 8 files", side panel "Changes: 3 files, +27 −2". Picture `GU/CommitWork-1440-light.png`.
- Team page (from `FactoryLimits` › Team and delegation): Builder "At once 3", "Works on #44 #48 #49 #50" (four). Picture `GU/u-team.png`.
- `CommitTask`: activity line and History "2 commits, 3 files. **4** left out"; the Committer's card "Left out **5** files", side panel "**5** left out", Changes page "Left out 5". Picture `GU/CommitTask-900-dark.png`, `GU/u-changes.png`.
- Always.

### rough

**7. "Next" twice on a card after Start.** `SetupStarted`, `SetupUndoLight`; card CRT-719 "Email confirmation", first column: "Next" under the title and "Next" again in the footer. `GU/SetupStarted-1440-light.png`. Always.

**8. Four wordings for one action.** Heading "Make orders a factory"; its button "Make It a Factory" (also in Settings); Search Everywhere "Make orders a Factory"; other doors fall back to "Make This Project a Factory". `GU/SetupStart-1440-light.png`, `GU/SetupFind-1440-light.png`, `GU/SetupSettings-1440-dark.png`. Always.

**9. "Nothing is written to Jira, Azure DevOps before you hand a ticket over."** The "or"/"and" is missing. `SetupReady` › Tickets popover. `GU/pop-Tickets.png`. Always with two trackers.

**10. "Taken off Card deposits" when only one part was taken off the card.** `SetupReading`/`SetupReady`: open the card "Card deposits", press × ("Not part of this") on the folder row. The status bar says "Taken off Card deposits. The Lead sorts it out.", which reads as if the card left the board; the card is still there. Expected: name what was taken off. `GU/read-stopped.png`. Always.

**11. Text cut where there is something to read.** Look for "…" at these places:
- `Factory` 1440 dark: fifth counter "Asked you", last line "5 for the same per…" (`GU/Factory-1440-dark.png`).
- `Factory` 900: counter title "Wait for a Te…", "4 for the same …", suggestion titles "Asks you for the same per…", "Finished work waits for a Te…" (`GU/Factory-900-light.png`).
- Team page 1440: column "Effort", Committer row, "Chosen by …" (`GU/u-team.png`).
- Limits 1440: "What uses it" first row "editor, serve…"; "Record" rows "Memory reached its limit: 4 of 4. Nothing …" (`GU/FactoryLimits-1440-light.png`).
- `SetupNarrow` 900: head facts "Orders API, Web Shop, 1…", "CLAUDE.md, decisions, …" (the count is what is lost) (`GU/SetupNarrow-900-dark.png`).

**12. The browser's address is unreadable at 900.** `BrowserLight`, 900, Lead open: the address field shows "loca", while "Take Over" keeps its full width. `GU/BrowserLight-900-dark.png`. Always.

**13. A column is cut to one letter at 900.** `SetupReady`/`SetupStarted`/`FactoryBoard` 900 with the Lead open: right of "Building", the next column shows "T" or "Wor/Buil" under the "Done" rail; nothing says the board scrolls. `GU/SetupReady-900-dark.png`, `GU/SetupStarted-900-dark.png`. Always.

**14. Paused board: the dimmed cards are hard to read in dark.** `Paused` 1440 dark, cards in "Planned", #49, CRT-741, #48: 11 px grey text at 60 % opacity, about 3:1 by calculation from the computed colour. These cards are still what you read while paused. `GU/Paused-1440-dark.png`. Always.

**15. The key twice in one sentence of the Lead.** `FactoryBoard`, Lead message 15:06: "Ida Holm commented on CRT-733; it is on CRT-733." `GU/FactoryBoard-1440-dark.png` (the sample's text may be the cause). Always.

**16. Health has two message boxes to the same Lead, side by side, both with a "Health" chip.** `Factory` 1440: bottom of the Health page and bottom of the Lead window. `GU/Factory-1440-dark.png`. Always with the Lead open.

**17. Standup's message box names the task twice.** `StandupTask`: chip "CRT-733 Refuse orders…" at the top and a selector "CRT-733 ⌄" at the bottom of the same box. `GU/StandupTask-1440-light.png`. Always.

## U: ten tasks
Clicks are counted on the scenes. Seconds are **my estimate** for a person who knows the IDE; I could not time a human.

| Task | Clicks | ~s | Where I stopped | Expected | One better way, and where |
|---|---|---|---|---|---|
| What needs me now? | 0 | 4 | Four counts: "3 need you", "Needs you 3 decisions", "Waits for you: 3 blocking", "1 not blocking" | One word, one number | Board bar: call it "3 wait for you", same words in the status bar and the Lead window |
| What did the team do today? | 1 (Standup) | 15 | "Since yesterday, 09:15", written 09:12: is this afternoon in it? | A "today, until now" | Standup head: "up to 15:06" with the refresh beside it |
| Why is this task stuck? | 0 (card), 1 for detail | 8 | Good on cards with a reason; "Starts when a Builder is free" does not say who holds the Builders | The blockers named | Board card #53: "Builders busy:" and the tasks that hold them, each a link |
| Make it cheaper | 3–4 (Factory, Limits and use, Edit; models are on Team) | 40 | Spend "No limit"; no cost by role or model; the model choice is on another page | Cost next to the knob | Limits and use: a "Spend by role" table with the model and a link to Team |
| Stop everything | 1 (the ‖ icon in the Lead's head) | 10 | An icon only; after it, "Every step so far is saved" does not say whether agents and runs stopped. Title bar Stop stays grey | "Stopped: 3 agents. Still running: 2 runs [Stop]" | The pause banner on the Board |
| What goes into the commit? | 1 (Changes) | 6 | Only bug 6's 4/5 | — | Side panel "Commits": "2 commits, 5 left out" as one link to Changes |
| Is it safe to go home? | no single place; 2–3 | 30+ | Nothing says what goes on if the computer sleeps (only the SSH start page says it), or what will stop for a question | One line | Board bar or Standup: "While you are away: 4 tasks go on, 3 wait for you, computer must stay awake" |
| Tell Jira something | 2 (task, "Jira" under the box) + type | 12 | "Jira" is a small word under the box; easy to send to Team | — | Task page: a "Comment" link in the "In Jira" panel that selects Jira and focuses the box |
| Correct the Lead | 1 (Lead's box) | 8 | On Health there are two boxes (bug 16) | One | Health: fold the page's box into the Lead's when the Lead window is open |
| Undo what I just did | 1 ("Undo" in the status bar) | 6 | Set a card aside (card menu); ⌘Z did nothing | ⌘Z, the IDE's habit | Board: ⌘Z runs the notice's Undo while the notice stands |

## Suggestions (from what I saw)
1. **Keep the view names at 900.** `FactoryBoard` 900 keeps only Board and Factory; Standup, Design (with its attention dot) and Browser go into "More", and "3 need you / 3 updates" become two bare dots "● 3 ● 3" (tooltips only). A narrower Lead window at this width would give the board back its bar and a whole third column (`GU/u-900board.png`).
2. **Head facts at 900 take a third of the window.** `SetupReady` 900 with Lead: ten rows before the first card (`GU/SetupReady-900-dark.png`). Two columns of label-over-value, or a fold after Build and Tests.
3. **One name for one state.** Cards and columns say "Building"/"Testing", Standup says "Being built"/"Being tested"; Limits says "Processor", its Record says "CPU" (`GU/FactoryLimits-1440-light.png`); the dialog title says "First commit", its label "initial commit" (`GU/choosefiles.png`).
4. **One form for an age.** Ticket page: "Changed 24 h 7 min ago" in the box, "Updated yesterday" in the panel beside it (`GU/TicketWork-1440-light.png`).
5. **The key is on the task page five times** (tab, head, ticket box, "In Jira", message chips; `GU/Task-1440-dark.png`). The ticket box's key could go: it sits under the same key in the head.
6. **The Choose Files dialog** lists every file in a box about 11 rows high, with `bin/`, `obj/` and `.env` (the ones that matter) at the very bottom (`GU/choosefiles.png`). Put the left-out ones first, and group by folder.

## Looked for and not found
Uncaught errors; a page wider than the window at 900; lost corrections after Stop and Go On; focus lost after closing a fact popover (Esc returns to its row); icon-only buttons without a tooltip on `Factory`, `FactoryLimits`, `BrowserLight` and `FactoryBoard`; invisible card borders in dark.
