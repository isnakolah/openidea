# Package 32: setup-page

Turn a project into a factory from one command: a start page with one button, the reading shown on the Work tab, a plan with one Start, and a way back. No steps, no own tab.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/setup/Findings.tsx`
- `src/features/factory/setup/HostChoice.tsx`
- `src/features/factory/setup/MissingRunner.tsx`
- `src/features/factory/setup/NewFactory.tsx`
- `src/features/factory/setup/Reading.tsx`
- `src/features/factory/setup/Review.tsx`
- `src/features/factory/setup/SetupStatus.tsx`
- `src/features/factory/setup/SetupTab.tsx`
- `src/features/factory/setup/WelcomeFactories.tsx`
- `src/features/factory/setup/activate.ts`
- `src/features/factory/setup/newProject.ts`
- `src/features/factory/setup/parts.tsx`
- `src/features/factory/setup/setup.module.css`
- `src/features/factory/setup/setup.test.tsx`
- `src/features/factory/setup/store.ts`
- `src/features/factory/setup/tabFollows.test.ts`
- `src/features/factory/setup/tabFollows.ts`
- `src/features/factory/board/activate.ts`
- `src/features/factory/board/tabs.ts`
- `src/features/factory/board/tabs.test.ts`
- `src/features/factory/manage/settingsPages.tsx`
- `src/features/github/share/shareProject.tsx`

New files:
- `src/features/factory/setup/page/SetupPage.tsx`
- `src/features/factory/setup/page/StartPage.tsx`
- `src/features/factory/setup/page/SetupHead.tsx`
- `src/features/factory/setup/page/Facts.tsx`
- `src/features/factory/setup/page/facts.ts`
- `src/features/factory/setup/page/StartedStrip.tsx`
- `src/features/factory/setup/page/UndoStart.tsx`
- `src/features/factory/setup/page/page.module.css`
- `src/features/factory/setup/page/page.test.tsx`
- `src/features/factory/setup/page/names.ts`
- `e2e/factory-setup.spec.ts`
- `src/ui/FilePickDialog.tsx`
- `src/ui/FilePickDialog.module.css`

Nobody else writes in these.

## Not yours, and limits

- Cards, popovers and the Lead's panel are 33's.
- Do not restyle Search Everywhere or Settings.
- `New Factory Project…` (an idea, no project yet) keeps today's review; `NewFactory.tsx`, `Review.tsx` and what they need stay for it.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **SetupFind**: `all/all-SetupFind.png`
- **SetupSettings**: `all/all-SetupSettings.png`
- **SetupStart**: `all/all-SetupStart.png` · `wide/SetupStart-1100.png` · `wide/SetupStart-900.png`
- **SetupReading**: `all/all-SetupReading.png` · `wide/SetupReading-1100.png` · `wide/SetupReading-900.png`
- **SetupReady**: `all/all-SetupReady.png` · `wide/SetupReady-1100.png` · `wide/SetupReady-900.png`
- **SetupReadyLight**: `all/all-SetupReadyLight.png` · `wide/SetupReadyLight-1100.png` · `wide/SetupReadyLight-900.png`
- **SetupStarted**: `all/all-SetupStarted.png` · `wide/SetupStarted-1100.png` · `wide/SetupStarted-900.png`
- **SetupUndoLight**: `all/all-SetupUndoLight.png` · `wide/SetupUndoLight-1100.png` · `wide/SetupUndoLight-900.png`
- **SetupNoGit**: `all/all-SetupNoGit.png` · `wide/SetupNoGit-1100.png` · `wide/SetupNoGit-900.png`
- **SetupRemote**: `all/all-SetupRemote.png` · `wide/SetupRemote-1100.png` · `wide/SetupRemote-900.png`
- **SetupNothing**: `all/all-SetupNothing.png` · `wide/SetupNothing-1100.png` · `wide/SetupNothing-900.png`
- **SetupNarrow**: `wide/SetupNarrow-1100.png` · `wide/SetupNarrow-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/setup.mjs
- logic/setup.js:4-14, 104-137, 202-274, 302-348
- src/css.mjs (`.su`)
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] `factory.setup.enable` is called "Make orders a Factory" (`retitleAction` on every project and language change), icon `board-columns`, description "A team of agents works on this project"; it opens Work on the start page and starts nothing. Off with the reason when a factory runs or the project belongs to another tool; with a kept, turned-off factory Work shows Turn On instead. Start Over still leads to reading.
- [ ] Without a factory there is no Work tab until then; a Work tab stays open while setup is open, also after a restart, and goes with Not Now.
- [ ] Settings › Software Factory: project row "Not a factory", Make It a Factory (closes Settings, opens the page), the two sentences of the canvas with the shortcut from the keymap; the four other pages point to it.
- [ ] Start page: column 440 px; h1; text; primary "Make It a Factory ⌘↵" (has the focus), Not Now; list from `SetupLook`: "C# and TypeScript, 5 branches with open work", "Jira and Azure DevOps, signed in", "Claude Code is installed". Not in Git: "Create a Repository and Continue", "The first commit takes 214 files, without bin, obj and .env.", Choose Files… (list with boxes; move the file list with boxes and the message field of `shareProject.tsx:100-205` to `src/ui/FilePickDialog.tsx`, imported by its path, and let `shareProject.tsx` use it). Agent missing: "Install Claude Code and Continue" (`agentCliInstall`, progress, NodeRequired in words), Another Agent…; over SSH: "On shop-server over SSH", "The team lives there and goes on while this computer sleeps."
- [ ] Reading header 40 px: dot, "Reading orders", progress words, Stop ("What was read is kept"), 2 px line `role="progressbar"`. Stopped: Go On, … Failure: the reason and Try Again.
- [ ] Facts: 9 cells in 3 groups, rows 26, name 82, shimmer while unknown, amber when something is wrong, `aria-label` "Build: dotnet build, not tried yet"; arrows between cells, Down from the last to the first card; click opens 33's popover, or the menus Finished work (Pull Request to main, off with "Pull requests are opened in Azure DevOps only" elsewhere; Merge Into main When Every Check Passes; Ask Me Each Time; branch name as it is) and Limits (3 presets, the current one, Set Each Limit…).
- [ ] Ready: "Ready to start", "Nothing is changed yet. Starting adds one folder, .openidea/factory."; Start on 3 Tasks ⌘↵; without a team card "Hand a card to the team to start."; one question: "One question left" and no Start. … Read Again, Show the Files It Adds…, Forget What Was Found (asks).
- [ ] Started: the same tab is the board; strip 34 px "Started just now. Your files and branches are as they were.", What Was Found (facts, read-only), Undo the Start…, Dismiss; until the first finished task.
- [ ] Undo dialog 440 px: "Undo the start?", Removed / Stays from `StartUndo`, files that stay named, Cancel has the focus; afterwards back at the plan, "The factory is gone. orders is as it was." Not possible: the entry is off with the reason.
- [ ] Status bar: "Reading orders", "Plan ready, not started", click opens Work.
- [ ] Narrow: facts in fewer columns (`auto-fit`), "Ask the Lead" when its window is closed, buttons never cut.
- [ ] Quipu projects and a factory on another host: today's sentences on the start page.

### Motion

- [ ] Facts and cards arrive one by one as they are found: a fact fades (140), a card as `row`; the header's words with `CountText`; the page fades between start, reading and plan. The progress line moves by transform.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `page/page.test.tsx`: every phase, Not Now, ⌘↵, focus, Stop and Go On, one question, menus, off entries.
- [ ] `setup.test.tsx`, `tabs.test.ts` :55, :101, `tabFollows.test.ts`: the new life of the tab; the review of New Factory Project keeps its tests.
- [ ] `e2e/factory-setup.spec.ts`: scenes `SetupFind`, `SetupSettings`, `SetupStart`, `SetupReading`, `SetupReady`, `SetupReadyLight`, `SetupStarted`, `SetupUndoLight`, `SetupNoGit`, `SetupRemote`, `SetupNothing`, `SetupNarrow`; the whole way with the keyboard alone; 1440, 1000, 900.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

### C9. The project before its start
```ts
export type FoundWhose = "team" | "you" | "other";
export type OwnWorkKind = "branch" | "conversation" | "pullRequest";
export type OwnWork = { kind: OwnWorkKind; label: string; branch: string | null; commit: string | null; commits: number; uncommitted: number; lastMs: number | null; session: string | null; agent: string | null; pullRequest: number | null; url: string | null; threads: number; author: string | null; asksReview: boolean };
export type FoundEvidence = { id: string; kind: EvidenceKind; text: string; meta: string | null; url: string | null };
export type EvidenceKind = "ticket" | "branch" | "commit" | "pullRequest" | "conversation" | "document" | "file" | "comment";
export type TryState = "notTried" | "trying" | "passed" | "failed" | "canNotRun";
export type TriedCommand = { command: string | null; from: string | null; state: TryState; ms: number | null; passed: number | null; total: number | null; failing: FailingTest[]; missing: MissingTool | null; note: string | null };
export type FailingTest = { name: string; why: string | null };
export type MissingTool = { name: string; said: string; install: string | null };
export type FollowedFile = { path: string; lines: number | null; items: number | null; skill: boolean };
export type LeftFolder = { path: string; uncommitted: number; here: boolean };
export type TicketCounts = { tracker: string; mine: number; others: number; pullRequests: number; read: number; total: number | null };
export type GitState = "ready" | "noRepository" | "noCommit";
export type SetupFacts = { build: TriedCommand; tests: TriedCommand; runs: string[]; follows: FollowedFile[]; tickets: TicketCounts[]; left: LeftFolder[]; oldBranches: number; git: GitState; commitsRead: number };
export type SetupLine = { id: string; who: string; text: string; atMs: number; options: string[]; question: string | null; answered: boolean; pending: boolean };
export type SetupLook = { stacks: string[]; branches: number; trackers: string[]; trackersSignedIn: boolean; agent: string | null; agentInstalled: boolean; agentInstall: string | null; git: GitState; firstCommitFiles: number; leftOut: string[]; host: string | null; canOpenPullRequests: boolean; kept: boolean };
export type FirstCommitFile = { path: string; folder: boolean; wanted: boolean; why: string | null };
export type StartUndoKind = "folder" | "copies" | "messages" | "record";
export type StartUndo = { possible: boolean; whyNot: string | null; removes: StartUndoLine[]; stays: StartUndoLine[]; keptFiles: string[] };
export type StartUndoLine = { kind: StartUndoKind; text: string; meta: string | null };
// FoundTask gains (optional, absent from an older host): whose?: FoundWhose; column?: TaskState; reason?: string | null; order?: number | null; work?: OwnWork | null; key?: string | null; status?: string | null; assignee?: string | null; drafted?: string[]; evidence?: FoundEvidence[]; number?: number | null
// Setup gains (optional, absent from an older host): facts?: SetupFacts | null; talk?: SetupLine[]; stopped?: boolean; acceptedMs?: number | null; progress?: string | null; share?: number | null
// TaskCard gains (optional, absent from an older host): own?: OwnWork | null
// FactorySnapshot gains (optional, absent from an older host): startedMs?: number | null; startCanBeUndone?: boolean
SetupEdit gains: { type: "whose"; task: string; whose: FoundWhose }
SetupEdit gains: { type: "first"; task: string }
SetupEdit gains: { type: "same"; task: string; other: string }
SetupEdit gains: { type: "notPart"; task: string; evidence: string }
SetupEdit gains: { type: "add"; title: string }
SetupEdit gains: { type: "command"; which: SetupCommand; line: string }
SetupEdit gains: { type: "follow"; path: string; on: boolean }
SetupEdit gains: { type: "answerQuestion"; line: string; text: string }
export type SetupCommand = "build" | "tests";
commands.factorySetupLook(): SetupLook
commands.factorySetupForget(): null
commands.factorySetupTry(which: SetupCommand[]): null
commands.factorySetupAsk(text: string): null
commands.factorySetupFirstCommit(): FirstCommitFile[]
commands.factorySetupRepository(files: string[], message: string): null
commands.factoryUndoStartPreview(): StartUndo
commands.factoryUndoStart(): null
```
- Found cards are drawn by one adapter in the page (`setup/plan/foundCard.ts`). `number` is the number the card gets at the start; before that only a team card without a ticket shows it ("#58").
- `SetupEdit`s that name their target (`whose`, `first`, `same`, `notPart`, `editTask`, `accept`, `command`, `follow`) are accepted at ANY revision while the target exists. Only `factory_activate(revision)` is strict.
- After the start `factory_setup` still answers the review, read-only, with `acceptedMs` set ("What Was Found"). A page must therefore test `acceptedMs == null` for "setup is open".
- `factory_setup_try` and `factory_setup_ask` answer at once; results arrive through `FactoryChanged` and `Setup`.
- `own` on a card = work of the person that is not a Jira ticket; such a card has no `mirror`. `handToTeam { task }` works for it too and starts the task from `own.commit` on a new branch; the person's branch is never moved.
- `Setup.share` 0…1 for the progress line; `progress` = the sentence beside it in English host words ("Jira tickets, 14 of 31"), translated by the page like other host sentences.
- Undo the Start: `possible` until the first finished task, push, pull request or comment; `whyNot` says which.

### C21. Seams of setup (32, 33)
```ts
// 32 setup/store.ts (kept: loadSetup, startSetup, editSetup, cancelReading, acceptSetup; new:)
export function lookAtProject(): Promise<SetupLook | null>;
export function undoStart(): Promise<boolean>;
export const useSetup: … & { look: SetupLook | null; open: { fact: FactId } | { card: string } | null; foundShown: boolean };
export type FactId = "build" | "tests" | "run" | "finish" | "only" | "limits" | "follow" | "tickets" | "left";
export function setupPhase(s: { setup: Setup | null | undefined }): "start" | "reading" | "stopped" | "question" | "ready" | "started";
// 32 setup/page/SetupPage.tsx
export function SetupPage(): JSX.Element;              // 30 renders it in the board's place while there is no factory (Board.tsx, null branch)
export function StartedStrip(): JSX.Element | null;    // 30 renders it above the lanes
// 33 setup/plan/*
export function PlanBoard(p: { setup: Setup }): JSX.Element;
export function CardPopover(p: { setup: Setup; card: string; anchor: HTMLElement; onClose(): void }): JSX.Element;
export function FactPopover(p: { setup: Setup; fact: FactId; anchor: HTMLElement; onClose(): void }): JSX.Element;
export function PlanLead(p: { setup: Setup }): JSX.Element;   // 31 renders it in the Agents window while there is no factory
```

### C18. Sections of the Factory view (24)
```ts
// src/features/factory/manage/state.ts
export const SECTIONS = ["health", "limits", "team", "access", "edits", "versions", "skills", "sources"] as const;
export type SectionId = (typeof SECTIONS)[number];
/** Any older name: "usage" → "limits", "retro" → "health" (part "retro"), unknown → "health". */
export function sectionOf(data: unknown): SectionId;
export type SectionPart = "days" | "retro" | "suggestions" | "edit" | "workspace" | null;
export function openSection(section: SectionId, part?: SectionPart, of?: string | number | null): Promise<void>;   // opens Work › Factory there
export const useSection: UseBoundStore<StoreApi<{ section: SectionId; part: SectionPart; of: string | number | null; editing: "limits" | "team" | null }>>;
export function editNow(what: "limits" | "team"): void;      // opens the section with its fields open; before a start it opens the old dialog
export function leaveEdit(): void;
// src/features/factory/manage/FactoryView.tsx: registerSection
export function registerSection(id: SectionId, view: { render: () => ReactNode; count?: (f: FactorySnapshot) => { n: number; tone: "info" | "warning" } | null; tip?: (f: FactorySnapshot) => string }): void;
// src/features/factory/manage/parts.tsx
export function PageHead(p: { title: string; fact?: ReactNode; children?: ReactNode }): JSX.Element;   // h1 13/600, fact, actions at the right, min-height 28
export function GridTable(p: { label: string; columns: string; head: ReactNode[]; children: ReactNode; className?: string }): JSX.Element;
```
- Each section package registers its section in its own module's `register…()` function, which 24's `manage/activate.ts` imports by these names: `registerHealth` from `./Health` (25), `registerLimits` from `./Usage` (27), `registerTeam` and `registerAccess` from `./TeamPage` and `./AccessPage` (28), `registerEdits`, `registerVersions`, `registerSkills`, `registerSources` from `./Edits`, `./Versions`, `./Skills`, `./Sources` (29).
- The view id stays `"health"` in stored state and in `openWorkView("health")`; only its title is "Factory". An editor tab of the old kind `factory.manage` restores and then forwards itself.
- Widths (container of the view): 700 or less → the section list is a 44 px rail with icons, tooltips and a 6 px dot instead of a count.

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

### C17. Notices (16)
```ts
notify({ level: "info" | "warning" | "error", title, body?, actions?: [{ label, run, undo?: boolean }], key?, tone?: "ok", sticky? })
```
- Tone: `ok` when `tone: "ok"` or an action has `undo: true`; else from the level. Info leaves after 8 s, with Undo after 12 s. A warning or an error stays until handled.
- One short sentence with a full stop as `title`: "CRT-733 is set aside." No body for a plain result. One action besides Undo at most: it is shown as text in the notice.
- So: use `warning` only for what the person has to act on. A mere hint is `info`.
- Only send Undo when it really puts everything back.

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
- `scratch/impl3/text/32.en.json` and `32.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/32.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/32.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/32-setup-page.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/setup.md

##### 1. SetupFind (Search Everywhere)

| Element | State | Where, and the difference |
|---|---|---|
| No Work tab in a project without a factory | done | `F/board/tabs.ts` `keepTabs()`; asserted by `tabs.test.ts:55` |
| No status-bar team item before it is begun | done | `F/board/Status.tsx` `FactoryActivity`; `F/setup/SetupStatus.tsx:14` returns null without a setup |
| Action "Make orders a Factory" | partial | `F/setup/activate.ts:65-79` id `factory.setup.enable`. Title is "Enable Software Factory…"; must carry the project's name. Use `retitleAction(id, title)` (`src/platform/actions.ts:151`) with `tx\`Make ${name} a Factory\`` on every project change and locale change |
| Its icon `board-columns` | partial | now `hot-reload` |
| Its note "A team of agents works on this project" beside the title | missing | `SearchEverywhere.tsx` case "action" (~1027) draws title, shortcut, category only. `description` shows only in the footer (`describe()` ~912). A note in the row changes every action's row: either add it for all or accept the footer |
| Right side "Software Factory" | done | category is drawn right |
| Query "factory" lists "New Factory Project…" | done | `activate.ts:55-64`; icon is `hot-reload`, design has plus |
| Order: "Make … a Factory" above "New Factory Project…" | unverified | `matchActions` (`everywhere/model.ts:399`) scores by title match; the design's order must be asserted in a test |
| Settings hit "Software Factory", right "Settings" | done | `settingsPages.tsx:91-98` id `factory` is searchable; `matchSettings` `model.ts:453` |
| Files hit `OrderFactory.cs` | done | existing |
| "Nothing found" | done (own wording of Search Everywhere) | keep the IDE's |
| Enter: Work tab opens on the start page, focus on the begin button | missing | the action now opens the `factory.setup` tab **and starts reading at once** (`activate.ts:75-79`). Must open `BOARD`, start nothing, and focus the button |
| Popup measures (640 wide, tabs 36, input 40, rows 28) | trap | the canvas draws a mock. The app's Search Everywhere is 44 px header, 600 px max height, filters, preview, footer. Do **not** restyle it |

##### 2. SetupSettings

| Element | State | Where, and the difference |
|---|---|---|
| Page "Software Factory" in Settings | done | `F/manage/settingsPages.tsx:91` |
| Row: folder icon, project name (600), "Not a factory", primary "Make It a Factory" (h28, px16) | missing | `page()` (`settingsPages.tsx:24-50`) shows `EmptyState` "This project has no factory" / "Open a project with a factory to change its settings." for `null` on all five pages |
| Text "A team of agents reads the project and shows you a plan on the Work tab. Nothing changes before you start." | missing | same place |
| Text "Also in Search Everywhere: press Shift twice and type factory." at the bottom | missing | same place; take the shortcut from the keymap, not a literal |
| Button closes Settings and opens Work on the start page | missing | close helper of the settings dialog: `useSettingsDialog` (`src/features/settings`); features may not import each other, so go through an action |
| The four other pages (Delegation, Limits, Sources, Skills) without a factory | not designed | keep `EmptyState`; its body should point to the first page |
| A factory that was turned off (kept record) | not designed | the page must not offer "Make It a Factory" then: `activate` refuses while a record is kept (`C/ide-factory/src/factory.rs` `activate_at`). Offer Turn On |
| Page list hidden at 620 px and less | trap | belongs to the Settings dialog, not to this area |

##### 3. SetupStart

| Element | State | Where, and the difference |
|---|---|---|
| Work tab without a factory, showing the start page | missing | `BoardEditor` (`F/board/Board.tsx:65-90`) `null` branch says "This project has no software factory." + "Set Up a Software Factory…". The page goes there |
| Tab stays open while there is no factory | missing | `closeAll()` / `keepTabs()` (`tabs.ts:51-78`) close it. A restored tab is also closed |
| Column 440 px, spacer `0 1 200px`, h1 13/600 "Make orders a factory" | missing | |
| Text "A team of agents reads the project and shows you a plan. Reading changes nothing, and nobody starts before you say so." | missing | now `SetupTab.tsx` has "Enable Factory" / "Read This Project" |
| Primary "Make It a Factory ⌘↵" (h28, px16) and ghost "Not Now" | missing | Mod+Enter exists only on the review step (`SetupTab.tsx`) |
| "Not Now" closes the tab and goes back to the file | missing | `factory.setup.later` is another thing: it closes the setup tab and notifies "The review is saved" |
| List "C# and TypeScript, 5 branches with open work" | missing | needs a fast look before reading (stack: `discovery/files.rs` `facts()`; branches: none). New command |
| List "Jira and Azure DevOps, signed in" | missing | only known today when a source is read (`SourceState::NotSignedIn`) |
| List "Claude Code, signed in" | missing | `AgentProvider.installed` exists; **signed in is not knowable** without starting the agent (section E) |
| No Lead panel | trap | `openFor` (`tabs.ts:48`) shows the Agents window when the window is 1100 px or wider; do not reuse it for the start page |

##### 4. SetupReading

| Element | State | Where, and the difference |
|---|---|---|
| Header 40 px: blue dot, "Reading orders", status line, "Stop" | missing | `Reading.tsx:173` has a page titled "Enable Factory" with a list of sources |
| Status texts per step ("Branches and worktrees", "Jira tickets, 14 of 31", "Finished work, 412 commits", …) | partial | `readingLine()` `Reading.tsx:38-44`: "Reading the history · {title}, {place}". Data is there: `Source.title/read/total` |
| "Building a copy of main", "Running the tests in the copy" | missing | nothing builds or tests during setup |
| Stop, tooltip "What was read is kept" | partial | `cancelReading()` `store.ts:121`; host keeps it (`discovery.rs`, test `stopping_keeps_what_was_read`). UI text differs: "You can cancel at any time. What was read is kept, and Enable Factory continues from there." |
| 2 px progress bar, `role=progressbar` | missing | derive from sources done and `read/total` |
| Facts grid, 3 groups of 3 rows (26 px, name 82 px, meta 12 px) | missing | nothing like it. Data per fact in section C |
| Shimmer while a fact is not known | missing | |
| `aria-label` "Build: dotnet build, not tried yet" | missing | |
| Arrow keys between facts; Down from the last row goes to the first card | missing | card keys: `MOVES` in `Board.tsx` |
| Cards arrive while it is read | partial | the host saves and tells after each source (`open.end` > `told()`), so `setup.found` **does grow**. The UI shows only the last 6 as "Found so far" (`Reading.tsx:193`) |
| Cards in their true columns | missing | `FoundTask` has no column |
| Ghosts: fill to 2 in each column, none in Testing | partial | `Lane` has `ghosts`; `GHOSTS` (`Board.tsx:92`) has Testing 2, Review 1. Ghost height 112 px is the same |
| No "+" in the column head, no Hand to Team while reading | missing | follows from own props: omit `headerAction`, `onHand` |
| Done strip without a count until commits are read, then 21 > 38 | partial | `DoneRail counted` exists (`Lane.tsx:189`); it takes `TaskCard[]` only for its length |
| Lead window: "Lead", "only reads until you start", text and typing line | missing | `LeadPanel`, `LeadTitle`, `factorySource.home/rows/owns` all return nothing without a factory (`place/source.tsx:130-147`) |
| Composer placeholder "Ask about the plan, or change it" | missing | `WorkTalk` needs a `FactorySnapshot` |
| Status bar "Reading orders" | partial | `SetupStatus.tsx`: other text, icon `hot-reload` |
| Stopped: "Stopped", "What was read is kept.", primary "Go On", "…" | partial | store has `stopped`; `goes_on` continues Waiting/Failed sources. `stopped` lives in memory only: after a restart it reads as not started |
| Pause button of the Lead: stops while reading, else toast "Nobody works yet, so there is nothing to pause." | missing | `LeadHeader` (`Lead.tsx:41`) returns null |

##### 5. SetupReady and SetupReadyLight

| Element | State | Where, and the difference |
|---|---|---|
| "Ready to start", "Nothing is changed yet. Starting adds one folder, .openidea/factory." | missing | `Review.tsx`. True today: `preview()` lists only files under `AGREEMENT` |
| Primary "Start on 3 Tasks ⌘↵", singular form | partial | `start()` `Review.tsx:362` + `acceptSetup()`; other text |
| "Hand a card to the team to start." when no team card | missing | `blockers()` `store.ts:155` has other rules (corrections, goal) |
| "…": Read Again | partial | `startSetup` again re-reads only commits, worktrees, docs, checks and notes, and only when older than 60 s (`discovery.rs:220`). Finished sessions, GitHub, Jira and Azure DevOps are **not** read again |
| "…": Show the Files It Adds… | done, move it | `FilesDialog` `Review.tsx:375` ("Files the factory will write"), not exported |
| "…": Forget What Was Found | missing | no command deletes `setup.json` |
| Team cards solid and first, tags First / Second / Third | missing | `CardTag` knows Next, Following and the size |
| Check ring "0/3", tip "3 checks are drafted" | partial | `CheckRing` in `Card.tsx`. The number exists (`FoundTask.checks`) but checks come only from ticket boxes; the design wants the Lead's drafted ones |
| One-line reason on each team card | missing | needs the understanding agent; `Understood` has names and merges, no reason and no order |
| Own and foreign cards dashed | partial | `.mirror` style (`card.module.css:30`) fits; shown for `mirror` or `review` only |
| Refs: branch name, "Conversation", "PR 8790" | partial | `Refs` (`Card.tsx:216`): Jira key and `PR n` done; branch name and conversation missing |
| Lines "Your branch, 6 commits, the last one 9 days ago", "You and Claude on Friday, 3 files not committed", "Your pull request, 2 comments to answer" | missing | data partly in `Evidence` (section C), never on `FoundTask` |
| Jira status line, tag "Following", "Noor Bakr asks for your review" + Review | done for a running board | `Ticket`, `CardTag`, `review` card; setup's evidence has no assignee and no review requests |
| "Hand to Team" on own cards; toast "<title> is in the plan. Your branch stays as it is." + Undo | partial | button exists for `mirror.kind==="assigned"`; `factory.ticket.handOver` needs a running factory |
| Card menu: Show Where It Came From ↵, Hand to Team / Leave It Alone, Do First, Same as Another Card…, Take Off the Board | partial | `F/board/menu.ts` has other entries. Setup's edits cover: Accept (off the board), Propose/Merge (same as), Attach. No order edit, no "whose" edit |
| Toast "<title> is off the board. Nothing else changed." + Undo | missing | `SetupEdit::Accept{accepted:false}` carries it |
| Lead's summary and "I would start with …" with links to cards | missing | `understand` gives what/users/now/risks as fields, never as a talk |
| Changing the plan by writing to the Lead | missing | needs a Lead before the start |
| "Finished work" menu (3 entries), "Limits" menu (3 presets, Set Each Limit…) | missing as menus | the values exist: `SetDelegation`, `SetLimits`; editing opens `factory.manage.edit` (`Review.tsx`) |
| Status bar "Plan ready, not started" | partial | "Factory not started · review saved" |
| Light theme | n/a | all colours are tokens; nothing special |


##### 7. SetupStarted

| Element | State | Where, and the difference |
|---|---|---|
| The same tab goes on as the running board | partial | now: setup tab closes, `factory.board.open` + `factory.lead.open` (`factory.setup.started`) |
| Strip 34 px "Started just now. Your files and branches are as they were." | partial | `Notes.tsx:48-63`: "{n} files were added in .openidea/factory/. Nothing else in the project changed.", until dismissed or restarted |
| "What Was Found ⌄" opens the facts again | missing | `setup.json` stays on disk, but `Open::setup()` (`H/discovery.rs:87`) hides an accepted review, so `factory_setup` returns `None` after the start |
| "Undo the Start…", Dismiss | missing | |
| Strip stays for the first day / until the first task is finished | missing | needs a kept flag; `started` is in memory only |
| Tag "Next" on the second card, "The Lead is writing its checks" | done | `CardTag`, `line` |
| Testing empty: "Work comes here when a Builder hands it over." | missing | no empty text for Testing (`Board.tsx:420-440`) |
| Lead: "You started the team.", placeholder "Message the Lead" | partial | `activated()` posts "Taken over from the project's history: …" on each task |
| Status "1 task" | done | `FactoryActivity` |
| View "Factory" in the bar | other area | the app says "Health" (`workViews.ts`) |

##### 8. SetupUndoLight

| Element | State | Where, and the difference |
|---|---|---|
| Dialog 440 px, "Undo the start?", rows Removed / Stays, Cancel has the focus | missing | `Dialog` primitive; `TurnOff.tsx` is the model for the code |
| Removes the folder, the team's copies and what it wrote | missing | see C.7 |
| Back at the plan, toast "The factory is gone. orders is as it was." | missing | needs `accepted_ms = None` on the kept review |

##### 9. SetupNoGit

| Element | State | Where, and the difference |
|---|---|---|
| Title bar "No Git Repository" | done | existing branch widget |
| "Create a Repository and Continue ⌘↵" | missing | reading already works without Git and says "The project is not in Git yet" (`discovery.rs`). Nothing creates one for an existing project |
| "Not in Git", "The first commit takes 214 files, without bin, obj and .env." | missing | count + ignore list: no generator of a `.gitignore` anywhere in `C/ide-vcs` |
| "Choose Files…" | reuse | `ConfirmDialog` in `src/features/github/share/shareProject.tsx:100-205` lists files with checkboxes and a message. It belongs to another feature: move it to a shared place or offer it as an action |
| Later: "The repository is made. Starting adds one folder, .openidea/factory." | missing | |

##### 10. SetupRemote

| Element | State | Where, and the difference |
|---|---|---|
| Crumbs "shop-server › orders" | partial | `FactoryCrumbs` (`Status.tsx`) shows the project only and needs a factory |
| "Install Claude Code and Continue" | missing here | the command exists: `agentCliInstall(provider, approvedCommand, request)`; runs on the project's host, so it works over SSH |
| "Another Agent…" | missing here | `AgentList.tsx` in the agents feature |
| "On shop-server over SSH", "The team lives there and goes on while this computer sleeps." | partial | texts in `HostChoice.tsx`; `HostChoice` itself is not in the design any more |


##### 13. SetupNothing

| Element | State | Where, and the difference |
|---|---|---|
| "One question left", no Start until it is answered | missing | `plan_of` fills the goal from the first open card; an empty goal blocks (`blockers`) |
| Amber question card "What should come first?" with two answers | partial | `SetupQuestion{question, options, answer, note}` exists, shown in `Review.tsx` as a choice, always with an answer |
| Free text "Say what should come first" makes card #1 | missing | no edit adds a card (`SetupEdit` has none) |

##### 14. SetupNarrow

| Element | State | Where, and the difference |
|---|---|---|
| Ghost button "Ask the Lead" when the Lead window is closed | missing | `toolWindowService().show(AGENTS_WINDOW, true)` |
| Grid folds to fewer columns | missing | CSS of the new grid, `auto-fit` |
| Board scrolls sideways, Done strip sticks | done | `board.module.css` `.lanes`, `.rail`. Column min is 180 px in the app, 240 px in the canvas: keep the app's |

---


##### TypeScript
```ts
// F/setup/store.ts
export type SetupStep = "read" | "check" | "review";
interface SetupState { setup: Setup|null|undefined; step: SetupStep; shown: string|null; busy: boolean;
  error: string|null; moved: boolean; stopped: boolean; before: Pick<Setup,"limits"|"team"|"delegation">|null }
loadSetup(): Promise<Setup|null>; startSetup(start: SetupStart): Promise<Setup|null>;
editSetup(edit: SetupEdit): Promise<boolean>; cancelReading(): Promise<void>; acceptSetup(): Promise<boolean>;
blockers(setup: Setup): string[]; planned(setup): FoundTask[]; delivered(setup): FoundTask[]; startSetupStore(): () => void
// F/client.ts
setupStart(start: SetupStart): Promise<Setup>; setup(): Promise<Setup|null>; setupEdit(revision: number, edit: SetupEdit): Promise<Setup>;
setupCancel(): Promise<void>; activate(revision: number): Promise<void>; hosts(): Promise<FactoryHost[]>;
turnOff(): Promise<void>; kept(): Promise<boolean>; turnOn(fresh: boolean): Promise<void>
// F/board/tabs.ts
export const BOARD = "factory.board"; openTab(kind: string, focus = true); openFor(hasOpened: Set<string>, project: string);
closeAll(): Promise<void>; keepTabs(): () => void
// F/board/Lane.tsx  (usable without a factory, as Coming() in Board.tsx does)
export interface LaneProps { project; lane: LaneModel; title; count: number|null; note?; empty?; ghosts?; now; selected: number|null;
  tabbable: number|null; stale; unsized; still; holders: ReadonlyMap<number,Holder|null>; asks; stuck; arrived; headerAction?; footer?;
  onOpen; onSelect; onMenu; onGrab?; onHand?; onDrop? }
export function DoneRail({ cards, title, counted, onOpen, onBack })
// src/platform/actions.ts:151
export function retitleAction(id: string, title: string | undefined)
// agents, install on the project's host
agentCliInstall(provider: string, approvedCommand: string, request: RequestId): AgentCliInstallResult   // Installed | NodeRequired | Error{code}
agentLoginSpawn(id: string, cols: number, rows: number, onEvent: Channel<AgentLoginEvent>): TerminalInfo
```


#### E. Tests that will break or need new expectations

| Test | What it asserts |
|---|---|
| `F/board/tabs.test.ts:55` | no tab for a project without a factory (stays true until begun) |
| `F/board/tabs.test.ts:101` | the tab is taken away when the factory is gone: conflicts with Undo, which goes back to the plan in the same tab |
| `F/setup/tabFollows.test.ts:25,34,44,55` | the `factory.setup` tab follows to another window |
| `F/setup/setup.test.tsx:60` | an edit after a conflict is not repeated |
| `F/setup/setup.test.tsx:87` | accept waits for required answers |
| `F/setup/setup.test.tsx:98-104` | `setup` is `null` after the start: "What Was Found" needs it |
| `F/setup/setup.test.tsx:107` | `started` is null when an existing file changed |
| `F/setup/setup.test.tsx:205,215,233` | steps, the keyboard answer, `limitRows` |
| `F/board/TurnedOff.test.tsx:40` | Start Over runs `factory.setup.enable`: that action will no longer start reading |
| `F/board/Lead.test.tsx:63-77` | no Lead text and no status without a factory |
| `F/board/Board.test.tsx:294,305` | ghosts while Jira is read; first-day text |
| `F/board/Status.test.tsx:19-33` | counts (only if own cards count) |
| `e2e/factory.spec.ts:9,24-26` | scenes `Welcome NewFactory Enable Rebuild Activation HostChoice QuipuLinked` open without page errors |
| `e2e/factory-board.spec.ts:123` | first day and first reading of Jira |
| `C/ide-factory/src/setup/tests.rs:194` | an older revision is refused and changes nothing |
| `C/ide-factory/src/setup/tests.rs:432` | Azure DevOps suggests landing by pull request |
| `C/ide-factory/src/factory/tests.rs:141,153,396,578,611` | what `activate` takes over and refuses |
| `C/ide-factory/src/engine/tests/on_word.rs:352` | tasks begun before the start |
| `H/discovery/tests.rs:216,230,282,297` | stopping keeps; no Git says so; first commit of a new project; the person's files stay theirs |
| `C/ide-host/tests/integration/factory.rs:255-690` | the whole life through `activate` |
| `src/platform/locales/textCatalog.test.ts` | every new text in en and zh, none left over |

No test names "Enable Software Factory…" or "Set Up a Software Factory…". There is no e2e spec for setup beyond opening the scenes.

---


#### G. Traps

1. **Card ids.** `Lane`, `Card`, `data-card`, drag, selection and `useFactory.selected` use numbers; found cards have string ids (`branch:…`, `doc:…`) and there is no `#n` before the start. Map them to negative numbers in the UI, or number them in the host.
2. **`Card` takes a `TaskCard`** with about 35 fields. Build one adapter `found > TaskCard` instead of a second card component; the text must be ready for a card without a number (`Refs` writes `#${card.id}`).
3. **`factory.setup.enable` starts reading at once.** The design asks first on the start page. `TurnedOff` (Start Over) relies on the present behaviour.
4. **A kept record blocks the start.** With `factoryKept`, Work shows `TurnedOff`; Find, Settings and the start page must respect it.
5. **`factoryChanged` with revision 0** is used for setup and for the factory. `store.ts:180` reloads the setup only when one is open.
6. `SetupStart.host` is sent by `HostChoice` and never read by the host.
7. **`setup.json` is written whole** after every source and edit. With large histories and more frequent progress this gets slow; keep progress in memory.
8. The accepted review is refused for every later edit (`accepted_ms`), so "What Was Found" after the start is read-only, or its edits must go to the factory's own settings.
9. SetupNarrow is titled 1000 px, but the picture is 1440 px with the Lead closed. Check 1000 px by hand.
10. "nothing is changed before you start" stops being true once a copy of main is built: a worktree appears in `git worktree list`, and in no-Git projects a repository is made. Word it: "Your files are not changed."
11. The canvas says "Merge Into main"; the setting is the branch in `Delegation.branch`, which is not always `main`.
12. `New Factory Project` (a sentence, `idea`) uses the same `Setup`, store and `Review.tsx`. Removing the review step breaks it unless it gets the new page too. It is not in these artboards.
13. The Quipu case (`external: inspect`) skips all sources and can never start. The start page needs a text for it.
14. Tab restore: `BOARD` is `restorable` and `keepAlive`; after a restart in the middle of setup the tab must come back on the plan.



## Addendum from the orchestrator (binding): package 06 is written

Read `factory/reports/06-setup-review.md` first. The question "Should finished work land by itself?" no longer exists (the default answers it); branches and conversations with no ticket and no uncommitted files, untouched for 60 days, are left off the board: where the page counts what was found, count what the review returns, not what you expect.
- [ ] From package 24 (`factory/reports/24-factory-frame.md`): `settingsPages.tsx` calls `editInDialog`, otherwise Edit leaves Settings.
- [ ] From package 30 (board, on disk; `factory/reports/30-board.md`): export both `SetupPage` and `StartedStrip` from `src/features/factory/setup/page/SetupPage` under exactly those names; `board/Board.tsx` imports them (read how it uses them).
