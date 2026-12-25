# Package 03: rules-engine

Turn what is in effect into rules with a name, a group, an exact text and earlier wordings, let the Lead propose a rule or a new wording that waits for the person, and give look-backs as values. Every agent, the Lead included, is told every rule in effect.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `crates/ide-factory/src/health.rs`
- `crates/ide-factory/src/health/tests.rs`
- `crates/ide-factory/src/engine/heal.rs`
- `crates/ide-factory/src/engine/learn.rs`
- `crates/ide-factory/src/retro.rs`
- `crates/ide-factory/src/engine/goal.rs`
- `crates/ide-factory/src/memory.rs`

New files:
- `crates/ide-factory/src/engine/rules.rs`

Nobody else writes in these.

## Not yours, and limits

- `engine/learn.rs:37` has a `TODO(human)` about ranking lessons: leave it and its behaviour.
- Do not change ids of rules that exist: `Rule.lesson` points at them.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **FactoryRules**: `all/all-FactoryRules.png` · `wide/FactoryRules-1100.png` · `wide/FactoryRules-900.png`
- **FactoryProposal**: `all/all-FactoryProposal.png` · `wide/FactoryProposal-1100.png` · `wide/FactoryProposal-900.png`
- **FactoryReword**: `all/all-FactoryReword.png` · `wide/FactoryReword-1100.png` · `wide/FactoryReword-900.png`
- **FactoryApplied**: `all/all-FactoryApplied.png` · `wide/FactoryApplied-1100.png` · `wide/FactoryApplied-900.png`
- **CommitHealth**: `commit/CommitHealth.png` · `commit/CommitHealth-1100.png` · `commit/CommitHealth-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/health.js:5-90 (rules, groups, suggestions)
- logic/health.js:103-130 (what a message becomes)
- logic/commit.js:199-205 (the .gitignore suggestion)

## Checklist

- [ ] `health::Rule` and `Lesson` get `name`, `group`, `earlier`, `reworded_ms`, each `#[serde(default)]`; `Kept` gets `proposals: Vec<RuleProposal>` and `ignore: Vec<String>`. `rules` and `removed` get the tolerant reader `answers` already has: one unreadable rule never keeps the record from opening.
- [ ] `rules()` fills the new fields of `HealthRule` for all three stores (Change, Proposal, Lesson): `text` = the exact words agents get; `suggested_by` = "Lead" when it came from a suggestion; `ran_under` = tasks started since, or since the last wording; group of a permission is `Hands`, of a rule from a message about reporting what the Lead said.
- [ ] `engine/rules.rs`: `propose`, `answer`, `reopen`, `reword`, `undo_wording`, `for_role`, `to_ignore`. A proposal for the same rule replaces the older open one. A dictated rule becomes a `Lesson` agreed by the person (`by: "You"`), text up to 1,200 characters, line breaks kept as spaces; the old cut at 400 stays for lessons agents write.
- [ ] `reword` changes the text everywhere a copy is kept (lesson, `Rule.fix.text`, `ledger.checks[].text`, checks of tasks still in Planned), never in a task whose checks are locked. `given` is not emptied (running tasks were told): count from `reworded_ms`.
- [ ] `KEPT = 60` never drops a rule the person decided.
- [ ] `HealthAbout::LeftOut`: the same folder or pattern among `sheet.left` with reason Made or Generated in 3 different tasks or 5 hand-overs in 30 days; evidence = one line per task ("Left out `refused-order.png` and 1 more"); fix `Ignore`; when accepted the pattern goes to `Kept.ignore` and the record says it goes in with the next task; undone by the normal `undoChange` until the commit is made.
- [ ] `retro.rs`: `RetroTime.span`, `RetroModel.size` and `at_least_usd` (a sum with unknown parts), `late` with task and the task that fixed it, `looked_at`. The English strings stay for older pages.
- [ ] `learned.md` lists every rule with its name and text.
- [ ] The Lead hears of an answered proposal with its next turn (a line in what it is told, not a wake).

## Tests you write

- [ ] `health/tests.rs`: a record without any new field; a record with one broken rule opens; the person's rule survives 61 lessons.
- [ ] `rules`: proposal → accepted → in effect → reworded → undone; the count starts at zero; a locked task keeps its old check text.
- [ ] A second proposal for one rule replaces the first; `reopen` after accept and after refuse.
- [ ] LeftOut appears at the threshold, not under it, and is not offered twice.
- [ ] `for_role(Lead)` holds "Answer me in two sentences"-like rules.

Unit tests beside the code; scenario tests in the style of `engine/scenarios.rs`. Git tests in a temporary repository with their own `user.name`/`user.email`, no network.

## Contracts

Written once for Rust and TypeScript. `struct` and `enum` are declared by package 01 (C10: 12, C11: 13) with camelCase JSON; `add X` = new fields on an existing struct, each `#[serde(default)]`; `action` = variant of `FactoryAction`; `edit` = variant of `SetupEdit`; `command` = function in `ide-host::ops` with `host` and `window` first.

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

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/03-rules-engine.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/factory.md

##### 1.6 "Looking back" (end of Health)

| Element | Status | Difference |
|---|---|---|
| Fact "7 finished tasks, made today at 10:15" | partial | `Retro.done`, `Retro.toMs`; page `M/Retro.tsx` in the Plan tab |
| **Look Back Now**, tooltip "It is also made after every ten finished tasks and when the goal is met" | partial | `retroMake` (`M/Retro.tsx:215`). The tooltip is true: `look_back` in `E/engine/goal.rs`, constant `LOOK_BACK` |
| Notice "The Lead looked back at 7 finished tasks. It found nothing new to suggest." | missing | |
| Time rows: Building, Testing, Waiting for a Tester, Waiting for you, Building again | partial | `Retro.time[].what` are English host strings: "Building", "Testing", "Waiting to be tried out", "Fixing returns", "Waiting for you" (`E/retro.rs` make), and rows of zero are left out |
| Table Size, Model, Tasks, Sent back, Cost | partial | `RetroModel.work` is a string "Large tasks". `costUsd` is null as soon as ONE task is unknown, so "$19.05+" cannot be shown |
| "Found too late: slow photos on #40, fixed by CRT-741" | partial | `Retro.foundLate[]` is a ready English sentence |
| Not drawn: what came back, limits hit, access asked, costs per task, earlier retrospectives | app has more | `M/Retro.tsx` |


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

##### How a rule reaches an agent today
- `learn::give` when work begins: the lessons that apply (`relevant`), at most `TOLD` = 3 plus every agreed one. `prompts.rs:300` lists them for that task as "Earlier work here taught".
- `learned.md` is written for people (`E/files.rs:610`, `E/health.rs:1229`). Its own text says "Each agent is told what applies to its task when it starts."
- `learn.rs:37` holds a `TODO(human)` about how lessons are ranked. ROUND2 says to leave it.


#### 3. Backend needs

| The design shows | Sent today? | Who knows it |
|---|---|---|
| Short name of a rule | no; `title` is a sentence or the whole lesson | Nobody. The Lead must give one; old rules need a fallback |
| Group work / report / hands | no | `Fix::Access` could be "hands"; the rest nobody |
| The exact text of a rule | only for lessons (= title) | `Fix::{Check,Rule}.text`; `ledger.checks`; the `responsibility` line of a look-back proposal |
| Who decided and who suggested | partly (`by`: "You" for every Change) | `Rule` always comes from a suggestion; for a lesson `by` is who wrote it |
| "3 tasks have run under it" | only for lessons, as `since.of` | `Lesson.given`; for checks, tasks that carry the check id; for the rest, tasks started since |
| Earlier wordings, "You changed the wording just now", counts from zero | no | New data on lesson and rule. `Message.earlier` is the pattern in this code base |
| Change the wording directly | no command | `learn::keep` cannot do it: it finds a lesson by equal text and otherwise makes a new one |
| Proposals "new rule" and "new wording" with the person's message | no | New record, new Lead tool, new answers. Message ids exist |
| `healthWaiting` counts these proposals too | no | `E/engine/view.rs:386` counts `health::open` only |
| Numbers of rules in effect (tooltip of the section) | only through `health()` | `health::rules(state, now).len()` |
| The reason in "4 for a missed edge", "in a long test run", "5 for one thing" | counts only | `failures()`, `incidents().what`, `asked_person()` in `E/health.rs` |
| A message came from Health | no | `TalkAbout` has no place, and `label` is a TRANSLATED word: do not compare it |
| Look-back as numbers: size, model, cost "at least", what was found late | English strings, cost null | `models()`, `found_late()`, `cost_of().at_least` in `E/retro.rs` |
| Look-back proposals among the suggestions | separate type | `RetroProposal {id,title,why,from,approved,effect}` has no evidence, no `about`, no put off. `look_back` sends them to the LEAD, who may carry them out without the person |
| IDE and project apart | by place only | See below |
| Undo of Revoke | no | `revoke` ends the grant; nothing opens it again |
| Pull request of a version | not in `Version` | Card of `Version.task` (its pull request). Check restored and very old versions |
| "Brought: 2 changes" | done | `Source.changes` |
| Skill use in the last 7 days | done | `Skill.uses[].atMs` holds "the latest sessions": may be cut, so the number can be too low |

##### Can the host tell the IDE from the project?
`H/resources.rs` `owners()` gives every process to `Ide` or to a folder:

| Process | Today |
|---|---|
| OpenIDEA itself, its web views, the project's language servers | `ide` |
| An agent's session and everything it starts | its worktree (the Lead: `main`) |
| Builds, tests, runs | the folder they work in |
| Disk | `ide` = the factory's own data folder; a worktree = its folder |

So `place === "ide"` against the rest is ready, for processor, memory and disk. But the design counts AGENTS as IDE. The agents' process ids are known (`running.agent_pids()` → `roots`), so the agent process itself can be told apart from what it starts. Not certain from the ids alone: helpers an agent starts for itself (MCP servers, shells) look like the project's work. `UsagePart` would need the agents' share as its own numbers; the totals and `E/limits.rs` `refresh` (reserved memory uses `place != Worktree`) must not change with it.
Rounding: `cpuCores` and `memoryGb` are rounded per part, so IDE + project can miss the total by 0.1.

##### What must still load
- `Rule`, `Lesson`, `Retro`, `TalkAbout`, `Usage` are in the saved record. Every new field needs `#[serde(default)]`; `Lesson` and `RetroModel` have no struct-level default.
- `Rule.pattern` is required. A dictated rule has none: keep it as a `Lesson`, or make it optional. An older app cannot read a record without it.
- `answers` has a tolerant reader (`readable`), `rules` and `removed` do not: one unreadable rule and the record does not open.
- Tests to extend: `E/health/tests.rs:372` (record without health).


