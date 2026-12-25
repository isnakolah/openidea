# Package 38: run-chooser

Let the Run dropdown answer two questions: what runs, where and by whom, and what can start here; and let the console header say whose run it is, with Take Over and Hand Back.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/run/ConfigChooser.tsx`
- `src/features/run/ProcessRow.tsx`
- `src/features/run/chooserRunning.test.tsx`
- `src/features/run/chooserPinned.test.tsx`
- `src/features/run/RunView.tsx`
- `src/features/run/RunView.test.tsx`
- `src/features/run/Run.module.css`
- `e2e/runConfigChooser.spec.ts`

New files:
- `src/features/factory/task/placeItems.ts`
- `src/features/factory/task/placeItems.test.ts`
- `src/features/run/RunOwner.tsx`

Nobody else writes in these.

## Not yours, and limits

- Pinned, Recent and All Configurations stay, inside "Start in …".
- What today's row menu can do stays in the menu.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **RunOpen**: `all/all-RunOpen.png` · `wide/RunOpen-1100.png` · `wide/RunOpen-900.png`
- **RunOpenLight**: `all/all-RunOpenLight.png` · `wide/RunOpenLight-1100.png` · `wide/RunOpenLight-900.png`
- **RunTaken**: `all/all-RunTaken.png` · `wide/RunTaken-1100.png` · `wide/RunTaken-900.png`
- **RunWaits**: `all/all-RunWaits.png` · `wide/RunWaits-1100.png` · `wide/RunWaits-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/run.mjs (dropdown, console)
- logic/run.js:102-136, 188-282
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] 456 px, right edge with the group, at most `100vh - 80px`; search "Search configurations and runs"; "Nothing has this name".
- [ ] "Running" ("Running and waiting") with "Stop All of Yours" when more than one is yours. Rows 28 px: face, place (mono 12, 54 px), name (600 for the shown one), bug, note ("14 / 61" and failed count), time, Stop and ⋯ always there. Order: this place first, then newest, waiting last. Without a factory: no place column, today's order.
- [ ] Click = show it in the widget and its console; ⋯: Open in Browser, Show Console, Rerun, Debug, Take Over / Hand Back to the Tester, Go to CRT-733, Stop, and today's launch URL, profile, site data, Edit…, Pin.
- [ ] Waiting row: "Memory is at its limit, 4 of 4 GB", Limits, Start Now ("Go past the limit this once"), Do Not Start.
- [ ] "Start in CRT-733" / "Start in orders"; "Only in CRT-733": flows ("API flow, 6 steps") and "Acceptance checks, 3 criteria" from `placeItems`, which you register in `task/placeItems.ts` (18 calls `registerTaskPlaceItems()` in its `activate.ts`).
- [ ] Console header `RunOwner`: place, name, face, "Yours. The Tester started it 12 min ago", Take Over ("It becomes yours: no agent restarts or stops it") / Hand Back ("The Tester may restart and stop it again"); notice "It is yours now. The Tester leaves it alone." + Undo. The size of the window stays as the person has it.
- [ ] Keyboard: today's keys (arrows, Enter, →, Shift, 1–9, F4, Delete, Esc) and the footer hint.

### Motion

- [ ] Dropdown `pop`; a run that starts or ends arrives or leaves as `row`; bars and counts by `CountText`.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `chooserRunning.test.tsx`, `chooserPinned.test.tsx`, `RunView.test.tsx`: adapted; without a factory unchanged expectations.
- [ ] `placeItems.test.ts`.
- [ ] `e2e/runConfigChooser.spec.ts`: scenes `RunOpen`, `RunOpenLight`, `RunTaken`, `RunWaits`; by keyboard: take over, hand back, start now.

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

### C12. Names: the Jira key everywhere (frontend)
```ts
// src/features/factory/shared/names.ts (15)
type Named = Pick<TaskCard, "id" | "ticket" | "external" | "mirror" | "review" | "own">;
type Known = Pick<FactorySnapshot, "cards" | "setAside">;
/** "PR 8768", "CRT-733" or "#53". When a second card has the same key: "CRT-733 #57". */
export function nameOf(card: Named, factory?: Known | null): string;
/** For code that has only the number. Unknown → "#53". Default factory = the store's. */
export function taskName(id: number, factory?: Known | null): string;
export function useTaskName(id: number): string;
/** "CRT-733 Refuse orders after closing". */
export function taskTitle(card: Named & Pick<TaskCard, "title">, factory?: Known | null): string;
/** "#53" of a known task in a plain sentence becomes its name. For tooltips, aria-labels, notices. */
export function withNames(text: string, factory?: Known | null): string;
```
- The record and the agents keep `#N`; only what is drawn changes. Nothing is rewritten in the store. `shared/mentions.ts linkTo` (`#42/message-a1`) is data: leave it.
- `withNames` runs AFTER `worded()`/`inOneVoice()`, never inside (they cache by text). It leaves alone unknown numbers, `` `code` ``, `#42/message-a1`, headings, and other trackers' `#1044`.
- Text keys change from `#{task}` to `{task}`: put each old key and its new one in your `<pkg>.rename.json`.
- On the page of a ticket itself, do not write "The team works on it as CRT-733": say "The team works on it".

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
- `scratch/impl3/text/38.en.json` and `38.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/38.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/38.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/38-run-chooser.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/run.md

##### RunOpen, RunOpenLight (6, 7)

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


#### 9. Decisions for the owner

The designer's five, with what the code adds. `CLAUDE.md` asks for a maintainer's decision for changed default behaviour. The proposal is approved for building, but I found no recorded answer to these.

1. Run stays on your place when an agent starts something. Also when **you** start something elsewhere (gutter, test)? The design only speaks of agents; staying put there would leave Stop on another process than the one just started.
2. Your own starts wait at a limit, with Start Now. Agents' starts would be ahead of yours unless you go first.
3. Build Before Every Run as one switch. It would override per-configuration `beforeLaunch` / `buildPolicy`, which may be shared in `run.toml`.
4. Stop an agent's run without a question. Fine for routed runs; the others need the telling first.
5. The branch: already in the title bar (F10). The real questions are whether it may show the tab's worktree branch while Git actions work on the window's checkout, and whether the tinted Checkout group goes.
6. New: do Pinned, Recent and All Configurations stay in the dropdown? The design shows a flat list. I would keep them inside "Start in …".
7. New: which hammer rule for .NET, Cargo, Go and TypeScript, which `build_run` can build but which show no hammer today?


