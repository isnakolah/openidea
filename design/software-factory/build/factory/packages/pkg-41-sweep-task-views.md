# Package 41: sweep-task-views

Bring Review, Checks, Flows, Usage and the proof pages up to the same names, lines and quiet page changes, with the shared rows of this round looking right inside them.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/task/ReviewAside.tsx`
- `src/features/factory/task/ReviewBox.tsx`
- `src/features/factory/task/ReviewFindings.tsx`
- `src/features/factory/task/ReviewPage.module.css`
- `src/features/factory/task/ReviewPage.test.tsx`
- `src/features/factory/task/ReviewPage.tsx`
- `src/features/factory/task/ReviewTalk.tsx`
- `src/features/factory/task/ReviewThreads.tsx`
- `src/features/factory/task/review.ts`
- `src/features/factory/task/review.test.ts`
- `src/features/factory/task/reviewActions.ts`
- `src/features/factory/task/ChecksPage.tsx`
- `src/features/factory/task/checks.module.css`
- `src/features/factory/task/checks.test.tsx`
- `src/features/factory/task/checksActions.ts`
- `src/features/factory/task/checksModel.ts`
- `src/features/factory/task/CodeLines.tsx`
- `src/features/factory/task/CoveragePane.tsx`
- `src/features/factory/task/coverage.ts`
- `src/features/factory/task/coverage.test.ts`
- `src/features/factory/task/Flows.module.css`
- `src/features/factory/task/FlowsPage.tsx`
- `src/features/factory/task/FlowsPage.test.tsx`
- `src/features/factory/task/flowActions.ts`
- `src/features/factory/task/flowActions.test.ts`
- `src/features/factory/task/flowRuns.ts`
- `src/features/factory/task/flows.ts`
- `src/features/factory/task/flowsPlace.ts`
- `src/features/factory/task/flowsView.ts`
- `src/features/factory/task/ProofContent.tsx`
- `src/features/factory/task/ProofPage.tsx`
- `src/features/factory/task/proof.module.css`
- `src/features/factory/task/proof.ts`
- `src/features/factory/task/RowPane.tsx`
- `src/features/factory/task/TestsTree.tsx`
- `src/features/factory/task/UsagePage.module.css`
- `src/features/factory/task/UsagePage.tsx`
- `src/features/factory/task/UsagePage.test.tsx`
- `src/features/factory/task/UsageTrace.tsx`
- `src/features/factory/task/usage.ts`
- `src/features/factory/task/usage.test.ts`
- `src/features/factory/task/usageActions.ts`
- `src/features/factory/task/usageView.ts`
- `src/features/factory/task/usageWords.ts`
- `src/features/factory/task/surface.ts`
- `e2e/factory-review.spec.ts`
- `e2e/factory-checks.spec.ts`
- `e2e/factory-flows.spec.ts`
- `e2e/factory-usage.spec.ts`
- `e2e/unifiedDiffGutter.spec.ts`
- `src/features/factory/task/checksModel.test.ts`
- `src/features/factory/task/flows.test.ts`

New files:
- none

Nobody else writes in these.

## Not yours, and limits

- No new behaviour. `CommentCard`, `CommentThread`, `WriteBox`, `DocText` belong to 22, 23, 17: if they look wrong here, say it in your report.

## What it must look like and do

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/review.mjs, src/checks.mjs, src/flows.mjs, src/usage.mjs
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Every site of the table below in your files: names, `withNames`, renamed keys.
- [ ] `var(--border-content)` in all your CSS.
- [ ] `openTaskSubView` targets from the task page still work: a step, a check, a file.
- [ ] Reviewer who has not voted: hourglass.
- [ ] Usage page: Limits link opens the section (`openSection("limits")`).
- [ ] Checks and Flows: diffs and texts that hold a secret stay masked as the host sends them.
- [ ] The page's own "Properties" of a pull request review stays.

### Motion

- [ ] Each page fades as a whole (`page`, 140); a check that turns to passed is drawn (220); nothing else moves.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `ReviewPage.test.tsx`, `checks.test.tsx`, `FlowsPage.test.tsx`, `UsagePage.test.tsx` :150, and the model tests.
- [ ] `e2e/factory-review.spec.ts`, `factory-checks.spec.ts`, `factory-flows.spec.ts` :86, `factory-usage.spec.ts` :146, `unifiedDiffGutter.spec.ts`: names; still green otherwise.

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
- `scratch/impl3/text/41.en.json` and `41.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/41.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/41.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/41-sweep-task-views.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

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


##### Factory rules to switch from `--border` (135 uses in 36 files)

- **board/BrowserView**: 18 `.bar`; 145, 309 `.beside`; 169 `.steps li`
- **board/board**: 35 `.space`; 110 `.lane`; 223 `.rail`
- **board/card**: 9 `.card`
- **board/lead**: 54 `.plan`; 98 `.planFacts`; 248 `.facts > li`; 330 `.events`
- **board/plan**: 58 `.scroll`; 106 `.met`; 197 `.rows`; 201 `.rows > li`; 277 `.change`; 286 `.apart`
- **board/quit** 48 `.notes`; **board/resume** 76 `.tasks td`; **board/team** 208 `.events > li`; **board/work** 15 `.bar`
- **board/standup**: 208 `.rule`; 223 `.item + .item`; 421 `.dock`
- **design/Book** 138 `.detail`; **design/Design** 30 `.bar`, 83 `.list`, 208 `.narrow .group + .group`; **design/Versions** 17 header, 66 footer
- **design/WorkDesign**: 59, 636 `.list`; 137 `.head`; 410 `.change`; 511 `.notes li`
- **manage/Health**: 151 `.tiles > div`; 249 `.rows`; 254 `.rows > li + li`; 412, 425, 518 `.evidence`
- **manage/manage**: 26, 898 `.columns > nav`; 250 `.rows > li + li`; 292 `.box`; 327 `.table td`; 549 `.filters`; 570 `.hits`; 649 `.preview > header`; 673 `.memoryFoot`; 871 `.record > li + li`; 919 `.exchange > button`
- **place/place** 89, 129 `.tile` header, footer; **place/worktreeBar** 8 `.bar`
- **setup/setup**: 71 `.foot`; 138 `.section > header`; 174 `.rows > li + li`; 272 `.found`; 280 `.list`; 567 `.limit`; 598 `.table td`; 766 `.assume + .assume`; 847 `.box`; 875 `.band`
- **shared/CommentCard**: 6 `.card`; 24 `.header`; 193 `.footer`
- **shared/Message**: 124 `.event::before/::after`; 290 `.thumb`; 660 `.saySoft`
- **shared/MessageText**: 118 `hr`; 219 `.table td`; 307 `.written pre`; **shared/WriteBox** 160 `.chips > li`
- **task/Brought**: 82 `.diff, .run`; 155 `.code`; 250 `.fact`; **task/JiraText**: 5, 69, 84
- **task/Flows**: 21 `.toolbar`; 54 `.notice`; 78, 527 `.side`; 209 `.covered`; 330 `.checks li`; 385 `.code`
- **task/Properties**: 10, 161 `.properties`; 24 `dl + dl`; **task/TaskHeader**: 9 `.header`; 88 `.tree`
- **task/ReviewPage**: 53 `.head`; 98 `.tree`; 154 `.ticket`; 199 `.problem`; 235 `.box`; 251 `.finding + .finding`; 362 `.own`; 377 `.send, .done`; 475, 480, 683 `.aside`
- **task/TicketPage**: 43 `.head`; 128, 149 `.aside`; 198 `.banner`; 256 `pre`; 272 `th, td`; 292 `.rows > li`; 340 `.nothing`
- **task/UsagePage**: 128 `.tile`; 183 `.box`; 492 `.turns`; 641 `tbody tr`; 647, 652 `.trace`
- **task/changes**: 15 `.about`; 135 `.card[data-source="pullRequest"]`; 148 `.head`; **task/checkList**: 34, 38 `.list`; **task/task**: 321 `.fileBody`; 471 `.linkLog li`
- **task/checks**: 30 `.toolbar`; 106 `.list`; 358 `.code`; 418 `.proof`; 451 `.columns`; 500 `.unmeasured`; 570 `.list, .table`
- **sample/kindsTwo**: 63, 95 (fixture page, leave or switch)

A plain replace of `var(--border)` by `var(--border-content)` under `F/**/*.css` does all of it. `var(--border-…)` names are not matched because of the closing bracket. Lines that `src/ui` primitives draw on these pages (inputs, buttons, tables) keep the IDE's tokens.

---



## Addendum from the orchestrator (binding)

- `e2e/factory-changes.spec.ts` near line 156 still looks for the old placeholder of the message box; package 23 (chat, on disk; `factory/reports/23-chat.md`) changed it. If that spec is in your files, correct it; if it is package 34's, say so in your report under "For package 34".
- Before you write, list `factory/reports/` and read `factory/build-log.md`: every line that names your package or a file of yours is yours to do.
- From package 22 (rows, on disk; `factory/reports/22-rows.md`): `ReviewPage.tsx` near line 161 says "Open in Azure DevOps"; the rows say "Open on the Pull Request": use that wording and key. In `e2e/factory-review.spec.ts` near line 79, "More for This Comment" becomes "More About This Comment". Comments in a pull request review stay framed cards with the reply box under the comment (no chat box there): check them against the pictures.
- The person's order of 23 Dec: a project that already has a factory made by the previous version must open in the new version and simply work (package 46, `pkg-46-migration.md`). In your files, never assume a field the previous version did not store is present: an older task, question, comment or setting shows a sensible value, never a crash, an empty box, "undefined", a negative number or a date of 1970. Package 46 may leave exact changes for you under your number in `reports/46-migration.md`: read it before you finish if it exists.
- From package 34 (on disk; "For package 41" in `factory/reports/34-changes-commit.md`): the diffs of tries and of unfinished work build their paths from the project folder, so in a project that is a subfolder of its repository they are not found. Fix them through 34's `useTops` (`src/features/factory/task/commit/tops.ts`) at the files and lines that report lists; test with a project below its repository.
