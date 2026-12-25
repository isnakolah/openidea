# Package 16: notices

Show a notice where the path of the file was: one line that says what happened, with Undo or one action, in the bar's own colours. What only informs leaves by itself; what needs the person stays until it is handled.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/workbench/StatusNews.tsx`
- `src/workbench/StatusNews.module.css`
- `src/workbench/StatusNews.test.tsx`
- `src/workbench/newsModel.ts`
- `src/workbench/notificationStore.ts`
- `src/workbench/notificationStore.test.ts`
- `src/workbench/StatusBar.tsx`
- `src/workbench/StatusBar.module.css`
- `src/workbench/StatusBar.test.tsx`
- `src/workbench/Workbench.test.tsx`
- `src/features/factory/board/notify.ts`
- `src/features/factory/board/notify.test.ts`
- `e2e/statusNews.spec.ts`
- `e2e/notificationBalloonLayout.spec.ts`

New files:
- none

Nobody else writes in these.

## Not yours, and limits

- Do not change what Settings › Notifications decides per group: it wins.
- The keys and texts other files pass to `notify` are theirs.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **Notice**: `all/all-Notice.png` · `wide/Notice-1100.png` · `wide/Notice-900.png`
- **NoticeWarn**: `all/all-NoticeWarn.png` · `wide/NoticeWarn-1100.png` · `wide/NoticeWarn-900.png`
- **NoticeError**: `all/all-NoticeError.png` · `wide/NoticeError-1100.png` · `wide/NoticeError-900.png`
- **NoticeLight**: `all/all-NoticeLight.png` · `wide/NoticeLight-1100.png` · `wide/NoticeLight-900.png`
- **NoticeNarrow**: `wide/NoticeNarrow-1100.png` · `wide/NoticeNarrow-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/shell.mjs:176-202
- logic/core.js:132-139, 205-223
- boards-notice.mjs
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Place: first at the left of the status bar; `editor.breadcrumbs` and `factory.crumbs` are hidden while a notice shows and fade back in 140 ms. The items at the right never move.
- [ ] Box: 22 px high, padding `0 2px 0 7px`, radius 6, gap 6, island background, 1 px inset `--border-content`; icon 14 in the tone's colour, bold head (600) then text in `--fg-secondary`; without a head the text in `--fg`. No tint, no stripe.
- [ ] Tone `ok` (check) when `tone: "ok"` or an action has `undo`; `fixing` and `fixed` stay as today.
- [ ] Undo as link text; else the first action as link text (it closes the notice, then runs); "Fix with Claude" as text.
- [ ] Place of a problem (`WaitingList.cs:31`): its own button, mono 12, link colour, tooltip "Open WaitingList.cs:31".
- [ ] "1 of 3" muted, tooltip "Show the next one. All of them are in Notifications". ✕ "Dismiss" closes only this one; the next takes its place. The action `workbench.news.hide` stays and hides all.
- [ ] 8 s, 12 s with Undo; warnings and errors until handled, also when they are kept in Notifications (the 5 minutes rule goes). Pointer or focus on it stops the clock; a window in the background too.
- [ ] A click on the words still opens Notifications (the only way to a long body). `role="status"`, errors `role="alert"`; the attribute `data-status-news` stays.
- [ ] Narrow: the words give way first (min 24 px), then the head (min 40 px); place, action, count and ✕ keep their size; the whole text is in the tooltip. Follow this rule and not the canvas CSS.
- [ ] `board/notify.ts`: a question of the team → `warning`, "Answer", named with `taskName`; new: "Memory is at its limit" / "2 starts wait until something stops." / Open Limits when the line goes from empty to not empty (key `factory.limit`, taken back when it is empty); no notice for "Copied" or for a comment that arrives.
- [ ] Moved tickets, set aside and so on: one sentence with a full stop.

### Motion

- [ ] Comes: `clip-path: inset(0 100% 0 0 round 6px)` → `inset(0 round 6px)` and opacity, 220 ms, only for a new one; stepping with "1 of 3" changes the words without it. Nothing beside it moves.
- [ ] Leaves: fades 80 ms.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `StatusNews.test.tsx`: the action inline, Dismiss one of three, tones, tooltip; adapt :58, 63-73, 158, 176, 202, 207.
- [ ] `notificationStore.test.ts`: 8 s, 12 s, never for a warning and an error, a group set to "none".
- [ ] `StatusBar.test.tsx`: order at the left, crumbs come back.
- [ ] `notify.test.ts`: the limit notice comes once and goes.
- [ ] `e2e/statusNews.spec.ts`: scenes `Notice`, `NoticeWarn`, `NoticeError`, `NoticeNarrow` at 1440, 1000 and 900: the place and buttons are whole, the words are cut.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

### C17. Notices (16)
```ts
notify({ level: "info" | "warning" | "error", title, body?, actions?: [{ label, run, undo?: boolean }], key?, tone?: "ok", sticky? })
```
- Tone: `ok` when `tone: "ok"` or an action has `undo: true`; else from the level. Info leaves after 8 s, with Undo after 12 s. A warning or an error stays until handled.
- One short sentence with a full stop as `title`: "CRT-733 is set aside." No body for a plain result. One action besides Undo at most: it is shown as text in the notice.
- So: use `warning` only for what the person has to act on. A mere hint is `info`.
- Only send Undo when it really puts everything back.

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

### C8. Limits, waiting starts, access
```ts
// UsagePart gains (optional, absent from an older host): agentsCpu?: number | null; agentsMemoryGb?: number | null
// WaitingStart gains (optional, absent from an older host): id?: string | null; yours?: boolean; config?: string | null; place?: string | null
act({ type: "giveBackAccess", grant: string })   // Option fields may be null
commands.factoryStartNow(id: string): null
```
- IDE column = parts with `place: "ide"` + the `agents*` numbers of every other part. Project column = every other part without its `agents*` numbers. The sum equals the total by construction; the total never comes from adding.
- `agents*` count the agent's own process and the helpers it started for itself as far as the process tree tells; what it builds, tests and runs is the project's.
- `yours` = a start of the person that waits at a limit. `config` = its configuration name, `place` = "orders" or the task's name as `#52`. `factory_start_now` lets that one start past the limit, once. "Do Not Start" cancels the `RequestId` of `run_start` (`cancel_request`).
- Your start stands before the agents' starts that wait, never before one that has begun.
- `GiveBackAccess` undoes `revokeAccess` with the grant's old end, when that end has not passed. Rust: `engine::access::give_back(c, grant)` (04).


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
- `scratch/impl3/text/16.en.json` and `16.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/16.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/16.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/16-notices.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/shared.md

#### A. Notices in the status bar

App: `workbench/StatusNews.tsx` (394), `StatusNews.module.css` (181), `newsModel.ts` (162), `notificationStore.ts` (416), registered in `workbench/activate.ts:113` as `workbench.news` (left, priority -100). Canvas: `src/shell.mjs:176-202`, `logic/core.js:132-139, 205-223`.

##### A1. The model, field by field

| Canvas | Today | State | Exact difference |
|---|---|---|---|
| The notice takes the place of the breadcrumbs, at the LEFT of the bar | Stands beside the project's items, pushed right: `StatusBar.module.css:48-59` (`flex-grow: 1; justify-content: flex-end; min-width: 212px`) | partial | While a notice shows, hide `editor.breadcrumbs` (`editor/core/index.ts:141`), `factory.crumbs` (`F/board/activate.ts:108`), and put the notice first. When it leaves, crumbs fade in, 140 ms opacity. |
| Box h22, padding `0 2px 0 7px`, margin-left -6, radius 6, gap 6, island background, inset 1px line, words in `--fg` | h24, `max-width: min(700px, 60vw)`, tinted `--bg-feedback-*`, 3px left stripe, heading in the tone's colour (`StatusNews.module.css:3-36`) | partial | No tint, no stripe, no coloured heading. The 14px icon alone carries the tone. Tokens: `--bg-island`, the new line token (C), `--fg-strong`, `--fg-secondary`. |
| Bar h28 | `--h-statusbar` 32, compact 24, touch 36 (`tokens.css:456, 1913, 1955`) | done | Keep the token; h22 fits 24, 32 and 36. |
| Tone: `ok` check, `info`, `warn`, `bad` | `toneOf` (`StatusNews.tsx:39-45`): `error`, `warning`, `info`, `fixing`, `fixed` | partial | `ok` is missing. Canvas rule: `tone \|\| (undo ? 'ok' : 'info')`. `error`=bad, `warning`=warn. `fixing`/`fixed` stay (the canvas words describe them: "The notice shows it working, then Fixed."). |
| Head bold 600, then text in `--sec` | heading + message (`:300-303`), joined by " · " only in the tooltip | partial | Tooltip is `head: text`. Without a head the text itself is in `--fg`. Head min-width 40, text min-width 24, both ellipsis. |
| Place: mono 12 link, title "Open {place}", its own button | Chip with file icon inside the one big button (`:304-309`), label `File.cs:42` from `placeLabel` | partial | Own `<button>`, no icon, no chip. Same `openNews` for a problem. |
| Click on the words | not a button on the canvas | conflict | Today the whole text opens the Notifications window (`:289-298`). Keep it (else the full text and body cannot be reached). |
| "Undo", 18px text button in link colour | `:319-335`, with focus return | done | restyle only |
| One action as text ("Open Limits", "Answer") | Not shown inline; only in Notifications. `StatusNews.test.tsx:158` asserts that "Show" is NOT there | missing | First action without `undo`, when there is no undo. It closes the notice, then runs, as `Balloon` does (`Notifications.tsx:104-110`). |
| "Fix with Claude" as text | Icon button `agent-claude` (`:347-356`), calls `fixWithClaude` (`:151`) | partial | Text instead of icon. |
| "1 of 3", muted, tooltip "Show the next one. All of them are in Notifications" | `:336-346`, same text, tooltip "Next Notification", aria "1 of 3. Show the next" | partial | Tooltip text; link colour to muted. |
| ✕ "Dismiss" clears this one notice | ✕ "Hide until something new" hides ALL and leaves a count button (`:357-364`, `hideNews`, count at `:242-255`) | partial | `dismissBalloon(item.id)` for this one. `hideNews`, `hiddenAfter`, `isHidden` and the count button lose their user; the action `workbench.news.hide` (`newsCommand`, `:371`) needs a decision (keep as "hide all" or drop). |
| 8 s, with undo 12 s, warn and bad stay until handled | `BALLOON_TIMEOUT = { info: 10000, warning: 10000, error: null }` (`notificationStore.ts:206`) | partial | See A2. |
| Hover or focus stops the clock | `useFadeTimers` `:77-99`, also while the window is inactive | done | |
| Unroll: 220 ms `cubic-bezier(.2,0,0,1)`, opacity 0 to 1 and `clip-path: inset(0 100% 0 0 round 6px)` to `inset(0 0 0 0 round 6px)`; none under reduced motion | `arrive`: 6px slide up over `--dur` 140 ms (`StatusNews.module.css:37-42`) | partial | Replace the keyframes. Key the element by item id, else "next" does not replay it (decide: the canvas only animates on arrival). `clip-path` cuts the focus ring only during the run. |
| `role="status"`; failures | `alert` for errors, `status` otherwise (`:264`) | done | Keep `alert`. |
| Wheel steps through | `:276-283` | done | Not on the canvas; keep. |
| Narrow: "the sentence gives way, the place and the buttons keep their size, and the whole text is in the tooltip" | text gives way, place shrinks too, buttons stay; `e2e/statusNews.spec.ts` | partial | Follow the board's title, not its CSS: the canvas CSS gives the place `flex: 0 2 auto`, so it would shrink first. |

##### A2. Lifetimes: what "until handled" hits today

- `notify()` sets `sticky = n.sticky ?? BALLOON_TIMEOUT[level] === null` (`:277`), and `balloonTimeout` (`:215`) then gives **5 minutes** when the notice is logged. So even an error leaves after 5 minutes today. "Until handled" needs that rule changed too, not only `warning: null`.
- The table is IDE-wide: warnings from every feature (git, build, LSP) would stop fading. Settings › Notifications has a per-group display ("sticky", "balloon", "none"); it must keep winning.
- The 12 s for undo: `n.actions?.some((a) => a.undo) ? 12000 : 8000`, inside `balloonTimeout`, whose `Pick<>` then needs `actions`.
- `Workbench.test.tsx` uses `BALLOON_TIMEOUT` and `STICKY_BALLOON_TIMEOUT` by name (`:154-191`); `notificationStore.test.ts:56` has a literal 10_000.

##### A3. "n of m"

`newsItems()` already gives one list sorted error, warning, info, then newest; `stepKey` wraps. The canvas `others` = the same list. An undo notice is brought to the front by `frontNews` (`notificationStore.ts:303`) and shows as "2 of 3" today; the canvas shows such a notice alone. Keep today's counter.

##### A4. Every notice the factory sends

`U` = Undo today. "Tone" is what the canvas rule gives.

| Where | Level now | Actions | Text now | Tone / change |
|---|---|---|---|---|
| `F/board/menu.ts:188` putAside | info | U | "#{task} is set aside" | ok; canvas "{ref} is set aside." with a full stop |
| `F/task/doing.ts:19` setAside | info | U | same key | ok; same text |
| `F/board/menu.ts:83` | info | - | "The question changed in the meantime. Read it again." | info |
| `F/task/TicketPage.tsx:375` | info | - | same | info |
| `F/board/Dock.tsx:251`, `F/shared/NeedsBadge.tsx:162` | info | - | "This question was already settled, so your answer changed nothing." | info |
| `F/board/notify.ts:62` moved in Jira | info | U | "Moved {key} to {to}", "Moved {n} tickets to {to}", "Moved {n} tickets in Jira" + keys in the body | ok |
| `F/board/notify.ts:93` a question | info, `icon: "warning"`, sticky | Answer | `#${d.task} {question}` | name (B); shows amber icon but sorts as info. `level: "warning"` gives the canvas tone and "stays" |
| `F/board/notify.ts:122` Lead away | warning | Show | "The Lead is not answering" | warn; "Show" becomes visible inline |
| `F/board/standupView.ts:286` | info | - | "The Lead is updating {scope} from the record." | info |
| `F/board/standupView.ts:424` | info | - | "The standup is copied as text." / "...as Markdown." | info |
| `F/design/addFiles.ts:15` / `:31` | warning / error | - | "The design book takes pages (HTML) and pictures" / "The files could not be picked" | warn would now stay: make it info |
| `F/design/CanvasView.tsx:162` | info | U | "Removed {title}" | ok |
| `F/design/WorkDesign.tsx:225` `say` | info, key `factory.design.step` | - | step sentences, two with `#{id}` (`:245, 246, 323`) | info |
| `F/shared/comments.ts:47` `said` | info | U optional | what was done to a comment | ok / info |
| `F/shared/decide.ts:35` | error | - | "Your answer was not recorded" | bad |
| `F/shared/WriteBox.tsx:60` | warning | - | "No agent can improve it now" + body | warn; an "Open Agents" action would fit |
| `F/setup/activate.ts:123` / `:153` | info | - / Open the Review | "The review is saved" / "The factory review is ready" | info |
| `F/task/usageActions.ts:26` / `:47` | info | - / U | "The trace is copied in OpenTelemetry format" / "Off for #{task}: {servers}", "On again for #{task}: {servers}" | info / ok |
| `F/task/checksActions.ts:48` / `:92` | info / warning | - | "The Tester runs them again in the task’s worktree" / "The files of #{task} could not be opened here" | info / warn |
| `F/task/ticket.ts:50` / `:83` | info | U if it can go back / U | "Moved {key} to {status}", "{key} already has the status {status}" / "You no longer follow {key}." | ok |
| `F/task/TicketBox.tsx:141` | info | - | "Posted in Jira as you." | info |
| `F/task/open.ts:63` / `:145` | error / warning | - | "Can't open #{id}" / "The files of #{task} could not be opened here" | bad / warn |
| `F/place/source.tsx:82` | error | - | "Can't open #{task}" | bad |
| `F/manage/Health.tsx:501` `say` | info | U | from the caller | ok |
| `F/store.ts:126` `refused(title, e)` | error | - | all refusals; 24 callers (`store.ts:114,138`, `browserRun.ts:60`, `Notes.tsx:123`, `WriteBox.tsx:53,71,95`, `flowActions.ts:94,137,153,163,237`, `standupView.ts:422`, `updates.ts:18`, `Inspecting.tsx:25`, `ReviewBox.tsx:21`, `WhenQuitting.tsx:11`, `usageActions.ts:34`, `ActivityBox.tsx:149,263`, `ticket.ts:58,67,75`, `Conversation.tsx:205`) | bad; body = `IdeError` text, may hold `#N` (B4) |

Canvas notices with no sender today:

| Canvas text | State |
|---|---|
| "{ref}: {answer}. The Lead has it." + Undo (answer on a card) | missing. An answer cannot be taken back by a factory action I found; without one, send no Undo |
| "Memory is at its limit" / "2 starts wait until something stops." / Open Limits | missing as a notice. `F/manage/SpendStatus.tsx` and `LimitsPopup.tsx` show the state. Needs a sender in `F/board/notify.ts` (edge: queue goes from empty to not empty), key `factory.limit`, `expire` when the queue is empty |
| "{key} is handed to the team." + Undo | missing. `handOver` (`F/task/ticket.ts:35`) opens the task instead and has no way back; `F/board/menu.ts` likewise |
| "#51 is back in Planned.", "{ref} is first in Planned.", "Copied “{title}”.", "Read. Nothing new." | missing. `Board.tsx:325` says the order only to screen readers ("#{id} is number {n} of {m} in Planned") |
| "Ida Holm commented on CRT-733." | missing. Shown as the blue line on the card only. One per card per minute would be noise: ask |

Backend notices: the host has no notices of its own in the status bar. `crates/ide-host/src/factory/notify.rs` `show(title, text)` is the system notification when no window is open; `tools.rs:1038 tell()` writes a chat message, not a notice.

---


