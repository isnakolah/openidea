# Package 21: activity

Show everything said and done about a task in one list, newest first, with four tabs, one filter button and rows that take little room; questions are answered where they stand.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/task/Activity.tsx`
- `src/features/factory/task/Activity.module.css`
- `src/features/factory/task/Activity.test.tsx`
- `src/features/factory/task/stream.ts`
- `src/features/factory/task/stream.test.ts`
- `src/features/factory/task/activityActions.ts`
- `src/features/factory/task/activityState.ts`
- `src/features/factory/task/log.ts`
- `src/features/factory/task/log.test.ts`
- `e2e/factory-activity.spec.ts`

New files:
- `src/features/factory/task/ActivityFilter.tsx`
- `src/features/factory/task/HistoryRow.tsx`

Nobody else writes in these.

## Not yours, and limits

- The rows of messages and comments are 22's (`MessageRow`, `CommentRow`), history lines 20's.
- The seen marks and `focusBox`/`writeInBox` keep working: other packages use them.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **Task**: `all/all-Task.png` · `wide/Task-1100.png` · `wide/Task-900.png`
- **TaskComment**: `all/all-TaskComment.png` · `wide/TaskComment-1100.png` · `wide/TaskComment-900.png`
- **TaskHistory**: `all/all-TaskHistory.png` · `wide/TaskHistory-1100.png` · `wide/TaskHistory-900.png`
- **TaskHistoryJira**: `all/all-TaskHistoryJira.png` · `wide/TaskHistoryJira-1100.png` · `wide/TaskHistoryJira-900.png`
- **MotionStory**: `motion/page-story-1.png` · `motion/page-story-2.png` · `all/all-MotionStory.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/one.mjs (search `act`)
- logic/one.js:154-402 (tabs, filter, days)
- logic/talk.js:141-160
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Tabs All, Comments n, Team n, History n (a tab with 0 is hidden; `role="tablist"`, arrows). Kept per task while the window is open.
- [ ] Filter button (icon, count when on): "By whom" with counts; on History "Kind of event" (Status, Jira, Pull request, Code, Decisions); "Show Everything"; tooltip "Showing 4 of 11: Jira".
- [ ] Order button "Newest First" / "Oldest First", newest first by default. Replies inside a thread stay oldest first.
- [ ] Days as thin separators ("Today", "Yesterday", "9 December").
- [ ] History rows 26 px, 12/18, icon 14, who, text, time at the right. In tab All they stand between messages.
- [ ] The question row: "@You …", its answers as buttons (first primary), the whole decision (impact, proof, more than two options, own words, "The question changed") behind "More" with today's shared card; afterwards "✓ You answered Add It".
- [ ] `showQuestion(task, decision)`: tab All, filters off, newest first, scrolled into view, focus on its first answer.
- [ ] Reading position: a page opens at the top; what arrives while the person has scrolled does not move what they read; the mark for what is new stays; long lists show "Show 12 earlier" at the end that is older.
- [ ] "Nothing of this kind yet." The trouble sentence is not a row any more (18 shows it).
- [ ] `stream.ts`: `rowsOf` merges messages, comments, questions, history; `matches({ tab, who, kinds })`; what caused a move still stands before the move, whichever way the list runs.

### Motion

- [ ] A new row arrives as `row` with the tint; an answer of an agent as `say`; the tab line slides (140), the list fades (`page`). While the person scrolls nothing moves. The closed chat goes up into its row (`from` the chat: names `say:<message id>`).
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `stream.test.ts`: both directions, filters, folding, ranks.
- [ ] `Activity.test.tsx`: tabs, zero tabs hidden, filter tooltip, question answered with the keyboard, focus after it is answered, stay while scrolled.
- [ ] `e2e/factory-activity.spec.ts`: scenes `Task`, `TaskComment`, `TaskHistory`, `TaskHistoryJira`, `MotionStory`; both themes; 900 px.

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
- `scratch/impl3/text/21.en.json` and `21.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/21.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/21.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/21-activity.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/task.md

##### F. Activity

| Element | Status | Notes |
|---|---|---|
| Pills All / Comments n / Team n / History n (hidden at 0) | missing | today one Menu "Show in the Activity" `Activity.tsx:298-326`: Everything / Only What Is for You / Only Jira and Pull Requests / Only the Team / Only Changes |
| Filter icon with count: "By whom" (counts), on History "Kind of event" (Status, Jira, Pull request, Code, Decisions), "Show Everything"; tip "Showing 4 of 11: Jira" | missing | `StreamFilter` `stream.ts:22` must become `{tab, who:Set, kinds:Set}` |
| Order toggle "Newest First ↓"/"Oldest First ↑", default **newest first** | missing | `rowsOf` sorts oldest first `stream.ts` end; owner asked for newest first. Side effects: trap 10.1 |
| Day separators | missing | `day()`, `daysAgo` in `shared/format.ts` (`daysAgo` is private) |
| History rows (26px, 12/18, icon 14, who 11, time 34 right) | missing | only `status` and `event` rows exist; derivation §4.3 |
| Message row flat: face 20, who 600, time, state **icon**, hover actions, 2px left edge | partial | `Message.tsx` rows have face + name; comments are framed **cards** with header and footer bars `CommentCard.tsx:287` |
| State icons: blue dot New / bell Waits for you / tick Answered, Read by the Lead, Resolved | partial | words + `CommentMark = "new"\|"bell"\|"work"\|"check"` `CommentCard.tsx:66` |
| One chat action "Reply or Ask About It" + more "More About This Comment" (Copy Text, Open in Jira / on the Pull Request / Copy Link) | partial | five separate actions (Reply, Send to the Team, Ask the Lead, Resolve/Reopen, More) + `MessageMenu`; rest needs a home (§5) |
| File:line chip | done | `shared/FileLabel.tsx`; tip differs |
| Source label "Jira"/"Pull request 8768" | partial | header of the card |
| "re" line | done under another name | `Answered` quote line in `Message.tsx`, only when not directly under its question |
| Body with "Show All"/"Show Less" + "and a table, 3 steps" | **done** | `WrittenText` `MessageText.tsx:445` |
| Result chips "+26 −1", "step 4 failed" | partial | `ProofChip`/`Made`/`Checked` render whole blocks `Brought.tsx:185,312` |
| Nested replies face 16, 1px edge | partial | replies in the card |
| Drafted reply frame | partial | `CommentThread` Pending/Decide: Post in Jira, Post and Resolve, Change, Discard |
| Ask row "@You …" + answer buttons; then "✓ You answered Add It" | partial | `Question` row in `Activity.tsx` + shared decision card (options, impact, proof, stale alert); design shows only two buttons |
| "Nothing of this kind yet." | partial | filter-empty text exists in other words |
| New-since mark | done, not on design | `Activity.tsx:536`, keep |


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


