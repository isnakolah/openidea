# Package 18: task-shell

Make one page of the task and its Jira ticket. It opens the same whether a link names the task or the ticket, says at the top what it is, and keeps every state (not started, followed, building, failed, done) in one layout.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/task/TaskPage.tsx`
- `src/features/factory/task/TaskHeader.tsx`
- `src/features/factory/task/TaskHeader.module.css`
- `src/features/factory/task/Overview.tsx`
- `src/features/factory/task/Overview.module.css`
- `src/features/factory/task/JiraText.tsx`
- `src/features/factory/task/JiraText.module.css`
- `src/features/factory/task/JiraText.test.tsx`
- `src/features/factory/task/TicketPage.tsx`
- `src/features/factory/task/TicketPage.module.css`
- `src/features/factory/task/TicketPage.test.tsx`
- `src/features/factory/task/ticket.ts`
- `src/features/factory/task/jira.ts`
- `src/features/factory/task/jira.test.ts`
- `src/features/factory/task/ticketModel.ts`
- `src/features/factory/task/ticketModel.test.ts`
- `src/features/factory/task/activate.ts`
- `src/features/factory/task/activate.test.ts`
- `src/features/factory/task/menu.ts`
- `src/features/factory/task/open.ts`
- `src/features/factory/task/open.test.ts`
- `src/features/factory/task/places.ts`
- `src/features/factory/task/places.test.ts`
- `src/features/factory/task/task.module.css`
- `src/features/factory/task/pages.test.tsx`
- `src/features/factory/task/Trouble.tsx`
- `src/features/factory/task/Trouble.module.css`
- `src/features/factory/task/banner.tsx`
- `src/features/factory/task/banner.test.tsx`
- `src/features/factory/task/taskViews.ts`
- `src/features/factory/task/taskViews.test.ts`
- `src/features/factory/task/TicketPullRequests.tsx`
- `e2e/factory-task.spec.ts`
- `e2e/factory-ticket.spec.ts`
- `src/features/factory/shared/StatusChip.tsx`
- `src/features/factory/shared/StatusChip.module.css`
- `src/features/factory/shared/StatusChip.test.tsx`

New files:
- `src/features/factory/task/TicketCard.tsx`
- `src/features/factory/task/TicketCard.module.css`
- `src/features/factory/task/TicketCard.test.tsx`
- `src/features/factory/task/pageOf.ts`
- `src/features/factory/task/pageOf.test.ts`

Nobody else writes in these.

## Not yours, and limits

- Overview text and criteria (19), Details (20), Activity (21), chat (23) are theirs: you place `<OverviewText>`, `<TicketCard>`, `<CheckList>`, `<Activity>`, `<Chat>`, `<Details>`.
- The Jira feature's own editor (`jira.ticket`) is another thing: leave it.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **Task**: `all/all-Task.png` · `wide/Task-1100.png` · `wide/Task-900.png`
- **TaskTicket**: `all/all-TaskTicket.png` · `wide/TaskTicket-1100.png` · `wide/TaskTicket-900.png`
- **TaskLight**: `all/all-TaskLight.png` · `wide/TaskLight-1100.png` · `wide/TaskLight-900.png`
- **TaskNarrow**: `narrow/TaskNarrow.png` · `wide/TaskNarrow-1100.png` · `wide/TaskNarrow-900.png`
- **TaskNarrowDetails**: `narrow/TaskNarrowDetails.png` · `wide/TaskNarrowDetails-1100.png` · `wide/TaskNarrowDetails-900.png`
- **TicketNew**: `all/all-TicketNew.png` · `wide/TicketNew-1100.png` · `wide/TicketNew-900.png`
- **TicketFollowed**: `all/all-TicketFollowed.png` · `wide/TicketFollowed-1100.png` · `wide/TicketFollowed-900.png`
- **TaskBuilding**: `all/all-TaskBuilding.png` · `wide/TaskBuilding-1100.png` · `wide/TaskBuilding-900.png`
- **TaskFailed**: `all/all-TaskFailed.png` · `wide/TaskFailed-1100.png` · `wide/TaskFailed-900.png`
- **TaskDone**: `all/all-TaskDone.png` · `wide/TaskDone-1100.png` · `wide/TaskDone-900.png`
- **MotionTicket**: `motion/page-ticket.png` · `all/all-MotionTicket.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/one.mjs (page, ticket card, narrow rules)
- src/task.mjs, src/ticket.mjs (headers)
- logic/one.js:154-402
- src/css.mjs (`.thead`, `.issue`, `.ovcol`)
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] `pageOf.ts`: `factory.ticket.open { key }` → the task the team has for it, else the followed or own card, else the ticket tab. A stored `factory.ticket:<KEY>` tab restores and replaces itself by the task's tab as soon as there is one. Never two tabs of one thing.
- [ ] Links to the ticket on its own page open Jira ("A Jira issue, linked automatically. Opens CRT-733 in Jira"), disabled without an address.
- [ ] Header 40 px: back (⌘[) · state chip · ticket icon + key as a link (mono 12), or `#53` plain · h1 13/600 with ellipsis and a minimum width of 120 px · views Changes, Checks, Flows, Usage with counts, pressed when open, tooltips "Open Changes" / "Back to the task" · worktree chip with its menu and the tooltip "This tab works in the task's worktree, …, on …. Files, changes, runs and the terminal you open here are the task's." · Details button (round i) · More.
- [ ] Header of a ticket without a task: chip with Jira's own status, summary, key after it, "read 1 min ago" / "as read at 14:40", Open in Jira, Details, More (Open in Jira, Copy Key, Copy Name, Read Again from Jira).
- [ ] Narrow (container): 760 → the worktree chip goes; 640 → Details button shows and the views from the 4th on go into More; 540 from the 3rd; 440 all. Title, Details and More never leave.
- [ ] More: the views as checked items, everything of today's `taskMenu`, "Open CRT-733 in Jira", "Read Again from Jira"; names through `nameOf`.
- [ ] Page: at most 780 px, padding 14/24/24 (12/14/20 narrow), order as in the contract; Details 280 px at the right; at 640 or less Details lies over the page from the right (at most 300 px), Esc or a click beside it closes it, focus back on its button.
- [ ] Trouble strip (offline, silent, set aside, merge conflict, "Jira can't be read right now.", "no longer yours in Jira") above the overview with its buttons.
- [ ] Ticket card: border, radius 8; icon, key, summary 600, "● Changed 5 min ago" when it changed since the person last looked; closed: the first paragraph, exactly 2 lines, the whole row opens it; open: the whole ticket with `DocText`, files, and today's Pages, What it touches and Attachments. Button `expand` "Read the Whole Ticket" / "Fold the Ticket". Open at first on a ticket that is not started or only followed.
- [ ] "Not part of it", "Only you can judge", "What it found" keep their place (under the overview, after the criteria).
- [ ] Hand to Team and Stop Following from the overview keep the tab: only its content changes.
- [ ] Escape takes the innermost: menu, attachment, form, Details, view, page. ⌘[ goes back. The arrow keys move along the views.
- [ ] `activate.ts` also calls `registerTaskPlaceItems()` from `./placeItems` (38).
- [ ] Tab title `taskTitle(card)`, icon `people` for a task, `ticket` for a ticket alone.
- [ ] `Try It Yourself`, `See What Changed`, `Watch It Live`, `Play the Recording`, order, priority, size, Set Aside: in More, as today.

### Motion

- [ ] Ticket opens and folds with `Fold` (220). A view fades as a whole (`page`, 140). Details over the page: `panel`. Hand to Team: the header's words change with `CountText`-like swap, nothing else moves.
- [ ] Wrap the page in one `MotionGroup` with `when` = card revision + view, `page` = view.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `pageOf.test.ts`: every way in; the forwarded tab; a ticket that gets a card while it is open.
- [ ] `TicketCard.test.tsx`: closed two lines, open, changed mark goes after looking.
- [ ] `activate.test.ts`, `open.test.ts`, `places.test.ts`, `banner.test.tsx`, `pages.test.tsx`, `TicketPage.test.tsx`, `JiraText.test.tsx`: rewritten to the one page; nothing that asserts a behaviour in the "must keep a home" list is dropped without its new place being asserted.
- [ ] `e2e/factory-task.spec.ts`, `factory-ticket.spec.ts`: scenes `Task`, `TaskTicket`, `TaskLight`, `TaskNarrow`, `TaskNarrowDetails`, `TicketNew`, `TicketFollowed`, `TaskBuilding`, `TaskFailed`, `TaskDone`; at 900 with the Lead open the title is readable and More is on the screen; Esc order; keyboard only from the board to the answer and back.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

### C19. Seams of the task page (18–23)
```ts
// 18 task/pageOf.ts
export type PageOf = { kind: "task"; detail: TaskDetail } | { kind: "ticket"; key: string; card: TaskCard | null; dossier: JiraDossier | null } | { kind: "review"; detail: TaskDetail };
// 19 task/OverviewText.tsx, task/CheckList.tsx
export function OverviewText(p: { page: PageOf; onAnswer: (decision: string) => void }): JSX.Element;
export function CheckList(p: { page: PageOf }): JSX.Element | null;
// 18 task/TicketCard.tsx
export function TicketCard(p: { page: PageOf }): JSX.Element | null;
// 20 task/Details.tsx, task/historyLines.ts
export function Details(p: { page: PageOf; over: boolean; onClose: () => void }): JSX.Element;
export type HistoryKind = "status" | "jira" | "pullRequest" | "code" | "decision";
export interface HistoryLine { id: string; atMs: number; kind: HistoryKind; who: string; icon: ReactNode; text: string; detail?: string; open?: () => void }
export function historyLines(page: PageOf, jira: readonly JiraActivity[]): HistoryLine[];      // newest first
export function useJiraHistory(key: string | null): readonly JiraActivity[];
// 21 task/Activity.tsx, task/activityState.ts
export function Activity(p: { page: PageOf }): JSX.Element;
export type ActivityTab = "all" | "comments" | "team" | "history";
export function showQuestion(task: number, decision: string): void;                            // tab All, newest first, scroll, focus its first answer
export interface Attached { place: TalkPlace; of: string; who: string; text: string; source: Destination | null }
export function attach(task: number | string, what: Attached | null): void;                    // 22 and 21 call it, 23 draws it
// 23 task/ActivityBox.tsx
export function Chat(p: { page: PageOf }): JSX.Element;                                        // docked; keeps data-activity-box
// 22 shared/Message.tsx, shared/CommentCard.tsx
export function MessageRow(p: { message: Message; detail: TaskDetail; answered: boolean; unread: boolean }): JSX.Element;
export function CommentRow(p: { view: CommentCardView; onAsk?: (what: Attached) => void }): JSX.Element;
// 17 shared/MessageText.tsx, shared/DocTable.tsx
export function DocText(p: { text: string; people?: ReadonlyMap<string, string>; files?: readonly JiraAttachment[]; onFile?: (name: string) => void; id: string; lines?: number }): JSX.Element;
export function DocTable(p: { id: string; caption: string; head: readonly ReactNode[] | null; rows: readonly (readonly ReactNode[])[]; plain: readonly (readonly string[])[] }): JSX.Element;
```
- The page, top to bottom: header · trouble strip (when there is one) · overview · ticket card · acceptance criteria · "What it found" (when there is something) · activity · docked chat; Details at the right, 280 px.
- A page is keyed by the card's number, or by the ticket key when there is no card; stores that were keyed by number take `number | string`.
- `data-factory-task`, `data-view`, `data-activity-box` and the `data-…` hooks of `useKeyboardKept` stay: other code finds the page by them.
- Existing exports that other packages import keep their names until the end of this round: `WrittenText` and `MessageText` (17), `setActivity`, `writeInBox`, `focusBox` (21), `ReviewThreads`' use of `CommentCard`, `CommentThread`, `WriteBox` (22, 23). Add the new one beside the old, and let the old one call it.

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

### C15. New tokens (14)
```ts
--border-content   /* lines of cards, tables and panels in the factory: dark #33353b, light #dddfe4, high contrast #55585f */
--dur-move: 280ms; --dur-read: 440ms; --dur-trace: 600ms; --ease-leave: cubic-bezier(.4, 0, 1, 1);
```
- In every CSS file you own under `src/features/factory/`, replace `var(--border)` by `var(--border-content)`. Names such as `var(--border-strong)` stay. Hover and focus edges are `--border-strong`.
- Canvas names → tokens: `--line` `--border-content`, `--edge` `--border-strong`, `--edge-pop` `--border-popup`, `--sec` `--fg-secondary`, `--muted` `--fg-muted`, `--faint` `--fg-faint`, `--strong` `--fg-strong`, `--ok` `--success`, `--bad` `--danger`, `--warn` `--warning`, `--elev` `--bg-elev`, `--track` `--bg-progress-track`, `--code-bg` `--code-wash`, `--row-hover` `--bg-hover`, `--sel` `--bg-selected`, accent-soft `color-mix(in srgb, var(--accent) 16%, transparent)`.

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
- `scratch/impl3/text/18.en.json` and `18.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/18.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/18.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/18-task-shell.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/task.md

#### 0. Verdict

Today there are **two** pages: the task page (`task/Overview.tsx`) and the ticket page (`task/TicketPage.tsx`, 985 lines) with two renderers of the same Jira text, two comment models, two write boxes and two asides. The design is one page with: overview → ticket card → criteria → activity → docked chat, and one aside. Nothing of the page is `done` as a whole; the parts that carry over almost unchanged are the header buttons, the message folding ("Show All" + "and a table, 3 steps"), the comment record in the engine, and the "who did what" lines of checks.

New from zero: overview text (backend too), ticket card, one document renderer with a real table + table dialog, History (needs Jira changelog), docked chat with live exchange, post-at-once with Undo, Details as an overlay, `hourglass` and `expand` icons.

---

#### 1. One page for both

| Today | Where |
|---|---|
| `openTask(id, view?)` → tab `factory.task:<id>` (`TASK_KIND`) | `task/open.ts:78`, `task/places.ts:6,86-89` |
| Task page, by card: mirror card → `<TicketPage>`; review card → `<ReviewPage>`; else `<Overview>` | `task/TaskPage.tsx:198-241` (218-225, 227) |
| `openTicket(key)`: **mirror** card → `openTask(card.id)`; else separate tab `factory.ticket:<KEY>` (`TICKET_KIND`) | `task/ticket.ts:13` and following |
| `cardOfTicket` finds only mirror cards, so a ticket the team works on opens a **second page** beside its task | `shared/ticketSummary.ts:23`; the right helper exists: `taskOfTicket` `:17` |
| `TICKET_KIND` editor kind is restorable | `task/activate.ts:100-106` |
| The Lead's box reads the ticket tab as `{place:"ticket:KEY", task:null, ticket:key}` | `place/context.ts:122-126` |

**Call sites of the ticket page** (all through action `factory.ticket.open` `task/activate.ts:166-173`, unless noted): `board/Card.tsx:224`, `board/Standup.tsx:411`, `board/menu.ts:115`, `shared/MessageText.tsx:96`, `shared/comments.ts:207`, `shared/needs.ts:112`, `task/JiraText.tsx:51`, `task/Properties.tsx:220`, `task/review.ts:67` (used by `ReviewPage:63`, `ReviewAside:98`), `sample/ticket.ts:380`; direct `openTicket`: `TicketPage.tsx:617, 927`. `factory.ticket.handOver`: `board/menu.ts:216`, `sample/ticket.ts:431`.

**Call sites of the task page** (`factory.task.open` / `openTask`): `board/{BrowserView:540, Team:221+295, notify:108, Standup:402, Plan:362, Board:304, SetAside:47, menu:91, Dock:130+187}`, `shared/{Message.tsx:392, ui.tsx:210 (TaskRef)}`, `task/{doing:26, activate:122+322, reviewActions:36, open:203, LinksPage:36, TicketPage:566}`, `manage/{search:100, Edits:125+199, Versions:63, Memory:205, Sources:151}`, `place/WorktreeBar:50`, `game/PinsWindow:59`, `src/features/agents/store.ts:1927`.

**Not this page:** `jira.ticket.open` / kind `jira.ticket` is the separate Jira feature's editor (workflow-cards `links.tsx:82`, agents `SessionDetails:510`, azure-devops `PrTab:102`). Leave it.

**What must happen**
- Keep the id `factory.ticket.open {key}` (11 call sites and 8 tests rely on it). Resolve: `taskOfTicket` → `openTask(id)`; else mirror card → `openTask(card.id)`; else the ticket tab.
- `TICKET_KIND` stays registered: a saved `factory.ticket:<KEY>` tab must still restore. On mount, when a card or task for the key exists, it must **replace itself** by the `factory.task:<id>` tab (no two tabs of one thing). Same when a card appears while it is open.
- Links to the ticket *from inside its own page* (`JiraText:51`, `Properties:220`) would now open the page they stand on. In the design those keys open **Jira** (tip "A Jira issue, linked automatically. Opens CRT-733 in Jira").
- Hand to Team already keeps the card id and clears `mirror` (`handOver` `task/ticket.ts`), so the tab survives; only the content swaps.
- A ticket with **no card** (opened from a link, not on the board) has no numeric id. Everything stateful is keyed by it: `useActivity.tasks`, `seenAt`, `boxPlace`, drafts, `act({type:"post"|"comment…", task})`. That page can show and post to Jira (`ticketComment`), nothing else.

---


##### A. Header (`taskHead`, `ticketHead`)

| Element | Status | Today → differs |
|---|---|---|
| 40px bar, back 28px "Back to the Board ⌘[" | partial | `task/TaskHeader.tsx:98-108`; title in a view is "Back to #52" (`:103`), design "Back to the task" sits on the pressed view |
| Stage chip h22 | partial | StatusChip + "Stuck" `TaskHeader.tsx`; design adds tip "Status" / "<stage>, waits for your answer" and one word set Planned/Building/Testing/In review/Done/Needs you/Stuck |
| Ref: Jira key as link with ticket icon (opens Jira), else `#52` mono 12 | missing | shows `#id` always `TaskHeader.tsx:113`; the key is only in Properties. Needs the shared `ref` helper, see E-ref below |
| h1 13/600 ellipsis | partial | same style; must keep a **min-width** (trap 10.2) |
| Views Changes 3 · Checks 3/3 · Flows 6/6 · Usage 412k, h26 r6, pressed | done | `TaskHeader.tsx:116-131`, counts `task/taskViews.ts:10-17`; arrow keys along the views stay. Tip "Open Changes"/"Back to the task" missing |
| Worktree chip h24, branch icon, mono 12 | partial | `TaskHeader.tsx:31-70` has a **menu** (Copy Branch Name, Copy Worktree Path, Back to Your Files); design is a chip with the tip "This tab works in the task's worktree, …, on fix/…. Files, changes, runs and the terminal you open here are the task's." Keep the menu, add the tip. Hidden when planned/done |
| `#th-side` info button "Details" (≤640 and only on the overview), aria-pressed | missing | belongs in TaskHeader; icon `info` exists |
| More 28px "More About This Task" | partial | `place/TaskTools.tsx` → `task/menu.ts:104 taskMenu`. Label "Ask the Lead About #52" `:119` → by ref; "Copy Name" `:182` → by ref; missing entries: the views as checked items, "Open CRT-733 in Jira", "Read Again from Jira" |
| Narrow: ≤760 tree hidden; ≤640 Details shown, views from the 4th hidden; ≤540 from the 3rd; ≤440 all hidden (they stay in More) | partial | today ≤860 the views **wrap to a second row**, ≤460 tree text hidden (`TaskHeader.module.css`) |
| Ticket header: chip with ticket icon (info) + Jira status, h1 = Jira summary, key **after** the title, "read 1 min ago"/"as read at 14:40", "Open in Jira" ghost, More "More About This Ticket" (Open in Jira, Copy Key, Copy Name, Read Again from Jira) | partial | `TicketPage.tsx` header + `:468-479`. Age words: `task/ticketModel.ts:28 ago`; `dossier.readMs/offline` exist |

**Ref by key everywhere.** ~80 places write `#${id}`; there is no helper (`board/waits.ts:28`, `board/BrowserView.tsx:66`, `board/model.ts:112`, `board/Card.tsx:217` each do their own). For this page: `task/activate.ts:62` (tab title), `task/TaskHeader.tsx:103,113`, `task/menu.ts:119,182`, `task/doing.ts:21`, `task/open.ts:65,145`, `task/TaskPage.tsx:211`, `task/banner.tsx:25`, `task/LinksPage.tsx:125,225,278`, `task/usageActions.ts:49`, `task/checksActions.ts:92`, `task/flowActions.ts:82`, `task/CoveragePane.tsx:265`, `shared/MessageText.tsx:68`, `shared/Message.tsx:355,393,549`, `shared/needs.ts:61,142`, `shared/decide.ts:56`. Base to reuse: `ticketOf(card)` `shared/ticketSummary.ts:5`. **`linkTo` `shared/mentions.ts:17` (`#42/message-a1`) and the `#n` the Lead reads are data, not text: do not change them.**


##### C. Ticket card

| Element | Status | Notes |
|---|---|---|
| Bordered r8 card under the overview: ticket icon, key (opens Jira), summary 600, "● Changed 5 min ago" in link colour | partial | `task/JiraText.tsx` region "Jira ticket" `:45`; key → `factory.ticket.open` `:51`; no summary, no "changed" |
| Expand/collapse icon 24px "Read the Whole Ticket" / "Fold the Ticket", aria-expanded | partial | text toggle "Read"/"Less" `JiraText.tsx:66` |
| Closed: first paragraph, 2 lines, whole row clickable | missing | today closed = header only |
| Open: whole description in the document renderer | partial | `WrittenText`/`MessageText` there; `TicketPage` uses `useMarkupHtml` + `dangerouslySetInnerHTML`. Two renderers → one |
| "Changed …" | partial | data: `issue.updated`, `card` `CardUpdate{source,kind,who,text,atMs}` (newest one only, cleared by `markSeen`). "Changed since you last looked" needs its own seen-mark |
| Ticket pages: open by default, no task above | partial | today it is the page itself |


##### J. Keyboard and focus

| Behaviour | Status |
|---|---|
| Esc order: menu → attachment → ask form → Details overlay → view → page | partial: `TaskPage.tsx` `Frame` 130-168, `KEEPS_ESCAPE` `:67`; new layers must join it |
| Focus back after menu/dialog/overlay | done by `ui/Menu`/`ui/Dialog`; new for the overlay and × in the attachment row |
| ⌘[ back, arrow keys along the views | done |
| Focus survives a reload of the detail (`useKeyboardKept` `TaskPage.tsx:96`) | done; the new page must keep its `data-` hooks |
| Role `log` for trouble; live region for "is writing…"/answer | partial |

---

#### 3. Artboards → areas

| Artboard | What it adds | Mostly |
|---|---|---|
| Task, TaskLight | review stage, all areas; light theme | A–I partial |
| TaskReword | menu, form, talk log, Undo | B missing |
| TaskChat, ChatWriting, ChatAnswer, ChatJira | box states, live exchange, Jira reply posted | G missing |
| TaskTicket | ticket card open, document | C/D partial |
| TaskTable | dialog, grips | D missing |
| TaskComment | long comment open, hover actions, state icons | F partial |
| TaskHistory, TaskHistoryJira | history tab, filter by kind | F missing |
| TaskNarrow, TaskNarrowDetails | ≤640 rules, overlay | A/H missing. The two PNGs in `shots2/all` were shot at 1440 and show nothing narrow; use `shots2/narrow/*.png` |
| TicketNew, TicketFollowed | ticket header, one sentence + button, found work, doc open | A/B/H partial |
| TaskBuilding, TaskFailed, TaskDone | stage texts, placeholders, failed row open, "What works now", Merged row | B/E/H |

---


#### 5. Must keep a home (on today's page, not on the design)

| Thing | Where today | Suggested home |
|---|---|---|
| Trouble strip and "said" (offline, silent, set aside, conflict) with buttons | `Trouble.tsx:52,113` | strip above the overview; "said" → the overview's last line, not a row at the end |
| "Jira can't be read right now." Try Again / Sign In to Jira; "no longer yours in Jira" | `TicketPage.tsx` | same strip |
| Question: impact, options > 2, proof, stale revision, free answer | decision card (shared) | the ask row opens the same card |
| Draft lifecycle: Checked, failed, Change, Discard, Post and Resolve | `CommentThread.tsx` | drafted reply frame + its more menu |
| Resolve/Reopen, thread status, Like, Edit, Delete, Send to the Team, Blocking / Mentions you | `CommentCard`, `comments.ts` | "More About This Comment"; blocking as icon + tip |
| Message menu: Edit, Make This a Linked Task, Add as Criterion, Copy Link; earlier wording; delivery line; access record; Lead record with Undo | `Message.tsx` | same more menu; delivery problems (blocked/not delivered) must stay **visible** |
| Brought evidence: inline diff, expected/actual, WorkFold | `Brought.tsx` | chips open Changes/Checks; expected/actual under the failed criterion |
| Try It Yourself, See What Changed, Open Pull Request, Play the Recording, Watch It Live | `menu.ts:38,104`, `Activity.tsx` Outcome | More menu; Done overview line action |
| "Not part of it", "Only you can judge", planned hold line | `Overview.tsx:20-35` | under the goal / overview lines |
| "What it found" | `Overview.tsx:76-81` | section after criteria |
| Suite line "Tried again with everything else" | `CheckList.tsx` | last criterion row |
| NeedsYou block (all waits, incl. the Lead's drafted ticket comment) | `Properties.tsx:206`, `needs.ts` | overview's last line covers one; more than one needs a count |
| Needs first / Linked work page, order/priority/size, Set It Aside, Reopen | `Properties`, `menu.ts` | "Linked" group; More menu |
| What it touches, Pages, Attachments, Updated, free Jira status menu | `TicketPage.tsx:689,795,881,952,967` | Details groups |
| Lead Drafts It / Use the Lead's Draft / Put My Words Back | `TicketBox.tsx` | docked chat: ask the Lead, drafted frame |
| Files, @ list, Improve With Claude, unread mark, "Show N earlier" | `WriteBox`, `ActivityBox`, `Activity` | in the box as icons; list foot |
| Worktree menu | `TaskHeader.tsx:31-70` | keep on the chip |

---


#### 10. Cannot be built as designed, and traps

1. **Newest first turns the list over.** `showEnd`, opening at what waits, `foldedOf` ("Show N earlier" folds the *start*), `TroubleSaid` as the last row, `useStay`, unread marks and `rank()` (what caused a move stands before the move) all assume oldest first. Replies inside a thread stay oldest first.
2. **Narrow header:** in the design's own narrow picture the title is squeezed to nothing and More is pushed out of view. Give h1 a min-width and let the views go first; More and Details never leave.
3. **Ticket header has no Details button**, so at ≤640 the aside of a ticket cannot be reached. Add it.
4. **A reply "under" a Jira comment is a separate comment in Jira.** Only our page nests it. The tooltip "Replies to Ida Holm in CRT-733 as you" promises more; the text should name the person.
5. **Undo of a posted comment** deletes it outside: mails are gone, needs delete rights. Today's own delete says it can't be brought back.
6. **Posting at once skips the Lead's check** the owner had before. A decision already implied by the design, but a behaviour change.
7. **"Lead is writing…" has no text to stream.**
8. **`askLead` goes to the project talk**; using it for the chat makes the exchange vanish from the page.
9. **Enter sends** in the design; the app has a setting for the send key (`useSendKey`). Keep the setting.
10. **A ticket without a card** has no id: no team pill, no unread, no draft store by task.
11. **Ticket tabs saved by the previous version** must open, then forward.
12. **`reveal.ts` needs `[data-activity-box]`**, `Frame` needs `data-factory-task`/`data-view`, `useKeyboardKept` needs stable ids: keep the attributes.
13. **Removing the NeedsYou block** leaves one place for answers on this page: the question row, which newest-first can push down. The overview's "Answer" must work with several waits.
14. **Dialog backdrop** contradicts DESIGN.md:293 (never dims).
15. **Table heuristics**: numbers right / long text min 168 must be judged per column over all rows; an empty header must not become a button named "".
16. **`text-wrap: pretty` and container queries** must be checked in WebKit (the app's webview), not only Chrome.
17. **Overlay Details covers the docked chat** at ≤640: a half-written text must survive and focus must return.
18. **Closed ticket card** shows a half-cut third line in the picture: clamp to 2.
19. **Mirror cards**: `engine/comments.rs` skips the Lead for them (`ask_lead` gives none) and `send` refuses ("This ticket is yours. Hand it to the team first."), so "To the Lead" on a not-started ticket needs a decision.
20. **Two integrations in one tree**: untracked and modified factory files (hostWords, hostSentences, ticketWork, on_word.rs, worked.rs…) are another agent's uncommitted work. Line numbers here move as it lands.

---



## Addendum from the orchestrator (binding): from package 17 (on disk)

- [ ] In `task/TicketPage.tsx`, `useMarkupHtml` is replaced by `DocText` of package 17 (read `factory/reports/17-documents.md`), and attachments that the text does not name are still shown.
- [ ] This package turns two pages into one and is one of the two largest: plan your order before you write, finish every file, and if you truly cannot finish, list exactly which files are untouched.
