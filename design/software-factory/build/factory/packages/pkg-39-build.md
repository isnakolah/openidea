# Package 39: build

Give Build its own group with its result on the hammer, its last errors in a menu, and a window that says when, by whom and in which place it failed.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/build/Build.module.css`
- `src/features/build/BuildTitleItem.tsx`
- `src/features/build/BuildView.tsx`
- `src/features/build/build.test.tsx`
- `src/features/build/followedBuild.ts`
- `src/features/build/followedBuild.test.ts`
- `src/features/build/index.ts`
- `src/features/build/store.ts`

New files:
- `src/features/build/places.ts`
- `src/features/build/places.test.ts`
- `src/features/build/BuildMenu.tsx`
- `e2e/buildControl.spec.ts`

Nobody else writes in these.

## Not yours, and limits

- No percent and no number of errors that nobody measured.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **RunBoard**: `all/all-RunBoard.png` · `wide/RunBoard-1100.png` · `wide/RunBoard-900.png`
- **RunTask**: `all/all-RunTask.png` · `wide/RunTask-1100.png` · `wide/RunTask-900.png`
- **BuildRunning**: `all/all-BuildRunning.png` · `wide/BuildRunning-1100.png` · `wide/BuildRunning-900.png`
- **BuildFailed**: `all/all-BuildFailed.png` · `wide/BuildFailed-1100.png` · `wide/BuildFailed-900.png`
- **BuildFailedLight**: `all/all-BuildFailedLight.png` · `wide/BuildFailedLight-1100.png` · `wide/BuildFailedLight-900.png`
- **MotionRun**: `motion/page-run.png` · `all/all-MotionRun.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/run.mjs (search `build`)
- logic/run.js:20-30, 62-84, 137-157, 188-282
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Own group: hammer 28 px and an arrow of 16 px; 10 px mark (`done-small`, `failed-small`) at right 1 / bottom 2. Shown when there is something to build: what `build_run` can build in that place (JVM, CMake, .NET, Cargo, Go, TypeScript), else no group.
- [ ] Hammer builds the place (`place` of `useWorkPlace`); "Build in CRT-733 ⌘F9"; today's module and CMake rules stay for the project.
- [ ] Arrow's tooltip and menu head from `BuildMark`: "Up to date, built at 14:49 by the Builder", "2 errors, built at 15:04 by you", "Failed at 15:04, built by the Builder", "Being built by the Builder" (+ ", 57%" when known), "Not built. Shop.cs changed after the last build", "Not built. Nobody has built it here yet", "Not built. The last build was stopped".
- [ ] Menu: up to 5 errors with `File.cs:31` at the right (opens the file in that place's folder), Build, Rebuild, separator, Build Before Every Run (checked), Open Build Window; while it runs Stop Build first.
- [ ] Running: 2 px line over the group, by share or moving when unknown.
- [ ] Window: "Failed at 15:04, in CRT-733, built by the Builder", Build Again (in that place), Fix with Claude, today's tree, output, Sync, Show Warnings.
- [ ] `registerPlaceState` with rank 0: "building", "2 errors", "build failed" for the place menu.
- [ ] Two places build at once: the window shows the shown place's.
- [ ] `followedBuild` and before-launch builds feed the same marks. The state survives a change of the tab.

### Motion

- [ ] The mark is drawn when it turns to passed (220); the line moves by transform; the menu `pop`.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `places.test.ts`: marks per root, sentences for every state.
- [ ] `build.test.tsx` :554, 593, 617 and `followedBuild.test.ts`.
- [ ] `e2e/buildControl.spec.ts`: scenes `BuildRunning`, `BuildFailed`, `BuildFailedLight`, `MotionRun`; keyboard; no group in an npm-only project.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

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

### C17. Notices (16)
```ts
notify({ level: "info" | "warning" | "error", title, body?, actions?: [{ label, run, undo?: boolean }], key?, tone?: "ok", sticky? })
```
- Tone: `ok` when `tone: "ok"` or an action has `undo: true`; else from the level. Info leaves after 8 s, with Undo after 12 s. A warning or an error stays until handled.
- One short sentence with a full stop as `title`: "CRT-733 is set aside." No body for a plain result. One action besides Undo at most: it is shown as text in the notice.
- So: use `warning` only for what the person has to act on. A mere hint is `info`.
- Only send Undo when it really puts everything back.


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
- `scratch/impl3/text/39.en.json` and `39.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/39.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/39.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/39-build.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/run.md

| F8 | One build at a time per window, for the window's project only. State is lost on project change; no end time, place or owner. | `src/features/build/store.ts` `useBuildRun`; `ops/build.rs:2152` |
| F9 | `build_project` (the agents' MCP tool) builds `call.window()`'s project, **not** the caller's worktree. A member's own build is a shell command. | `mcp/run/build.rs:59` |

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


