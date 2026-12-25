# Package 01: contracts

Put every shared Rust type, action, effect, event and command of this round in place, exactly as the contracts say, and route each to the function of the package that builds it. Everything else compiles against what you write, so nothing here may differ from the contracts by a letter.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `crates/ide-factory/src/model.rs`
- `crates/ide-factory/src/state.rs`
- `crates/ide-factory/src/store.rs`
- `crates/ide-factory/src/engine.rs`
- `crates/ide-factory/src/policy.rs`
- `crates/ide-factory/src/lib.rs`
- `crates/ide-factory/src/engine/view.rs`
- `crates/ide-factory/src/engine/scenarios.rs`
- `crates/ide-factory/src/engine/tests.rs`
- `crates/ide-factory/src/engine/tests/on_word.rs`
- `crates/ide-host/src/ops/factory.rs`

New files:
- none

Nobody else writes in these.

## Not yours, and limits

- Write no behaviour of the new actions here: only declare, check permission and dispatch.
- `ide-run` declares `RunOwner` (12) and `ide-core` the two events (12): use them, do not declare them again.

## What it must look like and do

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/commit.js:34-50, 57-64 (what a sheet holds)
- logic/setup.js:15-60, 105-127 (what a found card and a fact hold)

## Checklist

- [ ] `model.rs`: every type of C1–C9 with the derives of the `ipc!` macro; each new field on an existing struct has `#[serde(default)]` (then it is optional in TypeScript, and records of the previous version load). `f64` fields carry `#[specta(type = Num)]` / `Option<Num>` as their neighbours do. The macro derives no `Default`: write `impl Default` for `CommitRules`, `OwnFiles` (InHistory), `FoundWhose` (You), and give `FoundTask.column` a default function (Planned).
- [ ] `SetupEdit` gets the `edit …` variants of C9; `HealthAbout`, `HealthFixKind`, `Role` get theirs (the `+=` lines).
- [ ] `state.rs`: on `TaskRecord` add `overview: Option<KeptOverview>`, `sheet: Option<CommitSheet>`, `moves_wanted: Vec<SheetMove>`, `not_secret: BTreeSet<String>` (prints), `sheet_decided: BTreeMap<String, LeftDecision>`, `workspace_ms: Option<f64>`, `ticket_moves: Vec<TicketMove>`, `start_commit: Option<String>`, `left_patch: Option<String>`, all with `#[serde(default)]`; declare `KeptOverview` and `SheetMove { id, path, decision: LeftDecision, at_ms, before: Option<CommitSheet> }`; on `State` add `started_ms: Option<f64>` and `outward: Option<String>` (the first outward act, for Undo the Start). `EffectKind::Recommit { move_id: String }`. Fill the literals at `state.rs:495, 538, 597`.
- [ ] `store.rs`: record format 2, because an older app cannot read `Role::Committer` and must say "last run by a newer OpenIDEA" instead of failing. `SCHEMA = 2`; `migrate` takes 1 → 2 in one transaction that only sets `user_version` (the record itself loads by its defaults); `create` writes 2. Readers that may not write still open format 1.
- [ ] `policy.rs`: every new action gets its row. The person only: all `Commit…` actions, `OverviewAsk`, `OverviewUndo`, `OverviewFirst`, `AskInTask`, `CommentPostNow`, `PutBackWork`, `AnswerRule`, `ReopenRule`, `RewordRule`, `UndoWording`, `GiveBackAccess`. The Lead only: `OverviewWrite`, `ProposeRule`. The arm for `Role::Committer` at :391. Nobody but the person may ever turn a secret into a file that goes in.
- [ ] `engine.rs`: one arm per action, calling the function named in the contract; `Decision` answers go through `commits::answered` first (the call stands in `decide.rs`, 11). When a workspace is recorded as started, set `workspace_ms` once. `mod overview; mod commits; mod rules;` and `pub mod secrets; pub mod commits;` in `lib.rs`.
- [ ] `HandToTeam`: a card with `own` goes to `start::hand_over_own(c, task)` (08), every other one to `mirror::hand_to_team` as today.
- [ ] `engine/view.rs`: `TaskDetail.overview` from `overview::shown`, `sheet`, `ticket_moves`, `workspace_ms` from the record; `TaskCard.own`; `FactorySnapshot.rules_in_effect` from `health::rules(state, now).len()`, `health_waiting` = open suggestions + open proposals, `started_ms`, `start_can_be_undone` = no finished task and `outward` is `None`.
- [ ] `ops/factory.rs`: the commands `factory_sheet_diff`, `factory_commit_plan`, `factory_commit_create`, `factory_commit_undo`, `factory_start_now`, `factory_setup_look`, `factory_setup_forget`, `factory_setup_try`, `factory_setup_ask`, `factory_setup_first_commit`, `factory_setup_repository`, `factory_undo_start_preview`, `factory_undo_start`, each with `#[command(trust = …)]` (reading: as its neighbours; anything that runs project code, writes files or makes commits: trusted) and in the `domain!` list. Bodies are one call into `committer`, `gate`, `discovery::{look, trying, talk, repository}`, `undo_start`.
- [ ] Every diff that leaves the host for a page or an agent passes `ide_factory::secrets::mask_diff`: `factory_candidate_diff`, `factory_work_diff`, `factory_edit_diff`, `factory_sheet_diff`.
- [ ] `comments::goes_outside` is true for `CommentPostNow` and the route is the same as for `CommentPost`.
- [ ] `factory_setup` answers an accepted review too (with `accepted_ms`); `factory_setup_edit` accepts named edits at any revision (07 does it; here only the call).

## Tests you write

- [ ] `engine/tests.rs`: a record written by the previous version (use an existing literal in the tests, without any new field) loads, and every new field has its default.
- [ ] `store.rs`: a store of format 1 opens for reading as it is, becomes format 2 when the writer opens it, and nothing in it is lost; format 3 is refused with the sentence.
- [ ] `policy` tests: each new action as the person, the Lead and a Builder.
- [ ] Update the expectations at `engine/tests.rs:2307` (sentence without a full stop is a page matter: the host text stays) and `:2326` only if 03 changes the text of learned.md; ask nothing, read 03's checklist in PLAN.md.
- [ ] `scenarios.rs`: fill the new fields in the literals at 533, 598, 1497, 1837, 2083, 2865; add a helper `with_sheet(state, task)` other packages' tests can use.
- [ ] A test that `#[serde(default)]` holds: serialize the old JSON of `Delegation` → `own_files == InHistory`.

Unit tests beside the code; scenario tests in the style of `engine/scenarios.rs`. Git tests in a temporary repository with their own `user.name`/`user.email`, no network.

## Good to know

- You are the package most others lean on. Finish the types first, then the dispatch.
- Literals of the changed structs outside your files are filled by their owners: `TalkAbout` H/prompts.rs (05); `UsagePart`, `WaitingStart` limits.rs, line.rs, H/resources.rs (04); `PullRequest` H/review.rs, standup.rs, engine/comments/tests.rs (02); `FoundTask` setup/cards.rs (06), factory/tests.rs (08); `Setup` setup.rs (06), factory/tests.rs (08); `HealthRule`, `Rule`, `Lesson` health.rs, heal.rs, learn.rs, `Retro*` retro.rs (03); `Delegation` setup.rs (06); `RunInfo` (12).

## Contracts

Written once for Rust and TypeScript. `struct` and `enum` are declared by package 01 (C10: 12, C11: 13) with camelCase JSON; `add X` = new fields on an existing struct, each `#[serde(default)]`; `action` = variant of `FactoryAction`; `edit` = variant of `SetupEdit`; `command` = function in `ide-host::ops` with `host` and `window` first.

### C1. The role Committer
```text
enum Role += { Committer }
```
- `Role::Committer` is added after `Builder` in the enum. JSON name `"committer"`. Shown name "Committer" (zh "提交员"), short code `C`, icon `role-committer`.
- It has one place, never more. Defaults for a new team and for an old team that has none: count 1, provider `claude`, model `claude-sonnet-5-6`, effort `high`, fallback `["claude-haiku-5-5"]`, when "Every hand-over", responsibility "Sorts what a hand-over changed, leaves out what the task did not need, and writes the commits.", no tools.
- It never holds a task, has no session of its own and no worktree. It is a check at the hand-over, inside the Builder's own tool call.
- Every exhaustive `match` on `Role` needs an arm (rule: it edits nothing, sees what a Reviewer sees, can not be messaged as a holder; `@Committer` goes to the Lead). Sites: `policy.rs:391` (01) · `usage.rs:161` (04) · `health.rs:304` (03) · `engine/talk.rs:263, 696` (02) · `engine/team.rs` ROLES, `engine/work.rs:1481, 1491` (11) · `H/craft.rs:26, 124`, `H/permit.rs:398, 731`, `H/prompts.rs:25` (05) · `H/runner.rs:2510` role_id (08). TypeScript `Record<Role, …>`: `board/BrowserView.tsx:43` (40) · `task/ActivityBox.tsx:44` (23) · `task/standing.ts:27` (19) · `setup/Review.tsx:14` (32) · `sample/people.ts:10`, RoleFace (15) · `place/Conversation.tsx:39` (31) · `manage/healthWords.ts:186` (25) · `manage/team.ts:5, 15` (28).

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

### C7. Rules, wordings and proposals in Health
```text
enum RuleGroup { Work, Report, Hands }
enum RuleProposalKind { NewRule, NewWording }
struct RuleWording { text: String, at_ms: f64, by: String }
struct RuleProposal { id: String, kind: RuleProposalKind, rule: Option<String>, name: String, group: RuleGroup, text: String, before: Option<String>, message: Option<String>, said: Option<String>, at_ms: f64 }
struct RetroFound { text: String, task: Option<u32>, fixed_by: Option<u32> }
enum RetroSpan { Building, Testing, WaitingForTester, WaitingForYou, BuildingAgain }
add HealthRule { name: Option<String>, group: Option<RuleGroup>, text: Option<String>, suggested_by: Option<String>, ran_under: Option<u32>, reworded_ms: Option<f64>, earlier: Vec<RuleWording> }
add Health { proposals: Vec<RuleProposal> }
add FactorySnapshot { rules_in_effect: u32 }
add RetroTime { span: Option<RetroSpan> }
add RetroModel { size: Option<TaskSize>, at_least_usd: Option<f64> }
add Retro { late: Vec<RetroFound>, looked_at: Option<u32> }
enum HealthAbout += { LeftOut { pattern: String, times: u32 } }
enum HealthFixKind += { Ignore }
action ProposeRule { rule: Option<String>, name: String, group: RuleGroup, text: String, message: Option<String> }
action AnswerRule { proposal: String, accept: bool }
action ReopenRule { proposal: String }
action RewordRule { rule: String, text: String }
action UndoWording { rule: String }
```
- `rule` everywhere is `HealthRule.id`. `text` is the exact text agents read. `name` is at most 60 characters; `null` for rules of an earlier version (the page then uses the first words of the text). `group` `null` counts as `Work`, except a permission rule: `Hands`.
- `ProposeRule` is the Lead's (tool `board_rule`); with `rule` set it is a new wording and replaces an older open proposal for the same rule. The person's `RewordRule` applies at once: new text, `ran_under` counts from zero, the old text goes to `earlier` (10 kept). `UndoWording` puts the newest of `earlier` back.
- `AnswerRule` with `accept: true` applies it, `false` drops it; the Lead is told either way with its next turn. `ReopenRule` = Undo of the toast (puts the rule and the proposal back as they were).
- `FactorySnapshot.healthWaiting` counts proposals too.
- Every agent reads every rule in effect when it starts, the Lead included. Rust: `engine::rules::for_role(state: &State, role: Role) -> Vec<String>` (03), used by `H/prompts.rs` (05). A new wording reaches a running agent with its next task.
- `HealthAbout::LeftOut`: what the Committer left out in 3 commits or more, from `TaskRecord.sheet` (kept there by 11). Accepting it adds the pattern to `Kept.ignore: Vec<String>`; `engine::rules::to_ignore(state) -> Vec<String>` is read by 10, which adds one commit "Ignore test-results/" with the next task.
- Rust: `engine::rules::{propose, answer, reopen, reword, undo_wording}(c, …)` (03).

### C8. Limits, waiting starts, access
```text
add UsagePart { agents_cpu: Option<f64>, agents_memory_gb: Option<f64> }
add WaitingStart { id: Option<String>, yours: bool, config: Option<String>, place: Option<String> }
action GiveBackAccess { grant: String }
command factory_start_now(id: String) -> ()
```
- IDE column = parts with `place: "ide"` + the `agents*` numbers of every other part. Project column = every other part without its `agents*` numbers. The sum equals the total by construction; the total never comes from adding.
- `agents*` count the agent's own process and the helpers it started for itself as far as the process tree tells; what it builds, tests and runs is the project's.
- `yours` = a start of the person that waits at a limit. `config` = its configuration name, `place` = "orders" or the task's name as `#52`. `factory_start_now` lets that one start past the limit, once. "Do Not Start" cancels the `RequestId` of `run_start` (`cancel_request`).
- Your start stands before the agents' starts that wait, never before one that has begun.
- `GiveBackAccess` undoes `revokeAccess` with the grant's old end, when that end has not passed. Rust: `engine::access::give_back(c, grant)` (04).
- Rust (04 → 12): `gate::person_start(host: &Host, root: &Path, wanted: PersonStart { config: String, task: Option<u32> }, cancel: &CancellationToken) -> IdeResult<Option<Room>>`. `None` = no running factory for this project: start as always. The `Room` must live as long as the process.
- Rust (04 → 01): `gate::start_now(running: &Running, id: &str) -> IdeResult<()>`.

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

### C10. A run knows its place
```text
enum RunOwnerKind { You, Member, Agent }
struct RunOwner { kind: RunOwnerKind, name: String, role: Option<String>, task: Option<u32>, started_by: Option<String>, taken: bool }
add RunInfo { root: Option<String>, started_ms: Option<f64>, owner: Option<RunOwner>, port: Option<u16> }
event RunsChanged { root: String }
command run_place_list() -> Vec<RunInfo>
command run_take_over(id: RunId) -> RunInfo
command run_hand_back(id: RunId) -> RunInfo
command run_start(config: RunConfig, place: Option<String>, on_output: Channel<OutputChunk>, request: Option<RequestId>) -> RunInfo
```
- `root` = the folder the run belongs to: the project's root or the worktree of a task. It is the identity together with the configuration: the same configuration may run once per root. `run_start`'s new `place` is that root; `null` = the window's project, exactly as today.
- `role` is the role id of the factory (`"tester"`) and `name` its shown name, stored when the run starts, because a member may be replaced later.
- `taken`: the person took it over. An agent's stop, restart or start of the same configuration in the same root is refused with "The person took this run over. Leave it alone, and use the one that runs." Hand back removes that.
- When the person stops a run of an agent, the agent's next question about it answers `stoppedByUser`, for all three ways it can have started it.
- `run_place_list` lists the runs of the project and of every worktree in `<project>.worktrees`. `RunsChanged` is sent when one starts, stops or changes hands.
- `RunId` as today. `port` = known from the declared address or, on macOS and Linux, from the process; `null` otherwise. The slot is chosen by the run's root, not by the window's.

### C11. A build knows its place
```text
enum BuildResultKind { Passed, Failed, Stopped }
struct BuildProblem { file: Option<String>, line: Option<u32>, column: Option<u32>, message: String }
struct BuildMark { root: String, running: bool, share: Option<f64>, result: Option<BuildResultKind>, ended_ms: Option<f64>, by: Option<RunOwner>, problems: Vec<BuildProblem>, more: u32, changed_since: Option<String>, known: bool }
event BuildsChanged { root: String }
command build_marks() -> Vec<BuildMark>
command build_run(kind: BuildKind, file: Option<String>, cmake: Option<String>, place: Option<String>, request: RequestId, clear: Vec<String>, on_event: Channel<BuildEvent>) -> BuildResult
```
- `place` = root of a worktree of this project, or `null` for the window's project. Any other path is refused.
- `changedSince` = one file that changed after the build ended ("Shop.cs"), `null` = up to date. `known: false` = no record: say "Nobody has built it here yet" only if there is no record at all.
- `problems` at most 20, `more` = the rest. For an agent's build that went through a routed command there is only `result` (no problems): the page says "Failed", never a number.
- `share` only where the tool reports one (the IDE's Java build, Maven with several modules).
- `RunOwner` is the type of C10, declared in `ide-run` (12) and reused.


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

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/01-contracts.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/task.md

##### 4.2 Overview text
Nothing named `overview` or `summary` exists on `TaskCard`, `TaskDetail` or `TaskRecord` (`fac/state.rs:267`). Nearest: `goal`, `card.line` (computed), `findings`, `TaskRecord.news`.
**Pattern to copy: the standup.** `Words{title,detail,ask,stand,at_ms}` (`fac/standup.rs:68`): `stand` is a fingerprint of the task's state, so stale words are dropped by themselves; `Asked{message,task,section,question}` ties a wish to its Lead message; `engine/standup.rs::{ask,write,answered}`; actions `StandupAsk/StandupWrite`; tool `board_standup` (`host/factory/tools.rs:414,965`); brief `prompts.rs:194,653`; permission rows `policy.rs:207,272,348`.
Shape needed on `TaskRecord` with `#[serde(default)]`: lines `{mark: ok|bad|you|none, text, action?}`, the Lead's first wording, tone, `stand`, `at_ms`, asked messages. Rewording = person's request → Lead → write; Undo and "Put the Lead's First Wording Back" are local swaps of stored text, no Lead turn.
Cost: one Lead turn per stage change unless the computed fallback is accepted between turns. Without a Lead, planned, or stale: fallback only.
`agents.askAside` (`shared/improve.ts`) could reword locally, but the owner asked for the Lead.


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


### From inventory/factory.md

##### Rust types (exact)
`E/health.rs:75-210`
```rust
#[serde(rename_all = "camelCase", default)]
pub struct Kept { pub incidents: Vec<Incident>, pub noted: u32, pub rules: Vec<Rule>, pub removed: Vec<Rule>,
    #[serde(deserialize_with = "readable")] pub answers: Vec<Answer>, pub told: Vec<Pattern>, pub seen: u64 }
pub struct Pattern { pub kind: HealthKind, pub subject: String }
#[serde(tag = "type", …)] pub enum Fix {
    Check { text: String, paths: Vec<String> }, Rule { text: String, paths: Vec<String> },
    Member { role: Role, count: u32 }, Access { role: Role, action: String, target: String },
    Skill { skill: String, name: String } }
pub struct Rule { pub id: String, pub pattern: Pattern, pub fix: Fix, #[serde(default)] pub about: Option<HealthAbout>,
    pub lesson: Option<String>, pub title: String, pub at_ms: f64, pub tasks: Vec<u32>, pub before: HealthMeasure }
pub struct Answer { pub pattern: Pattern, pub refused: bool, pub at_ms: f64, pub proposal: String, pub suggestion: HealthSuggestion }
```
`E/model.rs`: `Lesson` 1855, `Retro`/`RetroProposal` 2024-2054, `HealthSuggestion` 2129, `HealthMeasure` 2153, `HealthSource` 2162, `HealthRule` 2166, `Health` 2238, `Limits` 1337, `Usage` 1371, `UsagePart` 1417, `TalkAbout` 663, `TalkQuote` 675, `Delegation` 1634, `RoleSetup` 1665, `Grant` 1063, `Skill` 2262, `Version` 1707, `Source` 1911.
```rust
struct Lesson { id: String, text: String, why: String, paths: Vec<String>, task: Option<u32>, by: String, at_ms: f64,
    given: Vec<u32>, came_back: Vec<u32>, retired: bool }
struct HealthRule { id: String, source: HealthSource /* Change | Proposal | Lesson */, about: Option<HealthAbout>, title: String,
    by: String, at_ms: f64, tasks: Vec<u32>, before: HealthMeasure, since: HealthMeasure }
struct TalkAbout { label: String, task: Option<u32>, ticket: Option<String>, file: Option<String>, quote: Option<TalkQuote> }
```

"In effect" is three stores in one list (`rules` `E/health.rs:1036`)

| source | Kept in | Text agents get | Taken back by | Put back by |
|---|---|---|---|---|
| Change | `book.health.rules` | check, lesson, team count, permission or skill | `undoChange` | `putBack` |
| Proposal | `retros[].proposals` with `approved == true`; the setting is in its id (`<retro>/testers.3`) | check, or a line in the Builder's `responsibility` | `answerProposal approve: false` | `putBack` |
| Lesson | `book.lessons`, not retired, not by "Factory" | the lesson | `forgetLesson` | `putBack` |

##### Actions (all through `act(FactoryAction)`)
`askLead {text, about, proof}`, `answerSuggestion {suggestion, answer: accept|refuse|putOff|bringBack}`, `answerProposal {proposal, approve}`, `putBack {rule}`, `remember {text, why, paths, task}`, `forgetLesson {lesson}`, `undoChange {change}`, `setLimits {limits}`, `setTeam {team}`, `setDelegation {delegation}`, `revokeAccess {grant}`, `cleanUp`, `setSkill {skill, enabled, byNameOnly, roles}`, `restoreVersion {version}`, `assignEdit {edit, task}`.
Reads: `factoryClient().health(edges)`, `.retros()`, `.retroMake(fromMs | null)`, `.cleanupPreview()`, `.restorePreview()`, `.refreshSources(id | null)`, `.skills()`.
Who may: `E/policy.rs`. The Lead may `Remember`, `ForgetLesson`, `AnswerProposal`, `SetSkill`; only the person may `AnswerSuggestion`, `PutBack`, `SetLimits`, `SetTeam`, `SetDelegation`, `UndoChange`. `check_person` lets the person `Remember` as well: then `by = "You"`.
Lead's tool list: `LEAD_ACTIONS` `H/tools.rs:36`, described `:457`; duties `H/prompts.rs:155`; what it reads `record()` `H/tools.rs:1796` (last 15 lessons, open proposals of the last look-back).


##### What must still load
- `Rule`, `Lesson`, `Retro`, `TalkAbout`, `Usage` are in the saved record. Every new field needs `#[serde(default)]`; `Lesson` and `RetroModel` have no struct-level default.
- `Rule.pattern` is required. A dictated rule has none: keep it as a `Lesson`, or make it optional. An older app cannot read a record without it.
- `answers` has a tolerant reader (`readable`), `rules` and `removed` do not: one unreadable rule and the record does not open.
- Tests to extend: `E/health/tests.rs:372` (record without health).


### From inventory/setup.md

##### Rust
```rust
// C/ide-factory/src/model.rs
struct SetupStart { idea: Option<String>, kind: Option<String>, sources: Option<Vec<String>>, host: Option<String> } // host is never read
enum SetupEdit { Correct{correction,apply:Option<bool>}, Answer{question,option:u32}, Accept{task,accepted}, EditTask{task,title,size,priority},
  SetLimits{limits}, SetTeam{team}, SetDelegation{delegation}, SetPlan{plan}, SetKind{kind}, Skip{source}, Unsure{correction},
  Propose{kind,tasks,note}, AddSource{path} }
struct Setup { id, revision, idea, reading, sources: Vec<Source>, found: Vec<FoundTask>, corrections: Vec<Correction>, questions: Vec<SetupQuestion>,
  kind, host, plan: Plan, delegation: Delegation, team: Vec<RoleSetup>, limits: Limits, files: Vec<SetupFile>, skills: Vec<Skill>,
  untouched: Vec<CleanupLine>, external: ExternalMode, error: Option<String> }
struct FoundTask { id: String, title, size, priority, state: FoundState /*ToDo|Started|Delivered|Verified*/, origin: String, who: String,
  sources: Vec<ExternalRef>, commits: Vec<String>, checks: Vec<String>, partial: bool, accepted: bool }
struct Source { id, title, detail, state: SourceState /*Waiting|Reading|Done|Skipped|NotSignedIn|Failed*/, read: u32, total: Option<u32>, last_ms, changes }
struct Delegation { goal, may_change, by_request, protected, always_ask, auto_land: bool, branch, lead_may_add_tasks, lead_may_add_specialists, landing: LandingMode }
enum LandingMode { Merge /*default*/, PullRequest { target: Option<String> } }
struct Limits { spend_usd, cpu_cores, memory_gb, disk_gb, builders: u32, testers: u32, review_ms }
struct Mirror { kind: MirrorKind /*Assigned|Following*/, key, status, category, issue_type, assignee, updated, pull_requests, comments, gone }
struct Workspace { state, path: Option<IpcPath>, branch: Option<String>, note, running }          // on TaskRecord, not on TaskCard
// C/ide-factory/src/setup.rs
struct Review { setup, evidence, edits, understood, machine, accepted_ms: Option<f64> }            // <data>/setup.json, whole file, 0600
Review::{new, load, save, conclude(&Rules), edit(revision, edit, &Rules), acceptable(revision), source(id)}
// H/discovery.rs
Discovery::{start(host, window, &paths, SetupStart), edit(&paths, revision, edit), cancel(&paths), current(&paths), accept(host, window, &paths, revision)}
// C/ide-factory
engine::begin(title, &Setup, now) -> State;  start::taken_over(id, &FoundTask, now) -> TaskRecord;  engine::activated(c, &Setup)
engine::mirror::sync(c, Vec<MirroredTicket>);  mirror::hand_to_team(c, id);  FactoryAction::{HandToTeam{task}, StartReview{pull_request}, SetAside, TakeBack, CleanUp}
// H helpers to reuse
git::detached(root, path, commit); git::drop_checkout(root, path); git::identity(root); git::commit_all(dir, message)
checks::suite(dir) -> Option<String>; checks::install(dir) -> Option<&str>; checks::run(dir, line, sandbox, limit, cancel) -> Ran
checks::counts(output) -> Option<(u32,u32)>; checks::could_not_run(&Ran); confine::check(&Places, dir)
landing: struct Suite { commit, command, passed, counts } in <data>/suites.json (private: suites, known_suite, remember_suite, worse)
mirror::read(host, root, prs, cancel)      // the running board's reader; needs only host and root
versions::set_aside(root, stamp)
```
Commands (`C/ide-host/src/ops/factory.rs`): `factory_setup_start` (trusted), `factory_setup` (always), `factory_setup_edit` (trusted), `factory_setup_cancel` (always), `factory_activate(revision)` (trusted), `factory_hosts`, `factory_turn_off`, `factory_kept`, `factory_turn_on(fresh)`.
Event: only `IdeEvent::FactoryChanged { revision: 0, tasks: [] }`; the UI then reads the whole `Setup` again. `progress()` is in memory only.

---


##### C.2 To correct while it is read
- `Review::at(revision)` refuses every edit whose revision is not the newest, and each finished source raises it. A person's click will often fail with `OutOfSync`, and `store.ts:86-99` then shows the newer review and drops the click.
- Needed: accept edits that name their target by id at any revision while the target exists. Keep the strict revision for `accept`.
- `editSetup` also ignores a second edit while one is on its way (`busy`): quick clicks are lost.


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



## Addendum from the orchestrator: a way back for the record (binding)

The owner uses a real, long-running factory with this app, and the dogfood app shares its data with the installed release. A one-way format bump without a copy is not acceptable.

- [ ] `store.rs`: before `migrate` takes a store from format 1 to 2, it writes one consistent copy of the format-1 database beside it, named `<file stem>.format1.sqlite3` (for `factory.sqlite3`: `factory.format1.sqlite3`), with SQLite's own means so the WAL is included (`VACUUM INTO` or the backup API; never a plain file copy of a live database). If a copy with that name already exists it is kept, not overwritten. If the copy cannot be written (disk full, read-only folder), the migration does not happen and opening for writing fails with one clear sentence that names the folder; reading still works.
- [ ] The sentence an older app shows cannot be changed from here; so the new app's log says once, at migration, where the copy is.
- [ ] Tests: (1) after a migration the copy exists, opens as format 1 and holds every row the original had before; (2) a second open does not touch the copy; (3) a failing copy leaves the original at format 1, byte for byte; (4) a fresh format-2 store makes no copy.
- [ ] In your report, say the exact file name and where it lies, so the docs package (44) and the final report can tell the owner how to go back: quit the app, move the format-2 file away, rename the copy to the original name.
