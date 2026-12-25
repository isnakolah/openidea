# Clean-up can delete a worktree when its last Git check fails

Branch `safety-fixes`, commit `8322a6a62`, on `c9fdbe349`. Worktree `../openidea-safety`. Not pushed.

## NOT done
- **No test was proven to fail on the old code.** The run (old `resources.rs` with the new tests) was still compiling when the order to finish came; I stopped it. That the old code deletes is read from the code, not run.
- **ide-agent tests never compiled or ran** (`cargo test -p ide-agent --lib`, new ones: `worktree::tests::a_worktree_git_can_not_read_is_kept_when_its_files_were_to_be_committed`, `merge::tests::what_is_written_after_the_commit_keeps_the_worktree`). The non-test code of ide-agent did compile, as a dependency of ide-host.
- **`factory::review` and `factory::runner` tests compiled but were not run** (the changed one: `factory::review::tests::the_merge_is_read_from_the_remote_and_the_branch_goes`).
- No test for: the re-read before a transcript is removed; `merge_back` as a whole when the worktree has to stay; an ignored file whose metadata can't be read.
- No clippy, no whole workspace, not tried in the running app.
- Neighbours left: list below.

For the integrator, one at a time:
`cargo test -p ide-host --lib factory::` and `cargo test -p ide-agent --lib`

## The fault (line numbers of c9fdbe349, `crates/ide-host/src/factory/resources.rs`)
`finish_move` (1301-1314) looked once more at the folder that was moved aside with
`git::changed(..)` and brought it back only `if changed.is_ok_and(|files| !files.is_empty()) && !from.exists()`.
Deletion followed in every other case:
- `git status` could not start or exited non-zero (broken index, missing `.git`, `.git` leading nowhere): the `Err` counted as clean.
- There were changes, but something was at the old path again: deleted although known to be dirty.
- Late ignored files (`.env.local`) and late commits on no branch were not looked at.

Deleting was `git worktree remove --force` on Git's entry, then a recursive delete.
An error was let through because a deletion that had been cut off (`finish_moves`, next cleanup) leaves a folder Git can't read; nothing told the two cases apart.
The earlier check (`why_kept`/`in_use`) did treat errors as a reason to stay, so the fault was only in this last step.

Who gets there: `EffectKind::CleanUp` (runner.rs) after a pull request is merged, when the disk limit is reached or nearly so, and when the person asks; and any later cleanup that resumes the journal after a restart.

## The fix
- One check, `lost_with`, must positively answer "nothing": no uncommitted or untracked file, HEAD on a ref of the project, no ignored file that is the person's. An error, or any finding, moves the folder back (`bring_back`) and nothing is deleted.
- It uses `saved::needed`, which already existed and also refuses when Git answers for another checkout or was told not to look at a file (assume-unchanged, skip-worktree). The first check uses it too.
- After a good check the journal gets `checked: true`; only then does the deletion begin. So a cut-off deletion is still finished, without a check that can no longer work. Journals of the previous version have no mark: such a folder is checked, and brought back if that fails.
- If the old place is taken, the worktree stays aside, stays in the journal and is named with its path; each cleanup tries again.
- Window: the folder is checked under its new, unknown name, under the lock that lets one cleanup run at a time, right before the delete. What remains is a program holding an open file in it during those milliseconds.
- `git worktree remove` without force is NOT what deletes: it ignores ignored files, and refuses for the IDE's own `changelists.json`. The check above covers more. `--force` is now used only to drop Git's entry once the folder is gone.
- Ignored files: existing policy kept. Build output (`OUTPUT`), logs, `.DS_Store`, links, and files identical in the main checkout may go; any other ignored file keeps the worktree.
- A Git `index.lock` alone does not stop a cleanup: `git status` still answers correctly.

## Neighbours fixed
- `resources.rs without_workspace`: a worktree on a disk that is not connected counted as gone, after which the branch and hidden refs were removed. Now only "not found" with the parent of the worktrees folder present counts.
- `resources.rs same_content`: an ignored file whose metadata can't be read counted as a copy.
- `resources.rs compress`: a transcript written to while it was packed lost the new lines; it is read again first.
- `ide-agent worktree.rs remove_for_task`: with "commit first", a failing `status` counted as clean, nothing was committed, and the worktree was force-removed. The same fault. Now an error keeps it, also when something is written after the commit.
- `ide-agent merge.rs remove_worktree`: files written between the commit and the end of the merge were deleted. Now the worktree and branch stay; the merge stands.
- `review.rs forget_branch`: deleted whatever the branch was at by then. Now only at the commit that was checked.

## Neighbours left (c9fdbe349 lines)
- `factory/git.rs:448 drop_checkout` (callers mod.rs:341, landing.rs:121 and 289, runner.rs:2291, trying.rs:64 and 195, stage.rs:68 and 84, reviewing.rs:439) and `git.rs:415 detached`, `:434 moved`: every caller first saves or checks and stops on an error, but a file written between that and the forced removal is lost. Ignored files there are not saved.
- `ide-agent/src/worktree.rs:727 remove` (deleting a session with its worktree): forced, then a recursive delete if Git refuses, also for a locked worktree. The person chose to delete.
- `worktree.rs:863 remove_for_task` without "commit first": the dialog counts files when it opens; one written while it is open goes with the folder unmentioned. Needs the count in the command (IPC change).
- `worktree.rs:754 remove_owned_automation_worktree` with `require_clean`: not forced and stops on errors, but Git does not count ignored files.
- `worktree.rs:810, 885`, `merge.rs` after a merge: `branch -D` right after the check, not tied to the checked commit; a squash merge deletes without looking at commits made since.
- `factory/workspace.rs:101`, `versions.rs:443`: drop Git's entry of a folder that seems gone; on an unconnected disk the files stay but lose their link to Git.
- `committer/stage.rs:118`: across disks, copies and then deletes the original without comparing.
- `undo_start.rs remove_copy`: read, no fault; it already checks, marks and only then deletes.

## Tests
`cargo test -p ide-host --lib factory::resources`: **23 passed, 0 failed** (15.26 s; build 50m 56s under load). New:
- `a_worktree_that_can_not_be_checked_stays_and_is_tried_again` (broken index, no `.git`, `.git` leading nowhere; repaired, it then goes)
- `the_last_check_says_why_a_worktree_stays` (also late files, late ignored file, hidden file, late commit; build output still goes)
- `a_deletion_that_began_after_the_check_is_finished`
- `a_worktree_that_can_not_go_back_stays_aside_and_is_named`
- `a_worktree_out_of_reach_is_not_gone`

`cargo fmt --all` run; pre-commit hook passed.

## What a person notices
A cleanup that stops lists the worktree under **Left alone** with the reason, e.g. "It can't be removed now: It could not be checked: git ls-files: …". It is in the task's cleanup receipt and in the preview of the cleanup dialog. A cleanup of everything keeps no receipt in the record; there the next preview says it.
After Merge Back with a late file the message is only "Merged into main", without "removed the worktree"; the reason is in the log.
