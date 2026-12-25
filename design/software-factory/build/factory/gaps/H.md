# H: the title bar, Run and Build (12, 13, 36, 37, 38, 39)

Read only: nothing was built, run or tested. `R/` = `src/features/run/`, `B/` = `src/features/build/`, `T/` = `src/features/factory/task/`, `O/` = `crates/ide-host/src/ops/`.

## Counts

| Check | Total | Done | Done but untested | Partly | Missing | Deliberate | Integrator |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1a. Artboards (INVENTORY:62-73) | 12 | 7 | 0 | 5 (RunBoard, RunOpen, RunOpenLight, RunWaits, BuildRunning) | 0 | 0 | 0 |
| 1b. Element rows of Appendix C, 1 "Per artboard" | 72 | 62 | 0 | 6 | 0 | 4 | 0 |
| 1c. Backend data of Appendix C, 3 | 14 | 13 | 0 | 1 (Do Not Start) | 0 | 0 | 0 |
| 1d. "What must not regress" (section 6) | 19 | 13 | 0 | 1 (item 8, only with a factory) | 0 | 1 (item 2, .NET) | 0 |
| 2. Checklists (12: 13, 13: 10, 36: 14, 37: 21, 38: 12, 39: 14) | 84 | 69 | 10 (8 motion lines, 12:47, 12:48) | 5 (37:65, 37:69, 38:48, 38:49, 39:56) | 0 | 0 | 0 |
| 3. Requests in the six reports and HANDOFFS | 54 | 33 | 0 | 1 (row 1) | 0 | 1 (39 → 15, an optional getter) | 19 |

"Done" means that code is on disk and, where a test was asked for, that the test is too. It does not mean the test passes. 1d adds up to 15: items 10, 13, 15 and 16 (device choosers, web and phone, .NET profiles, Docker/Tomcat/plugin runs) were read only in part; no regression was seen there. The six briefs have no addendum.

**Not checked:** anything on screen, sizes and colours against the pictures, motion, e2e specs beyond reading them, a real host with a factory.

**Asked for separately**

| Question | Result |
| --- | --- |
| Callers of `run_start` / `runStart` | All right. Production: `R/store.ts:1817`, `src/platform/dotnet.ts:109`, `src/features/python-console/store.ts:186`, `src/features/django/manage.ts:122`. All test mocks and expectations use (config, place, channel, request). All Rust callers pass six arguments. |
| Callers of `build_run` / `buildRun` | All right. `B/store.ts:144` is the only production caller in TypeScript; every `startBuild` caller and every Rust caller match. |
| Title items, menu entries, shortcuts | All exist and are wired, including `vcs.sortAndCommit` and `factory.flows.run`. No default shortcut changed. |
| Keyboard and focus return | Present in the place menu, the Build menu and the chooser (`src/ui/Popup.tsx:366`). One hole: row 6. |
| Narrow windows | The rules for 860, 560 and 480 px are in the CSS and e2e specs cover them. Not measured. |
| Projects without a factory | No regression found. The new behaviour is behind a factory check in the widget, chooser, processes and `top.ts`. |

## Gaps

| # | Rank | Check | Item (source) | Verdict | Evidence | Package | Exact work to order |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | wrong behaviour | 2, 3 | A click on a run shows that run in the title bar (brief 38:48; report 38:29) | partly | `R/ConfigChooser.tsx:450` calls `putOnTop(configId)` without a place. `R/top.ts:169 placeRunning` returns the current place when the configuration runs here too. In RunOpen, a click on Orders API in `main` opens that console, but the bar keeps this place's run, and Stop then stops the wrong one. | 38 | In `activateRun` call `putOnTop(configId, false, placeOfProcess(process))` (export of `R/processes.ts:58`). Test in `R/chooserRunning.test.tsx`: the same configuration runs in the shown worktree and in the project; click the project's row; expect `topId` = it, `topPlace` = `null`, `activeSession` = the project's session. |
| 2 | wrong behaviour | 1, 2 | Before-launch builds feed the mark of the place they build (brief 39:56; INVENTORY, BuildRunning) | partly | `B/store.ts:807 followLaunchBuild` always uses `projectRoot()`. Since 12's `launch_scope` (`O/java.rs:95-151`) an Application, Spring Boot or JUnit run in a worktree is built in that worktree. The project's mark then says "building" or "failed" with the worktree's errors, and the worktree's mark says nothing. | 39 and 37 | 39: give `followLaunchBuild` and its factory type (`src/workbench/contributions/runDebug.ts:576-602`) a last optional parameter `place: string \| null`; use `place ?? projectRoot()` as `root` and store the place with the build. 37: pass the session's place at `R/store.ts:1912`, `R/applicationUpdate.ts:57` and `src/features/debugger/actions.ts:447`. Test in `B/build.test.tsx` beside line 1523: a failed launch build with `place: TREE` marks TREE and leaves the project's mark and window alone. |
| 3 | wrong behaviour | 1, 2 | Rerun Automatically keeps working (brief 37:69; INVENTORY section 6, item 8) | partly | `R/autoRerun.ts` was not changed. `inProject` (line 91) knows only the workspace's folders, so a save in `<project>.worktrees/…` never reruns that worktree's tab, while a save in the project reruns it. `blocked` (line 57) compares without places, so the same configuration running elsewhere holds the rerun back until it ends. | 37 | Keep the place of each saved file (`worktreeOfPath(path)`, to be exported from `R/places.ts:57`; `null` = project) and accept files of known worktrees; `stale` and `fire` take only sessions whose `placeOfSession` is the place of a saved file. In `blocked` pass `[placeOfSession(s), placeOfSession(session)]` to `sameRunInstance` and the place to `liveDebugSessions`. Tests in `R/autoRerun.test.ts`: a save in the worktree reruns only its tab; a save in the project does not; a live run of the same configuration in the project does not block. |
| 4 | wrong behaviour | 1 | "Start in CRT-733", a row's ⋯ (INVENTORY, RunOpen: "today also Coverage/Profile; keep") | partly | Run with Coverage and Profile under "Start in CRT-733" run the project's code without a word: `R/ConfigChooser.tsx:523-545` → `run.withExecutor` → `R/executors.ts:38 startRun(…)` without a place → `R/places.ts:70 placeFor` gives the project. Neither the reports nor `docs/en/guide/software-factory/known-limits.mdx:54` say so. | 37, then 38 | Smallest honest fix: in `runWithExecutor`, when the shown place is a worktree, start nothing and say "'{name}' can not run with {executor} in {folder}. Run it in the project, or open that folder as a project." (en and zh). In the chooser turn these entries off with that reason. Add the line to known-limits (en, zh). Tests in `R/executors.test.ts` and `R/chooserRunning.test.tsx`. |
| 5 | missing feature | 1, 2 | Click, Show Console, Rerun, Take Over for every run (brief 38:48) | partly | A run without a tab in this window (another window, the phone, an agent started without a window) is an `away:` row with no session and `rerun: null` (`R/processes.ts:139-156`). Click or Enter shows nothing; Show Console, Rerun and Take Over are absent (`R/owner.ts:72` needs a session). It gets a tab only when configurations load again (`R/store.ts:478`). | 37, then 38 | 37: split the body of the loop in `reattachRuns` (`R/store.ts:489`) into an exported `attachRun(info): Promise<RunSession \| null>` that adds the tab without bringing it to the front. 38: for an `away:` row, click, Enter and Show Console call it and then `showOutput`; Take Over and Hand Back attach first. Tests: `R/places.test.ts` (attached once, right place and owner), `R/chooserRunning.test.tsx` (Enter on an away row opens its console). |
| 6 | wrong behaviour | 1, 2 | `+N` and "Waits" open the list on its first run (brief 37:65; INVENTORY:1118) | partly | Both call `run.chooseConfig` with `"select"` (`R/RunningItem.tsx:37`, `R/RunWidget.tsx:236`), like a normal click. `R/ConfigChooser.tsx:350` then starts on the shown configuration. On RunBoard nothing runs here, so the keyboard lands in "Start in orders", not on the first run. The e2e test at `e2e/runPlaces.spec.ts:129` covers only RunTask. | 37, then 38 | 37: pass an argument `"runs"` from both. 38: with it, `mode` stays "select" and the first active row is row 0 when `runs.length > 0`. Tests: `R/chooserRunning.test.tsx`, and the e2e test again on RunBoard with `aria-selected` on the first run. |
| 7 | missing feature | 1, 2 | Do Not Start on your waiting start (brief 38:49) | partly | `R/PlacedRuns.tsx:63-66` offers it only with a tab in this window. Report 38 says nothing can cancel such a start, but `run_stop` on a waiting id does (`O/run.rs:1545`), and the Limits card already does it (`src/features/factory/manage/changeLimits.ts:67`). HANDOFFS:68 accepted this as a limit, but it can be closed. | 38 | In `R/placed.ts` match a waiting start of yours without a process to `useHostRuns` (not running, owner "you", same name and place) and keep its id. In `PlacedRuns` show Do Not Start in the row and the menu; it calls `stopWithoutTab(id)` and says "{name} will not start." Test in `R/chooserRunning.test.tsx`. |
| 8 | wrong behaviour | 1 | Start Now only where it can work (INVENTORY, RunWaits) | partly | `T/waitingStarts.ts:69` gives every start its id, so the chooser offers Start Now also for a start held by spending or a decision. The host refuses those. The Limits card hides the button (`manage/WaitingStarts.tsx:13 PASSABLE`). | 38 | Move `PASSABLE` to a shared place in the factory feature. Add `passable` to `Start` and show Start Now in the row and the menu only with it. Test in `T/placeItems.test.ts` with the reasons `memory` and `spend`. |
| 9 | cosmetic | 1 | "… is stopped. The Tester is told." after every stop (canvas `run.js:109, 277`) | partly | Only the widget's Stop says it (`R/RunWidget.tsx:71, 287`). Stop in the chooser's row and menu, Stop All of Yours and ⌘F2 say nothing. | 37, then 38 | 37: move `sayStopped` to `R/processes.ts` and call it from `stopAction` (`R/index.ts`). 38: call it from the stop in `PlacedRuns`; after Stop All of Yours say "{n} of yours are stopped. The team's go on." (en, zh). Tests beside the existing stop tests. |
| 10 | cosmetic | 1 | Stop's tooltip in a row (INVENTORY, RunTask: "…, the Tester is told") | partly | `R/PlacedRuns.tsx:178` builds its own words: "Stop Orders API in main" where the bar says "in orders", and never "the Tester is told". | 38 | Use the sentence of the widget's Stop (`stopText`) with the place's name and the owner. Test the title of an agent's row and of a project row. |
| 11 | cosmetic | 1 | One way to say how long ago | partly | `R/places.ts:354` says "1 h 5 min ago", `R/owner.ts:36` says "1 h ago". After an hour the title bar and the console header differ for one run. | 38 | Delete `agoText` in `R/owner.ts` and import the one of `R/places.ts`. Test `ownerText` at 65 minutes. |
| 12 | missing test | 2 | Hand back with a real member; a person's start with a running factory (briefs 12:47, 12:48) | done but untested | `O/run.rs:1961` tests hand back without a real factory. `crates/ide-host/src/factory/gate.rs:442` tests `person_start` only without a factory. | 12 | Two tests with a running factory: hand back is refused once the member is gone or on another task; a person's start waits at the memory limit, is listed as `running: false`, and `run_stop` on its id gives it up. |

**For the integrator (known, not gaps):** `pnpm gen:bindings`; `src-tauri/tests/commands.snap` lacks `run_hand_back`, `run_place_list`, `run_take_over`, `build_marks` and `factory_start_now`. Check that the worktree tests which skip themselves without a JDK or Maven really ran.

## Deliberately not done

| Item | Decision | Where |
| --- | --- | --- |
| Gear not drawn in the picture | It stays | report 36 |
| Gap of 6 px, branch cut first | Only with a factory; other projects keep today's bar | report 36 |
| Hammer always shown | "the hammer shows wherever there is something to build (every project)" | HANDOFFS:73 |
| .NET without a hammer, as today (INVENTORY section 6, item 2) | Changed by the same rule: a .NET project now has one | HANDOFFS:73, report 39 |
| "The Builder has these errors too" | Not said: nothing proves it | INVENTORY, BuildFailed (trap) |
| Stop another's build; output of an agent's build | "somebody else's build cannot be stopped (no host command); an agent's build shows errors but no output" | HANDOFFS:73 |
| Waiting start higher in the list; Debug on a debugged run | "listed last within its place"; "ticked but disabled" | HANDOFFS:68 |
| Tomcat, Java Debug, external tools and Build Artifacts before launch, in a worktree | Refused with the reason | HANDOFFS:161, known-limits.mdx:54 |
| An agent's run never comes to the front | Only with a factory; without one as today, and the group stays 300 px | HANDOFFS:161 |
| Undo on the stop notice | Left out | report 37 |
| CMake profile with an absolute build folder, free javac options | Used as they are, also in a worktree | report 13:57 |

## Unsure

| Suspicion | What settles it |
| --- | --- |
| On Windows, `B/store.ts` keeps builds by the folder's exact spelling while other code compares with `samePath`. Two spellings of one worktree would be two builds. | A test with `C:\` and `c:/` spellings of one worktree. |
| `R/buildTask.ts` notices a stale build through `build.running`, which is about the shown place only. | Switch tabs while a before-launch build runs in another place. |
| Port, start and owner in `backgroundWork` are filled but shown nowhere (report 37 says so). | The orchestrator: show them or drop them. |
| Compact mode: the Run button at 28 and 24 px was worked out from the CSS, not measured. | `e2e/compactMode.spec.ts`. |
| Without a factory, Build in its own group needs about 50 px more of the title bar. | A tester at 860, 560 and 480 px with long names. |
