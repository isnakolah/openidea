# Package 30: board

Name every card by its Jira key, let the board's counters shorten instead of wrapping, and show the start page or the plan where the board would be while there is no factory.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/board/Board.tsx`
- `src/features/factory/board/Board.test.tsx`
- `src/features/factory/board/board.module.css`
- `src/features/factory/board/Card.tsx`
- `src/features/factory/board/card.module.css`
- `src/features/factory/board/Lane.tsx`
- `src/features/factory/board/Tools.tsx`
- `src/features/factory/board/Sync.tsx`
- `src/features/factory/board/menu.ts`
- `src/features/factory/board/menu.test.ts`
- `src/features/factory/board/model.ts`
- `src/features/factory/board/model.test.ts`
- `src/features/factory/board/SetAside.tsx`
- `src/features/factory/board/waits.ts`
- `src/features/factory/board/waits.test.ts`
- `src/features/factory/board/Quit.tsx`
- `src/features/factory/board/quit.module.css`
- `src/features/factory/board/Resume.tsx`
- `src/features/factory/board/resume.module.css`
- `src/features/factory/board/Update.tsx`
- `src/features/factory/board/updates.ts`
- `src/features/factory/board/Notes.tsx`
- `src/features/factory/board/leaving.ts`
- `src/features/factory/board/leaving.test.ts`
- `src/features/factory/board/Restart.tsx`
- `src/features/factory/board/TurnedOff.tsx`
- `src/features/factory/board/TurnedOff.test.tsx`
- `src/features/factory/board/Inspecting.tsx`
- `src/features/factory/board/kept.ts`
- `src/features/factory/shared/NeedsBadge.tsx`
- `src/features/factory/shared/NeedsBadge.module.css`
- `src/features/factory/shared/NeedsBadge.test.tsx`
- `src/features/factory/shared/NeedsYou.tsx`
- `src/features/factory/shared/NeedsYou.module.css`
- `e2e/factory-board.spec.ts`
- `src/features/factory/shared/WhenQuitting.tsx`
- `src/features/factory/shared/quitChoice.ts`

New files:
- none

Nobody else writes in these.

## Not yours, and limits

- The view row is 24's, the plan before the start 33's, the start page 32's. In `Board.tsx` only render `<SetupPage />` in the branch without a factory and `<StartedStrip />` above the lanes.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **FactoryBoard**: `all/all-FactoryBoard.png` · `wide/FactoryBoard-1100.png` · `wide/FactoryBoard-900.png`
- **CommitAsk**: `commit/CommitAsk.png` · `commit/CommitAsk-1100.png` · `commit/CommitAsk-900.png`
- **MotionBoard**: `motion/page-board-1.png` · `motion/page-board-2.png` · `all/all-MotionBoard.png`
- **MotionHand**: `motion/page-hand.png` · `all/all-MotionHand.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/board.mjs
- logic/board.js
- src/css.mjs (`.vbar`, `.card`)
- logic/commit.js:143-149 (the card's line)
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Card: `nameOf(card)` instead of `#n`, no second key chip; tooltip "CRT-733 in Jira, linked automatically" / "A task of the team, not in Jira" / "A Jira issue the team does not have". A card with `own` looks like a card that is only yours (dashed), named by branch, "Conversation" or "PR 8790", with "Hand to Team".
- [ ] Priority, pull request and branch marks: tooltips of the canvas ("Pull request 8768 in Azure DevOps: open, waits for review. Worktree CRT-733"); no "Raised from…".
- [ ] Comments mark is a button that opens the activity on Comments.
- [ ] A card of yours without an update shows the age of its last change.
- [ ] Committer on a card: its face while it sorts, "Sorting 8 changed files"; an either-way question: "1 needs you" in the soft colour (it blocks nothing) in card and popover; the popover has the three answers.
- [ ] Menu: Open ↵, answers, Ask the Lead About CRT-733 with its shortcut, Open Pull Request, Open CRT-733 in Jira (not "Open CRT-733"), Do First, Move Up, Move Down, Links…, Copy Name, Set Aside, and today's rest.
- [ ] Counters below 660 px: only the number, words in `aria-label`; sync words go below 760, the icon stays; no second line except for the open search field.
- [ ] Sync menu with counts ("Jira: 5 tickets, read 1 min ago"); not reachable: "Jira does not answer. Cards show what was read 12 minutes ago." and the reason after it; Read Now → "Read. Nothing new." when so.
- [ ] Column at least 240 px only while the board fits, else 180; Testing empty: "Work comes here when a Builder hands it over."
- [ ] Search and type-ahead find by key and by `#n`. Notices: "CRT-733 is set aside." + Undo, "CRT-820 is handed to the team." without Undo.
- [ ] Waiting list, held cards, Quit, Resume, Notes, Set aside: names through `nameOf`/`taskName`; `waits.ts refOf` goes.
- [ ] Focus ring offset −1 px. `--border-content`.

### Motion

- [ ] The lanes are one `MotionGroup` (`when` = snapshot revision): cards named `card:<id>` in `list` = lane travel (280) over everything, neighbours make room, new ones arrive with the tint, the line's words and counts change with `CountText`. Off while a card is dragged, while the Lead window opens or closes, on first show, and above 60 cards on the screen.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `Board.test.tsx`, `menu.test.ts`, `model.test.ts`, `waits.test.ts`, `NeedsBadge.test.tsx`: names, counters, card of a branch.
- [ ] `e2e/factory-board.spec.ts`: scenes `FactoryBoard`, `CommitAsk`, `MotionBoard`, `MotionHand`, and the older ones; at 900 with the Lead open the counters are numbers and nothing wraps; no `#CRT` anywhere on the page.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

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

### C2. The Committer: sheet, rules, moves
```ts
export type CommitState = "sorting" | "ready" | "asks" | "heldBack";
export type CommitFileState = "added" | "modified" | "deleted" | "renamed";
export type LeftReason = "made" | "generated" | "notPartOfTask" | "yours" | "secret" | "eitherWay" | "tooLarge" | "onlySpaces";
export type LeftDecision = "included" | "leftOut" | "discarded" | "moved";
export type SecretKind = "fileName" | "privateKey" | "token" | "password" | "looksRandom";
export type SecretFound = { line: number; masked: string; kind: SecretKind; print: string };
export type SheetFile = { path: string; from: string | null; state: CommitFileState; added: number; removed: number };
export type LeftFile = { file: SheetFile; reason: LeftReason; why: string; by: string | null; secrets: SecretFound[]; decision: LeftDecision | null; canDiscard: boolean; movedTo: number | null };
export type SheetCommit = { commit: string; subject: string; body: string | null; files: SheetFile[]; pushed: boolean };
export type CommitSheet = { state: CommitState; candidate: string | null; commits: SheetCommit[]; left: LeftFile[]; sorting: SheetFile[]; adding: string[]; decision: string | null; note: string | null; undo: string | null; pushed: boolean; atMs: number };
export type CommitGroup = "concern" | "handOver";
export type CommitMessageStyle = "history" | "conventional" | "subjectAndReason";
export type CommitLastLine = "nothing" | "signedOff" | "coAuthored";
export type CommitRules = { never: string[]; largerThanKb: number; group: CommitGroup; message: CommitMessageStyle; lastLine: CommitLastLine };
export type OwnFiles = "inHistory" | "keptOut";
export type PlannedCommit = { id: string; subject: string; body: string | null; files: SheetFile[] };
export type OwnCommitPlan = { id: string; branch: string; head: string; commits: PlannedCommit[]; left: LeftFile[]; note: string | null };
export type OwnCommitDone = { branch: string; commits: string[]; note: string | null };
// TaskDetail gains (optional, absent from an older host): sheet?: CommitSheet | null
// Delegation gains (optional, absent from an older host): commit?: CommitRules; ownFiles?: OwnFiles
act({ type: "commitInclude", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitLeaveOut", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitDiscard", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitMoveToTask", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitMessage", task: number, commit: string, message: string })   // Option fields may be null
act({ type: "commitNotSecret", task: number, path: string, prints: string[] })   // Option fields may be null
act({ type: "commitUndo", task: number, undo: string })   // Option fields may be null
commands.factorySheetDiff(task: number, commit: string | null): string
commands.factoryCommitPlan(paths: string[], request: RequestId): OwnCommitPlan
commands.factoryCommitCreate(plan: OwnCommitPlan, request: RequestId): OwnCommitDone
commands.factoryCommitUndo(commits: string[]): null
```
- `Default` of `CommitRules` = the presets on the canvas: never `.openidea/**`, `.env*`, `*.pem`, `*.key`, `test-results/**`, `tmp/**`; 1024 KB; Concern; History; Nothing. `Default` of `OwnFiles` = `InHistory` (what an old record meant); a NEW setup writes `KeptOut`.
- `SecretFound.masked` never holds more than the first 4 characters and dots. `print` is a blake3 hash (hex) of the value: "Not a Secret" remembers the print, never the value. No other field, log line, error, prompt or diff may hold the value.
- `sheet.decision` is the id of the open decision that belongs to the sheet (a normal `Decision` of kind `choice`, id prefix `commit-`). Its options, in this order. EitherWay: `leaveOut` "Leave It Out" (recommended), `include` "Include It", `move` "Move to Its Own Task". Secret: `moveKey` "Move It to .env.local" (recommended), `notSecret` "Not a Secret". An EitherWay question blocks nothing (`blocks` empty, the file stays out, the candidate goes on to the Tester). A Secret question holds back only when the file is needed (state `HeldBack`).
- `undo` names the last move that can be taken back; `CommitUndo` answers it. After the first push there is no undo and no message change: `pushed` is true and the page hides both.
- `factory_sheet_diff`: unified diff of one commit of the sheet, or with `commit: null` of every file left out, being added or being sorted, against the base. Always masked. Files over the size limit and binary files have a header and no body.
- `CommitMoveToTask` answers a receipt whose `made` is the number of the new card (as text). Its title is the file's reason in words ("Reformat OrderMapper.cs"), its one check "The change is in, and nothing else changes", and it starts from a patch kept in the factory's data folder.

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
- `scratch/impl3/text/30.en.json` and `30.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/30.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/30.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/30-board.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/shared.md

#### B. Names: the Jira key everywhere

##### B1. The one helper

`ticketOf(card)` in `F/shared/ticketSummary.ts:5` already answers "mirror key, linked ticket, or a Jira `external.label`". Build on it; do not write a second rule. New file `F/shared/names.ts` (every place that shows a name is in the factory feature; other features receive finished strings through contributions, so no platform service is needed):

```ts
type Named = Pick<TaskCard, "id" | "ticket" | "external" | "mirror" | "review">;
type Known = Pick<FactorySnapshot, "cards" | "setAside">;

/** "PR 8768", "CRT-733" or "#53". */
export function nameOf(card: Named): string;            // review → tx`PR ${n}`; ticketOf(card) ?? `#${id}`
/** For code that has only the number. Unknown → `#id`. */
export function taskName(id: number, factory?: Known | null): string;   // default: useFactory.getState().factory
export function useTaskName(id: number): string;
/** "CRT-733 Refuse orders after closing". */
export function taskTitle(card: Named & Pick<TaskCard, "title">): string;
/** Plain text for tooltips, aria-labels, notices: `#53` of a known task becomes its name. */
export function withNames(text: string, factory?: Known | null): string;
```

`withNames` leaves alone: unknown numbers, `` `code` ``, `#42/message-a1` (`shared/mentions.ts:17 linkTo`), Markdown headings, other trackers' `#1044`.

##### B2. How prose is resolved

The record and the agents keep `#N`. The page resolves it when it draws. Nothing is rewritten in the store.

| Prose goes through | Change |
|---|---|
| `F/shared/ui.tsx:202` `TaskRef({ id, title })` draws `#{id}` | draw `useTaskName(id)`. Looks only in `cards` today (`:203`); add `setAside`. Fixes `Links` (`:255`), `LinkedText`, `MessageText.tsx:188`, `design/Thread.tsx:29` at once |
| `F/shared/ui.tsx:257` `Links.known` | also `setAside`; also turn ticket keys into links (today only `MessageText` does, `TicketKey` `:85-104`) |
| `F/shared/MessageText.tsx:85` `TicketKey` runs `factory.ticket.open` | canvas `rich()`: opens the task when the team has one for that key, else the ticket. Use `taskOfTicket` |
| `F/shared/MessageText.tsx:68` "a message on #{task}" | name |
| `F/shared/message-blocks.ts:169` `plainOf` writes `#${s.text}` (copy as text, `oneLine`) | `taskName` |
| Host sentences: `shared/hostSentences.ts`, `hostWords.ts` `worded()` | Keep `#{id}` in the rules and their 30 catalog keys: they match the English record. Run `withNames(worded(text))` after. Never inside `worded`, which caches by text |
| `F/shared/decide.ts:56` regex `^Allow for #(\d+) Only$` | keep the regex; build the label with the name |

Plain-text users of host sentences that need `withNames` after `worded`/`inOneVoice`: `board/Card.tsx:395` and the card's line, `board/notify.ts:97-98`, `board/waits.ts:63-64,94`, `shared/NeedsBadge.tsx:99,181`, `board/sessions.ts:24`, `place/rows.ts:92`, `place/talk.ts:59`, `place/AllLive.tsx:41-42`, `board/SetAside.tsx:53`, `board/Resume.tsx`, `shared/Message.tsx:355` and others there, `manage/LimitsPopup.tsx:79-80`, `task/TicketPage.tsx:557`, `board/menu.ts:68`, `board/Board.tsx` held line. `CodeText` (`ui.tsx:225`) can do it for its callers.

##### B3. Every place that builds a name in TypeScript

"Card" = the card is at hand; "id" = use `taskName(id)`. Text keys change from `#{task}` / `#{id}` / `#{n}` to `{task}` and must be renamed in all 10 files of `platform/locales/text/`.

**Status bar, tabs, rows, palette**

| Where | Now | Key | Data |
|---|---|---|---|
| `task/activate.ts:62` tab title | `` `#${task} ${title}` `` | - | card. Result "CRT-733 Refuse orders after closing"; the mirror branch (`:60`) and the PR branch (`:61`) fold into `taskTitle` |
| `task/TaskHeader.tsx:113` | `#{card.id}` in `.id` | - | card, see B5 |
| `task/TaskHeader.tsx:103` | "Back to #{id}" | 9615 | card |
| `place/rows.ts:92,106,116,126` | `#id title` | - | card |
| `place/source.tsx:84` / `:151` | "Can't open #{task}" / `#id title` | text key | id / card |
| `place/AllLive.tsx:36` | `#id title` | - | card |
| `board/sessions.ts:50` agent row title | `#id title` | - | card |
| `board/browserModel.ts:196` run name `#52 dev` | `` `#${task} ${config.name}` `` | - | id. The id of the run is separate (`OF_TASK…`), so the name is free to change |
| `setup/activate.ts:47` tab "Runner for #{n}" | tx | 8370 | id |
| `manage/activate.ts:89` Search Everywhere | `#task taskTitle` | - | id |
| `manage/search.ts:110` | words starting `#` are not marked | - | also skip keys? leave |
| `board/Status.tsx:33` crumbs | folder of the worktree | - | done: the folder is the ticket's (`review.rs:38 names`), else `factory-{id}`. Canvas shows `task-53`; not worth a change |

**Board**

| Where | Now | Data |
|---|---|---|
| `board/Card.tsx:216-229` | ref + a second ticket chip | card; see D |
| `board/Card.tsx:230` | external chip unless `#id` | card; hide when `nameOf` already is that label |
| `board/Board.tsx:314` drag title / `:325` "#{id} is number {n} of {m} in Planned" | card / id |
| `board/menu.ts:94` "Ask the Lead About #{id}" (229 group), `:101` Copy Name, `:180` set aside (9619) | card |
| `board/SetAside.tsx:51` | card |
| `board/waits.ts:28` `refOf` (PR or `#id`) | card; delete, use `nameOf` |
| `board/Dock.tsx:124` `#${blocks[0]}` | id |
| `board/Quit.tsx:95`, `board/Notes.tsx:87` "#{id} is held: it could not go on safely." | id |
| `board/Update.tsx:46` `names()` | id |
| `board/Inspecting.tsx:95,98` | another tool's board: `external.label` rules; keep |
| `board/Team.tsx:218,297` "Open #{task}", `:277`, `:454` "What happened on #{task}" (10871) | id |
| `board/Plan.tsx:68,122,252,345` (inside `LinkedText`, solved by `TaskRef`), `:364`, `:393` "Move #{id} Up", `:400` "Move #{id} Down", `:406` "Edit #{id}", `:521` "#{id} changed while you were writing. …" | card |
| `board/BrowserView.tsx:61,66,367,457,467,529` ("Start the Result of #52", "worktree of #52") | id |
| `board/Standup.tsx:391,405,424,558`; `board/standupView.ts:186` "After {list}", `:269`, `:315` "What is still open on {task}?", `:378` copied text | id; the standup item carries its own ticket |
| `board/model.ts:112` search text, `:245` type-ahead | keep `#id` findable AND add the name; type-ahead also by key |
| `board/notify.ts:97` | id |

`standupView.ts:378` copies `- #52 [CRT-733](url) **…**`. With the name it would read "CRT-733 [CRT-733]": drop the first when there is a link.

**Lead window**

| Where | Now | Data |
|---|---|---|
| `place/context.ts:64` | mirror key or `#id`; **ignores `card.ticket`** | card |
| `place/context.ts:70-73` "Changes/Checks/Flows/Usage of #{id}" (1623, 1711, 9411, 9410) | id. The label is also sent to the Lead (`TalkAbout.label`); it still gets "task #52" from `about.task` (`prompts.rs:445`) |
| `place/Conversation.tsx:100` `message.text.includes("#52")` | must also look for the name, else the reference is written twice |
| `place/Conversation.tsx:113` "Your note is on #{task}, for the {role}" (10942), `:194` "Ask the Lead about #{task}, or any task" | id |
| `shared/Message.tsx:276,355,393,549,948` ("through the Lead, from #52", "links it to #{task}" 9990) | id / card |
| `shared/needs.ts:61` "Open it in #{task}" (13086), `:142` "Blocks #{task} until you answer" | id |

**Task pages, design, Health, limits, setup**

| Where | Now |
|---|---|
| `task/menu.ts:119` "Ask the Lead About #{task}", `:182` Copy Name | card |
| `task/doing.ts:21`, `task/open.ts:65,145`, `task/flowActions.ts:82`, `task/checksActions.ts:92`, `task/usageActions.ts:49`, `task/TaskPage.tsx:211` | id, notices (A4) |
| `task/banner.tsx:25` "These are the files of #{id}." (12919) | id |
| `task/LinksPage.tsx:49,96,125,225,278,286,289` ("what #{id} builds on", "what came out of #{id}" 11000) | card / id |
| `task/TicketPage.tsx:293` "Pull request comments are in #{id}" (13093), `:555` "The team works on it as #{id}" (13102), `:566` "Open #{id}", `:652` "checked by #{id}" (1107), `:654` (1108) | see trap 2 |
| `task/CoveragePane.tsx:265` | id |
| `place/WorktreeBar.tsx:50,61,62` ("Back to #{task}", "the worktree of #{task}…" 12400-12401) | id |
| `design/WorkDesign.tsx:107,245,246,323`, `design/HistoryView.tsx:29` (`includes("#id")`, as above), `design/SideList.tsx:183` | id |
| `design/WorkStage.tsx:279` "From #{task} and {ticket}" / "From #{task}" | one sentence "From {task}", else "From CRT-733 and CRT-733" |
| `manage/limits.ts:383-394` queue sentences (11636, 12011-12017, 13140) | id; "CRT-733 Title and the tests of CRT-741" |
| `manage/LimitsPopup.tsx:361`, `manage/Usage.tsx:138,177` (22), `manage/Versions.tsx:35` (10925) `:135`, `manage/Health.tsx:176`, `manage/healthWords.ts:158`, `manage/Memory.tsx:50,101,203,280`, `manage/Edits.tsx:101,210` (979) `:223,247` (10945), `manage/Sources.tsx:130,152,162` ("Drop #{id} Instead") | id / card |
| `setup/MissingRunner.tsx:218` | card |

`shared/mentions.ts` (INLINE, `linkTo`), `task/ticketModel.ts:44`, `design/frameDocument.ts:18` are not names: leave.

##### B4. Sentences built in Rust

No change needed for display: they stay `#N` and the page resolves them. They reach the page through messages, decisions, holds, `card.line`, changes, Health, limits, memory, retro and as `IdeError` (through `refused`, so `refused` must call `withNames`).

Builders: `ide-factory`: `briefing.rs:33,186,206`; `health.rs:461,697`; `limits.rs:643-650,842,1360,1371`; `memory.rs:208-252`; `retro.rs:625,825,851`; `standup.rs:596,651,707`; `usage.rs:230-300`; `design.rs:92,497,517`; `policy.rs:129,131,575,601,613`; `engine/{access:36,47; comments:159-487; decide:438-601,963; goal:236-434; learn:103; mirror:169-199; on_word:84-297; orders:86; review:212-358; reviewing:135; standup:33-216; start:137; talk:291,370,960}`; `engine/work.rs` (about 60 sites, 17-3207). `ide-host/factory`: `landing.rs:69-138`, `resources.rs:779-881,1226`, `versions.rs:229,422-552`, `reviewing.rs:229,261`, `runner.rs:1160-1326`, `mod.rs:319`, `coverage.rs:41`, `comments.rs:73`.

Written outside the app, where the page cannot help (decide):
- merge commit `{title} (#{task})`, `landing.rs:103`
- pull request text "Built and tested by the {title} software factory (task #{id}…)", `engine/review.rs:282`
- commit trailer `Factory-Task: #{task} by {member}`, `tools.rs:1163`: machine-read, keep
- agent session title `#{task} {title}`, `runner.rs:1296`: shown in the agent list

##### B5. Task header and card

- **Header** (canvas `src/task.mjs:14-17`): `[status chip] [ticket icon 14 info + key, mono 12, link] [h1 13/600]`. Tooltip "A Jira issue, linked automatically. Opens CRT-733 in Jira". Without a key: plain mono 12 muted `#53`. `hasKey` is always false: no second key. Today: plain `#52`. The `ticket` icon exists with the identical path. Click: canvas opens the browser; the app has `factory.ticket.open` (own ticket page) and "Open {key} in Jira" in the menu. Follow the canvas: `openExternalUrl(ticket.url)`, disabled without a url.
- **Card**: the key replaces `#n`, the chip goes. The ref is plain text, not a link. Tooltip: "CRT-733 in Jira, linked automatically" / "A task of the team, not in Jira" / "A Jira issue the team does not have".
- The title after the key is the task's own title on the canvas, not the Jira summary (ROUND2.md leaves this open).

---


##### D1. View bar

| Canvas | App | State | Difference |
|---|---|---|---|
| Views Board, Standup, Design, Browser, Factory | `board/WorkBar.tsx:86-111`; last view is "Health" (`workViews.ts:17`) | partial | The canvas calls it "Factory". Rename the title only, keep the id `health` |
| Design: amber dot, tooltip "One design waits for your choice" | `design/activate.ts:69` `dot: waiting` | done | |
| Factory: count chip, min-width 16, h16, radius 4, tint 22%, 11px | a 6px info dot (`manage/activate.ts:139`, `work.module.css:64`) | missing | Work views only know `dot?: (factory) => string \| null` and `tone` (`workViews.ts:28-31`). Add `count?: (factory) => number`. Data: `factory.healthWaiting` |
| - | "More Pages" ⋯ and overflow of the tabs (`:99-122, 141-158`) | done | Not on the canvas; keep: Plan, All Live and Team are reached only here |
| ≤760px of the bar: sync label goes, icon stays | `@container work (max-width: 820px)` (`work.module.css:151`) | partial | Threshold only |
| ≤660px: counters show the number, `aria-label` has the words | never shorten; ≤640px the tools wrap to a second line (`:162-176`) | missing | `Tools.tsx:132-145` `only(...)`: add `<span class=long>` and `<span class=short>`, always set `aria-label={text}`. Then drop the wrap, or keep it for the open search field |
| "1 needs you" / "{n} need you", "1 update" / "{n} updates", both tooltips | same (`Tools.tsx:176-187`) | done | |
| Search 180px, Search Cards ⌘F, Filter Cards | `:149-213` | done | |
| Filter menu: All Cards, Being Worked On, From Jira, Mine in Jira, Show Done | those plus Needs a Look, Only Updates, Size, Priority, Clear Filter (`:35-91`) | done | More than the canvas; keep |

##### D2. Sync

| Canvas | App `board/Sync.tsx` | State |
|---|---|---|
| "Reading Jira", "Jira not reachable", "1 min ago" | same, and "just now" under a minute (`:20-29`) | done |
| Tooltip "Jira and Azure DevOps are read every minute. A card that changed gets a blue line until you open it." | "When Jira and Azure DevOps were last read" (`:30`) | partial, text |
| Not reachable: "Jira does not answer. Cards show what was read 12 minutes ago." | the raw `problem` (`:30`) | partial: sentence first, `problem` after it; time from `outside.lastMs` |
| Menu "Jira: 5 tickets, read 1 min ago", "Azure DevOps: 4 pull requests, read 1 min ago" | "{title}, read at {time}" (`:32-35`) | partial: no counts. Count on the page: cards with `ticketOf(card)`; cards with `pullRequest`, `review` or `mirror.pullRequests` |
| Read Now, Mark Everything as Seen | same | done |
| Notice "Read. Nothing new." after Read Now | none | missing (A4) |

##### D3. Columns

| Canvas | App | State |
|---|---|---|
| min-width 240 | `--lane-min: 180px`, 240 only with Done open (`board.module.css:92, 101`) | partial: 240 makes the board scroll sideways earlier with the Lead window open (4 × 240 + 40) |
| Head 34px, count, "in the Lead's order", + "New Task", "Collapse Done" | `:124`, `Board.tsx:411-458` | done (also "held", "nothing new starts") |
| "Nothing planned. Ask the Lead for something. It turns your sentence into cards with checks." | `Board.tsx:437` | done |
| "No card matches." + Show All Cards | `:422-429`, also "Only finished cards match." + Show Done | done |
| "Set aside 2", archive icon 14 | `SetAside.tsx:26-27` | done |
| Done rail 40px, chevron, count, blue dot, vertical "Done" | `board.module.css:211-245`, `DoneRail` | done; the dot's words differ: app "Something was finished since you last looked", as `aria-description` only (`Lane.tsx:222`); canvas tooltip "A pull request was merged, and its card moved to Done by itself". Keep the app's words, they are true for every finish |
| Column line | `--border` | C |

##### D4. Card (`board/Card.tsx`, `card.module.css`)

| Canvas | App | State |
|---|---|---|
| First row: name only, tooltip | `:216-229` name + link chip | partial (B5) |
| Priority tooltip "High priority in Jira. Raised from Medium 6 min ago by Noor Bakr" | "High priority" (`:241-251`) | partial. "in Jira" when the card has a ticket. "Raised from…" needs the backend |
| Pull request tooltip "Pull request 8768 in Azure DevOps: open, waits for review. Worktree CRT-733" | `pullRequestLine(pr, tx)` (`:256`) | partial: today "PR 8768 · 1 approval · 2 open comments · {checks}" (`shared/pullRequest.ts:6-17`). Say the state in words and name the worktree |
| Branch mark "In worktree X. No pull request yet" | "Built on {branch}, in its own worktree" / "Built in its own worktree" (`:206-210`) | partial, text |
| Pull request number is a mark, not a control | button that opens the browser (`:309-329`) | keep today's |
| Comments: a BUTTON that opens the comments; "2 comments to answer" amber, "2 comments", "2 in Jira" | `<span role="img">`, "1 open comment" / "{n} open comments" / "{n} comments in Jira" (`:283-293`) | partial: make it a button, `tabIndex={-1}` like its neighbours. Amber follows `asks` today, not "comments to answer" |
| Border line, hover edge | `--border`, hover `--border-strong` (`card.module.css:9, 16`) | C |
| Mirror dashed edge | `:31-32` | done |
| Focus outline offset -1 | `1px` (`:46`) | partial |
| Needs-you badge: bell 12 | `NeedsBadge variant="card"`, `Card.tsx:134-138` | done |
| Update line blue with age; "Merged, moved here by itself" | `:367-383` | done |
| Mirror foot: age of the last change when there is no update line | none | missing; `mirror.updated` (ISO) is there |
| "Following", "Hand to Team", role face, check ring | `:389`, `:149-159`, `:172`, `:408` | done |

##### D5. Card menu (`board/menu.ts:87-175`)

| Canvas | App | State |
|---|---|---|
| Open ↵; answers + "Answer on Its Page" | `:63-79, 88-92` | done |
| "Ask the Lead About {ref}" ⌘L | no shortcut shown (`:93-98`) | partial: show the binding of `factory.message` (⌘L, `keymaps/intellij-macos.ts:562`; `bindingsFor`) |
| Open Pull Request; Open {key} in Jira | "Open Pull Request", "Open {ticket}" (own page), "Open in Jira" (`:108-120`) | partial: with the key as the name, "Open CRT-733" reads like "Open". Offer "Open {key} in Jira" only |
| Do First, Move Up ⌥↑, Move Down ⌥↓; Links to Other Tasks…; Copy Name; Set Aside | there, plus Priority and Size | done |
| Menu pulled inside the window | `ui/Popup.tsx:251-265` flip + shift + max-height | done |

##### D6. Ask popover (`shared/NeedsBadge.tsx:180-260`)

| Canvas | App | State |
|---|---|---|
| w300, padding 8 10 10 12 | `NeedsBadge.module.css:52-57` | done |
| Bell 14, name as link, title, "waits 4 min", ✕ | `:193-203` | done; name via `TaskRef` |
| Question 600, why, first answer primary | `:210-245` | done; also "The Lead suggests:", "The question changed…", offline note: keep |
| Focus back to the card | `focusCard(card, anchor)` `:169` | done |


### From inventory/setup.md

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



## Addendum from the orchestrator (binding): motion test hooks

`e2e/motion.spec.ts` (package 14, on disk) relies on cards marked `[data-card]` inside lanes marked `[data-lane]`. Keep or add exactly these attributes. Read `factory/reports/14-motion-tokens.md` for how to use the motion parts.
