# A quick task and the workflow of a project: the contract

What the coders build from. `SPEC.md` beside this file (on `design/design-view`, commit `e55aa94ef7`) has every text and
every state; this file says where each goes in the code. **A text comes from the spec, word for word.** Texts here that the
spec does not have are marked *(ours)*. `plain-board` (spec, section 2, without its last paragraph) is built elsewhere.

Short paths: **M** = `crates/ide-factory/src`, **E** = `M/engine`, **H** = `crates/ide-host/src/factory`,
**F** = `src/features/factory`.

**The count of a quick task** is fresh input plus output, over all its Builder sessions; reads from the cache are not in
it, and Usage shows both. While a turn runs it is an estimate, so a task can go a little past its cap.

## 1. The model

### 1.1 Fields

All in the base commit (section 7), all with `#[serde(default)]`: no new store format.

```rust
// M/model.rs (IPC)
struct WorkSteps { checks: bool, commits: bool, test: bool }   // Default: all true. Quick: all false
struct QuickCard {
    #[specta(type = Num)] tokens: f64,
    #[specta(type = Num)] cap: f64,          // the limit plus what "Go On" gave
    #[serde(default)] #[specta(type = Num)] worked_ms: f64,   // the Builder's turns over all rounds, until the card's `since_ms`.
                                             // The card's time: `workedMs`, and while it is being built plus `now - sinceMs`
    suite: Option<SuiteProgress>,            // while it is being kept
}
struct SuiteProgress { done: u32, total: Option<u32> }
struct Fault { file: Option<String>, line: Option<u32>, text: Option<String>, code: Option<String> }   // line: 0-based
enum TaskWay { Quick, WithChecks }

Delegation { …, #[serde(default)] steps: WorkSteps }
TaskCard   { …, #[serde(default)] quick: Option<QuickCard> }
NewTask    { …, #[serde(default)] way: Option<TaskWay> }        // None: as the project's workflow says
Limits     { …, #[serde(default = "quick_tokens")] #[specta(type = Num)] quick_tokens: f64 }   // 150_000.0
Decision   { …, #[serde(default)] fault: Option<Fault> }
Landing    { …, #[serde(default)] built: bool }                 // a build ran on the merged result and passed
```

```rust
// M/state.rs, on TaskRecord
#[serde(default)] pub steps: WorkSteps,                 // fixed when the task is made
#[serde(default, skip_serializing_if = "Option::is_none")] pub quick: Option<Quick>,

pub struct Quick {                                      // Default, camelCase, serde(default)
    pub tokens: f64,                                    // never goes down
    pub granted: f64,
    pub build_tries: u32,                               // failed builds in a row
    pub suite: Option<SuiteProgress>,
    pub dropped: Option<Dropped>,
}
pub struct Dropped {
    pub at_ms: f64,
    pub question: String,                               // asked again by Undo
    pub branch: Option<String>,
    pub tip: Option<String>,                            // the task's last commit; None until the host is done
    pub saved: Option<String>,                          // a commit on `tip` with what was in no commit
}
```

`quick` is `Some` exactly when all three `steps` are off. `steps` rules the way of the work; `quick` holds the numbers.
`Round.quick` exists and means something else: leave it.

`pub fn steps_for(state: &State, repository: Option<&str>, way: Option<TaskWay>) -> IdeResult<WorkSteps>` in `M/policy.rs`
is the one place that decides: a repository that lands by pull request (`review::goes_out`) is all on, and `Quick` is
refused there; else `way`; else `delegation.steps`. `WorkSteps::sound()`: `test` needs `checks`.

### 1.2 States: the ones there are

The card stays in the **Building** column until it is done: `view::waits_in` answers `Building` for a quick task in NeedsYou
**and** in Testing, and `columnOf` in `F/board/model.ts` follows `waitsIn` in both.

| The spec's state | `card.state`                 | Newest candidate | Waiting decision              |
| ---------------- | ---------------------------- | ---------------- | ----------------------------- |
| usual            | Building                     | none or Returned |                               |
| ready            | NeedsYou                     | Passed           | `result-{task}-{letter}`      |
| build-fails      | NeedsYou                     | as it was        | `quick-build-{task}-{n}`      |
| at-its-limit     | NeedsYou                     | as it was        | `quick-cap-{task}-{n}`        |
| keeping          | Testing, `Integrate` pending | Passed           |                               |
| suite-fails      | NeedsYou                     | Returned         | `quick-suite-{task}-{letter}` |
| kept             | Done                         | Integrated       |                               |
| dropped          | set aside, `dropped` is set  | as it was        |                               |
| tested-properly  | `quick` is `None`: see 2.6   |                  |                               |

The kind is `Result` for `result-…` and `Stuck` for the other three, which `decide::holds` knows. `Passed` on a quick task
means "built", never "tested". A dropped task is in neither `cards` nor `setAside`.

### 1.3 Restart and older records

All of it is in the record, so a restart changes nothing; a build that was cut off is no try. Records from before: a task
is full, `Limits` has 150,000, `Delegation.steps` is all on, so an existing factory stays With Checks. A **new** project
without pull requests starts with all three off (`setup.rs`, `default_delegation`). `M/files.rs` writes the new values to the
agreement only when they are not the default.

## 2. The engine

### 2.1 Making and starting

- `work::put_on_board`: `steps_for`, then `quick`. A task that asks for an answer (`findings`), has a parent, or comes with
  checks from a design is With Checks. In a Quick project a task with `checks` and no `way` is refused: "Tasks here are
  quick and have no checks. Say with_checks when the person can't judge it by looking." *(ours)*. `start::ask_for_checks` only
  when `steps.checks`. It goes to the end of Planned, in the order of the list.
- Setup's planned tasks (`start::activated`) and a card handed to the team (`handed::hand_over`) take the project's steps
  too. A quick one drops the checks that were drafted for it.
- `policy::check`: the Lead may not add checks to a quick task, nor assign or land it. It may order, edit the words of,
  and set aside one, as today.
- `work::waits`: "Its checks are not written yet." only when `steps.checks`. All other reasons stand, among them a task that
  changes the same files.
- `engine::starts_held(state)` stays for the column; new `starts_held_for(state, &TaskRecord)`: without `steps.checks` it
  leaves out *the Lead is not answering* and *the Lead has not read what you wrote*; without `steps.test`, *Testing is full*.
  Paused, three decisions, a Builder without a model and the limits still hold. `work::refill` asks per task and goes on
  to the next; `show_holds` uses the same.
- `goal::teams` leaves quick tasks out: one that lands does not make the Lead plan more.

### 2.2 Built

- `work::handover`, after `put_candidate`, when not `steps.test`: candidate `Passed`, no `@Tester` message, `conclude`.
- `goal::asks_first`: also true whenever `steps.test` is off, whatever `auto_land` says. **The person looking cannot be
  switched off there.**
- `decide::result`: for a quick task the spec's texts and answers, no proof. A task of a mixed workflow without a Tester
  keeps today's answers with the why "Nobody has tested it."
- `policy::holding_starts`: leave out all four questions of a quick task. A protected file still counts.
- `view::line`: the lines of the spec's table (section 4).

### 2.3 Keep

- `decide` → `work::keep` → `integrate`, as today: merged aside, the suite once, `main` moves.
- `work::landed`: the news to the Lead is `ForInformation` and wakes nobody.
- `work::rejected`, quick and no conflict: candidate `Returned`, not `send_back`, nothing to the Lead. Put the answered
  `result-…` back to `Withdrawn` with `answer: None`, or `decide::kept` lands the same candidate later without asking. Then ask
  `quick-suite-…` with the fault. A secret in the change goes the same way.
- A conflict: the merge question as for any task. `main` moved: merged again, as today.

### 2.4 The answers

New ids in `E/decide.rs`: `TEST = "test"`, `DROP = "drop"`, `GO_ON = "goOn"`. Drop is **not** `stop`: Escape answers `stop`
(`F/shared/decide.ts`), and Escape must never drop work.

| Question        | Ids, in this order (first is recommended) | New                                                        |
| --------------- | ----------------------------------------- | ---------------------------------------------------------- |
| `result-…`      | keep, changes, test, drop                 |                                                            |
| `quick-build-…` | retry, changes, drop                      | `retry`: `build_tries = 1`, so one more failure asks again |
| `quick-suite-…` | changes, test, drop                       | `changes` sends the failure along with the words           |
| `quick-cap-…`   | goOn, test, drop                          | `goOn`: `granted += limits.quick_tokens`; from the use when that is past it already |

`changes` is `work::next_round` (the same Builder, or a free one when it is gone) and sets `build_tries = 0`.

### 2.5 `E/quick.rs` (new)

```rust
/// The tokens so far. Asks at the cap. Called by the host with every look and at each end of a turn.
pub fn used(c: &mut Change<'_>, task: u32, tokens: f64);
/// A build that failed at the hand-over. `true`: the person is asked now.
pub fn build_failed(c: &mut Change<'_>, task: u32, fault: Fault, proof: Proof) -> IdeResult<bool>;
pub fn build_passed(c: &mut Change<'_>, task: u32);
pub fn suite_at(c: &mut Change<'_>, task: u32, progress: Option<SuiteProgress>);
/// The cleanup took what a Drop had kept.
pub fn forgotten(c: &mut Change<'_>, tasks: &[u32]);
pub(super) fn test_properly(c: &mut Change<'_>, task: u32) -> IdeResult<()>;
pub(super) fn drop_task(c: &mut Change<'_>, task: u32, question: &str) -> IdeResult<()>;
pub(super) fn dropped(c: &mut Change<'_>, task: u32, tip: Option<String>, saved: Option<String>) -> IdeResult<()>;
pub(super) fn not_dropped(c: &mut Change<'_>, task: u32, why: &str);
pub(super) fn bring_back(c: &mut Change<'_>, task: u32) -> IdeResult<()>;   // Undo
```

- `used`: Building and at `limits.quick_tokens + granted`: `EndTurn`, `wait_for_person`, ask. Ready or being kept: ask nothing.
  Touch the card only when the number moved by 1,000 or more. A changed limit applies to a running task at the next look.
- `build_failed`: the first answers `false` and the Builder reads the error in the same turn; the second ends the turn and asks.

### 2.6 Test It Properly

`test_properly`: `quick = None`, `steps` all on, `checks_locked = false`; branch, folder, commits and messages stay. The
question is withdrawn, the Lead is asked for checks, and the task is held (`Blocked`) until they are there:

- Candidate `Passed` (it is built): candidate `Testing`, state **Testing**, line "Writing its checks from what is built".
- No candidate, or `Returned` (half done, or the suite failed): state **Building**. The Builder then goes on in the same folder.

`start::ask_for_checks` takes tasks with this hold besides Planned ones; its text is then "The person wants #{id} “{title}”
tested properly. Read what is on its branch and write its checks." *(ours)*, with the `person_chooses` sentence as today.
`work::checks_changed`: the first checks lift the hold and lock them; in Testing they go on the candidate and to
"@Tester"; in Building `continue_returned` finds the task by itself. No undo.

### 2.7 Drop and Undo

- `drop_task`: withdraw the question, `stop_merge`, `release`, take it off the board, set `dropped`, effect `DropWork`.
- The outcome `WorkDropped` → `dropped`: store `tip` and `saved`, and only now record the change with `decide::did_by`, "Dropped
  #{id} “{title}”", `Undo::Dropped { task }`. So the notice never says that a folder is gone while it is there.
- `DropWork` failed → `not_dropped`: back on the board with its question, nothing changed, and a `Notify` with "{title} is not
  dropped." *(ours)* and why.
- Undo → `bring_back` → effect `BringWorkBack`, answered by the existing outcome `Workspace`: back on the board, `ask_again`.
  Failed → `Notify` "{title} could not be brought back." and why; it stays dropped and can be tried again.
- `forgotten`: `tip = None`, and the change is no longer `undoable`.

```rust
EffectKind::DropWork, EffectKind::BringWorkBack
EffectOutcome::WorkDropped { tip: Option<String>, saved: Option<String> }
Undo::Dropped { task: u32 }
```

### 2.8 Limits and the workflow

- `M/limits.rs` goes through the fields one by one: add `quick_tokens` to `check` (whole, 10,000 or more), `beyond`,
  `difference`, `put_back`, `within`. The Lead can lower it, never raise it.
- `SetDelegation`, here and in setup: refuse steps that are not `sound()`, and steps with Quick where it lands by pull request.
  A change applies to tasks made after it.

## 3. The host

- **Prompts** (`H/prompts.rs`). `QUICK_BUILDER`, used by `role`, `rules`, `work` and `task` when the seat's task is quick: build
  what the line asks and nothing beside it; keep to the project's rules and style; take the simplest reading and name it
  in the note instead of asking; add a test only where the project tests that kind of thing; hand over with `board_built`
  and a note of one sentence. No word of checks, Tester, Committer or Lead. `LEAD` gains, when the project is Quick: "Tasks here
  are quick: one Builder, no checks, and the person looks at the result. Write none for them and don't follow them up. Say
  with_checks for a change the person can't judge by looking."
- **The Lead's tool** (`H/tools.rs`, `board_propose`): `with_checks: Option<bool>`, `true` → `way: Some(WithChecks)`; `checks`
  becomes optional. Its description says the same in one line.
- **Build at the hand-over** (`board_built`): for a quick task after `may_hand_over` and before `committer::hand_over`, the build
  command of the agreement (`files::commands(root).build`) runs once in the task's folder, in a place of `H/gate.rs`, confined and
  timed as in a landing. **Without an agreed build command the step is skipped**, and so it is when the command can't run on this
  computer (`checks::could_not_run`). A failure is the tool's error, with the last 40 lines.
- **Commit** (`H/committer.rs`): without `steps.commits`, `group` asks nobody: all changes since the task's base are one commit,
  titled as the task. After Ask for Changes it is made again from the base, so it is still one. Secrets, files left out, hooks
  and the question about held files stay as they are.
- **Tokens** (`H/usage.rs`): after `usage::note`, `quick::used` with fresh plus output of the settled turns, plus for a running turn
  the growth of `stats.turn.context_used` since it began (from 0 in a new session). A look comes every 5 to 30 s.
- **Suite progress** (`H/checks.rs`, `H/landing.rs`): `checks::run` gets `watch: Option<&(dyn Fn(&str) + Sync)>`, called with the
  output so far at most every 2 s; `landing` counts with `checks::counts` and the lines that say a test passed, and records
  `quick::suite_at`. `total` is that of the last suite known for the branch. A runner that says nothing until it ends gives
  no number: the texts then stop before the colon *(ours)*.
- **Landing**: `Landing.built` is set. Without tests it is built once; with neither command it merges. Both work today.
- **`H/quick.rs`** (new), called by `tools.rs` and `runner.rs`:

  ```rust
  pub(super) enum Built { Yes, Skipped, No { asked: bool, said: String } }
  pub(super) async fn build(running: &Arc<Running>, task: u32, cancel: &CancellationToken) -> IdeResult<Built>;
  pub(super) fn fault(output: &str, root: &Path) -> Fault;     // also for a failed suite
  pub(super) fn drop_work(places: &Places, task: &TaskRecord) -> Result<(Option<String>, Option<String>), Stopped>;
  pub(super) fn bring_back(places: &Places, task: &TaskRecord) -> Result<Workspace, Stopped>;
  ```

  `drop_work`: save what is in no commit (not the ignored files) as a commit, with an index of its own; point
  `names::dropped_ref` (`…/task-{id}/dropped`) at it, or at the tip; read the ref back; only then remove the folder and the
  branch. A failure before that changes nothing. Only a branch the factory made (`workspace::is_made`) and a folder below its
  worktrees are ever removed. Every step can be repeated after a cut-off.
  `bring_back`: branch at `tip`, folder with `workspace::of_task`, the files of `saved` put back uncommitted, then the ref goes.
  Ignored files (packages, build output) do not come back.
- **Cleanup** (`H/resources.rs`, `clean_up`): the `dropped` ref and candidate refs of dropped tasks go, then `quick::forgotten`.
- **Setup's talk** (`H/discovery/talk.rs`, `summary`): the two sentences of the spec's section 7.

## 4. IPC

**No new command.** `factory_act`, `factory_snapshot`, `factory_task` and `factory_setup_edit` keep their signatures; the types of
1.1 change. Answers go through `Decide { decision, revision, option, note }`, Undo through `UndoChange { change }`, the cap through
`SetLimits`, the workflow through `SetDelegation` and `SetupEdit::SetDelegation`. `src/bindings.ts` is generated in the base
commit with `pnpm gen:bindings`, never edited.

## 5. The UI

`src/ui/` primitives, CSS Modules, tokens, icons of `src/ui/icons.tsx`. Card and row actions are icon buttons with `aria-label` and
tooltip. Every string in both `en.json` and `zh.json`; the host's in `F/shared/hostSentences.ts`. Islands Dark first.

- **New Task** (`F/board/NewTask.tsx`; spec 3). Short form when `isQuick(delegation)` and work is merged here: `way: "quick"`, `goal`
  the whole text when the title was cut (at a word, 80 characters *(ours)*). "With Checks…" → `way: "withChecks"`. Elsewhere
  the long form at once, `way: null`. Focus goes to the new card.
- **Card** (`F/board/Card.tsx`; spec 4). Foot "Quick", time, tokens with `short` of `F/task/usage.ts`; no ring, no size. The
  icon button `run`, and the menu's answers (`menu.ts`).
- **Hand to Team** in a Quick project has the tooltip "One Builder builds it. You see it before it lands." *(ours)*.
- **Questions** (`F/board/Dock.tsx`; spec 4 and 5). "See It Running" above the answers, not while the result view shows it.
  `decision.fault`: the link opens the file of the task's folder at the line; in the result view the line itself, coloured,
  never wrapped. "Say what should change." is already the placeholder. A `drop` answer is never the answer to Escape.
- **The result** (`F/board/BrowserView.tsx`, `browserRun.ts`, `quickRun.ts` new; spec 5). `seeRunning(task)`: Browser, or the tab of
  the kind (`openPlace`), or the Changes view, whose button is "See the Changes" (`diff`). The bar's new `branch` menu; no
  "Tried here"; the live line while it is kept. What this window started for the task is stopped before Drop is sent.
- **Notices** (`F/board/quickNotices.ts` new, called by `notify.ts`; spec 5): kept, dropped and, in a narrow window, ready; each
  once. Undo and ⌘Z send `undoChange`; the notice goes when the change is no longer `undoable`. Restore opens the dialog of
  `F/manage/Versions.tsx`.
- **The page of a quick task** (`F/task/`; spec 2, last paragraph): no Acceptance criteria, no Checks view, no rows "Checks" and
  "Flows".
- **One model of the workflow**, `F/shared/workflow.ts` (new, in the base with its tests, so that lots 3 and 4 share it):

  ```ts
  export type StepId = "ask" | "checks" | "build" | "commits" | "test" | "look" | "suite" | "lands";
  export interface WorkflowStep { id: StepId; name: string; note: string; on: boolean; tick: boolean; fixed: string | null }
  export interface WorkflowFacts { delegation: Delegation; tests: string | null; jira: boolean; canOpenPullRequests: boolean }
  export const isQuick: (delegation: Delegation) => boolean;                  // all three off, and merged here
  export function chosenOf(delegation: Delegation): TaskWay | null;           // null: "Your own steps"
  export function stepsOf(facts: WorkflowFacts): WorkflowStep[];
  export function workflowSaid(facts: WorkflowFacts): { value: string; rest: string };
  export function agentsOf(delegation: Delegation): number;
  export function withWay(delegation: Delegation, way: TaskWay): Delegation;
  export function withStep(delegation: Delegation, step: StepId, on: boolean): Delegation;   // the ties of spec 7; "look" is !autoLand
  export function withLanding(delegation: Delegation, to: LandingMode): Delegation;
  ```

- **Setup head** (`F/setup/page/`; spec 7). The fact `finish` becomes `workflow`; its dialog is `WorkflowDialog.tsx` (new), a `Popup` with
  a `ChoiceGroup`, `Checkbox`es and a `Select`. Another branch brings a "Branch" fact and `SetBranch` into `Facts.tsx` and
  `factList.ts`: it owns those lines, and the two facts stand side by side. `finishOf` and `branchesSaid` stay for `SetupHead.tsx`
  and `FactPopover.tsx`.
- **Team page** (`F/manage/TeamPage.tsx`; spec 7): `WorkflowPart.tsx` (new) in place of `FinishedFact`, saved with the page through
  `teamDraft.ts`. The test command is `terms.tests`. `EditDialog.tsx` and `Delegation.tsx` use the same words.
- **Limits** (`F/manage/`; spec 7): the row, its field, and the head's line in `Usage.tsx`: "New starts wait at a limit. Nothing that
  runs is stopped, but a quick task asks at its own."
- **Sample client**: `F/sample/scenes/quick.ts` has a scene for each state of `plain-quick` and `plain-quick-new/start`,
  `scenes/workflow.ts` for each of `plain-workflow` and `plain-quick/limit`. `F/sample/client.ts` answers `addTask`, the four
  questions and Undo, so that all of it can be pressed through in a plain browser.

## 6. Tests

Made-up names only: Noor Bakr, Ida Holm, Acme, Orders, `ORD-123`. The spec's section 9 is the list to prove.

- **Engine** (`E/tests/quick.rs`): starts without checks with the Lead away or unread and Testing full; held when paused, by three
  other decisions, by a task that changes the same files. The project's steps for tasks of the person, the Lead, setup and
  Hand to Team; `way` over them; refused by pull request. Asks with `auto_land` on. A failed suite lands nothing, and nothing
  lands later without a new Keep. Cap: asked once, Go On, a lower count. Build: first, second, after Try Again. Test It Properly
  from each question: one message to the Lead, no Tester before checks. Drop done and failed, Undo done, failed and
  after a cleanup. Each mix of steps. Old records unchanged. `scenarios.rs` knows the effects.
- **Host** (`H/quick.rs`, `tests/integration/factory.rs`): one commit, also after changes, and no model asked. Build passes, fails,
  missing, can't run, cancelled. Drop and Undo on a real repository with committed, uncommitted, untracked and ignored
  files; a branch of the person's stays; cut off and repeated. The estimate. `fault` for the outputs of `checks::failing`. The quick
  prompt has none of the four words.
- **Board and result** (vitest; `e2e/factory-quick.spec.ts`): both forms, each card state, each question and its focus, Escape,
  notices once each, a project without a page, the quick task's page. Browser: make, see, change, keep; drop and undo; narrow.
- **Workflow** (vitest; `e2e/factory-workflow.spec.ts`): every row of the spec's tables in `workflow.test.ts`. Browser: by keyboard in
  the setup head; Team page read, edit, save, cancel; the cap in the limits.

After the last merge: `pnpm design:capture`, and commit what it changed.

## 7. The split

**Base first, by the engine's coder, on `feature/quick-task`.** Types, effects, outcomes and `Undo` of this file; `steps_for`; the
signatures of 2.5 and of `H/quick.rs` with bodies that do nothing yet; every struct literal that needs a field;
`F/shared/workflow.ts` with its test; empty `scenes/quick.ts` and `scenes/workflow.ts`, registered in `F/sample/scene.ts`;
`src/bindings.ts`. No behaviour changes. **The four lots start from its commit.** What it touched only for literals is free again.

| Lot | Owns |
| --- | --- |
| **1 Engine** | `M/`: `model.rs`, `state.rs`, `engine.rs`, `policy.rs`, `limits.rs`, `files.rs`, `setup.rs`, `setup/tests.rs`. `E/`: `quick.rs` (new), `work.rs`, `decide.rs`, `goal.rs`, `start.rs`, `handed.rs`, `view.rs`, `scenarios.rs`, `tests.rs`, `tests/quick.rs` (new) |
| **2 Host** | `H/`: `quick.rs` (new), `tools.rs`, `prompts.rs`, `committer.rs`, `committer/tests.rs`, `usage.rs`, `runner.rs`, `names.rs`, `resources.rs`, `checks.rs`, `landing.rs`, `discovery/talk.rs`; `crates/ide-host/tests/integration/factory.rs` |
| **3 Board and result** | `F/board/`: `NewTask.tsx`, `Card.tsx`, `card.module.css`, `Dock.tsx`, `dock.module.css`, `Board.tsx`, `board.module.css`, `BrowserView.tsx`, `BrowserView.module.css`, `browserRun.ts`, `browserModel.ts`, `model.ts`, `menu.ts`, `notify.ts`, `quickRun.ts` (new), `quickNotices.ts` (new). `F/task/`: `Overview.tsx`, `TaskHeader.tsx`, `Details.tsx`, `activate.ts`. `F/shared/`: `decide.ts`, `hostSentences.ts`, `hostWords.ts`. `F/sample/`: `client.ts`, `scenes/quick.ts`. Their tests; `e2e/factory-quick.spec.ts` (new) |
| **4 Workflow and Team page** | `F/shared/workflow.ts` after the base. `F/setup/`: `store.ts`, `page/factList.ts`, `page/Facts.tsx`, `page/WorkflowDialog.tsx` (new), `page/SetupHead.tsx`, `page/page.module.css`, `plan/FactPopover.tsx`. `F/manage/`: `TeamPage.tsx`, `TeamPage.module.css`, `WorkflowPart.tsx` (new), `EditDialog.tsx`, `Delegation.tsx`, `teamDraft.ts`, `teamFields.tsx`, `merge.ts`, `Usage.tsx`, `limits.ts`, `limitRows.ts`, `changeLimits.ts`, `LimitsTable.tsx`, `LimitsPopup.tsx`. `F/sample/`: `setupPlan.ts`, `limits.ts`, `scenes/workflow.ts`. Their tests; `e2e/factory-workflow.spec.ts` (new) |

Lots 3 and 4 share the two text catalogs and nothing else. Generated: `src/bindings.ts`, `.openidea/design/built/`. `F/task/Details.tsx`
is also changed by the branch of `plain-board`: merge that one before lot 3. What a lot calls in another is all in the base:
2.5 (host → engine), `workflow.ts` (3 → 4). Merge order: base, engine, host, board, workflow. Who needs a file of another
lot asks the Lead.

## 8. Open, for the Lead

1. **The tooltip of "Quick" and the cap's question** have neither "about" nor the line that reads from the cache are not counted, which
   was ruled. This file follows the spec. Recommended: add both to the spec; it is one text each.
2. **Hand to Team in a Quick project.** The spec does not say. Written here: it follows the workflow, like the plan's tasks,
   with a tooltip of ours. Recommended: yes.
3. **"211 of 312".** Only runners that print while they run give a number. Recommended: accept that the others show none.
4. **Other texts that say "Nothing that runs is stopped"**: the notice after changing the limits and the help of the limits.
   The spec rewords only the head. Recommended: end the notice at "The limits are changed." and reword the help likewise.
