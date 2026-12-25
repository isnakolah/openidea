# Package 06: setup-review

Make the kept review of a project say whose each piece of work is, where it stands, in what order the team would take it, and accept corrections while it is still being read.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `crates/ide-factory/src/setup.rs`
- `crates/ide-factory/src/setup/cards.rs`
- `crates/ide-factory/src/setup/evidence.rs`
- `crates/ide-factory/src/setup/tests.rs`
- `crates/ide-factory/src/kinds.rs`

New files:
- `crates/ide-factory/src/setup/facts.rs`

Nobody else writes in these.

## Not yours, and limits

- No reading here: 07 finds facts, you decide what they mean.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **SetupReading**: `all/all-SetupReading.png` · `wide/SetupReading-1100.png` · `wide/SetupReading-900.png`
- **SetupReady**: `all/all-SetupReady.png` · `wide/SetupReady-1100.png` · `wide/SetupReady-900.png`
- **SetupCard**: `all/all-SetupCard.png` · `wide/SetupCard-1100.png` · `wide/SetupCard-900.png`
- **SetupNothing**: `all/all-SetupNothing.png` · `wide/SetupNothing-1100.png` · `wide/SetupNothing-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/setup.js:15-103 (cards, order, columns)
- logic/setup.js:104-137 (facts, menus)

## Checklist

- [ ] `Review::edit`: `Whose`, `First`, `Same`, `NotPart`, `EditTask`, `Accept`, `Command`, `Follow`, `AddSource`, `SetLimits`, `SetDelegation`, `SetTeam` work at any revision while their target exists; an edit whose target is gone answers `not_found` and changes nothing. Edits are kept in order and applied again after each source, as today.
- [ ] `FoundTask.whose`: a ticket assigned to nobody or to the person without work → `Team` only when the plan names it; anything with a branch, conversation, uncommitted file or pull request of the person → `You`; somebody else's → `Other`. At most three start as the team's (`order` 1, 2, 3); `reason` one sentence each.
- [ ] `column`: Planned, Building (branch or conversation with work), Review (open pull request), Done. Nothing in Testing.
- [ ] `work: OwnWork` from the evidence: commits ahead of main, last date, uncommitted files, conversation and agent, pull request, comments to answer, asked for review. `evidence` = the rows of the card's popover, each with a stable id; `NotPart` takes one off this card and leaves it to the Lead to sort.
- [ ] Same key for a ticket and a branch = one card.
- [ ] Failing tests on main make one found card "Repair 2 failing tests" with `order` 0 and origin "They fail on main today, before anybody changed anything"; `Accept { accepted: false }` leaves them.
- [ ] `Add { title }` makes a card of the person's own words, whose `Team`, first when nothing else is planned; it also answers the open question.
- [ ] `setup/facts.rs`: `SetupFacts` with builder functions that 07 fills; `GitState`; `Command { which, line }` is kept in the plan and written into the agreement (`files.rs` CONFIG, field names in 08's checklist) so landing and the Tester use it.
- [ ] `setup.rs:648` and `Default`: a new setup gets `own_files: KeptOut` and `commit: CommitRules::default()`; `TEAM_EDITION` 3 with the Committer in `default_team` after the Builder. (`engine/team.rs`, 11, adds it to old teams.)
- [ ] Default of finished work: pull request when `can_open_pull_requests`, else merge with the person's yes each time. A review written by the previous version loads.

## Tests you write

- [ ] `setup/tests.rs`: an edit by id at an older revision is taken, `accept` at an older one is refused (`:194` changes its expectation only for named edits).
- [ ] Whose, column and order for: ticket only, branch only, conversation with uncommitted files, own pull request, someone's pull request, all four with one key.
- [ ] `Whose` survives the next source. `NotPart` survives it too.
- [ ] No open work: one question, no start; `Add` makes a card and start is possible.
- [ ] 2 failing tests → the repair card is first; left alone → it is gone and stays gone.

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

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/06-setup-review.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/setup.md

##### 5. SetupReady and SetupReadyLight

| Element | State | Where, and the difference |
|---|---|---|
| "Ready to start", "Nothing is changed yet. Starting adds one folder, .openidea/factory." | missing | `Review.tsx`. True today: `preview()` lists only files under `AGREEMENT` |
| Primary "Start on 3 Tasks ⌘↵", singular form | partial | `start()` `Review.tsx:362` + `acceptSetup()`; other text |
| "Hand a card to the team to start." when no team card | missing | `blockers()` `store.ts:155` has other rules (corrections, goal) |
| "…": Read Again | partial | `startSetup` again re-reads only commits, worktrees, docs, checks and notes, and only when older than 60 s (`discovery.rs:220`). Finished sessions, GitHub, Jira and Azure DevOps are **not** read again |
| "…": Show the Files It Adds… | done, move it | `FilesDialog` `Review.tsx:375` ("Files the factory will write"), not exported |
| "…": Forget What Was Found | missing | no command deletes `setup.json` |
| Team cards solid and first, tags First / Second / Third | missing | `CardTag` knows Next, Following and the size |
| Check ring "0/3", tip "3 checks are drafted" | partial | `CheckRing` in `Card.tsx`. The number exists (`FoundTask.checks`) but checks come only from ticket boxes; the design wants the Lead's drafted ones |
| One-line reason on each team card | missing | needs the understanding agent; `Understood` has names and merges, no reason and no order |
| Own and foreign cards dashed | partial | `.mirror` style (`card.module.css:30`) fits; shown for `mirror` or `review` only |
| Refs: branch name, "Conversation", "PR 8790" | partial | `Refs` (`Card.tsx:216`): Jira key and `PR n` done; branch name and conversation missing |
| Lines "Your branch, 6 commits, the last one 9 days ago", "You and Claude on Friday, 3 files not committed", "Your pull request, 2 comments to answer" | missing | data partly in `Evidence` (section C), never on `FoundTask` |
| Jira status line, tag "Following", "Noor Bakr asks for your review" + Review | done for a running board | `Ticket`, `CardTag`, `review` card; setup's evidence has no assignee and no review requests |
| "Hand to Team" on own cards; toast "<title> is in the plan. Your branch stays as it is." + Undo | partial | button exists for `mirror.kind==="assigned"`; `factory.ticket.handOver` needs a running factory |
| Card menu: Show Where It Came From ↵, Hand to Team / Leave It Alone, Do First, Same as Another Card…, Take Off the Board | partial | `F/board/menu.ts` has other entries. Setup's edits cover: Accept (off the board), Propose/Merge (same as), Attach. No order edit, no "whose" edit |
| Toast "<title> is off the board. Nothing else changed." + Undo | missing | `SetupEdit::Accept{accepted:false}` carries it |
| Lead's summary and "I would start with …" with links to cards | missing | `understand` gives what/users/now/risks as fields, never as a talk |
| Changing the plan by writing to the Lead | missing | needs a Lead before the start |
| "Finished work" menu (3 entries), "Limits" menu (3 presets, Set Each Limit…) | missing as menus | the values exist: `SetDelegation`, `SetLimits`; editing opens `factory.manage.edit` (`Review.tsx`) |
| Status bar "Plan ready, not started" | partial | "Factory not started · review saved" |
| Light theme | n/a | all colours are tokens; nothing special |


##### 13. SetupNothing

| Element | State | Where, and the difference |
|---|---|---|
| "One question left", no Start until it is answered | missing | `plan_of` fills the goal from the first open card; an empty goal blocks (`blockers`) |
| Amber question card "What should come first?" with two answers | partial | `SetupQuestion{question, options, answer, note}` exists, shown in `Review.tsx` as a choice, always with an answer |
| Free text "Say what should come first" makes card #1 | missing | no edit adds a card (`SetupEdit` has none) |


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

##### C.3 What a found card needs
Add to `FoundTask` (or a new struct): column, whose (`team | person | other`), reason line, order, branch, worktree path, uncommitted file count, commit count and last date, session id, pull request (id, author, review asked, open threads), Jira status/category/assignee.

| Data | Today |
|---|---|
| Branch, uncommitted files | `WorktreeFact { branch, dirty }`, used in `cards.rs`, dropped in `card()` |
| Last commit date, count on a branch | `CommitFact` dates; "ahead of main" is not computed |
| Session: agent, dates, title | `SessionFact` |
| Assignee | not in `TicketFact`; the running reader has it (`Mirror.assignee`) |
| Pull requests of others, review asked | `H/reviewing.rs:40-45` (running board, Azure DevOps only) |
| Comments to answer on own pull request | running board only |

Assigned tickets: setup reads Jira by the project keys that commits and conversations name (`discovery/trackers.rs`); the board reads `assignee = currentUser()` and followed ones, and only when `.openidea/workflow.toml` has `[jira]` (`H/mirror.rs`). The two show different tickets. Use the board's reader in setup too.


##### C.9 Limits
Default depends on the machine (`default_limits`): about 24 GB and more gives 3 Builders, 2 Testers; 16 GB gives 2 and 1. $40 always. So the designed default "3 Builders, 2 Testers, $40" is not always the checked entry; a fourth, current entry is needed.


#### G. Traps

1. **Card ids.** `Lane`, `Card`, `data-card`, drag, selection and `useFactory.selected` use numbers; found cards have string ids (`branch:…`, `doc:…`) and there is no `#n` before the start. Map them to negative numbers in the UI, or number them in the host.
2. **`Card` takes a `TaskCard`** with about 35 fields. Build one adapter `found > TaskCard` instead of a second card component; the text must be ready for a card without a number (`Refs` writes `#${card.id}`).
3. **`factory.setup.enable` starts reading at once.** The design asks first on the start page. `TurnedOff` (Start Over) relies on the present behaviour.
4. **A kept record blocks the start.** With `factoryKept`, Work shows `TurnedOff`; Find, Settings and the start page must respect it.
5. **`factoryChanged` with revision 0** is used for setup and for the factory. `store.ts:180` reloads the setup only when one is open.
6. `SetupStart.host` is sent by `HostChoice` and never read by the host.
7. **`setup.json` is written whole** after every source and edit. With large histories and more frequent progress this gets slow; keep progress in memory.
8. The accepted review is refused for every later edit (`accepted_ms`), so "What Was Found" after the start is read-only, or its edits must go to the factory's own settings.
9. SetupNarrow is titled 1000 px, but the picture is 1440 px with the Lead closed. Check 1000 px by hand.
10. "nothing is changed before you start" stops being true once a copy of main is built: a worktree appears in `git worktree list`, and in no-Git projects a repository is made. Word it: "Your files are not changed."
11. The canvas says "Merge Into main"; the setting is the branch in `Delegation.branch`, which is not always `main`.
12. `New Factory Project` (a sentence, `idea`) uses the same `Setup`, store and `Review.tsx`. Removing the review step breaks it unless it gets the new page too. It is not in these artboards.
13. The Quipu case (`external: inspect`) skips all sources and can never start. The start page needs a text for it.
14. Tab restore: `BOARD` is `restorable` and `keepAlive`; after a restart in the middle of setup the tab must come back on the plan.


