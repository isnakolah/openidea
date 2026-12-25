# Package 22: rows

Draw a message and a comment as one flat row: a face, a name, the text, its state as one icon, and two buttons for everything else.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/shared/Message.tsx`
- `src/features/factory/shared/Message.module.css`
- `src/features/factory/shared/Message.test.tsx`
- `src/features/factory/shared/CommentCard.tsx`
- `src/features/factory/shared/CommentCard.module.css`
- `src/features/factory/shared/CommentCard.test.tsx`
- `src/features/factory/shared/CommentThread.tsx`
- `src/features/factory/shared/CommentThread.module.css`
- `src/features/factory/shared/comments.ts`
- `src/features/factory/shared/comments.test.ts`
- `src/features/factory/shared/decide.ts`
- `src/features/factory/shared/decide.test.ts`
- `src/features/factory/shared/hostWords.ts`
- `src/features/factory/shared/hostWords.test.ts`
- `src/features/factory/shared/hostSentences.ts`
- `src/features/factory/task/Brought.tsx`
- `src/features/factory/task/Brought.module.css`
- `src/features/factory/task/snippet.ts`
- `src/features/factory/task/snippet.test.ts`
- `src/features/factory/task/doing.ts`
- `src/features/factory/task/took.ts`
- `src/features/factory/shared/mentions.ts`
- `src/features/factory/shared/mentions.test.ts`
- `src/features/factory/shared/voice.ts`
- `src/features/factory/shared/voice.test.ts`
- `src/features/factory/shared/Unread.tsx`
- `src/features/factory/shared/unread.module.css`
- `src/features/factory/shared/FileLabel.tsx`
- `src/features/factory/shared/FileLabel.module.css`
- `src/features/factory/shared/FileLabel.test.tsx`
- `src/features/factory/shared/attachments.ts`

New files:
- none

Nobody else writes in these.

## Not yours, and limits

- Review threads and the Changes page use `CommentCard` and `CommentThread` too: they must look right with the flat row or keep a frame through a prop.
- Keep the regexes and keys of `hostSentences.ts`: they match the English record.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **Task**: `all/all-Task.png` · `wide/Task-1100.png` · `wide/Task-900.png`
- **TaskComment**: `all/all-TaskComment.png` · `wide/TaskComment-1100.png` · `wide/TaskComment-900.png`
- **TaskChatJira**: `all/all-TaskChatJira.png` · `wide/TaskChatJira-1100.png` · `wide/TaskChatJira-900.png`
- **MotionAttach**: `motion/page-attach.png` · `all/all-MotionAttach.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/one.mjs, src/comments.mjs
- logic/comments.js:52-154
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Row: face 20, name 600, time, source label ("Jira", "Pull request 8768"), file:line chip, state icon at the right (blue dot New, bell Waits for you, check Answered / Read by the Lead / Resolved, each with a tooltip), a 2 px left edge for what is new.
- [ ] Hover or focus shows two buttons, their room is kept: "Reply or Ask About It" (→ `attach`) and more "More About This Comment": Copy Text, Open in Jira / on the Pull Request, Copy Link, and today's Resolve / Reopen, thread status, Like, Edit, Delete, Send to the Team, Add as Criterion, Make This a Linked Task.
- [ ] Text with `DocText`, long ones folded: "Show All" with what else it holds ("and a table, 3 steps"), "Show Less".
- [ ] Result chips under the text ("OrderService.cs +4 −1", "step 4 failed", "Left out 5 files") that open Changes, Checks, Flows; no whole diffs in the row.
- [ ] Replies: face 16, 1 px edge, oldest first. A drafted reply: frame, "Post in CRT-733" primary, "Edit First", more (Post and Resolve, Discard); failed: the reason stays visible.
- [ ] A message that was not delivered or is blocked says so in words, not only by an icon.
- [ ] `comments.ts`: `postNow(task, source, text, replyTo)` with the notice "Posted in Jira as you." + Undo (deletes it again); `sendReply` and friends stay.
- [ ] Every name through `taskName`/`withNames` after `worded`. Hourglass instead of `clock` where something is waited for.
- [ ] `decide.ts` keeps its regex and builds the label with the name.
- [ ] `hostWords.ts`, `hostSentences.ts`: English → catalog for the new sentences of 02, 03, 05, 08, 10, 11 (their briefs are in `scratch/impl3/`; at least the sentences quoted in the contracts and in PLAN.md).

### Motion

- [ ] `mo("note:<id>", "row")` on every row; the comment that is attached travels to the box (`to: "chat"`), an answer is read in; a state icon that turns to a check is drawn.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `CommentCard.test.tsx`, `Message.test.tsx`, `comments.test.ts` rewritten where the look changed, every action asserted in its new place.
- [ ] `hostWords.test.ts` stays green; new sentences in English and Chinese.
- [ ] An undelivered message is found by its words.
- [ ] Both buttons reachable by Tab, menu by keyboard, focus back.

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
- `scratch/impl3/text/22.en.json` and `22.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/22.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/22.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/22-rows.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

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


##### 4.5 Posting a comment and replying under one
| | Jira | Azure DevOps |
|---|---|---|
| New | `ide_jira::comment::post → JiraComment` (task path) / `jira_add_comment → ()` (ticket path) | `thread_create`, no file/line |
| Reply | **no threads in Jira Server: a plain new comment on the ticket**; it is nested only in the factory's own record | real reply `thread_reply` |
| Delete / edit | `comment::delete/edit` exist, reachable by `commentDelete/commentEdit` for a card | same |

Flow for a card: `commentReply`/`commentWrite` store a **draft and wake the Lead to check it** (`fac/engine/comments.rs` `draft` → `ask_lead`), then `commentPost` sends. `postOnPullRequest` (`shared/comments.ts:97`) already does write + post at once and returns `receipt.made`.
Undo = delete outside: Jira may have mailed watchers already, and it needs delete rights.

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


### From inventory/shared.md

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



## Addendum from the orchestrator (binding): sentences from package 04

Package 04 added nine host sentences that your rows must show in the page's words. They are listed in `factory/reports/04-limits-engine.md`. Add each to your host-sentence table and your text fragments (English and Chinese), with a test that none falls through unmapped.
- Package 03 (rules engine) also added host sentences for your table: listed in `factory/reports/03-rules-engine.md`. Same duty: map each, both languages, tested. Before you finish, list every file in `factory/reports/` and take the host sentences of each backend report (01 to 13) the same way.
