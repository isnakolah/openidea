# Package 08: start-undo-runner

Start the team with its cards and leave the person's where they are, let a task go on from a branch without moving it, take the start back completely while that is still true, and carry out the new effects.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `crates/ide-factory/src/engine/start.rs`
- `crates/ide-factory/src/factory.rs`
- `crates/ide-factory/src/factory/tests.rs`
- `crates/ide-factory/src/files.rs`
- `crates/ide-host/src/factory/mod.rs`
- `crates/ide-host/src/factory/runner.rs`
- `crates/ide-host/src/factory/versions.rs`
- `crates/ide-host/src/factory/on_word.rs`
- `crates/ide-host/tests/integration/factory.rs`

New files:
- `crates/ide-host/src/factory/undo_start.rs`

Nobody else writes in these.

## Not yours, and limits

- Never delete a branch, file or worktree the factory did not make. When in doubt it stays and is named in `kept_files`.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **SetupStarted**: `all/all-SetupStarted.png` · `wide/SetupStarted-1100.png` · `wide/SetupStarted-900.png`
- **SetupUndoLight**: `all/all-SetupUndoLight.png` · `wide/SetupUndoLight-1100.png` · `wide/SetupUndoLight-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/setup.js:225-235, 302-348 (start and undo)
- src/setup.mjs (the undo dialog: Removed / Stays)

## Checklist

- [ ] `engine/start.rs begin`: only `whose: Team` becomes the team's (Planned, in `order`); a Jira ticket of the person stays a `mirror` card; a branch, conversation or pull request becomes a card with `own`; other people's stay what the board makes of them. Finished work as today.
- [ ] `start::hand_over_own(c, task)`: `HandToTeam` for a card with `own`: goal and checks from the setup's drafts, `start_commit` = `own.commit`, `own` cleared, a message says "It goes on from your 6 commits, in its own copy. Your branch stays as it is." Uncommitted files are not taken along: say so when there are any.
- [ ] `runner.rs` worktree: with `start_commit` a NEW branch from that commit; the person's branch is never checked out or moved. `base` stays the project's branch. A card with `left_patch` (Move to Its Own Task) starts from the base with that patch applied.
- [ ] `runner.rs` effects: `Recommit { move_id }` → `committer::recommit`; `role_id` arm; before `OpenPullRequest` and at `Integrate`, `commits::waiting_out` reminds once (a normal message of the Committer, not a stop).
- [ ] `undo_start.rs`: `preview` and `undo`. Order: stop everybody, close sessions, remove the factory's worktrees and the branches it made (recorded, not by name), refs under `refs/openidea/factory/`, the folder `.openidea/factory/` (a file the person changed stays and is named), the record, the owner file, the service at boot, `accepted_ms` back to `None`. Every step can run again after a crash; nothing half done is left without being said.
- [ ] Possible only while `state.outward` is `None` and no task has landed; the sentence says what happened otherwise.
- [ ] `files.rs` CONFIG: `build = "…"` and `tests = "…"` from the plan, read by landing, the Tester's tool and setup; the Committer's rules and `own_files` with the agreement. Old files without them load.
- [ ] `factory.rs`: `activate` takes the plan's talk over into the Lead's; `started_ms`.
- [ ] `versions.rs`: the list of the person's edits by file, `pub(crate) fn by_hand(running, task) -> BTreeSet<String>` for 10.

## Tests you write

- [ ] `factory/tests.rs:141, 153, 396, 578, 611` and `tests/integration/factory.rs:255-690`: the new meaning of who gets what.
- [ ] Hand over a branch: the branch still points where it did, the task's worktree starts at its commit, uncommitted files are still in the person's folder.
- [ ] Undo the start on a repository with: a worktree of the person, a branch named `factory/x` made by the person, an edited file in `.openidea/factory/`: all three survive, all of ours is gone.
- [ ] Undo refused after a push; undo interrupted after each step and run again.
- [ ] Start with 0 team cards is refused with a sentence.

Unit tests beside the code; scenario tests in the style of `engine/scenarios.rs`. Git tests in a temporary repository with their own `user.name`/`user.email`, no network.

## Contracts

Written once for Rust and TypeScript. `struct` and `enum` are declared by package 01 (C10: 12, C11: 13) with camelCase JSON; `add X` = new fields on an existing struct, each `#[serde(default)]`; `action` = variant of `FactoryAction`; `edit` = variant of `SetupEdit`; `command` = function in `ide-host::ops` with `host` and `window` first.

### C9. The project before its start
```text
enum FoundWhose { Team, You, Other }
enum OwnWorkKind { Branch, Conversation, PullRequest }
struct OwnWork { kind: OwnWorkKind, label: String, branch: Option<String>, commit: Option<String>, commits: u32, uncommitted: u32, last_ms: Option<f64>, session: Option<String>, agent: Option<String>, pull_request: Option<u32>, url: Option<String>, threads: u32, author: Option<String>, asks_review: bool }
struct FoundEvidence { id: String, kind: EvidenceKind, text: String, meta: Option<String>, url: Option<String> }
enum EvidenceKind { Ticket, Branch, Commit, PullRequest, Conversation, Document, File, Comment }
enum TryState { NotTried, Trying, Passed, Failed, CanNotRun }
struct TriedCommand { command: Option<String>, from: Option<String>, state: TryState, ms: Option<f64>, passed: Option<u32>, total: Option<u32>, failing: Vec<FailingTest>, missing: Option<MissingTool>, note: Option<String> }
struct FailingTest { name: String, why: Option<String> }
struct MissingTool { name: String, said: String, install: Option<String> }
struct FollowedFile { path: String, lines: Option<u32>, items: Option<u32>, skill: bool }
struct LeftFolder { path: String, uncommitted: u32, here: bool }
struct TicketCounts { tracker: String, mine: u32, others: u32, pull_requests: u32, read: u32, total: Option<u32> }
enum GitState { Ready, NoRepository, NoCommit }
struct SetupFacts { build: TriedCommand, tests: TriedCommand, runs: Vec<String>, follows: Vec<FollowedFile>, tickets: Vec<TicketCounts>, left: Vec<LeftFolder>, old_branches: u32, git: GitState, commits_read: u32 }
struct SetupLine { id: String, who: String, text: String, at_ms: f64, options: Vec<String>, question: Option<String>, answered: bool, pending: bool }
struct SetupLook { stacks: Vec<String>, branches: u32, trackers: Vec<String>, trackers_signed_in: bool, agent: Option<String>, agent_installed: bool, agent_install: Option<String>, git: GitState, first_commit_files: u32, left_out: Vec<String>, host: Option<String>, can_open_pull_requests: bool, kept: bool }
struct FirstCommitFile { path: String, folder: bool, wanted: bool, why: Option<String> }
enum StartUndoKind { Folder, Copies, Messages, Record }
struct StartUndo { possible: bool, why_not: Option<String>, removes: Vec<StartUndoLine>, stays: Vec<StartUndoLine>, kept_files: Vec<String> }
struct StartUndoLine { kind: StartUndoKind, text: String, meta: Option<String> }
add FoundTask { whose: FoundWhose, column: TaskState, reason: Option<String>, order: Option<u32>, work: Option<OwnWork>, key: Option<String>, status: Option<String>, assignee: Option<String>, drafted: Vec<String>, evidence: Vec<FoundEvidence>, number: Option<u32> }
add Setup { facts: Option<SetupFacts>, talk: Vec<SetupLine>, stopped: bool, accepted_ms: Option<f64>, progress: Option<String>, share: Option<f64> }
add TaskCard { own: Option<OwnWork> }
add FactorySnapshot { started_ms: Option<f64>, start_can_be_undone: bool }
edit Whose { task: String, whose: FoundWhose }
edit First { task: String }
edit Same { task: String, other: String }
edit NotPart { task: String, evidence: String }
edit Add { title: String }
edit Command { which: SetupCommand, line: String }
edit Follow { path: String, on: bool }
edit AnswerQuestion { line: String, text: String }
enum SetupCommand { Build, Tests }
command factory_setup_look() -> SetupLook
command factory_setup_forget() -> ()
command factory_setup_try(which: Vec<SetupCommand>) -> ()
command factory_setup_ask(text: String) -> ()
command factory_setup_first_commit() -> Vec<FirstCommitFile>
command factory_setup_repository(files: Vec<String>, message: String) -> ()
command factory_undo_start_preview() -> StartUndo
command factory_undo_start() -> ()
```
- Found cards are drawn by one adapter in the page (`setup/plan/foundCard.ts`). `number` is the number the card gets at the start; before that only a team card without a ticket shows it ("#58").
- `SetupEdit`s that name their target (`whose`, `first`, `same`, `notPart`, `editTask`, `accept`, `command`, `follow`) are accepted at ANY revision while the target exists. Only `factory_activate(revision)` is strict.
- After the start `factory_setup` still answers the review, read-only, with `acceptedMs` set ("What Was Found"). A page must therefore test `acceptedMs == null` for "setup is open".
- `factory_setup_try` and `factory_setup_ask` answer at once; results arrive through `FactoryChanged` and `Setup`.
- `own` on a card = work of the person that is not a Jira ticket; such a card has no `mirror`. `handToTeam { task }` works for it too and starts the task from `own.commit` on a new branch; the person's branch is never moved.
- `Setup.share` 0…1 for the progress line; `progress` = the sentence beside it in English host words ("Jira tickets, 14 of 31"), translated by the page like other host sentences.
- Undo the Start: `possible` until the first finished task, push, pull request or comment; `whyNot` says which.

### C2. The Committer: sheet, rules, moves
```text
enum CommitState { Sorting, Ready, Asks, HeldBack }
enum CommitFileState { Added, Modified, Deleted, Renamed }
enum LeftReason { Made, Generated, NotPartOfTask, Yours, Secret, EitherWay, TooLarge, OnlySpaces }
enum LeftDecision { Included, LeftOut, Discarded, Moved }
enum SecretKind { FileName, PrivateKey, Token, Password, LooksRandom }
struct SecretFound { line: u32, masked: String, kind: SecretKind, print: String }
struct SheetFile { path: String, from: Option<String>, state: CommitFileState, added: u32, removed: u32 }
struct LeftFile { file: SheetFile, reason: LeftReason, why: String, by: Option<String>, secrets: Vec<SecretFound>, decision: Option<LeftDecision>, can_discard: bool, moved_to: Option<u32> }
struct SheetCommit { commit: String, subject: String, body: Option<String>, files: Vec<SheetFile>, pushed: bool }
struct CommitSheet { state: CommitState, candidate: Option<String>, commits: Vec<SheetCommit>, left: Vec<LeftFile>, sorting: Vec<SheetFile>, adding: Vec<String>, decision: Option<String>, note: Option<String>, undo: Option<String>, pushed: bool, at_ms: f64 }
enum CommitGroup { Concern, HandOver }
enum CommitMessageStyle { History, Conventional, SubjectAndReason }
enum CommitLastLine { Nothing, SignedOff, CoAuthored }
struct CommitRules { never: Vec<String>, larger_than_kb: u32, group: CommitGroup, message: CommitMessageStyle, last_line: CommitLastLine }
enum OwnFiles { InHistory, KeptOut }
struct PlannedCommit { id: String, subject: String, body: Option<String>, files: Vec<SheetFile> }
struct OwnCommitPlan { id: String, branch: String, head: String, commits: Vec<PlannedCommit>, left: Vec<LeftFile>, note: Option<String> }
struct OwnCommitDone { branch: String, commits: Vec<String>, note: Option<String> }
add TaskDetail { sheet: Option<CommitSheet> }
add Delegation { commit: CommitRules, own_files: OwnFiles }
action CommitInclude { task: u32, paths: Vec<String> }
action CommitLeaveOut { task: u32, paths: Vec<String> }
action CommitDiscard { task: u32, paths: Vec<String> }
action CommitMoveToTask { task: u32, paths: Vec<String> }
action CommitMessage { task: u32, commit: String, message: String }
action CommitNotSecret { task: u32, path: String, prints: Vec<String> }
action CommitUndo { task: u32, undo: String }
command factory_sheet_diff(task: u32, commit: Option<String>) -> String
command factory_commit_plan(paths: Vec<String>, request: RequestId) -> OwnCommitPlan
command factory_commit_create(plan: OwnCommitPlan, request: RequestId) -> OwnCommitDone
command factory_commit_undo(commits: Vec<String>) -> ()
```
- `Default` of `CommitRules` = the presets on the canvas: never `.openidea/**`, `.env*`, `*.pem`, `*.key`, `test-results/**`, `tmp/**`; 1024 KB; Concern; History; Nothing. `Default` of `OwnFiles` = `InHistory` (what an old record meant); a NEW setup writes `KeptOut`.
- `SecretFound.masked` never holds more than the first 4 characters and dots. `print` is a blake3 hash (hex) of the value: "Not a Secret" remembers the print, never the value. No other field, log line, error, prompt or diff may hold the value.
- `sheet.decision` is the id of the open decision that belongs to the sheet (a normal `Decision` of kind `choice`, id prefix `commit-`). Its options, in this order. EitherWay: `leaveOut` "Leave It Out" (recommended), `include` "Include It", `move` "Move to Its Own Task". Secret: `moveKey` "Move It to .env.local" (recommended), `notSecret` "Not a Secret". An EitherWay question blocks nothing (`blocks` empty, the file stays out, the candidate goes on to the Tester). A Secret question holds back only when the file is needed (state `HeldBack`).
- `undo` names the last move that can be taken back; `CommitUndo` answers it. After the first push there is no undo and no message change: `pushed` is true and the page hides both.
- `factory_sheet_diff`: unified diff of one commit of the sheet, or with `commit: null` of every file left out, being added or being sorted, against the base. Always masked. Files over the size limit and binary files have a header and no body.
- `CommitMoveToTask` answers a receipt whose `made` is the number of the new card (as text). Its title is the file's reason in words ("Reformat OrderMapper.cs"), its one check "The change is in, and nothing else changes", and it starts from a patch kept in the factory's data folder.
- Effects and results (Rust only, in `state.rs`, dispatched by 08): `EffectKind::Recommit { move_id: String }`; the engine keeps the wanted moves on the record (`TaskRecord.moves_wanted: Vec<SheetMove>`), the host answers with `engine::commits::committed(c, task, Recommitted)` or `engine::commits::refused(c, task, move_id, why)`.
- Rust functions between packages:
```rust
// 09 → 10, 11, 06, 01 (ide-factory, no I/O)
pub mod secrets {
  pub fn by_name(path: &str) -> bool;                          // .env, .env.*, *.pem, *.key, *.pfx, id_rsa…; not .env.example
  pub fn scan(path: &str, text: &str) -> Vec<SecretFound>;     // sorted by line, capped at 50
  pub fn allowed(found: &SecretFound, prints: &BTreeSet<String>) -> bool;
  pub fn mask(text: &str) -> String;                           // every value found becomes its masked form
  pub fn mask_diff(diff: &str) -> String;                      // the same for a unified diff; hunk sizes do not change
}
pub mod commits {
  pub struct Changed { pub file: SheetFile, pub bytes: u64, pub binary: bool, pub only_spaces: bool, pub ignored: bool, pub by_hand: bool, pub secrets: Vec<SecretFound> }
  pub struct Scope { pub title: String, pub key: Option<String>, pub goal: String, pub includes: Vec<String>, pub excludes: Vec<String>, pub may_touch: Vec<String>, pub checks: Vec<String> }
  pub struct Sorted { pub open: Vec<Changed>, pub left: Vec<LeftFile> }     // open = for the agent to group
  pub struct Grouped { pub commits: Vec<PlannedCommit>, pub left: Vec<LeftFile> }
  pub fn sort(changed: Vec<Changed>, rules: &CommitRules, decided: &BTreeMap<String, LeftDecision>, prints: &BTreeSet<String>) -> Sorted;
  pub fn question(scope: &Scope, open: &[Changed], diff: &str, history: &[String], rules: &CommitRules) -> String; // the agent's prompt; diff must be masked already
  pub fn read_answer(answer: &str, open: &[Changed]) -> Result<Grouped, String>;    // each open file exactly once; Err is the sentence for the one retry
  pub fn one_commit(scope: &Scope, open: &[Changed]) -> Grouped;                     // the fallback
  pub fn message(commit: &PlannedCommit, rules: &CommitRules, person: &str, author_role: &str) -> String;
}
// 10 → 05, 08, 01 (ide-host::factory::committer)
pub async fn hand_over(running: &Arc<Running>, session: &str, seat: &AgentTaskFactory, task: u32, cancel: &CancellationToken) -> IdeResult<CandidateFacts>;
pub async fn recommit(running: &Arc<Running>, task: u32, move_id: &str, cancel: &CancellationToken) -> IdeResult<()>;
pub async fn sheet_diff(running: &Arc<Running>, task: u32, commit: Option<String>) -> IdeResult<String>;
pub mod own { pub async fn plan(host, window, paths, cancel) -> IdeResult<OwnCommitPlan>; pub async fn create(host, window, plan, cancel) -> IdeResult<OwnCommitDone>; pub async fn undo(host, window, commits) -> IdeResult<()>; }
// 11 → 10, 01, 02 (ide_factory::engine::commits)
pub fn sorting(c: &mut Change<'_>, task: u32, files: Vec<SheetFile>) -> IdeResult<()>;
pub fn sorted(c: &mut Change<'_>, task: u32, sheet: CommitSheet) -> IdeResult<()>;   // raises the decision when the sheet asks
pub fn include / leave_out / discard / move_to_task(c, task: u32, paths: Vec<String>) -> IdeResult<()>;
pub fn message(c, task: u32, commit: String, message: String) -> IdeResult<()>;
pub fn not_secret(c, task: u32, path: String, prints: Vec<String>) -> IdeResult<()>;
pub fn undo(c, task: u32, undo: String) -> IdeResult<()>;
pub fn answered(c, decision: &Decision, option: &str) -> IdeResult<bool>;            // called from decide.rs; false = not one of its decisions
pub fn waiting_out(state: &State, task: u32) -> Vec<String>;                          // undecided files, for the reminder before the pull request
pub struct Recommitted { pub sheet: CommitSheet, pub facts: Option<CandidateFacts>, pub same_tree: bool }
```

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

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/08-start-undo-runner.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/setup.md

##### 7. SetupStarted

| Element | State | Where, and the difference |
|---|---|---|
| The same tab goes on as the running board | partial | now: setup tab closes, `factory.board.open` + `factory.lead.open` (`factory.setup.started`) |
| Strip 34 px "Started just now. Your files and branches are as they were." | partial | `Notes.tsx:48-63`: "{n} files were added in .openidea/factory/. Nothing else in the project changed.", until dismissed or restarted |
| "What Was Found ⌄" opens the facts again | missing | `setup.json` stays on disk, but `Open::setup()` (`H/discovery.rs:87`) hides an accepted review, so `factory_setup` returns `None` after the start |
| "Undo the Start…", Dismiss | missing | |
| Strip stays for the first day / until the first task is finished | missing | needs a kept flag; `started` is in memory only |
| Tag "Next" on the second card, "The Lead is writing its checks" | done | `CardTag`, `line` |
| Testing empty: "Work comes here when a Builder hands it over." | missing | no empty text for Testing (`Board.tsx:420-440`) |
| Lead: "You started the team.", placeholder "Message the Lead" | partial | `activated()` posts "Taken over from the project's history: …" on each task |
| Status "1 task" | done | `FactoryActivity` |
| View "Factory" in the bar | other area | the app says "Health" (`workViews.ts`) |

##### 8. SetupUndoLight

| Element | State | Where, and the difference |
|---|---|---|
| Dialog 440 px, "Undo the start?", rows Removed / Stays, Cancel has the focus | missing | `Dialog` primitive; `TurnOff.tsx` is the model for the code |
| Removes the folder, the team's copies and what it wrote | missing | see C.7 |
| Back at the plan, toast "The factory is gone. orders is as it was." | missing | needs `accepted_ms = None` on the kept review |


##### C.4 Whose a card is after the start
- **Today every accepted open card becomes the team's**: `begin()` puts each into Planned (`start.rs:25-29`). The design: only team cards; own cards stay the person's.
- Column is always Planned or Done; branch, worktree, pull request and `card.ticket` are not set. `external` is set, and for Jira it counts as owned (`mirror.rs:23`), so the same ticket does not appear twice.
- What can carry an own card:

| Kind | Mechanism | Fits? |
|---|---|---|
| Jira ticket | `Mirror` Assigned / Following | yes, as it is |
| Colleague's pull request | review card, `StartReview{pull_request}` | yes, Azure DevOps only |
| Branch only, conversation only, own pull request without a ticket | none | **no**. `Mirror.key` is a Jira key; `sync` marks each mirror whose key is not in the search as `gone`; `unchanged`, `ticket()`, `hand_to_team` ("Jira ticket …" as goal), `Refs`, `Ticket` and `files.rs` all assume Jira |

- Smallest way: new `MirrorKind`s (`Branch`, `Conversation`, `PullRequest`) and skip them in `sync`, `unchanged` and `ticket()`; or a separate field `own: Option<OwnWork>`. A separate field touches less Jira code.
- Work on an existing ticket is linked already for running boards (`engine/worked.rs`, `H/worked.rs`: conversations, branches, commits, pull requests by key). Its reading can feed C.3.

##### C.5 "Goes on from your 6 commits, in its own copy"
- A Builder's worktree starts on `review::base_ref` = the factory's branch, or `origin/main` in pull-request mode (`runner.rs:1334-1370`).
- If `workspace.branch` names an existing branch, the worktree checks out **that branch itself**, or is refused/reused when it is checked out elsewhere. That breaks "Your branch stays as it is".
- Needed: a start commit on the record, and a new branch from it. Uncommitted files (3 files of the conversation) are not in any commit: decide whether they are copied.


##### C.7 Undo the start
Turn Off keeps everything (record, files, worktrees, versions). Start Over sets the record aside under `replaced/<ms>/` and renames branches `factory/*`. Neither removes anything. A true undo has to:

| Remove | Where | Exists? |
|---|---|---|
| Stop members, close sessions | `Running::shut`; `reseat` + `archive` in `mod.rs start_over` | yes |
| Record, proof, runs, `suites.json`, `landing-*`, `sources.json`, `project.json` | `<data>/` | moving aside exists, deleting does not |
| `.openidea/factory/` | `files.rs set_by` moves aside | no removal. Only remove files the factory wrote; keep what the person changed |
| Worktrees and branches of tasks | `versions::set_aside` covers `factory/*` only | **branches named after a ticket (`fix/CRT-…`) are missed** |
| Refs of versions and candidates | `set_aside` renames | no removal |
| `.git/openidea-factory-<key>.json` | `Owner::give_up` | yes |
| Boot service | `sync_boot` | yes |
| `accepted_ms` back to `None` | `setup.json` | no |

Not undoable: a pushed branch, an opened pull request, a comment in Jira, a version merged into main. So offer it only until the first of these or the first finished task, and say which happened.
In `Merge` mode the agreement folder is committed with each version (`landing.rs with_own_files`): after one landing, Undo would have to change main.



## Addendum from the orchestrator (binding): hand-offs from package 04 (already written)

Read `factory/reports/04-limits-engine.md`, "For the integrator". In `crates/ide-host/src/factory/mod.rs`, which is yours:
- [ ] `mod gate;` becomes `pub(crate) mod gate;` (package 12 calls it from outside the module).
- [ ] Add `FactoryService::start_now` exactly as the report gives it (the command `factory_start_now` of package 01 calls it; `running` stays private).

## Addendum from the orchestrator (binding): package 01 is written, read its report first

Package 01 (contracts) is on disk. Before you write, read `factory/reports/01-contracts.md`: it lists the exact signatures it calls in your files, the struct literals in your files that need the new fields (by file), and the new host sentences. Match those names exactly; where its report and this brief differ on a name, the code of package 01 on disk wins.
- [ ] In `crates/ide-host/src/factory/mod.rs`: `FactoryService::running` and the modules `gate`, `committer` and `undo_start` are `pub(crate)` (packages 01, 10 and 12 reach them). With `running` visible, keep `FactoryService::start_now` from the earlier addendum anyway: package 01's command calls it.
- [ ] Undoing the start needs the recorded start time that package 01 added; a factory started before this version has none and cannot undo its start: say so in the page's sentence instead of offering a button that fails, and test it.
