# Package 33: setup-plan

Show the found work as cards on the board before anything starts: whose each one is, where it came from, how to correct it, and a Lead beside it that answers and changes the plan.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- none

New files:
- `src/features/factory/setup/plan/PlanBoard.tsx`
- `src/features/factory/setup/plan/foundCard.ts`
- `src/features/factory/setup/plan/foundCard.test.ts`
- `src/features/factory/setup/plan/CardPopover.tsx`
- `src/features/factory/setup/plan/FactPopover.tsx`
- `src/features/factory/setup/plan/PlanLead.tsx`
- `src/features/factory/setup/plan/planMenus.ts`
- `src/features/factory/setup/plan/plan.module.css`
- `src/features/factory/setup/plan/plan.test.tsx`
- `e2e/factory-setup-plan.spec.ts`

Nobody else writes in these.

## Not yours, and limits

- No second card component: `foundCard.ts` makes a `TaskCard` for `board/Lane.tsx` and `Card.tsx` (30). What those can't show, ask for in your report; 30 draws `own` and dashed cards already.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **SetupReading**: `all/all-SetupReading.png` · `wide/SetupReading-1100.png` · `wide/SetupReading-900.png`
- **SetupReady**: `all/all-SetupReady.png` · `wide/SetupReady-1100.png` · `wide/SetupReady-900.png`
- **SetupReadyLight**: `all/all-SetupReadyLight.png` · `wide/SetupReadyLight-1100.png` · `wide/SetupReadyLight-900.png`
- **SetupCard**: `all/all-SetupCard.png` · `wide/SetupCard-1100.png` · `wide/SetupCard-900.png`
- **SetupTool**: `all/all-SetupTool.png` · `wide/SetupTool-1100.png` · `wide/SetupTool-900.png`
- **SetupFailing**: `all/all-SetupFailing.png` · `wide/SetupFailing-1100.png` · `wide/SetupFailing-900.png`
- **SetupNothing**: `all/all-SetupNothing.png` · `wide/SetupNothing-1100.png` · `wide/SetupNothing-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/setup.js:15-103, 138-201, 275-301
- src/setup.mjs (cards, popovers)
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] `foundCard(found) → TaskCard`: negative numbers as ids (stable by `found.id`), `own` or `mirror` or `review` by whose and kind, line = `reason` or "Your branch, 6 commits, the last one 9 days ago" / "You and Claude on Friday, 3 files not committed" / "Your pull request, 2 comments to answer" / "Noor Bakr asks for your review"; checks ring 0/3 with "3 checks are drafted"; tags First, Second, Third.
- [ ] `PlanBoard`: the lanes with team cards solid and first, others dashed; no + and no dragging; ghosts while reading (2 per column, none in Testing); Done strip with its count when known.
- [ ] Hand to Team on own cards → "Table deposits is in the plan. Your branch stays as it is." + Undo; with uncommitted files the sentence names them. Leave It Alone on team cards.
- [ ] Menu: Show Where It Came From ↵, Hand to Team / Leave It Alone, Do First, Same as Another Card…, Take Off the Board ("… is off the board. Nothing else changed." + Undo).
- [ ] Every correction works while it still reads; quick clicks are queued, none is lost; a target that is gone says so.
- [ ] Popover 392 px (`Popup`), beside the card (4 px) or under the fact, inside the window; title 600, sentence, rows with icon, words, meta, × "Not part of this"; buttons Hand to Team / Leave It Alone / Review, Take Off the Board. Focus inside, Esc, focus back.
- [ ] Facts: Build and Tests with a command field, Try It (Enter), result rows; missing tool: the reason, the command (empty when unknown), Install runs it in a terminal, Not Now; failing tests: names and reasons (or counts and the end of the log), Try Again, Leave Them; Run: configurations, Edit Configurations…; Only you: paths with ×, Add; Follows: files with line counts, skills, Add a File…; Tickets: counts, Read Again, Add a Folder or File…, or Connect Jira… / GitHub… / Azure DevOps…; Left alone: folders with uncommitted files, old branches.
- [ ] `PlanLead` in the Agents window: "Lead", "only reads until you start", the lines of `setup.talk` with links to cards, the question with its answers and a free answer, box "Ask about the plan, or change it" (`setupAsk`), `Dots`; without an agent the box says why.
- [ ] A number or a key in a line opens its card's popover.

### Motion

- [ ] Cards arrive as `row`; a card that changes hands moves inside its column (`card`); popovers `pop`; lines of the Lead are read in.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `foundCard.test.ts`: every kind, no number, no date.
- [ ] `plan.test.tsx`: corrections in a row while reading, undo, popovers with the keyboard, focus back on the card, the question.
- [ ] `e2e/factory-setup-plan.spec.ts`: scenes `SetupReading`, `SetupReady`, `SetupCard`, `SetupTool`, `SetupFailing`, `SetupNothing`; both themes; 1000 px.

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
- `scratch/impl3/text/33.en.json` and `33.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/33.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/33.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/33-setup-plan.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/setup.md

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

##### 6. SetupCard and the fact popovers

| Element | State | Where, and the difference |
|---|---|---|
| Popover 392 px, radius 10, title 600, right of the card +4 px, clamped | missing | build on `src/ui/Popup.tsx` (anchor, focus, Esc). Check its radius and border tokens instead of literals |
| Rows of evidence with icon, meta and × "Not part of this" | missing | closest: evidence side of `Findings.tsx` (sources, commits, files). Reuse its row texts |
| × removes a source from a card | partial | `Propose{kind:Split}` (`Findings.tsx` "split into pieces") moves it to another card; there is no "not part of this" that lets the Lead sort it |
| Buttons Hand to Team / Leave It Alone / Review, Take Off the Board | missing | |
| Build / Tests popover: command input, "Try It", result rows | missing | `checks::suite`, `checks::run`, `counts` are there (section C) |
| Run popover: configurations, "Edit Configurations…" | missing | `commands.runConfigs()`; action `run.editConfigs` (`src/features/run/index.ts:807`) |
| Only you: paths with ×, input, Add | partial | `Delegation.protected` and `always_ask`; editor in `F/manage/EditDialog.tsx`, `Delegation.tsx` |
| Follows: CLAUDE.md with line count, docs, skills, Add a File… | missing | documents are read as plain docs; `.agents`/`.claude` are excluded; no line count |
| Tickets: counts, Read Again, Add a Folder or File…, connect a tracker | partial | sources list in `Reading.tsx`, `AddSource`, `refreshSources` (running only) |
| Left alone: folders with uncommitted files, old branches | partial | `Setup.untouched: CleanupLine[]` (`Review.tsx` shows it). "3 branches older than 60 days" missing |
| Focus stays inside; Esc closes and goes back to the card or fact | done by `Popup` | verify return to the exact card button |


##### 11. SetupTool

| Element | State | Where, and the difference |
|---|---|---|
| Build: amber ".NET 9 is missing"; Tests "can't run yet" | missing | `ide_sdk::dotnet::status(root)` gives sdks, `--version` fit and `global.json`. Only .NET has this; other tools are seen as exit 126/127 (`checks::could_not_run`) |
| Popover with the command that installs it, Install / Not Now | reuse | `InstallDialog` and `commandIn` (`MissingRunner.tsx:106-125`), run by `terminal.runLines`. No code knows `dotnet-install --channel 9.0` |
| Start stays possible | done | nothing blocks on checks |

##### 12. SetupFailing

| Element | State | Where, and the difference |
|---|---|---|
| Tests: amber "2 of 311 fail" | missing | `checks::counts()` gives passed and total |
| Rows with test name and reason | missing | no parser names the failing tests, only counts. Coverage/flow parsers do not help |
| First card "Repair 2 failing tests" | missing | a found card without evidence of its own; needs a new origin |
| "no task is blamed for them" | done | `landing.rs` `known_suite` / `worse` compare with main before (section C) |
| "Try Again" / "Leave Them" | missing | |

##### 13. SetupNothing

| Element | State | Where, and the difference |
|---|---|---|
| "One question left", no Start until it is answered | missing | `plan_of` fills the goal from the first open card; an empty goal blocks (`blockers`) |
| Amber question card "What should come first?" with two answers | partial | `SetupQuestion{question, options, answer, note}` exists, shown in `Review.tsx` as a choice, always with an answer |
| Free text "Say what should come first" makes card #1 | missing | no edit adds a card (`SetupEdit` has none) |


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

Read `factory/reports/06-setup-review.md` first (row ids, how each edit is undone, the host sentences).
- [ ] Show a card's place by its position among the team's cards, not by `order` (which starts at 0 when there is a repair card).
- [ ] A commit that only seems to belong to a card is shown on that card and can be taken off (it is no longer a blocking question): give it the row and the "take off" control the evidence rows already have, with undo.
- [ ] An existing project cannot start until the team has at least one card: the Start button is disabled with the host's reason as its tooltip and a visible line, never a silent failure.
