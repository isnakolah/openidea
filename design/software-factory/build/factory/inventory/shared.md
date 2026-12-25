# Shared parts: notices, names, borders, board and Lead window

Paths without a root are under `src/`; `F/` = `src/features/factory/`. Canvas paths are under `wb2/`. Read from the working tree, nothing was run.
Line numbers move: another agent is integrating the tree.

---

## A. Notices in the status bar

App: `workbench/StatusNews.tsx` (394), `StatusNews.module.css` (181), `newsModel.ts` (162), `notificationStore.ts` (416), registered in `workbench/activate.ts:113` as `workbench.news` (left, priority -100). Canvas: `src/shell.mjs:176-202`, `logic/core.js:132-139, 205-223`.

### A1. The model, field by field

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

### A2. Lifetimes: what "until handled" hits today

- `notify()` sets `sticky = n.sticky ?? BALLOON_TIMEOUT[level] === null` (`:277`), and `balloonTimeout` (`:215`) then gives **5 minutes** when the notice is logged. So even an error leaves after 5 minutes today. "Until handled" needs that rule changed too, not only `warning: null`.
- The table is IDE-wide: warnings from every feature (git, build, LSP) would stop fading. Settings › Notifications has a per-group display ("sticky", "balloon", "none"); it must keep winning.
- The 12 s for undo: `n.actions?.some((a) => a.undo) ? 12000 : 8000`, inside `balloonTimeout`, whose `Pick<>` then needs `actions`.
- `Workbench.test.tsx` uses `BALLOON_TIMEOUT` and `STICKY_BALLOON_TIMEOUT` by name (`:154-191`); `notificationStore.test.ts:56` has a literal 10_000.

### A3. "n of m"

`newsItems()` already gives one list sorted error, warning, info, then newest; `stepKey` wraps. The canvas `others` = the same list. An undo notice is brought to the front by `frontNews` (`notificationStore.ts:303`) and shows as "2 of 3" today; the canvas shows such a notice alone. Keep today's counter.

### A4. Every notice the factory sends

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

## B. Names: the Jira key everywhere

### B1. The one helper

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

### B2. How prose is resolved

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

### B3. Every place that builds a name in TypeScript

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

### B4. Sentences built in Rust

No change needed for display: they stay `#N` and the page resolves them. They reach the page through messages, decisions, holds, `card.line`, changes, Health, limits, memory, retro and as `IdeError` (through `refused`, so `refused` must call `withNames`).

Builders: `ide-factory`: `briefing.rs:33,186,206`; `health.rs:461,697`; `limits.rs:643-650,842,1360,1371`; `memory.rs:208-252`; `retro.rs:625,825,851`; `standup.rs:596,651,707`; `usage.rs:230-300`; `design.rs:92,497,517`; `policy.rs:129,131,575,601,613`; `engine/{access:36,47; comments:159-487; decide:438-601,963; goal:236-434; learn:103; mirror:169-199; on_word:84-297; orders:86; review:212-358; reviewing:135; standup:33-216; start:137; talk:291,370,960}`; `engine/work.rs` (about 60 sites, 17-3207). `ide-host/factory`: `landing.rs:69-138`, `resources.rs:779-881,1226`, `versions.rs:229,422-552`, `reviewing.rs:229,261`, `runner.rs:1160-1326`, `mod.rs:319`, `coverage.rs:41`, `comments.rs:73`.

Written outside the app, where the page cannot help (decide):
- merge commit `{title} (#{task})`, `landing.rs:103`
- pull request text "Built and tested by the {title} software factory (task #{id}…)", `engine/review.rs:282`
- commit trailer `Factory-Task: #{task} by {member}`, `tools.rs:1163`: machine-read, keep
- agent session title `#{task} {title}`, `runner.rs:1296`: shown in the agent list

### B5. Task header and card

- **Header** (canvas `src/task.mjs:14-17`): `[status chip] [ticket icon 14 info + key, mono 12, link] [h1 13/600]`. Tooltip "A Jira issue, linked automatically. Opens CRT-733 in Jira". Without a key: plain mono 12 muted `#53`. `hasKey` is always false: no second key. Today: plain `#52`. The `ticket` icon exists with the identical path. Click: canvas opens the browser; the app has `factory.ticket.open` (own ticket page) and "Open {key} in Jira" in the menu. Follow the canvas: `openExternalUrl(ticket.url)`, disabled without a url.
- **Card**: the key replaces `#n`, the chip goes. The ref is plain text, not a link. Tooltip: "CRT-733 in Jira, linked automatically" / "A task of the team, not in Jira" / "A Jira issue the team does not have".
- The title after the key is the task's own title on the canvas, not the Jira summary (ROUND2.md leaves this open).

---

## C. Borders

| Token (`styles/tokens.css`) | Dark | Light | High contrast | `data-color-theme` (Solarized) |
|---|---|---|---|---|
| `--border` :102, :724, :1113, :1510 | #26282c | #e9eaee | #45474d | `--palette-border` |
| `--border-popup` :103, :725, :1114, :1519 | #33353b | #d1d3d9 | #55585f | `--palette-border` |
| `--border-strong` :104, :726, :1115, :1521 | #40434a | #d1d3d9 | #6f737a | `--palette-muted` |
| **canvas line** | **#33353b** | **#dddfe4** | - | - |
| canvas edge | #40434a | #d1d3d9 | - | - |

- Edge = `--border-strong` in both themes already (90 uses in factory CSS). Nothing to do.
- No token has light #dddfe4. `--border-popup` matches only in dark.
- `--border` cannot change: 972 uses across the IDE.
- **Proposal: a new token `--border-content`**, next to `--border`:
  - `:root` / dark `#33353b`; light `#dddfe4`; high contrast `#55585f`
  - `:root[data-color-theme]`: `color-mix(in srgb, var(--palette-border) 70%, var(--palette-muted))` (my value, look at it in both Solarized themes)
  - `:root[data-plugin-theme]` (`tokens.css:1779`, the block for derived tokens): `var(--border)`. Without it an imported theme keeps our grey line. An importer that sets `--border` then stays consistent
  - optionally `"--border-content": ["Borders.color"]` in `features/plugins/intellijTheme.ts:42`; not needed with the line above
- Then `pnpm gen:theme-docs` rewrites `plugins/themes.md` (`scripts/theme/theme.test.ts` fails otherwise). `docs/en|zh/plugins/guides/themes.mdx` need no line. `DESIGN.md` should name the new token.

### Factory rules to switch from `--border` (135 uses in 36 files)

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

## D. Work tab's board, header and the Lead window

### D1. View bar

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

### D2. Sync

| Canvas | App `board/Sync.tsx` | State |
|---|---|---|
| "Reading Jira", "Jira not reachable", "1 min ago" | same, and "just now" under a minute (`:20-29`) | done |
| Tooltip "Jira and Azure DevOps are read every minute. A card that changed gets a blue line until you open it." | "When Jira and Azure DevOps were last read" (`:30`) | partial, text |
| Not reachable: "Jira does not answer. Cards show what was read 12 minutes ago." | the raw `problem` (`:30`) | partial: sentence first, `problem` after it; time from `outside.lastMs` |
| Menu "Jira: 5 tickets, read 1 min ago", "Azure DevOps: 4 pull requests, read 1 min ago" | "{title}, read at {time}" (`:32-35`) | partial: no counts. Count on the page: cards with `ticketOf(card)`; cards with `pullRequest`, `review` or `mirror.pullRequests` |
| Read Now, Mark Everything as Seen | same | done |
| Notice "Read. Nothing new." after Read Now | none | missing (A4) |

### D3. Columns

| Canvas | App | State |
|---|---|---|
| min-width 240 | `--lane-min: 180px`, 240 only with Done open (`board.module.css:92, 101`) | partial: 240 makes the board scroll sideways earlier with the Lead window open (4 × 240 + 40) |
| Head 34px, count, "in the Lead's order", + "New Task", "Collapse Done" | `:124`, `Board.tsx:411-458` | done (also "held", "nothing new starts") |
| "Nothing planned. Ask the Lead for something. It turns your sentence into cards with checks." | `Board.tsx:437` | done |
| "No card matches." + Show All Cards | `:422-429`, also "Only finished cards match." + Show Done | done |
| "Set aside 2", archive icon 14 | `SetAside.tsx:26-27` | done |
| Done rail 40px, chevron, count, blue dot, vertical "Done" | `board.module.css:211-245`, `DoneRail` | done; the dot's words differ: app "Something was finished since you last looked", as `aria-description` only (`Lane.tsx:222`); canvas tooltip "A pull request was merged, and its card moved to Done by itself". Keep the app's words, they are true for every finish |
| Column line | `--border` | C |

### D4. Card (`board/Card.tsx`, `card.module.css`)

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

### D5. Card menu (`board/menu.ts:87-175`)

| Canvas | App | State |
|---|---|---|
| Open ↵; answers + "Answer on Its Page" | `:63-79, 88-92` | done |
| "Ask the Lead About {ref}" ⌘L | no shortcut shown (`:93-98`) | partial: show the binding of `factory.message` (⌘L, `keymaps/intellij-macos.ts:562`; `bindingsFor`) |
| Open Pull Request; Open {key} in Jira | "Open Pull Request", "Open {ticket}" (own page), "Open in Jira" (`:108-120`) | partial: with the key as the name, "Open CRT-733" reads like "Open". Offer "Open {key} in Jira" only |
| Do First, Move Up ⌥↑, Move Down ⌥↓; Links to Other Tasks…; Copy Name; Set Aside | there, plus Priority and Size | done |
| Menu pulled inside the window | `ui/Popup.tsx:251-265` flip + shift + max-height | done |

### D6. Ask popover (`shared/NeedsBadge.tsx:180-260`)

| Canvas | App | State |
|---|---|---|
| w300, padding 8 10 10 12 | `NeedsBadge.module.css:52-57` | done |
| Bell 14, name as link, title, "waits 4 min", ✕ | `:193-203` | done; name via `TaskRef` |
| Question 600, why, first answer primary | `:210-245` | done; also "The Lead suggests:", "The question changed…", offline note: keep |
| Focus back to the card | `focusCard(card, anchor)` `:169` | done |

### D7. Lead window

| Canvas (`side`, `src/shell.mjs`) | App | State |
|---|---|---|
| w380, header 40: dot, "Lead", "the whole board" + tooltip, pause, hide | `board/Lead.tsx:21-53` | done |
| Plan row 30px | `:58-88` | done |
| Context line: eye 12 + 11px muted | `place/About.tsx:15` | done; name via `context.ts:64` |
| `isGo`: one link, bulb 14, text "3 suggestions wait in Health", tooltip "Open Health", padding-left 24, min-height 20 | `board/HealthLine.tsx`: `code-link` icon, "{count} suggestions wait in Health." and a second button "Open Health" | partial: one `<button>`, no full stop, no second button. Keys "One suggestion waits in Health." and "{count} suggestions wait in Health." lose the stop. Used at `place/Conversation.tsx:156, 236` |
| "Waits for you": "3 blocking" amber, "1 not blocking" link colour, open row tinted, shut rows 28px | `board/Dock.tsx:56-107` | done |
| Soft (ghost) answers | "Later", "Other…", "{n} put off" are there; how a soft option looks is the option's own | partial, look at it |
| "Message the Lead" / "Ask the Lead about {ref}, or any task" | `place/Conversation.tsx:194` | done but for the name |

### D8. Icons

App names from `ui/icons.tsx`. Status glyphs (dashed ring, filling, amber) are CSS in both (`shared/StatusChip.tsx:13`): done.

| Canvas | App | |
|---|---|---|
| ticket, archive, people, phone, flow | `ticket` (same path), `archive`, `people`, `mobile`, `api-flow` | there |
| bell, eye, branch, search, filter, refresh, gear, pin, lock, copy, trash, edit, undo | same name or `settings`, `clock`=history | there |
| link | `code-link` | there |
| spark | `optimize-prompt` (other proportions) | there |
| ring (dashed, r 4.5) | `step-pending` (dashed, r 5) | there |
| warn, fail, info (outlines) | `warning`, `error`, `info` are **filled and coloured** | differs: a notice or a row drawn "in the tone's colour" gets the solid JetBrains icon. Keep the app's |
| bulb (outline) | `bulb` is JetBrains' **yellow** bulb; `skills` is an outline bulb | use `skills`, or add |
| **hourglass** | missing; the app says "waits" with `clock` | add |
| gauge | missing (`toolwindow-profiler` is near) | add if the Usage page needs it |
| expand | missing (`fullscreen` is four corners) | add for the ticket card |
| layers | `layers`, slightly other path | there |

To add under `ui/openidea/general/` with `stroke="#6C707E"`, `fill="none"`, round caps and joins:

- `hourglass`: `M4 2.5H12M4 13.5H12M5 2.5V5C5 6.5 6.6 7.2 8 8C9.4 7.2 11 6.5 11 5V2.5M5 13.5V11C5 9.5 6.6 8.8 8 8C9.4 8.8 11 9.5 11 11V13.5`
- `expand`: `M9.5 2.5H13.5V6.5M13.5 2.5L9 7M6.5 13.5H2.5V9.5M2.5 13.5L7 9`
- `gauge`: `M3.4 12.5C2.2 11.4 1.5 9.8 1.5 8C1.5 4.4 4.4 1.5 8 1.5C11.6 1.5 14.5 4.4 14.5 8C14.5 9.8 13.8 11.4 12.6 12.5H3.4Z`, `M8 8.5L10.75 5.25`, dot at 8, 8.75 r 1
- `bulb` outline (name it `idea`): `M5.75 10.5C4.4 9.75 3.5 8.4 3.5 6.5C3.5 4 5.5 2 8 2C10.5 2 12.5 4 12.5 6.5C12.5 8.4 11.6 9.75 10.25 10.5V12H5.75V10.5ZM6.5 14H9.5`

Where the canvas draws the hourglass (none of it on the board): the overview's "now" row (`one.mjs:39`, info), a reviewer who has not voted (`review.mjs:83`), waiting in the run window (`run.mjs:84, 96`, amber), limits "waits" (`usage.mjs:125`, amber). App places that use `clock` for the same: `shared/Message.tsx:56, 203, 421`, `manage/LimitsPopup.tsx:328`, `place/AllLive.tsx:35`, `task/review.ts:40`, `setup/Reading.tsx:69`, `manage/healthWords.ts:21`. `clock` stays where a time is meant (`Properties.tsx:309`, `Lead.tsx:168`).

---

## 1. Seams

```ts
// workbench/contributions/shellServices.ts:38
notify(n: { level: "info"|"warning"|"error"; icon?; title: string; body?: ReactNode;
  actions?: Array<{ label: string; run: () => void; undo?: boolean }>; sticky?; key?; verbatim?; group?;
  userInitiated?; silent?; system?; balloon?; problems?: NewsProblem[]; suppressGroupAction? }): void;
expire?(key: string): void;
// workbench/notificationStore.ts
export const BALLOON_TIMEOUT: Record<NotificationLevel, number | null>;            // :206
export const STICKY_BALLOON_TIMEOUT = 5 * 60 * 1000;                               // :212
export function balloonTimeout(n: Pick<IdeNotification, "level"|"sticky"|"logged">): number | null; // :215
// workbench/newsModel.ts
showNews(key: string | null); frontNews(key: string); hideNews(newestId: number);
stepKey(items, current, delta): string | null; currentItem(items, { current, back, lastIndex }): NewsItem | null;
// workbench/StatusNews.tsx
newsCommand(command: "next"|"previous"|"open"|"fix"|"hide"): boolean;              // :371
// factory
ticketOf(card: Pick<TaskCard, "ticket"|"external"|"mirror">): string | null;       // shared/ticketSummary.ts:5
taskOfTicket(factory, key): TaskCard | null;  cardOfTicket(factory, key): TaskCard | null;
ticketTitle(key: string, title?: string): string;                                  // task/ticket.ts:20
TaskRef({ id, title }: { id: number; title?: string });                            // shared/ui.tsx:202
refused(title: string, e: unknown); act(action: FactoryAction): Promise<FactoryReceipt | null>; // store.ts:126, 130
registerWorkView({ id, dot?: (f) => string | null, tone?: "warning"|"info", render }); // board/workViews.ts:28
```
```rust
fn named(state: &State, text: &str) -> Vec<u32>            // ide-host/factory/prompts.rs:460, reads only `#N`
fn read_first(state: &State, m: &Message) -> String        // prompts.rs:475
pub fn names(root: &Path, ticket: &Ticket) -> IdeResult<(String, String)>   // review.rs:38: branch, folder
```

Data for a name: `TaskCard { id, ticket?, mirror?: { key }, external: { provider, label }, review?: { pullRequest } }` in `factory.cards` and `factory.setAside`. Rust: `TaskRecord.ticket: Option<Ticket>`.

## 2. Backend needs

1. **The Lead must understand a key the person writes.** The app now calls the task "CRT-733", so people write that. `prompts.rs:460 named()` finds only `#N`, and the board text the agents read (`tools.rs:1712`: `- #{} {}…`) does not print a task's ticket. Without both the Lead has to guess. Add the key to that line, and let `named()` match `ticket.key`.
2. Priority "Raised from Medium 6 min ago by Noor Bakr": neither `TaskCard` nor `Mirror` holds the earlier value, its time or its author, and `CardUpdateKind` is only `comment | edited | moved | merged`.
3. "Comments to answer": `Mirror.comments` and `PullRequest.threads` are totals.
4. Undo of an answer and of Hand to Team. `undoChange` takes back only recorded changes (`engine/decide.rs:930-990`), and `hand_to_team` (`engine/mirror.rs:165`) records none; I found nothing that takes back an answer. Until there is, those notices have no Undo.
5. Counts in the sync menu: can be counted on the page; no change.
6. Names, borders, notices, animation: none.

## 3. Files touched

| File (lines) | What lands |
|---|---|
| `workbench/StatusNews.tsx` (394), `.module.css` (181, **contested**) | A1, animation |
| `workbench/StatusBar.module.css` (291, **contested**), `StatusBar.tsx` (602) | place at the left, crumbs give way |
| `workbench/notificationStore.ts` (416), `newsModel.ts` (162) | lifetimes, `ok` tone, dismiss one |
| `F/shared/names.ts` (new), `ticketSummary.ts` (24) | B1 |
| `F/shared/ui.tsx` (304, **contested**), `MessageText.tsx` (470, **contested**), `message-blocks.ts` (518, **contested**) | B2 |
| about 45 more files of B3; **contested**: `board/{Card,Board,BrowserView,Dock,Notes,SetAside,Team,Resume}.tsx`, `board/{menu,notify,model,sessions}.ts`, `place/{rows,context,source,Conversation,WorktreeBar,AllLive,talk}`, `task/{activate,doing,open,menu,ticket,usageActions}.ts`, `task/TicketPage.tsx`, `shared/{Message,NeedsBadge}.tsx`, `shared/{decide,hostSentences,hostWords}.ts`, `manage/{Health,LimitsPopup,Usage,Versions,Sources}.tsx` | names |
| `platform/locales/text/*.json` (10 files) | about 45 renamed keys, about 15 new |
| `styles/tokens.css` (2060), `plugins/themes.md`, `DESIGN.md`, 36 factory CSS files (**contested**: `lead`, `worktreeBar`, `place`, `TicketPage`, `changes`, `task`) | C |
| `F/board/{WorkBar.tsx 166, Tools.tsx 213, Sync.tsx 71, HealthLine.tsx 20, Card.tsx 426, workViews.ts}`, `work/board/card/lead.module.css` | D |
| `ui/icons.tsx` (1734), `ui/openidea/general/*.svg` | D8 |
| `crates/ide-host/src/factory/{prompts,tools}.rs` (**contested**) | backend need 1 |

"Contested" = has uncommitted changes of another agent now.

## 4. Tests that will break

In the sample, #47 is CRT-719, #45 is CRT-741 and #52 is CRT-733 (`F/sample/board.ts:184, 216, 244`). #48, #49, #50, #53 have no key and keep `#n`.

**Notices, vitest**
- `workbench/StatusNews.test.tsx`: `:63-73` hides until something new, count comes back; `:158` "Show" is not offered; `:58, 176, 202, 207` use `BALLOON_TIMEOUT.info` (8 s moves with it, 12 s for undo does not: `:176, 202`)
- `workbench/Workbench.test.tsx:154-191`; `workbench/notificationStore.test.ts:56` (10_000); `StatusBar.test.tsx` (order of the left items)

**Notices, e2e**: `statusNews.spec.ts:4-20` ("Hide until something new", places); `notificationBalloonLayout.spec.ts:43`; `fixtures.ts:337` finds a notice by `[data-status-news]`: keep the attribute

**Names, vitest**
- `board/Board.test.tsx:317` clicks the chip "CRT-733" on a card (chip goes)
- `board/BrowserView.test.tsx:100, 114` "Start the Result of #52"
- `board/Standup.test.tsx:91` "After #52"; `:397` "- #52 [CRT-733](…"; `:101` ticket chip
- `place/WorktreeBar.test.tsx:41-45` "the worktree of #52", "Back to #52"
- `place/context.test.ts:66, 91` "#52 Refuse orders", "Changes of #52" (only if its card has a ticket)
- `design/work.test.tsx:169` "From #52 and CRT-733"
- `task/TicketPage.test.tsx:60, 65, 67, 69` "The team works on it as #57/#52", "checked by #52", "Pull request comments are in #52"
- `shared/needs.test.tsx:124` "Open it in #52"; `shared/Message.test.tsx:232` "through the Lead, from #52"; `board/waits.test.ts:47` `ref: "#52"`; `board/browserModel.test.ts:95` "#52 dev"; `manage/limits.test.tsx:281` "#45": break only where their cards carry a ticket
- `board/Lead.test.tsx:171-185` Health line
- Stay green if `withNames` runs outside `worded`: `shared/hostWords.test.ts` (17), `shared/decide.test.ts`, `shared/mentions.test.ts:29`, `message-blocks.test.ts` (but `plainOf`)

**Names, e2e**: `factory-lead.spec.ts:38` (Health), `:95, 96, 125, 165, 177, 178, 214, 221`; `factory-browser.spec.ts:133, 138, 142` (`/^#52/`); `factory-flows.spec.ts:86`; `factory-task.spec.ts:166` (tab `/#52 Refuse orders/`), `:249, 262, 273`; `factory-standup.spec.ts:33`; `factory-limits.spec.ts:87, 145`; `factory-usage.spec.ts:146` (`/^Off for #52/`); `factory-activity.spec.ts:78`

**General**: `platform/locales/textCatalog.test.ts`, `i18n.test.ts` (renamed keys in every locale), `scripts/theme/theme.test.ts` (token reference), `styles/customProperties.test.ts` (the token must be declared), `styles/spacingScale.test.ts`

## 5. Cannot be built as designed, and traps

1. **Two cards can have one key.** Nothing stops two tasks from being linked to one ticket (`ticketSummary.test.ts` covers it), and one ticket can have a done task and a new one. Both would be "CRT-733". Suggested: when `taskOfTicket` is not this card, write "CRT-733 #57".
2. **The ticket's own page.** "The team works on it as CRT-733" on the page of CRT-733 says nothing. These four sentences need other words ("The team works on it", "checked by the team's task", "Pull request comments are in the task").
3. **Two tabs with one key**: task tab "CRT-733 Refuse orders after closing", ticket tab "CRT-733 Late orders are accepted after closing". Only the icon tells them apart (`people` / `ticket`, `task/activate.ts:86, 104`).
4. `place/Conversation.tsx:100` and `design/HistoryView.tsx:29` test `text.includes("#52")` to avoid a double reference; the record keeps `#52`, so the test must run on the raw text, not on the shown one.
5. `hostSentences.ts` keys must not be renamed with the others: they are patterns for the English record.
6. A `#1044` of another tracker looks like a task number. `withNames` and `Links` change only known task ids; a GitHub project whose issue number equals a task id would be misread (true today for links).
7. Errors fade after 5 minutes today (A2). "Until handled" is an IDE-wide change of default behaviour, which CLAUDE.md sends to a maintainer.
8. A click on the notice's words opens Notifications today. The canvas has no such click; without it a long body cannot be read.
9. all-NoticeNarrow.png is drawn at 1440 px, not at the 1000 px it declares: it proves nothing about narrow windows. Follow the board's title.
10. `#{task}` with the hash inside the key means a missed rename shows "#CRT-733". Search for `#CRT` in the e2e output.
11. The canvas itself still says "Ask the Lead About #50", "Allow for #50 Only": #50 has no key. The rule is the key everywhere.
12. `--lane-min: 240` with the 380 px Lead window needs about 1400 px before the board scrolls sideways.

## Open questions

- Title after the key: the team's own (canvas) or the Jira summary?
- `workbench.news.hide` and its shortcut: hide all, or drop?
- Do merge commits and pull request texts (B4) get the key too?
- Click on the key in the header: Jira in the browser (canvas) or the app's ticket page?
- Which new notices of A4 are wanted? I would build "limit reached" and leave out "Copied…" and "commented on…".
