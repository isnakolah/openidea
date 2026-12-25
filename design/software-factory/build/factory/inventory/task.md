# Inventory: THE ONE TASK PAGE

Design: `scratch/wb2/src/{one,task,ticket,comments,css}.mjs`, `scratch/wb2/logic/{one,task,comments,data}.js`. App: working tree of the repository as read (uncommitted changes included). Nothing was built, tested or run; every "will break" below is read from the assertion, not observed.

Short paths: `task/` = `src/features/factory/task/`, `shared/` = `src/features/factory/shared/`, `board/` = `src/features/factory/board/`, `fac/` = `crates/ide-factory/src/`, `host/` = `crates/ide-host/src/`.
Status: **done** / **partial** / **missing**.

Contents: 0 verdict · 1 which page serves what · 2 elements by area (A–J) · 3 artboards → areas · 4 answers to the special questions · 5 must keep a home · 6 seams · 7 backend needs · 8 files touched · 9 tests · 10 cannot be built / traps · 11 open questions

---

## 0. Verdict

Today there are **two** pages: the task page (`task/Overview.tsx`) and the ticket page (`task/TicketPage.tsx`, 985 lines) with two renderers of the same Jira text, two comment models, two write boxes and two asides. The design is one page with: overview → ticket card → criteria → activity → docked chat, and one aside. Nothing of the page is `done` as a whole; the parts that carry over almost unchanged are the header buttons, the message folding ("Show All" + "and a table, 3 steps"), the comment record in the engine, and the "who did what" lines of checks.

New from zero: overview text (backend too), ticket card, one document renderer with a real table + table dialog, History (needs Jira changelog), docked chat with live exchange, post-at-once with Undo, Details as an overlay, `hourglass` and `expand` icons.

---

## 1. One page for both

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

## 2. Elements

### A. Header (`taskHead`, `ticketHead`)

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

### B. Overview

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

### C. Ticket card

| Element | Status | Notes |
|---|---|---|
| Bordered r8 card under the overview: ticket icon, key (opens Jira), summary 600, "● Changed 5 min ago" in link colour | partial | `task/JiraText.tsx` region "Jira ticket" `:45`; key → `factory.ticket.open` `:51`; no summary, no "changed" |
| Expand/collapse icon 24px "Read the Whole Ticket" / "Fold the Ticket", aria-expanded | partial | text toggle "Read"/"Less" `JiraText.tsx:66` |
| Closed: first paragraph, 2 lines, whole row clickable | missing | today closed = header only |
| Open: whole description in the document renderer | partial | `WrittenText`/`MessageText` there; `TicketPage` uses `useMarkupHtml` + `dangerouslySetInnerHTML`. Two renderers → one |
| "Changed …" | partial | data: `issue.updated`, `card` `CardUpdate{source,kind,who,text,atMs}` (newest one only, cleared by `markSeen`). "Changed since you last looked" needs its own seen-mark |
| Ticket pages: open by default, no task above | partial | today it is the page itself |

### D. Document renderer (ticket, comments, messages)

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

### E. Acceptance criteria

| Element | Status | Notes |
|---|---|---|
| h2 "Acceptance criteria" / Done: "What works now"; "3 of 3 pass" / "1 of 3 pass, 1 failed" / "0 of 3 pass" | partial | `task/CheckList.tsx:141-171`, region "Checks"; "When this is done"/"What works now"/"Checks"; "2 of 3, 1 failed" |
| Row: icon 16, sentence ellipsis, faces, time | partial | faces `standing.ts:108 facesOf`; no time column (data `TaskCheck.atMs`) |
| Failed row **open** by default; opened rows list each agent's deed, tips "Opens Changes"/"Opens the flow" | partial | `didFor` `standing.ts:113` gives the lines; failed shows only the last deed below |
| "added by the Lead" + tip | missing | no origin on `TaskCheck`; derive: not matched by `criteriaOf(issue, task)` `ticketModel.ts:90` (matches same words only → a reworded criterion is wrongly "added") or add a field |
| Ticket: "They become the task's checks"; followed: no note | partial | `TicketPage.tsx:652-658` other notes ("checked by #52") |

### F. Activity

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

### G. Docked chat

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

### H. Details (aside)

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

### I. Colours, metrics, icons

| Design | App |
|---|---|
| line dark `#33353b`, light `#dddfe4` | **no single token**: `--border` light `#e9eaee`, `--border-strong`/`--border-popup` light `#d1d3d9`. Needs a value change or a new token + `pnpm gen:theme-docs`; owner asked for stronger borders |
| edge, edge-pop | `--border-strong`, `--border-popup` |
| accent-soft `#3871e129` | none; `color-mix(in srgb, var(--accent) 16%, transparent)` |
| code-bg | app `--code-wash` (fg 7 %) |
| row-hover | `--bg-hover` |
| radii 4/6/8/10, 11/12/13px | tokens exist |
| `hourglass`, two-arrow `expand` | **not in `src/ui/icons.tsx`**; nearest `fullscreen` `:438`, `maximize` `:437`. All others exist (`bell`, `info`, `filter`, `comment-reply`, `comment-add`, `git-merge`, `github-pr-merged`, `ticket`, `external-link`, `undo`, `step-pending`…) |

### J. Keyboard and focus

| Behaviour | Status |
|---|---|
| Esc order: menu → attachment → ask form → Details overlay → view → page | partial: `TaskPage.tsx` `Frame` 130-168, `KEEPS_ESCAPE` `:67`; new layers must join it |
| Focus back after menu/dialog/overlay | done by `ui/Menu`/`ui/Dialog`; new for the overlay and × in the attachment row |
| ⌘[ back, arrow keys along the views | done |
| Focus survives a reload of the detail (`useKeyboardKept` `TaskPage.tsx:96`) | done; the new page must keep its `data-` hooks |
| Role `log` for trouble; live region for "is writing…"/answer | partial |

---

## 3. Artboards → areas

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

## 4. Special questions

### 4.1 How the ticket body reaches the UI
Jira Server/DC REST v2. **Wiki markup → GFM Markdown in Rust** (`crates/ide-jira/src/wiki.rs::wiki_to_markdown`), not ADF, not HTML. `JiraIssue{description, descriptionWiki, descriptionLossy, whatAndWhy, acceptance[], questions[], sections[{heading,level,markdown}], …}`; comments `JiraComment.markdown`.

Conversion today: headings → `#…`; nested lists; `{code:lang}` → fenced with lang; `{noformat}` → fence `noformat`; `{quote}`/`bq.` → `>`; `{panel:title=…}` → quote with bold title; info/note/warning/tip → quote starting **Info** etc.; tables → GFM; `[~user]` → `@login`; images → `![](file)`; `[^file]` stays as text; `[label|^file]` → link `(^file)`.
Lossy: colours dropped; `|` in a cell not escaped; multi-line cells unsupported; header cells inside a row flattened; table without header → empty header row; `{expand}`, `{toc}`, `{anchor}`, `\\` line breaks pass through as text.

Rendered today three ways: `WrittenText` (task page's Jira text, comments), `useMarkupHtml` + `dangerouslySetInnerHTML` (ticket page), plain `MessageText` (messages).
**One renderer needs:** heading level, code language + highlighter, quote author / panel tone, table component, file chip fed by `JiraAttachment{filename,size,url,mimeType}`, login → display name map (the dossier has assignee, reporter, comment authors), empty header rows, line breaks. `shaped()`/caption heuristics (`message-blocks.ts:384`) reshape an agent's prose; the ticket must be rendered **without** them.

### 4.2 Overview text
Nothing named `overview` or `summary` exists on `TaskCard`, `TaskDetail` or `TaskRecord` (`fac/state.rs:267`). Nearest: `goal`, `card.line` (computed), `findings`, `TaskRecord.news`.
**Pattern to copy: the standup.** `Words{title,detail,ask,stand,at_ms}` (`fac/standup.rs:68`): `stand` is a fingerprint of the task's state, so stale words are dropped by themselves; `Asked{message,task,section,question}` ties a wish to its Lead message; `engine/standup.rs::{ask,write,answered}`; actions `StandupAsk/StandupWrite`; tool `board_standup` (`host/factory/tools.rs:414,965`); brief `prompts.rs:194,653`; permission rows `policy.rs:207,272,348`.
Shape needed on `TaskRecord` with `#[serde(default)]`: lines `{mark: ok|bad|you|none, text, action?}`, the Lead's first wording, tone, `stand`, `at_ms`, asked messages. Rewording = person's request → Lead → write; Undo and "Put the Lead's First Wording Back" are local swaps of stored text, no Lead turn.
Cost: one Lead turn per stage change unless the computed fallback is accepted between turns. Without a Lead, planned, or stale: fallback only.
`agents.askAside` (`shared/improve.ts`) could reword locally, but the owner asked for the Lead.

### 4.3 History lines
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

### 4.4 Question and answer in the chat
- `act({type:"post", task, text, replyTo, proof, pin})` → `receipt.message` = id of the person's message. Without `@` it is delivered to the Lead.
- `Message.deliveries[]`: `state` queued → pickedUp → answered/blocked/passedOn/notDelivered, `answer` = **id of the answering message**; that message has `replyTo` = the question. So "Lead is writing…" = queued/pickedUp, the answer = `deliveries[].answer`.
- **No streamed text**: the answer appears whole.
- `replyTo` must be a message of the same task ("An answer belongs in the conversation of its question"). A question about a **comment**, a **history row** or the **overview** cannot use it. `Message.about: TalkAbout{label,task,ticket,file,quote:TalkQuote{label,text,task}}` exists, but only `askLead` fills it, and `askLead` writes to the *project* talk (`task: null`), so the exchange would not show on this page. `post` needs an optional `about` (§7).
- A drafted answer to a comment: `TaskComment.draft{by,text,checked,postingMs,failed}` + `requests[]` (ids of the Lead messages about it).
- The live block is view state (which question is open above the box), not data.

### 4.5 Posting a comment and replying under one
| | Jira | Azure DevOps |
|---|---|---|
| New | `ide_jira::comment::post → JiraComment` (task path) / `jira_add_comment → ()` (ticket path) | `thread_create`, no file/line |
| Reply | **no threads in Jira Server: a plain new comment on the ticket**; it is nested only in the factory's own record | real reply `thread_reply` |
| Delete / edit | `comment::delete/edit` exist, reachable by `commentDelete/commentEdit` for a card | same |

Flow for a card: `commentReply`/`commentWrite` store a **draft and wake the Lead to check it** (`fac/engine/comments.rs` `draft` → `ask_lead`), then `commentPost` sends. `postOnPullRequest` (`shared/comments.ts:97`) already does write + post at once and returns `receipt.made`.
Undo = delete outside: Jira may have mailed watchers already, and it needs delete rights.

---

## 5. Must keep a home (on today's page, not on the design)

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

## 6. Seams (current signatures)

```ts
// task/activityState.ts
export type Destination = "team" | "jira" | "pullRequest";
interface TaskActivityState { filter: StreamFilter; whole: boolean; to: Destination; own: string | null }
setActivity(task: number, change: Partial<TaskActivityState>); writeInBox(task, words); focusBox(task): boolean;
rewrite(task, to, words); showEnd(task); sourceOf(c: TaskComment): Destination; destinationsOf(detail): Destination[];
seenAt(project, task): number | null; markSeen(project, task, ms);
// task/stream.ts
export type StreamRow = { id: string; atMs: number } & ({type:"status";state;note?}|{type:"message";message}|{type:"event";message}|{type:"question";decision}|{type:"cleanup";freedBytes}|{type:"comment";comment});
export type StreamFilter = "all" | "you" | "comments" | "team" | "changes";
rowsOf(detail: TaskDetail, all: readonly Decision[]): StreamRow[]; matches(row, filter); foldedOf(rows); isWaiting(row); isUnread(row, seenMs); questionsOf(detail, all); closes(detail, m)
// task/ticketModel.ts
jiraTime(iso): number|null; ago(ms, now): string; columnOf(status): TaskState; descriptionOf(dossier): string;
criteriaOf(issue, task|null): { list: Criterion[]; matched: number }; looseFiles(dossier); relationOf(relation): string; commentCards(dossier, tools): CommentCardView[]
// task/ticket.ts
TICKET_KIND = "factory.ticket"; interface TicketTab { key: string }; ticketTitle(key, title?); openTicket(key); handOver(task); moveTicketTo(key, to); stopFollowing(key, task); signInToJira()
// task/jira.ts
readTicket(key): Promise<JiraIssue|null>; useTicket(key|null); useKnownTicket(key); nextStatus(issue, pr, configured): string|null; linkedByTeam(detail): LeadChange|undefined
// task/open.ts, places.ts, taskViews.ts
openTask(id: number, view?: string); showTab(tab: TaskTab, focus?); goBack(toFiles?); showMessage(message: string, of?: number|null); editThere(task, there?)
type TaskView = "place"|"live"|"links"|"proof"|TaskSubView; openTaskSubView(task, view|null, at?: TaskSubViewAt)
// task/standing.ts
stageOf(detail); troubleOf(detail, factory): Trouble|null; isStuck(trouble); didFor(check, detail, factory): Did[]; facesOf(did); worksOf(detail)
// shared
WrittenText({ text, onFile?: (name) => void }); blocksOf(text): Block[]; spansOf(text): Span[]
ticketOf(card): string|null; taskOfTicket(factory, key): TaskCard|null; cardOfTicket(factory, key): TaskCard|null
workOn(factory, key): readonly TicketWork[]; openWork(work); nameOfWork(work); aboutWork(work)
sendReply(task, comment, text); postDraft(task, comment, resolve); postOnPullRequest(task, text): Promise<boolean>; setThread(…); saveEdit(…); viewOf(detail, c, members, open, reading): CommentCardView
RoleFace({ role, size = 18, title? }); PersonFace({ name, size = 18, source? }); FileLabel({ path, line?, onOpen?, title? })
WriteBoxProps { fieldRef; text; placeholder; hint; area; added; onAdd; addOff?; improving; improves; sending; canSend; onSend; over?; tools? }
```
```rust
// ide-host/src/ops/jira.rs
jira_activity(host, window, base_url: Option<String>, key: String, limit: Option<u32>) -> IdeResult<Vec<JiraActivity>>
jira_dossier(host, window, base_url, key) -> IdeResult<JiraDossier>
jira_add_comment(host, window, base_url, key, markdown: String) -> IdeResult<()>
// ide-jira
pub struct JiraActivity { kind, author: Option<String>, at: String, from, to, text: Option<String>, url: String }
comment::post(client, key, wiki, cancel) -> IdeResult<JiraComment>; comment::delete(client, key, id, cancel)
// ide-factory
struct Words { title, detail: Option<String>, ask: Option<StandupQuestion>, stand: String, at_ms: f64 }
struct TicketStep { key, from, to }  struct Landing { version, commit, branch, at_ms, candidate, rechecked, … }  struct Workspace { state, path, branch, note, running }
```
Actions: `post`, `askLead`, `commentReply/Write/Post/Discard/Thread/Like/Edit/Delete/Send`, `undoChange`, `handToTeam`, `setAside`, `takeBack`.
Browser tests run on the sample client (`src/features/factory/sample/{client,ticket,comments,activity,task42,task-*}.ts`): every new command, action or field needs an answer there.

---

## 7. Backend needs

| # | Datum | What knows it already | Change |
|---|---|---|---|
| 1 | Overview lines, first wording, tone, freshness | the Lead; standup pattern | field on `TaskRecord` + `TaskDetail`, person actions (ask/reword, undo, first wording back), Lead tool action, `policy.rs`, prompt, `stand` check; bindings |
| 2 | Message **about** a comment, history row or the overview, kept in the task's talk | `TalkAbout` | optional `about` on `post` |
| 3 | Post at once (new or reply) without waking the Lead to check | `begin_post`, `posted`, `carry_out` | one action or a flag on `commentReply/commentWrite`; returns the outside id |
| 4 | Undo of a posted comment on a ticket **without a card** | `comment::post` returns it | `jira_add_comment` returns the comment + a delete command |
| 5 | Full Jira history with priority and created; more than 20 | changelog is fetched with `expand=changelog` | extend `kind_of`, raise the cap, or put it in the dossier |
| 6 | Worktree created time | the engine makes it (`WorkspaceState`) | `created_ms` on `Workspace`, `#[serde(default)]` |
| 7 | Required approvals | `AdoPolicyCheck.approvals` (`ide-azure-devops/src/model.rs:785`), `is_required` `:712`; read in `host/factory/review.rs` | `required: Option<u32>` on `PullRequest` |
| 8 | Build as a state, not words | `checks_line` `host/factory/review.rs:217` ("build running") | a state beside the string |
| 9 | Put taken-off work back | `dropped_ms` (`engine/worked.rs:488-502`) | reverse action; `view.rs:395` already hides dropped ones |
| 10 | Criterion's origin (ticket / Lead) | known when the plan is written | field on `TaskCheck`, or accept word matching |
| 11 | Who moved a ticket "from here" | `TicketStep` for the Lead only | `mirror::moved` (`host/factory/mirror.rs:92-104`) is the place: add `from` and record it on the task |
| 12 | Display names for `@login` | Jira user objects in the dossier | map on the frontend; unknown logins stay as they are |

All persisted additions need `#[serde(default)]` (state written by the previous version), `pnpm gen:bindings`, and new host sentences in `shared/hostWords.ts` / `hostSentences.ts`.

---

## 8. Files touched

| File (lines) | What lands there |
|---|---|
| `task/TicketPage.tsx` (985) + css (530) | dissolved into the one page; keep strip, Touches, Pages, Attachments, Jira facts |
| `task/Overview.tsx` (98) + css (66) | the page's order, overview, scroll container |
| `task/TaskPage.tsx` (265) | mirror and ticket without card use the same page; Escape layers |
| `task/TaskHeader.tsx` (139) + css (132) | ref, Details button, narrow rules, ticket header |
| `task/Properties.tsx` (345) + css (163) | Details: placeholders, marks, In Jira, Linked, History, overlay |
| `task/Activity.tsx` (554) + css (249) | tabs, filter, order, days, history rows, ask row |
| `task/stream.ts` (149), `activityState.ts` (114) | history rows, new filter, order, attachment, live question |
| `task/ActivityBox.tsx` (377), `shared/WriteBox.tsx` (303, css 180) | docked chat, pills |
| `task/TicketBox.tsx` (230) | folded into the chat |
| `task/JiraText.tsx` (96) + css (101) | ticket card |
| `task/CheckList.tsx` (171) + css (130) | criteria |
| `task/ticket.ts` (108), `ticketModel.ts` (256), `jira.ts` (65), `activate.ts` (358), `menu.ts` (219), `open.ts` (210) | routing, ref, menu entries |
| `shared/CommentCard.tsx` (315, css 260), `CommentThread.tsx` (393, css 163), `comments.ts` (455) | flat rows, icons, post at once + Undo |
| `shared/Message.tsx` (968, css 725) | flat message row, one action pair |
| `shared/MessageText.tsx` (470, css 338), `message-blocks.ts` (518) | document renderer |
| `shared/hostWords.ts` (328), `hostSentences.ts` (563) | new host lines |
| `src/ui/icons.tsx`, `src/styles/tokens.css` | hourglass, expand; line colour |
| `src/platform/locales/text/{en,zh}.json` | every new string |
| `src/features/factory/sample/*`, `client.ts`, `place/context.ts` | samples, page context |
| New: overview, document table + dialog, history derivation, ref helper | under `task/` and `shared/` |
| Rust: `fac/{model.rs 3191, state.rs, policy.rs, engine.rs, engine/{comments,talk,ticket,view,worked}.rs}`, `host/{factory/{tools,prompts,comments,review}.rs, ops/{factory 521,jira 376}.rs}`, `ide-jira/{activity 171, wiki 927, comment 49}.rs`, `src/bindings.ts` | §7 |
| `docs/en,zh/guide/software-factory/board.mdx` (en:72 "goal, checks, activity and properties") | words |

**Fought over by several behaviours:** `Activity.tsx`, `stream.ts`, `CommentCard/CommentThread/comments.ts`, `Message.tsx`, `MessageText/message-blocks`, `Properties.tsx`, `model.rs`, `tools.rs`, `en.json`/`zh.json`, `activate.ts`, `sample/*`.
**Shared beyond this page (restyling leaks):** `CommentThread`/`WriteBox`/`CheckList`/`WrittenText` are used by `changesDiff`, `ChangesThread`, `ReviewBox`, `ReviewThreads`, `ReviewPage`, `ReviewFindings`; `MessageText` and `Message` also by the Lead window.

---

## 9. Tests that will break

**`e2e/factory-task.spec.ts`**: 14 complementary "Properties"; 15 region "Checks"; 29-37 "Worktree" row; 41-47 region "Jira ticket", buttons "Less"/"Read", open by default; 53-55 "0 of 4"; 61-82 rows collapsed, failed text; 111-139 `[data-source] > header`; 143-152 needs in Properties; 159-169 tab `/#52 Refuse orders/`; 197-218 order Stuck/merge question in view; 235-251 "Back to #52"; 267-283 narrow: `#52` in view, properties under the page.
**`e2e/factory-ticket.spec.ts`**: nearly all: 14, 19-23, 34-40 (banner), 46-50 (region "Comments"), 56-60 + 120-129 (Lead Drafts It), 66-99 (Status button), 105-113, 135-137 (tab names), 142-144, 151, 165-176, 180-191 (details below), 197-207, 211-238.
**`e2e/factory-activity.spec.ts`**: 20-23 helpers; 45-53 opens at what waits, "Show 12 earlier"; 69-72; 82-134 inline reply, draft, post; 138-152 Resolve/Reopen; 156-184 "Where this comment goes", confirm before posting; 201-210 filter; 245-253 hint and own message at the end; 257-301.
**Other e2e**: `agentsPlace.spec.ts:34`; `factory-lead.spec.ts:140,179`; `factory-changes.spec.ts:156` (placeholder). `factory-review.spec.ts:91` asserts ReviewPage's own "Properties": must keep passing.
**vitest**
- `task/pages.test.tsx` 186, 191-221, 224-240, 243-254, 269-297 (absent rows: design wants placeholders), 300-337 (role log), 351-425, 510-549.
- `task/TicketPage.test.tsx`: nearly all. `task/JiraText.test.tsx` 20, 34, 38, 45-48.
- `task/Activity.test.tsx` 98-148, 185-308, 326-400, 436-448. `task/stream.test.ts` 13, 39, 55-124 (order, filters, folding).
- `shared/CommentCard.test.tsx` 38-114. `ticketModel.test.ts` 84-109, 123-160.
- **Survive if `factory.ticket.open {key}` keeps its id**: `comments.test.ts:11`, `needs.test.tsx:153`, `ReviewPage.test.tsx:80`, `Board.test.tsx:318`, `Standup.test.tsx:101`, `board/menu.test.ts:24,32`, `place/context.test.ts:101`, `open.test.ts` 92-116, 203-217, `activate.test.ts` 34-38. Those asserting `#n` in names change with the ref helper.
- Always: `src/platform/locales/textCatalog.test.ts`, `src/platform/webkitCompatibility.test.ts`.
**Rust**: the command-name list in `host/ops/jira.rs` tests, `ide-jira/src/activity.rs` tests (kinds, cap), `fac/engine/comments/tests.rs`, policy tests that enumerate actions.

---

## 10. Cannot be built as designed, and traps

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

## 11. Open questions

1. Title after the key: the team's name for the task (built) or the Jira summary (ticket card shows it anyway)?
2. May the Lead be woken at every stage change to write the overview (cost), or only when asked, with the computed text in between?
3. Post at once in Jira/PR without the Lead's check: for every comment, or keep "check first" as an entry in the box?
4. Can the person write to the Lead about a ticket that is theirs and not handed over?
5. "added by the Lead": accept word matching, or add the field?
6. Line colour: change `--border` for the whole app or add a token for this page? The owner asked for stronger borders.
