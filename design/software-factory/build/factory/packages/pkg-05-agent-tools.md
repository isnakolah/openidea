# Package 05: agent-tools

Teach the agents what changed: ticket keys, the overview, rule proposals, the rules everybody reads, and a hand-over that goes through the Committer.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `crates/ide-host/src/factory/tools.rs`
- `crates/ide-host/src/factory/prompts.rs`
- `crates/ide-host/src/factory/craft.rs`
- `crates/ide-host/src/factory/permit.rs`
- `crates/ide-host/src/factory/cli.rs`

New files:
- none

Nobody else writes in these.

## Not yours, and limits

- Do not touch Git here: `committer::hand_over` (10) returns the facts.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **CommitWork**: `commit/CommitWork.png` · `commit/CommitWork-1100.png` · `commit/CommitWork-900.png`
- **FactoryProposal**: `all/all-FactoryProposal.png` · `wide/FactoryProposal-1100.png` · `wide/FactoryProposal-900.png`
- **TaskReword**: `all/all-TaskReword.png` · `wide/TaskReword-1100.png` · `wide/TaskReword-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/health.js:110-122 (how the Lead answers from Health)

## Checklist

- [ ] `board_built`: replace the call of the private `facts()` by `committer::hand_over(running, session, seat, task, cancel)`; delete `facts()` and the `Factory-Task` trailer. An error of a commit hook comes back to the Builder as the tool's error with the hook's own output (at most 4,000 characters, masked), and one sentence what to do: "Fix it and call board_built again."
- [ ] New tool `board_overview { task, lines: [{ mark, text }] }` for the Lead → `OverviewWrite`. Instructions: 1 to 5 lines, the first says what it is for in one sentence, each next one what is true now; words a person who did not follow it understands; the last line says what waits for the person, when something does.
- [ ] New tool `board_rule { rule?, name, group, text, message? }` for the Lead → `ProposeRule`. Instructions: what the person wants from now on is a proposal, never `remember`; a question gets an answer and no proposal; name at most four words.
- [ ] `board_read` prints the ticket key beside each `#N`, the texts of the rules in effect, open proposals, which overviews are old, and what the Committer left out of the tasks it asks about. `named()` in `prompts.rs:460` also finds ticket keys, longest first, whole words only.
- [ ] Every prompt of every role carries `rules::for_role(state, role)` under "Rules the person agreed to"; the Lead gets them too.
- [ ] Lead: a message with `about.place` Health is about that suggestion, rule or proposal (`about.of`); one with Overview is answered with `board_overview` and one sentence; one with Comment may draft a reply for the person to post.
- [ ] Builder: say that a Committer sorts what it leaves behind, that it should still commit its steps, put pictures and logs in `tmp/` or `test-results/`, and never write a key into a file.
- [ ] `craft.rs`, `permit.rs`, `prompts.rs:25`: arms for the Committer (no tools, no session). `cli.rs:794` literal of `Decision` unchanged unless a field was added.
- [ ] `tools.rs exact()` (1484): a candidate whose commit changed but whose tree is the same counts as the same candidate.
- [ ] Diffs given to agents pass `secrets::mask_diff`.

## Tests you write

- [ ] `named()` with "#52", "CRT-733", "CRT-7331", both in one sentence.
- [ ] The Lead's prompt holds every rule; a Builder's too; a retired one is in neither.
- [ ] `board_rule` and `board_overview` are refused for other roles.
- [ ] `tools.rs:2016-2017` (the Lead's `remember` writes at once) stays true.
- [ ] A hook error is masked and cut.

Unit tests beside the code; scenario tests in the style of `engine/scenarios.rs`. Git tests in a temporary repository with their own `user.name`/`user.email`, no network.

## Contracts

Written once for Rust and TypeScript. `struct` and `enum` are declared by package 01 (C10: 12, C11: 13) with camelCase JSON; `add X` = new fields on an existing struct, each `#[serde(default)]`; `action` = variant of `FactoryAction`; `edit` = variant of `SetupEdit`; `command` = function in `ide-host::ops` with `host` and `window` first.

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

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/05-agent-tools.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/shared.md

#### 2. Backend needs

1. **The Lead must understand a key the person writes.** The app now calls the task "CRT-733", so people write that. `prompts.rs:460 named()` finds only `#N`, and the board text the agents read (`tools.rs:1712`: `- #{} {}…`) does not print a task's ticket. Without both the Lead has to guess. Add the key to that line, and let `named()` match `ticket.key`.
2. Priority "Raised from Medium 6 min ago by Noor Bakr": neither `TaskCard` nor `Mirror` holds the earlier value, its time or its author, and `CardUpdateKind` is only `comment | edited | moved | merged`.
3. "Comments to answer": `Mirror.comments` and `PullRequest.threads` are totals.
4. Undo of an answer and of Hand to Team. `undoChange` takes back only recorded changes (`engine/decide.rs:930-990`), and `hand_to_team` (`engine/mirror.rs:165`) records none; I found nothing that takes back an answer. Until there is, those notices have no Undo.
5. Counts in the sync menu: can be counted on the page; no change.
6. Names, borders, notices, animation: none.


### From inventory/factory.md

##### How a rule reaches an agent today
- `learn::give` when work begins: the lessons that apply (`relevant`), at most `TOLD` = 3 plus every agreed one. `prompts.rs:300` lists them for that task as "Earlier work here taught".
- `learned.md` is written for people (`E/files.rs:610`, `E/health.rs:1229`). Its own text says "Each agent is told what applies to its task when it starts."
- `learn.rs:37` holds a `TODO(human)` about how lessons are ranked. ROUND2 says to leave it.



## Addendum from the orchestrator (binding): package 01 is written, read its report first

Package 01 (contracts) is on disk. Before you write, read `factory/reports/01-contracts.md`: it lists the exact signatures it calls in your files, the struct literals in your files that need the new fields (by file), and the new host sentences. Match those names exactly; where its report and this brief differ on a name, the code of package 01 on disk wins.
