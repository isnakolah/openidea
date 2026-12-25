# Package 36: title-bar

Say in the title bar in which folder Build, Run and the branch work: a place button that follows the tab or stays, the branch of that folder, and an order that keeps the buttons when it gets narrow.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/workbench/TitleBar.tsx`
- `src/workbench/TitleBar.module.css`
- `src/workbench/TitleBar.test.tsx`
- `src/workbench/mainToolbar.ts`
- `src/workbench/mainToolbar.test.ts`
- `src/workbench/activate.ts`
- `src/ui/ToolbarGroup.tsx`
- `src/ui/ToolbarGroup.module.css`
- `src/features/vcs/BranchWidget.tsx`
- `src/features/vcs/activeRepository.ts`
- `e2e/mainToolbarLayout.spec.ts`
- `e2e/toolbarHover.spec.ts`
- `e2e/compactMode.spec.ts`

New files:
- `src/workbench/PlaceItem.tsx`
- `src/workbench/PlaceItem.module.css`
- `src/workbench/PlaceItem.test.tsx`
- `e2e/workPlace.spec.ts`

Nobody else writes in these.

## Not yours, and limits

- Run's group is 37's, Build's 39's: you place them.
- Without a factory the bar is as today, pixel by pixel.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **RunBoard**: `all/all-RunBoard.png` · `wide/RunBoard-1100.png` · `wide/RunBoard-900.png`
- **RunTask**: `all/all-RunTask.png` · `wide/RunTask-1100.png` · `wide/RunTask-900.png`
- **RunTaskLight**: `all/all-RunTaskLight.png` · `wide/RunTaskLight-1100.png` · `wide/RunTaskLight-900.png`
- **RunPlaces**: `all/all-RunPlaces.png` · `wide/RunPlaces-1100.png` · `wide/RunPlaces-900.png`
- **RunNarrow**: `wide/RunNarrow-1100.png` · `wide/RunNarrow-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/run.mjs (bar, place menu, narrow rules)
- logic/run.js:31-60, 188-282
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Order at the right: today's device choosers, `+N`, place, Build, Run, Search, gear; a toolbar with the name "Build and run" around the four.
- [ ] Place button 28 px: folder icon, `CRT-733` in mono 12, chevron; on the project itself only icon and chevron; kept: pin icon. Tooltips "Build and run in CRT-733 Refuse orders after closing, as the tab" / "…, kept".
- [ ] Menu 372 px, rows 26: "Follow the Tab" checked, with "now CRT-733" at the right; "Keep one place": project, tasks with a worktree, the pull request; at the right "2 errors" red / "building" / "1 running" (from `usePlaceState(root)`); tooltip with folder and branch.
- [ ] Entry in Customize Main Toolbar; saved layouts of the previous version keep working and get the new entries at their default place.
- [ ] Branch: the branch of the shown place; the menu says "In orders.worktrees/CRT-733" on top, and Update, Commit, Push and the rest work in that folder, or are off with the reason where they can't.
- [ ] "Sort and Commit…" in the branch menu when there is a factory (action of 35).
- [ ] Narrow, by the bar: the branch is cut first (at least 64 px), then below 860 the port and `+N` go and the name is at most 84, the branch at most 96 px; the four buttons stay down to 480.
- [ ] `src/ui/ToolbarGroup` gets the flat look needed; toolbars elsewhere do not change.

### Motion

- [ ] The words of place and branch change with a fade (140); widths do not animate.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `PlaceItem.test.tsx`: follow, keep, kept place gone, menu keyboard, no factory → nothing.
- [ ] `TitleBar.test.tsx`, `mainToolbar.test.ts` (:20-86 saved layouts).
- [ ] `e2e/workPlace.spec.ts`: scenes `RunBoard`, `RunTask`, `RunTaskLight`, `RunPlaces`, `RunNarrow`; 1440, 1000, 860, 480.
- [ ] `mainToolbarLayout.spec.ts` :86-155: the branch gives way first; no overlap at 400.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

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

### C22. Commit actions (34, 35)
```ts
// 34 task/commit/sheet.ts
export interface SheetRow { path: string; name: string; state: CommitFileState; group: "sorting" | "waits" | "commit" | "adding" | "left"; commit: string | null; left: LeftFile | null }
export function rowsOf(sheet: CommitSheet): SheetRow[];                 // in the order of the list; the diff toolbar uses the same order
export function sheetLine(sheet: CommitSheet | null | undefined): { text: string; open: string | null }[];   // 20 draws them in Details: "2 commits", "5 left out" / "1 to decide" / "1 file held back" / "Sorting 8 files" / "1 more being added"
// action ids (34): factory.changes.leaveOut, factory.changes.include, factory.changes.editMessage
// action id (35): vcs.sortAndCommit  "Sort and Commit…"
```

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

### C15. New tokens (14)
```ts
--border-content   /* lines of cards, tables and panels in the factory: dark #33353b, light #dddfe4, high contrast #55585f */
--dur-move: 280ms; --dur-read: 440ms; --dur-trace: 600ms; --ease-leave: cubic-bezier(.4, 0, 1, 1);
```
- In every CSS file you own under `src/features/factory/`, replace `var(--border)` by `var(--border-content)`. Names such as `var(--border-strong)` stay. Hover and focus edges are `--border-strong`.
- Canvas names → tokens: `--line` `--border-content`, `--edge` `--border-strong`, `--edge-pop` `--border-popup`, `--sec` `--fg-secondary`, `--muted` `--fg-muted`, `--faint` `--fg-faint`, `--strong` `--fg-strong`, `--ok` `--success`, `--bad` `--danger`, `--warn` `--warning`, `--elev` `--bg-elev`, `--track` `--bg-progress-track`, `--code-bg` `--code-wash`, `--row-hover` `--bg-hover`, `--sel` `--bg-selected`, accent-soft `color-mix(in srgb, var(--accent) 16%, transparent)`.

### C16. New icons and faces (15)
```ts
<Icon name="hourglass" /> "expand" "gauge" "idea" (outline bulb) "pulse" "done-small" "failed-small" (10 px marks) "role-committer"
// src/ui/RoleFace.tsx — moved from features/factory/shared/RoleFace.tsx, which re-exports it
export function RoleFace(p: { role: Role | "person"; size?: number; title?: string }): JSX.Element;
```
- `hourglass` = somebody or something is waited for. `clock` = a time. Do not mix them.
- Check the exact component and names in `src/ui/icons.tsx` (how other icons are used there wins over this sketch).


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
- `scratch/impl3/text/36.en.json` and `36.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/36.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/36.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/36-title-bar.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/run.md

##### Every board: the bar itself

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

##### RunPlaces (4)

| Element | State | Delta |
|---|---|---|
| Menu 372px, rows 26, radius 10 | missing | Use `Menu`/`Popup` from `src/ui`; `MenuItem` has `checked`, no right-hand coloured state and no second (mono) column |
| "Follow the Tab" ✓ … "now CRT-733"; rule; "Keep one place"; `orders`; tasks with a worktree; the PR under review last | missing | Sort: stage descending, then number descending. Data: `factory.cards`, `details[].workspace`, `members[].worktree` through `worktreesOf` |
| Right side: "2 errors" red / "building" / "1 running" / nothing | missing | Runs per place: derivable once F4 is fixed; build per place: no data |
| Row tooltip "orders.worktrees/CRT-733, on fix/CRT-733-…" | missing | `TaskWorkspace.path/branch` have it |
| `details` holds only tasks that were opened | trap | `useFactory.details` is filled by `loadTask`; `TaskCard` has no worktree path. `members[]` covers only tasks someone is on. A task in Review with nobody on it is missing from the list until loaded |
| Focus on the checked row; arrows; Esc returns to the button | — | `Menu` does this already |

##### RunNarrow (5)

| Element | State | Delta |
|---|---|---|
| 1000px: everything fits | partial | Depends on the real project and branch names; `workbench/toolbarLabelWidth.ts` already shares the room |
| Branch is cut **first** | trap | Today the opposite is asserted: long labels shrink before a short branch (`mainToolbarLayout.spec.ts:86`) |
| ≤860px: no slot, no `+N`, no gap, name max 84, branch max 96, place menu right-aligned | partial | Today ≤900px hides the slot (`RunControl.module.css:156`); ≤560 and ≤480 rules in `TitleBar.module.css:329,361`, `ToolbarGroup.module.css:55`. The place and Build groups need rules for ≤480 too (400px is asserted without overlap) |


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


