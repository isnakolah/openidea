# Package 17: documents

Draw everything people and agents write in one reading type: tickets, comments and messages, with real tables whose columns can be sized and which open as wide as the window.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/shared/MessageText.tsx`
- `src/features/factory/shared/MessageText.module.css`
- `src/features/factory/shared/message-blocks.ts`
- `src/features/factory/shared/message-blocks.test.ts`
- `src/features/factory/shared/ui.tsx`
- `src/features/factory/shared/ui.module.css`

New files:
- `src/features/factory/shared/DocTable.tsx`
- `src/features/factory/shared/DocTable.module.css`
- `src/features/factory/shared/DocTable.test.tsx`
- `src/features/factory/shared/tableColumns.ts`
- `src/features/factory/shared/tableColumns.test.ts`
- `src/features/factory/shared/MessageText.test.tsx`
- `e2e/factory-documents.spec.ts`

Nobody else writes in these.

## Not yours, and limits

- Heuristics that reshape an agent's prose (`shaped()`, captions) stay for messages and are OFF for tickets and comments.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **TaskTicket**: `all/all-TaskTicket.png` · `wide/TaskTicket-1100.png` · `wide/TaskTicket-900.png`
- **TaskTable**: `all/all-TaskTable.png` · `wide/TaskTable-1100.png` · `wide/TaskTable-900.png`
- **TaskComment**: `all/all-TaskComment.png` · `wide/TaskComment-1100.png` · `wide/TaskComment-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/one.mjs (search `doc`, `tbl`)
- logic/one.js:3-31 (a ticket with everything in it), 81-153 (reading text, columns, blocks)
- src/css.mjs (`.doc`, `.tbl`)
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] `DocText`: 13/20, at most 72ch, `text-wrap: pretty` as a bonus; 8 px between blocks, 16 before and 4 after a heading; headings 13/600 with their level; lists with a right-aligned marker; quote with a 2 px edge and its author; code 12/18 mono on `--code-wash` with colours by the fence's language (`highlightInto` of `@/editor/lsp/markdown`), its language no longer dropped.
- [ ] Inline: bold, italic, `code`, links, @people (by their name when `people` knows the login), task and ticket keys as links: a ticket the team works on opens the task (`taskOfTicket`), else the ticket.
- [ ] File chips 24 px: icon, name, size; tooltip "Attached in Jira. Opens here".
- [ ] `DocTable`: frame radius 6 in `--border-content`, 12/18, sticky first column and head, number columns to the right, long text at least 168 px, row hover. A table without a head row has none, and its columns are named "Column 1"…
- [ ] Column edges: 7 px, `role="separator"`, `aria-label` "Width of State", tooltip "Drag to resize. Arrow keys work too", ±16 px, at least 56; the first drag pins every column; `col-resize` cursor for the whole window while dragging (as `database/Grid.tsx` does with its own code).
- [ ] "Expand the Table" (22 px, icon `expand`) at the end of the head row → `Dialog` as wide as the window allows: caption, "4 rows", Reset Widths, Copy (tab-separated), Close; Esc; focus back on the button. Its widths are its own. No dimmed background (DESIGN.md).
- [ ] Widths are kept while the window is open, by `id`.
- [ ] `lines={2}`: exactly two lines of the first paragraph, no half line.
- [ ] `message-blocks.ts`: heading level, code language, quote author, table head optional; `plainOf` writes names (`taskName`).
- [ ] `TaskRef`, `LinkedText`, `Links`, `CodeText` in `ui.tsx`: draw names, know cards that are set aside, link ticket keys too. `WrittenText` and `MessageText` keep their signatures and use the same parts.
- [ ] `--border-content` in all your CSS.

### Motion

- [ ] The dialog of a table fades in (140) and out (80). "Show All" of a long text uses `Fold`-like height, 220. Column drags move nothing else.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `MessageText.test.tsx`: every block of `DOCS` in `logic/one.js` with made-up content; a table without head; unknown language; a login without a name.
- [ ] `DocTable.test.tsx`: arrows on an edge, minimum, reset, copy, focus return.
- [ ] `tableColumns.test.ts`: which column is a number, which is long, over all rows.
- [ ] `message-blocks.test.ts` stays green but for level, language and `plainOf`.
- [ ] `e2e/factory-documents.spec.ts`: scenes `TaskTicket`, `TaskTable`, `TaskComment` in both themes, at 1440 and 900: nothing wider than the page but the table inside its own scroller.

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
- `scratch/impl3/text/17.en.json` and `17.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/17.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/17.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/17-documents.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/task.md

##### D. Document renderer (ticket, comments, messages)

Base: `shared/message-blocks.ts` (`blocksOf` `:323`, `spansOf` `:139`, `Block` `:20`) + `shared/MessageText.tsx` (`WrittenText` `:445`, `MessageText` `:384`).

| Element | Status | Differs |
|---|---|---|
| 13/20, 72ch, `text-wrap: pretty`; 8 between blocks, 16 before / 4 after a heading | partial | `MessageText.module.css`: line-height 18, `.blocks` max 640 |
| h3 13/600 | partial | `Block` heading has no **level** |
| Lists, right-aligned marker | partial | gap/marker width differ |
| Quote with 2px edge + "by" line | partial | quote exists; no author; panels arrive as quote with bold title |
| Code 12/18 mono on code-bg **with token colours** | partial | `code{text}` drops the fence's language; `highlightInto` exists in `@/editor/lsp/markdown` (used by `src/features/plugins/views/ContentMarkdown.tsx:3`) |
| File chips h24 icon + name + **size**, "Attached in Jira. Opens here" | partial | `FileChip`: no size; opens in the browser, tip "Open it where it is attached" |
| Inline: bold, @mention, `#n`, KEY, `code` | partial | keys link only when known → `factory.ticket.open`; mention shows the Jira **login** (`[~user]` → `@user`) |
| Table: r6 frame, 12/18, sticky first column, number columns right, long text min 168, hover row | partial | `.written .table`: 12/16, nowrap, no sticky, no alignment by content |
| Column grips: 7px `role=separator`, `Width of <h>`, "Drag to resize. Arrow keys work too", ±16, min 56 | missing | new; no shared helper in `src/ui` (`Splitter` is for panels). Own drags exist in `src/features/database/Grid.tsx:996` (`lockDragCursor("col-resize")`) and the VCS log; features may not import each other |
| "Expand the Table" 22px in the sticky last header cell | missing | icon `expand` missing |
| Table dialog: caption, "4 rows", Reset Widths, Copy (tab-separated), Close, Esc; widths kept apart from inline | missing | `src/ui/Dialog.tsx` (portal, focus trap, focus return). DESIGN.md:293 says dialogs **never dim** the workbench; design has a 32 % backdrop → follow DESIGN.md |
| Empty header row (wiki tables without `\|\|` header) | missing | wiki.rs writes an empty GFM header row; must render as no header, dialog/grips need another label |


##### 4.1 How the ticket body reaches the UI
Jira Server/DC REST v2. **Wiki markup → GFM Markdown in Rust** (`crates/ide-jira/src/wiki.rs::wiki_to_markdown`), not ADF, not HTML. `JiraIssue{description, descriptionWiki, descriptionLossy, whatAndWhy, acceptance[], questions[], sections[{heading,level,markdown}], …}`; comments `JiraComment.markdown`.

Conversion today: headings → `#…`; nested lists; `{code:lang}` → fenced with lang; `{noformat}` → fence `noformat`; `{quote}`/`bq.` → `>`; `{panel:title=…}` → quote with bold title; info/note/warning/tip → quote starting **Info** etc.; tables → GFM; `[~user]` → `@login`; images → `![](file)`; `[^file]` stays as text; `[label|^file]` → link `(^file)`.
Lossy: colours dropped; `|` in a cell not escaped; multi-line cells unsupported; header cells inside a row flattened; table without header → empty header row; `{expand}`, `{toc}`, `{anchor}`, `\\` line breaks pass through as text.

Rendered today three ways: `WrittenText` (task page's Jira text, comments), `useMarkupHtml` + `dangerouslySetInnerHTML` (ticket page), plain `MessageText` (messages).
**One renderer needs:** heading level, code language + highlighter, quote author / panel tone, table component, file chip fed by `JiraAttachment{filename,size,url,mimeType}`, login → display name map (the dossier has assignee, reporter, comment authors), empty header rows, line breaks. `shaped()`/caption heuristics (`message-blocks.ts:384`) reshape an agent's prose; the ticket must be rendered **without** them.


