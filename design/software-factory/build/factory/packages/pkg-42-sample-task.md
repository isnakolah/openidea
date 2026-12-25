# Package 42: sample-task

Write the sample story of CRT-733 for every page of a task, one scene per artboard with exactly its name, so that browser tests and testers see what the canvas shows.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/sample/activity.ts`
- `src/features/factory/sample/board.ts`
- `src/features/factory/sample/changes.ts`
- `src/features/factory/sample/checks.ts`
- `src/features/factory/sample/comments.ts`
- `src/features/factory/sample/flows.ts`
- `src/features/factory/sample/review.ts`
- `src/features/factory/sample/standup.ts`
- `src/features/factory/sample/table.ts`
- `src/features/factory/sample/task-files.ts`
- `src/features/factory/sample/task-others.ts`
- `src/features/factory/sample/task-parts.ts`
- `src/features/factory/sample/task-pictures.ts`
- `src/features/factory/sample/task-sessions.ts`
- `src/features/factory/sample/task42.ts`
- `src/features/factory/sample/ticket.ts`
- `src/features/factory/sample/usage.ts`
- `src/features/factory/sample/scenes/activity.ts`
- `src/features/factory/sample/scenes/board.ts`
- `src/features/factory/sample/scenes/changes.ts`
- `src/features/factory/sample/scenes/review.ts`
- `src/features/factory/sample/scenes/standup.ts`
- `src/features/factory/sample/scenes/task.ts`
- `src/features/factory/sample/scenes/taskPage.ts`

New files:
- `src/features/factory/sample/story.ts`
- `src/features/factory/sample/scenes/onePage.ts`
- `src/features/factory/sample/scenes/commit.ts`
- `src/features/factory/sample/scenes/motion.ts`

Nobody else writes in these.

## Not yours, and limits

- `scene.ts`, `client.ts`, `current.ts`, `people.ts` are 15's: export your scenes under the names it imports.

## What it must look like and do

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- boards-one.mjs, boards-commit.mjs, boards-motion.mjs (the state of each board)
- logic/one.js:3-78, logic/data.js, logic/comments.js:20-51, logic/commit.js:14-50, logic/task.js
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] `scenes/onePage.ts` exports `onePageScenes`: Task, TaskReword, TaskChat, TaskChatWriting, TaskChatAnswer, TaskChatJira, TaskTicket, TaskTable, TaskComment, TaskHistory, TaskHistoryJira, TaskLight, TaskNarrow, TaskNarrowDetails, TicketNew, TicketFollowed, TaskBuilding, TaskFailed, TaskDone, FactoryBoard, Notice, NoticeWarn, NoticeError, NoticeLight, NoticeNarrow.
- [ ] `scenes/commit.ts` exports `commitScenes`: the 12 Commit names; `scenes/motion.ts` exports `motionScenes`: MotionAsk, MotionChat, MotionAttach, MotionStory, MotionBoard, MotionHand, MotionTicket, MotionLead (MotionHealth and MotionHealthAsk are 43's, MotionRun 37's). MotionStory and MotionBoard really go on after the answer, one step at a time.
- [ ] `story.ts`: one set of facts for all of them (people Ida Holm, Noor Bakr, Sam Okoro; project `orders`; keys CRT-…; pull request 8768), so every page agrees on numbers and times.
- [ ] Each scene opens the state of the artboard, theme included; the width is the test's matter.
- [ ] Overview lines, `sheet` with all reasons, history from Jira, a ticket with headings, table, code, files, a masked fake key that is clearly made up and split in the source.
- [ ] Older scenes keep working (other specs open them); fields that are required in the bindings are filled.
- [ ] Cards of the story carry `ticket` where the canvas does; #48, #49, #50, #53 have none.

### Motion

- [ ] Scenes only; the story scenes pause 900 ms between steps, and not at all under reduced motion.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] Every new scene opens without a page error: add the names to the list in 43's `e2e/factory.spec.ts` by naming them in your report (43 has them already in its brief).
- [ ] `lead.test.ts`, `client.test.ts`, and the vitest files that import your samples still find what they use.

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

### C5. Posting at once
```ts
act({ type: "commentPostNow", task: number, source: TaskCommentSource, text: string, replyTo: string | null })   // Option fields may be null
commands.jiraAddComment(baseUrl: string | null, key: string, markdown: string): JiraComment
commands.jiraDeleteComment(baseUrl: string | null, key: string, id: string): null
```
- `CommentPostNow` posts in Jira or on the pull request as the person, without waking the Lead. The receipt's `made` is the id of the comment (`TaskComment.id`). Undo is the existing `commentDelete { task, comment }`.
- `jira_add_comment` answers the comment now (was nothing). Both are for a ticket without a card.
- `replyTo` in Jira: a new comment on the ticket (Jira has no threads); the page nests it. In Azure DevOps: a real reply.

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

### C2. The Committer: sheet, rules, moves
```ts
export type CommitState = "sorting" | "ready" | "asks" | "heldBack";
export type CommitFileState = "added" | "modified" | "deleted" | "renamed";
export type LeftReason = "made" | "generated" | "notPartOfTask" | "yours" | "secret" | "eitherWay" | "tooLarge" | "onlySpaces";
export type LeftDecision = "included" | "leftOut" | "discarded" | "moved";
export type SecretKind = "fileName" | "privateKey" | "token" | "password" | "looksRandom";
export type SecretFound = { line: number; masked: string; kind: SecretKind; print: string };
export type SheetFile = { path: string; from: string | null; state: CommitFileState; added: number; removed: number };
export type LeftFile = { file: SheetFile; reason: LeftReason; why: string; by: string | null; secrets: SecretFound[]; decision: LeftDecision | null; canDiscard: boolean; movedTo: number | null };
export type SheetCommit = { commit: string; subject: string; body: string | null; files: SheetFile[]; pushed: boolean };
export type CommitSheet = { state: CommitState; candidate: string | null; commits: SheetCommit[]; left: LeftFile[]; sorting: SheetFile[]; adding: string[]; decision: string | null; note: string | null; undo: string | null; pushed: boolean; atMs: number };
export type CommitGroup = "concern" | "handOver";
export type CommitMessageStyle = "history" | "conventional" | "subjectAndReason";
export type CommitLastLine = "nothing" | "signedOff" | "coAuthored";
export type CommitRules = { never: string[]; largerThanKb: number; group: CommitGroup; message: CommitMessageStyle; lastLine: CommitLastLine };
export type OwnFiles = "inHistory" | "keptOut";
export type PlannedCommit = { id: string; subject: string; body: string | null; files: SheetFile[] };
export type OwnCommitPlan = { id: string; branch: string; head: string; commits: PlannedCommit[]; left: LeftFile[]; note: string | null };
export type OwnCommitDone = { branch: string; commits: string[]; note: string | null };
// TaskDetail gains (optional, absent from an older host): sheet?: CommitSheet | null
// Delegation gains (optional, absent from an older host): commit?: CommitRules; ownFiles?: OwnFiles
act({ type: "commitInclude", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitLeaveOut", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitDiscard", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitMoveToTask", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitMessage", task: number, commit: string, message: string })   // Option fields may be null
act({ type: "commitNotSecret", task: number, path: string, prints: string[] })   // Option fields may be null
act({ type: "commitUndo", task: number, undo: string })   // Option fields may be null
commands.factorySheetDiff(task: number, commit: string | null): string
commands.factoryCommitPlan(paths: string[], request: RequestId): OwnCommitPlan
commands.factoryCommitCreate(plan: OwnCommitPlan, request: RequestId): OwnCommitDone
commands.factoryCommitUndo(commits: string[]): null
```
- `Default` of `CommitRules` = the presets on the canvas: never `.openidea/**`, `.env*`, `*.pem`, `*.key`, `test-results/**`, `tmp/**`; 1024 KB; Concern; History; Nothing. `Default` of `OwnFiles` = `InHistory` (what an old record meant); a NEW setup writes `KeptOut`.
- `SecretFound.masked` never holds more than the first 4 characters and dots. `print` is a blake3 hash (hex) of the value: "Not a Secret" remembers the print, never the value. No other field, log line, error, prompt or diff may hold the value.
- `sheet.decision` is the id of the open decision that belongs to the sheet (a normal `Decision` of kind `choice`, id prefix `commit-`). Its options, in this order. EitherWay: `leaveOut` "Leave It Out" (recommended), `include` "Include It", `move` "Move to Its Own Task". Secret: `moveKey` "Move It to .env.local" (recommended), `notSecret` "Not a Secret". An EitherWay question blocks nothing (`blocks` empty, the file stays out, the candidate goes on to the Tester). A Secret question holds back only when the file is needed (state `HeldBack`).
- `undo` names the last move that can be taken back; `CommitUndo` answers it. After the first push there is no undo and no message change: `pushed` is true and the page hides both.
- `factory_sheet_diff`: unified diff of one commit of the sheet, or with `commit: null` of every file left out, being added or being sorted, against the base. Always masked. Files over the size limit and binary files have a header and no body.
- `CommitMoveToTask` answers a receipt whose `made` is the number of the new card (as text). Its title is the file's reason in words ("Reformat OrderMapper.cs"), its one check "The change is in, and nothing else changes", and it starts from a patch kept in the factory's data folder.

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
- `scratch/impl3/text/42.en.json` and `42.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/42.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/42.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/42-sample-task.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/task.md

#### 3. Artboards → areas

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



## Addendum from the orchestrator (binding)

`e2e/motion.spec.ts` (package 14, on disk) opens the scene `MotionBoard` and presses "Add It": the scene must exist under exactly that name and behave as the canvas artboard does. Read that spec and `factory/reports/14-motion-tokens.md`.
- `e2e/statusNews.spec.ts` (package 16, on disk) needs the scenes `Notice`, `NoticeWarn`, `NoticeError` and `NoticeNarrow`: `factory/reports/16-notices.md` lists what each must contain. Read that spec; 12 of its tests fail without them.
- From package 30 (board, on disk; `factory/reports/30-board.md` and `e2e/factory-board.spec.ts`): the scene `CommitAsk` needs a decision whose id starts with `commit-`, empty `blocks` and the three answers (Leave It Out, Include It, Move to Its Own Task); CRT-820 in `MotionHand` is an assigned ticket; the spec also opens `FactoryBoard` (package 43) and `MotionBoard`.
- `CommitAsk` (from packages 30 and 31, on disk): two blocking and two non-blocking waits; the commit question has an id starting with `commit-`, empty `blocks`, answers "Leave It Out", "Include It", "Move to Its Own Task"; CRT-733 is in Testing, ordered after #44, in a working state (not `needsYou`), so it stays third in its column as `scratch/shots2/commit/CommitAsk.png` shows.
- From package 19 (overview and criteria, on disk; `factory/reports/19-overview-criteria.md`, "Package 42"): `mark: "waits"` for ring lines; `about.place: "overview"` on messages about the overview; `TaskReword` calls `openOverviewForm(52)`; the flow in `TaskFailed` has a `run.candidate` equal to the check's `candidate`. `e2e/factory-overview.spec.ts` names the scenes it opens: read it.
- From package 39 (build, on disk; `factory/reports/39-build.md`): scenes that show the title bar's Build sign fill `useBuildMarks` after the project opens, with today's date and the exact values that report lists (read `e2e/buildControl.spec.ts`).
- From package 21 (activity, on disk; `factory/reports/21-activity.md` and `e2e/factory-activity.spec.ts`): scenes `TaskComment`, `TaskHistoryJira`, `MotionStory`, and the new `Task` and `TaskHistory`; `TaskHistoryJira` shows exactly "Showing 4 of 11: Jira".
- From package 20 (details and history, on disk; `factory/reports/20-details-history.md`): scenes that show History supply `answers.ticketHistory`, or the pictures lack Jira's history lines.
- From package 23 (chat, on disk; `factory/reports/23-chat.md` and `e2e/factory-chat.spec.ts`): the six chat scenes, each with what that report lists; `TaskChatJira` is light, with the commenter's comment, the person's own reply and no open question.
- Before you write, list `factory/reports/` and read `factory/build-log.md`: every line that names your package or a file of yours is yours to do, and every report's "For package NN" with your number.
- From package 18 (task page, on disk; `factory/reports/18-task-shell.md` and its two browser specs): the scenes `TaskTicket`, `TaskLight`, `TaskNarrow`, `TaskNarrowDetails`, `TicketNew` and `TicketFollowed`, each showing what that report lists.
- From package 28 (team and access, on disk; `factory/reports/28-team-access.md`): the scenes `CommitTeam` and `CommitRules` with what that report lists.
- From package 35 (the person's own Sort and Commit, on disk; `factory/reports/35-own-commit.md` and `e2e/sortCommit.spec.ts`): scenes `CommitOwn` and `CommitOwnPlan` with the exact list and data that report gives; they replace the spec's `commands.*` calls.
- From package 34 (Changes page with the Committer's commits, on disk; `factory/reports/34-changes-commit.md` and `e2e/factory-commit.spec.ts`): its commit scenes with masked patches; no unmasked secret value anywhere in the sample's data, also not in a field the page does not show.
- The person's order of 23 Dec: a project that already has a factory made by the previous version must open in the new version and simply work (package 46, `pkg-46-migration.md`). In your files, never assume a field the previous version did not store is present: an older task, question, comment or setting shows a sensible value, never a crash, an empty box, "undefined", a negative number or a date of 1970. Package 46 may leave exact changes for you under your number in `reports/46-migration.md`: read it before you finish if it exists.
