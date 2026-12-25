# Package 23: chat

Dock the chat of a task under its page: pills say where the words go, a comment can be attached, and question and answer stand right above the box until they are closed and become rows of the activity.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/task/ActivityBox.tsx`
- `src/features/factory/task/ActivityBox.module.css`
- `src/features/factory/task/TicketBox.tsx`
- `src/features/factory/task/TicketBox.module.css`
- `src/features/factory/task/askLine.ts`
- `src/features/factory/task/askLine.test.ts`
- `src/features/factory/shared/WriteBox.tsx`
- `src/features/factory/shared/WriteBox.module.css`
- `src/features/factory/shared/improve.ts`
- `src/features/factory/shared/improve.test.ts`

New files:
- `src/features/factory/task/Exchange.tsx`
- `src/features/factory/task/Exchange.module.css`
- `src/features/factory/task/exchange.ts`
- `src/features/factory/task/exchange.test.ts`
- `src/features/factory/task/Attached.tsx`
- `src/features/factory/task/ActivityBox.test.tsx`
- `e2e/factory-chat.spec.ts`

Nobody else writes in these.

## Not yours, and limits

- `WriteBox` is used by reviews and design too: new looks by props, old ones unchanged.
- The send key stays the person's setting (`useSendKey`).

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **TaskChat**: `all/all-TaskChat.png` · `wide/TaskChat-1100.png` · `wide/TaskChat-900.png`
- **TaskChatWriting**: `all/all-TaskChatWriting.png` · `wide/TaskChatWriting-1100.png` · `wide/TaskChatWriting-900.png`
- **TaskChatAnswer**: `all/all-TaskChatAnswer.png` · `wide/TaskChatAnswer-1100.png` · `wide/TaskChatAnswer-900.png`
- **TaskChatJira**: `all/all-TaskChatJira.png` · `wide/TaskChatJira-1100.png` · `wide/TaskChatJira-900.png`
- **MotionChat**: `motion/page-chat-1.png` · `motion/page-chat-2.png` · `motion/page-chat-close.png` · `all/all-MotionChat.png`
- **MotionAttach**: `motion/page-attach.png` · `all/all-MotionAttach.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/one.mjs (search `ob.`)
- logic/one.js:33-41, 154-402 (`boxHint`, `boxTip`, `oAnswer`)
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Docked: at the bottom of the column, a line above, at most 780 px, padding 8/24/12; `data-activity-box` stays.
- [ ] Pills Team, Jira, Pull request: only what exists, none with one. A ticket that is only followed or has no card: Jira only. The pill follows what is attached.
- [ ] Hint of two or three words with the whole sentence in the tooltip: "To the Lead", "To the Builder", "As you", "To Ida Holm" (tooltips as on the canvas; for a Jira reply name the person: Jira has no threads).
- [ ] Placeholders: "Write to the team about CRT-733, or @ someone", "Comment in CRT-733", "Comment on the pull request", with an attachment as on the canvas.
- [ ] Attached: a row above the box with icon, who, first words, × "Remove Esc"; Esc drops it, then leaves the box. Kept with the draft per page.
- [ ] Send to the team = `askInTask` (with `about` when something is attached), to Jira or the pull request = `postNow`, at once, with the notice and Undo.
- [ ] Exchange over the box (at most 340 px, own scroll): your words, "Lead is writing" with `Dots` (state from `deliveries`), the answer, what it will do as chips, a drafted reply with "Post in CRT-733" and "Edit First" (puts it into the box), afterwards "Posted in CRT-733 as you". × "Close. It becomes a row in Activity". It comes back when the page is opened again while the answer is not there yet.
- [ ] Not delivered (Lead away, limit): the reason in words; the text is not lost.
- [ ] Mention list, files, pictures by paste, Improve With Claude, the Lead's draft for a comment ("Lead Drafts It") stay, as icons in the box.
- [ ] `TicketBox.tsx` becomes part of this chat; its file may go when nothing imports it.
- [ ] Draft per page and per destination as today.

### Motion

- [ ] Your words leave the box and go to their place above it (280, `from: "chat"`), the box is empty and usable at once; the answer is read in (`say`), chips after it; closed, the exchange goes up into Activity; attaching brings the comment down. The box's own height follows its text without animation while typing.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `exchange.test.ts`: queued, picked up, answered, passed on, blocked, not delivered.
- [ ] `ActivityBox.test.tsx`: pills, preselection by attachment, Esc order, draft kept over a page change, undo of a post.
- [ ] `askLine.test.ts`, `improve.test.ts` stay.
- [ ] `e2e/factory-chat.spec.ts`: scenes `TaskChat`, `TaskChatWriting`, `TaskChatAnswer`, `TaskChatJira`, `MotionChat`, `MotionAttach`; keyboard only; 900 px with the Lead open; light.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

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

### C5. Posting at once
```ts
act({ type: "commentPostNow", task: number, source: TaskCommentSource, text: string, replyTo: string | null })   // Option fields may be null
commands.jiraAddComment(baseUrl: string | null, key: string, markdown: string): JiraComment
commands.jiraDeleteComment(baseUrl: string | null, key: string, id: string): null
```
- `CommentPostNow` posts in Jira or on the pull request as the person, without waking the Lead. The receipt's `made` is the id of the comment (`TaskComment.id`). Undo is the existing `commentDelete { task, comment }`.
- `jira_add_comment` answers the comment now (was nothing). Both are for a ticket without a card.
- `replyTo` in Jira: a new comment on the ticket (Jira has no threads); the page nests it. In Azure DevOps: a real reply.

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

### C17. Notices (16)
```ts
notify({ level: "info" | "warning" | "error", title, body?, actions?: [{ label, run, undo?: boolean }], key?, tone?: "ok", sticky? })
```
- Tone: `ok` when `tone: "ok"` or an action has `undo: true`; else from the level. Info leaves after 8 s, with Undo after 12 s. A warning or an error stays until handled.
- One short sentence with a full stop as `title`: "CRT-733 is set aside." No body for a plain result. One action besides Undo at most: it is shown as text in the notice.
- So: use `warning` only for what the person has to act on. A mere hint is `info`.
- Only send Undo when it really puts everything back.

### C16. New icons and faces (15)
```ts
<Icon name="hourglass" /> "expand" "gauge" "idea" (outline bulb) "pulse" "done-small" "failed-small" (10 px marks) "role-committer"
// src/ui/RoleFace.tsx — moved from features/factory/shared/RoleFace.tsx, which re-exports it
export function RoleFace(p: { role: Role | "person"; size?: number; title?: string }): JSX.Element;
```
- `hourglass` = somebody or something is waited for. `clock` = a time. Do not mix them.
- Check the exact component and names in `src/ui/icons.tsx` (how other icons are used there wins over this sketch).

### C1. The role Committer
```ts
// Role gains: "committer"
```
- `Role::Committer` is added after `Builder` in the enum. JSON name `"committer"`. Shown name "Committer" (zh "提交员"), short code `C`, icon `role-committer`.
- It has one place, never more. Defaults for a new team and for an old team that has none: count 1, provider `claude`, model `claude-sonnet-5-6`, effort `high`, fallback `["claude-haiku-5-5"]`, when "Every hand-over", responsibility "Sorts what a hand-over changed, leaves out what the task did not need, and writes the commits.", no tools.
- It never holds a task, has no session of its own and no worktree. It is a check at the hand-over, inside the Builder's own tool call.
- Every exhaustive `match` on `Role` needs an arm (rule: it edits nothing, sees what a Reviewer sees, can not be messaged as a holder; `@Committer` goes to the Lead). Sites: `policy.rs:391` (01) · `usage.rs:161` (04) · `health.rs:304` (03) · `engine/talk.rs:263, 696` (02) · `engine/team.rs` ROLES, `engine/work.rs:1481, 1491` (11) · `H/craft.rs:26, 124`, `H/permit.rs:398, 731`, `H/prompts.rs:25` (05) · `H/runner.rs:2510` role_id (08). TypeScript `Record<Role, …>`: `board/BrowserView.tsx:43` (40) · `task/ActivityBox.tsx:44` (23) · `task/standing.ts:27` (19) · `setup/Review.tsx:14` (32) · `sample/people.ts:10`, RoleFace (15) · `place/Conversation.tsx:39` (31) · `manage/healthWords.ts:186` (25) · `manage/team.ts:5, 15` (28).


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
- `scratch/impl3/text/23.en.json` and `23.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/23.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/23.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/23-chat.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/task.md

##### G. Docked chat

| Element | Status | Notes |
|---|---|---|
| Docked to the column's bottom, border-top, 780 wide, 8/24/12 | partial | `ActivityBox` + `WriteBox` float (r10 card, max 712, no dock line) |
| Destination **pills** Team / Jira / PR (only what exists; none with one) | partial | menu button `Where` `WriteBox.tsx:120`; logic done: `destinationsOf`, `Destination` `activityState.ts` |
| Hint in 3 words + tooltip: "To the Lead"/"To the Builder"/"As you"/"To Ida Holm" | partial | "No @ goes to the Lead", "Posts in Jira as you, after the team has checked it" |
| Placeholders | partial | "Leave a comment, or @ someone on the team" → "Write to the team about CRT-733, or @ someone"; "Comment on KEY in Jira" → "Comment in CRT-733"; "Comment on pull request N" → "Comment on the pull request" |
| Attachment row above (reply icon, who, text, × "Remove Esc"), Esc drops it, preselects the destination | missing | slot exists: `WriteBoxProps.over`; state belongs in `TaskActivityState` |
| Live exchange over the box: your line, "Lead is writing…", answer, chips, drafted reply with "Post in CRT-733" + "Edit First", "Posted in CRT-733 as you"; close "Close. It becomes a row in Activity" | missing | data exists (§4.4) |
| Jira/PR comment goes out **at once**, notice "Posted in Jira as you." + Undo | missing for tasks | today `commentWrite`/`commentReply` = draft, the Lead checks, the person posts. Ticket page posts at once without Undo (`TicketBox.tsx`) |
| Send 24 accent; Enter / Shift+Enter / Esc | partial | `useSendKey` honours the user's setting: keep |
| Mention list, attach files, Improve With Claude | app only | keep (§5) |


##### 4.4 Question and answer in the chat
- `act({type:"post", task, text, replyTo, proof, pin})` → `receipt.message` = id of the person's message. Without `@` it is delivered to the Lead.
- `Message.deliveries[]`: `state` queued → pickedUp → answered/blocked/passedOn/notDelivered, `answer` = **id of the answering message**; that message has `replyTo` = the question. So "Lead is writing…" = queued/pickedUp, the answer = `deliveries[].answer`.
- **No streamed text**: the answer appears whole.
- `replyTo` must be a message of the same task ("An answer belongs in the conversation of its question"). A question about a **comment**, a **history row** or the **overview** cannot use it. `Message.about: TalkAbout{label,task,ticket,file,quote:TalkQuote{label,text,task}}` exists, but only `askLead` fills it, and `askLead` writes to the *project* talk (`task: null`), so the exchange would not show on this page. `post` needs an optional `about` (§7).
- A drafted answer to a comment: `TaskComment.draft{by,text,checked,postingMs,failed}` + `requests[]` (ids of the Lead messages about it).
- The live block is view state (which question is open above the box), not data.

##### 4.5 Posting a comment and replying under one
| | Jira | Azure DevOps |
|---|---|---|
| New | `ide_jira::comment::post → JiraComment` (task path) / `jira_add_comment → ()` (ticket path) | `thread_create`, no file/line |
| Reply | **no threads in Jira Server: a plain new comment on the ticket**; it is nested only in the factory's own record | real reply `thread_reply` |
| Delete / edit | `comment::delete/edit` exist, reachable by `commentDelete/commentEdit` for a card | same |

Flow for a card: `commentReply`/`commentWrite` store a **draft and wake the Lead to check it** (`fac/engine/comments.rs` `draft` → `ask_lead`), then `commentPost` sends. `postOnPullRequest` (`shared/comments.ts:97`) already does write + post at once and returns `receipt.made`.
Undo = delete outside: Jira may have mailed watchers already, and it needs delete rights.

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


