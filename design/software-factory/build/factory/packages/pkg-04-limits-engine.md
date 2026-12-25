# Package 04: limits-engine

Measure what the IDE takes apart from what the project takes, let the person's own start stand in the line at a limit, and let a taken-back permission be given again.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `crates/ide-factory/src/limits.rs`
- `crates/ide-factory/src/line.rs`
- `crates/ide-factory/src/usage.rs`
- `crates/ide-factory/src/engine/access.rs`
- `crates/ide-host/src/factory/resources.rs`
- `crates/ide-host/src/factory/gate.rs`
- `crates/ide-host/src/factory/serving.rs`
- `crates/ide-host/src/factory/usage.rs`

New files:
- none

Nobody else writes in these.

## Not yours, and limits

- The totals and what `limits.rs refresh` reserves do not change by one digit: only who a part is counted for.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **FactoryLimits**: `all/all-FactoryLimits.png` · `wide/FactoryLimits-1100.png` · `wide/FactoryLimits-900.png`
- **FactoryFull**: `all/all-FactoryFull.png` · `wide/FactoryFull-1100.png` · `wide/FactoryFull-900.png`
- **RunWaits**: `all/all-RunWaits.png` · `wide/RunWaits-1100.png` · `wide/RunWaits-900.png`
- **FactoryAccess**: `all/all-FactoryAccess.png` · `wide/FactoryAccess-1100.png` · `wide/FactoryAccess-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/factory.js:15-36 (the numbers of the table)
- src/usage.mjs:100-143 and logic/usage.js:63-97 (popup)

## Checklist

- [ ] `resources.rs`: `agents_cpu` and `agents_memory_gb` per part = the agent's process and the helpers it started itself (children of the agent process that are not a build, test or run the gate or the routed commands know). When in doubt it is the project's.
- [ ] Literals of `UsagePart` in `limits.rs:1790`, `resources.rs:280, 291, 1285` and of `WaitingStart` in `line.rs:224`, `limits.rs:716, 1837`.
- [ ] `line.rs`: a start of the person joins before the agents' waiting starts and behind the person's earlier ones; `start_now(id)` lets it pass the limit once and nothing else. An abandoned place is dropped as today.
- [ ] `gate::person_start` and `gate::start_now` exactly as in the contract. No factory, a factory that is paused, or a start that fits: no wait at all. The `Room` is returned to live as long as the process.
- [ ] `engine/access.rs give_back`: only a grant the person revoked, only while its old end has not passed; the member is told with its next turn.
- [ ] `usage.rs:161` arm for the Committer; its tokens count for the task.

## Tests you write

- [ ] IDE + project = total for a tree of agent, helper, build and test process.
- [ ] Three agents wait, the person starts: first in line, before all three; two starts of the person keep their order.
- [ ] `start_now` twice, for an unknown id, and for a start that has already gone.
- [ ] `person_start` without a factory returns `None` at once.
- [ ] revoke, give back, give back again (refused), give back after the end (refused).

Unit tests beside the code; scenario tests in the style of `engine/scenarios.rs`. Git tests in a temporary repository with their own `user.name`/`user.email`, no network.

## Contracts

Written once for Rust and TypeScript. `struct` and `enum` are declared by package 01 (C10: 12, C11: 13) with camelCase JSON; `add X` = new fields on an existing struct, each `#[serde(default)]`; `action` = variant of `FactoryAction`; `edit` = variant of `SetupEdit`; `command` = function in `ide-host::ops` with `host` and `window` first.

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

### C1. The role Committer
```text
enum Role += { Committer }
```
- `Role::Committer` is added after `Builder` in the enum. JSON name `"committer"`. Shown name "Committer" (zh "提交员"), short code `C`, icon `role-committer`.
- It has one place, never more. Defaults for a new team and for an old team that has none: count 1, provider `claude`, model `claude-sonnet-5-6`, effort `high`, fallback `["claude-haiku-5-5"]`, when "Every hand-over", responsibility "Sorts what a hand-over changed, leaves out what the task did not need, and writes the commits.", no tools.
- It never holds a task, has no session of its own and no worktree. It is a check at the hand-over, inside the Builder's own tool call.
- Every exhaustive `match` on `Role` needs an arm (rule: it edits nothing, sees what a Reviewer sees, can not be messaged as a holder; `@Committer` goes to the Lead). Sites: `policy.rs:391` (01) · `usage.rs:161` (04) · `health.rs:304` (03) · `engine/talk.rs:263, 696` (02) · `engine/team.rs` ROLES, `engine/work.rs:1481, 1491` (11) · `H/craft.rs:26, 124`, `H/permit.rs:398, 731`, `H/prompts.rs:25` (05) · `H/runner.rs:2510` role_id (08). TypeScript `Record<Role, …>`: `board/BrowserView.tsx:43` (40) · `task/ActivityBox.tsx:44` (23) · `task/standing.ts:27` (19) · `setup/Review.tsx:14` (32) · `sample/people.ts:10`, RoleFace (15) · `place/Conversation.tsx:39` (31) · `manage/healthWords.ts:186` (25) · `manage/team.ts:5, 15` (28).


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

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/04-limits-engine.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/factory.md

##### 1.7 FactoryLimits, FactoryLimitsLight, FactoryLimitsNarrow, FactoryFull

| Element | Status | Difference |
|---|---|---|
| Fact "New starts wait at a limit. Nothing that runs is stopped." | partial | Said elsewhere, other words |
| One table: name, bar, In use, IDE, project, Reserved, Peak today, Limit | partial | `Meters` in `M/Usage.tsx` are cards with tall bars; `meterRows` `M/limits.ts:149` has use, reserve, peak and limit |
| IDE and project columns, two-tone bar | missing | `Usage.parts[]` splits by PLACE, not by what runs. See 3 |
| Rows Builders, Testers | partial | `placesOf` `M/limits.ts:225`; shown as `Places` |
| Rows Plan 5 hours, Plan week with "resets 16:10" | done (data) | `planRows` `M/limits.ts:323`; in the popup, not on the page |
| Row Spend "since 17 December" | partial | `Limits.spendUsd` is a limit "in all"; first day = first entry of `usage.days` with spend |
| Notes "2 starts wait", "#53 waits for one", "the next one waits" | partial | `usage.queue`, `queueText`, `reasonOf` |
| Reserved hatched, peak mark 1.5 × 12, legend 11 px with tooltips | partial | Bars have reserved and peak; no legend |
| "What uses it": OpenIDEA / project with sums, worktrees indented under the project | partial | `Held` and the popup's table are flat lists |
| "Finished tasks" Task, Version, Cost | done | `M/Usage.tsx:118`, titled "Cost of finished tasks" |
| "By day" Today first, 7 days, Spend, Cores, Memory | partial | Has Peak disk too, headings "Peak cores", "Peak memory" |
| "Record", repeated lines grouped and expandable | partial | Ungrouped, `M/Usage.tsx:327` |
| "Where the cleaned-up things went": receipts | app has more | `receipts`, not drawn |
| At the limit: amber row, count 1 at the section, ring full with a dot | partial | `toneOf` 100, `ringText`; the section count is missing |
| Decisions about a limit on this page | app has more | `M/Usage.tsx`; the design leaves them to "Waits for you" |
| Narrow: 700 drops Reserved and Peak; 640 one column; 520 drops IDE and project; 400 drops bar and legend | missing | |


##### 1.11 FactoryAccess

| Element | Status | Difference |
|---|---|---|
| Fact "1 active now, on top of what each role always has" | missing | |
| Columns Task, What, Given, Used for, state; active first | partial | `AccessView` has Until as its own column; order done (`inLedgerOrder`) |
| "14:18, until this run ends", "13:05 to 13:40" | partial | `worded(g.until)`, "Ended {stamp}" |
| Revoke; "Taken back. The Tester is told." with Undo | partial | `revokeAccess`. NO action gives it back |
| Standing permission as a row "All", "now, until you revoke it", "From Health, for Builders" | missing | Is a `HealthRule` with `about.type === "asked"`; not in `grants`, so the page must read Health too |
| "What the Lead May Decide" goes to the team section | partial | Opens a dialog |


##### Can the host tell the IDE from the project?
`H/resources.rs` `owners()` gives every process to `Ide` or to a folder:

| Process | Today |
|---|---|
| OpenIDEA itself, its web views, the project's language servers | `ide` |
| An agent's session and everything it starts | its worktree (the Lead: `main`) |
| Builds, tests, runs | the folder they work in |
| Disk | `ide` = the factory's own data folder; a worktree = its folder |

So `place === "ide"` against the rest is ready, for processor, memory and disk. But the design counts AGENTS as IDE. The agents' process ids are known (`running.agent_pids()` → `roots`), so the agent process itself can be told apart from what it starts. Not certain from the ids alone: helpers an agent starts for itself (MCP servers, shells) look like the project's work. `UsagePart` would need the agents' share as its own numbers; the totals and `E/limits.rs` `refresh` (reserved memory uses `place != Worktree`) must not change with it.
Rounding: `cpuCores` and `memoryGb` are rounded per part, so IDE + project can miss the total by 0.1.


### From inventory/run.md

##### RunWaits (9)

| Element | State | Delta |
|---|---|---|
| Your start waits: hourglass, "Waits" in `--warning`, Run and Debug locked, Stop = "Do Not Start Orders API" | missing | `run_start` never asks the gate. **Owner decision Q2** |
| "Memory is at its limit, 4 of 4 GB" + "Limits" | partial | `manage/limits.ts:401 reasonOf` has "Memory is at its limit."; the numbers are in `usage.memoryGb.used/limit`; action `factory.limits.open` |
| "Start Now", tooltip "Go past the limit this once" | missing | `Line` has no way past the line; `Room` has none either |
| Popup counts your start: "3 starts wait and go on by themselves: Orders API in orders first, …" | partial | `LimitsPopup.tsx:318 Waiting`, `queueText`: names kinds ("a dev server"), not a configuration. `WaitingStart.what` can carry the name |
| Toasts "Orders API will not start.", "… started past the memory limit." | missing | |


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


