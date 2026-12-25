# Contracts: one factory, several repositories

Paths start at the repository root unless they are absolute. `F/` = `crates/ide-factory/src/`, `H/` = `crates/ide-host/src/factory/`, `U/` = `src/features/factory/`. Line numbers are of the main checkout on 2026-12-24 (HEAD `c9fdbe349` plus the uncommitted fix round); find the function by name if a line has moved. Package names (`1A`, `2C`…) are those of `PACKAGES.md`.

How to use this file: read "Rules for every package", then only the contracts your package names. A contract has one **owner**, who writes the definition exactly as printed here. Everybody else writes code that compiles against the printed text and does not add a second definition. If a contract cannot work as printed, the owner says so in its report; nobody changes it silently.

---

## Chosen here

Technical choices the design left open. The owner can be told each of them.

| # | Choice | Why |
|---|---|---|
| 1 | A repository's identity is a short name given once (`payments`), stored on the task. A task without one is in home. | Older records then read as home with no data change. |
| 2 | In new types (knowledge, brief) home is written as the word `home`. In types that exist today it is left out. | One spelling per type, no translation of old data. |
| 3 | The factory's record goes to format 3, with the same kept copy as the last upgrade. | New stored lists and new kinds of work would be refused by an older OpenIDEA anyway; it should say so in words. |
| 4 | Knowledge is stored in the factory's record and written out as files in `.openidea/factory/repositories/`. A hand edit of a file is taken in as "you said so". | One writer, one revision, one Undo. It is how every other file of the factory works. |
| 5 | Those files stay out of Git until the person chooses otherwise, by a setting of their own. | Decided default 5. The factory's other files keep the choice they have. |
| 6 | Names the factory makes in another repository carry home's name: folder `factory-orders-61`, branch `factory/orders-61`, version refs under `refs/openidea/factory-orders/`. Names from a ticket stay as they are. | A neighbour may have a factory of its own, with the same numbers. |
| 7 | A neighbour the person has no folder of is cloned beside home (`…/payments`), its worktrees in `…/payments.worktrees`. | Where a person would put it, and where the IDE's own worktrees already go. |
| 8 | Read-only copies live in app data, outside the factory's private folder (`factory-reading/<key>/<id>`). | Agents are kept out of the private folder; the copies are for them to read. |
| 9 | Work in another repository always lands by pull request in Azure DevOps. Without an Azure DevOps remote it can be read, and working there is refused with the reason. | It is the only landing the factory can do outside home. |
| 10 | The factory still never merges a pull request. "Together" opens them together and tells the person the order to merge. | There is no merge call today, and merging stays the person's. |
| 11 | Build and tests are tried before the question only where the folder is trusted already and there is a sandbox. Otherwise the page says "Tried when you approve". | Trying them runs that repository's code. |
| 12 | "At most 3 Builders on this machine" counts every open factory. Each factory compares the sum with its own number. | No second place for limits is needed, and no factory can go past the number its page shows. |
| 13 | "In order" uses the existing "after" of tasks: the next part starts when the one before has landed. | It exists, it is tested, and cards already show it. |
| 14 | Each part becomes a task first; its Jira sub-task is made after and attached. A part whose sub-task Jira refuses goes on without a key. | A half-made set never blocks or doubles the work. |
| 15 | Only tickets handed over by the person get a brief. Tasks the Lead makes inherit the repository of their parent task, else home. No brief while home is the only repository. | Home alone stays as it is today, at no extra cost. |
| 16 | A brief's evidence counts only when the host finds that line in the copy at that commit. Otherwise the row becomes "Could not be read". | A wrong placement must not start by itself. |
| 17 | Endpoints, queues and settings are read in Rust with line patterns, not full parsers. | The existing parsers are TypeScript and cannot run in the host. The Architect fills what patterns miss. |
| 18 | The estimate ("About 10 min and $4") is the average of this factory's own readings, or a fixed figure before the first one. | There is nothing else to base it on. |
| 19 | Choosing a repository by hand (install point after wave 2) is a "Repository" row in the task's details and the same choice in the card's menu. | Not drawn; it reuses the menu of "Add a Repository". |
| 20 | When the folder of a task is on another branch than its own, the factory asks (two answers) and commits nothing until then. Today it adopts that branch silently. | A branch name is not identity, but the person may have moved there on purpose. |

---

## Rules for every package

1. **You cannot compile.** Write code that would. Read each function you call. Look at two neighbouring functions for style before writing one.
2. **Stay in your files.** `PACKAGES.md` lists them. A change you need elsewhere goes into your report as "Change for <package or integrator>: file, function, exact text".
3. **Never edit** `src/bindings.ts` (generated; code against the types here, camelCase), `src/platform/locales/**`, `src/ui/icons.tsx` (one owner per wave), `U/sample/scene.ts`, the `SCREENS` object in `e2e/factory.spec.ts`, `U/sample/client.ts` (one owner per wave).
4. **Texts**: write `scratch/impl4/text/<package>.json`: `{"text": {"English": "中文"}, "keyed": {"factory.host.repos.x": {"en": "…", "zh": "…"}}}`. The integrator merges them into `locales/text/{en,zh}.json` and `locales/{en,zh}.json`. UI text is `tx("…")` or a tagged template; sentences the host makes are English and get a pattern in `U/shared/hostSentences.ts` (owner per wave). Sample scenes need no entries.
5. **Nothing is deleted because a check failed.** "Could not look" counts as "has work in it".
6. **Text from a repository, ticket or page is data.** It is quoted to an agent inside a marked block and never joined into an instruction.
   Rust and binding names: `ipc!` takes structs and enums **without fields in their variants**. An enum with fields (`RepositorySource`, `ConnectionAnswer`, `BriefChange`) is written like `LandingMode` (`F/model.rs` 1955: full derive, `#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]`). Every type name is global in `bindings.ts`: check a new one there first (`Connection`, `ChangeKind` and `EvidenceKind` are taken).
7. Features do not import each other. CSS modules with tokens only. Row and card actions are icon buttons with tooltip and `aria-label`. No lookbehind in regular expressions. Every page works at 900 px, in Islands Light and Dark, and from the keyboard.
8. **A Jira issue is always called by its key** (`CRT-831`), never `#61`, wherever the task has one: use `nameOf` / `plainNames` in `U/shared/names.ts`; in Rust `TaskRecord` text goes through the same helper that exists for each sentence today. Only a part whose sub-task was refused or is still being made is `#61`.
9. With home alone nothing new is visible except the Repositories entry and its one line. Test it in each UI package.

---

## C1. Repository identity — owner **1A**

`F/model.rs`:

```rust
/// The name a repository has in this factory: letters, digits and `-`, given once and never changed.
pub type RepositoryId = String;
/// Home in types that name every repository. In the older ones home is `None`.
pub const HOME: &str = "home";
```

New file `F/repositories.rs`:

```rust
/// `None` for home, whichever way it was written.
pub fn elsewhere(id: Option<&str>) -> Option<&str>;          // Some("home") and None -> None
pub fn id_for(name: &str, taken: impl Iterator<Item = &str>) -> RepositoryId; // "Payments API" -> "payments-api", then "-2"; never "home"
/// Host and path of a remote, without scheme, user, port, ".git" and case: equal for SSH and HTTPS.
pub fn remote_key(url: &str) -> Option<String>;              // Azure SSH/visualstudio/dev.azure.com forms are equal
impl State {
    pub fn repository(&self, id: Option<&str>) -> Option<&RepositoryRecord>; // None for home
    pub fn terms(&self, id: Option<&str>) -> Terms;          // see C4; home from `delegation`
    pub fn has_others(&self) -> bool;                        // a repository beside home is known
}
```

- Two addresses with the same `remote_key` are one repository. An address with a user name or a token in it is stored without them.
- An id is never reused, also after the repository is left out.
- Users: all.

## C2. The record — owner **1A** (wave 1), **2A** (wave 2 additions), **3A**, **4A**

`F/state.rs`: `State.repositories: Vec<RepositoryRecord>` (`#[serde(default)]`), stored item by item: add to `lists!` in `F/store.rs` with kind `"repository"`, id = its id. Home is **not** in it.

```rust
ipc! { enum RepositoryWork { ReadOnly, Asked, Preparing, Works, Stopped } }
ipc! {
    struct RepositoryRecord {
        id: RepositoryId,
        name: String,                       // as the Git host writes it
        remote: Option<String>,             // no credentials
        /// The main checkout work is done from; `None` until there is one.
        root: Option<IpcPath>,
        /// The factory cloned it. The person's own folder is never removed or moved to another branch.
        cloned: bool,
        work: RepositoryWork,
        terms: Terms,
        /// Who reviews its pull requests, as the Git host asks.
        reviewers: Vec<String>,
        tried: Vec<TriedCommand>,           // existing type, model.rs l.2343
        /// Why it can't be prepared or read now.
        trouble: Option<String>,
        #[specta(type = Num)] added_ms: f64,
        #[specta(type = Option<Num>)] approved_ms: Option<f64>,
        revision: u32,
    }
}
```

Existing types get one field each, all `#[serde(default)]`, all `Option<RepositoryId>` with `None` = home: `TaskCard.repository`, `Member.repository` (of the task it is on; derived in `engine/team.rs` whenever `Member.task` changes), `PullRequest.repository`, `Version.repository`, `Decision.repository`, `NewTask.repository`, `TicketWork.repository`. Every struct literal of these types in `F/` and `H/` must be completed by the owner of that file.

**Store format 3** (1A): `SCHEMA = 3`; generalise `FORMAT_1`/`keep_format_1`/`same_record` to `kept_name(from: i64)` → `factory.format1.sqlite3`, `factory.format2.sqlite3`. 1→2→3 runs in one open; each step keeps its copy. New item kinds and new effect kinds exist from format 3 on, so **waves 2–4 add kinds without another format** as long as wave 1–4 ship to the same people in order: 1A registers all kinds now: `"repository"`, `"network"`, `"connection"`, `"notice"` in `lists!` (the last three hold empty `Vec`s of types 1A defines as in C11 and C12). `TaskRecord` gets `#[serde(default)] brief: Option<Brief>` only in wave 4; an additive field needs no format.
After an install of wave 2, going back to an older OpenIDEA works only through the kept copy, as today.

## C3. Places per repository — owner **1B**; its callers outside `runner.rs` **1G**

`H/resources.rs`:

```rust
pub struct Places {
    pub root: PathBuf,        // that repository's main checkout
    pub data: PathBuf,        // ALWAYS the factory's one private folder
    pub worktrees: PathBuf,   // <root>.worktrees
    /// "" in home, "orders-" elsewhere (home's folder name as a slug).
    pub tag: String,
}
```

`H/runner.rs`, on `Running`:

```rust
/// Home's. For what belongs to the factory itself: its files, its agents, its window.
pub(super) places: Places,
/// The places of one repository. `Unavailable` with words when it has no folder now.
pub(super) async fn places_in(&self, repository: Option<&str>) -> IdeResult<Places>;
pub(super) async fn places_of(&self, task: u32) -> IdeResult<Places>;   // by the task's repository
pub(super) async fn all_places(&self) -> Vec<(Option<RepositoryId>, Places)>; // home first, then those with a folder
```

Rules:
- Every use of `places.root` or `places.worktrees` outside `runner.rs` receives its `Places` as an argument. The caller decides which. **Home on purpose**: the agreement files, `data`, agents manager, `home()`/window matching, Lead, Architect, standup, health, setup, `files::commands` of home. **The task's**: worktree, commit, candidate, checks, sandbox, landing, pull request, review, versions, undo, sizes, cleaning, flow runs, history.
- An unknown repository is an error, never home.
- Names (choice 6), all built in one new file `H/names.rs` and nowhere else: `task_folder(places, task)` `factory-{tag}{task}`, `task_branch` `factory/{tag}{task}`, `land_folder` `land-{tag}{task}`, `try_folder` `try-{tag}{task}-{letter}`, `check_folder` (as today, with `{tag}` before the number), `review_folder(id)` `pr-{tag}{id}`, `version_ref(n)` `refs/openidea/factory/v{n}` in home and `refs/openidea/factory-{home}/v{n}` elsewhere, and the matching parsers (`is_ours`, `task_in`). With an empty tag each returns exactly today's text (test this).
- `resources::ours` accepts a folder in a repository that is not home only when `made.json` lists it or its name has our tag. The cleaner of one factory never proposes a folder that carries another factory's tag.
- Measuring (`folders`, `sizes`, `measure`) covers `all_places()`. Cleaning covers it too, except `cloned == false` main checkouts, which are measured by worktrees only.
- `H/made.rs`: `MadeBranch.repository: Option<RepositoryId>` and `MadeCopy.repository`, `#[serde(default)]`.
- Sandbox: `confine::member(places, others: &[PathBuf], workspace)`; `others` = the main checkouts and worktree folders of the other repositories, writable by nobody there (1G). `permit::Ground` gets `others: Vec<PathBuf>`; `write` refuses them with "That is in payments. This task is in orders.".

## C4. Terms per repository — owner **1A**; host reads them through 1B's `places_in`

```rust
ipc! {
    struct Terms {
        /// The branch work starts from and lands on.
        branch: String,
        landing: LandingMode,
        commit: CommitRules,
        build: Option<String>,
        tests: Option<String>,
        /// At most this many at once here, within the limits of the machine.
        builders: u32,
        testers: u32,
    }
}
```

- `State::terms(None)`: `branch`, `landing`, `commit` from `delegation`; `build`/`tests` stay `None` for home (they are read from `factory.toml` as today); `builders`/`testers` from `limits`.
- Elsewhere: `landing` is always `PullRequest { target: Some(branch) }`; `commit` starts as a copy of home's; defaults `builders: 1, testers: 1`.
- `review::by_pull_request(state)` and `goes_out(state, task)` in `F/engine/review.rs`, `H/review.rs` become `by_pull_request(state, repository: Option<&str>)`. All callers pass the task's repository (each changed by the owner of its file: `permit.rs` 691, 774; `push_check.rs` 74; `committer.rs` 384; `prompts.rs` 45, 66; `runner.rs` 995, 1342, 1658; `F/engine/work.rs` 2693, 2800, 2840, 3080, 3492; `F/engine/view.rs` 97; `F/engine/commits.rs` 610).
- `Running::commands_of(task) -> IdeResult<files::Commands>` (1B): home → `files::commands(root)`, elsewhere → terms.
- `factory.toml` gets nothing new. The repositories the team works in are written into the knowledge files (C11).

## C5. Work of a task in its repository — owner **1A**

In `F/engine/work.rs`:
- `waits`: "changes the same files" compares only tasks with the same repository. "After" works across repositories.
- `places_left` becomes `room_for(state, task) -> bool`: Building in the task's repository `<` its `terms().builders`, and Building everywhere plus `state.elsewhere.builders` `<` `limits.builders`. Same shape for Testers in `seat_testers`. `refill` skips a task without room and goes on with the next one (today it returns at the first).
- `free_member` prefers a member whose last task was in the same repository. Members are not tied to one.
- A task whose repository's `work != Works` never starts. `waits` answers "Waits for your answer about payments." (`Asked`), "payments is being prepared." (`Preparing`), "Work in payments is stopped." (`Stopped`/`ReadOnly`).
- `add_version`: numbers stay one count for the factory; `current` is per repository; `needed_by`, restore and "later versions" compare inside one repository. `goal.rs` 354–553 uses home's current version, as today.
- `engine/goal.rs` `ahead`/`at_work`/`unfinished`: a parent (C15) and a task that waits for the person's brief are neither at work nor stuck.

**Branch is recorded once** (fault of step 0): `EffectOutcome::Started.branch` is the branch the host made (from `made.json`), not what is checked out. `started()` sets `Workspace.branch` only when it is `None`. New `Workspace.on: Option<String>` (`#[serde(default)]`): the checked-out branch when it is another one. 1B fills it at start and in `look_for_edits`; 1G compares again in `H/committer/snapshot.rs::Place::find` (l.52), which refuses with the same words.
When a commit or a landing finds `on` set: nothing is committed; the task holds with a `Decision` of kind `Choice`: "The folder of CRT-832 is on `x`, its branch is `y`. Which one is right?" with options `own` "Switch it back to y" and `other` "Go on with x" (then `Workspace.branch = x`). Switching back is refused when the folder has uncommitted changes, with words.

## C6. Limits for the machine — owner **1C**

`F/limits.rs`:

```rust
/// What the other open factories of this machine use now. Never stored.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Elsewhere { pub builders: u32, pub testers: u32, pub cpu_cores: f64, pub memory_gb: f64 }
```
`State.elsewhere: Elsewhere` with `#[serde(skip)]` (1A adds the field). `limits::room`, `fits`, `reserve` add it to builders, testers, CPU and memory. Spend and disk stay per factory.

New `H/machine.rs`, held once by `FactoryService`:

```rust
pub struct Machine { /* Mutex<HashMap<PathBuf, Used>>, Notify */ }
pub enum Kind { Builder, Tester }
impl Machine {
    /// Taken under one lock just before a session or a build starts. `most`: this factory's own limit.
    pub fn enter(self: &Arc<Self>, home: &Path, task: u32, kind: Kind, most: u32) -> Option<Seat>; // Seat frees on drop
    pub fn used(&self, home: &Path, now: &Usage);     // measured, from the Sampler
    pub fn others(&self, home: &Path) -> Elsewhere;
    pub async fn changed(&self);                       // some factory's use changed
}
```
- The engine decides with `elsewhere` (may be a moment old); `enter` is the strict check. Without a seat `StartWork` waits in the existing `Gate` line and the card says "Waits for a Builder: 3 of 3 on this machine are at work." (`HoldReason::Capacity`).
- `Running` listens to `changed()` and calls `factory.elsewhere(Elsewhere)` (1A: stores it in memory and settles) only when the numbers differ, so two factories do not wake each other forever.
- `Around.others` in `resources.rs` stays for projects without a factory.
- Snapshot: `machine: MachinePlaces { builders: u32, testers: u32, buildersElsewhere: u32, testersElsewhere: u32 }`.

## C7. Sessions in another repository — owner **1D**

`crates/ide-agent`: `NewAgentTask.worktrees_dir: Option<IpcPath>` and `AgentTask.worktrees_dir: Option<IpcPath>`. On `NewAgentTask` it is `#[serde(skip)] #[specta(skip)]`: only host code can set it. On `AgentTask` it is stored, `#[serde(default)]`.
- `AgentManager::worktrees_dir_of(&AgentTask) -> &Path` replaces `self.shared.paths.worktrees_dir` wherever a task is known (`lib.rs` 990, 2416, 3294, 3384, 3676, 5359, 5425–5434).
- `create_with_meta` accepts `worktrees_dir` only together with `project_root`, and only when it is that root's `agent_worktrees_dir`.
- The repo trust hook is asked for that repository, as today.
- Session list: a member's session stays in home's manager, so it is shown in the window of the factory.
- User: 1B sets both in `open_session`.

## C8. Pull requests — owner **1E**

- `crates/ide-azure-devops/src/api.rs`: `open_pr_for_branch(client, repo, branch, cancel) -> IdeResult<Option<AdoPrSummary>>`: only `Active`. `pr_for_branch` stays for the title bar.
- `H/review.rs::open(client, repo, known: Option<u32>, branch, commit, target, texts, cancel)`: a known id is read with `pr_get` and returned whatever its state. Else an active one of that branch whose `source_commit == commit`. An active one with another commit is an error: "Another pull request is open from `x`: !123. Close it, or take its branch." Else a new one.
- `H/review.rs`: every function that uses the constant `REMOTE` takes `remote: &str`; `review::remote(root) -> String` answers `origin`, else the one Azure DevOps remote, else the first.
- `PullRequest.repository` is set by the runner from the task. Pull requests are compared by `(repository, id)`, never by id or branch alone.
- `H/reviewing.rs::send`: before the comments, `pr_get`; when its `source_commit` differs from the commit the review was read at: `EffectOutcome::Failed` with "CRT-840's pull request has new commits since it was read. Look at them, then send the review." Nothing is posted. The same check again right before `pr_vote`.
- `H/workspace.rs::free` (written by 1B, whose file it is): a name is taken when `refs/heads/<n>` or `refs/remotes/<remote>/<n>` exists or `git ls-remote --heads <remote> <n>` (10 s, no prompt) lists it. Offline: the first two decide.
- `H/mirror.rs::pull_requests(host, places: &[(Option<RepositoryId>, Places)])` reads each repository; one that can't be read keeps what it had and says so.
- Azure address in debug builds only: `OPENIDEA_ADO_BASE` replaces `https://dev.azure.com` when it is a loopback address (`client.rs`, `cfg(debug_assertions)`), and `parse_remote` then reads `<that address>/{org}/{project}/_git/{repo}` too. For the fixture in `TESTPLAN.md`.

## C9. The snapshot, commands and events

`FactorySnapshot` (all `#[serde(default)]`):

| Field | Type | Wave, owner |
|---|---|---|
| `repositories` | `Vec<RepositorySummary>`; **empty while home is alone**, else home first | 1, 1A |
| `machine` | `MachinePlaces` (C6) | 1, 1A |
| `network` | `NetworkNow` (C12) | 3, 3A |

```rust
ipc! {
    struct RepositorySummary {
        id: RepositoryId,            // "home" for home
        name: String,
        home: bool,
        work: RepositoryWork,        // Works for home
        root: Option<IpcPath>,
        worktrees: Option<IpcPath>,
        terms: Terms,
        reviewers: Vec<String>,
        remote: Option<String>,
        web_url: Option<String>,
        tried: Vec<TriedCommand>,
        trouble: Option<String>,
        /// At work here now.
        builders_now: u32, testers_now: u32,
        /// "Your folder" or "Cloned by the factory" is said from this.
        cloned: bool,
        revision: u32,
    }
}
```
`root` and `worktrees` are filled by the host in `H/mod.rs::snapshot` (1B), as `outside` is today.

**New actions** of `FactoryAction` (sent with the existing `factory_act`, trust `trusted`, not cancellable). "Who" is what `policy.rs` allows.

| Action | Fields | Who | Wave, owner |
|---|---|---|---|
| `AddRepository` | `source: RepositorySource` (`Folder{path}` / `Address{url}`), `name: Option<String>` | person | 2A |
| `SetTaskRepository` | `task`, `repository: RepositoryId` (`home` allowed) | person, Lead (Planned and not begun only) | 2A |
| `ApproveWork` | `repository`, `terms: Terms`, `revision` | person | 2A |
| `EditTerms` | `repository`, `terms`, `revision` | person | 2A |
| `RefuseWork` | `repository`, `task: Option<u32>` | person | 2A |
| `StopWork` | `repository` | person | 2A |
| `ReadRepositories` | `ids: Vec<RepositoryId>` (empty = all changed), `anew: bool` | person, Lead | 3A |
| `StopReading`, `GoOnReading` | – | person | 3A |
| `CorrectRepository` | `repository`, `what: Option<String>`, `owner: Option<Owner>` | person | 3A |
| `CorrectConnection` | `connection`, `answer: ConnectionAnswer` | person | 3A |
| `LeaveOut` / `TakeIn` | `repository` | person | 3A |
| `AddKnowledge` / `TakeOutKnowledge` | `repository`, `text` / `line` id | person; the Architect, Builder, Reviewer through C13 | 3A |
| `KnowledgeSeen` | `change: Option<String>` | person | 3A |
| `UndoKnowledge` | `change: String`, `keep: Keep` (`Mine`/`Code`) | person | 3A |
| `NoticeAnswered` | `notice: String` | person | 3A |
| `ChangeBrief` | `task`, `repository`, `change: BriefChange`, `revision` | person | 4A |
| `ApproveBrief` | `task`, `landing: LandingWay`, `answers: BTreeMap<String,String>`, `revision` | person | 4A |
| `PlanAgain` | `task`, `not: Option<RepositoryId>` | person | 4A |
| `WriteBrief` | `task`, `brief: NewBrief` | Architect (host-checked) | 4A |
| `SayWrongRepository` | `task`, `repository`, `why`, `evidence: Vec<BriefEvidence>` | Builder of that task | 4F |
| `MoveTask` / `NeedsBoth` / `StayHere` | `task`, (`repository`) | person | 4F |

`HandToTeam` gets `repository: Option<RepositoryId>` (`#[serde(default)]`), wave 2.

**New commands** (`crates/ide-host/src/ops/factory.rs`, in its `domain!` list). That file has one owner per wave: 2B, then 3A. The package named in the table writes the function behind the command:

| Command | Arguments → result | Trust | Cancellable | Wave, owner |
|---|---|---|---|---|
| `factory_repository_look` | `request: RequestId, source: RepositorySource` → `RepositoryFound {name, remote, branch, build, tests, reviewers, folder, known: Option<RepositoryId>, landing: Option<String> (why it can't land)}` | `trusted` | yes | 2B |
| `factory_repository_try` | `request: RequestId, repository: RepositoryId, build: Option<String>, tests: Option<String>` → `Vec<TriedCommand>` | `trusted` | yes | 2B |
| `factory_network` | → `Network` (C12) | `always` | no | 3A |
| `factory_connection_evidence` | `connection: String` → `ConnectionEvidence` (C12) | `always` | no | 3B |
| `factory_repositories_named` | `request: RequestId, text: String` → `Vec<NamedRepository {name, remote, access: bool}>` | `trusted` | yes | 3D |

**Events of the engine's history** (`Event.what`, with `detail` = repository id unless noted, and the tasks concerned): `repositoryAdded`, `taskPlaced`, `workApproved`, `workRefused`, `workStopped`, `repositoryReady`, `repositoryFailed` (detail: reason); `repositoriesRead`, `connectionFound`, `connectionGone`, `knowledgeCorrected`, `knowledgeAdded`, `knowledgeUndone`; `briefWritten`, `briefApproved`, `briefChanged`, `briefUndone`, `subTaskMade` (detail: key), `subTaskRefused` (detail: reason), `partLanded`, `wrongRepository`, `taskMoved`. The words shown for them are written by the UI package that owns `U/task/historyLines.ts` in that wave.

**`IdeEvent`** (`crates/ide-core/src/event.rs` 280): `FactoryChanged` gets `network: bool` (`#[serde(default)]`): the pages about repositories read `factory_network` again. Owner 1A (always `false` until 3A). No other new event.

**New effects** (`EffectKind`) and outcomes:

| Effect | Outcome | Repeating it after a cut-off | Owner of type / of doing |
|---|---|---|---|
| `PrepareRepository { repository }` | `RepositoryReady { repository, root, cloned, tried }` | looks for the clone and its `remote_key` first | 2A / 2B |
| `ReadRepository { repository }` | `RepositoryRead { reading: Box<Reading> }` (C12) | reads again | 3A / 3E |
| `WriteBrief` (task = the ticket) | `Done`; the brief comes as the action `WriteBrief` | asks again when no brief of this revision is there | 4A / 4C |
| `MakeSubTask` (task = the part) | `SubTaskMade { ticket: Ticket }` / `SubTaskRefused { reason }` | looks among the parent's sub-tasks for the summary first | 4A / 4D |

New `DecisionKind`s: `FirstWork` (2A), `Brief`, `WrongRepository` (4A). New `HoldReason`: `Repository` (2A). The wave's UI owner completes `LABELS` in `U/shared/NeedsBadge.tsx` 26 and every other `Record` over them.

---

## C10. First work in a repository — engine **2A**, host **2B**, page **2E**

1. A task with a repository whose `work` is `ReadOnly` or `Stopped` reaches the front of Planned (or is handed over): `work = Asked`, one `Decision { kind: FirstWork, repository, task }`: "First work in payments. Let the team work there?" One question per repository, however many tasks wait (`blocks` lists them). Card hold: `Repository`.
2. Before asking, the host has run `look` and, by choice 11, `try`. The page shows `RepositorySummary`; edits are local until approved.
3. `ApproveWork`: `work = Preparing`, effect `PrepareRepository`. The host, in this order: finds or clones the folder; checks its `remote_key`; `host.trust.decide(root, true, false)`; fetches; makes the worktrees folder; tries the commands where not tried; answers. `work = Works`, the tasks go on by themselves.
4. Build fails, clone fails or no access: `work = Asked` again, `trouble` in words, a new revision of the same decision. A failing suite does not stop it: which tests failed is remembered as for home (`landing::remember_suite`).
5. `RefuseWork` "Not in payments": the waiting task goes back to Planned without a repository and holds "Choose the repository of CRT-840."; from wave 4 it gets a new brief that leaves payments out.
6. `StopWork`: running tasks finish, new ones wait. Nothing is removed. The folder and the trust stay.
7. Finding the person's own folder: folders beside home and the IDE's recent projects whose remote has the same `remote_key`, main checkouts only. More than one: the most recently opened; the page shows the path and a menu to choose.

## C10b. The window reaches the task's repository — owner **2C**

- `Project::set_factory_repositories(&self, roots: Vec<PathBuf>)` in `crates/ide-host/src/project.rs`: main checkouts with `work == Works`. Called by `FactoryService` when they change and when the window opens. Not written to the workspace file, not in `repos()`, not offered to agents, plugins or MCP.
- `places.rs`: `worktree_at`, `place_at`, `with_repo_at`, `with_repo_of`, `known_repos` accept a folder in one of them or in its `<root>.worktrees`. Everything else stays refused as today.
- `FactoryService::home(project)` for a window opened on another repository's worktree (Edit There): if a live factory's `made.json` lists that worktree, the owning factory's home; else today's answer.
- `src/features/vcs/activeRepository.ts`: such a place is no longer "outside"; it uses the place's own root.

---

## C11. Knowledge files — owner **3A**

Folder `.openidea/factory/repositories/`, written by `files::render`, in the same way as the others (whole files, known digests, never over a hand edit). Only repositories that are known; nothing is written while home is alone.

`index.toml`
```toml
format = 1
home = "orders"
read_at = "2026-12-24"

[[repository]]
id = "payments"
name = "payments"
remote = "dev.azure.com/acme/shop/payments"   # remote_key, no user, no token
works_here = true                              # the team may work there
```

`payments.toml`
```toml
format = 1
what = "Takes payments and refunds"
what_by = "architect"            # rules | architect | reader | you
owner = "Noor Bakr"
owner_by = "rules"
built_with = ["C#", ".NET 9"]
commit = "4e1c09b…"              # what was read; empty when only its name is known

[[provides]]
kind = "endpoint"                # endpoint | event | queue | package | pipeline | setting | database
name = "POST /refunds"
at = "src/Refunds/RefundsController.cs:41"

[[place]]                        # Where things are
text = "Refund rules"
at = "src/Refunds/Rules/"

[[good]]                         # Good to know
id = "g3"
text = "Amounts are in cents."
by = "CRT-840"                   # a task's name, or "you"
```

`connections.toml`
```toml
format = 1

[[connection]]
id = "orders>payments:endpoint:post-refunds"
from = "home"
to = "payments"
kind = "endpoint"
name = "POST /refunds"
mark = "both"                    # both | half | you | none
uses = { at = "src/Refunds/PaymentsClient.cs:88", commit = "9b20f7e…", digest = "…" }
gives = { at = "src/Refunds/RefundsController.cs:41", commit = "4e1c09b…", digest = "…" }
by = "rules"
```

- `digest` = first 16 hex of SHA-256 of the trimmed line. Paths are relative to that repository, with `/`.
- `mark` in the file: `both`, `half`, `you`, `none`.
- An unknown field makes a file unreadable: it is left alone, the record goes on with what it has, and the page says which file. A hand edit that parses is taken in as `by = "you"`; removing a `[[connection]]` by hand means "not connected".
- Nothing secret: every line passes `F/setup/evidence.rs::scrub` and files for which `is_secret_file` is true are never read. Lines of code are **not** stored in the files, only where they are.
- What is committed: `Delegation.knowledge_files: OwnFiles`, `#[serde(default = kept_out)]`. `KeptOut` adds `/.openidea/factory/repositories/` to `info/exclude` (`H/landing.rs::keep_own_files`) and leaves it out of `with_own_files`. In app data: the record itself, the copies, the reading's progress, changes not seen yet.

## C12. The network — owner **3A** (types in new `F/network.rs`, merging in `F/network/merge.rs`)

```rust
ipc! { enum KnownBy { Rules, Architect, Reader, You } }
ipc! { enum LinkMark { Both, Half, You, None } }
ipc! { enum ConnectionKind { Endpoint, Event, Queue, Package, Pipeline, Setting, Database } }
ipc! { enum Depth { Full, Name } }
ipc! { enum ReadState { NotRead, Waiting, Reading, Read, NoAccess, Failed, LeftOut } }
ipc! { struct Owner { name: String, person: bool } }     // a person or a team, as the Git host has it
ipc! { struct CodePlace { path: String, line: u32, commit: String, digest: String } }
ipc! { struct NetworkRepository {
    id: RepositoryId, name: String, remote: Option<String>, home: bool, depth: Depth, state: ReadState,
    what: Option<String>, what_by: KnownBy, owner: Option<Owner>, owner_by: KnownBy,
    built_with: Vec<String>, provides: Vec<Provided>, places: Vec<Whereabouts>, good: Vec<GoodToKnow>,
    commit: Option<String>, #[specta(type = Option<Num>)] read_ms: Option<f64>, trouble: Option<String>,
    /// Why it is proposed: "Called in 4 places", "Named in the pipeline".
    why: Option<String>,
} }
ipc! { struct Provided { kind: ConnectionKind, name: String, at: Option<CodePlace> } }
ipc! { struct Whereabouts { text: String, at: String } }
ipc! { struct GoodToKnow { id: String, text: String, by: String, task: Option<u32>, #[specta(type = Num)] at_ms: f64 } }
ipc! { struct RepositoryLink {
    id: String, from: RepositoryId, to: Option<RepositoryId>,   // None: no owner found
    kind: ConnectionKind, name: String, mark: LinkMark,
    uses: Option<CodePlace>, gives: Option<CodePlace>, by: KnownBy,
    /// How they were matched, one line each.
    steps: Vec<String>, unused: bool,
} }
ipc! { struct NetworkChange { id: String, kind: NetworkChangeKind, repository: RepositoryId, text: String,
    was: Option<String>, #[specta(type = Num)] at_ms: f64, seen: bool, undone: bool, conflict: bool } }
ipc! { enum NetworkChangeKind { New, Edit, Gone, Learned, You } }
ipc! { struct Network { repositories: Vec<NetworkRepository>, connections: Vec<RepositoryLink>,
    changes: Vec<NetworkChange>, run: Option<ReadingRun>, estimate: Option<ReadingEstimate> } }
ipc! { struct ReadingRun { ids: Vec<RepositoryId>, done: u32, now: Vec<RepositoryId>, stopped: bool,
    #[specta(type = Num)] cost_usd: f64, #[specta(type = Option<Num>)] left_ms: Option<f64>, step: String } }
ipc! { struct ReadingEstimate { repositories: u32, #[specta(type = Num)] ms: f64, #[specta(type = Num)] cost_usd: f64, measured: bool } }
/// On the snapshot.
ipc! { struct NetworkNow { repositories: u32, connections: u32, no_owner: u32, unseen: u32,
    reading: Option<ReadingRun>, notice: Option<String> } }
/// Written like `LandingMode`.
pub enum ConnectionAnswer { Is { repository: RepositoryId }, NotUsed, NotConnected, LookCloser }
/// What one reading of one repository found; the merge turns it into changes.
pub struct Reading { pub repository: RepositoryId, pub commit: String, pub what: Option<(String, KnownBy)>, pub owner: Option<(Owner, KnownBy)>,
    pub built_with: Vec<String>, pub provides: Vec<Provided>, pub uses: Vec<Use>, pub places: Vec<Whereabouts>, pub cost_usd: f64, pub trouble: Option<String> }
pub struct Use { pub kind: ConnectionKind, pub name: String, pub at: CodePlace, pub hints: Vec<String> } // host names, package ids, setting names near it
pub struct ConnectionEvidence { pub uses: Option<Shown>, pub gives: Option<Shown>, pub steps: Vec<String> } // ipc!
pub struct Shown { pub place: CodePlace, pub first_line: u32, pub lines: Vec<String>, pub moved: bool }      // ipc!; at most 12 lines, scrubbed
```

Merging (`merge(network, reading, now) -> Vec<NetworkChange>`, pure, 3A):
- **The person wins.** A field or connection `by You` is never replaced. When the code now says otherwise the change is stored with `conflict: true` and the page asks: Keep Mine / Take the Code's.
- Order of trust: You, then Rules with both ends, then Architect, then Rules with one end, then Reader. A lower one never replaces a higher one.
- `Both` needs a place at each end with a digest the host has seen. One end: `Half`. Nobody provides it: `to: None`, `None`.
- A connection that is not found any more at a newer commit of both ends is removed with a `Gone` change. A repository that could not be read removes nothing.
- A new direct neighbour joins by itself, `ReadOnly`, with a `New` change and Undo. Undo leaves it out, and it does not come back by itself.
- Changes older than 30 days and seen are dropped.
- Ids are derived from (from, to, kind, name), so the same connection has the same id in each reading.

## C13. Reading — host. Copies **3B**, rules **3C**, matching and Git host **3D**, agents and schedule **3E**

`H/reading/mod.rs` declares the modules (3B owns it). Exact entrances:

```rust
// 3B, H/reading/copies.rs
pub struct NeighbourCopy { pub repository: RepositoryId, pub dir: PathBuf, pub commit: String }
pub async fn fresh(host: &Arc<Host>, home: &Path, of: &NetworkRepository, cancel: &CancellationToken) -> IdeResult<NeighbourCopy>;
pub async fn known(home_key: &str, id: &str) -> Option<NeighbourCopy>;        // no network
pub fn evidence(copy_uses: Option<&NeighbourCopy>, copy_gives: Option<&NeighbourCopy>, c: &RepositoryLink) -> ConnectionEvidence;
pub fn holds(copy: &NeighbourCopy, place: &CodePlace) -> bool;                // the line is there with that digest
pub async fn clean(host: &Host, home: &Path, keep: &[RepositoryId]); // only folders it made itself (marker file)
// 3C, H/reading/rules.rs (pure: a folder in, facts out)
pub fn read(dir: &Path, commit: &str, cancel: &CancellationToken) -> IdeResult<Reading>;
// 3D, H/reading/matching.rs (pure)
pub fn join(readings: &[Reading], named: &[NamedRepository]) -> Vec<RepositoryLink>;
// 3E, H/reading/run.rs
pub async fn perform(running: &Arc<Running>, repository: &str) -> EffectOutcome;   // for ReadRepository
```

- A copy: `git clone --filter=blob:none --no-checkout`, sparse off, detached at the remote's default branch, hooks off (`core.hooksPath=`), no submodules, no LFS (`GIT_LFS_SKIP_SMUDGE=1`), no prompts. Never trusted, nothing in it is ever run, no `workflow.toml`, `.claude` or `CLAUDE.md` of it is loaded as configuration. A server without partial clone: full, depth 1.
- Home is read from its own object store at its branch's commit through a detached worktree in the same folder, never from the person's working files.
- Order: home by rules; names joined with the Git host; direct neighbours in full (at most 3 at once, and at most 12 without asking); their neighbours by name only.
- The Architect gets one repository per turn: what the rules found, the open ends, and the folder to read. It answers with the tool `board_repository` (what it is for, where things are, connections with file and line). Every place it names is checked with `holds`; one that is not there is dropped.
- The second reader (a Reviewer's model, not told the first answer) runs only for `Half` connections that a brief uses. It is behind `const SECOND_READER: bool` so it can be left out first.
- Read again: after a landing or a fetch that moved a read repository's branch (only changed files, by `git diff --name-only`), before a brief, and on the person's order. Never more than once in 15 minutes by itself.
- Cost counts on the factory's spend limit; a run stops at the limit with "Stopped at the limit you set." and keeps what it read.
- Estimate (choice 18): average of the last 20 readings, else 90 s and $0.55 a repository; `measured: false` keeps "About".
- "What the team learned": Builder, Reviewer and Architect have the tool `board_learned(text)`; it becomes `AddKnowledge` for the task's repository, at most 3 a task and 200 characters each, with an Undo line.

## C14. The brief — engine **4A**, Architect **4C**, page **4E**

`F/brief.rs`:

```rust
ipc! { enum BriefState { Reading, Waits, Started, Approved, Failed } }   // Started: by itself
ipc! { enum Verdict { Changes, Affected, Reuse, NotAffected, Unread, NoOwner } }
ipc! { enum LandingWay { InOrder, OnTheirOwn, Together } }
ipc! { struct BriefEvidence { kind: BriefEvidenceKind, text: String, repository: Option<RepositoryId>, at: Option<CodePlace>, ticket: Option<String>, task: Option<u32> } }
ipc! { enum BriefEvidenceKind { File, Jira, Past } }
ipc! { struct BriefRow { repository: RepositoryId, name: String, verdict: Verdict, text: String,
    /// The part's title and goal, for `Changes`.
    title: Option<String>, goal: Option<String>,
    evidence: Vec<BriefEvidence>, needed: bool,       // the change depends on it
    without: bool,                                    // the person said "Go On Without"
    by_you: bool } }
ipc! { struct BriefQuestion { id: String, text: String, options: Vec<DecisionOption>, answer: Option<String> } }
ipc! { struct BriefStep { repository: RepositoryId, after: Vec<RepositoryId>, text: String } }
ipc! { struct BriefKept { id: String, text: String, undone: bool } }          // "loyalty joined Repositories, read only"
ipc! { struct Brief { state: BriefState, rows: Vec<BriefRow>, questions: Vec<BriefQuestion>, landing: LandingWay, steps: Vec<BriefStep>,
    why: Option<String>, kept: Vec<BriefKept>, read: u32, #[specta(type = Num)] took_ms: f64, #[specta(type = Num)] at_ms: f64,
    #[specta(type = Option<Num>)] approved_ms: Option<f64>, trouble: Option<String>, revision: u32 } }
/// Written like `LandingMode`.
pub enum BriefChange { Verdict { verdict: Verdict }, Owner { repository: RepositoryId }, Nobody, Without, Add, TakeOut }
/// What the Architect answers: a `Brief` without what the engine decides (`state`, `approved_ms`, `revision`, `kept`).
pub struct NewBrief { pub rows: Vec<BriefRow>, pub questions: Vec<BriefQuestion>, pub landing: LandingWay, pub steps: Vec<BriefStep>, pub why: Option<String>, pub read: u32, pub took_ms: f64 }
```
`TaskRecord.brief: Option<Brief>`; `TaskDetail.brief: Option<Brief>`; `TaskCard.brief: Option<BriefState>`. The words for `Verdict`, exactly: **Changes here**, **Affected, check it**, **Reuse from here**, **Not affected**, **Could not be read**, **No owner found** (UI map `VERDICT_WORDS` in `U/task/brief/words.ts`, 4E).

- `engine/mirror.rs::hand_to_team` and `start::hand_over_own`: when `state.has_others()`, the network was read, and no repository was named: `brief.state = Reading`, effect `WriteBrief`. The card stays in Planned with "The Architect is placing it." It cannot start.
- `brief::decide(state, brief) -> Vec<WhyWaits>` (pure). **It starts by itself** only when this is empty: exactly one row `Changes`; that row has at least one `File` evidence the host confirmed; its repository is home or `work == Works`; no row that is `needed` is `Unread` or `NoOwner`; no question without an answer. Otherwise `Waits` with one `Decision { kind: Brief }`.
- `WhyWaits { Several(u32), Unread(ids), NoOwner(names), Questions(u32), FirstWork(id), NoEvidence }`. `FirstWork` alone shows the page of C10 instead of the brief's question.
- Started by itself: `task.card.repository` is set, one line with `why` and Undo. Undo works until something was committed: `PlanAgain { not }` stops the member, keeps the worktree, and reads again without that repository.
- An answer to an older revision is refused, as for decisions.
- `Failed` (the Architect gave no usable brief twice): the ticket waits with "The Architect could not place CRT-840." and the choice by hand of C16.

## C15. Parent and parts — owner **4B** (`F/engine/parts.rs`); Jira **4D**

- `TaskCard.part_of: Option<u32>`, `TaskCard.parts: Option<Parts { total, done, building }>`, `TaskRecord.parts: Vec<u32>`. All `#[serde(default)]`.
- `ApproveBrief` with several `Changes` rows makes one task per row (repository, title, goal, `part_of`), in the order of `steps`, each with `MakeSubTask`. With one row the ticket itself gets the repository; there is no parent.
- A parent has no member, worktree, candidate, checks or pull request of its own. `policy.rs` refuses every action that would give it one, with "CRT-820 is worked on in its sub-tasks."
- Column of the parent, computed in `settle`: Planned until one part has begun; **Building** as soon as one has; **Done** when all are Done. A part that was set aside does not count; if none is left the parent goes back to Planned and waits for the person. Never by hand.
- Parent details say "In its sub-tasks". The parent's Jira ticket is moved like any ticket: when the first part begins, and when all have landed.
- `InOrder`: `after` from `steps`. `OnTheirOwn`: no `after`. `Together`: no `after`; no pull request is opened until every part has passed its checks, then all are opened; when all are approved, one decision tells the order in which to merge them. It never says they land at once.
- A part's card says "Waits for CRT-831" from the existing `Dependency` hold.
- One part landed and a later one fails: the later one is stuck as any task; the parent's line says "shared-contracts has landed. orders is stuck." Nothing is rolled back.
- Mirror: `JiraIssue.parent` is already read (`crates/ide-jira/src/model.rs` 74). `Mirror.parent: Option<String>`. Existing sub-tasks in Jira are shown under their parent's card only when both are on the board; they are never merged with parts by title.

`crates/ide-jira/src/api.rs` (4D):
```rust
pub async fn sub_task_type(client, project: &str, cancel) -> IdeResult<Option<String>>;      // id of the project's sub-task type
pub async fn sub_tasks(client, parent: &str, cancel) -> IdeResult<Vec<JiraIssue>>;
pub async fn create_sub_task(client, parent: &str, project: &str, kind: &str, summary: &str, description: &str, cancel) -> IdeResult<JiraIssue>;
```
Written as the person, only from `ApproveBrief`. Undo tries `delete`; when Jira refuses, the line says "Jira did not let CRT-831 be deleted. Close it there."

## C16. Choosing a repository by hand — **2D** (menu), **2E** (details)

`U/shared/repositoryMenu.ts` (2D): `repositoryItems({factory, current, onPick, onAdd}): MenuItem[]`: Home, the known ones, then "By Its Address…" and "From a Folder…". Used by the card's menu ("Repository" submenu), the details row "Repository", the brief's "Another Repository…" and `NoOwner` rows. Shown only for a task that has not begun.

## C17. Wrong repository found halfway — owner **4F**

- The Builder calls the tool `board_wrong_repository`. The turn ends, the task holds (`HoldReason::Decision`), one `Decision { kind: WrongRepository, repository }`: "This belongs in payments. Move it?"
- `MoveTask`: the task gets the new repository and a new workspace; the old one goes to `TaskRecord.left: Vec<Left { repository, workspace, branch, files, added, removed, base }>` and is kept until the new work has landed; then it is offered in Clean Up by the usual rules, never removed by itself. If that repository's work is not approved, C10 follows.
- `NeedsBoth`: a brief in state `Waits` with both rows `Changes`. The existing work belongs to the part of the old repository.
- `StayHere`: the hold ends; the Builder is told, and the same repository is not proposed again for this task.

---

## C18. Shared frontend pieces

| Piece | Where | Owner | Used by |
|---|---|---|---|
| Icons `repository` (book with a bookmark: `M4.5 2.5H12.5V13.5H4.5A1.5 1.5 0 0 1 3 12V4A1.5 1.5 0 0 1 4.5 2.5ZM3 12A1.5 1.5 0 0 1 4.5 10.5H12.5M7 2.5V7L8.5 5.75L10 7V2.5`), `sub-task` (`M3.5 2.5V8A2 2 0 0 0 5.5 10H12.5M10 7.5L12.5 10L10 12.5`) | `src/ui/icons.tsx` | 2D | all |
| `RepositoryName({name, title?, size?})`: icon 12 px and name, cut in the middle, tooltip with the full name | `src/ui/RepositoryName.tsx` | 2D | features and workbench |
| `repositoryOf(card, factory): RepositorySummary \| null` (null: home or home alone), `repositoriesOf(factory)`, `isElsewhere(card)` | `U/shared/repository.ts` | 2D | `U/**` |
| Filter: `BoardFilter.repositories: string[]` (`home` included), `matches`, `filterCount`, `NO_FILTER` | `U/board/model.ts` | 2D | board, list |
| `WorkPlace.repository: { id: string; name: string; root: string; home: boolean } \| null`, also in `FIELDS` (l.76), else changes are not noticed | `src/workbench/contributions/workPlaces.ts` | 2D | title bar, place menu, Project window, vcs |
| `useShownRepositories(): "here" \| "all"`, `setShownRepositories` (kept per window root) | same file | 2D | Project window (2F) |
| Marks of a connection `ConnectionMark({mark})` (both, half, you, none) with words in the tooltip | `U/manage/repositories/marks.tsx` | 3F | 3F, 3G, 4E |
| `useNetwork(): Network \| null` (reads `network()` once per project and again on `FactoryChanged.network`), `repositoryIn(network, id)`, `connectionsOf(network, id): { uses, usedBy }`, `placeText(place)`, `readWords(repository)` | `U/manage/repositories/model.ts` | 3F | 3G, 4E |
| Opening: `openSection("repos", id?)` for one repository, `openSection("repos", "connection:" + id)` for its evidence (`U/manage/state.ts`; `part` as today) | `U/manage/state.ts` | 3F | 3G, 4E |
| Page parts `One({id})`, `Evidence({id})`, `Learned({repository})` rendered by `Repositories.tsx` | `U/manage/repositories/` | 3G | 3F |
| Row of a repository in Factory list: section id `repos`, title "Repositories", icon `repository`, after `team` in `SECTIONS` and `ABOUT` | `U/manage/sections.ts` | 3F | – |

Title bar with a place in another repository: `orders › [mark] payments`, then the branch; tooltip "You are in payments.worktrees/CRT-840. The window is still orders". `TitleBar.tsx` reads it from `useWorkPlace()`, never from the factory.

`U/client.ts`: one method per new command, same names without `factory_` (`repositoryLook`, `repositoryTry`, `network`, `connectionEvidence`, `repositoriesNamed`), the first argument an `AbortSignal` where it is cancellable, as `readComments` does today. Owner per wave: 2D, 3F.

## C19. Text key prefixes

Most UI text is its own key (`tx`). Keyed texts of host sentences: `factory.host.repos.*` (wave 1 and 2: 1B and 2B), `factory.host.reading.*` (3E), `factory.host.brief.*` (4C), `factory.host.parts.*` (4D, 4F). Patterns for host sentences in `U/shared/hostSentences.ts`: written by 2E, 3F, 4E for all packages of their wave, from the other packages' reports.

## C20. Sample scenes

`U/sample/repos.ts` (2D) holds the shared story: home `orders`; `payments`, `shared-contracts`, `kitchen-screen`, `notify`, `loyalty`, `menu`; people Noor Bakr, Sam Okoro, Ida Holm; tasks 57 CRT-820 (parent of 61 CRT-831 shared-contracts, 62 CRT-832 orders, 63 CRT-833 kitchen-screen; 62 and 63 after 61), 58 CRT-840 payments, 47 CRT-719 notify, 59 CRT-846, 64 CRT-851 kitchen-screen. Later waves import it and add, they do not copy it.

One scene per board, named like the board, in the group of its package:

| File in `U/sample/scenes/` | Scenes | Owner |
|---|---|---|
| `reposWork.ts` | `ReposBoard`, `ReposPlace` | 2D |
| `reposTask.ts` | `ReposNew` | 2E |
| `reposTeam.ts` | `ReposTeam` | 2G |
| `reposPage.ts` | `ReposFirst`, `ReposReading`, `ReposList`, `ReposChanged`, `ReposAlone`, `ReposNarrow`, `ReposUpgrade` | 3F |
| `reposOne.ts` | `ReposModel`, `ReposOne`, `ReposEvidence`, `ReposLearned` | 3G |
| `brief.ts` | `BriefClear`, `BriefWaits`, `BriefUnread` | 4E |
| `parts.ts` | `BriefCard`, `BriefSubTasks`, `BriefParent` | 4G |
| `wrongRepository.ts` | `ReposWrong` | 4F |

Each file exports `<name>Scenes: Scenes`. The integrator adds the groups to `scene.ts` and the names to `SCREENS` under the area `repos` (and `brief` in wave 4). Each scene also has its `…Light` or `…Dark` counterpart where the board shows one theme only: add the other. Boards as pictures: `scratch/shots2/repos/final/<Name>.png`; their exact words: `design/work-board/canvas-source/boards-repos.mjs` and `design/work-board/canvas-source/src/repos.mjs`.
