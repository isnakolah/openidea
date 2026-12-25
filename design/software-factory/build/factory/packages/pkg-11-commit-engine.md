# Package 11: commit-engine

Keep the Committer in the record: its place in every team, its sheet on the task, its questions and what the person does with a file, each with Undo. At landing the factory's own files stay out of history unless the project chose otherwise.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `crates/ide-factory/src/engine/work.rs`
- `crates/ide-factory/src/engine/team.rs`
- `crates/ide-factory/src/engine/decide.rs`
- `crates/ide-host/src/factory/landing.rs`
- `crates/ide-factory/src/change.rs`

New files:
- `crates/ide-factory/src/engine/commits.rs`
- `crates/ide-factory/src/engine/commits/tests.rs`

Nobody else writes in these.

## Not yours, and limits

- No Git here: a move becomes a wish on the record and the effect `Recommit`; the host does it.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **CommitTask**: `commit/CommitTask.png` · `commit/CommitTask-1100.png` · `commit/CommitTask-900.png`
- **CommitLeft**: `commit/CommitLeft.png` · `commit/CommitLeft-1100.png` · `commit/CommitLeft-900.png`
- **CommitAsk**: `commit/CommitAsk.png` · `commit/CommitAsk-1100.png` · `commit/CommitAsk-900.png`
- **CommitSecret**: `commit/CommitSecret.png` · `commit/CommitSecret-1100.png` · `commit/CommitSecret-900.png`
- **CommitTeam**: `commit/CommitTeam.png` · `commit/CommitTeam-1100.png` · `commit/CommitTeam-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/commit.js:57-176 (moves, questions, the card's line)
- src/commit.mjs

## Checklist

- [ ] `team.rs` ROLES with the Committer after the Builder (length 8, check every array index); `take_over_defaults` adds it to teams of edition 2 with the defaults of C1; the person's other changes stay. It can't be removed or counted up.
- [ ] `commits::sorting` / `sorted`: the card's line "Sorting 8 changed files", then "2 commits. The checks run"; history events "2 commits, 3 files" / "… Nothing left out"; one message of the Committer only when something was left out, naming at most two files ("Left out 5 files, among them a key in `.env.test` and your edit in `Shop.cs`. None of them is needed here.").
- [ ] Question either way: `Decision` with an empty `blocks`; the hand-over goes on. The wording of question and why as on the canvas (what the file does, who gets it, that no check needs it). Question about a secret: holds the task back in Building; no value in it.
- [ ] `include`, `leave_out`, `discard`, `move_to_task`, `message`, `not_secret`, `undo` with these rules: not while a move of the same file is under way; `discard` never for `by_hand`; nothing but `include` of a new commit after the first push; a file with a secret only through `not_secret`. Each keeps `before` for Undo; Undo also works after the Tester started, by a new candidate.
- [ ] A new candidate is made only when the tree changed; with `same_tree` the checks stand.
- [ ] `include` after the hand-over: the card goes back to Building with "Adding appsettings.Development.json", then the Tester starts again.
- [ ] `move_to_task`: a card in Planned, small, one check "The change is in, and nothing else changes", linked from the task it came from.
- [ ] `decide.rs`: `commits::answered` before the other kinds; the option ids of C2. "Moved" cards and answers have the normal history lines.
- [ ] `waiting_out` for the reminder before a pull request: "1 file still waits for you: appsettings.Development.json. It is not in the pull request."
- [ ] `landing.rs`: `with_own_files` only for `OwnFiles::InHistory`; for `KeptOut` the folder is kept out of the person's status with a line in `.git/info/exclude`, added once and removed when they choose InHistory. `Suite`, `known_suite`, `remember_suite`, `worse`, `packages` become `pub(crate)`.
- [ ] `work.rs:1481, 1491` arms; the path check at `:1935` stays: the Committer comes before it, not instead of it.

## Tests you write

- [ ] `engine/commits/tests.rs`: hand-over → sorting → ready; asks → each of the three answers; held back → both answers.
- [ ] Every move and its Undo, in every state of the task (Building, Testing, Review before and after the push, Done: refused).
- [ ] An old team gets the Committer once; a team that has one is not changed.
- [ ] An old record lands with its own files as before; a new one without them, and `git status` of the person's folder stays clean.
- [ ] Message change keeps the checks; include does not.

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

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/11-commit-engine.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.
