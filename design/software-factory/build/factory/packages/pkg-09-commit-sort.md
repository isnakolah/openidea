# Package 09: commit-sort

Write the pure half of the Committer: find secrets in names and content and mask them, sort what a hand-over changed, and check the agent's grouping so that no file is lost, doubled or slipped in. No file access, no Git: only values in, values out, and tests for every rule.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- none

New files:
- `crates/ide-factory/src/secrets.rs`
- `crates/ide-factory/src/secrets/tests.rs`
- `crates/ide-factory/src/commits.rs`
- `crates/ide-factory/src/commits/tests.rs`

Nobody else writes in these.

## Not yours, and limits

- Reuse `is_secret_file`, `scrub`, `is_secret_name`, `looks_secret` of `setup/evidence.rs` (06 makes them `pub(crate)` with these names): do not write a second list.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **CommitTask**: `commit/CommitTask.png` · `commit/CommitTask-1100.png` · `commit/CommitTask-900.png`
- **CommitLeft**: `commit/CommitLeft.png` · `commit/CommitLeft-1100.png` · `commit/CommitLeft-900.png`
- **CommitLeftLight**: `commit/CommitLeftLight.png` · `commit/CommitLeftLight-1100.png` · `commit/CommitLeftLight-900.png`
- **CommitSecret**: `commit/CommitSecret.png` · `commit/CommitSecret-1100.png` · `commit/CommitSecret-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/commit.js:4-50 (kinds, reasons, questions)
- logic/commit.js:177-260
- src/commit.mjs (rows and words)

## Checklist

- [ ] `secrets::scan`: private key blocks; known token shapes (cloud keys, Git hosting tokens, chat tokens, JWT, connection strings with a password); `name = value` where the name says key, secret, token or password and the value is at least 12 characters and not a placeholder (`changeme`, `<…>`, `${…}`, `xxx`, `example`, a type name, a call); long random-looking strings only beside such a name. No lookbehind is needed in Rust, but keep patterns linear.
- [ ] `masked`: the first 4 characters and 8 dots, never the length. `print` = blake3 hex of the exact value. `allowed` compares prints.
- [ ] `mask` and `mask_diff` change only the value; a value that appears again later in the text is masked there too, also without its name beside it.
- [ ] `sort`, first match wins: never-pattern → Made or Generated · secret by name → Secret · secret in content of a NEW file nobody needs → Secret · by hand → Yours · larger than the limit → TooLarge · ignored or build output → Generated · only spaces → OnlySpaces · else open. A secret inside a file the task needs is left to the caller (`Changed.secrets` stays on the open file).
- [ ] `decided` wins over every rule but Secret; a secret goes in only when every print of it is allowed.
- [ ] `why`: one short sentence for each reason, in host English with a catalog-friendly shape ("Only reformatted", "A picture of a trial", "You changed it yourself", "Holds a key").
- [ ] `question`: the task, its checks, the open files with sizes, the masked diff cut fairly per file, 20 subjects of the history, the rules, and the exact JSON wanted: `{ commits: [{ subject, body?, files }], out: [{ file, reason: "notPartOfTask" | "eitherWay", why }] }`.
- [ ] `read_answer`: each open file exactly once; unknown files, doubled files, an empty subject, a subject over 100 characters, a mention of an agent or tool, or a secret in a message → `Err` with a sentence. `one_commit` = title of the task, all open files.
- [ ] `message`: style by the rules (`History`: as written; `Conventional`: `type(scope): …` checked; `SubjectAndReason`), the ticket key first when the history does that, last line by `last_line`: nothing, `Signed-off-by: <person>`, `Co-authored-by: <role>`.

## Tests you write

- [ ] At least 40 planted values, made up on the spot and split in the source so no scanner stops at the test file: each found, each masked, none in the output of `question`, `why`, `mask_diff` or any error.
- [ ] 30 lines that look like secrets and are none (hashes in lock files, GUIDs, test fixtures' names, `password: string`).
- [ ] Every rule of `sort` alone and against the one before it.
- [ ] `read_answer`: a lost file, a doubled one, an invented one, broken JSON, JSON in a code fence.
- [ ] A property test: for random sets of files, commits + left = all files, each once.

Unit tests beside the code; scenario tests in the style of `engine/scenarios.rs`. Git tests in a temporary repository with their own `user.name`/`user.email`, no network.

## Good to know

- This is the most safety-critical code of the round. Prefer leaving a file out with a reason over letting it in.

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

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/09-commit-sort.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.
