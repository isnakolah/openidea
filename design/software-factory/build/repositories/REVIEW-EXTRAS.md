# Extras for wave 1: faults from a code review of the factory, approved by the owner for fixing

These were found by READING the code (a review, a second reader, and the coder of the clean-up fix); none was run. They live in files that wave-1 packages own, so each goes to the owner of its file. **Verify each in the code as it is today before fixing** (line numbers are of 24 Dec at `c9fdbe349`; the checkout has moved); where one is wrong or already fixed, say so. Each fix gets a test that would fail on the old code. If a file named here is not in your package's "Owns" list and no other package owns it this wave, it is yours for this fix; if another package owns it, put the exact change in your report instead.

H = `crates/ide-host/src/factory/`, F = `crates/ide-factory/src/`, U = `src/features/factory/`.

## For 1A (record and engine)
- **Include skips the access check for later changes.** Include is remembered by path on purpose (`F/state.rs:405-407`), but it also skips the access check for later changes to that file (`F/engine/work.rs:1976`). Decided: an Include counts only for the exact content the person saw (remember a hash of the content with the path); a later, different change to that path goes through the access check again, and "you changed it yourself" is overridden only for that exact content.
- **Set Aside does not stop a push that is already queued** (`F/engine/work.rs:1668`; host side `H/runner.rs:1351-1390`, owner 1B: agree through the contract: the engine records the push as withdrawn; the runner checks before pushing). A task set aside sends nothing out.
- **Including many files at once stores a full copy of the commit sheet for each file** (`F/engine/commits.rs:718-733`): store it once.
- From 1C's report (`repositories/reports/1C.md`, section for 1A): `limits::room` adds `elsewhere` only for CPU and memory; the `waits_in_line` change; planned cards use `line::all_at_work`.

## For 1B (places per repository, the runner)
- The runner's half of **Set Aside stops a queued push** (`H/runner.rs:1351-1390`).
- From 1C's report (`repositories/reports/1C.md`, section for 1B): the exact wiring text for `mod.rs`, `runner.rs`, `resources.rs` (`Line::let_in` is gone on purpose; no start may skip the machine's count), and the double counting in `resources.rs`.
- The clean-up fix (`../factory/reports/safety-delete.md`) is in `resources.rs` now: keep its rule when you make places per repository: nothing is deleted without a positive check just before; a failed check means stop.

## For 1E (pull requests by id, reviews by commit)
- Already in your package: pull request lookup by branch name that accepts a merged one (`H/review.rs:154-158`, `crates/ide-azure-devops/src/api.rs:150`); the review vote posted by pull request number landing on newer commits (`F/engine/reviewing.rs:260, 486-492`; `H/reviewing.rs:396`). Add the sequence test: a second task on the same ticket, the old pull request merged and its remote branch gone, must open a NEW pull request and never report the old one as open.

## For 1F (the window forgets the right things)
- Already in your package: ticket history cached by key only (`U/task/workHistory.ts:40-44`); details keyed by task number and drafts not cleared when the project changes (`U/store.ts`).
- **Undo for limits writes back the whole old limits object**, so it can revert someone else's later change (`U/manage/changeLimits.ts:65`): Undo puts back only the fields that change set, and only if they still hold the value the change gave them; otherwise it says what it could not put back.

## For 1G (the rest of the host)
- **The Committer accepts any branch the task folder is on**, except the project's own, and rewrites its unpushed commits (`H/committer/snapshot.rs:64-74, 611-617`; the old tip is kept on a hidden ref unless its commits hold a secret). With the task's place now defined by the contracts (repository + worktree + pull request id), the Committer works only in the task's own worktree and refuses, with the reason, when what is checked out there is not what the task's record says it works on (the person may have moved it to a branch of their own: follow the contract for that case; never rewrite commits the factory did not make).
- **The Committer rewrites the branch before the engine checks that the member still holds the task** (`H/tools.rs:908-914`): check first.
- **A handover resets the whole Git index**, so a staged version that differs from the file on disk is lost (`H/committer.rs:903-934`): keep what the person staged (reset only the paths the Committer itself staged, or save and restore the index).
- **Access rules are checked at handover and not again before landing** (`H/landing.rs`): check again on the merged result before it lands; a rule that would now refuse stops the landing and is told like other refusals.
- **`H/git.rs:448 drop_checkout`**: its callers save or check first, but a file written between that and the forced removal is lost. Same rule as the clean-up fix: check and remove under the place's lock, positive check just before, never force on an unknown state. The other deletions left open are listed in `../factory/reports/safety-delete.md` ("left"): take those in your files.
