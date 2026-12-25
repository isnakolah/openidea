# Package 02: task-engine

Give a task a written overview, let the person ask the Lead inside a task and post at once, and bring in what the page's history and details need from Jira and the pull request. Everything keeps working without a Lead, without Jira and without Azure DevOps.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `crates/ide-factory/src/engine/talk.rs`
- `crates/ide-factory/src/engine/comments.rs`
- `crates/ide-factory/src/engine/comments/tests.rs`
- `crates/ide-factory/src/engine/worked.rs`
- `crates/ide-factory/src/engine/mirror.rs`
- `crates/ide-factory/src/engine/review.rs`
- `crates/ide-factory/src/engine/reviewing.rs`
- `crates/ide-factory/src/standup.rs`
- `crates/ide-factory/src/engine/standup.rs`
- `crates/ide-host/src/factory/comments.rs`
- `crates/ide-host/src/factory/mirror.rs`
- `crates/ide-host/src/factory/review.rs`
- `crates/ide-host/src/factory/reviewing.rs`
- `crates/ide-host/src/factory/worked.rs`
- `crates/ide-jira/src/activity.rs`
- `crates/ide-jira/src/comment.rs`
- `crates/ide-jira/src/wiki.rs`
- `crates/ide-jira/src/lib.rs`
- `crates/ide-jira/src/api.rs`
- `crates/ide-host/src/ops/jira.rs`
- `crates/ide-factory/src/engine/orders.rs`
- `crates/ide-factory/src/engine/ticket.rs`
- `crates/ide-factory/src/engine/outside.rs`

New files:
- `crates/ide-factory/src/engine/overview.rs`

Nobody else writes in these.

## Not yours, and limits

- `engine/learn.rs:37` has a `TODO(human)`: not yours, leave it.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **Task**: `all/all-Task.png` · `wide/Task-1100.png` · `wide/Task-900.png`
- **TaskReword**: `all/all-TaskReword.png` · `wide/TaskReword-1100.png` · `wide/TaskReword-900.png`
- **TaskChatWriting**: `all/all-TaskChatWriting.png` · `wide/TaskChatWriting-1100.png` · `wide/TaskChatWriting-900.png`
- **TaskChatAnswer**: `all/all-TaskChatAnswer.png` · `wide/TaskChatAnswer-1100.png` · `wide/TaskChatAnswer-900.png`
- **TaskChatJira**: `all/all-TaskChatJira.png` · `wide/TaskChatJira-1100.png` · `wide/TaskChatJira-900.png`
- **TaskHistory**: `all/all-TaskHistory.png` · `wide/TaskHistory-1100.png` · `wide/TaskHistory-900.png`
- **TaskHistoryJira**: `all/all-TaskHistoryJira.png` · `wide/TaskHistoryJira-1100.png` · `wide/TaskHistoryJira-900.png`
- **TicketFollowed**: `all/all-TicketFollowed.png` · `wide/TicketFollowed-1100.png` · `wide/TicketFollowed-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/one.js:154-402 (what the overview says at each stage)
- logic/comments.js:92-167
- logic/one.js:42-78 (every history line)

## Checklist

- [ ] `engine/overview.rs`: copy the pattern of `engine/standup.rs` and `standup.rs Words`. `stand` = fingerprint of state, checks, candidate, decision, hold, pull request, landing; `shown` gives `None` when it no longer fits, unless a request is pending.
- [ ] `ask`: needs text or a tone; writes a message of the person into the task's talk with `about.place = Overview`, wakes the Lead, keeps its id in `asked`. A tone alone writes the sentence "Plainer words, please." / "Shorter, please." / "More detail, please.".
- [ ] `write`: 1 to 5 lines, each at most 240 characters, no line breaks; the first ever is kept as `first`, the one before as `before`; answers the open request. `undo` swaps `before` in, `first` puts the first one back; both without the Lead.
- [ ] The Lead is told of old overviews only with the next thing it is awake for (the `Book.untold` way), never woken for them.
- [ ] `talk::ask_in_task`: message in the task's talk, to the Lead unless it names a member; allowed on cards that are only yours in Jira. `orders.rs`: text whose `about.place` is `Health` is never carried out as an order.
- [ ] `comments::post_now`: draft and post in one step, no `ask_lead`; `H/comments.rs` posts it (Jira comment, or thread / reply in Azure DevOps) and the receipt's `made` is the comment id. A failure leaves the text as a draft with its reason, so nothing written is lost.
- [ ] `ide-jira/activity.rs kind_of`: priority, created, assignee, description, attachment, link, sprint; cap 200, newest kept. `wiki.rs`: a table without a header row, `\\\\` line breaks, `{expand}` title as a heading; write `|` in a cell escaped.
- [ ] `jira_add_comment` answers the comment; `jira_delete_comment` new, both in `ops/jira.rs` and its command list.
- [ ] `H/review.rs`: `required` from the branch policy (`AdoPolicyCheck.approvals` where `is_required`), `build` and `build_url` from the policy build check, beside today's `checks` words.
- [ ] `mirror::moved` records `TicketMove { from, to, by }`: You when the person moved it here, Lead for its `TicketStep`, Outside with the author from the changelog. Keep the newest 50.
- [ ] `worked::put_back`: undoes a taken-off conversation, branch, commit or pull request (`dropped_ms` back to `None`); only for the same work, only once.
- [ ] The first outward act of a factory (post, push, pull request, move in Jira) sets `state.outward` when it is empty: say in words what it was ("A pull request was opened for CRT-733").

## Tests you write

- [ ] `engine/overview` unit tests: written, goes stale when a check fails, undo, first wording back, two requests in a row, a tone without text, refused for a Builder.
- [ ] `engine/comments/tests.rs`: post at once in Jira and as a reply on the pull request; failure keeps the draft; nothing wakes the Lead.
- [ ] `activity.rs`: each new kind, the cap, an unknown kind left out.
- [ ] `wiki.rs`: a table without header, a cell with `|`.
- [ ] `worked`: take off, put back, take off again.
- [ ] orders: "Those are done" from Health closes nothing, the same text from the Lead window still does.
- [ ] The command-name list in `ops/jira.rs` tests.

Unit tests beside the code; scenario tests in the style of `engine/scenarios.rs`. Git tests in a temporary repository with their own `user.name`/`user.email`, no network.

## Contracts

Written once for Rust and TypeScript. `struct` and `enum` are declared by package 01 (C10: 12, C11: 13) with camelCase JSON; `add X` = new fields on an existing struct, each `#[serde(default)]`; `action` = variant of `FactoryAction`; `edit` = variant of `SetupEdit`; `command` = function in `ide-host::ops` with `host` and `window` first.

### C3. The overview of a task
```text
enum OverviewMark { None, Passed, Failed, You, Waits }
enum OverviewTone { Shorter, Plainer, Detailed }
struct OverviewLine { mark: OverviewMark, text: String }
struct TaskOverview { lines: Vec<OverviewLine>, tone: Option<OverviewTone>, reworded: bool, at_ms: f64, asked: Vec<String>, pending: bool, can_undo: bool }
add TaskDetail { overview: Option<TaskOverview> }
action OverviewAsk { task: u32, text: String, tone: Option<OverviewTone> }
action OverviewWrite { task: u32, lines: Vec<OverviewLine> }
action OverviewUndo { task: u32 }
action OverviewFirst { task: u32 }
```
- `overview` is `null` when nobody wrote one, or when what was written no longer fits the state of the task. The page then shows lines it computes itself from the record (`task/overviewLines.ts`), so there is never an empty overview.
- `asked` = ids of messages in `TaskDetail.messages` that are about the overview (their `about.place` is `overview`). `pending` = one of them is not answered yet.
- `OverviewAsk` needs text or a tone. `OverviewWrite` is the Lead's only (tool `board_overview`), 1 to 5 lines, each at most 240 characters.
- The Lead is not woken for a new stage. It is told with the next thing it is awake for that the overview is old; it is woken at once only by `OverviewAsk`.
- Rust: `engine::overview::{ask, write, undo, first}(c, …)`, `engine::overview::shown(state, record) -> Option<TaskOverview>`, `engine::overview::stale(state) -> Vec<u32>` (02). Kept on `TaskRecord.overview: Option<KeptOverview>` (01 declares it in `state.rs`: `{ lines, first: Option<Vec<OverviewLine>>, before: Option<Vec<OverviewLine>>, tone, stand: String, at_ms, asked: Vec<String> }`).

### C4. Asking inside a task, and where a question comes from
```text
enum TalkPlace { Health, Overview, Comment, History }
add TalkAbout { place: Option<TalkPlace>, of: Option<String> }
action AskInTask { task: u32, text: String, about: Option<TalkAbout>, proof: Vec<Proof> }
```
- `AskInTask` puts the person's message into the task's own talk, addressed to the Lead unless the text names a member. The receipt's `message` is its id. `about` says what it is about: `of` is the id of the comment, message or history row; `quote` holds its words.
- The answer is found as today: `message.deliveries[].answer` is the id of the answering message; `queued` or `pickedUp` = being read.
- For a card that is only yours in Jira (`mirror`), the Lead answers and changes nothing: the action is allowed there.
- A message from Health is `askLead` with `about: { place: "health", of: <suggestion, rule or proposal id> | null, … }`. Text with `place: health` never goes through `orders::carry_out` ("Those are done" under Health closes nothing).
- Rust: `engine::talk::ask_in_task(c, task, text, about, proof)` (02).

### C5. Posting at once
```text
action CommentPostNow { task: u32, source: TaskCommentSource, text: String, reply_to: Option<String> }
command jira_add_comment(base_url: Option<String>, key: String, markdown: String) -> JiraComment
command jira_delete_comment(base_url: Option<String>, key: String, id: String) -> ()
```
- `CommentPostNow` posts in Jira or on the pull request as the person, without waking the Lead. The receipt's `made` is the id of the comment (`TaskComment.id`). Undo is the existing `commentDelete { task, comment }`.
- `jira_add_comment` answers the comment now (was nothing). Both are for a ticket without a card.
- `replyTo` in Jira: a new comment on the ticket (Jira has no threads); the page nests it. In Azure DevOps: a real reply.
- Rust: `engine::comments::post_now(c, task, source, text, reply_to)` (02); `comments::goes_outside` in `ops/factory.rs` (01) must be true for it.

### C6. History of a ticket, and a pull request's state
```text
enum TicketMover { You, Lead, Outside }
struct TicketMove { from: Option<String>, to: String, by: TicketMover, who: Option<String>, at_ms: f64 }
enum BuildState { Running, Passed, Failed }
add TaskDetail { ticket_moves: Vec<TicketMove>, workspace_ms: Option<f64> }
add PullRequest { required: Option<u32>, build: Option<BuildState>, build_url: Option<String> }
action PutBackWork { task: u32, work: String }
command jira_activity(base_url: Option<String>, key: String, limit: Option<u32>) -> Vec<JiraActivity>
```
- `jira_activity` keeps its shape; new kinds: `"priority"`, `"created"`, `"assignee"` (when missing today), `"description"`, `"attachment"`, `"link"`, `"sprint"`. Unknown kinds are left out. Cap 200, oldest dropped first.
- `required` = approvals the target branch asks for; `null` = not known (then say "1 approval", not "1 of 2").
- `PutBackWork` undoes "Take the branch off CRT-806" (`work` = the id that was taken off). Rust: `engine::worked::put_back(c, task, work)` (02).
- `TaskRecord.workspace_ms`, `TaskRecord.ticket_moves` (01 declares; `workspace_ms` is filled in `engine.rs` when a workspace starts (01); `ticket_moves` in `engine/mirror.rs` and `H/mirror.rs moved` (02)).

### C1. The role Committer
```text
enum Role += { Committer }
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

**Rust.** Every command answers `IdeResult<T>`; errors are converted at the crate edge. Commands are declared once, in `ide-host::ops`. Long work through `spawn_blocking` and with the `CancellationToken`. Lines are 0-based, columns UTF-16. Everything stored gets `#[serde(default)]`: data of the previous version must load. Host sentences are written in plain English with a fixed shape, because the page translates them by pattern (22 owns the table): list each new one in your report. No `unwrap` outside tests. `cargo clippy -D warnings` must have nothing to say: no needless clones, no unused arguments.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/02-task-engine.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/task.md

##### 4.1 How the ticket body reaches the UI
Jira Server/DC REST v2. **Wiki markup → GFM Markdown in Rust** (`crates/ide-jira/src/wiki.rs::wiki_to_markdown`), not ADF, not HTML. `JiraIssue{description, descriptionWiki, descriptionLossy, whatAndWhy, acceptance[], questions[], sections[{heading,level,markdown}], …}`; comments `JiraComment.markdown`.

Conversion today: headings → `#…`; nested lists; `{code:lang}` → fenced with lang; `{noformat}` → fence `noformat`; `{quote}`/`bq.` → `>`; `{panel:title=…}` → quote with bold title; info/note/warning/tip → quote starting **Info** etc.; tables → GFM; `[~user]` → `@login`; images → `![](file)`; `[^file]` stays as text; `[label|^file]` → link `(^file)`.
Lossy: colours dropped; `|` in a cell not escaped; multi-line cells unsupported; header cells inside a row flattened; table without header → empty header row; `{expand}`, `{toc}`, `{anchor}`, `\\` line breaks pass through as text.

Rendered today three ways: `WrittenText` (task page's Jira text, comments), `useMarkupHtml` + `dangerouslySetInnerHTML` (ticket page), plain `MessageText` (messages).
**One renderer needs:** heading level, code language + highlighter, quote author / panel tone, table component, file chip fed by `JiraAttachment{filename,size,url,mimeType}`, login → display name map (the dossier has assignee, reporter, comment authors), empty header rows, line breaks. `shaped()`/caption heuristics (`message-blocks.ts:384`) reshape an agent's prose; the ticket must be rendered **without** them.

##### 4.2 Overview text
Nothing named `overview` or `summary` exists on `TaskCard`, `TaskDetail` or `TaskRecord` (`fac/state.rs:267`). Nearest: `goal`, `card.line` (computed), `findings`, `TaskRecord.news`.
**Pattern to copy: the standup.** `Words{title,detail,ask,stand,at_ms}` (`fac/standup.rs:68`): `stand` is a fingerprint of the task's state, so stale words are dropped by themselves; `Asked{message,task,section,question}` ties a wish to its Lead message; `engine/standup.rs::{ask,write,answered}`; actions `StandupAsk/StandupWrite`; tool `board_standup` (`host/factory/tools.rs:414,965`); brief `prompts.rs:194,653`; permission rows `policy.rs:207,272,348`.
Shape needed on `TaskRecord` with `#[serde(default)]`: lines `{mark: ok|bad|you|none, text, action?}`, the Lead's first wording, tone, `stand`, `at_ms`, asked messages. Rewording = person's request → Lead → write; Undo and "Put the Lead's First Wording Back" are local swaps of stored text, no Lead turn.
Cost: one Lead turn per stage change unless the computed fallback is accepted between turns. Without a Lead, planned, or stale: fallback only.
`agents.askAside` (`shared/improve.ts`) could reword locally, but the owner asked for the Lead.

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


#### 7. Backend needs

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


