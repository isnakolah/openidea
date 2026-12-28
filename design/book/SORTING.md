# Sorting the old designs

Written on 28 December 2026, from `INVENTORY.md`, the product's code on this branch and each topic's own documents. Nothing was built or run, and no board was looked at as a picture. The owner can overrule any line.

**In short**

| Pile | Boards | Topics with something in it |
| --- | ---: | ---: |
| **Built** | 410 | 17 |
| **Coming Next** | 261 | 4 |
| **Stays behind** | 115 | 9 |
| All | 786 | 21 |

- **Built**: the product has the screen and what it is for. Details may differ. Nothing is carried over.
- **Coming Next**: designed, not in the product, and the latest word on its subject.
- **Stays behind**: replaced by a later round, not chosen, or dropped.

How it was judged: feature folders, the text catalog, specs and guides, and a script that looked up every label drawn on a board in the product's source. The labels show that words exist, not that a screen looks right.

One rule was needed for the newest rounds. When the product has a screen and the board adds a **named** ability to it, the board is in Coming Next and the missing part is named. This matters for the Azure canvas (see Not sure, 1 and 2).

## 1. Every topic

Split is built / coming / behind. Board names are file names without `.dc.html`.

| Topic | Boards | Built / coming / behind | Proof | Not built | Replaced or continued by |
| --- | ---: | --- | --- | --- | --- |
| Symbol hover card | 10 | 0 / 0 / 10 | the chosen card is `src/editor/lsp/HoverCard.tsx` | — | Hover card in every case |
| Hover card in every case | 20 | 18 / 2 / 0 | `src/editor/lsp/HoverCard.tsx`; values in `src/features/debugger/editor/valueTooltip.ts`; blame in `src/features/vcs/inlineBlame.ts`; its settings page in `src/features/settings/pages/editor/HoverCardSettings.tsx` | the card on a line an agent changed (today a tooltip, `src/features/agents/follow/editor.ts`); the card that says why there is no information | Azure view, page Popups, for the restyle; it does not draw these two |
| Agent workbench | 12 | 5 / 1 / 6 | `src/features/agents/inlineAsk`, `src/features/agents/workItems.ts`, `src/features/run/agentTests.ts`, `src/features/agents/agentWidget.ts` | links to a step, an artifact and a new task, and the question before a link from outside starts anything. Links to a session, a work item and a file exist (`src/features/agents/deepLinks.ts`) | Follow and handover; Session switcher; Work board |
| Claude live session | 4 | 4 / 0 / 0 | `src/features/agents/live`; the short voice is in `crates/ide-agent/src/native/claude/mod.rs` | — | Follow and handover took it further |
| Built-in browser and reading mode | 10 | 10 / 0 / 0 | `src/features/browser`, `src/platform/readingSettings.ts`, `src/features/comments`, `src/features/agents/askBox`; spec `e2e/readingMode.spec.ts` | — | Browser tabs, for the tab row |
| Ticket to pull request | 18 | 18 / 0 / 0 | `src/features/jira/ticket`, `src/features/agents/session/StageStepper.tsx`, `src/features/azure-devops/cards`, `src/features/browser/network`, `src/features/browser/json`; guide `docs/en/guide/agents.mdx`, "Work from a ticket" | — | Work board and Azure view (Review) go further |
| Chat request dock | 6 | 6 / 0 / 0 | `src/features/agents/requests/RequestDock.tsx`; spec `e2e/agentQuestions.spec.ts` | — | — |
| API testing | 42 | 42 / 0 / 0 | `src/features/http-client/api`; specs `e2e/apiTesting.spec.ts`, `e2e/apiTestingStates.spec.ts`; guide `docs/en/guide/api-testing.mdx` | — | Welcome and create, for the `.http` editor |
| Run toolbar | 3 | 3 / 0 / 0 | spec `e2e/runControl.spec.ts` | — | Work board, sections Title bar and Run dropdown (also built) |
| Recent sessions, notifications, usage, run | 7 | 7 / 0 / 0 | `src/features/agents/sessions`, `src/workbench/StatusNews.tsx`, `src/features/agents/session/ContextMeter.tsx`; spec `e2e/statusNews.spec.ts` | — | Top and bottom bars; Work board, Notices |
| Browser tabs | 8 | 8 / 0 / 0 | `src/features/browser/TabRow.tsx`; the take-over request is in `src/features/browser/agentTools.ts` ("Let Claude use your tab") | — | — |
| Session switcher | 15 | 9 / 0 / 6 | `src/features/agents/sessions/SessionsPopup.tsx`, `src/features/agents/sessions/MergeBack.tsx`; keys "Merge Back Worktree", "Restore Worktree and Resume" | — | — |
| Follow and handover | 20 | 19 / 0 / 1 | `src/features/agents/follow`, `src/features/agents/sessions/LeadMarks.tsx`, `src/features/agents/lead.ts`; spec `e2e/agentFollow.spec.ts` | — | Azure view, page Agents, followed, extends it |
| Renew, driven by Claude | 1 | 0 / 0 / 1 | `src/features/game` | tuning a value beside the game | Game studio |
| Top and bottom bars | 15 | 11 / 0 / 4 | `src/workbench/TitleBar.tsx`, `src/workbench/StatusBar.tsx`; specs `e2e/statusBarLayout.spec.ts`, `e2e/compactMode.spec.ts` | — | Work board, Title bar and Notices (also built) |
| Game factory, first idea | 11 | 0 / 0 / 11 | a Godot game runs in `src/features/game`; the stages are in `crates/ide-factory/src/kinds.rs` | see Game studio | Software factory, then Game studio |
| Software factory | 115 | 42 / 0 / 73 | `src/features/factory`, `crates/ide-factory`, `crates/ide-host/src/factory/cli.rs`; guide `docs/en/guide/software-factory/index.mdx` | moving a factory to another machine (dropped) | Work board |
| Work board | 175 | 175 / 0 / 0 | `src/features/factory`, with a sample scene for the boards in `src/features/factory/sample/scenes`; 292 of 338 labels in its sources are in the product and most of the rest is sample data | no missing screen was found | Azure view restyles its popups and moves its review; not built yet |
| Welcome and create | 32 | 32 / 0 / 0 | `src/features/welcome`, `src/workbench/newProject`, `src/features/http-client/api/ui/HttpEditor.tsx`; specs `e2e/projectCreation.spec.ts`, `e2e/startProject.spec.ts`, `e2e/httpSource.spec.ts` | — | — |
| Game studio | 76 | 0 / 73 / 3 | none of its new places; `src/features/game` has a base: run, pause, step, pin a comment, play a task's version, before and after, go back | the tabs Plan, World and Assets for a game; pointing at a thing and not a spot; Blender, Godot, Krita, Pixelorama, sound and music tools inside the IDE | — |
| Azure view, Popups, Review, Agents followed | 186 | 1 / 185 / 0 | the Azure view of round 1 is in `src/features/factory/azure`; review in `src/features/azure-devops/pr` and `src/features/github/reviewMode`; Follow in `src/features/agents/follow` | see part 2: 10 whole Azure screens, one control for time, a menu on every live thing, the popup standard, the review window, agents followed in Azure, the database, requests, browser and terminal | — |

## 2. Coming Next, in full

261 boards. Each heading is a page of the shelf. Each row keeps the canvas's own row. A board that is not named here is out.

For the converter:

- Take every board in Islands Dark. Azure boards have a `theme` switch. Game studio boards are drawn light and turn dark with the class `dark` on the outer `app` element.
- Azure boards are newest in the Azure worktree, under `design/azure-view/project/`. All others are in this repository.
- Rows named Explorations are ideas the owner has not chosen. Mark them as options, not as the plan.
- `MainVolume`, `AzurePast`, `PrDockedSplit`, `PrDockedOut` and `PrSessionTicket` are tiny files that show another board in one state. They can become states of that board: `Main`, `Azure`, `PrDocked`, `PrDocked`, `PrSession`.

### Azure view: Live in the board (37)

The Azure view of round 1 is built. This is its second round. The source for what is missing is `design/azure-view/canvas-source/NEEDS.md` on the Azure branch.

- **Whole screen missing** (10): `Activity`, `Logs`, `Resources`, `Network`, `Upcoming`, `Ask`, `Compare`, `Editor`, `Everywhere`, `Tools`
- **Screen exists, a named part is missing** (21): `Main`, `MainVolume`, `Azure`, `AzurePast`, `Environments`, `Journey`, `Pipeline`, `Alerts`, `Incident`, `Delivery`, `App`, `Postgres`, `ServiceBus`, `Config`, `Registry`, `Redis`, `Storage`, `Access`, `Cost`, `Settings`, `Local`. Missing on all of them: the time control and the menu on live things.
- **States, ideas and parts** (6): `States`, `StatesEmpty`, `Narrow`, `AzureIdea`, `UpcomingIdea`, `Signals`

| Row | Boards | What it proposes |
| --- | --- | --- |
| The system, live (7) | `Main`, `MainVolume`, `Azure`, `AzurePast`, `Environments`, `Journey`, `Activity` | One control for time on every page (play, pause, drag, back to now); a menu on every live thing; suspects for a failure. `Activity` is a new page: who changed what, from every source. The others are pages the product has. |
| Run and react (5) | `Pipeline`, `Alerts`, `Incident`, `Logs`, `Delivery` | `Logs` is a new page (today only a query panel on System). Pipelines gain tests, artifacts and scan results; Alerts gain a rule tried with another limit; Incident gains steps that check themselves; Delivery gains what a release did. |
| Each resource, one page (9) | `Resources`, `App`, `Postgres`, `ServiceBus`, `Config`, `Registry`, `Redis`, `Storage`, `Network` | `Resources` (everything, with state and cost) and `Network` (what reaches what, and why not) are new pages. The others exist and gain, among others, traffic moved by dragging, migrations per environment, replay through the project's pipeline, storage rules, keys by prefix. |
| Access, cost, settings (5) | `Access`, `Cost`, `Settings`, `Local`, `Upcoming` | `Upcoming` is a new page: what will hurt next, by the day to act. The others exist and gain fields in the confirm, savings with a price, the settings as form and file side by side, a run with another environment's configuration. |
| Part of the IDE (5) | `Ask`, `Compare`, `Editor`, `Everywhere`, `Tools` | All new: ask the Lead on the thing itself, compare any two sides, Azure in the editor, in search, in the status bar and in the tool windows. |
| Every state (3) | `States`, `StatesEmpty`, `Narrow` | A read that fails keeps its last answer; first run in three steps; the view in a small window with tabs under More. |
| Explorations (2) | `AzureIdea`, `UpcomingIdea` | Ideas: the system as lanes of time; what will hurt as a calendar. |
| The parts: one map, one kit (1) | `Signals` | The sheet of parts the pages are made of. |

### Azure view: Popups (60)

Nearly every popup drawn here exists. What is not built is the standard and the abilities below.

- **Mostly a restyle** (11): `PopTargets`, `PopGutter`, `PopDiff`, `PopTitle`, `PopLogFilter`, `PopReviewMore`, `PopSession`, `PopSessionCards`, `PopBuild`, `PopLists`, `PopReading`. The popup is there and does its job. If the owner wants only new abilities on the shelf, these go to Built.
- **Adds something** (49): all others.

| Row | Boards | What it proposes |
| --- | --- | --- |
| Code: everything that shows code (13) | `PopHover`, `PopHoverMore`, `PopComplete`, `PopFixes`, `PopTargets`, `PopGutter`, `PopEditorTools`, `PopDebug`, `PopDiff`, `PopFind`, `PopHoverIdea`, `PopFixesIdea`, `PopDebugIdea` | The hover card as something you can walk through, stack and fold; fixes that show their change first; values and results before you take them. Ends with three ideas. |
| The popup system (2) | `PopSystem`, `PopMenu` | The standard itself: nine kinds of popup, one order in every menu, the Ask line in the foot. Every other row follows it. |
| Fields, news, questions, and the Factory (7) | `PopFields`, `PopNews`, `PopAsk`, `PopBoard`, `PopTask`, `PopTeam`, `PopSetup` | News as pages inside the status bar; a question that lists what is lost; in the Factory every request goes to the Lead. |
| Navigation and search (4) | `PopSearch`, `PopSearchKinds`, `PopRecent`, `PopChoose` | One search window: sessions, projects, commands, actions, endpoints and history are its tabs. |
| The window's chrome (5) | `PopTitle`, `PopTargetsRun`, `PopStatus`, `PopTabs`, `PopStripe` | Language servers with their next step; encodings with a sample word; a map of the drop places; several devices. |
| Project, version control, reviews (8) | `PopProject`, `PopCommit`, `PopCommitMessage`, `PopLog`, `PopLogFilter`, `PopStash`, `PopReview`, `PopReviewMore` | Continue first during a rebase; the lines that will be lost, counted; one switch for Co-authored-by; reviewers who know the files. |
| Agents, run, build (5) | `PopComposer`, `PopSession`, `PopSessionCards`, `PopRun`, `PopBuild` | One list for / @ # and !; effort with the arrow keys; the Ask line suggests the likely question; stop several at once. |
| Data and the other tool windows (4) | `PopData`, `PopGrid`, `PopTerminal`, `PopLists` | A value card, results beside each aggregate, names offered for a terminal tab. |
| Features (6) | `PopSettings`, `PopHttp`, `PopThread`, `PopReading`, `PopPlugins`, `PopWelcome` | A comment thread that is open or minimized and never resolved; values shown while picking; a project whose folder is gone offers its new place. |
| Explorations (6) | `PopBoardIdea`, `PopGridIdea`, `PopLogIdea`, `PopNewsIdea`, `PopReadingIdea`, `PopStatusIdea` | Ideas: say what should happen on a card; column heads that answer; a commit card that compares; undo instead of asking; one strip for selected text; one status item. |

### Azure view: Review (49)

| Row | Boards | What it proposes |
| --- | --- | --- |
| The review window (3) | `PrWindow`, `PrRead`, `PrDesk` | One window to read a change and decide on it, for a finished task and for a pull request. The product has pieces: the task's changes and review pages, the Azure DevOps tab, GitHub review mode. |
| From approved to delivered (8) | `PrApproved`, `PrChecks`, `PrMerge`, `PrMergeHosts`, `PrMerged`, `PrFailed`, `PrConflict`, `PrEachPush` | Approve opens the pull request after ten seconds to undo; checks; Merge When Ready; the merge on each host; what happens on a failed check or a conflict. |
| Reading the change (4) | `PrMeaning`, `PrNative`, `PrLarge`, `PrRounds` | The change grouped by meaning; the IDE's own code features in the diff; 312 files; any two rounds compared. |
| Comments and proof (6) | `PrComment`, `PrThread`, `PrSend`, `PrUnderWay`, `PrBack`, `PrProof` | Comments go to the Lead, collected or at once; what became of each; every kind of proof opened. |
| A teammate's pull request (4) | `PrAzure`, `PrGitHub`, `PrVote`, `PrFollow` | The same window for a teammate's change on both hosts, with drafts, a vote, and their answers. |
| In the rest of the IDE (5) | `PrEntry`, `PrTask`, `PrNotice`, `PrLists`, `PrQueue` | Every way in, the task's page at each stage, its news, the lists, and what waits one after the other. The lists and the task page exist; the link to one window does not. |
| States and forms (11) | `PrDocked`, `PrDockedSplit`, `PrDockedOut`, `PrNarrow`, `PrNarrowSmall`, `PrKeys`, `PrSession`, `PrSessionTicket`, `PrStates`, `PrStatesChanged`, `PrStatesStuck` | As a tab, beside the code, moved out, narrow, by keyboard, for a plain session, and when something is missing or changed. |
| Explorations (8) | `PrMateIdea`, `PrMergeIdea`, `PrPartIdea`, `PrPartWaitIdea`, `PrQueueIdea`, `PrRippleIdea`, `PrTourIdea`, `PrTryIdea` | Ideas: a private word first, what if I merge now, approve a part, one question each, who feels the change, a guided walk, try it side by side. |

### Azure view: Agents, followed (39)

Follow exists for code, builds, runs, tests, commits and pages. These boards extend it.

| Row | Boards | What it proposes |
| --- | --- | --- |
| Agents, followed: the parts (1) | `FollowParts` | Every part once, marked as the product's or new. |
| A day followed, from start to end (4) | `FollowCard`, `FollowOffer`, `FollowAzure`, `FollowAcross` | Who works where on the board; the offer to be shown a finding; one Follow through every place. |
| Each place: Azure (6) | `FollowMap`, `FollowApp`, `FollowLogs`, `FollowConfig`, `FollowRuns`, `FollowBus` | Agents read Azure through the IDE and can be followed there. Today no agent can read Azure. |
| Each place: database and API requests (3) | `FollowDatabase`, `FollowRequest`, `FollowRequests` | The agent's query and requests in the real windows. Today a session's query shows only as a copy on a step page, and the team's members may not run one. |
| Each place: browser and terminal (4) | `FollowBrowser`, `FollowBrowserTake`, `FollowTerminal`, `FollowTerminalWork` | The Tester's steps in the page, taking it and giving it back, the terminal with what was read. Taking over a browser tab exists. |
| Asking and stopping (5) | `FollowAsk`, `FollowSchema`, `FollowAskMany`, `FollowSidePath`, `FollowBusy` | Every change asks on the thing itself with its command; `az`, `curl` and other side paths are stopped. |
| Looking back, and the record (5) | `FollowGap`, `FollowThen`, `FollowTrail`, `FollowRecord`, `FollowDay` | What the Lead wrote against what it read, what nobody looked at, a place then and now, a trail of 400 steps, a day of the agents. |
| The rest of the IDE (4) | `FollowLead`, `FollowTask`, `FollowReview`, `FollowSettings` | The Lead answers by pointing; the same record on the task page, in the review and in Settings. |
| States (1) | `FollowStates` | Every state of the trail and the record. |
| Explorations (6) | `FollowDataIdea`, `FollowGapIdea`, `FollowMapIdea`, `FollowSplitIdea`, `FollowWatchIdea`, `FollowWebIdea` | Ideas: a question pinned to a row, the same trouble read twice, the map shaded by reads, following beside your own work, a watch on a thing, the walk as a film. |

### Game studio (73)

One round, never built and never confirmed by the owner. It is kept whole, because the screens are one loop. The Game tab has a base: `Game`, `GamePaused`, `GameKeep`, `GameTry` and `GameTimeline` are the nearest to what `src/features/game` does today.

| Row | Boards | What it proposes |
| --- | --- | --- |
| Game: play, pause, point, say, watch, keep (9) | `Game`, `GamePaused`, `GamePointed`, `GamePack`, `GameSaid`, `GameWatch`, `GameKeep`, `GameKept`, `GameHands` | Pause the running game, point at a thing, say what you want, watch the agent work, keep it or undo it. New: the thing is known by name, not only a spot on a picture. |
| Game: more ways to direct (9) | `GameNotes`, `GameFeel`, `GameCompare`, `GameXray`, `GameCatchUp`, `GameGoal`, `GameLike`, `GameTry`, `GameRuns` | Talk while playing, one knob with its cost, versions flipped at one moment, seeing how it works, make this like that. |
| Game: playtests and evidence (5) | `GameTimeline`, `GamePlaytests`, `GamePeople`, `GameDecision`, `GameExperiments` | One run second by second, what is really known, five people, a decision as three futures, one knob tried at ten stops. |
| Work: the board, one request, one task, the team, a landing (5) | `Main`, `Request`, `ArtTask`, `Team`, `Landing` | The board for a game, a request split by craft, one task on its stage, the team with what it can see and do, a landing with a check that did not run. |
| Plan: the map of your game, a place, the brief, what finished means, release (5) | `PlanReadiness`, `PlanPlace`, `PlanSlice`, `PlanBrief`, `PlanRelease` | A Plan tab: how far the game is, what is left at a place, the brief, what finished means, release to players. |
| Design: the look and its rules, boards, your own brush, story, storyboards, interface (7) | `DesignBible`, `DesignLooks`, `DesignBoard`, `DesignPaint`, `DesignStory`, `DesignStoryboard`, `DesignHud` | The look and its rules taken from the game, boards, painting over the game in Krita, story, storyboards, the interface on the game. |
| World: the map, a level being made, your own hands in Godot, ways of seeing a place (6) | `World`, `WorldAgent`, `WorldEditor`, `WorldGreybox`, `WorldLight`, `WorldRoutes` | A World tab: the map with who works where, a level being made, Godot for your own hands, and ways of seeing one place. |
| Assets: the wall, a thing, a stage, the Keeper, your own hands in the tools, finding and making (8) | `Assets`, `AssetBoat`, `AssetBlender`, `AssetLamp`, `AssetKeeper`, `Asset2D`, `AssetLibrary`, `AssetGenerate` | An Assets tab: everything the game is made of, Blender and Pixelorama inside the IDE, finding things and making them from words. |
| Sound, a section of Assets: the wall, three bells, pointing at a sound, one knob, music, your own hands (7) | `Sound`, `SoundBell`, `SoundPoint`, `SoundMix`, `SoundMusic`, `SoundClip`, `SoundNotes` | Sound as part of Assets: hear each sound at its moment, point at a piece of it, mix, music, and the sound tools. |
| Setting up: a new game, what your team works with, what it is built on, libraries (4) | `NewGame`, `SetTools`, `SetEngine`, `SetLibraries` | A new game from one sentence and a choice of three, what the team can use, the engine, free libraries. |
| Dark theme, a small window, and when something is missing, stopped, too big or stuck (8) | `GameSmall`, `AgentAsks`, `ToolMissing`, `ToolCrashed`, `TooBig`, `ImportFailed`, `EmptyGame`, `OtherPlatform` | A small window, and what happens when a tool is missing, crashes, is stuck, or a model is too big. |

### Hover card in every case (2)

| Page | Boards | What it proposes |
| --- | --- | --- |
| The two cases that are not built (2) | `MasterAgent`, `MasterErrors` | On a line an agent changed: who, why, revert, and review of that turn. When there is no information: say who does not answer and why, and offer the log. |

### Agent workbench (1)

| Page | Boards | What it proposes |
| --- | --- | --- |
| Links from outside (1) | `DeepLinks` (in `other-screens`) | A link to a step, an artifact or a new task, and a question before a link starts anything. |

## 3. Stays behind

115 boards. They stay in `design/`.

| Topic | Boards | Why |
| --- | --- | --- |
| Symbol hover card (5) | `Command`, `Compact`, `Inspector`, `Lens`, `Peek` | Options B to F. A was chosen. |
| Symbol hover card (5) | `A1-Minimal`, `A2-Compact`, `A3-Standard`, `A4-Full`, `Main` | Option A, first drawing. Drawn again, in full, in Hover card in every case. |
| Agent workbench (1) | `Spec` | The written spec of the first round. Later rounds overruled parts of it. |
| Agent workbench (1) | `Main` | Follow mode, first idea. Replaced by Follow and handover. |
| Agent workbench (2) | `NewTask`, `Switch` | The launcher and the switcher became one popup. Replaced by Session switcher. |
| Agent workbench (1) | `MissionControl` | All tasks as a board. Never on the canvas. Replaced by the Sessions popup and the Work board. |
| Agent workbench (1) | `Trace` | A run on a time line. Never on the canvas, not built. Replaced by FollowTrail and FollowRecord (Agents, followed). |
| Session switcher (5) | `Entry`, `Main`, `Naming`, `Resume`, `Smooth` | Page Earlier sketches. Replaced by the page In the app. |
| Session switcher (1) | `Today` | Shows how it was before. |
| Follow and handover (1) | `Options` | Three ways to show who leads. The first, two marks, was chosen and built. |
| Renew, driven by Claude (1) | `Main` | One scene: fix a jump beside the running game. The base is built (`src/features/game/RoundView.tsx`); the values you turn by hand come back in GameFeel (Game studio). |
| Top and bottom bars (1) | `Backgrounds` | Five backgrounds. The fourth was chosen. |
| Top and bottom bars (3) | `AccountBottom`, `AccountTop`, `NowAndAfter` | Lists and pictures of how each item changed. Working notes. |
| Game factory, first idea (11) | `AfterLaunch`, `Brief`, `Bugs`, `Idea`, `Main`, `Performance`, `Playtest`, `Production`, `Prototype`, `Release`, `Slice` | The first idea, step by step from idea to after launch. Drawn again from the start in Game studio. |
| Software factory (31) | `Back`, `FailedBuild`, `Findings`, `FirstLaunch`, `FirstLevel`, `Fix`, `Help`, `HowItRuns`, `Idea`, `Kinds`, `Lead`, `Limits`, `Live`, `Main`, `MainB`, `MainDark`, `MainSmall`, `Plan`, `Playtest`, `Polish`, `Production`, `Prototype`, `Reject`, `Release`, `Round`, `Testing`, `Undo`, `WebApp`, `WebWork`, `Work`, `WorkCard` | `first-round`, page Earlier rounds. All 31. Replaced by the later pages, and for games by Game studio. |
| Software factory (8) | `OneDark`, `OneDone`, `OneHome`, `OneLive`, `OneNeeds`, `OneOther`, `OnePlanned`, `OneResult` | Page One way for agents: the board, a task and its states. Drawn again on Work board. |
| Software factory (1) | `OneMap` | A map of before and after. |
| Software factory (1) | `OneAll` | All Live. Dropped: `design/software-factory/STATUS.md` says it is gone. |
| Software factory (27) | `Activation`, `Board`, `BoardDark`, `BoardEmpty`, `BoardLong`, `BoardSmall`, `Briefing`, `Delegation`, `DesignChoose`, `Enable`, `FirstBoard`, `GrantLedger`, `LeadOffline`, `Rebuild`, `Resources`, `TaskBuilding`, `TaskDark`, `TaskDone`, `TaskHandoff`, `TaskHistory`, `TaskPassed`, `TaskPlanned`, `TaskReturn`, `TaskScope`, `TaskSmall`, `TaskTesting`, `TeamView` | The board, the task page, setup, team, access, limits and the design choice. All drawn again on Work board, and built from there. |
| Software factory (2) | `NewFactory`, `Welcome` | Drawn again in Welcome and create. |
| Software factory (1) | `HostChoice` | Choosing another machine for the factory. Dropped: `docs/en/guide/software-factory/known-limits.mdx` says it is not supported, and the dialog is no longer in the code. A server still works by opening the project there. |
| Software factory (1) | `SessionCard` | Shows the title bar as it was. |
| Software factory (1) | `StartHere` | A signpost for the canvas. |
| Game studio (3) | `AssetBoatDark`, `GameDark`, `MainDark` | Dark twins of GamePointed, Main and AssetBoat. Every kept board is taken in dark, so they would appear twice. |

Whole topics that stay behind: Symbol hover card, Renew driven by Claude, Game factory first idea.

## 4. Built, but drawn differently

Only what was met on the way. Not an audit.

- **Welcome**: it now has its own, smaller window, and every project starts in the New Project dialog. The boards show it in the full window. (`src/features/welcome/windowSize.ts`)
- **Azure settings** live in `.openidea/azure.toml`. The first Azure design put them in `workflow.toml`. (`src/features/factory/azure/README.md`)
- **Pipelines** are run with `az rest`. The boards show `az pipelines run`.
- **Links to the app** are `openidea://task`, `work` and `file`. The board shows `openidea://open?path=` for a file. (`src/features/agents/deepLinks.ts`)
- **Follow and handover**: the boards' names "Go with Claude" and "What Claude did here" are not in the product. It says "Go to Claude", "Take the Lead", "Hand Back to Claude".
- **The SQL plan** is called "Explain Query" in API testing. The boards say "Explain Plan".
- **The bars' menu** is "Customize Main Toolbar". The boards say "Customize Bars…".
- **Comment threads** still have Resolve. The newest design has none, by the owner's own word. (`src/features/comments/ThreadCard.tsx`)
- **The Ask box** is at the top of the context menu, as Built-in browser and reading mode drew it. Popups moves it to the foot.

## 5. Not sure

Most important first.

1. **Popups, all 60 boards, are in Coming Next.** The popups exist, so by a strict reading most are built. They are kept because the owner asked for this rework and the standard is not in the product. The 11 that only restyle are named in part 2.
2. **21 Azure boards show pages the product has.** They are kept for the named parts that are missing. If the capture of the built page is enough, they can go, and 10 new screens remain.
3. **Game studio is kept whole (73).** The owner never said the set is done. A few boards are close to what the Game tab does. It could also wait outside the shelf until he has looked at it.
4. **The 25 explorations** (2 Azure, 9 Popups, 8 Review, 6 Agents followed) are ideas nobody chose. They are in, marked as options.
5. **Work board counts as built, all 175.** The proof is the folder, the sample scenes and the labels. The scenes were not compared with the boards one by one, and `design/software-factory/STATUS.md` says no one had looked at the new screens when it was written. Small parts may be missing.
6. **Software factory: which 42 boards are built and which are replaced.** A screen drawn again on Work board was put behind, the rest under built. Either way nothing is carried over.
7. **The two canvas-only topics** (Ticket to pull request, 18; Welcome and create, 32) are called built from their names, the code and the guide. Their boards were not opened. The least certain are `Stage2-Plan`, `Net2-Remote` and `Term1-Color`.
8. **`MasterErrors` and `MasterAgent`** are in because no such card was found in the code. The product may say the same in another place, such as the status bar.
9. **`DeepLinks`** was drawn but never put on the canvas. The owner may never have seen it. It is in because nothing later covers it.
10. **`Trace` and `MissionControl`** are behind, though neither was built as drawn. If a time line of one run is still wanted, `Trace` is its only drawing for a plain session.
11. **`Renew`** is behind. Its hand-tuned values are not built, and `GameFeel` is taken as the later word.
12. **Three dark Game studio boards** are behind as twins. If the converter cannot turn the light boards dark, take these three instead of `GamePointed`, `Main` and `AssetBoat`.
13. **`Map` is the one Azure board called built**, since the system map exists and six other boards show it. Its menu is new.
14. **Older topics called built in full** (API testing, Browser tabs, Chat request dock, Recent sessions, Run toolbar, Claude live session) rest on labels, folders and specs. Single states on them were not checked. `NotifyRules` is a table of rules, and its timings were not compared.
