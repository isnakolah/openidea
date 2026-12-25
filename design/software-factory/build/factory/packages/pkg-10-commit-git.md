# Package 10: commit-git

Make the commits: save everything on a hidden ref first, build them in a separate checkout with the project's hooks, move the branch only when all of it worked, and never touch what was pushed. The same machinery sorts the person's own changes from the Commit window.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `crates/ide-host/src/factory/git.rs`

New files:
- `crates/ide-host/src/factory/committer.rs`
- `crates/ide-host/src/factory/committer/snapshot.rs`
- `crates/ide-host/src/factory/committer/stage.rs`
- `crates/ide-host/src/factory/committer/ask.rs`
- `crates/ide-host/src/factory/committer/own.rs`
- `crates/ide-host/src/factory/committer/tests.rs`

Nobody else writes in these.

## Not yours, and limits

- No `--no-verify`, no `core.hooksPath` override for the Committer's commits (note: `git::run` always sets `core.hooksPath=/dev/null`; you need a second runner for the commit itself).
- Never `git reset --hard`, never `git clean`, never `stash`, never a push, never a change to a file of the task's worktree by you except what a hook changed.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **CommitTask**: `commit/CommitTask.png` · `commit/CommitTask-1100.png` · `commit/CommitTask-900.png`
- **CommitWork**: `commit/CommitWork.png` · `commit/CommitWork-1100.png` · `commit/CommitWork-900.png`
- **CommitSecret**: `commit/CommitSecret.png` · `commit/CommitSecret-1100.png` · `commit/CommitSecret-900.png`
- **CommitOwn**: `commit/CommitOwn.png` · `commit/CommitOwn-1100.png` · `commit/CommitOwn-900.png`
- **CommitOwnPlan**: `commit/CommitOwnPlan.png` · `commit/CommitOwnPlan-1100.png` · `commit/CommitOwnPlan-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/commit.js:99-140, 177-282
- boards-commit.mjs

## Checklist

- [ ] `snapshot.rs`: a temporary index (`GIT_INDEX_FILE`) over the worktree with every change, new files included → tree → commit on `refs/openidea/factory/work/<task>/<n>`. A file that holds a secret is NOT in the snapshot: it is listed, and stays in the folder. The Builder's step commits stay reachable on `refs/openidea/factory/steps/<task>/<n>`, unless one of them holds a secret: then only their masked list is kept and the commits are dropped by the normal expiry. Refs are removed when the task's worktree is cleaned up. If the snapshot can't be written, nothing else happens.
- [ ] The floor: the newest commit of the branch that any `refs/remotes/*` contains, or that the record says was pushed. Commits up to it are never rewritten; the new ones go on top. Before the first push the floor is the base.
- [ ] `Changed` for every file between floor and worktree: state, counts, bytes, binary, only spaces (`-w` diff empty), ignored, `by_hand` (08's `versions::by_hand`), secrets from the added lines and, for new files, the whole text. Files over the limit are not read for content but are left out.
- [ ] `commits::sort`, then `sorting(...)` recorded so the page shows it at once; with open files left: the masked question to a one-shot agent without tools (role's model, effort, fallback; pattern `ask_agent`), 3 minutes, one retry with the reason, then `one_commit`. One file, or one concern by rule: no agent needed for grouping, only for the subject.
- [ ] A secret in a file the task needs: no commit of anything new, sheet `HeldBack`, the decision raised, the tool answers the Builder that it waits for the person. After "Move It to .env.local" the Builder is told to do it and hands over again; the value itself is never in a message: file and line only.
- [ ] `stage.rs`: `git::detached` beside the task's worktree at the floor; for each planned commit write exactly its files from the snapshot tree, commit with `git::identity`, the hooks of the project running there with its packages linked as at landing. A hook that changes files: the change is taken into that commit, and into the task's worktree only where that file still equals the snapshot. A hook that fails: everything is dropped, the branch has not moved, the output goes back (masked). Then move the branch ref with the old value as a guard and set the index to it; the working files are not written.
- [ ] Afterwards the tree of the branch + the files left out must equal the snapshot (plus what hooks changed): check it; if not, put the branch back and fail with a sentence.
- [ ] `recommit`: Include → one more commit; Leave Out before the push → rebuild from the floor without it; after the push → refused; Discard → the file goes back to the base's version, or is deleted, after a copy on the hidden ref, so Undo can bring it back; never for the person's own edits; Move → the file's patch is kept for the new task; Message → same tree, new message, `same_tree: true`, before the push only.
- [ ] `rules::to_ignore`: one more commit "Ignore test-results/" that only adds the line to `.gitignore`, once.
- [ ] `own.rs`: the person's checkout, the files they chose; same sorting (nothing by hand is `Yours` there: it is all theirs; reasons are Not part, Secret, Generated…); `create` with `ide_vcs::Repo::commit_with_cancel` file set by file set, the person's hooks and signing as in the Commit window, HEAD must still be `plan.head`; on a failure in the middle the commits made so far are undone with `undo_commit` and the changes are back as they were. `undo` only for unpushed commits at the tip.
- [ ] Every IdeError and every log line passes `secrets::mask`.
- [ ] `commit_all` itself (still used elsewhere): leaves out the person's edits when the caller names them, `tmp/`, `test-results/` and `secrets::by_name` files.

## Tests you write

- [ ] THE test: a Builder hands over with a planted fake key in a new file, in a changed file, in a file named `.env.local` and in a step commit made earlier. Afterwards no commit reachable from the branch or any hidden ref, no message, no sheet, no prompt and no log holds the value (`git rev-list --objects --all` + `cat-file`).
- [ ] Snapshot: every byte of every other file can be read back from the hidden ref after a crash at each step of the way (inject a failure after each).
- [ ] A pushed commit: hash unchanged after recommit, leave out, message change (refused).
- [ ] A failing hook: branch, index and files exactly as before. A formatting hook: its change is in the commit and in the folder, but not over a file edited meanwhile.
- [ ] The Builder edits a file while the commits are made: its edit is still there and uncommitted.
- [ ] A rename, a deletion, an executable bit, a symlink, a file with spaces and umlauts in its name, a binary file, a submodule (left alone).
- [ ] Own checkout: partly staged files, HEAD moved meanwhile (refused), undo, undo after a push (refused).
- [ ] Two hand-overs in a row without changes: nothing new is made.

Unit tests beside the code; scenario tests in the style of `engine/scenarios.rs`. Git tests in a temporary repository with their own `user.name`/`user.email`, no network.

## Good to know

- Everything here must be true after `kill -9`. Write the order of steps as a comment at the top of `committer.rs`.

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

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/10-commit-git.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.
