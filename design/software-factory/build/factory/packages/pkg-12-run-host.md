# Package 12: run-host

Let every run say in which folder it belongs, since when and to whom, let one configuration run once per folder, and let the person take a run over so that no agent stops or restarts it.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `crates/ide-run/src/lib.rs`
- `crates/ide-run/src/process.rs`
- `crates/ide-remote/src/target.rs`
- `crates/ide-host/src/ops/run.rs`
- `crates/ide-host/src/checkout_ports.rs`
- `crates/ide-host/src/mcp/run/configs.rs`
- `crates/ide-host/src/mcp/run/exec.rs`
- `crates/ide-core/src/event.rs`

New files:
- none

Nobody else writes in these.

## Not yours, and limits

- A project without a factory must not notice anything: same ids, same ports, no wait.
- Remote targets (SSH, container) keep the project's place.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **RunTask**: `all/all-RunTask.png` · `wide/RunTask-1100.png` · `wide/RunTask-900.png`
- **RunOpen**: `all/all-RunOpen.png` · `wide/RunOpen-1100.png` · `wide/RunOpen-900.png`
- **RunTaken**: `all/all-RunTaken.png` · `wide/RunTaken-1100.png` · `wide/RunTaken-900.png`
- **RunWaits**: `all/all-RunWaits.png` · `wide/RunWaits-1100.png` · `wide/RunWaits-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/run.js:85-131 (start, stop, take over)

## Checklist

- [ ] `RunInfo` new fields with `#[serde(default)]`; literals `ide-run/process.rs:193`, `ide-remote/target.rs:467`. `RunOwner` declared in `ide-run`.
- [ ] Identity = configuration + root. `run_start` with `place`: checked to be the project or one of its worktrees; the configuration is moved there with one shared `into_worktree` (cwd, command, args, env and params) and gets the port slot of THAT root. Before-launch tasks of a person's run there run in that folder or, where they can't, are refused with a sentence, never silently in the project.
- [ ] JVM configurations whose class path jdtls resolves for the project are refused in a worktree with the reason, unless they run through the build tool.
- [ ] `checkout_ports.rs`: rules for `ASPNETCORE_URLS` / `--urls` and for Vite (`--port`); the port that is really used is what `port` says.
- [ ] Agents' starts in all three ways (`run_configuration`, `run_command`, routed commands) set root and owner from the caller; role, name and task are stored at that moment.
- [ ] Take over and hand back as in C10; refusal and `stoppedByUser` for all three ways. Handing back is only possible when an agent started it and its member still works on the task.
- [ ] `person_start` of 04 before a person's start, only when there is a running factory; the waiting run is `RunInfo { running: false, pid: None }` with its `RequestId`, cancelling takes it out of the line. The `Room` lives in the process record.
- [ ] `IdeEvent::RunsChanged`, `BuildsChanged` in `ide-core/event.rs` in the style of its neighbours; sent for windows of the same project, also when a run was started without a window.

## Tests you write

- [ ] One configuration in the project and in two worktrees at once: three runs, three ports, stopping one leaves two.
- [ ] The same configuration twice in one root: as today.
- [ ] An agent stops, restarts and starts again a taken-over run: refused each time with the sentence; after hand back it may.
- [ ] `run_place_list` sees a run started by an agent without a window.
- [ ] Slots for .NET and Vite; `run_start` without `place` gives byte for byte the same configuration as before.

Unit tests beside the code; scenario tests in the style of `engine/scenarios.rs`. Git tests in a temporary repository with their own `user.name`/`user.email`, no network.

## Contracts

Written once for Rust and TypeScript. `struct` and `enum` are declared by package 01 (C10: 12, C11: 13) with camelCase JSON; `add X` = new fields on an existing struct, each `#[serde(default)]`; `action` = variant of `FactoryAction`; `edit` = variant of `SetupEdit`; `command` = function in `ide-host::ops` with `host` and `window` first.

### C10. A run knows its place
```text
enum RunOwnerKind { You, Member, Agent }
struct RunOwner { kind: RunOwnerKind, name: String, role: Option<String>, task: Option<u32>, started_by: Option<String>, taken: bool }
add RunInfo { root: Option<String>, started_ms: Option<f64>, owner: Option<RunOwner>, port: Option<u16> }
event RunsChanged { root: String }
command run_place_list() -> Vec<RunInfo>
command run_take_over(id: RunId) -> RunInfo
command run_hand_back(id: RunId) -> RunInfo
command run_start(config: RunConfig, place: Option<String>, on_output: Channel<OutputChunk>, request: Option<RequestId>) -> RunInfo
```
- `root` = the folder the run belongs to: the project's root or the worktree of a task. It is the identity together with the configuration: the same configuration may run once per root. `run_start`'s new `place` is that root; `null` = the window's project, exactly as today.
- `role` is the role id of the factory (`"tester"`) and `name` its shown name, stored when the run starts, because a member may be replaced later.
- `taken`: the person took it over. An agent's stop, restart or start of the same configuration in the same root is refused with "The person took this run over. Leave it alone, and use the one that runs." Hand back removes that.
- When the person stops a run of an agent, the agent's next question about it answers `stoppedByUser`, for all three ways it can have started it.
- `run_place_list` lists the runs of the project and of every worktree in `<project>.worktrees`. `RunsChanged` is sent when one starts, stops or changes hands.
- `RunId` as today. `port` = known from the declared address or, on macOS and Linux, from the process; `null` otherwise. The slot is chosen by the run's root, not by the window's.

### C8. Limits, waiting starts, access
```text
add UsagePart { agents_cpu: Option<f64>, agents_memory_gb: Option<f64> }
add WaitingStart { id: Option<String>, yours: bool, config: Option<String>, place: Option<String> }
action GiveBackAccess { grant: String }
command factory_start_now(id: String) -> ()
```
- IDE column = parts with `place: "ide"` + the `agents*` numbers of every other part. Project column = every other part without its `agents*` numbers. The sum equals the total by construction; the total never comes from adding.
- `agents*` count the agent's own process and the helpers it started for itself as far as the process tree tells; what it builds, tests and runs is the project's.
- `yours` = a start of the person that waits at a limit. `config` = its configuration name, `place` = "orders" or the task's name as `#52`. `factory_start_now` lets that one start past the limit, once. "Do Not Start" cancels the `RequestId` of `run_start` (`cancel_request`).
- Your start stands before the agents' starts that wait, never before one that has begun.
- `GiveBackAccess` undoes `revokeAccess` with the grant's old end, when that end has not passed. Rust: `engine::access::give_back(c, grant)` (04).
- Rust (04 → 12): `gate::person_start(host: &Host, root: &Path, wanted: PersonStart { config: String, task: Option<u32> }, cancel: &CancellationToken) -> IdeResult<Option<Room>>`. `None` = no running factory for this project: start as always. The `Room` must live as long as the process.
- Rust (04 → 01): `gate::start_now(running: &Running, id: &str) -> IdeResult<()>`.


## Rules for every package

**You run nothing.** No build, no tests, no formatter, no type check, no dev server, no Git command that writes. About forty other agents write in the same working tree at the same time. One integrator builds and tests afterwards. So read more than usual, copy the patterns next to your code, and re-read what you wrote.

- **Only your files.** You may read everything. You write only the files listed under "Your files" (and further new files in folders where you already create some, if you list them in your report). If something outside is needed, describe it in your report: file, place, exact change. Never "quickly fix" a neighbour's file.
- **Never touch:** `src/platform/locales/**`, `src/bindings.ts`, `src/features/index.ts`, `src/platform/keymaps/*`, `Cargo.toml`, `Cargo.lock`, `package.json`, `plugins/themes.md`.
- **Contracts are fixed.** Names, fields and signatures under "Contracts" are the same text in every brief. Code against them even when the other side is not there yet. If one is wrong, keep to it, and say it in your report.
- Line numbers were read before the round and may have moved; find the place by its words.
- When the inventory extract at the end and this brief say different things, **the brief wins**. When a picture and the canvas source differ, the source wins. Known flaws of the canvas that you do not copy are named in the checklist.
- The canvas is a drawing: copy what it shows and says, not its code.
- Keep comments rare and useful. Match the style around you. Simple English in every text people see; no em dashes.
- **Privacy.** All sample and test content is made up: the restaurant project `orders`, the people Ida Holm, Noor Bakr and Sam Okoro, tickets CRT-…. Never a real company, host, address or person, never a path of this computer, never a real-looking secret (build fake ones from two pieces in the source).
- People whose pronouns are not stated are "they".

**Rust.** Every command answers `IdeResult<T>`; errors are converted at the crate edge. Commands are declared once, in `ide-host::ops`. Long work through `spawn_blocking` and with the `CancellationToken`. Lines are 0-based, columns UTF-16. Everything stored gets `#[serde(default)]`: data of the previous version must load. Host sentences are written in plain English with a fixed shape, because the page translates them by pattern (22 owns the table): list each new one in your report. No `unwrap` outside tests. `cargo clippy -D warnings` must have nothing to say: no needless clones, no unused arguments.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/12-run-host.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/run.md

#### 0. Facts that decide the shape of the work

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


##### RunTaken (8)

| Element | State | Delta |
|---|---|---|
| Take Over in the console header and in ⋯: "It becomes yours: no agent restarts or stops it"; Hand Back: "The Tester may restart and stop it again" | missing | No run has an owner that changes. An agent can stop any run it started (`stop_run`, `agent_exec_stop`) or start the same configuration again (F5 stops yours) |
| Console header: ref, name, face, "Yours. The Tester started it 12 min ago" | partial | `RunView.tsx:282 AgentRunHeader` (agent runs only), tabs from `sessionItems:664` |
| Toast "It is yours now. The Tester leaves it alone." with Undo | missing | Needs a backend rule before it may be said |
| Red Stop, Hide in the window header | done | `RunView.tsx:267`, tool window header |
| Console 212px high | trap | The user's own dock size must win |

##### RunWaits (9)

| Element | State | Delta |
|---|---|---|
| Your start waits: hourglass, "Waits" in `--warning`, Run and Debug locked, Stop = "Do Not Start Orders API" | missing | `run_start` never asks the gate. **Owner decision Q2** |
| "Memory is at its limit, 4 of 4 GB" + "Limits" | partial | `manage/limits.ts:401 reasonOf` has "Memory is at its limit."; the numbers are in `usage.memoryGb.used/limit`; action `factory.limits.open` |
| "Start Now", tooltip "Go past the limit this once" | missing | `Line` has no way past the line; `Room` has none either |
| Popup counts your start: "3 starts wait and go on by themselves: Orders API in orders first, …" | partial | `LimitsPopup.tsx:318 Waiting`, `queueText`: names kinds ("a dev server"), not a configuration. `WaitingStart.what` can carry the name |
| Toasts "Orders API will not start.", "… started past the memory limit." | missing | |


#### 2. Seams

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

#### 3. Backend needs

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


#### 6. What must not regress (every project uses this)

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

#### 7. Cannot be built as designed

1. **"5000 + n / 5173 + n" for a .NET API and Vite** (F6, F7). Show the port the run really has.
2. **The same configuration in three places at once** (F4, F5), until a run's identity includes its place.
3. **A percent for every build.** Only the IDE's Java build and Maven with several modules give one.
4. **"Built by the Builder at 14:49", "2 errors" for a worktree.** No data. The least that works: record routed builds (exit code, time, member) and the person's own builds; without parsed errors say "Failed", not a number.
5. **"The Builder has these errors too."** Can't be known.
6. **"The Tester leaves it alone" / "is told".** Only after the backend refuses the agent's stop and restart, and tells it for all three start paths. `holdMember` is the wrong tool: it stops all of the member's work.
7. **Undo of a Stop** can only start the process again: new pid, lost state, perhaps another port, and the owner must be put back.
8. **JVM configurations in a worktree.** Main class and classpath are resolved by jdtls for the window's project: rewriting paths may run the project's classes, not the task's. Offer these only where they can be right.
9. **Before-launch tasks in a worktree** are dropped today for agents (`before_launch.clear()`, `exec.rs:233`, `configs.rs:942`). A person's `inWorktree` run keeps them, and `build.*` tasks then build the **window's** project. Silent wrong build.


