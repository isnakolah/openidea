# Package 13: build-host

Build in the folder the tab works in, and remember for each folder how the last build went, who made it and whether something changed since.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `crates/ide-host/src/ops/build.rs`
- `crates/ide-host/src/mcp/run/build.rs`

New files:
- `crates/ide-host/src/ops/build/record.rs`

Nobody else writes in these.

## Not yours, and limits

- `dotnet format`, publish, clean, restore, code generation and Recompile File do not count as a build of the place.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **BuildRunning**: `all/all-BuildRunning.png` · `wide/BuildRunning-1100.png` · `wide/BuildRunning-900.png`
- **BuildFailed**: `all/all-BuildFailed.png` · `wide/BuildFailed-1100.png` · `wide/BuildFailed-900.png`
- **RunPlaces**: `all/all-RunPlaces.png` · `wide/RunPlaces-1100.png` · `wide/RunPlaces-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/run.js:20-30, 62-84, 137-157

## Checklist

- [ ] `build_run` takes `place` (C11); two different places may build at the same time, one place only once.
- [ ] `ops/build/record.rs`: one mark per root, in memory and in the project's data folder (at most 50, oldest dropped); written when a build starts and ends, with who; agents' `build_project` builds the caller's own worktree now; a routed build command of an agent gives a mark with the exit code only.
- [ ] `changed_since`: the project's own root through `FsChanged` after the end; a worktree by the newest change of a tracked or new, not ignored file, looked at when `build_marks` is asked, off the UI thread, at most once in 5 seconds per root. Maven keeps its own better answer.
- [ ] `share` where the tool says it; `problems` at most 20 with paths relative to the root, errors first.
- [ ] `BuildsChanged` after start, end and when `changed_since` turns from nothing to something.

## Tests you write

- [ ] Build of a worktree leaves the project's mark alone.
- [ ] A change after a build names the file; a change in an ignored folder does not.
- [ ] A restart of the host keeps the marks; a running one from before the restart becomes `Stopped`.
- [ ] `build_project` of a member builds its worktree (today it builds the project: `mcp/run/build.rs:59`).
- [ ] `build_run` without `place` behaves as before.

Unit tests beside the code; scenario tests in the style of `engine/scenarios.rs`. Git tests in a temporary repository with their own `user.name`/`user.email`, no network.

## Contracts

Written once for Rust and TypeScript. `struct` and `enum` are declared by package 01 (C10: 12, C11: 13) with camelCase JSON; `add X` = new fields on an existing struct, each `#[serde(default)]`; `action` = variant of `FactoryAction`; `edit` = variant of `SetupEdit`; `command` = function in `ide-host::ops` with `host` and `window` first.

### C11. A build knows its place
```text
enum BuildResultKind { Passed, Failed, Stopped }
struct BuildProblem { file: Option<String>, line: Option<u32>, column: Option<u32>, message: String }
struct BuildMark { root: String, running: bool, share: Option<f64>, result: Option<BuildResultKind>, ended_ms: Option<f64>, by: Option<RunOwner>, problems: Vec<BuildProblem>, more: u32, changed_since: Option<String>, known: bool }
event BuildsChanged { root: String }
command build_marks() -> Vec<BuildMark>
command build_run(kind: BuildKind, file: Option<String>, cmake: Option<String>, place: Option<String>, request: RequestId, clear: Vec<String>, on_event: Channel<BuildEvent>) -> BuildResult
```
- `place` = root of a worktree of this project, or `null` for the window's project. Any other path is refused.
- `changedSince` = one file that changed after the build ended ("Shop.cs"), `null` = up to date. `known: false` = no record: say "Nobody has built it here yet" only if there is no record at all.
- `problems` at most 20, `more` = the rest. For an agent's build that went through a routed command there is only `result` (no problems): the page says "Failed", never a number.
- `share` only where the tool reports one (the IDE's Java build, Maven with several modules).
- `RunOwner` is the type of C10, declared in `ide-run` (12) and reused.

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

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/13-build-host.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/run.md

| F8 | One build at a time per window, for the window's project only. State is lost on project change; no end time, place or owner. | `src/features/build/store.ts` `useBuildRun`; `ops/build.rs:2152` |
| F9 | `build_project` (the agents' MCP tool) builds `call.window()`'s project, **not** the caller's worktree. A member's own build is a shell command. | `mcp/run/build.rs:59` |

##### BuildRunning (10)

| Element | State | Delta |
|---|---|---|
| Run with changed code builds first | partial | JVM kinds build through jdtls or the IDE's Java build (`followLaunchBuild`), .NET through a `dotnetBuild` before-launch task, others through their tool. No general "only when changed" |
| 2px bar across the Build group, 57% | partial | `BuildEvent.progress.fraction` is known for the IDE's Java build (`jbuild/mod.rs:1941,2000`) and for a Maven build with several modules (`compile/mod.rs:999 progress_of`). `startBuild` drops it (`build/store.ts:501`); Gradle, Cargo, .NET, npm and Go have none → indeterminate bar, no "%" |
| Hammer dimmed, menu says "Stop Build" | partial | Disabled while `build.running`; Stop is `build.stop` |
| Run sweeps, Run/Debug locked, Stop red = "Stop the build" | done | `styles.progress`, `locked`, `stopAll` (`RunWidget.tsx:200-213`); tooltip text differs |
| Tooltip "…, starts when it is built" | partial | Today "· Building…" |
| "Build Before Every Run", one switch | missing | Today per configuration: `beforeLaunch`, `buildPolicy`. **Owner decision Q3** |

##### BuildFailed, BuildFailedLight (11, 12)

| Element | State | Delta |
|---|---|---|
| Red cross on the hammer for **#49's** worktree, built by the Builder | missing | The host never hears of a member's shell build as a build. Its result is known only if routed (`agent_exec`: an exit code in an agent tab, no parsed errors) |
| Menu: errors with `File.cs:31` on the right, then Build / Rebuild / — / Build Before Every Run / Open Build Window | missing | `MenuItem` items have a label and a shortcut; the location needs that right-hand slot |
| Build window: "Failed at 15:04. The Builder has these errors too", "Build Again", list 26px, log below | partial | `BuildView.tsx`: tree by file with a detail pane beside the console; header has "Rebuild Last", Stop, Show Warnings and the tabs Build Output / Sync. No end time, place or person. Keep the tree |
| "Build Again" builds in #49 | missing | `build_run` takes no worktree |
| "The Builder has these errors too" | trap | Nothing proves it |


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


