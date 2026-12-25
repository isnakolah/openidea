# Title bar: place, Build, Run (12 artboards)

Read from the working tree on `dogfood` (HEAD eb287d65c plus uncommitted changes), 23 Dec 2026. Nothing was built, run or tested; what follows is from reading. Where a claim needs a live check it says **unverified**.

Design: `design/work-board/canvas-source/src/run.mjs` (markup), `design/work-board/canvas-source/logic/run.js` (behaviour), `design/work-board/canvas-source/boards-run.mjs` (states). App paths are relative to the repository.

Token names, design → app: `--ok`→`--success`, `--bad`→`--danger`, `--warn`→`--warning`, `--sec`→`--fg-secondary`, `--muted`→`--fg-muted`, `--faint`→`--fg-faint`, `--link`→`--link`, `--bar-group`→`--bg-bar-group`, `--edge` (group divider)→`--bar-group-divider`, `--tb-hover`→`--bg-toolbar-hover`, `--tb-sel`→`--bg-toolbar-selected`. All exist in both themes; light boards differ from dark ones only by tokens.

## 0. Facts that decide the shape of the work

| # | Fact | Where |
|---|---|---|
| F1 | A task's worktree is **not** an opened project. It is a folder at `<project>.worktrees/<name>`. Only Edit There opens it as a checkout, in its own window of the frame. | `crates/ide-host/src/project.rs:3840` `agent_worktrees_dir`; `src/features/factory/task/open.ts`; `src/workbench/switchCheckout.ts` |
| F2 | Run configurations are resolved from the **window's** project and rewritten by text: paths of the root become paths of the worktree. Nothing detects configurations inside a worktree. | TS `browserModel.ts:187 inWorktree` (cwd, args, env, params; **not** `command`); Rust `mcp/run/exec.rs:134 into_worktree` (cwd, command, args; **not** env, params) |
| F3 | A run is owned by the window's root. `RunInfo` has no root, folder, port, start time or owner. | `crates/ide-run/src/lib.rs:286`; `process.rs:162 project_root` |
| F4 | A person's run in a worktree gets id `factory:<task>:<configId>`; an agent's run in a worktree **keeps the plain config id**. | `browserModel.ts:195`; `exec.rs:224 start_config`, `configs.rs` (id never changed) |
| F5 | "Same instance" is only `a.id === b.id` (plus the Flutter device). So one configuration cannot run in two places when an agent started it: `startRunIn` finds the other one in `others`, asks (`confirmRerun`) and **stops it**. RunOpen shows exactly that case (the API in CRT-733, #43 and `main`). | `src/workbench/flutterDevices.ts:124`; `store.ts:1389-1402`; `run.mcpStart` passes `prepared: true`, which skips before-launch tasks but not this check |
| F6 | The port slot comes from the window's root, not from the run's folder: a run started here for a worktree gets slot 0, the same ports as the project. | `ops/run.rs:559-560`; `checkout_ports.rs:26` |
| F7 | No port rule exists for .NET (`ASPNETCORE_URLS`) or Vite (`--port`; Vite ignores `PORT`). The design's 5000+n / 5173+n are both of these. A taken port is replaced by a random free one, so "plus that number" is never certain. | `checkout_ports.rs:62-105`, `:109 port` |
| F8 | One build at a time per window, for the window's project only. State is lost on project change; no end time, place or owner. | `src/features/build/store.ts` `useBuildRun`; `ops/build.rs:2152` |
| F9 | `build_project` (the agents' MCP tool) builds `call.window()`'s project, **not** the caller's worktree. A member's own build is a shell command. | `mcp/run/build.rs:59` |
| F10 | The branch is **already** in the title bar (`vcs.branch`). The status bar one is `defaultVisible: false`. The designer's question 5 is mostly moot. | `src/features/vcs/index.ts:162`; `branchesPopupState.ts:12` |
| F11 | `held.ts` is about read-only folders, not Take Over / Hand Back. A take-over exists for the **product** only (`holdMember` pauses the whole member). | `place/held.ts`; `board/browserRun.ts hold`; `engine/team.rs:534` |

How an agent starts a run today:

1. MCP `execute_run_configuration` → `configs.rs` → `McpUiRequest::RunConfiguration{config, agent}` → `src/features/mcp/requests.ts:227` → action `run.mcpStart` → `startRun`. Compound is refused.
2. MCP `run_command` → `run.agentStart` (agent tab).
3. A shell command (`npm run dev`, `dotnet run`, `cargo test`, …) → PATH shims (`agents.routeCommands`, default on, Unix only) → `agent_exec`: the matching configuration (path 1), else an agent tab named after the command.
4. Not routed (setting off, Windows, Workbench tool profile, unknown program such as `python app.py`): a plain child process. **No run record; the UI does not see it.** Only `serving.rs` finds its port and `resources.rs` its memory.

With a ready window, 1–3 become sessions of that window's run store, so the UI sees them. Without a window, `run_start` runs in the host and no window is told (there is no RunStarted event). Whether the factory's sandbox (`confine.rs`) lets a member's shim reach the app is **unverified**.

## 1. Per artboard

### Every board: the bar itself

| Element | State | Delta |
|---|---|---|
| Bar height 40, tint groups 28 high, radius 8, divider 1×14 | done | `tokens.css:415,426,484`; `ToolbarGroup.module.css` |
| Gap 6 between items | partial | `--toolbar-item-gap: 10px` (`tokens.css`), IDEA's own value; an e2e width depends on it (`mainToolbarLayout.spec.ts:97-99`) |
| Project and branch as two flat buttons, h 28, radius 6, padding `0 6px 0 8px` | partial | Today both sit in one tinted `ToolbarGroup aria-label="Checkout"` with dividers (`TitleBar.tsx`, `CHECKOUT`) together with `vcs.mergeRebase` |
| Branch = branch of the **tab's worktree** (`fix/CRT-733-…` on the task) | missing | `useActiveRepository` (`vcs/activeRepository.ts:16`) only knows the window's VCS roots; a task tab or a file in `<project>.worktrees` falls back to the project's branch. Belongs in `BranchWidget` + the tab-place service (Seams) |
| Branch menu header "In orders.worktrees/CRT-733", items Update Project… ⌘T, Commit… ⌘K, Push… ⇧⌘K | partial | The app's branches popup has far more and must stay. What its actions work on when the label shows a worktree's branch is not said |
| Order: `+N`, place, Build, Run, Search | partial | Today: choosers (CMake, Android, Flutter, iOS, device), `+N`, Run group with Build inside, Search, gear |
| Gear not drawn | trap | It is the only way to IDE and Project Settings in the bar; treat as omitted from the picture, not removed |
| Toolbar role "Build and run" around the four | missing | `TitleBar.tsx` right side |

### RunBoard (1), RunTask, RunTaskLight (2, 3)

| Element | State | Delta |
|---|---|---|
| `+3` with a 6px dot, 12px, `--fg-secondary`, padding `0 8px` | partial | `RunningItem.tsx`. Dot is always green in the design, today the newest process's colour. Tooltip today "Also running: a, b"; design adds the place: "Also running: Orders API in CRT-733, …". Design leaves out waiting ones. Click today opens the chooser with the search focused; design focuses the first row |
| Place button: folder 14 + `CRT-733` mono 12 + chevron 12; for the project itself only icon + chevron | missing | New title item. Icons `folder`, `pin` exist |
| Tooltips "Build and run in orders itself, on main, as the tab" / "Build and run in CRT-733 Refuse orders after closing, as the tab" / "…, kept" | missing | New texts |
| Follow rule: review tab → PR, task tab with a worktree → task, file or console in a worktree → that task, else the project | partial | `place/context.ts:71 pageOf` returns `{task, file}` for board, task, ticket and file tabs; `worktreeOf` finds the tree. Missing: PR → review worktree, terminal/console tabs, tasks without a worktree → project, and a way for `run`/`build`/`vcs` to read it (features may not import each other) |
| Kept place, falling back to following when its worktree is gone | missing | New per-project state (localStorage beside `openidea.run.selected:<root>`) |
| Hammer in **its own group** with a 16px arrow | partial | `BuildTitleItem.tsx` sits in the Run group (`group: "run"`, `build/index.ts`), has no arrow, and gives its room to the slot |
| 10px mark at right 1 / bottom 2: green tick, red cross, nothing | missing | See F8 and "Up to date" below |
| Hammer tooltip "Build in CRT-733  ⌘F9" | partial | Today "Build Project" or "Build '<module>'" (`BuildTitleItem.tsx:29`) |
| Hammer shown always | partial | Today hidden unless CMake, a build target, or Maven/Gradle with a compiled kind (`BuildTitleItem.tsx:10,20`): npm, Python, plain .NET show none. Keep a rule: nothing to build → no group |
| Arrow tooltip = state sentence | missing | "Up to date, built at 14:49 by the Builder", "2 errors, built at 15:04 by the Builder", "Being built by the Builder, 57%", "Not built. Shop.cs changed after the last build", "Not built. Nobody has built it here yet", "Not built. The last build was stopped", "… just now by you" |
| Run group keeps one width; name max 240, 40px gap when there is no slot | partial | `--run-control-width: 300px` **includes** Build. Taking Build out frees 28px; the slot stops taking Build's place |
| Mark 16px: agent's role face, green 7px dot with 3px ring (you), hourglass (waits), 8px ring (idle) | partial | `RunMark.tsx`: ring, spinner, dot (pulsing in the agent's colour). `RoleFace` lives in `factory/shared/RoleFace.tsx` (not importable from `run`); a member is not known to a run; no hourglass icon exists (`clock` does) |
| Slot `:5002`, 46px, mono 12, `--link` | done | `RunWidget.tsx:180-192`; tooltip today "Open localhost:3001 in a new tab", design "Open localhost:5002 in the Browser" |
| Run / Rerun, Debug (pressed), Stop, 28px each | done | `RunWidget.tsx:236-318`. Titles today "Run 'name'", design "Run Orders API in CRT-733  ⌃R" |
| Stop tooltip "Stop Orders API in CRT-733, the Tester is told  ⌘F2" | partial | Today "Stop 'name'", shortcut shown only with ≤1 process |
| Config tooltip "Orders API in CRT-733, started by the Tester 12 min ago  ⌃⌥R" | partial | Today "<name> server, running in <checkout> on <host>. Click to switch run configuration · Started by Claude Code · <title>" |
| Never jumps to what an agent starts | partial | Today it does: `top.ts followRuns`, `putOnTop`, `topTurn` flash; registered at `run/index.ts:784`. **Owner decision Q1** |
| Click opens the Browser view for CRT-733 | partial | Today always `browser.openUrl` in a new tab; the factory's Work › Browser view is `factory.browser.open` |

### RunPlaces (4)

| Element | State | Delta |
|---|---|---|
| Menu 372px, rows 26, radius 10 | missing | Use `Menu`/`Popup` from `src/ui`; `MenuItem` has `checked`, no right-hand coloured state and no second (mono) column |
| "Follow the Tab" ✓ … "now CRT-733"; rule; "Keep one place"; `orders`; tasks with a worktree; the PR under review last | missing | Sort: stage descending, then number descending. Data: `factory.cards`, `details[].workspace`, `members[].worktree` through `worktreesOf` |
| Right side: "2 errors" red / "building" / "1 running" / nothing | missing | Runs per place: derivable once F4 is fixed; build per place: no data |
| Row tooltip "orders.worktrees/CRT-733, on fix/CRT-733-…" | missing | `TaskWorkspace.path/branch` have it |
| `details` holds only tasks that were opened | trap | `useFactory.details` is filled by `loadTask`; `TaskCard` has no worktree path. `members[]` covers only tasks someone is on. A task in Review with nobody on it is missing from the list until loaded |
| Focus on the checked row; arrows; Esc returns to the button | — | `Menu` does this already |

### RunNarrow (5)

| Element | State | Delta |
|---|---|---|
| 1000px: everything fits | partial | Depends on the real project and branch names; `workbench/toolbarLabelWidth.ts` already shares the room |
| Branch is cut **first** | trap | Today the opposite is asserted: long labels shrink before a short branch (`mainToolbarLayout.spec.ts:86`) |
| ≤860px: no slot, no `+N`, no gap, name max 84, branch max 96, place menu right-aligned | partial | Today ≤900px hides the slot (`RunControl.module.css:156`); ≤560 and ≤480 rules in `TitleBar.module.css:329,361`, `ToolbarGroup.module.css:55`. The place and Build groups need rules for ≤480 too (400px is asserted without overlap) |

### RunOpen, RunOpenLight (6, 7)

| Element | State | Delta |
|---|---|---|
| Dialog 456px, right-aligned with the group, max-height `100vh - 80px` | partial | `ConfigChooser.tsx`: 400–500px, `bottom-end` on `[data-run-control]` |
| Search 34px, "Search configurations and runs" | partial | Today "Search configurations" (`ConfigChooser.tsx:510-511`) |
| Header "Running" / "Running and waiting" + "Stop All of Yours" (only with >1 of yours) | partial | Today "Running · N" + "Stop All", which also stops the agents' |
| Row 28px: face 16, ref mono 12 (54 wide), name, bug, note, time 44 wide | partial | `ProcessRow.tsx`: mark, name, bug, "started by X", counts, uptime, port. No ref. "14 of 61" today is "14 / 61 · n failed": keep the failed count. "now" today is "just started" |
| Name 600 for the one shown here; other places' ref in `--fg-secondary` | missing | `ProcessRow.tsx` |
| Stop and ⋯ always visible, 24px, Stop red on hover | partial | Today Rerun, Stop and ⋯ (`chooserActions`); design moves Rerun into ⋯ |
| Click = show the console | partial | Today a click puts the process on top (`putOnTop`, asserted) or shows the log when it has no configuration |
| Order: this place, then waiting | partial | Today oldest first |
| ⋯: Open in Browser, Show Console, Rerun, Debug ✓, —, Take Over / Hand Back to the Tester, Go to CRT-733, —, Stop | partial | `processMenu` today: "After launch, open the URL in" (3 choices), "Launch profile · restarts the app", "Site data", "Show Log", Edit…, Pin. **The design drops these without saying so; keep them.** New: Take Over, Hand Back, Go to |
| "Start in CRT-733" / "Start in orders" with rows 26px, kind icon, check on the chosen one | partial | Today groups Pinned, Recent, All Configurations and kinds. The design has one flat list of 4; a real project has dozens |
| Row actions Run, Debug, ⋯ on hover or focus | done | `ConfigChooser.tsx` |
| Row ⋯: Run, Debug, Edit… F4 | partial | Today also Coverage/Profile, Pin, Delete; keep |
| "Only in CRT-733": API flows ("API flow, 6 steps"), "Acceptance checks, 3 criteria"; for a PR "Read the menu, API flow, 3 steps" | missing | Data: `TaskDetail` (flows, checks); runners: `factory/flow_runs.rs`, `factory/checks.rs`. Must come in through a contribution |
| "Nothing has this name" | partial | Today the generic empty state |
| "Edit Configurations…" with the shortcut | done | Action `run.editConfigs` |
| Arrows, Up from the first row to the search, Enter runs the first row's action, → opens ⋯, Esc back to the button | partial | Enter, → and Esc exist. The app also has 1–9, Shift = the other executor, ⌥/⌘+Enter, F4, Delete, collapsing groups; the footer hint names them and is asserted |

### RunTaken (8)

| Element | State | Delta |
|---|---|---|
| Take Over in the console header and in ⋯: "It becomes yours: no agent restarts or stops it"; Hand Back: "The Tester may restart and stop it again" | missing | No run has an owner that changes. An agent can stop any run it started (`stop_run`, `agent_exec_stop`) or start the same configuration again (F5 stops yours) |
| Console header: ref, name, face, "Yours. The Tester started it 12 min ago" | partial | `RunView.tsx:282 AgentRunHeader` (agent runs only), tabs from `sessionItems:664` |
| Toast "It is yours now. The Tester leaves it alone." with Undo | missing | Needs a backend rule before it may be said |
| Red Stop, Hide in the window header | done | `RunView.tsx:267`, tool window header |
| Console 212px high | trap | The user's own dock size must win |

### RunWaits (9)

| Element | State | Delta |
|---|---|---|
| Your start waits: hourglass, "Waits" in `--warning`, Run and Debug locked, Stop = "Do Not Start Orders API" | missing | `run_start` never asks the gate. **Owner decision Q2** |
| "Memory is at its limit, 4 of 4 GB" + "Limits" | partial | `manage/limits.ts:401 reasonOf` has "Memory is at its limit."; the numbers are in `usage.memoryGb.used/limit`; action `factory.limits.open` |
| "Start Now", tooltip "Go past the limit this once" | missing | `Line` has no way past the line; `Room` has none either |
| Popup counts your start: "3 starts wait and go on by themselves: Orders API in orders first, …" | partial | `LimitsPopup.tsx:318 Waiting`, `queueText`: names kinds ("a dev server"), not a configuration. `WaitingStart.what` can carry the name |
| Toasts "Orders API will not start.", "… started past the memory limit." | missing | |

### BuildRunning (10)

| Element | State | Delta |
|---|---|---|
| Run with changed code builds first | partial | JVM kinds build through jdtls or the IDE's Java build (`followLaunchBuild`), .NET through a `dotnetBuild` before-launch task, others through their tool. No general "only when changed" |
| 2px bar across the Build group, 57% | partial | `BuildEvent.progress.fraction` is known for the IDE's Java build (`jbuild/mod.rs:1941,2000`) and for a Maven build with several modules (`compile/mod.rs:999 progress_of`). `startBuild` drops it (`build/store.ts:501`); Gradle, Cargo, .NET, npm and Go have none → indeterminate bar, no "%" |
| Hammer dimmed, menu says "Stop Build" | partial | Disabled while `build.running`; Stop is `build.stop` |
| Run sweeps, Run/Debug locked, Stop red = "Stop the build" | done | `styles.progress`, `locked`, `stopAll` (`RunWidget.tsx:200-213`); tooltip text differs |
| Tooltip "…, starts when it is built" | partial | Today "· Building…" |
| "Build Before Every Run", one switch | missing | Today per configuration: `beforeLaunch`, `buildPolicy`. **Owner decision Q3** |

### BuildFailed, BuildFailedLight (11, 12)

| Element | State | Delta |
|---|---|---|
| Red cross on the hammer for **#49's** worktree, built by the Builder | missing | The host never hears of a member's shell build as a build. Its result is known only if routed (`agent_exec`: an exit code in an agent tab, no parsed errors) |
| Menu: errors with `File.cs:31` on the right, then Build / Rebuild / — / Build Before Every Run / Open Build Window | missing | `MenuItem` items have a label and a shortcut; the location needs that right-hand slot |
| Build window: "Failed at 15:04. The Builder has these errors too", "Build Again", list 26px, log below | partial | `BuildView.tsx`: tree by file with a detail pane beside the console; header has "Rebuild Last", Stop, Show Warnings and the tabs Build Output / Sync. No end time, place or person. Keep the tree |
| "Build Again" builds in #49 | missing | `build_run` takes no worktree |
| "The Builder has these errors too" | trap | Nothing proves it |

### Place, keyboard and shortcuts, all boards

Existing ids and default macOS keys (`src/platform/keymaps/intellij-macos.ts:367-392`) equal the design's; none may change: `run.run` ⌃R, `run.debug` ⌃D, `run.stop` ⌘F2, `run.chooseConfig` ⌃⌥R, `run.chooseDebugConfig` ⌃⌥D, `run.editConfigs` ⌃⌥⇧R, `build.buildProject` ⌘F9, `build.rebuildProject` (none), F4 in the chooser. Six other keymaps bind the same ids. Also keep: `run.runContext`, `run.debugContext`, `run.stopProcess`, `run.rerun`, `run.rerunFailed`, `run.debugConfig`, `run.runConfig`, `run.runAndOpen`, `run.startInBackground`, `run.withExecutor`, `run.setOpensIn`, `run.switchLaunchProfile`, `run.agentStart`, `run.mcpStart`, `run.followStep`, `run.stopAgentCommand`, `run.pluginStart/Stop/Upsert`, `build.buildModule`, `build.compileFile` ⇧⌘F9, `build.buildArtifacts`, `build.stop`, `build.showSync`, `build.followStep`.

⌘F2 with several processes opens a list of all of them (`run/index.ts:583 stopAction`, asserted); the design always stops the shown one.

## 2. Seams

```ts
// src/workbench/contributions/registry.ts:100
interface TitleItemContribution { id; align: "left"|"right"; priority: number; component: ComponentType; title?; icon?; group?: string }
// build/index.ts:  registerTitleItem({ id: "build.project", …, align: "right", priority: -1, group: "run" })
// run/index.ts:776: registerTitleItem({ id: "run.widget", …, align: "right", priority: 0 })

// src/features/run/processes.ts
interface RunProcess { key; name; configId: string|null; status: "starting"|"running"|"paused"|"stopping"; debug: boolean;
  startedAt: number|null; session?: RunSession; url: string|null; answered: boolean; startedBy: string|null; agent: string|null;
  color: string; rerun: (() => void)|null; stop: () => void }
function runProcesses(sessions, debug, apps, building, attached = new Set()): RunProcess[]
// src/features/run/top.ts
function shownConfigId(topId, selectedId, configs, live, failed = new Set()): string | null
function putOnTop(configId: string, flash = false): void;   function followRuns(): () => void
// src/features/run/store.ts:1317
function startRun(config: RunConfig, reuse?: string, baseConfig?: RunConfig, options: StartRunOptions = {}): Promise<RunSession|null>
// src/workbench/flutterDevices.ts:124
function sameRunInstance(a: RunConfig, b: RunConfig): boolean   // only id + Flutter device
// actions: run.runConfig arg: id | { config, temporary?, select?, onExit? };  run.mcpStart arg: { config, agent: McpRunAgent|null }

// src/features/factory/board/browserModel.ts:187
function inWorktree(config: RunConfig, task: number, root: string, worktree: string): RunConfig   // id "factory:<task>:<id>"
// src/features/factory/place/context.ts
const worktreesOf = ({members}, details: Iterable<TaskDetail>) => { root, branch, task }[]
const worktreeOf = (path: string, factory, details) => { root, branch, task } | undefined
function pageOf(input: EditorInput|null, factory, details?, root?, {view, words, tx}?): Page | null
function useActiveInput(): EditorInput | null
// src/workbench/backgroundWork.ts
function useBackgroundWork(root: string|undefined): readonly BackgroundCheckout[]   // {root, branch, unsaved, runs: string[], debugSessions: string[], busyTerminals}
// src/features/build/store.ts
useBuildRun: BuildState { request, kind, file, cmake, …, title, system, status: "running"|"success"|"failed"|"cancelled"|null, message, durationMs, messages, lines, files, selected, … }
// src/workbench/contributions/runDebug.ts:554
interface BuildCompletedEvent { kind: "compileFile"|BuildKind; file: string|null; system: string; userInitiated: boolean }  // successes only
// src/features/factory/shared/RoleFace.tsx:28
function RoleFace({ role: Role|"person", size = 18, title }: RoleFaceProps)
```

`src/workbench/contributions/place.ts` is **not** this: it is `EditorPlace`, tabs that many kinds share. Name the new service differently.

```rust
// ops/run.rs:449
pub async fn run_start(host: &Host, window: &str, config: RunConfig, on_output: Channel<OutputChunk>, request: Option<RequestId>) -> IdeResult<RunInfo>
pub fn run_running(host: &Host, window: &str) -> IdeResult<Vec<RunInfo>>          // :1206, exact root only
pub async fn run_attach(host, window, id: RunId, on_output) -> IdeResult<RunAttach> // { info, config, buffered }
// ide-run/src/lib.rs:286
pub struct RunInfo { id: RunId, config_id: String, name: String, pid: Option<u32>, running: bool, pty: bool }
// ops/build.rs:2152
pub async fn build_run(host, window, kind: BuildKind, file: Option<PathBuf>, cmake: Option<String>, request, clear: Vec<PathBuf>, on_event: Channel<BuildEvent>) -> IdeResult<BuildResult>
// ide-build/src/compile/up_to_date.rs:63 — Maven only, single project
pub fn menu_up_to_date(cache, root, model, file, cancel) -> bool;  pub fn record_menu_build(cache, root, model, file, cancel)
// checkout_ports.rs
pub(crate) fn slot(&self, root: &Path) -> u16;   pub(crate) fn apply(config: &mut RunConfig, root: &Path, slot: u16)
// mcp/run/exec.rs
pub(crate) fn caller_worktree(call: &Call) -> Option<PathBuf>;  pub(crate) fn into_worktree(config: &mut RunConfig, root: &Path, worktree: &Path);  pub(crate) fn stopping(id: RunId)
// factory/gate.rs
pub async fn room(running: &Running, start: Start, wanted: impl Fn(&State) -> bool + Send + Sync, cancel: &CancellationToken) -> IdeResult<Option<Room>>
// ide-factory/src/line.rs
pub struct Start { kind: StartKind, task: Option<u32>, member: Option<String>, what: Option<String> }   // Task|Session|Check|Build|Server|Landing
// McpRunAgent { task_id, title, provider, branch };  Member { name, label, short, role, task, session: Option<String> /* AgentTask::id */, worktree, branch, … }
```

- **Who runs it:** `McpRunAgent.task_id` is `AgentTask::id`; `Member.session` is documented as the same id. Joining them gives role and task. By reading only, **unverified** live. A replaced member's old session no longer matches: store role, name and task when the run starts.
- **CSS:** `.control`, `.slot`, `.others`, `.grouped`, `.flash`, `.progress`, `.stopAll` in `RunControl.module.css`; data attributes used by tests: `data-run-control`, `data-run-chooser`, `data-run-slot`, `data-run-others`, `data-run-phase`, `data-title-item`.

## 3. Backend needs

| Datum in the design | Sent today | Who knows it |
|---|---|---|
| Place of a run | no (`config.cwd` only) | The caller: `caller_worktree(call)`, `inWorktree`'s `worktree`; `ProcessManager.project_root` stays the window's root |
| Start time | no; a reattached session gets `Date.now()` (`store.ts:456`), so "12 min" restarts from 0 | `ProcessManager` at spawn |
| Port of a run | UI only, parsed from output or declared (`webApp.ts`) | `serving.rs addresses()` per task folder (needs `lsof`, so nothing on Windows); `TaskWorkspace.running` |
| Owner: person or member, role, task | provider name + agent task id | `Member.session`, `McpCallerSession.factory` |
| Runs of other checkouts' windows | names only (`BackgroundCheckout.runs`), local desktop only | `processes.running_in(root)` per parked root |
| A run started or stopped elsewhere | only `RunExited`, and `CheckoutActivity::RunExited` for a parked checkout | no start event exists |
| Take over / hand back of **one run** | nothing | New: an owner on the run record that `stop_run`, `agent_exec_stop`, `run.mcpStart` and routed starts respect |
| "The Tester is told" | routed runs only: `agent_exec_status` answers `stoppedByUser` when the agent asks | `exec.rs:59 stopping`; for `execute_run_configuration` runs nothing tells the agent |
| Build state per place | nothing | New record per root: result, end time, who, errors |
| A member's build result | nothing | The routed run's exit code; the gate knows only that a build started (`gate.rs starts`) |
| Build percent | in `BuildEvent.progress.fraction` where the tool gives one | dropped at `build/store.ts:501` |
| "X changed after the last build" | `FsChanged` for the window's project root | See below |
| Your start waits; Start Now; Do Not Start | nothing | `gate::room` + a new "go now" on `Line`; cancel = the `request` token |
| Flows and checks of a place as startable items | in `TaskDetail` | `flow_runs.rs`, `checks.rs` |

**"Up to date", honestly.** Usable signals:

- Maven, single project: `menu_up_to_date` compares fingerprints of inputs and outputs. The only real answer today, and only for the root it is given.
- Others: last successful Build in this place, and no `FsChanged` created/modified/removed under it since. `FsChanged` leaves out ignored folders (`target`, `node_modules`), which is right. It covers only the window's root; `<project>.worktrees/*` lies beside it and is **not watched** (I found no watch for it; `project.rs:1083-1123` only notices worktrees being added or removed).
- For a worktree: compare the newest modification time or `git status` + HEAD with the build's end when the menu opens or the place changes, off the UI thread.
- After an IDE restart the state is unknown unless stored. Then say "Not built. Nobody has built it here yet" only if there is no record; it would be false for a build made in a terminal.
- `dotnet format`, publish, EF, T4, clean, restore and Recompile File use the same store and must not count as "built".

**The gate.** `Room` is given back when dropped, so for a server it must live as long as the process. It exists only for a running factory (`Running`); without one, `run_start` must stay exactly as it is. A person's start would join **behind** every agent's (first come, first served). An unattended place is dropped after 3 minutes.

## 4. Files touched

| File | Lines | What lands there | Contested |
|---|---|---|---|
| `src/features/run/RunWidget.tsx` | 350 | Build out of the group, marks, waits, tooltips with place, no jump | **yes** |
| `src/features/run/ConfigChooser.tsx` | 731 | Running/waiting group, "Start in", "Only in", search text | **yes** |
| `src/features/run/ProcessRow.tsx` | 219 | Ref column, face, Take Over, Go to, order | yes |
| `src/features/run/processes.ts` | 171 | Place and member on `RunProcess`; Build leaves the list | yes |
| `src/features/run/top.ts` | 140 | Not following agents' starts; shown = configuration **and** place | yes |
| `src/features/run/store.ts` | 2774 | Place on a session, instance identity by place, waiting status, selection per place | **yes** |
| `src/features/run/index.ts` | 1849 | Actions act on the place; `run.mcpStart` | yes |
| `src/features/run/{RunningItem,RunMark}.tsx`, `RunControl.module.css` | 38, 29, 278 | Count text, marks, widths, ≤860px | |
| `src/features/run/RunView.tsx` | 992 | Header line, Take Over / Hand Back | |
| `src/features/run/beforeLaunch.ts` | 247 | One build switch, before-launch in a worktree | |
| `src/workbench/flutterDevices.ts` | 250 | `sameRunInstance` by place | |
| `src/features/build/BuildTitleItem.tsx`, `Build.module.css` | 54, 200 | Own group, arrow, marks, bar, menu | |
| `src/features/build/store.ts` | 726 | State per place, end time, owner, fraction | **yes** |
| `src/features/build/{BuildView.tsx,index.ts,followedBuild.ts}` | 448, 315, 68 | Sentence, Build Again, title item registration | |
| `src/workbench/TitleBar.tsx`, `TitleBar.module.css` | 539, 370 | Checkout group, order, narrow rules | yes |
| `src/workbench/mainToolbar.ts` | 227 | `build.project` as an entry again; new place entry in saved layouts | |
| `src/workbench/contributions/` new file + `contributions.ts` | 27 | Service "where the tab works": `{root, ref, title, branch, task}` and the list of places | |
| `src/workbench/contributions/registry.ts` | 255 | Only if `group` is no longer used | |
| `src/workbench/backgroundWork.ts` | 34 | Runs with port, time, owner | |
| `src/features/factory/place/context.ts` | 194 | Publishes the place; PR and console tabs | |
| `src/features/factory/board/{browserRun,browserModel,waits}.ts` | 89, 204, 155 | `inWorktree` moves to shared code; one `ref` helper (private `refOf` in `waits.ts:27` gives `#50` / `PR 8790`, no ticket key) | |
| `src/features/factory/shared/RoleFace.tsx` | 78 | Move to `src/ui` or hand over through the service | |
| `src/features/factory/manage/{LimitsPopup.tsx,limits.ts}` | 613, 414 | Your start in the text, Start Now | |
| `src/features/vcs/{BranchWidget.tsx,activeRepository.ts}` | 1425, 73 | Branch of the tab's worktree | |
| `src/ui/icons.tsx` | 1734 | hourglass, tick and cross at 10px | |
| `crates/ide-run/src/{lib,process}.rs` | 506, 2455 | `RunInfo`: root, started, owner | yes |
| `crates/ide-host/src/ops/run.rs` | 1835 | Place argument, slot by place, gate | **yes** |
| `crates/ide-host/src/ops/build.rs` | 3916 | Place argument, record of the last build | yes |
| `crates/ide-host/src/checkout_ports.rs` | 208 | .NET and Vite rules, slot by run folder | |
| `crates/ide-host/src/mcp/run/{configs,exec,build}.rs` | 1168, 621, 225 | Owner, place, a taken-over run is not the agent's; `build_project` in the caller's worktree | yes |
| `crates/ide-host/src/factory/{gate,serving}.rs` | 342, 98 | Person's start, Start Now | |
| `crates/ide-factory/src/line.rs` | 389 | Go past the line | |
| `crates/ide-core/src/event.rs`, `src/bindings.ts` | 1172, generated | Run started / changed event | |
| `src/platform/locales/text/{en,zh}.json` | 13534, 20201 | About 50 new texts, both files | yes |
| `docs/{en,zh}/guide/run.mdx`, `build-tools.mdx`, `software-factory/*.mdx` | 230, … | The widget is described at `run.mdx:12` | |

## 5. Tests that will break

| Where | Asserts today |
|---|---|
| `RunWidget.test.tsx:123` | `+1`, name "Also running: <name>" (:133) |
| `RunWidget.test.tsx:138` | Exactly 3 buttons besides chooser and slot in group "Run"; "Paused" slot; Resume |
| `RunWidget.test.tsx:173` | "… · Started by Claude Code · Check the cache" and a pulsing dot |
| `RunWidget.test.tsx:222` | A build is one of the processes: "Also running: Build", "Stop 'Build'" |
| `RunWidget.test.tsx:243` | "Running · 2", "Stop All" stops all |
| `RunWidget.test.tsx:335` | The Stop shortcut lists every process |
| `RunWidget.test.tsx:561` | Row order, texts and the exact row menu |
| `RunWidget.test.tsx:610, 638, 656` | "Open localhost:3001 in a new tab", "… server, running in … Click to switch run configuration" |
| `RunWidget.test.tsx:676, 692, 711, 728` | What starts comes to the top, flashes, and gives the selection back |
| `chooserRunning.test.tsx:57, 70, 88` | Order; Rerun and Stop on the row; Enter puts a process on top (`topId`, :96) |
| `chooserPinned.test.tsx:167, 280, 283` | Label "Search configurations"; the other tests there guard Pinned, Recent and All |
| `build.test.tsx:554, 593, 617` | Hammer: CMake target, module of the selection, "Build Project" |
| `mainToolbar.test.ts:20-86` | Default order and saved layouts with `build.project`, `run.widget` |
| `TitleBar.test.tsx:59` | Every widget is listed in Customize Main Toolbar |
| `textCatalog.test.ts` | Each new or changed text in en and zh, no stale ones |
| `e2e/runControl.spec.ts:85-109` | Last three buttons never move in 5 states × 2 names |
| `e2e/runControl.spec.ts:119-120` | Width 288 ± 8. The token says 300: check that it passes before changing anything |
| `e2e/runControl.spec.ts:133, 134, 140-144` | A start elsewhere takes over the control; exact "Also running: …" |
| `e2e/runControl.spec.ts:150-163` | "Running · 3", "Open localhost:57293", dialog's right edge = the group's |
| `e2e/runConfigChooser.spec.ts:49-55, 65-75` | Width 340–500, search label, footer hint text, focus in the search |
| `e2e/mainToolbarLayout.spec.ts:86-155` | Labels shrink before a short branch at 868px; no overlap at 400px |
| `e2e/toolbarHover.spec.ts:16-34` | Buttons "Run", "Run Current File", "Debug Current File", "IDE and Project Settings" |
| `e2e/compactMode.spec.ts:5-17` | First button of `[data-run-control]` is 24px, 20px in compact |

Must stay green: `agentRuns.test.ts`, `webApp.test.ts`, `runTabReuse.test.ts`, `stopStatus.test.ts`, `autoRerun.test.ts`, `beforeLaunch*.test.ts`, `serviceSessions.test.ts`, `targets.test.ts`, `remote.test.tsx`, `flutterDevicesRun.test.ts`, `toolbarLabelWidth.test.tsx`, `place/{context,held,place}.test.ts`, `e2e/run.spec.ts`, `e2e/debug.spec.ts`, `e2e/factory-browser.spec.ts`; Rust tests in `checkout_ports.rs`, `gate.rs`, `line.rs`, `exec.rs`, `configs.rs`, `up_to_date.rs`. `mobilePickers.spec.ts` uses "Checkout" for a branch action, not the group.

## 6. What must not regress (every project uses this)

1. **No factory:** no place button, no faces, no waiting, no "Only in"; the same widget as now. The factory store is empty or `null`.
2. Nothing to build (npm, Python, shell): no Build group. .NET today: no hammer either.
3. States the design never draws: Paused + Resume + "Show Execution Point", "Exit N" / "Failed" → log, second Stop = Kill process, starting and stopping, debug-only (Remote JVM), `cmakeDebugUnavailable`.
4. "Current File", "Select Configuration", temporary configurations and "Save '…' Configuration".
5. `allowParallel`: Run starts another instance; the row offers both.
6. Compound: one Run/Stop for all children, starting debuggers included.
7. A debugger attached to a run counts once; `RunSession`s without a configuration still have a row.
8. Test runs: "14 / 61 · n failed", Rerun Failed Tests, watch mode, Rerun Automatically, executors (Coverage, Profile).
9. Pinned, Recent, All Configurations, groups, filters, 1–9, Shift, F4, Delete.
10. CMake profile, Android variant, Flutter device, iOS simulator and device choosers before the group; Flutter's instance per device in `sameRunInstance`.
11. Run targets (SSH, WSL, container, plugin) with their label; a worktree path means nothing there.
12. Remote windows: `run_list` instead of `run_running`; no background work; the worktrees are on the host.
13. Web and phone: chooser variant, no own windows per checkout.
14. Reattach after switching checkouts; runs of checkouts that have their own window.
15. .NET launch profiles, "After launch, open the URL in", Site data; .NET hot reload.
16. Commit checks stay hidden; plugin runs, Docker Compose, Tomcat.
17. Multi-project workspaces: `build_run` builds every member project.
18. Customize Main Toolbar: saved `left/center/right/hidden` with `run.widget`, `build.project`. `build.project` is no toolbar entry today (it has a `group`), so an old layout may name it as hidden or in another place.
19. Light edit, compact mode, high contrast, ≤560 and ≤480px.

## 7. Cannot be built as designed

1. **"5000 + n / 5173 + n" for a .NET API and Vite** (F6, F7). Show the port the run really has.
2. **The same configuration in three places at once** (F4, F5), until a run's identity includes its place.
3. **A percent for every build.** Only the IDE's Java build and Maven with several modules give one.
4. **"Built by the Builder at 14:49", "2 errors" for a worktree.** No data. The least that works: record routed builds (exit code, time, member) and the person's own builds; without parsed errors say "Failed", not a number.
5. **"The Builder has these errors too."** Can't be known.
6. **"The Tester leaves it alone" / "is told".** Only after the backend refuses the agent's stop and restart, and tells it for all three start paths. `holdMember` is the wrong tool: it stops all of the member's work.
7. **Undo of a Stop** can only start the process again: new pid, lost state, perhaps another port, and the owner must be put back.
8. **JVM configurations in a worktree.** Main class and classpath are resolved by jdtls for the window's project: rewriting paths may run the project's classes, not the task's. Offer these only where they can be right.
9. **Before-launch tasks in a worktree** are dropped today for agents (`before_launch.clear()`, `exec.rs:233`, `configs.rs:942`). A person's `inWorktree` run keeps them, and `build.*` tasks then build the **window's** project. Silent wrong build.

## 8. Traps

- Moving `build.project` out of the Run group changes the group's width, which three e2e specs measure.
- Making Stop act on the shown place while ⌘F2 lists all processes gives two meanings for one key; pick one.
- Follow-the-tab changes what ⌃R does when the person only clicks another tab. The place must be readable at ≤860px too (its label stays there).
- A run in place A stays in the list when the tab moves to B; Run then says "Run", not "Rerun".
- `processes.ts` treats a build as a process: remove it from `+N` and the list but keep it stoppable with ⌘F2.
- `TaskWorkspace.running` names one address per task, not per run.
- A cleaned-up worktree ends its place: `resources.rs` refuses to remove one with a program in it, so a taken-over run keeps the worktree on disk.
- Members' and person's runs of one configuration share its console tab when finished (`reusableTab`).
- Selection is one id in `openidea.run.selected:<root>`; "a task's own item picked per place" needs a second record and must survive an old value.
- Two text styles today: "Run '<name>'" with quotes in the app, none in the design. Changing them touches many tests and translations for little.

## 9. Decisions for the owner

The designer's five, with what the code adds. `CLAUDE.md` asks for a maintainer's decision for changed default behaviour. The proposal is approved for building, but I found no recorded answer to these.

1. Run stays on your place when an agent starts something. Also when **you** start something elsewhere (gutter, test)? The design only speaks of agents; staying put there would leave Stop on another process than the one just started.
2. Your own starts wait at a limit, with Start Now. Agents' starts would be ahead of yours unless you go first.
3. Build Before Every Run as one switch. It would override per-configuration `beforeLaunch` / `buildPolicy`, which may be shared in `run.toml`.
4. Stop an agent's run without a question. Fine for routed runs; the others need the telling first.
5. The branch: already in the title bar (F10). The real questions are whether it may show the tab's worktree branch while Git actions work on the window's checkout, and whether the tinted Checkout group goes.
6. New: do Pinned, Recent and All Configurations stay in the dropdown? The design shows a flat list. I would keep them inside "Start in …".
7. New: which hammer rule for .NET, Cargo, Go and TypeScript, which `build_run` can build but which show no hammer today?
