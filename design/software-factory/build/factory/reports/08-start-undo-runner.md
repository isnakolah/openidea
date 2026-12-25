# 08 start-undo-runner

Nothing was built, tested, linted or formatted. Everything below was only read against the code on disk.

## Files

- New in `crates/ide-host/src/factory/`: `undo_start.rs`, `undo_start/tests.rs`, `made.rs` (list of what the factory made), `workspace.rs` (a task's worktree, taken out of `runner.rs`)
- Changed: `ide-factory/src/{files,factory}.rs`, `ide-factory/src/factory/tests.rs`, `ide-factory/src/engine/start.rs`, `ide-host/src/factory/{mod,runner,versions}.rs`, `ide-host/tests/integration/factory.rs`
- Not changed: `ide-host/src/factory/on_word.rs` (`outward` is set by the engine for ticket moves). No page text, so no text fragment.

## Checklist

All lines are written. Different from the line, or worth knowing:

- **An uncommitted file in a worktree while its agent is mid-turn counts as the agent's**, unless the record has it as the person's edit or the worktree is open in a window. It is saved before the worktree goes (follow-up 1).
- **Undo is refused** also when a merge, push or review was begun and not recorded as ended, and when a push failed or its pull request could not be opened. The last two now set `outward` (02's optional request).
- **Names the person has are left alone.** If `factory/3` or a ticket's branch exists already, the task gets `factory/3-2`. Before, it took that branch over.
- **`git worktree prune` no longer runs when a workspace is made.** `git::drop_checkout` still runs it.
- **A cut-off undo** is finished when the project is next opened, turned on or started. Until then no factory opens there.
- **`by_hand` is what the last look found** (every 60 s, after 2 quiet minutes), only for edits in the task's own workspace.
- **Conversations of the team are archived**, not deleted.
- Only what `made.json` lists is removed. A copy with a name like ours that is not listed stays and is named.

## For the integrator

- Needs 07 (`Discovery::taken_back`), 10 (`committer::{recommit, forget}`) and 11, all on disk now.
- Order: `cargo test -p ide-factory files:: factory:: engine::`, then `-p ide-host factory::`, then `--test integration factory`.
- Check first: `factory::undo_start::tests`, `factory::workspace::tests`, `undoing_the_start_leaves_the_project_as_it_was`.
- `rustfmt` will reflow parts of the new code.
- Expected test changes elsewhere: tests that compare a whole `factory.toml` find `own_files` and `[delegation.commit]`.

## Requests

1. *(On disk now.)* **10, `committer/stage.rs`, `Stage::open`**, between `drop_checkout` and `detached`: `super::super::made::copy(&places.data, &at, false)?;` with `places.data` cloned into the closure. Without it a `commit-<task>` copy left by a crash during a hand-over stays after an undo.
2. **05 (`tools.rs`) and 11 (`landing.rs`, `checks::suite(&project)`)**: `ide_factory::files::commands(&root).tests.or_else(|| checks::suite(&project))`. **Not wired:** landing and the Tester still find the command by themselves. `root` is the project's folder: with `KeptOut` a worktree has no `factory.toml`.
3. **28:** done, see follow-up 3.
4. **32:** `kept_files` holds project paths, whole folder paths and branch names. When `possible` is false, all lists are empty.
5. **12, optional:** `undo_start.rs` repeats a short form of `resources::OUTPUT`; make that one `pub(super)` to share it.

## Tests written, not run

- `factory/tests.rs`: who gets what · numbers from `found.number` · handing over a branch · the talk goes on · commands from `setup.facts`, also after a restart · erasing the record
- `files.rs`: commands and commit rules · an old agreement loads · taking the files out, with hand edits, line ends and a link
- `workspace.rs`: the person's branch, checkout and open files stay · a missing commit · taken names · the left-out patch, also after a cut-off
- `undo_start/tests.rs`: the three things that must survive · every step cut off and run again · unknown files, own commits, late changes, locked or switched copies · another project's refs · the design book · each refusal, also without `started_ms`
- `runner.rs`: one lane for a task's `Recommit`s · the reminder's message. More under the follow-ups.
- Integration: start with no team card refused · clean status from the start, then undo · undo refused after a version

## New host sentences (22)

**Start:** It goes on from your commit, in its own copy. Your branch stays as it is. · It goes on from your {n} commits, in its own copy. Your branch stays as it is. · It starts in its own copy. Your files stay as they are. · Its commits are not on this computer, so it starts from the project's branch. · 1 file you have not committed is not taken along. · {n} files you have not committed are not taken along. · The commits of {label} are not on this computer. Fetch the branch, then hand it over. · #{id} is the team's already. · You started the team. · Write the checks of #{id}: it can't start without them.

**Workspace:** The commit {c} that #{id} goes on from is not on this computer any more. Fetch its branch, then start the task again. · The branch {b} has no commit to start from · The change #{id} starts with is not kept any more · The change #{id} starts with does not fit the project any more: {why}

**Undo, preview:** The folder .openidea/factory · The team's copy of the project · The team's {n} copies of the project · With what it wrote there for {tickets} · The team's messages since the start · The board and its record · Your files, branches and tickets · What was found

**Undo, refused:** This project has no factory. · This factory was started by an OpenIDEA that did not note what the start made. Turn the factory off instead. · The start can't be undone any more: {what}. (`{what}`: "#{id} {title} is finished", "Version {n} was made", "{branch} was pushed", "{branch} was being pushed when it failed, and it may have arrived", or 02's sentences) · The start can't be undone now: #{id} is being pushed / sent / merged, and that may be done already. · Another OpenIDEA works on this factory now. Try again in a moment. Nothing was changed. · The team is still stopping. Try again in a moment. Nothing was removed. · Open the project in OpenIDEA to undo the start of its factory

**Undo, cut off:** Undoing the start of this factory was cut off. Open the project in OpenIDEA to finish it. · Undoing the start of this factory is not finished: {why} · Undoing the start is not finished: {why} It goes on when you open the project again. · Another OpenIDEA has the record of this factory open · {folder} can't be removed: {why}. Close what uses it, then open the project again.

**Undo, notification:** The start is undone · These stay, because they may be yours: {names}

# Follow-ups

Written and re-read only. Nothing was built, run or formatted.

New files: `ide-host/src/factory/saved.rs`, `saved/tests.rs`. Changed: `undo_start.rs`, `undo_start/tests.rs`, `made.rs`, `mod.rs`, `runner.rs`, `on_word.rs` (tests only: its setup is now `on_word::tests::setup()`, shared with `runner.rs`).

## 1. Nothing uncommitted is deleted without a copy

`saved.rs` saves a worktree to `<factory data>/recovered/<worktree folder>` (`-2`, `-3` when taken). The folder is readable by the owner only.

- `changes.patch`: tracked changes against `HEAD`, binary included
- `staged.patch`: only when something else was staged
- `files/<path>`: every changed or new file as it was. This is more than asked: the patch alone needs a commit that Git may drop after the undo.
- `about.json`: worktree, branch, commit, files

**Checked before anything is removed:** the stored patch is read back and applied to the commit in a temporary index, where Git must then find no tracked difference. Every copied file is compared with the original. The worktree must not have changed meanwhile. Only then does the folder get its name.

**Undo:** save, look again, move the worktree aside, look once more there, delete. If something was written in between, the worktree goes back. If saving fails, the worktree and its branch stay and are named.

**It is refused, so the worktree stays,** when Git can't show everything: files marked assume-unchanged or skip-worktree, a merge in progress, a changed submodule, or (Windows) a link among the changed files.

### For package 32

`StartUndo` has no field for this and `factory_undo_start` returns nothing, so both use what exists:

- **Preview:** one more line in `stays` per worktree: `kind` = `copies`, `text` = `3 uncommitted files in orders.worktrees/CRT-733 are saved to <folder>`, `meta` = the folder's absolute path. The two fixed lines of `stays` come first and have other kinds.
- **Result:** the event `Notify`, title `The start is undone`, body `3 uncommitted files in … are saved to <folder>.`, then, if so, `These stay, because they may be yours: …`. It also comes when a cut-off undo is finished later.
- A worktree that can't be saved is only found while undoing, so it is in the notification and not in the preview. One that is refused from the start is in `kept_files`.

### Every place that removes or resets

| Place | Why nothing is lost |
|---|---|
| Undo, `remove_copy` | Saved first, as above. A check copy with a commit that is on no branch and not on record stays. |
| Undo, branches | Goes only at the commit that was looked at, and only when every commit is on record. |
| Undo, agreement, design book, workflow file | Only with exactly the text the factory wrote. |
| Undo, `clear_data`, `Factory::erase` | Named files of the factory only. `recovered/` stays. |
| `mod.rs` `try_candidate` (other `try-*` removed, this one reset) | **Was a loss.** Saved first, and the person is told. An older copy that can't be saved stays. For this one the try is refused with the reason. |
| `runner.rs` `PrepareTry` (`checkout --force`) | **Was a loss** for tracked files. Saved first, and the person is told. |
| `runner.rs` Tester's `check-*` (`checkout --force`, `clean`) and `release` | **Was a loss.** Saved first, only logged. The same content is kept once. A failed save stops the Tester with the reason; at `release` the copy stays. |
| `runner.rs` `forget_branch` (`branch -D` after a merged pull request) | **Was a loss** of commits made after the hand-over. The branch now stays when it has any. |
| `workspace.rs` `again`, `versions.rs` `recreate` | Only Git's entry of a folder that is gone already. |
| Clean-up, `resources::clean_up` (12) | Not mine. Refuses with uncommitted work and looks again after the move. |

**Not covered:** files Git ignores, as decided. An undo keeps a task's or a try copy that has ignored files of its own, except known build output and logs. A `check-*` copy goes with them.

`recovered/` is never tidied up. **12:** it could be listed in the disk view.

### Requests: the same call in files that are not mine

`super::saved::keep(&data, &copy, &known)?` before the removal, `known` from `super::undo_start::known(state)`:

- **02, `reviewing.rs`:** `pr-*` copies with changes are kept already. A commit made there by hand is not looked at before `git::moved` and `git::drop_checkout`.
- **11 (`land-*`), 10 (`commit-*`), 07 (setup's trial copy):** `git::detached` and `drop_checkout` throw away what is in them. Nobody is shown these folders and they live for minutes, but a file written there by hand would be lost. For `land-*` and `commit-*` the commits in them are on no branch, so there `needed` and `save` fit better than `keep`.

## 2. The missing tests (`runner.rs`)

- `commits_are_not_changed_beside_a_merge_or_a_push`: merge, opening, push and a second `Recommit` wait; another task does not
- `work_on_a_task_does_not_begin_while_its_commits_change`: it waits and gives its room back
- `a_change_of_commits_that_was_cut_off_always_ends`: carried out before, refused with a reason on the sheet, failed with its reason; never `Unclear`
- `files_that_wait_are_named_once_for_each_candidate`

They use a real `Running` whose loop is idle. No agent is started.

## 3. From 28: `own_files_changed`

In `mod.rs` beside `design_changed`, as 28 wrote it. `ops/factory.rs` calls it already. Test: `the_choice_about_the_own_files_shows_at_once`.

## 4. From 07: the Jira site in `.openidea/workflow.toml`

- `made.json` has `site: { before, text }`: what the file held (`null` = the start made it) and what it holds now. It is noted only when the difference is exactly what the start writes.
- **Undo:** unchanged since: the file goes, or gets its earlier text back to the last byte. Changed since, or given to Git with those lines: it stays and is in `kept_files`.
- **Preview (32):** last line of `removes`, kind `folder`: `The file .openidea/workflow.toml` or `The Jira site the start added to .openidea/workflow.toml`.
- A stop between the note and the file: see follow-up 7.
- Tests: the three cases in `made.rs` and once more through the undo.

## 5. From 10: no secret leaves with an earlier commit

Change A is in `runner.rs`. The factory pushes in two places, `PushUpdate` and `open_pull_request`, and opens a pull request in one. Both ask `committer::may_leave` first, right after the commit is known and under the task's commit lock. The search covered `ide-host/src/factory`; `SendReview` and comments send text, not commits.

- **When the task says it:** after the first try, see follow-up 6.
- Changes B (11) and C (05) are on disk now. Change D is 02's.
- Test: `nothing_leaves_while_a_commit_of_the_branch_holds_a_secret`, through `perform`. Push and opening are refused with the sentence, the remote stays as it was, no pull request, `outward` empty, and the task needs the person and says why. After a clean hand-over the push arrives. The runner itself carries each step out once; the task then waits for the person and nothing is left to try.

## For the integrator

Run first: `cargo test -p ide-host factory::saved factory::undo_start factory::made factory::runner factory::tests` (one filter at a time). Most likely to need a hand: the tests with a real `Running`, because they put a task into the record directly.

## More host sentences (22)

{n} uncommitted files in {place} are saved to {folder} · 1 uncommitted file in {place} is saved to {folder} · Your changes were saved · The file .openidea/workflow.toml · The Jira site the start added to .openidea/workflow.toml · {folder} stays as it is, because it could not be saved: {why}

`{why}`: it has a commit that is on no branch · it is no checkout of its own · Git was told not to look at {file} · {file} is in the middle of a merge · the repository in {folder} has changes · the patch does not have all of {file} · the copy of {file} is not the same · it changed while it was saved · {file} is no file that can be copied · {file} is a link and can't be copied here

# Second round of follow-ups

Written and re-read only. Nothing was built, run or formatted.

## 6. What can never work is not tried again

`Factory::refuse_effect(id, reason)` ends a step for good after one try; `finish_effect` is unchanged. In `runner.rs` a step now fails with `Stopped { message, for_good }`.

**Ends at once:**

| Step | Reason |
|---|---|
| Push, opening a pull request | A commit holds a secret (`may_leave`) · no such candidate · its commit is gone |
| Opening a pull request | The task is gone · `origin` is not an Azure DevOps repository |
| Merge | No such candidate · its commit is gone · the branch has it already · the `land-*` copy holds something that can't be saved, such as a commit made there. Any other `InvalidInput` too |
| Going back to a version | No such version · not in the repository any more · the product is like that already |
| Copy of a version to try | Version not kept · the copy can't be saved |
| Text for a pull request | No such candidate |
| Making a workspace again | No commit of the task is left |
| Start of work | The commit it goes on from is gone · the left-out change is gone or does not fit · a Tester without a candidate, or with a `check-*` copy that can't be saved |

**Still tried again, on purpose:** network, sign-in and every answer of Azure DevOps or Jira; Git errors; a push the remote refuses; a missing program; a branch without a commit yet; a worktree or a merge of the person that is in the way; reading and sending a review; errors of agents. A secret found at a merge was a rejection already (11).

- `saved.rs`: refusals that need somebody to look are `InvalidInput` now. The sentences are the same.
- **01, `engine.rs`, wording:** with one try the task reads "Pushing to the pull request failed 1 times: …". Leave out the count when `effect.attempts` is 1, in three places: `Pushing to the pull request failed: …` / `Opening the pull request failed: …`, `Merging it failed: …`, `The work could not be started: …`.
- Tests: `what_is_refused_for_good_is_asked_at_once_and_never_tried_again` (`ide-factory`), `what_can_never_work_is_not_tried_again`, `nothing_leaves_while_a_commit_of_the_branch_holds_a_secret`.

## 7. The Jira site: noted first, written second (07's follow-ups 5 and 6)

- `made::begin` keeps `site`. `mod.rs` no longer notes it afterwards; `made::site` and `MadeSite::between` are gone. 07 had written its side already, so there is nothing "For package 07".
- `FactoryService::open` and `turn_on` call `discovery::finish_site` before `adopt`. `clear_data` removes `site-waits`.
- **Stop before the file:** an undo changes and names nothing. **Stop after it:** an undo takes out exactly what was written, or names the file when the person changed it since.
- A stop between the record and `made::begin` can't happen any more, see follow-up 12.
- Tests: `a_stop_anywhere_in_the_start_leaves_a_note_that_is_true` (`made.rs`), the site test in `undo_start/tests.rs` (now with the stop before the file), `opening_writes_the_site_a_cut_off_start_noted_and_only_once` (`mod.rs`, through `FactoryService::open`). `turn_on` has no test of its own.

## 8. Where a saved folder came from

- **For package 04:** the file is `from`, directly in the saved folder, with one word: `land`, `check`, `pr`, `commit`, `setup`, or for a person's `task`, `start`. It is written before the folder gets its name.
- `saved::keep` and `saved::save` require a `Kind`. When an older identical copy is used again, `from` is rewritten, so its age starts again. A person's copy never shares a folder that a cleanup may remove.
- Undo the Start always writes `start`, also for `check-*` and `try` copies. `task` is written for the copies the person tries work in; a task's worktree is only saved by an undo.
- **Edits in others' files, as assigned:** `landing.rs` `rescue` (11, `Land`); `discovery/trying.rs` `save` (07, `Setup`); `committer/stage.rs` `keep` (10, `Commit`) and `set_aside` (10, `saved::mark_whole` before both returns). `reviewing.rs` (02) only asks `saved::needed`, which takes no kind.
- `set_aside` moves a whole checkout. If the project has a file named `from` at its top, that file stays as it is and the folder counts as a person's.
- **Decided:** what is saved from `try` and `try-*` is the person's and says `task`, so no cleanup removes it by itself. See follow-up 10.
- Tests: `a_saved_folder_says_what_kind_of_checkout_it_came_from`, `what_has_to_stay_does_not_share_a_folder_that_may_go`, `a_checkout_that_was_moved_whole_keeps_its_own_file`, and checks in the undo and try tests. No test covers the mark in `set_aside` itself.

## 9. The choice to remove old saved files (04)

`runner.rs` passes `resources::Wanted { task: *task, old_saved: *old_saved }`. The field is in `state.rs`. Test: `the_choice_to_remove_old_saved_files_reaches_the_cleanup`, through `perform`.

New host sentence (22): `The commit of candidate {letter} is gone` (11 has the same one).

## 10. Copies the person tries work in

`mod.rs` (`try_candidate`, both places) and `runner.rs` (`PrepareTry`) save as `Kind::Task`. `Kind::Try` is gone, so nobody can pick it by mistake.

- **04:** `try` in `TEMPORARY` of `resources.rs` is never written now. It does no harm and can go.
- Tests: `an_edit_in_the_copy_to_try_is_saved_before_the_next_version` expects `task`; the marker test counts `try` as unknown. `try_candidate` itself has no test for the mark.

## 11. Members can't push (05)

- `Running::build_env` ends with `permit::without_push(&self.places.root, &env)`. `GIT_CONFIG_COUNT` is then in the list twice. Checked: `seat_member` keeps the last one, and so does a started program.
- The factory's own pushes do not use this list.
- Test: `a_script_a_member_runs_cannot_push_and_can_fetch`, with the member's own environment: a script's `git push` fails and the remote is unchanged, a fetch gets a new commit, and the same script without the settings does push.
- **07, not on disk yet:** the line in `checks.rs` `run` that 05's report gives. Until it is there, a script that a check, a merge's tests or a commit hook runs can still push. I wrote no test through `checks::run`, because it would fail without that line.

## 12. The list is begun once, before the start (07's follow-up 8)

`FactoryService::activate` no longer calls `made::begin`; 07's `note_start` does, before the record is made. `places` went too: hiding the own files now goes through `own_files_changed`, which calls the same `landing::keep_own_files` and only logs an error, as before.

Every way a factory comes to run, read in the code:

| Way | What happens to the notes |
|---|---|
| Start from the review: `activate`, `Discovery::accept` | The only one that makes a new record. `note_start` begins the list first. If that fails, nothing starts. |
| Opening, also after a restart or a cut-off start: `open` | The record is there, and so is its list. It stays as it is; a site that still waits is written. |
| Turned on again: `turn_on` | The same record goes on, with its list as it was. A waiting site is written. |
| Turned on afresh: `turn_on(fresh)`, `start_over` | Starts nothing. The old record goes aside and `made.json` is removed. The next start goes through `accept`. |
| A factory from before the notes | It has no list. Undo is refused, because its record has no `started_ms`. New branches and copies are still noted. |

So no path needs a call of its own, and one in `turn_on` or `open` would be wrong: it would empty the list of a factory at work. Only tests call `Factory::activate` directly.

- Tests: the stop test in `made.rs`, its helper and the site test of the undo follow the new order (note, list, file). `opening_writes_the_site_a_cut_off_start_noted_and_only_once` also checks that opening leaves the list as it was. `turn_on` and `start_over` have no test for this.
- **Still open, from 07:** the setup's trial copy makes `<project>.worktrees` when it is missing and leaves it empty. The start then finds it there, so an undo keeps it without naming it. The change belongs in `trying.rs` (07).

## 13. What a pause says and does (found by 44)

**Read first:**

- A member has no tool to save a step. The host saves it: `session_did` calls `engine::begin_step` as soon as the agent's plan names a new step. So the step is on record before the work on it starts.
- While paused, `permit` refuses every call of a member (05's test `a_seat_that_ended_or_a_pause_stops_every_call`), also a `git commit`.
- `AgentManager::prompt` queues a message behind the running turn, or with `now` cancels the turn of an agent that takes no messages in the middle of one.

**So nobody is asked to save a step.** There is nothing they could save it with, and the message itself could cut the turn off. This differs from what the coordinator preferred. The other half is done: the sentences are true for both outcomes.

- `engine.rs` (01's file, narrow edit): the sentence of `pause`, and `pub const TO_END_SECONDS: u64 = 20`, which `runner.rs` now uses for its wait.
- `runner.rs`: `end_turns` returns a `TurnEnd` per session that had a turn: `ByItself`, `Stopped`, `StillRuns` (cancelled, no answer within 5 more seconds). `note_stopped` writes a notice of the Factory in the task's conversation for the last two. It asks nobody. A turn that ended by itself gets no notice.
- Turning off: `shut` cuts the pause's own wait short, but waits the same 20 seconds itself. It now writes the same notice when the factory is paused. Comment of `turn_off` corrected in `mod.rs`.
- After a pause the member goes on in the same session, so its conversation is still there. Only after an update, or when the session is gone, does it start in a new one.

**Not covered:** if OpenIDEA quits during the wait, the agents end with it and no notice is written. The same if turning off falls in the few seconds between the cancelling and the notice.

**Tests (not run):** `a_task_says_when_a_pause_cut_its_member_off` (runner); `a_member_that_ends_its_turn_at_a_pause_is_not_stopped` and `a_member_that_goes_on_after_a_pause_is_stopped_and_its_task_says_so` (integration, with a file that must stay); `turned_off_it_keeps_its_record_and_goes_on_when_turned_on` also expects one notice. The two that wait for the cancelling take over 20 seconds each.

### For package 22

Goes: `Members stop at the end of their step. What they have done is saved.`

New (`{member}` is a label such as "Builder 1", `{step}` the agent's own words):

- `Members at work have up to 20 seconds to end their turn, then they are stopped. The files they changed stay in their workspaces, and work goes on from the last step on record.`
- `{member} did not end its turn in time after the pause and was stopped. The files it changed are still in its workspace. What it was in the middle of is cut off. The last step on record is “{step}”.`
- `{member} did not end its turn in time after the pause and was stopped. The files it changed are still in its workspace. What it was in the middle of is cut off, and no step is on record yet.`
- `{member} was told to stop after the pause, but its turn has not ended yet. The files it changed are still in its workspace.`

### For package 44

- `board.mdx` "Pause": "Members at work have up to 20 seconds to end their turn, then they are stopped. The files they changed stay in their workspaces. When a member had to be stopped, its task says so: what it was in the middle of, such as a running command, is cut off." "From the last saved step" can stay: a step is saved when it begins.
- `recovery.mdx` "Turn the factory off": members are stopped the same way, with the same 20 seconds and the same note in the task.
- `updating.mdx` "Work under way": the advice stays right. Pausing doesn't save what an agent has only thought, and after an update it starts in a new session.

## Gap round

Nothing was run: not compiled, not formatted, not tested.

### Tests that failed in the first full run
- **Five in `undo_start`** (`a_failed_save_keeps_the_worktree`, `what_is_written_while_the_copy_is_moved_brings_it_back`, `files_nobody_can_name_the_author_of_keep_the_copy`, `what_changes_after_it_was_decided_stays`, `a_locked_or_switched_copy_stays`): **the code was wrong.** `workspace::of_task` joined the project's folder also when it is "", which put a `/` at the end of the path in the record. New `git::in_checkout` joins only when there is a folder. Same fault, same fix: `runner.rs` (copy to try, Tester's copy), `mod.rs` (`trial`), `reviewing.rs`, `discovery/trying.rs`; `versions.rs` uses the helper too. `made.rs`, `saved.rs` and `resources.rs` compare `Path`s and don't have it. `tools.rs`, `landing.rs`, `flow_runs.rs` and `committer/stage.rs` join the same way, but only to open files there: left alone. Records that have the `/` still work. `workspace.rs` now tests that record and list write the path the same way.
- **`runner::tests::what_can_never_work_is_not_tried_again`**: **the test was wrong.** It made a copy "at `main`", which Git refuses while `main` is checked out. It passes the commit now, as every caller does.

### Rows
- **A1, host half: closed.** `worked.rs` fills `commit`, `ahead`, `uncommitted` (also from the project's own checkout, without the factory's own files) and `threads`, for open cards of own work only. What can't be read stays as the card has it. `runner.rs`: `follow_work` also runs in a project without Jira; `look_before_hand_over` reads that one branch right before `HandToTeam` (`ops/factory.rs`), without the network. Tests: `own_work_is_read_with_its_newest_commit_and_its_open_files`, `open_files_in_the_projects_own_folder_count`, `only_open_cards_of_own_work_are_asked_about`, `a_commit_of_a_minute_ago_is_handed_over_too`. No test reads `threads` from Azure DevOps or runs the reading without Jira.
- **C1, my half: closed.** New `by_hand.rs`: a list with content hashes beside the record. `Running::person_saved`, `Running::knows_whose` and `versions::by_hand` have the names package 10 uses. Noted on: Save, automatic save, Save As, Copy As, a revert from Local History, Replace in Files, saving of parked checkouts and of a project whose phone went away. A clean document notes nothing. `note_left` no longer counts these files as an agent's, and undoing the start keeps a copy that has one, also while an agent is at work. Tests: two in `by_hand.rs`; `what_the_person_saves_beside_an_agent_is_theirs_also_after_a_restart` (runner), `a_save_in_the_editor_makes_the_file_the_persons` (mod), `what_the_person_saved_beside_an_agent_at_work_keeps_the_copy` (undo_start). The hand-over and the refused Discard are tested in package 10's `committer/tests.rs`.
  - Limits: an edit in another editor is found only by a look (see "After package 10's gap round"). A buffer an agent changed through the IDE and left unsaved counts as the person's once they save it. Creating, renaming or deleting a file is not a save and is not noted.
- **G4, host half: closed.** `EffectKind::Notify` has `in_window` (`#[serde(default)]`). A question or "The Lead is not answering" sends nothing to an open window; without one the notification of the system stays. Tests: `a_window_says_a_question_by_itself_and_hears_other_news`, `a_notice_from_before_the_flag_is_read`.
- **G3 (b): closed.** `prompts::with_keys`, used before `notify::show`. Test: `a_task_with_a_ticket_is_called_by_its_key`.
- **Session title: closed.** `prompts::session_title`: `CRT-733 Refuse late orders`, else `#5 Round the bill`. A key that already begins the title is not said twice. Same test. Sessions that are open keep their title.
- **B8: closed.** `what_the_person_changed_while_they_tried_a_candidate_is_saved_as_theirs` in `mod.rs`.
- **B11: closed.** `undo_start.rs` uses `resources::OUTPUT`. Differs in one name: `.venv` stays beside it in `undo_start.rs`, because in the shared list a clean-up would begin to delete it.
- **A4: closed.** `try` is out of `TEMPORARY`; the test is changed as the row says.
- **A5: closed.** `FactoryService::start_now` is deleted; the command never called it.
- **`turn_on` test: closed.** `turning_on_writes_the_site_a_cut_off_start_noted` in `mod.rs`.

### Edits in files of others (all narrow)
- `ide-factory`: `state.rs` (the flag), `engine.rs`, `limits.rs`, `engine/talk.rs`, `engine/decide.rs` (set it).
- `ide-host/src/factory`: `git.rs` (helper), `reviewing.rs` and `discovery/trying.rs` (one line each), `discovery.rs` (one `use`), `discovery/trackers.rs` (visibility of `unanswered` and `MOST_OWN_PULLS`), `resources.rs`, `prompts.rs`.
- `ide-host/src`: `lib.rs` (`close_retained_project`), `ops/doc.rs`, `ops/history.rs`, `ops/project.rs` (`project_save_parked`), `ops/search/commands.rs`, `ops/factory.rs`.

### For the integrator
- Compile and format first. Then `cargo test -p ide-factory` and the whole `cargo test -p ide-host`: the save commands are used far beyond the factory.
- No command and no IPC type changed by me, so `bindings.ts` should not differ because of this round.

### For the translation table
Nothing new.

### For the docs
- A card of your own work follows its branch, its open files and the comments of its pull request, also without Jira. A commit made just before you hand it over goes with it.
- A file you save in OpenIDEA in a task's workspace is yours at once, also while an agent is at work there.
- Agent sessions of a task with a ticket are named by its key.

### After package 10's gap round
Nothing was run for this either.

- **Leave Out made a file "Yours": closed.** A file that is in no commit and has exactly what a candidate of the task changed it to counts as the agents' (content, mode, deletion). Files known as the person's are asked first and stay theirs.
- **Discard after a restart: closed.** New `looks.rs`, file `left-by-agents.json` beside the record: what agents left uncommitted per workspace, with hashes, written when a turn ends and when the host shuts down in order. `Running::settle` looks once per workspace of an open task before the loop hands anything out, on a blocking thread. Same as noted, or as a candidate has it: the task's. Anything else: the person's, noted in `by-hand.json`, so it stays theirs. It looks again when this process takes the record over from another one.
- **Two cases stay refused after a start**, only when the folder has files nobody can explain: no look on record (the first start after the update, or no turn has ended there yet), and a turn that was cut off by a crash, because the agent may have written them. The next turn that ends there settles it. Package 10's sentence for this still holds.
- **Also closed, found on the way:** undoing the start could count a file as the agents' although the person had changed it in another editor after the turn. Such a copy is kept now (`looks::changed_since`; no test of its own for the call in `undo_start.rs`).
- What a look finds in a workspace is now also noted in `by-hand.json`. That list can name a deleted file; lists from before are read.
- Tests: four in `looks.rs`, one in `by_hand.rs`, the runner's restart test extended (cut-off turn). In `committer/tests.rs`: `a_file_is_discarded_right_after_a_restart`, `what_changed_while_the_host_was_down_is_the_persons`, `a_file_taken_out_of_a_commit_does_not_become_the_persons` (with and without a restart). No test covers the note at an orderly shutdown in the middle of a turn, or taking the record over.
- **Limits:** while the host runs, a file an agent left uncommitted and the person then changes in another editor is still the agents' for Discard (its copy and Undo stay); a restart finds it. A program an agent left running that writes after its turn makes its files the person's at the next start.
- Edits in files of others: `committer.rs` (`has_exactly`, a wrapper), `committer/tests.rs` (three tests, one helper, one changed assertion), `versions.rs` (visibility of `is_agreement`, one comment).
- For the docs, instead of package 10's line: after a restart Discard works at once for the task's files. What you changed while OpenIDEA was closed is yours. It is refused until the next turn ends only when a crash cut a turn off, or no turn has ended in that folder yet.
- For the translation table: nothing new.
