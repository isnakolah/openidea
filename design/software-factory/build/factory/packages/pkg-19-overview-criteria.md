# Package 19: overview-criteria

Say in a few lines what the task is for and where it stands, let the person ask for other words or put a question right there, and show the acceptance criteria with who proved each one.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/task/CheckList.tsx`
- `src/features/factory/task/checkList.module.css`
- `src/features/factory/task/standing.ts`

New files:
- `src/features/factory/task/OverviewText.tsx`
- `src/features/factory/task/OverviewText.module.css`
- `src/features/factory/task/OverviewText.test.tsx`
- `src/features/factory/task/overviewLines.ts`
- `src/features/factory/task/overviewLines.test.ts`
- `src/features/factory/task/CheckList.test.tsx`
- `e2e/factory-overview.spec.ts`

Nobody else writes in these.

## Not yours, and limits

- The Lead's text is the host's; you never ask an agent yourself.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **Task**: `all/all-Task.png` · `wide/Task-1100.png` · `wide/Task-900.png`
- **TaskReword**: `all/all-TaskReword.png` · `wide/TaskReword-1100.png` · `wide/TaskReword-900.png`
- **TaskBuilding**: `all/all-TaskBuilding.png` · `wide/TaskBuilding-1100.png` · `wide/TaskBuilding-900.png`
- **TaskFailed**: `all/all-TaskFailed.png` · `wide/TaskFailed-1100.png` · `wide/TaskFailed-900.png`
- **TaskDone**: `all/all-TaskDone.png` · `wide/TaskDone-1100.png` · `wide/TaskDone-900.png`
- **TicketNew**: `all/all-TicketNew.png` · `wide/TicketNew-1100.png` · `wide/TicketNew-900.png`
- **TicketFollowed**: `all/all-TicketFollowed.png` · `wide/TicketFollowed-1100.png` · `wide/TicketFollowed-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/one.mjs (search `ov.`)
- logic/one.js:154-300 (lines per stage, menu, form, log)
- logic/task.js:25-95
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] First paragraph: the goal, 13/20, `--fg-strong`, at most 72ch, right margin 60 for the two buttons.
- [ ] Lines: `detail.overview.lines` with their mark (check, failed, bell, ring, none); when `null`, `overviewLines.ts` computes them for planned, building, sorting, testing, failed, sent back, review, waiting for the person, held, done, and a ticket not started or followed, in the words of the canvas. The line that waits for the person ends with "Answer" → `showQuestion`; a failed flow with "Open the Flow". Several questions: "2 questions wait for you".
- [ ] Ticket not started: "Yours in Jira, not started. The team leaves it alone until you hand it over." + Hand to Team (primary). Followed: "Ida Holm works on it. You follow it, and the team does not touch it." + Stop Following.
- [ ] Buttons 24 px at the right: chat "Ask the Lead about this, or say how it should read" (pressed while open), more "Reword it, and more".
- [ ] Menu: "Ask the Lead to reword it": Shorter, Plainer Words, More Detail (the current one checked), Say How It Should Read…, Put the Lead's First Wording Back (only when reworded), Copy.
- [ ] Form: one line, 32 px, send 24 px; quick chips as on the canvas; Enter by the person's send key setting; Esc closes and gives the focus back to the button.
- [ ] Under it the last 4 messages about the overview (`overview.asked` + their answers), "Lead is writing" with `Dots`, "Earlier, in Activity", Undo after a rewording. Without a Lead: the menu says why it is off.
- [ ] Criteria: h2 "Acceptance criteria" (done: "What works now"), "3 of 3 pass", "1 of 3 pass, 1 failed"; rows with icon, sentence, faces, time; opened: what each did ("Opens Changes" / "Opens the flow"); a failed one is open at first and shows expected and actual. "added by the Lead" only when every criterion of the ticket is matched by another one. The suite's own line stays last.
- [ ] Ticket: "They become the task's checks".

### Motion

- [ ] New wording: the lines leave (80), the new ones are read in (`say`). A mark that turns to passed is drawn (220). A criterion opens with `Fold`; a new one arrives as `row` with the tint. Your words go from the form to the log (`from`).
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `overviewLines.test.ts`: every state above, and that no state gives nothing.
- [ ] `OverviewText.test.tsx`: written, stale (computed), pending, undo, first wording back, no Lead, Esc.
- [ ] `CheckList.test.tsx`: counts, failed open, added by the Lead only when sure, done.
- [ ] `e2e/factory-overview.spec.ts`: scenes `Task`, `TaskReword`, `TaskBuilding`, `TaskFailed`, `TaskDone`, `TicketNew`, `TicketFollowed`: ask for plainer words with the keyboard alone, undo it, put the first one back; at 900 px and in light.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

### C3. The overview of a task
```ts
export type OverviewMark = "none" | "passed" | "failed" | "you" | "waits";
export type OverviewTone = "shorter" | "plainer" | "detailed";
export type OverviewLine = { mark: OverviewMark; text: string };
export type TaskOverview = { lines: OverviewLine[]; tone: OverviewTone | null; reworded: boolean; atMs: number; asked: string[]; pending: boolean; canUndo: boolean };
// TaskDetail gains (optional, absent from an older host): overview?: TaskOverview | null
act({ type: "overviewAsk", task: number, text: string, tone: OverviewTone | null })   // Option fields may be null
act({ type: "overviewWrite", task: number, lines: OverviewLine[] })   // Option fields may be null
act({ type: "overviewUndo", task: number })   // Option fields may be null
act({ type: "overviewFirst", task: number })   // Option fields may be null
```
- `overview` is `null` when nobody wrote one, or when what was written no longer fits the state of the task. The page then shows lines it computes itself from the record (`task/overviewLines.ts`), so there is never an empty overview.
- `asked` = ids of messages in `TaskDetail.messages` that are about the overview (their `about.place` is `overview`). `pending` = one of them is not answered yet.
- `OverviewAsk` needs text or a tone. `OverviewWrite` is the Lead's only (tool `board_overview`), 1 to 5 lines, each at most 240 characters.
- The Lead is not woken for a new stage. It is told with the next thing it is awake for that the overview is old; it is woken at once only by `OverviewAsk`.

### C4. Asking inside a task, and where a question comes from
```ts
export type TalkPlace = "health" | "overview" | "comment" | "history";
// TalkAbout gains (optional, absent from an older host): place?: TalkPlace | null; of?: string | null
act({ type: "askInTask", task: number, text: string, about: TalkAbout | null, proof: Proof[] })   // Option fields may be null
```
- `AskInTask` puts the person's message into the task's own talk, addressed to the Lead unless the text names a member. The receipt's `message` is its id. `about` says what it is about: `of` is the id of the comment, message or history row; `quote` holds its words.
- The answer is found as today: `message.deliveries[].answer` is the id of the answering message; `queued` or `pickedUp` = being read.
- For a card that is only yours in Jira (`mirror`), the Lead answers and changes nothing: the action is allowed there.
- A message from Health is `askLead` with `about: { place: "health", of: <suggestion, rule or proposal id> | null, … }`. Text with `place: health` never goes through `orders::carry_out` ("Those are done" under Health closes nothing).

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
- `scratch/impl3/text/19.en.json` and `19.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/19.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/19.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/19-overview-criteria.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/task.md

##### B. Overview

| Element | Status | Notes |
|---|---|---|
| Goal paragraph, strong, 13/20, 72ch, right margin 60 | partial | `task/Overview.tsx` renders `detail.goal \|\| card.title`; no reading width of its own, `.main > article` max 760 (design 780) |
| Lead-written lines with ok/fail/bell/ring icon | **missing** | no field anywhere (§4.2). A computed fallback can be built from `card.line`, `checks`, `pullRequest`, `candidates`, waiting decision |
| Last line with "Answer" → filter All, newest first, scroll to the question; "Open the Flow" on a failed flow | missing | `setActivity` + scroll; `openTaskSubView(task,"flows",{step})` `task/taskViews.ts:63` |
| Two 24px icon buttons: chat "Ask the Lead about this, or say how it should read" (aria-pressed), more "Reword it, and more" | missing | icons `toolwindow-comments`/`comment-reply`, `more-horizontal` |
| Menu "Overview": head "Ask the Lead to reword it", Shorter / Plainer Words / More Detail (checked), Say How It Should Read…, Put the Lead's First Wording Back (only when reworded), Copy | missing | `ui/Menu` supports heading/checked |
| Ask form h32, chips, send 24; Esc closes, Enter sends | missing | new component; send key: trap 10.9 |
| Talk log under it, last 4, "is writing…", "Earlier, in Activity", Undo | missing | lines derive from messages about the overview (§4.4) |
| Stage texts (planned/building/failed/review/done, fallback) | missing | design copy in `design/work-board/canvas-source/logic/one.js`; planned/hold wording exists as `Agreed` `Overview.tsx:20-35` |
| Ticket not started: "Yours in Jira, not started. The team leaves it alone until you hand it over." + **Hand to Team** primary | partial | `TicketPage.tsx` Banner: heading "Yours in Jira, not started/in progress" + "Its 4 criteria become the task's checks." → one sentence, no box; `handOver` exists |
| Followed: "Ida Holm works on it. You follow it, and the team does not touch it." + **Stop Following** | partial | Banner "Ida Holm works on it. You follow it"; `stopFollowing` with Undo exists |


##### E. Acceptance criteria

| Element | Status | Notes |
|---|---|---|
| h2 "Acceptance criteria" / Done: "What works now"; "3 of 3 pass" / "1 of 3 pass, 1 failed" / "0 of 3 pass" | partial | `task/CheckList.tsx:141-171`, region "Checks"; "When this is done"/"What works now"/"Checks"; "2 of 3, 1 failed" |
| Row: icon 16, sentence ellipsis, faces, time | partial | faces `standing.ts:108 facesOf`; no time column (data `TaskCheck.atMs`) |
| Failed row **open** by default; opened rows list each agent's deed, tips "Opens Changes"/"Opens the flow" | partial | `didFor` `standing.ts:113` gives the lines; failed shows only the last deed below |
| "added by the Lead" + tip | missing | no origin on `TaskCheck`; derive: not matched by `criteriaOf(issue, task)` `ticketModel.ts:90` (matches same words only → a reworded criterion is wrongly "added") or add a field |
| Ticket: "They become the task's checks"; followed: no note | partial | `TicketPage.tsx:652-658` other notes ("checked by #52") |


##### 4.2 Overview text
Nothing named `overview` or `summary` exists on `TaskCard`, `TaskDetail` or `TaskRecord` (`fac/state.rs:267`). Nearest: `goal`, `card.line` (computed), `findings`, `TaskRecord.news`.
**Pattern to copy: the standup.** `Words{title,detail,ask,stand,at_ms}` (`fac/standup.rs:68`): `stand` is a fingerprint of the task's state, so stale words are dropped by themselves; `Asked{message,task,section,question}` ties a wish to its Lead message; `engine/standup.rs::{ask,write,answered}`; actions `StandupAsk/StandupWrite`; tool `board_standup` (`host/factory/tools.rs:414,965`); brief `prompts.rs:194,653`; permission rows `policy.rs:207,272,348`.
Shape needed on `TaskRecord` with `#[serde(default)]`: lines `{mark: ok|bad|you|none, text, action?}`, the Lead's first wording, tone, `stand`, `at_ms`, asked messages. Rewording = person's request → Lead → write; Undo and "Put the Lead's First Wording Back" are local swaps of stored text, no Lead turn.
Cost: one Lead turn per stage change unless the computed fallback is accepted between turns. Without a Lead, planned, or stale: fallback only.
`agents.askAside` (`shared/improve.ts`) could reword locally, but the owner asked for the Lead.


