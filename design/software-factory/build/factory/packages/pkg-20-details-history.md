# Package 20: details-history

Show at the side where the work is, always with the same rows, and put the whole history of a task together from the record, Jira, Git and the pull request.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/task/Properties.tsx`
- `src/features/factory/task/Properties.module.css`
- `src/features/factory/task/LinksPage.tsx`
- `src/features/factory/task/parts.tsx`
- `src/features/factory/shared/ticketWork.ts`
- `src/features/factory/shared/ticketWork.test.ts`
- `src/features/factory/shared/needs.ts`
- `src/features/factory/shared/needs.test.tsx`
- `src/features/factory/shared/pullRequest.ts`
- `src/features/factory/shared/pullRequest.test.ts`
- `src/features/factory/shared/format.ts`

New files:
- `src/features/factory/task/Details.tsx`
- `src/features/factory/task/Details.module.css`
- `src/features/factory/task/Details.test.tsx`
- `src/features/factory/task/historyLines.ts`
- `src/features/factory/task/historyLines.test.ts`
- `src/features/factory/task/jiraHistory.ts`

Nobody else writes in these.

## Not yours, and limits

- `standing.ts` is 19's; `taskViews.ts` 18's.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **Task**: `all/all-Task.png` · `wide/Task-1100.png` · `wide/Task-900.png`
- **TaskNarrowDetails**: `narrow/TaskNarrowDetails.png` · `wide/TaskNarrowDetails-1100.png` · `wide/TaskNarrowDetails-900.png`
- **TicketNew**: `all/all-TicketNew.png` · `wide/TicketNew-1100.png` · `wide/TicketNew-900.png`
- **TicketFollowed**: `all/all-TicketFollowed.png` · `wide/TicketFollowed-1100.png` · `wide/TicketFollowed-900.png`
- **TaskDone**: `all/all-TaskDone.png` · `wide/TaskDone-1100.png` · `wide/TaskDone-900.png`
- **TaskHistory**: `all/all-TaskHistory.png` · `wide/TaskHistory-1100.png` · `wide/TaskHistory-900.png`
- **CommitTask**: `commit/CommitTask.png` · `commit/CommitTask-1100.png` · `commit/CommitTask-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/one.mjs (search `side`, `dt.`)
- logic/one.js:42-78 (history), 154-402
- logic/commit.js:160-176 (the rows of the Committer)
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] `<aside aria-label="Details">` 280 px, own scroll, rows 26 px, label 82 px. Over the page when `over`.
- [ ] "Status", "Now with" ("You, to answer" / "Nobody yet" / "Nobody, it is done").
- [ ] "Where the work is", always all rows: Branch, Commits, Changes, Checks, Flows, Pull request, Build, Merged, each with a mark (check, failed, hourglass, ring) and words when there is nothing ("Not created yet", "None yet", "Not run yet", "Not open yet"). "1 of 2 approvals, 1 comment" only when `required` is known. Merged: "Waits for your answer" / "Waits for 1 approval" / "Into main, version 8".
- [ ] Commits row with `sheetLine(sheet)` (34): "2 commits" and beside it "5 left out" / "1 to decide" / "1 file held back" / "Sorting 8 files" (hourglass); each opens Changes on it.
- [ ] Ticket without a task: a sentence and the found conversation, branch, commits, pull request; on hover or focus × "Take the branch off CRT-806" → notice with Undo (`putBackWork`).
- [ ] "In Jira": Status, Type, Priority, Assignee, Reporter, Sprint; "→ Move to Review" with today's tooltip and Undo; the free status menu stays.
- [ ] "Linked": Epic, Relates to, Blocks, Is blocked by with status ring, key, title; Needs first and the Linked Work page stay reachable.
- [ ] "History": the last 4 at 11 px on 16 px and "Show All 11" → tab History.
- [ ] Started "Today, 14:05"; Spent "$2.91, 461k tokens" → Usage. What it touches, Pages, Updated for tickets.
- [ ] `historyLines(page, jira)`, newest first, all kinds of the canvas: ticket created, priority, assigned, linked by itself, status, worktree created on a branch, commits ("**2 commits**, 3 files. Nothing left out"), sent back, pull request opened / approved / merged, you answered, version. The same move is not told twice when both Jira and the record know it (same target within 2 minutes). Time and who as far as known; nothing invented.
- [ ] `useJiraHistory(key)`: read when Details or History is on the screen, kept for 2 minutes, quiet when Jira can't be read (then a line "Jira can't be read right now. Its part of the history is missing.").
- [ ] More than one thing waits for the person: a count in Status, and the list of today's NeedsYou reachable from it.
- [ ] `needs.ts` names through `taskName`.

### Motion

- [ ] Values change with `CountText`; a mark that turns to passed is drawn; a history row arrives as `row`. Taken-off work leaves as `row` (140).
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `historyLines.test.ts`: every kind, the double move, unknown author, no Jira, 0 lines.
- [ ] `Details.test.tsx`: rows in every stage, no row missing, take off and undo, focus after ×.
- [ ] `ticketWork.test.ts`, `needs.test.tsx`, `pullRequest.test.ts` adapted.
- [ ] Asserted in 18's e2e: `TaskNarrowDetails`; in 21's: `TaskHistory`.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

### C6. History of a ticket, and a pull request's state
```ts
export type TicketMover = "you" | "lead" | "outside";
export type TicketMove = { from: string | null; to: string; by: TicketMover; who: string | null; atMs: number };
export type BuildState = "running" | "passed" | "failed";
// TaskDetail gains (optional, absent from an older host): ticketMoves?: TicketMove[]; workspaceMs?: number | null
// PullRequest gains (optional, absent from an older host): required?: number | null; build?: BuildState | null; buildUrl?: string | null
act({ type: "putBackWork", task: number, work: string })   // Option fields may be null
commands.jiraActivity(baseUrl: string | null, key: string, limit: number | null): JiraActivity[]
```
- `jira_activity` keeps its shape; new kinds: `"priority"`, `"created"`, `"assignee"` (when missing today), `"description"`, `"attachment"`, `"link"`, `"sprint"`. Unknown kinds are left out. Cap 200, oldest dropped first.
- `required` = approvals the target branch asks for; `null` = not known (then say "1 approval", not "1 of 2").
- `PutBackWork` undoes "Take the branch off CRT-806" (`work` = the id that was taken off). Rust: `engine::worked::put_back(c, task, work)` (02).
- `TaskRecord.workspace_ms`, `TaskRecord.ticket_moves` (01 declares; `workspace_ms` is filled in `engine.rs` when a workspace starts (01); `ticket_moves` in `engine/mirror.rs` and `H/mirror.rs moved` (02)).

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

### C22. Commit actions (34, 35)
```ts
// 34 task/commit/sheet.ts
export interface SheetRow { path: string; name: string; state: CommitFileState; group: "sorting" | "waits" | "commit" | "adding" | "left"; commit: string | null; left: LeftFile | null }
export function rowsOf(sheet: CommitSheet): SheetRow[];                 // in the order of the list; the diff toolbar uses the same order
export function sheetLine(sheet: CommitSheet | null | undefined): { text: string; open: string | null }[];   // 20 draws them in Details: "2 commits", "5 left out" / "1 to decide" / "1 file held back" / "Sorting 8 files" / "1 more being added"
// action ids (34): factory.changes.leaveOut, factory.changes.include, factory.changes.editMessage
// action id (35): vcs.sortAndCommit  "Sort and Commit…"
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
- `scratch/impl3/text/20.en.json` and `20.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/20.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/20.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/20-details-history.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/task.md

##### H. Details (aside)

| Element | Status | Notes |
|---|---|---|
| `<aside aria-label="Details">` 280px, own scroll, rows 26, label 82 | partial | task: aria-label **"Properties"** 277px `Properties.tsx:205`; ticket: "Details" 304px `TicketPage.tsx:317` |
| Status, Now with ("You, to answer" / "Nobody yet" / "Nobody, it is done") | partial | `Properties.tsx` |
| "Where the work is": Branch, Changes, Checks, Flows, Pull request, Build, Merged, each with a mark (tick/fail/**hourglass**/ring) and always present ("Not created yet", "None yet", "Not run yet", "Not open yet") | partial | rows exist **only when there is something**; no Merged row; no marks |
| "1 of 2 approvals, 1 comment" | partial | "open, 1 comment"; no required count (§7) |
| "Waits for your answer" / "Waits for 1 approval" / "Into main, version 8" | missing | derivable: waiting decision, approvals, `landing.version`, `pullRequest.target` |
| Ticket without task: sentence + rows Conversation/Branch/Commits/Pull request, hover × "Take the branch off CRT-806" + notice + Undo | partial | rows: `Linked` in `TicketPage.tsx:919` + `shared/ticketWork.ts`; take off = `undoChange{change}`; **putting back does not exist** |
| "In Jira": Status, Type, Priority, Assignee, Reporter, Sprint | partial | only on the ticket page `TicketPage.tsx:795` |
| "→ Move to Review" + tip "The pull request is open. Only you move a ticket in Jira" | done | `Properties.tsx:227-242`, `jira.ts nextStatus`, `moveTicketTo` with Undo |
| "Linked": Epic, Relates to, Blocks, Is blocked by, status ring, key, title | partial | ticket page only; relation words `ticketModel.ts:143` |
| "History" last 4 at 11/16 + "Show All 11" | missing | from F's derivation |
| Started "Today, 14:05"; Spent "$2.91, 461k tokens" → Usage | done / partial | `Properties.tsx`; capitalised day |
| Narrow ≤640: hidden, opens over the page from the right (min(300px,100%), shadow), Esc closes, focus back to `#th-side` | missing | today ≤640 the aside stands **under** the page and the whole page is one scroller (`Overview.module.css`) |


##### 4.3 History lines
| Line | Source now | Gap |
|---|---|---|
| X created the ticket | `issue.created`, `issue.reporter` | none |
| Priority A → B, by X | Jira changelog | `kind_of` in `ide-jira/src/activity.rs` ignores priority |
| Assigned to X, by Y; Jira status A → B; sprint; description/criteria edited | `jira_activity(base_url,key,limit)` (`host/ops/jira.rs:87`) | not called by the factory; capped `MAX_ACTIVITY = 20`; not in `JiraDossier` |
| "from here" | `LeadChange.ticket: TicketStep{key,from,to}` | the person's own move does reach the factory (`host/ops/jira.rs:203` → `host/factory/mirror.rs:92 moved`), but `MovedTicket{key,status,state,category}` updates the card only: no `from`, no history line |
| Linked by itself: the plan names KEY | `LeadChange` "Linked KEY…" | the reason is host English → `hostSentences.ts` |
| Status A → B | `detail.moves: TaskMove{state,atMs}` | states only, no "who"; "from" = previous row |
| Worktree created on `branch` | `workspace{state,path,branch,note,running}` | **no created time** (`fac/model.rs:1029`) |
| Sent back to the Builder, once | `candidates[].state = returned`, `rounds` | time = the round's `askedMs` |
| Pull request opened | `pullRequest.openedMs` | none |
| merged into main | `landing{version,commit,branch,atMs}`, `pullRequest.mergeCommit` | who merged unknown |
| You answered **X** | `decisions[].answer/answeredMs` | none |
| Status In review → Done, version 8 | `moves` + `landing.version` | none |
| Attachments/links added | changelog | not read |

Derive on the frontend (`stream.ts` is already the place that merges sources) from detail + one Jira history list.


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


