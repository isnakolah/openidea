# Package 07: setup-host

Read the project so that the plan fills itself: a quick look before anything, facts while reading, building and testing a copy of main, a Lead who answers about the plan, and a repository for a project that has none.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `crates/ide-host/src/factory/discovery.rs`
- `crates/ide-host/src/factory/discovery/files.rs`
- `crates/ide-host/src/factory/discovery/trackers.rs`
- `crates/ide-host/src/factory/discovery/history.rs`
- `crates/ide-host/src/factory/discovery/sessions.rs`
- `crates/ide-host/src/factory/discovery/tests.rs`
- `crates/ide-host/src/factory/checks.rs`
- `crates/ide-host/src/factory/discovery/quipu.rs`

New files:
- `crates/ide-host/src/factory/discovery/look.rs`
- `crates/ide-host/src/factory/discovery/trying.rs`
- `crates/ide-host/src/factory/discovery/talk.rs`
- `crates/ide-host/src/factory/discovery/repository.rs`

Nobody else writes in these.

## Not yours, and limits

- Nothing you do writes into the person's folder or branches before the start, except `repository.rs`, which the person asks for.
- `landing.rs` (11) makes `Suite`, `known_suite`, `remember_suite`, `worse` and `packages` `pub(crate)`: call them.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **SetupStart**: `all/all-SetupStart.png` · `wide/SetupStart-1100.png` · `wide/SetupStart-900.png`
- **SetupReading**: `all/all-SetupReading.png` · `wide/SetupReading-1100.png` · `wide/SetupReading-900.png`
- **SetupReady**: `all/all-SetupReady.png` · `wide/SetupReady-1100.png` · `wide/SetupReady-900.png`
- **SetupNoGit**: `all/all-SetupNoGit.png` · `wide/SetupNoGit-1100.png` · `wide/SetupNoGit-900.png`
- **SetupRemote**: `all/all-SetupRemote.png` · `wide/SetupRemote-1100.png` · `wide/SetupRemote-900.png`
- **SetupTool**: `all/all-SetupTool.png` · `wide/SetupTool-1100.png` · `wide/SetupTool-900.png`
- **SetupFailing**: `all/all-SetupFailing.png` · `wide/SetupFailing-1100.png` · `wide/SetupFailing-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/setup.js:4-14, 170-201, 204-224, 275-301 (steps, popovers, what the Lead says)

## Checklist

- [ ] `look.rs`: `SetupLook` under 2 seconds, no network but a cheap signed-in check from what the trackers' credentials say; stacks by files; branches with commits main does not have; the agent installed (never claim "signed in"); `can_open_pull_requests` = origin in Azure DevOps; `first_commit_files` and `left_out` when there is no repository.
- [ ] Order of reading: Git and branches, build files and documents, pull requests, tickets, conversations, finished work, building the copy, testing it. `progress` and `share` after each step and inside long ones, in memory only; the review is saved after each source as today.
- [ ] Tickets with the board's own reader (`mirror::read`), so setup and the board show the same ones; counts of yours and other people's.
- [ ] `trying.rs`: `git::detached` under `<worktrees>/setup-main`, packages as at landing, build command, then tests, in the sandbox, 20 minutes at most each, stopped by Stop. The result of the tests is written with `remember_suite`. The copy is removed at the end, at Stop and at the next start of the app.
- [ ] One detector for build and test commands: `checks.rs`. It also finds a solution one folder down (`src/*.sln`). `TriedCommand.missing` for .NET from `ide_sdk::dotnet::status` with the command that installs it; for other tools the tool's own words and an empty command.
- [ ] `failing`: names and reasons for .NET (trx or console), Jest/Vitest and Cargo; for others only the counts and the last lines as `note`.
- [ ] `talk.rs`: lines the program writes from what it read (the summary, what it would start with, the question), and answers to the person from a one-shot agent without tools (`ask_agent`), which gets the plan as text and may return `SetupEdit`s; each is checked by `Review::edit`, and one line says what changed. No agent: the lines are written anyway and the box says why it can't answer. The talk is kept in the review and handed to the Lead at the start.
- [ ] Stop keeps what was read, `stopped` is saved (a restart shows "Stopped" and "Go On").
- [ ] `repository.rs`: init, a `.gitignore` for the stacks found when there is none (build folders, `.env*`), the first commit of the chosen files as the person (`git::identity`), all in one step that undoes itself when it fails. Files that `secrets::by_name` or `scan` finds are off in the list, with the reason.
- [ ] `Open::setup()` keeps answering an accepted review. `forget` removes `setup.json` and nothing else, only before a start.

## Tests you write

- [ ] `discovery/tests.rs`: stop in the middle of the build; restart; go on.
- [ ] A copy of main never appears in the person's folder, and is gone after Stop.
- [ ] No Git: the first commit holds the chosen files, `.env` is not in it, the working files are untouched.
- [ ] The agent's answer with one good and one impossible edit: the good one is applied, the other said.
- [ ] The same tickets as the board's reader for a fixture answer.
- [ ] Output parsers: .NET, Vitest, Cargo, and garbage.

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

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/07-setup-host.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/setup.md

##### 3. SetupStart

| Element | State | Where, and the difference |
|---|---|---|
| Work tab without a factory, showing the start page | missing | `BoardEditor` (`F/board/Board.tsx:65-90`) `null` branch says "This project has no software factory." + "Set Up a Software Factory…". The page goes there |
| Tab stays open while there is no factory | missing | `closeAll()` / `keepTabs()` (`tabs.ts:51-78`) close it. A restored tab is also closed |
| Column 440 px, spacer `0 1 200px`, h1 13/600 "Make orders a factory" | missing | |
| Text "A team of agents reads the project and shows you a plan. Reading changes nothing, and nobody starts before you say so." | missing | now `SetupTab.tsx` has "Enable Factory" / "Read This Project" |
| Primary "Make It a Factory ⌘↵" (h28, px16) and ghost "Not Now" | missing | Mod+Enter exists only on the review step (`SetupTab.tsx`) |
| "Not Now" closes the tab and goes back to the file | missing | `factory.setup.later` is another thing: it closes the setup tab and notifies "The review is saved" |
| List "C# and TypeScript, 5 branches with open work" | missing | needs a fast look before reading (stack: `discovery/files.rs` `facts()`; branches: none). New command |
| List "Jira and Azure DevOps, signed in" | missing | only known today when a source is read (`SourceState::NotSignedIn`) |
| List "Claude Code, signed in" | missing | `AgentProvider.installed` exists; **signed in is not knowable** without starting the agent (section E) |
| No Lead panel | trap | `openFor` (`tabs.ts:48`) shows the Agents window when the window is 1100 px or wider; do not reuse it for the start page |

##### 4. SetupReading

| Element | State | Where, and the difference |
|---|---|---|
| Header 40 px: blue dot, "Reading orders", status line, "Stop" | missing | `Reading.tsx:173` has a page titled "Enable Factory" with a list of sources |
| Status texts per step ("Branches and worktrees", "Jira tickets, 14 of 31", "Finished work, 412 commits", …) | partial | `readingLine()` `Reading.tsx:38-44`: "Reading the history · {title}, {place}". Data is there: `Source.title/read/total` |
| "Building a copy of main", "Running the tests in the copy" | missing | nothing builds or tests during setup |
| Stop, tooltip "What was read is kept" | partial | `cancelReading()` `store.ts:121`; host keeps it (`discovery.rs`, test `stopping_keeps_what_was_read`). UI text differs: "You can cancel at any time. What was read is kept, and Enable Factory continues from there." |
| 2 px progress bar, `role=progressbar` | missing | derive from sources done and `read/total` |
| Facts grid, 3 groups of 3 rows (26 px, name 82 px, meta 12 px) | missing | nothing like it. Data per fact in section C |
| Shimmer while a fact is not known | missing | |
| `aria-label` "Build: dotnet build, not tried yet" | missing | |
| Arrow keys between facts; Down from the last row goes to the first card | missing | card keys: `MOVES` in `Board.tsx` |
| Cards arrive while it is read | partial | the host saves and tells after each source (`open.end` > `told()`), so `setup.found` **does grow**. The UI shows only the last 6 as "Found so far" (`Reading.tsx:193`) |
| Cards in their true columns | missing | `FoundTask` has no column |
| Ghosts: fill to 2 in each column, none in Testing | partial | `Lane` has `ghosts`; `GHOSTS` (`Board.tsx:92`) has Testing 2, Review 1. Ghost height 112 px is the same |
| No "+" in the column head, no Hand to Team while reading | missing | follows from own props: omit `headerAction`, `onHand` |
| Done strip without a count until commits are read, then 21 > 38 | partial | `DoneRail counted` exists (`Lane.tsx:189`); it takes `TaskCard[]` only for its length |
| Lead window: "Lead", "only reads until you start", text and typing line | missing | `LeadPanel`, `LeadTitle`, `factorySource.home/rows/owns` all return nothing without a factory (`place/source.tsx:130-147`) |
| Composer placeholder "Ask about the plan, or change it" | missing | `WorkTalk` needs a `FactorySnapshot` |
| Status bar "Reading orders" | partial | `SetupStatus.tsx`: other text, icon `hot-reload` |
| Stopped: "Stopped", "What was read is kept.", primary "Go On", "…" | partial | store has `stopped`; `goes_on` continues Waiting/Failed sources. `stopped` lives in memory only: after a restart it reads as not started |
| Pause button of the Lead: stops while reading, else toast "Nobody works yet, so there is nothing to pause." | missing | `LeadHeader` (`Lead.tsx:41`) returns null |


##### 9. SetupNoGit

| Element | State | Where, and the difference |
|---|---|---|
| Title bar "No Git Repository" | done | existing branch widget |
| "Create a Repository and Continue ⌘↵" | missing | reading already works without Git and says "The project is not in Git yet" (`discovery.rs`). Nothing creates one for an existing project |
| "Not in Git", "The first commit takes 214 files, without bin, obj and .env." | missing | count + ignore list: no generator of a `.gitignore` anywhere in `C/ide-vcs` |
| "Choose Files…" | reuse | `ConfirmDialog` in `src/features/github/share/shareProject.tsx:100-205` lists files with checkboxes and a message. It belongs to another feature: move it to a shared place or offer it as an action |
| Later: "The repository is made. Starting adds one folder, .openidea/factory." | missing | |

##### 10. SetupRemote

| Element | State | Where, and the difference |
|---|---|---|
| Crumbs "shop-server › orders" | partial | `FactoryCrumbs` (`Status.tsx`) shows the project only and needs a factory |
| "Install Claude Code and Continue" | missing here | the command exists: `agentCliInstall(provider, approvedCommand, request)`; runs on the project's host, so it works over SSH |
| "Another Agent…" | missing here | `AgentList.tsx` in the agents feature |
| "On shop-server over SSH", "The team lives there and goes on while this computer sleeps." | partial | texts in `HostChoice.tsx`; `HostChoice` itself is not in the design any more |

##### 11. SetupTool

| Element | State | Where, and the difference |
|---|---|---|
| Build: amber ".NET 9 is missing"; Tests "can't run yet" | missing | `ide_sdk::dotnet::status(root)` gives sdks, `--version` fit and `global.json`. Only .NET has this; other tools are seen as exit 126/127 (`checks::could_not_run`) |
| Popover with the command that installs it, Install / Not Now | reuse | `InstallDialog` and `commandIn` (`MissingRunner.tsx:106-125`), run by `terminal.runLines`. No code knows `dotnet-install --channel 9.0` |
| Start stays possible | done | nothing blocks on checks |

##### 12. SetupFailing

| Element | State | Where, and the difference |
|---|---|---|
| Tests: amber "2 of 311 fail" | missing | `checks::counts()` gives passed and total |
| Rows with test name and reason | missing | no parser names the failing tests, only counts. Coverage/flow parsers do not help |
| First card "Repair 2 failing tests" | missing | a found card without evidence of its own; needs a new origin |
| "no task is blamed for them" | done | `landing.rs` `known_suite` / `worse` compare with main before (section C) |
| "Try Again" / "Leave Them" | missing | |


##### C.1 How reading works today
- Order, strictly one after the other: commits, worktrees, docs, checks, notes, (added), sessions, github, jira, azure, agent.
- Saved and told after every source. Corrections are kept as a list of edits and applied again after each source, so they survive reading.
- No time limit on trackers. Only the agent has one (180 s).
- Accept refuses while reading (`acceptable`). The design also starts only when it is ready: fine.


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


##### C.6 Trying main
- Copy: `git::detached(root, <worktrees>/setup-main, commit)`; remove with `drop_checkout`. `mod.rs` `trial()/try_candidate()` is the closest existing use.
- Packages: `checks::install` + `Repo::clone_dependencies` (see `landing.rs` `packages()`).
- Tests: `checks::suite` + `checks::run` in the sandbox of `confine::check`, 20 min limit.
- Result: write it with `remember_suite`; then the first landing finds main's result by commit and command and blames nobody. `start_over` already moves `suites.json` away. `Suite` is private to `landing.rs`.
- **Two detectors disagree**: setup uses `discovery/files.rs facts()` (`ProjectFacts.tests`), landing uses `checks::suite`. `facts()` knows a `.csproj` at the root (`files.rs:216`), `suite` knows a `.sln`/`.slnx` at the root. Neither looks into `src/`. Use one.
- Build command: nobody detects one. No failing-test names: only counts.
- A command corrected by the person has nowhere to live: landing always calls `suite()`. It needs a field in the agreement (`files.rs` CONFIG) that landing, the Tester's tool (`tools.rs:1218, 1285`) and setup read.
- Trust: running the project's build before Start runs its code. `factory_setup_start` requires trust already.
- Cost: time and disk before the person agreed to anything. The owner's notes recommend yes.


##### C.10 Agent and Git
- Install: `agent_cli_install` (npm into a folder of the IDE) works on this computer and over SSH, because it runs on the project's host. Needs Node there, else `NodeRequired`. The caller must pass the exact `cliInstallCommand` the provider reports.
- Sign in: `agent_login_spawn` runs in a terminal of the IDE; over SSH a browser sign-in needs the code flow.
- Only `claude` can do the understanding (`ask_agent`); without it that source is skipped and Start stays possible. `default_team()` names Claude models.
- Git: `ide_vcs::init` and `begin_at()` exist, for new projects only; it makes an **empty** first commit and leaves the person's files uncommitted. Worktrees made from it would be empty. For an existing project: init, ignore list, `git add` of the chosen files, commit with `git::identity`.
- "Without bin, obj and .env": `is_secret_file` (`evidence.rs`) knows secrets; build folders need a list per stack.

##### C.11 The Lead before the start
No agent holds a conversation during setup. The design needs one that only reads, answers, and proposes edits as `SetupEdit`s. Two honest steps:
1. Lines written by the program from `Understood` (what, users, order, reason) and events of reading. No composer.
2. A read-only session with tools that make `SetupEdit`s; its talk is kept in `setup.json` and handed to the factory's Lead at the start.

---



## Addendum from the orchestrator (binding): package 01 is written, read its report first

Package 01 (contracts) is on disk. Before you write, read `factory/reports/01-contracts.md`: it lists the exact signatures it calls in your files, the struct literals in your files that need the new fields (by file), and the new host sentences. Match those names exactly; where its report and this brief differ on a name, the code of package 01 on disk wins.
- [ ] Package 01 chose these function names for your module because this brief fixed none, and its commands call them: `look::{look, forget}`, `trying::again`, `talk::ask`, `repository::{first_commit, create}`. Provide exactly these, with the signatures in its report.
- [ ] Keeping an accepted setup readable, and accepting named edits at any revision, is your work (package 01 only updated the doc comments).
