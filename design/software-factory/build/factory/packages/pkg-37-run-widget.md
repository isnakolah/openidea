# Package 37: run-widget

Let Run work in the place of the tab: the widget shows what runs there and who started it, one configuration can run in several places, and it never jumps to what an agent starts.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/run/RunWidget.tsx`
- `src/features/run/RunWidget.test.tsx`
- `src/features/run/RunControl.module.css`
- `src/features/run/RunMark.tsx`
- `src/features/run/RunningItem.tsx`
- `src/features/run/top.ts`
- `src/features/run/processes.ts`
- `src/features/run/index.ts`
- `src/features/run/store.ts`
- `src/features/run/beforeLaunch.ts`
- `src/features/run/beforeLaunch.test.ts`
- `src/workbench/flutterDevices.ts`
- `src/workbench/backgroundWork.ts`
- `src/features/factory/board/browserRun.ts`
- `src/features/factory/board/browserModel.ts`
- `src/features/factory/board/browserModel.test.ts`
- `e2e/runControl.spec.ts`

New files:
- `src/features/run/places.ts`
- `src/features/run/places.test.ts`
- `src/features/factory/sample/scenes/run.ts`
- `e2e/runPlaces.spec.ts`

Nobody else writes in these.

## Not yours, and limits

- All action ids and shortcuts stay.
- The dropdown is 38's, the build part 39's.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **RunBoard**: `all/all-RunBoard.png` · `wide/RunBoard-1100.png` · `wide/RunBoard-900.png`
- **RunTask**: `all/all-RunTask.png` · `wide/RunTask-1100.png` · `wide/RunTask-900.png`
- **RunTaskLight**: `all/all-RunTaskLight.png` · `wide/RunTaskLight-1100.png` · `wide/RunTaskLight-900.png`
- **RunNarrow**: `wide/RunNarrow-1100.png` · `wide/RunNarrow-900.png`
- **RunWaits**: `all/all-RunWaits.png` · `wide/RunWaits-1100.png` · `wide/RunWaits-900.png`
- **BuildRunning**: `all/all-BuildRunning.png` · `wide/BuildRunning-1100.png` · `wide/BuildRunning-900.png`
- **MotionRun**: `motion/page-run.png` · `all/all-MotionRun.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/run.mjs (the Run group)
- logic/run.js:1-19, 85-136, 188-282
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] A session has `root` (from `RunInfo.root`, else the project). Same instance = configuration + root + device. The selection is kept per project as today and, beside it, per place (`openidea.run.selected:<root>` keeps its meaning; new key for places).
- [ ] Run, Debug, Stop, Rerun act on `useWorkPlace()`; the configuration is started with `place`. Before-launch and `Build Before Every Run` (one switch per project, off for configurations with their own list) build in the same place first.
- [ ] Mark 16 px: agent's face, green dot with ring for you, hourglass when it waits, ring when nothing runs. Name at most 240 px; one width for the group; slot `:5002` (tooltip "Open localhost:5002 in the Browser"; in a task it opens the task's Browser view).
- [ ] Tooltips "Run Orders API in CRT-733 ⌃R", "Stop Orders API in CRT-733, the Tester is told ⌘F2", "Orders API in CRT-733, started by the Tester 12 min ago ⌃⌥R"; without a factory today's words.
- [ ] `registerPlaceState` with rank 1: "1 running" for a folder with runs, for the place menu.
- [ ] What an agent starts never comes to the front; what the person starts elsewhere (gutter, test, another place) does.
- [ ] `+3` with a dot: runs of all places without the shown one and without builds and waiting ones; tooltip "Also running: Orders API in CRT-733, …"; opens the dropdown on the first row.
- [ ] Waits at a limit: hourglass, "Waits" in amber, Run and Debug off, Stop = "Do Not Start Orders API"; notices "Orders API will not start.", "… started past the memory limit."
- [ ] Building first: the group shows the sweep, Run and Debug off, Stop stops the build, "starts when it is built".
- [ ] Stop with a list of several (⌘F2) as today; the widget's Stop stops the shown one.
- [ ] Paused, Resume, Exit code, second Stop = kill, compound, attach, watch, coverage, profiles, devices, remote windows: unchanged.
- [ ] `run.mcpStart` takes `place` and owner from the request. A reattached session keeps its real start time.
- [ ] `browserModel.ts inWorktree` goes; `browserRun` uses `place`. The ids of stored runs of the previous version (`factory:<task>:<id>`) are still understood.
- [ ] `flutterDevices.sameRunInstance` with root; `backgroundWork` with port, start, owner.

### Motion

- [ ] Name and mark change with a fade; no flash when an agent starts something.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `places.test.ts`: identity, selection per place, following.
- [ ] `RunWidget.test.tsx`: the listed expectations with a factory; the same tests without one stay as they are.
- [ ] `beforeLaunch.test.ts`, `runTabReuse`, `stopStatus`, `flutterDevicesRun` green.
- [ ] `e2e/runPlaces.spec.ts` and `sample/scenes/run.ts` (scenes `RunBoard`, `RunTask`, `RunTaskLight`, `RunPlaces`, `RunNarrow`, `RunOpen`, `RunOpenLight`, `RunTaken`, `RunWaits`, `BuildRunning`, `BuildFailed`, `BuildFailedLight`, `MotionRun`: they fill the run and build stores the way `runControl.spec.ts` does).
- [ ] `e2e/runControl.spec.ts`: widths and never-moving buttons again with Build in its own group.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

### C10. A run knows its place
```ts
export type RunOwnerKind = "you" | "member" | "agent";
export type RunOwner = { kind: RunOwnerKind; name: string; role: string | null; task: number | null; startedBy: string | null; taken: boolean };
// RunInfo gains (optional, absent from an older host): root?: string | null; startedMs?: number | null; owner?: RunOwner | null; port?: number | null
onIdeEvent: { type: "runsChanged"; root: string }
commands.runPlaceList(): RunInfo[]
commands.runTakeOver(id: RunId): RunInfo
commands.runHandBack(id: RunId): RunInfo
commands.runStart(config: RunConfig, place: string | null, onOutput: Channel<OutputChunk>, request: RequestId | null): RunInfo
```
- `root` = the folder the run belongs to: the project's root or the worktree of a task. It is the identity together with the configuration: the same configuration may run once per root. `run_start`'s new `place` is that root; `null` = the window's project, exactly as today.
- `role` is the role id of the factory (`"tester"`) and `name` its shown name, stored when the run starts, because a member may be replaced later.
- `taken`: the person took it over. An agent's stop, restart or start of the same configuration in the same root is refused with "The person took this run over. Leave it alone, and use the one that runs." Hand back removes that.
- When the person stops a run of an agent, the agent's next question about it answers `stoppedByUser`, for all three ways it can have started it.
- `run_place_list` lists the runs of the project and of every worktree in `<project>.worktrees`. `RunsChanged` is sent when one starts, stops or changes hands.
- `RunId` as today. `port` = known from the declared address or, on macOS and Linux, from the process; `null` otherwise. The slot is chosen by the run's root, not by the window's.

### C13. Where the tab works (frontend)
```ts
// src/workbench/contributions/workPlaces.ts (15), re-exported by src/workbench/contributions.ts
export interface WorkPlace {
  id: string;                 // "project", "task:52", "pr:8790"
  root: string;               // folder; for "project" the project's root
  ref: string;                // "orders", "CRT-733", "#43", "PR 8790"
  title: string;              // "orders", "Refuse orders after closing"
  branch: string | null;
  task: number | null;
  isProject: boolean;
  order: number;              // place in the menu
}
export interface PlaceFace { role: string | null; name: string; }          // who runs or built something
export const useWorkPlaces: UseBoundStore<StoreApi<{ factory: boolean; tab: string | null; places: readonly WorkPlace[]; kept: string | null }>>;
export function publishWorkPlaces(next: { factory: boolean; tab: string | null; places: readonly WorkPlace[] }): void;   // 31 calls it
export function keepPlace(id: string | null): void;                        // kept per project in localStorage "openidea.place.kept:<root>"
export function useWorkPlace(): WorkPlace | null;                          // kept, else the tab's, else the project; null without a project
export function placeOfRoot(root: string | null | undefined): WorkPlace | null;
export interface PlaceItem { id: string; icon: ReactNode; label: string; detail: string; run(): void; }
export function registerPlaceItems(source: (place: WorkPlace) => readonly PlaceItem[]): () => void;   // 38 registers, "Only in CRT-733"
export function placeItems(place: WorkPlace): readonly PlaceItem[];
export interface PlaceState { text: string; tone: "danger" | "info" | "muted"; }        // "2 errors", "building", "1 running"
export function registerPlaceState(source: { read: (root: string) => PlaceState | null; subscribe: (changed: () => void) => () => void; rank: number }): () => void;   // 39 (rank 0), 37 (rank 1)
export function usePlaceState(root: string): PlaceState | null;                                // the first source that has something
```
- Without a factory: `factory: false`, one place (the project), and Run, Build and the branch behave exactly as today, with no place button.
- A kept place whose worktree is gone falls back to following the tab, silently.

### C11. A build knows its place
```ts
export type BuildResultKind = "passed" | "failed" | "stopped";
export type BuildProblem = { file: string | null; line: number | null; column: number | null; message: string };
export type BuildMark = { root: string; running: boolean; share: number | null; result: BuildResultKind | null; endedMs: number | null; by: RunOwner | null; problems: BuildProblem[]; more: number; changedSince: string | null; known: boolean };
onIdeEvent: { type: "buildsChanged"; root: string }
commands.buildMarks(): BuildMark[]
commands.buildRun(kind: BuildKind, file: string | null, cmake: string | null, place: string | null, request: RequestId, clear: string[], onEvent: Channel<BuildEvent>): BuildResult
```
- `place` = root of a worktree of this project, or `null` for the window's project. Any other path is refused.
- `changedSince` = one file that changed after the build ended ("Shop.cs"), `null` = up to date. `known: false` = no record: say "Nobody has built it here yet" only if there is no record at all.
- `problems` at most 20, `more` = the rest. For an agent's build that went through a routed command there is only `result` (no problems): the page says "Failed", never a number.
- `share` only where the tool reports one (the IDE's Java build, Maven with several modules).
- `RunOwner` is the type of C10, declared in `ide-run` (12) and reused.

### C8. Limits, waiting starts, access
```ts
// UsagePart gains (optional, absent from an older host): agentsCpu?: number | null; agentsMemoryGb?: number | null
// WaitingStart gains (optional, absent from an older host): id?: string | null; yours?: boolean; config?: string | null; place?: string | null
act({ type: "giveBackAccess", grant: string })   // Option fields may be null
commands.factoryStartNow(id: string): null
```
- IDE column = parts with `place: "ide"` + the `agents*` numbers of every other part. Project column = every other part without its `agents*` numbers. The sum equals the total by construction; the total never comes from adding.
- `agents*` count the agent's own process and the helpers it started for itself as far as the process tree tells; what it builds, tests and runs is the project's.
- `yours` = a start of the person that waits at a limit. `config` = its configuration name, `place` = "orders" or the task's name as `#52`. `factory_start_now` lets that one start past the limit, once. "Do Not Start" cancels the `RequestId` of `run_start` (`cancel_request`).
- Your start stands before the agents' starts that wait, never before one that has begun.
- `GiveBackAccess` undoes `revokeAccess` with the grant's old end, when that end has not passed. Rust: `engine::access::give_back(c, grant)` (04).

### C14. Motion (frontend)
```ts
// src/ui/motion/index.ts (14)
export type MotionKind = "row" | "say" | "fold" | "pop" | "dialog" | "panel" | "page" | "fade" | "card";
/** Attributes that name a thing: <li {...mo("card:52", "card", { trace: true })}>. The name stays with the thing. */
export function mo(name: string, kind?: MotionKind, o?: { out?: MotionKind | "none"; from?: string; to?: string; trace?: boolean; list?: string; size?: boolean; value?: string | number }): Record<string, string>;
/** Watches its named descendants. When `when` changes, what moved moves, what came arrives, what went leaves. */
export function MotionGroup(p: { when: unknown; page?: string; off?: boolean; className?: string; as?: "div" | "section" | "ul"; children: ReactNode }): JSX.Element;
export function Fold(p: { open: boolean; children: ReactNode; className?: string; id?: string }): JSX.Element;  // height, 220 ms; content unmounted when closed
export function CountText(p: { value: string | number; className?: string }): JSX.Element;                        // old value leaves, new one comes, 8 px, 140 ms
export function Dots(): JSX.Element;                                                                              // somebody writes; still under reduced motion
export function useLeave(open: boolean, ms?: number): { shown: boolean; leaving: boolean };                      // keeps a thing mounted while it leaves
export function trace(el: HTMLElement | null): void;                                                             // the 600 ms tint
export function calm(): boolean;                                                                                  // reduced motion, or no Web Animations
```
- Kinds: `row` opens its height and fades in 220 (leaves 140) · `say` is read in, at most 440 · `fold` 220 · `pop`, `dialog` 140 · `panel` 220 (leaves 140) · `page`, `fade` 140 (leaves 80) · `card` travels to where it is now, 280.
- A thing with the same name in another `list` travels there. Over 700 px, or out of sight, it drifts 48 px and fades instead.
- Nothing moves on the first render, while the person types, drags, scrolls or resizes, or when `off`.
- Reduced motion (the IDE's setting or the system's): nothing moves, fades take at most 80 ms.
- Focus, clicks and screen readers get the real element at once; only its picture is late. Never wait for an animation in code, and never make a test wait for one.
- Do not write `@keyframes` or `transition` over 80 ms in your own CSS when a part above does it. Only transforms, opacity, `clip-path: inset()` and height through these parts. No View Transitions API (WebKit floor is Safari 15.4).

### C16. New icons and faces (15)
```ts
<Icon name="hourglass" /> "expand" "gauge" "idea" (outline bulb) "pulse" "done-small" "failed-small" (10 px marks) "role-committer"
// src/ui/RoleFace.tsx — moved from features/factory/shared/RoleFace.tsx, which re-exports it
export function RoleFace(p: { role: Role | "person"; size?: number; title?: string }): JSX.Element;
```
- `hourglass` = somebody or something is waited for. `clock` = a time. Do not mix them.
- Check the exact component and names in `src/ui/icons.tsx` (how other icons are used there wins over this sketch).

### C1. The role Committer
```ts
// Role gains: "committer"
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

**Frontend.** CSS Modules and tokens only, no hex values. Parts from `src/ui/` before own ones. Icons from `src/ui/icons.tsx`, never emoji. Real `<button>` and `<input>`; an icon button has `aria-label` and a tooltip. The hand cursor only on links. `gap` from `--space-*` where a value is on it. Type 11, 12, 13, 15. Dialogs never dim the window. Features never import each other: actions, contributions and services instead. No lookbehind in regular expressions (WebKit). Commands in Title Case, headings in sentence case. Everything works with the keyboard; focus is visible, stays inside a popup and goes back to where it came from. Meaning is never carried by colour alone.

**Both themes and narrow windows** belong to every checklist item you see on a screen: Islands Dark and Islands Light, and 1440, 1100 and 900 px with the Lead window open and closed. Text gives way before buttons do; nothing is cut in half; long German-length strings do not break a row.

**Texts.** Write with `t("key")` / `tx("English text")` / `` tx`…` `` as the code around does. Do not edit the catalogs (`src/platform/locales/*.json` and `src/platform/locales/text/*.json`): write these files, flat JSON. A text with a count needs a message key such as `factory.commit.files` with plural forms, used with `t(…)`; the merge script puts keys of that shape into the message files by itself:
- `scratch/impl3/text/37.en.json` and `37.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/37.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/37.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/37-run-widget.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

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


##### RunBoard (1), RunTask, RunTaskLight (2, 3)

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


##### RunNarrow (5)

| Element | State | Delta |
|---|---|---|
| 1000px: everything fits | partial | Depends on the real project and branch names; `workbench/toolbarLabelWidth.ts` already shares the room |
| Branch is cut **first** | trap | Today the opposite is asserted: long labels shrink before a short branch (`mainToolbarLayout.spec.ts:86`) |
| ≤860px: no slot, no `+N`, no gap, name max 84, branch max 96, place menu right-aligned | partial | Today ≤900px hides the slot (`RunControl.module.css:156`); ≤560 and ≤480 rules in `TitleBar.module.css:329,361`, `ToolbarGroup.module.css:55`. The place and Build groups need rules for ≤480 too (400px is asserted without overlap) |


##### BuildRunning (10)

| Element | State | Delta |
|---|---|---|
| Run with changed code builds first | partial | JVM kinds build through jdtls or the IDE's Java build (`followLaunchBuild`), .NET through a `dotnetBuild` before-launch task, others through their tool. No general "only when changed" |
| 2px bar across the Build group, 57% | partial | `BuildEvent.progress.fraction` is known for the IDE's Java build (`jbuild/mod.rs:1941,2000`) and for a Maven build with several modules (`compile/mod.rs:999 progress_of`). `startBuild` drops it (`build/store.ts:501`); Gradle, Cargo, .NET, npm and Go have none → indeterminate bar, no "%" |
| Hammer dimmed, menu says "Stop Build" | partial | Disabled while `build.running`; Stop is `build.stop` |
| Run sweeps, Run/Debug locked, Stop red = "Stop the build" | done | `styles.progress`, `locked`, `stopAll` (`RunWidget.tsx:200-213`); tooltip text differs |
| Tooltip "…, starts when it is built" | partial | Today "· Building…" |
| "Build Before Every Run", one switch | missing | Today per configuration: `beforeLaunch`, `buildPolicy`. **Owner decision Q3** |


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


#### 5. Tests that will break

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

#### 8. Traps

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

#### 9. Decisions for the owner

The designer's five, with what the code adds. `CLAUDE.md` asks for a maintainer's decision for changed default behaviour. The proposal is approved for building, but I found no recorded answer to these.

1. Run stays on your place when an agent starts something. Also when **you** start something elsewhere (gutter, test)? The design only speaks of agents; staying put there would leave Stop on another process than the one just started.
2. Your own starts wait at a limit, with Start Now. Agents' starts would be ahead of yours unless you go first.
3. Build Before Every Run as one switch. It would override per-configuration `beforeLaunch` / `buildPolicy`, which may be shared in `run.toml`.
4. Stop an agent's run without a question. Fine for routed runs; the others need the telling first.
5. The branch: already in the title bar (F10). The real questions are whether it may show the tab's worktree branch while Git actions work on the window's checkout, and whether the tinted Checkout group goes.
6. New: do Pinned, Recent and All Configurations stay in the dropdown? The design shows a flat list. I would keep them inside "Start in …".
7. New: which hammer rule for .NET, Cargo, Go and TypeScript, which `build_run` can build but which show no hammer today?


