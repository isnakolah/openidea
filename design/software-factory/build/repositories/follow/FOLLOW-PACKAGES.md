# Packages: Follow

Six packages, `FA` to `FF`, beside waves 2 and 3 of `../PACKAGES.md`. Nothing of Follow is needed by the packages with a number, so Follow never holds them up. Contracts S1 to S11 are in `FOLLOW-CONTRACTS.md`; paths `F/`, `H/`, `U/` as there. Sizes: S under 600 changed lines, M to 1,500, L to 3,000, tests included.

| Package | What | Size | Beside |
|---|---|---|---|
| **FA** | Secrets are hidden: the one masker, and members' conversations | M | wave 2 |
| **FB** | The step log, its commands and its stream | L | wave 2 |
| **FC** | What the window knows: client, store, pace, rows, sentences, sample | M | wave 2 |
| **FD** | The Follow tab | L | wave 3 |
| **FE** | The line, the look, the key, the place | M | wave 3 |
| **FF** | One way in: entry points, "Watching", removals, docs | M | wave 3 |

Beside wave 4 nothing is written. Wave 4 owners get rules to keep (last section).

**If this has to be cut:** FA alone is worth shipping. FA + FB without a page change nothing people see except better words on cards. FF must not ship without FD and FE: it removes the Live views.

**Every coder reads**: `../CODERS.md`, "Rules for every package" in `../CONTRACTS.md`, all of `FOLLOW-CONTRACTS.md`, the design report, its own section here, `FOLLOW-RISKS.md`. Report to `repositories/reports/<FA…FF>.md`, texts to `scratch/impl4/text/<FA…FF>.*.json`. Nothing is run.

**Who owns what, against the other packages of the wave** (checked file by file against `PACKAGES.md`):

| Beside wave 2 | Owned by a numbered package there, so not touched | Free there, taken by Follow |
|---|---|---|
| FA | `H/tools.rs`, `H/runner.rs` (2B) | `F/secrets.rs`, `F/secrets/tests.rs`, `crates/ide-agent/src/{lib,factory,tests}.rs` |
| FB | `H/{runner,mod,tools,prompts}.rs`, `ops/factory.rs` (2B) | `ops/mod.rs`, `H/{committer,checks,resources,undo_start}.rs` |
| FC | `U/client.ts`, `U/sample/client.ts` (2D), `U/shared/hostSentences.ts` (2E) | only new files |

| Beside wave 3 | Not touched | Free there, taken by Follow |
|---|---|---|
| FD | – | only new files |
| FE | – | `src/ui/icons.tsx`, `U/place/workPlaces.ts`, `src/workbench/contributions/stage.ts`, `src/workbench/toolwindows/ToolWindows.tsx`, `src/features/agents/{lead.ts,follow/*}` |
| FF | `U/board/{Status,Resume}.tsx`, `U/manage/*`, `U/client.ts`, `U/sample/client.ts`, `U/shared/hostSentences.ts`, `U/task/historyLines.ts` (3F) | the files listed in its section |

`crates/ide-agent/src/lib.rs` was 1D's: FA begins after 1D is written. `H/{committer,checks,undo_start}.rs` were 1G's and `H/resources.rs` 1B's: FB begins after both. `U/place/workPlaces.ts`, `U/board/Card.tsx`, `U/board/menu.ts`, `U/task/Details.tsx`, `U/task/OverviewText.tsx`, `U/board/Team.tsx` and `src/ui/icons.tsx` change in wave 2 (2C, 2D, 2E, 2G): FE and FF begin after wave 2 is written.

---

# Beside wave 2

### FA. Secrets are hidden — M
- **Goal**: build item 4. What an agent prints is never shown or kept with a secret in it, in Follow, in the conversation, on cards.
- **Boards**: the hidden line of **FollowRun**.
- **Owns**: `F/secrets.rs`, `F/secrets/tests.rs`, `crates/ide-agent/src/factory.rs`, and in `crates/ide-agent/src/lib.rs` only `Task::flush` (l. 8997), `AgentManager::entries` (l. 2847) and one helper `hidden(entry, hide) -> AgentEntry` next to `entry_event`; its tests in `crates/ide-agent/src/tests.rs`.
- **Not**: `F/setup/evidence.rs` (`scrub` stays as it is), any file in `H/`.
- **Contracts**: S4: defines `Hidden`, `Masked`, `mask_output`, `mask_diff_hiding`, `FactorySeats::hide`.
- **How**: `find()` gets the new kinds; `mask` and `mask_diff` keep their signatures, and the Committer's results for today's tests must not change. New kinds that would make the Committer keep back files it lets through today (user and password in an address in a doc, a `Bearer` example) are only used by `mask_output` and `mask_diff_hiding`: say in the report which.
- In `lib.rs` only a session with `task.factory` is masked: `Agent.text`, `Thought.text`, `Tool.{title, output, command, raw_command, description, diffs}`, `Plan`, `User.text`. The manager keeps the raw entry; the agent gets the raw text. Mask outside the lock on the state: clone the entry, release, mask, then `entry_event`.
- **Tests**: a table of planted secrets (made up, in two pieces, as `F/secrets/tests.rs` does) in plain output, JSON, YAML, `env` output, a header, an address, a diff, with terminal codes in the middle; a value of `.env.test` printed without its name; `mask(mask(x)) == mask(x)`; the number of lines stays; ordinary output of a build, a Git log, UUIDs, hashes of lock files and Base64 pictures: what is hidden wrongly is counted and at most what today's `mask` hides; 64 KiB under 20 ms in a release build (as an ignored test with the figure). ide-agent: a secret that comes in two chunks is never in any event, the UI's copy put together from the events is the masked text, a session without a factory is byte for byte as before, `entries()` after a restart is masked.

### FB. The step log — L
- **Goal**: build items 2, 3, 5, 6, 12, 14 on the host.
- **Owns**: new `H/steps.rs`, `H/steps/{model,words,join,store,watch,tests}.rs`, new `crates/ide-host/src/ops/factory_steps.rs`, `crates/ide-host/src/ops/mod.rs` (its two lines), `H/checks.rs`, `H/committer.rs`, `H/resources.rs` (`clean_up`), `H/undo_start.rs` (`clear_data`).
- **Not**: `runner.rs`, `mod.rs`, `tools.rs`: hooks below.
- **Contracts**: S1, S2, S3, S7 (host half); uses S4.
- **How**:
  ```rust
  // H/steps.rs
  pub struct Steps { /* per task: log, joining, the raw end of what runs; followers */ }
  impl Steps {
      pub(super) fn open(runtime: &tokio::runtime::Handle, places: &Places) -> Self;
      /// Listens to the members' sessions under a name of its own (`subscribe_as`), beside the runner.
      pub(super) fn attach(&self, running: &Arc<Running>, agents: &Arc<AgentManager>);
      pub(super) fn detach(&self, agents: &AgentManager);
      /// Around a board tool. `ended` writes the step; dropped without it, the step was stopped.
      pub(super) fn called(&self, session: &str, seat: &AgentTaskFactory, name: &str, args: &Value) -> Called;
      pub(super) fn checked(&self, task: u32, runs: &[checks::Run]);
      pub(super) fn sorted(&self, task: u32, sheet: &CommitSheet);
      pub(super) fn hide(&self, seat: &AgentTaskFactory, text: &str) -> Option<String>;
  }
  pub(super) fn forget(data: &Path, task: u32) -> IdeResult<()>;
  // H/steps/words.rs
  /// "Edits OrderService.cs": what a card says of a member. `None`: nothing worth saying, what stood there stays.
  pub(super) fn activity(entry: &AgentEntry) -> Option<String>;
  ```
  - Its own subscription means the runner's loop is not slowed and not changed. The sink only sends into an unbounded channel; one worker per factory reads it, writes files in `blocking`, and never holds a lock while it writes.
  - Member, role and task of a session: `AgentTask.factory` from `AgentEvent::Task`, else `agents.task_snapshot(id)`. Entries of subagents are no steps.
  - `Entry` of a tool begins or changes a step, `ToolOutput` grows its raw end, `Agent` text before a tool is its `say`, `Plan` gives `next`. `started_ms` and `ended_ms` of the tool are used when it has them.
  - Repository of a step: the task's (`TaskRecord.card.repository`), place: the session's `cwd`.
  - `sorted` is called in `committer.rs` right after each of the two `record::sorted(c, task, sheet)` (l. 472 and 524) and after `recommit`: member "Committer", kind `Commits`.
  - `Ran::log` and `Ran::tail` in `checks.rs` give masked text: they are kept as proof and shown.
  - `Hidden::of_folder` is read once per session and again when a secret file is among the changed files.
- **Tests** (Rust, temporary folders): the table of `words.rs`, and that no text of a step contains `board_`, `mcp__` or `_` between two lowercase words of a tool name; joining (45 s, another step between, two files, two members); a log cut off in the middle of a line; a restart with a running step; hand-over Builder → Committer → Tester → Builder in one list with rising ids; every limit of S2; `forget` only for `Reclaimed`, never for a task that could not be looked at, never through a link; `steps` gone after an undone start; a task in `payments`: files in home's private folder, `repository` and `place` right; **a planted secret in each field of each kind is in no file under `steps/` and in no event**; a follower that does not read gets the newest state and no queue; cancel ends the command and frees the follower; `Everyone` with 6 members sends at most once a second; a second process reads what the first wrote.
- **Reports**: the exact hook text for 2B as it finally is.

### FC. What the window knows — M
- **Goal**: build items 11, 12, 16 and the frontend half of 6.
- **Owns**: new `U/follow/{types,client,store,model,pace,rows,sentences,hostDoing,kind}.ts` with their tests, new `U/sample/follow.ts`.
- **Contracts**: S5, S7 (window half), S11 (the story).
- **How**: `types.ts` has the types of S1 and S3 as printed until the bindings are generated; the integrator swaps it. `client.ts` calls the four commands (`call`, `Channel` as `src/features/docker` does it) and in a plain browser answers from `U/sample/follow.ts`; it does not touch `U/client.ts`. After a dropped connection `factory_follow` is called again and the first `Steps` replaces what is known. The body of a step is asked for once, and again when the step ended after that.
- Rows for members without any step (just seated) show `Member.activity` through `worded`.
- "Waits": text from `WaitingStart.text`/`TaskHold.text` through `worded`; "Go On Now" only with an `id` (`startNow` in `U/manage/changeLimits.ts`). No minutes are made up: see "Cannot be built as drawn".
- **Tests** (vitest): `standingOf` as a table over S5; `followRows` order and numbers, a held member, a parent without a row, a Jira ticket without one; pace: 5 steps in 1 s show the newest after 1.8 s, nothing while hidden; hold, catch up, turn at both ends; `seen` over a reload; hand-over keeps the target; done, look, gone; another project clears all; a gap in the stream; 21st body drops the first; both tenses of every verb, with a Jira key; `awayRows`; **the import test** of S5; `en` and `zh` have each new key.

---

# Beside wave 3

### FD. The Follow tab — L
- **Goal**: build items 7, 10, 11, 13, 15. Boards **FollowTeam, FollowEdit, FollowEditLight, FollowRun, FollowTests, FollowBehind, FollowCommitter, FollowTester, FollowReviewer, FollowAsks, FollowHeld, FollowAway, FollowWaits, FollowFailed, FollowNobody, FollowNarrow**.
- **Owns**: new `U/follow/{FollowTab,Who,Everyone,Task,Stage,Rail,Foot,Note,Away,Say,Nobody}.tsx`, `U/follow/bodies/{Read,Lines,Run,Tests,Build,Page,Commits,Plan}.tsx`, `U/follow/follow.module.css`, `U/follow/stepIn.ts` (the actions), tests; new `U/sample/scenes/follow.ts`; new `e2e/factory-follow.spec.ts`.
- **Contracts**: S5, S6, S11; defines `Stage`, `FollowTab`.
- **Existing parts to use**: `RoleFace`, `TaskStatus`, `StatusMark`, `TaskRef`, `DecisionLine` (undo), `WriteBox` for the message box, `PatchView`/`CodeLines` for diffs, `U/shared/decide.ts` for answers, `giveToAnother` and `setAside` in `U/task/doing.ts`, `editThere` in `U/task/open.ts`, `Button`, `IconButton`, `Menu`, `tooltipAttrs`, `MotionGroup` from `src/ui`.
- **What each control does** (`stepIn.ts`):

  | Control | Does |
  |---|---|
  | Stop at Its Next Step / Hand It Back | `holdMember`, hold true / false. Not for the Lead or the Committer |
  | Write to the Builder | `post` in the task with the member's mention; "Read" when its delivery is `pickedUp` or later. For the Committer `askInTask` with "The Lead passes it on"; for the Lead `writeToLead` |
  | Answers | `decide` with the decision's revision |
  | Go On Now, Limits | `startNow`; the existing limits popover's action |
  | Go On With …, Choose… | `setModel`, the choices from `ModelTrouble.instead` and `factory_models` |
  | Undo This Decision | `undoChange` for a `LeadChange` that is `undoable`; for the Committer's sheet `commitUndo` with `sheet.undo` |
  | Take Over the Run | action `run.takeOverAt`; the icon is there only while it is enabled |
  | Take Over the Page | `holdMember`, then `factory.browser.open { task }` |
  | Show Changes So Far | `factory.task.changes { task }` |
  | Open … | `openProjectFile` in the task's folder, `factory.browser.open`, `factory.task.changes`, the checks view, the Build window's action |

- Decision lines and own messages in the list of steps come from `TaskDetail.changes`, `sheet` and `messages`, placed by their time. They are not steps and are not counted in "Step n of m".
- "212 earlier lines" shows what is kept above, in place; with an IDE run behind it a second press opens the console. A dropped body: "Its content was not kept." Hidden: lock icon, "Hidden: it looks like a key".
- Output is `white-space: pre` in a scrolling box of its own; the list of steps is virtual above 200 rows, as the task's Activity does it.
- **Tests**: vitest: each body; each note; which controls are there per role and standing; keys, and none of them while writing; no focus moves when a step comes (type in the box, push 3 steps, caret stays); the steps list with 2,000 rows. Browser (`e2e/factory-follow.spec.ts`): Everyone → row → scroll up holds and counts → End; step by keys; write, see "Read"; stop and hand back; answer in place; go on with another model; undo a decision; 900 px with the list behind its icon; Esc goes back to the tab before; both themes at 1440 and 900 px without sideways overflow; reduced motion.

### FE. The line, the look, the key, the place — M
- **Goal**: build items 7 (line, look), 8, 16. Boards **FollowBeside, FollowModel**.
- **Owns**: new `U/follow/{FollowLine,Look}.tsx` with CSS, `U/follow/activate.ts`, tests; `src/ui/icons.tsx` (icon `follow`), new `src/workbench/contributions/follow.ts` and its line in `src/workbench/contributions.ts`, `src/workbench/contributions/stage.ts`, `src/workbench/toolwindows/ToolWindows.tsx` (l. 1568 and 1615 only), `src/features/agents/lead.ts`, `src/features/agents/follow/index.ts` and their tests; `U/place/workPlaces.ts` and test; new `U/sample/scenes/followBeside.ts`; new `e2e/factory-follow-line.spec.ts`.
- **Not**: `src/platform/keymaps/*`: no key changes.
- **Contracts**: S6.
- **Tests**: `follow.test.ts` and `pause.test.ts` of the keymaps pass unchanged; the four actions with and without a follower; the chat's own follow as before when no factory is open; `placeOfInput`: task, Everyone, Lead, a task in `payments`, a task without a folder; opening the tab and leaving it gives back the place of the tab before, and Run and Git act on that one. Browser: follow from a card, type in a file while 5 steps come: caret, scroll, tab, tool windows and title bar are the same before and after; the line counts; Take a Look and close it; ⌃⌥F there and back; Stop Following with Undo; reload: the line is back as Behind and no tab opened; two pages of one project follow different tasks.

### FF. One way in — M
- **Goal**: build items 1, 9; S8, S9. Board **FollowStart**.
- **Owns**: `U/index.ts` (the call of `activateFollow`), `U/board/{Card.tsx,menu.ts,Team.tsx,Lead.tsx,WorkBar.tsx,activate.ts,notify.ts}`, `U/place/{AllLive.tsx,views.ts,source.tsx,place.module.css}`, `U/task/{TaskPage,TaskHeader,Details,Activity,OverviewText,HistoryRow}.tsx`, `U/task/{menu,places,open,ticket}.ts`, the tests of all of these, `src/features/run/{owner.ts,index.ts,PlacedRuns.tsx}` and tests, `U/sample/scenes/{task,coin}.ts`, new `U/sample/scenes/followStart.ts`, new `e2e/factory-follow-start.spec.ts`, `e2e/{agentsPlace,factory-ticket,factory-overview}.spec.ts`, `docs/{en,zh}/guide/software-factory/board.mdx`.
- **Not**: `U/board/Status.tsx` (hook to 3F), `e2e/factory.spec.ts` (lines for the integrator).
- **Entry points**: icon `follow` on a card under the mouse and with the keyboard's focus, "Follow" in the card's menu and in the task's menu; the task's head (in More when it is narrow); beside "Builder is writing"; a face in the team strip (`Team.tsx`: the row's icon; the row still opens the member); a hand-over in Activity → `{ task, atMs }`; a task the Lead names; a member's run in the run list; in a notice about work in progress the action "Follow". Each calls `factory.follow.open`, is there only when `isFollowable`, and has the tooltip "Follow" with `shortcutLabel("agents.toggleFollow")` where it follows what the key would.
- **Tests**: the fault of today first: pressing the button in Activity opens Follow for a Tester (`Activity.test.tsx` 549 rewritten); every entry point for Builder, Committer, Tester, Reviewer and Lead; no entry on a Jira ticket, own work, a done task; "Watching" on the card and "Stop Watching"/"Watch Again" with its Undo; no text "Watch It Live", "All Live" in `src/` and both catalogs; an old saved tab `factory.live` opens Work, an old task tab `live` its overview. Browser: from each entry point to the tab; the card menu by keyboard.

---

# Hooks for other packages

Exact text. The owner writes them; nobody else touches the file.

**To 2B** (`H/mod.rs`, `H/runner.rs`, `H/tools.rs`):

| File, place | Text |
|---|---|
| `mod.rs`, module list | `pub mod steps;` |
| `runner.rs`, `struct Running` | `/// What the members do, step by step.`<br>`pub(super) steps: super::steps::Steps,` |
| `runner.rs`, `start`, before `Arc::new(Self {` | `let steps = super::steps::Steps::open(&host.runtime, &places);` and `steps,` in the literal |
| `runner.rs`, `attach`, after `subscribe_as(…)` | `self.steps.attach(self, agents);` |
| `runner.rs`, `shut`, after `agents.unsubscribe(&self.subscriber());` | `self.steps.detach(&agents);` |
| `runner.rs`, `session_did`, `AgentEntry::Plan` | `.map(\|i\| ide_factory::secrets::mask(&i.content))` instead of `.map(\|i\| i.content.clone())` |
| `runner.rs`, `session_did`, `AgentEntry::Tool` | the arm becomes `entry @ AgentEntry::Tool { .. }`, and the line that makes `title` becomes `let title = super::steps::words::activity(&entry).unwrap_or_default();` |
| `tools.rs`, `impl FactorySeats for Seats`, `call` | before `let answer`: `let step = running.steps.called(session, seat, name, &args);` and after it: `step.ended(&answer);` |
| `tools.rs`, same `impl` | `fn hide(&self, seat: &AgentTaskFactory, text: &str) -> Option<String> { self.0.upgrade()?.steps.hide(seat, text) }` |
| `tools.rs`, `keep_runs`, first line | `running.steps.checked(task, &runs);` |

`words` is `pub(super) mod words;` in `steps.rs`. In the `Tool` arm the text is made before the lock on `seats` is taken.

**To 3E and 4C** (next owners of these files): keep the lines above. A new board tool gets its row in `H/steps/words.rs`; `board_repository`, `board_learned` and `board_brief` are there already.

**To 3F**:

| File | Text |
|---|---|
| `U/board/Status.tsx`, `FactoryActivity` | `executeAction("factory.follow.everyone")` instead of `"factory.board.open"`, and at the end of the tooltip "Click to see who does what." instead of "Click to open the board." |
| `U/shared/hostSentences.ts`, `SENTENCES` | `import { HOST_DOING } from "../follow/hostDoing";` and `...HOST_DOING,` under "The line of a card" |

**To 4G** (`U/board/{Card.tsx,menu.ts}`, `U/task/Details.tsx`): keep the follow icon, "Follow" and "Watching". A parent has no follow icon; `isFollowable` in `U/follow/rows.ts` already says so by its parts.

**To 4E** (`U/sample/client.ts`): nothing. `holdMember`, `decide` and `askInTask` are answered there today.

**To the integrator**: `U/sample/scene.ts` (three groups), `SCREENS` (area `follow`; take out `AllLive AllLiveDark`), `e2e/factory.spec.ts` 75 (`"Watching"`), `pnpm gen:bindings` and then `U/follow/types.ts` becomes re-exports of `@/platform/ipc`, the text fragments with `FF.remove.json`, `pnpm gen:theme-docs` only if a token was added.

# Integrator

All is built once, after every wave is written. For Follow, in this order: FA (`cargo test -p ide-factory secrets`, `-p ide-agent`), FB with 2B's hooks (`-p ide-host steps`, `committer`, `checks`, `resources`, `undo_start`), bindings, FC, FE, FD, FF. Then:

1. `rg "board_[a-z]+" ` over the texts of a real run's `steps/*.jsonl`: no hit.
2. `rg "Watch It Live|All Live|liveOf|ALL_LIVE|factory\.live" src e2e docs`: only the case for old tabs.
3. In the app, with a sandbox project and a made-up key in `.env.test`: let a Builder print it. It is in no window, no file under `steps/`, no card, no proof.
4. Measure once with 6 members at work and one window that follows: CPU of the host and of the window, and the size of `steps/` after an hour. Write the figures into the pull request; S2's limits were chosen without a measurement.

**Manual test**, one page: follow a real task from Building to Review; type in a file all the while; hand-over; stop, hand back; answer; close the window and open it again; a second window; a remote host; 900 px; Islands Light; keyboard only.

# Cannot be built as drawn

| Drawn | Why not | Instead |
|---|---|---|
| Tests while they run: "41 of 63", with a bar | Most test programs say their counts only at the end | The bar when the output has counts so far; else "running, 8 s" and the end of the output |
| Build "64%" | No percentage in most builds | "running, 8 s"; the percentage where the IDE's own build reports one |
| "in about 4 min", "about 20 min" | Nobody knows when room or a Builder is free | The reason and how many are ahead of it; no minutes |
| "Two starts are ahead of it" | The queue has no place in line as a number | Counted from the order of `usage.queue`, only for the same reason |
| The Tester's page as a live picture | There is only what the Tester's browser tool returned | The last picture with its time; "No picture yet" with the address before that |
| Take Over the Page | A browser session can't change hands | The Tester stops at its next step and the page opens in the task's Browser view |
| Take Over the Run for any command | A command in the agent's own shell belongs to nobody else | Only for runs of the IDE. Else Stop at Its Next Step |
| "212 earlier lines" opens the console | A shell command has none | Shown in place; the console for an IDE run |
| "New lines covered: 4 of 4" on the Builder's own test run | Coverage is only recorded for checks | On the Tester's criteria where a report was left |
| "82 lines" beside a file that is read | The agent does not say it | The range when it is known, else nothing |
| The Committer live | It has no session | Its result as a step; meanwhile "Sorts the changes" with the time |
| The Reviewer's notes one by one | They are handed in together at its end | Files read as they are read, the notes with the last step |
| Tokens for each step (14k, 27k …) | Use is recorded per turn | The task's sum |
| Steps of tasks from before this version | Nothing was kept | One sentence, and the task's Activity |
