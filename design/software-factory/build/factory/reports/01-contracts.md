# 01 contracts

Nothing was run: no build, no test, no formatter, no type check. `src/bindings.ts` must be generated again.

## Files changed (no new ones)
- `crates/ide-factory/src/{model,state,store,engine,policy,lib}.rs`
- `crates/ide-factory/src/engine/{view,scenarios,tests}.rs`
- `crates/ide-host/src/ops/factory.rs`
- `engine/tests/on_word.rs` needed no change.

## Checklist
Written as the brief says, except:
- `comments::goes_outside` lives in `H/comments.rs` (02), not in `ops/factory.rs`. `factory_act` already sends whatever it accepts through `carry_out`; 02 must make it true for `CommentPostNow`.
- `factory_setup` / `factory_setup_edit`: only the doc comments changed. The behaviour is 07's.

## Different from the brief, on purpose
- `engine::{commits, overview, rules}` are `pub mod`, because ide-host calls into them.
- Single enums get `Default` by `#[default]`, not by a handwritten `impl` (clippy `derivable_impls`). `CommitRules` has a handwritten one.
- `start_can_be_undone` also needs `started_ms`: a record from before this version does not say what left the project, so its start can't be undone. Cards outside the team's flow that are closed do not count as finished work.
- `TaskRecord::is_mirror()` is now true for a card with `own` too, so the engine leaves it alone everywhere. Code that wants a Jira ticket must read `card.mirror`.
- `health_waiting` counts `health::proposals(state)`, the list 03 shows.
- `workspace_ms` stays `None` for a workspace an older record already had.
- The policy treats the Committer like the Reviewer: it writes nothing itself.
- `SecretFound.line` is 0-based like every line in IPC; pages add 1 (the canvas shows "line 9"). 09 and 34 must agree.

## Record format 2 and the way back (for 44)
- Before the first change of format, the writer copies the record with `VACUUM INTO` to `factory.format1.sqlite3`, beside `factory.sqlite3` in the factory's data folder. It is written under `.part`, synced and renamed. A copy that exists is never written again.
- If the copy can't be made, the record stays in format 1, the factory can't be taken over for writing, and the error names the folder.
- Back to an older OpenIDEA: quit the app and any background factory; move `factory.sqlite3` and its `-wal` and `-shm` files away; rename the copy to `factory.sqlite3`. What happened since is not in it.

## Requests to other packages
`ops/factory.rs` does not compile before these are there.
1. **08, `H/mod.rs`**: `pub(crate) mod gate; pub(crate) mod committer; pub(crate) mod undo_start;` and `pub(crate) fn running(&self, root: &Path)`. With `gate` visible, see 04's note about `Running` being more private than the items. 04 proposes `FactoryService::start_now` instead; my command calls `gate::start_now(&running, &id)` as the contract says, so that method is not needed.
2. **08, `undo_start.rs`**: `pub async fn preview(host: &Arc<Host>, window: &str) -> IdeResult<StartUndo>` and `undo(host, window) -> IdeResult<()>`. Set `State.started_ms` at the start and `State.outward` at the first push, pull request or comment.
3. **07, `discovery.rs`**: `pub(crate) mod look; pub(crate) mod trying; pub(crate) mod talk; pub(crate) mod repository;`. The brief fixes no function names; I call, each with `(host: &Arc<Host>, window: &str, …)`:
   - `look::look() -> IdeResult<SetupLook>`, `look::forget() -> IdeResult<()>`
   - `trying::again(which: Vec<SetupCommand>) -> IdeResult<()>`
   - `talk::ask(text: String) -> IdeResult<()>`
   - `repository::first_commit() -> IdeResult<Vec<FirstCommitFile>>`, `repository::create(files: Vec<String>, message: String) -> IdeResult<()>`
4. **10**: `own::plan(host, window, paths, &cancel)`, `own::create(host, window, plan, &cancel)`, `own::undo(host, window, commits)`; `sheet_diff(&running, task, commit)`.
5. **02, 03, 08, 11**: the engine calls these; where the contract gives no types, text is `&str`:
   - `talk::ask_in_task(c, task, &text, about, proof)`, `comments::post_now(c, task, source, &text, reply_to)`, `worked::put_back(c, task, &work)`
   - `rules::propose(c, rule: Option<String>, &name, group, &text, message)`, `rules::answer(c, &proposal, accept)`, `rules::reopen(c, &proposal)`, `rules::reword(c, &rule, &text)`, `rules::undo_wording(c, &rule)`
   - `start::hand_over_own(c, task)`
   - `commits::refused(c, task: u32, move_id: &str, why: &str) -> IdeResult<()>`. The engine calls it when the last try of a `Recommit` failed; if the host also calls it, it must do nothing the second time.
   On disk at the time of writing and matching: `overview::*` (02), `access::give_back` (04), `health::{rules, proposals}` (03). The others were not there yet.
6. **Literals outside my files that need the new fields**
   - 02: `PullRequest` in `ide-factory/src/standup.rs`, `H/review.rs`, `engine/comments/tests.rs`
   - 03: `Health`, `HealthRule` in `health.rs`; `Retro`, `RetroModel`, `RetroTime` in `retro.rs`
   - 04: `UsagePart`, `WaitingStart` in `limits.rs`, `resources.rs`, `line.rs`
   - 05: `FactorySnapshot` in `H/cli.rs`; `TalkAbout` in `H/prompts.rs`
   - 06: `Setup`, `Delegation` in `setup.rs`; `FoundTask` in `setup/cards.rs`
   - 07: `FactorySnapshot` in `H/discovery/quipu.rs`
   - 08: `ide-factory/src/factory/tests.rs`

## For the integrator
- Order: 09 (`secrets.rs`, `commits.rs`) and the engine files of 02, 03, 08 and 11 before ide-factory compiles; 07, 08, 10 before ide-host does.
- For other packages' tests: `engine::scenarios::with_sheet(&mut state, task)` gives a task a sorted sheet.
- Tests I changed: the count of what waits in Health is suggestions plus proposals; the test of the first models looks members up by role, because the Committer now stands third in the team; the list of actions that do something when sent twice has the new ones. `project()` keeps every role up to the Tester, so test teams have a Committer once 06 adds it.
- `cargo fmt` will rewrap some lines.

## New host sentences (for 22)
- `Your branch`, `Your conversation`, `You and {agent}`, `Your pull request`, followed by any of `, {n} commit(s)`, `, {n} file(s) not committed`, `, {n} comment(s) to answer`
- `{author} asks for your review` (`Somebody asks for your review` when the author is unknown)
- `#{id} is work of the person's own. Only they hand it to the team.`
- `Only the person decides what goes into a commit and what stays out. Tell them what it needs.`
- `The factory of this project is not running here. Try again in a moment.`
- `The factory can't go on, because a copy of its record has to be kept first and can't be written in {folder} ({why}).`
- `changing the commits` (the step named in the existing question after a crash)

## Not checked
Compiling, all tests, clippy, and the move to format 2 on a real factory's record.

## Added later: request 1 of package 02
- `crates/ide-factory/src/state.rs`: `ReviewUpdate` has `required`, `build` and `build_url`, as 02's report gives them, each with `#[serde(default)]`.
- `fn update` in `engine/scenarios.rs` and in `engine/tests.rs` sets the three to `None`. Nothing else was touched there for this.
- Every other `ReviewUpdate { .. }` literal in `ide-factory` and `ide-host`:
  - Not my files, both 02's, and both set the three fields already: `crates/ide-host/src/factory/review.rs` (about line 207) and the test in `crates/ide-factory/src/engine/review.rs` (about line 573).
  - The remaining ones in `scenarios.rs` and `tests.rs` end in `..update(..)` and need nothing.
- Nothing was run.

Added later, request 1 of package 11: `line()` in `engine/view.rs` shows the stored line of a task in Testing while no check has a result ("2 commits. The checks run", word for word as in the canvas source `cmHero`), with a test in `engine/tests.rs`; nothing was run.

Added later, section 1 of package 28: `factory_act` in `ops/factory.rs` calls `crate::factory::own_files_changed(&paths, own)` after a successful `SetDelegation`; unlike 28's lines it has no `?` on the paths, so nothing there can fail the command. It needs 08's function in `factory/mod.rs` to compile (not on disk when this was written); nothing was run.

## Added later: package 04, removing old saved uncommitted files
Nothing was run. Edits, all under `crates/ide-factory/src/`:
- `model.rs:3104` `FactoryAction::CleanUp { old_saved }`, `model.rs:1756` `CleanupReceipt.old_saved_bytes`
- `state.rs:112` `EffectKind::CleanUp { task, old_saved }`
- `engine.rs:390` and `:818`, `policy.rs:204` and `:397`, `engine/scenarios.rs:2771`: the patterns ignore the new field
- `engine/review.rs:493` (02's file): `old_saved: false`
- `engine/tests.rs:3088`: `old_saved: false`; new tests at `:1484` (the flag reaches the effect; the Lead is refused; an action and a stored effect without it mean off) and `:1510` (the receipt carries the size; an old one has none)

**`runner.rs` can't stay as it is (08).** Line 1144 has the pattern `EffectKind::CleanUp { task } =>`, which no longer compiles now that the effect has a second field. Changing it to `{ task, .. }` would compile and silently drop the person's choice. It must be:
```rust
EffectKind::CleanUp { task, old_saved } => {
    …
    let wanted = resources::Wanted { task: *task, old_saved: *old_saved };
    let receipt = erase(resources::clean_up(&host, &self.factory, &self.places, wanted, &effect.id)).await?;
```
Line 2806 is fine. My tests end at the effect: nothing tests this last step.

04's part is on disk: `limits.rs`, and `resources.rs` with the size in the real preview and its test.

Bindings: run `pnpm gen:bindings` after this. `cleanUp` gets an `oldSaved` and `CleanupReceipt` an `oldSavedBytes`; both may be left out by an older host or window.

## Added later: package 08, a step that is refused after one try
Nothing was run. In `crates/ide-factory/src/engine.rs` the count is left out unless a step was tried more than once (`fn tried`). New test in `engine/tests.rs`: `a_step_that_failed_says_how_often_only_when_it_was_tried_again` (all four steps, one try and three). No existing test held the old wording.

Checked for "1 times" in the engine's other sentences: "after the Lead helped {n} times" and "I tried it {n} times" are never said for one; the standup and the prompts have their own words for one.

Sentences for 22. These four are new, beside those with a count, which stay as they are (n is 2 or more):
- `The work could not be started: {why}` (with a count: `The work could not be started, {n} times in a row: {why}`)
- `Merging it failed: {why}` (`Merging it failed {n} times: {why}`)
- `Opening the pull request failed: {why}` (`Opening the pull request failed {n} times: {why}`)
- `Pushing to the pull request failed: {why}` (`Pushing to the pull request failed {n} times: {why}`)

They need entries in `hostSentences.ts`, `en.json` and `zh.json`; only the ones with a count are there now.
