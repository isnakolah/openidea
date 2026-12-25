# 10 commit-git

Nothing was built, tested, linted or formatted. Everything was only read against the code on disk. `rustfmt` will reflow long lines.

## Files (`crates/ide-host/src/factory/`)

- Changed: `git.rs`
- New, from the brief: `committer.rs`, `committer/{snapshot,stage,ask,own,tests}.rs`
- New, extra: `committer/{folder,diff,sheet,ignore,moves}.rs` (single files and the index · masked diffs · the sheet from Git · `.gitignore` lines · `recommit`)
- No text fragment: no page text.

## Checklist: what differs

- **Effort is not passed on.** A one-shot agent takes a model and a mode only. Only Claude is asked, because only there "no tools" is checked. Another provider in the team's setup falls back to Claude `sonnet`, then to one commit.
- **Discard, Move, their Undo and an Ignore line write files of the task's folder.** The checklist asks for it; the limit "only what a hook changed" says otherwise. Each write is only over a version that is kept.
- **A moved edit of the person's own stays in the folder too.** Its patch goes to the new task.
- **`commit_all`** has no production caller any more, so it is test-only and its checklist line has no object.
- **More than one commit under "one per hand-over"** is refused, asked again, then made one commit.
- **Files over 32 MB** are not read, so not saved on the hidden ref, unless the person included them. They stay in the folder.
- **A step commit with a secret** stays on the task's branch while the hand-over is held back. The branch leaves it with the next good hand-over. What keeps it here until then: follow-up 1, which needs changes in four files of others.
- **Commits of the person that a task starts from** are never rewritten, so a secret already in them stays.
- **Own changes:** what the agent used is noted for no task. Author, date and "run hooks" of the Commit window can be passed now, see "For package 35". A file with a secret is left out, without a question, until the person says "Not a Secret" (follow-up 7).

## For the integrator

- `mod.rs` and 08's calls (`recommit`, `forget`, `by_hand`) match on disk. 08's request is done: `Stage::open` calls `made::copy` before Git makes the copy.
- Order: `cargo test -p ide-host factory::git`, then `factory::committer`.
- Check first: `a_secret_reaches_nothing_that_is_kept`, `nothing_is_lost_wherever_it_stops`, `a_move_that_stops_loses_nothing_and_doubles_nothing`.
- Expected test changes elsewhere: a test that hands over uncommitted work and expects "Commit your work first" gets a commit now.
- **Before clippy:** wire `committer::may_leave` (follow-up 1). Until then it is unused and `-D warnings` fails on it.
- `CandidateFacts.files` leaves out `.gitignore` when only wanted lines were added, so the task's limits do not refuse it.
- Sheet paths are from the top of the repository, facts from the project's folder.
- `OwnCommitPlan` has to come back with every file it had, in `commits` or in `left`. Otherwise `create` says that the files changed.

## Requests

The four guards of follow-up 1 have to go in before this is used.

- **11, optional:** after "in their own words" on a held file, an unchanged second hand-over gets "This is still candidate A", because the sheet no longer says that it was held.

## Tests

All named in the brief and in the hand-offs are written, none was run. Interrupted: every step of a hand-over and of a move, by an error and by a panic. Follow-up 4 adds stops where nothing tidies up. **No test** for: a model that is not available, a hook that takes 20 minutes, Windows (`cmd /C` quoting of the commit line), a real agent.

## New host sentences

**Hand-over:** This session has no workspace of its own, so there is nothing to hand over. · {file}, line {n} holds a secret, so nothing was committed. The person decides about it first. Wait for their answer. · The files changed since they were read. Hand over again. · A merge, rebase or cherry-pick is not finished in this folder. Finish it or abort it, then hand over again. · This folder is on no branch. / This folder is on the project's own branch. Switch to the branch of the task, then hand over again. · The name of a file is no readable text. Rename it, then try again. · The merge with the project's branch can't be made anew. · There is no task #{id}. · The folder of #{id} is gone. · Nothing is sorted for #{id} yet. · This commit is not in the last hand-over.

**Before a push or merge:** An earlier commit on this branch holds a secret in {file}, line {n} / in its message. Nothing was pushed or merged. Hand over again, so that the commits are made without it.

**Making commits:** The project's {hook} hook refused the commit: · The project's {hook} hook took longer than 20 minutes and was stopped: · The commit could not be made: · The commit was not made as it was planned. · The commits could not be made. · {file}, line {n} got a secret while the commit was made. Nothing was committed. · The message of a commit holds a secret. Nothing was committed. · The new commits do not hold what was handed over: {file} is not the same. Nothing was changed. · The branch could not be moved. · The branch did not take the new commits, so it was put back. · A file that was just saved can't be read · The kept version of {file} can't be read

**Moves:** There is no hand-over any more. · There is no such move any more. · You changed {file} yourself. The factory never discards that. · No copy of {file} can be kept: it holds a secret, or it is too large. · There is no change any more that could be moved. · {file} was changed since, and that is not written over. The copy is kept. · {file} holds a secret. · {file} is too large to be read. · {file} has no change any more. · {file} is in a pushed commit, which stays as it is. · This commit is pushed and stays as it is. · A merge came after these commits, so they can't be made anew. · These commits have changed since you read them. Look again.

**Sheet:** 1 other file waits with it. · {n} other files wait with it. · Earlier commits hold a secret and are not kept: {subjects}. · {folder} is a repository of its own and was left alone. · You left it out · You changed it yourself · Holds a key · Holds a password · Named like a file of secrets

**Commit subjects:** Ignore {pattern} · Add / Change / Delete / Rename {file} · Add / Change / Delete / Rename {n} files · Merge {branch} · Change {n} files

**Own changes:** Choose at least one file. · {path} is in no Git repository of this project. · These files are in more than one repository. Choose those of one. · There is no Git repository here. · A merge, rebase or cherry-pick is not finished here. Finish or abort it first. · This checkout is on no branch. Switch to one first. · The project has no commit yet. Make the first one by hand. · These files have no changes. · The files changed since they were read. Read them again. · There is nothing to commit. · Two repositories of this project are at the same commit. Commit by hand here. · {file} holds a secret. Leave it out. · The message of a commit holds a secret. Write it without. · {file} got a secret while it was committed. Nothing was committed. · The author or the date of the commits holds a secret. Write it without. · Name the commits to take back. · These commits are not the last ones any more, so they stay. · These commits are pushed and stay as they are.

**The agent (log only):** No agent that can read this without tools is installed here · The agent could not answer · The agent took too long · The agent's usage limit is reached · The agent asked for more than it may do · The agent gave no answer

# Follow-ups

Again nothing was run. Changed for these: `git.rs`, `committer.rs`, `committer/{snapshot,moves,tests}.rs`.

## Follow-up 1: a commit with a secret that is still on the branch

**Not everything was guarded.** The check is new and in my file: `committer::may_leave(root, branch, pull_request, commit, not_secret)`. It reads the message and every file of every commit that is only here, also one that a later commit took out again. When it can't find out, the answer is no. **Nobody calls it yet: the four changes below belong to other packages.**

What holds today:

| Way out | What happens | Guard |
| --- | --- | --- |
| Push, open or update a pull request | `runner.rs` `open_pull_request` and `PushUpdate` push the commit of a candidate (`branch_at`), never the branch as it is. A candidate comes only from `hand_over` or `recommit`, whose commits stand on the floor, so a step commit is not in it. **Not covered:** candidates from before this version, and the person's own commits a task starts from. | **Missing: change A** |
| Merge, land | `landing.rs` `integrate` merges the commit of a candidate. Same gap. | **Missing: change B** |
| An agent runs `git push` | `permit.rs` refuses it, but the person can grant that very command, and it pushes the branch as it is. | **Missing: change C** |
| Hand-over while it is held back | `engine/work.rs` `handover` refuses (`commits::held_back`). | Is there |
| Diff of a candidate, the work, an edit, the sheet | `ops/factory.rs` masks all four (`mask_diff`). | Is there |
| Diff in the question about the pull request | `review.rs` `describe` is not masked. It goes to the record and the page. | **Missing: change D** |
| Diff of a merge conflict | `landing.rs` `merge` is not masked. It is kept as proof, shown on the page, and read by agents: `tools.rs` `evidence` masks only `diff --git`, and this one begins with `diff --cc`. | **Missing: change B** |
| Prompts | The Committer's question is masked (`diff::of`, `commits::question`). `prompts.rs` and `craft.rs` put no diff into a prompt. | Is there |

**Not closed by any of this:**
- The person can push the branch from a terminal or with the IDE's own Push.
- The IDE's ordinary views show files as they are: editor, Git log, and an agent's changes (`ops/agent.rs` `agent_changes`).
- An agent in the folder can read the file or run `git show`; what it reads is in its own conversation.

I would leave these as they are. Masking an editor or a diff that can be edited would write dots into files. That is the owner's decision.

**When the secret is in the person's own start commit,** a new hand-over can't help: those commits are never rewritten. The task then can't be pushed or merged until the person rewrites that commit or says that the value is no secret.

### Change A, `runner.rs` (08)

New beside `branch_at`:

```rust
    /// Refuses a commit that would take a secret along.
    async fn may_leave(&self, effect: &Effect, commit: &str) -> IdeResult<()> {
        let known = self.record_of(effect.task).await?.not_secret;
        let (branch, by_pull_request) =
            self.factory.read(|s| (s.delegation.branch.clone(), review::by_pull_request(s))).await?;
        let (root, commit) = (self.places.root.clone(), commit.to_owned());
        super::blocking(move || committer::may_leave(&root, &branch, by_pull_request, &commit, &known)).await
    }
```

In `open_pull_request` and in the `PushUpdate` arm, directly after `let (branch, commit) = self.branch_at(effect, candidate).await?;`:

```rust
        self.may_leave(effect, &commit).await?;
```

There it comes before `went_out`, so a refusal does not say that something may have arrived.

### Change B, `landing.rs` (11)

`integrate`: add `record.not_secret.clone()` to the tuple that is read, as `known`. After `if let Some(found) = already { … }`:

```rust
    let (root, target, commit) = (places.root.clone(), branch.clone(), candidate.commit.clone());
    let look = super::blocking(move || super::committer::may_leave(&root, &target, false, &commit, &known));
    if let Err(e) = look.await {
        return Ok(EffectOutcome::Rejected { reason: e.message, proof: vec![], conflict: false, files: vec![] });
    }
```

`merge`: `let diff = ide_factory::secrets::mask_diff(&git::text(stage, &["diff", "--no-ext-diff"])?);`

### Change C, `permit.rs` (05)

In `command`, in place of `if self.granted("Run", line).is_some() { return Ok(()); }`:

```rust
        let whole = self.granted("Run", line).is_some();
        if whole && !line.contains("push") {
            return Ok(());
        }
```

In its loop, after `let simple = names.follow(simple);`:

```rust
            self.may_push(&simple)?;
            if whole {
                continue;
            }
```

New:

```rust
    /// Also with the person's word no secret in an earlier commit leaves with a push.
    fn may_push(&self, simple: &Simple) -> Result<(), String> {
        let words = unwrap_runner(&simple.words);
        let git = words.first().is_some_and(|w| w.rsplit(['/', '\\']).next() == Some("git"));
        if !git || !words.iter().any(|w| w == "push") {
            return Ok(());
        }
        let task = self.task.and_then(|id| self.state.tasks.get(&id));
        let known = task.map(|t| t.not_secret.clone()).unwrap_or_default();
        let (at, branch) = (&self.ground.worktree, &self.state.delegation.branch);
        let by_pull_request = super::review::by_pull_request(self.state);
        super::committer::may_leave(at, branch, by_pull_request, "HEAD", &known).map_err(|e| e.message)
    }
```

Known limit: it looks at `HEAD`. A granted push that names another branch is not looked at.

### Change D, `review.rs` (02)

In `describe`, before the text is cut: `let mut diff = ide_factory::secrets::mask_diff(&git::text(root, &["diff", "--no-ext-diff", "-M", base, commit])?);`

### Test

`a_push_is_refused_while_a_commit_holds_a_secret`: the two calls of change A one after the other, against a bare repository in a folder. Refused for a file and for a message, with the whole sentence, and nothing arrives. After the next hand-over the push arrives. **It does not go through the runner**, because the runner is not wired. 08 should add one that does.

## Follow-up 2: Git older than 2.38

- `git::version` reads the installed version where it is needed (`snapshot::floor`). A version that can't be read counts as old.
- **With an older Git nothing is refused.** `snapshot::merged_tree` then merges file by file in a temporary index (`read-tree -m --aggressive`). Where both sides changed a file, the project's version goes in, and the task's change to it becomes part of the new commit. That commit shows more, and the files are the same in the end.
- It is part of the first step. An error there comes before anything has changed.
- Tests: `a_version_is_read_from_what_git_says` (Apple, Windows, unreadable, order) and `a_merge_is_made_anew_with_any_git` (both ways on the same history; the new way only where the installed Git has it).

## Follow-up 3: the Committer's tokens

**Confirmed for tasks: there is one agent call, and it is counted.** Grouping, "either way" and the subjects are one question.

- The call: `committer/ask.rs` `Agents::try_one` (`agents.create`), only from `committer.rs` `group` (`ask.ask`).
- The count: `Agents::used` collects each session, also one that failed or gave no usable answer. `group` hands them on before it looks at the answer or at a cancel. `note_use` calls `usage::settled` and `usage::note`, with role Committer, the task's number and state Building.
- `recommit` asks no agent.
- Test, made stronger: `what_sorting_uses_counts_for_the_task`. One answer that can't be used and one good one leave two entries for the Committer.
- **Not counted:** sorting the person's own changes (`own::plan`) belongs to no task, so its use is dropped. A session with no turn that began leaves no entry. No test covers `Agents::used` with a real agent.

## Follow-up 4: stopped, then opened again from the disk

`World::cut_off` stops inside a step and drops the work, so nothing after it runs and nothing tidies up. `World::restart` then drops the factory and opens it again from its database.

- `a_hand_over_goes_on_from_what_is_on_the_disk`: after each of the 8 steps, and once more after the sheet is written. Looks at the saved ref, `made.json`, the copy and the record. Then: every file in exactly one commit, one line in `.gitignore`, the folder unchanged.
- `a_moved_file_goes_on_from_what_is_on_the_disk`: after the copy, after the patch, after the folder, and after the record but before the effect ended. Then: one new task, one patch, and the patch brings the change back.
- `a_move_between_commits_goes_on_from_what_is_on_the_disk`: Include and Leave Out after each of 6 steps. Then: one new candidate.

**Found and fixed while writing them:** a computer that stopped after the branch had moved, but before the index had, left the index behind when an Include, Leave Out or message was run again. `moves::carry_out` sets it now.

**Still open:** a stop between "index" and "folder" during an Include loses the copying of what a formatting hook changed. The commit has it, and the folder shows the file as changed until the next hand-over. No work is lost.

**What these tests can't show:** a stop in the middle of one Git command or one file write, and a power cut. Files go through `write_atomic`, refs through Git.

## Follow-up 5: the temporary `commit-<task>` copies

Changed: `committer/stage.rs`, `committer/tests.rs`. The call is `saved::keep` of package 08.

- **Before every removal:** after the commits, at the start of the next hand-over (a copy that a crash left), and when a task is cleaned up. **Also before each commit** in the copy, because that begins with a reset.
- `keep` gets the copy's own commit as known, because that commit is on no branch. This keeps `keep`'s lock and its "the same only once", which `needed` and `save` alone do not have.
- **A copy that can't be saved is moved as a whole**, see follow-up 6.
- When a commit fails, what the Committer itself had put into the copy is taken out first, so a refusing hook does not fill `recovered/` with the task's own work.
- **Can be saved without being the person's:** what a hook or an installation changed in other files of the copy. The same content is kept once.
- What is saved file by file is only logged (as for `check-*`).
- **Not covered:** files that Git ignores (as in 08), and a commit somebody makes by hand inside the copy.
- Tests: `what_somebody_wrote_beside_the_commits_is_saved_first` (before a commit, after it, after a crash), and more in `a_hook_that_refuses_leaves_everything_as_it_was`.

## For package 35

**Nothing here was compiled or run.** `src/bindings.ts` has to be regenerated. The command is unchanged: `factoryCommitCreate(plan, request)`. All new fields are on `OwnCommitPlan` (`crates/ide-factory/src/model.rs`, 01's file: these four fields and one enum are all I changed there). `ops/factory.rs` did not need a change.

### Set by the page before `factoryCommitCreate`

| Wire name | Type | Meaning |
| --- | --- | --- |
| `author` | `string \| null`, optional | `Name <mail>`. Missing, `null` or blank: the configured user |
| `authorDate` | `string \| null`, optional | The string that the ordinary commit sends as `authorDate`. Missing, `null` or blank: now |
| `runHooks` | `boolean \| null`, optional | Only `false` leaves out pre-commit and commit-msg. Missing or `null`: they run |

- `factoryCommitPlan` always answers `null` for these three.
- They go into the same `CommitOptions` as in `vcs_commit`, for every commit of the plan. When Git refuses one, no commit stays and what was staged is staged as before.
- With the hooks off, the commits are still looked through for secrets.
- **Sign-off stays as it is:** the page writes the line into each message. There is no field for it.
- To do in `sortCommitStore.ts`: remove the last two reasons in `choose()`, and send `{ ...edit.plan, commits, author: author.trim() || null, authorDate, runHooks }`.

### Why the plan is one commit

`fallback`: `CommitFallback | null`, optional. It is only set when nobody sorted the files.

| Value | Meaning |
| --- | --- |
| `notInstalled` | Claude is not installed |
| `notSignedIn` | Claude needs the person to sign in |
| `noAnswer` | No usable answer: also too late, usage limit reached, or another error |

- `null` when Claude itself chose one commit, and when no file is left to commit.
- **How `notSignedIn` is known:** `ide-agent` has no typed kind for it. The host looks for the sentence `ide-agent` itself writes, `{name} needs you to sign in.`, in one place (`ask.rs`, `wants_sign_in`). `loginHint.ts` does the same. If that sentence changes, the page gets `noAnswer`. A field on `AgentTask` would be better; that is outside my files.

### Tests

- `own.rs`: `the_persons_author_and_date_are_on_every_commit`, `an_author_or_date_that_cannot_be_used_makes_no_commit`, `hooks_run_unless_the_person_leaves_them_out`, `one_commit_because_nobody_sorted_says_why`, `a_plan_without_the_newer_fields_is_still_read`
- `ask.rs`: `a_missing_sign_in_is_told_from_other_errors`
- Not tested: a real Claude that is signed out or not installed.

New host sentence: `The author or the date of the commits holds a secret. Write it without.`

## Follow-up 6: a leftover copy never blocks a hand-over

Changed: `committer.rs` (`Bench::clear`, `notice`), `committer/stage.rs` (`clear`, `set_aside`, `copy_whole`), `committer/tests.rs`.

- A `commit-<task>` copy that `saved::keep` can't save, or that is no usable checkout, is renamed to `<factory data>/recovered/commit-<task>` (`-2`, `-3` when taken). Then a fresh copy is made and the hand-over goes on. The same happens after the commits.
- **On another disk** a rename is not possible: it is copied, and only then removed.
- **Git's lock:** a crash while Git makes the copy leaves it locked on Git's list, and Git then refuses a new one there. It is unlocked first.
- **During the commits** a copy that can't be saved is copied as a whole before the reset. This is only logged.
- **History:** a notice by `Factory`, which the page shows in the task's history already. When the copy is cleaned up with the task, it is only logged.
- **Refused only when the move fails.** For a move between commits the reason is on the sheet.
- **A moved folder is not a checkout any more.** All its files are there, but Git no longer knows it, so what was only staged in it can't be listed with Git.
- Tests: `a_folder_a_crash_left_is_moved_and_the_hand_over_goes_on` (locked and without `.git`), `a_folder_that_cannot_be_moved_refuses_the_hand_over`, `a_copy_that_cannot_be_saved_does_not_stop_its_commits`. Not tested: another disk.

**For the integrator, the kind of 08:** it is neither in `saved.rs` nor in 08's report yet, so it is not applied. Two places need "a temporary copy of the factory", both in `committer/stage.rs`:
1. `keep`: the new argument of `saved::keep(data, top, &known)`. Without it this does not compile once 08 has changed the call.
2. `set_aside`: mark `to` with the kind before each of its two `Ok(to)`. Until then such a folder has no marker and no `about.json`, so a cleanup has to leave it alone.

New host sentences: `A temporary folder for the commits could not be saved file by file, so all of it was moved to {folder}.` · `The folder {folder} is left over from earlier commits and could not be moved to {folder}: {why}. Move it somewhere else yourself, then try again.` · `{file} can't be copied`

## Follow-up 7: "Not a Secret" for the person's own file

As package 35 wrote it, in `own.rs` and without a new field, with **one difference:** the answer counts for that file only. 35's code put the findings of all files together, so the same value in a second, unmarked file would have gone in too.

- The page sends the file in `commits` and once more in `left`, with `decision: "included"` and the `secrets` of the plan.
- Without that entry, or with a finding that is not in it, the file is refused: `{file} holds a secret. Leave it out.` A file changed since the plan is refused as before (`outOfSync`).
- The look at the finished commit uses the same answer, so a value that a hook adds is still refused and no commit stays.
- The value is in no answer and no error. The committed file has it, as the person decided.
- Tests: `a_file_the_person_says_holds_no_secret_goes_in`, `no_secret_is_said_of_one_finding_in_one_file`, `a_hook_cannot_add_a_secret_to_a_marked_file_or_tell_the_value`.

No new host sentence.

## For package 35: why the commits were refused

No sentence has to be matched any more. The error of `factoryCommitCreate` carries it in `data`, the way other errors of the IDE do (`trashUnavailable`, `pushRejected`). `call` throws it as `IpcError`:

```ts
{ kind, message, data: { type: "commitRefused"; why: CommitRefusal; file: string | null } }
```

```ts
if (error instanceof IpcError && error.data?.type === "commitRefused") { error.data.why; error.data.file; }
```

| `why` | `file` | `kind` | When |
| --- | --- | --- | --- |
| `secretUnanswered` | its path | `invalidInput` | The file holds a finding without "Not a Secret" |
| `secretAdded` | its path | `invalidInput` | A hook put a secret in while it was committed |
| `secretInMessage` | `null` | `invalidInput` | The message of a commit holds one |
| `secretInAuthor` | `null` | `invalidInput` | The author or the date holds one |
| `changedSincePlan` | `null` | `outOfSync` | The files, the branch or its commit changed, or a merge or rebase began |
| `nothingToCommit` | `null` | `invalidInput` | The plan has no commit |
| `twoRepositories` | `null` | `invalidInput` | Two repositories of the project are at the same commit |

- `file` is the path as in the plan (`SheetFile.path`), from the top of the repository.
- **`changedSincePlan` names no file:** the plan has one digest for all of them, so the host can't tell which one changed.
- **`data` is `null`** when Git or a hook refused, or it was cancelled (`kind: "cancelled"`). Then `message` has the output.
- The sentences are as they were. `factoryCommitPlan` has no such detail; `factoryCommitUndo` has it only as `twoRepositories`.
- To do in `sortCommitStore.ts`: replace the pattern near line 422 with `why === "secretUnanswered"` and `file`.

**Changed outside my files:** `crates/ide-core/src/error.rs`, one variant of `ErrorData`, the enum `CommitRefusal` and a test. That type is where the crate's errors carry such a reason. Regenerate `src/bindings.ts`.

Tests, not run: `a_refused_commit_says_why_and_which_file` (`error.rs`); in `own.rs` `a_refusal_about_no_file_says_why_too`, and the kinds in `a_plan_holds_only_for_what_was_read`, `a_file_the_person_says_holds_no_secret_goes_in`, `no_secret_is_said_of_one_finding_in_one_file` and `a_hook_cannot_add_a_secret_to_a_marked_file_or_tell_the_value`. `twoRepositories` has no test.

## Gap round

Nothing was run: no cargo, no test, no formatter. Whether this compiles and whether the tests pass is not known.

**Git hooks in Sort and Commit: not a bug in the product, the test helper was wrong.** Read from `OwnCommitPlan.run_hooks` to `git commit`: `create` asks for trust, `Project::with_repo_recorded` takes the repository from `repos()` or `worktree_at()`, and both call `set_execution_allowed(is_trusted)`. The commit is then a plain `git commit`, with `--no-verify` only when the person unticked the box. The helper `make` in `own.rs` opened its own `Repo` and never granted that. A `Repo` without it is in restricted mode, and `ide-vcs` then passes `-c core.hooksPath=` (`cli.rs`, `RESTRICTED_CONFIG`), so no hook ran. The helper grants it now. This is a reading of the code: a tester should confirm it once in the app.

- "Run Git hooks" off leaves out pre-commit and commit-msg, as the Commit window does (`--no-verify`). A post-commit hook still runs, in both. I kept that; test in `hooks_run_unless_the_person_leaves_them_out`.
- New: a commit-msg hook that puts a secret into the message is refused too. Before, only files were looked at after the hooks. Test `a_hook_cannot_add_a_secret_to_a_message`.
- New: when a post-commit hook makes a commit of its own, that one is taken back as well (no test).
- Test `every_hook_runs_once_for_each_commit`: pre-commit, commit-msg, post-commit, in this order, for each of two commits.

**`a_secret_reaches_nothing_that_is_kept`:** the shared state is inside `tracing`. While the process has a single dispatcher, the thread that first reaches a log line decides for all threads whether that line is wanted (`has_just_one` in `tracing-core`). A thread of another test has no dispatcher and turns the line off, and then the log lacks "the Committer's question". The test keeps a second dispatcher alive and rebuilds the cache. Found by reading, not reproduced.

- **C1, my half: closed.** `hand_over` asks `versions::by_hand` once it has its turn, and again after the copy is made. `put_away` asks right before a Discard or Move. A Discard is refused while `knows_whose` says no. A Discard that was cut off after its copy still ends after a restart; if the file turns out to be the person's, what is gone already comes back first. Through `Running`: `what_the_person_saves_during_a_turn_is_theirs_at_the_hand_over` (a, b, and the engine's refusal), `a_file_saved_a_moment_ago_is_not_discarded` (c), `nothing_is_discarded_while_nobody_can_tell_whose_it_is`. With an injected answer: `whose_a_file_is_is_asked_again_before_it_counts`, `a_discard_that_was_cut_off_ends_after_a_restart`.
- **C2, my half: closed.** `sheet.rs`: `holds()` never offers Discard; `taken_out()` gets whether a copy can be kept, from the file's size in the folder. `snapshot.rs` uses `LARGEST_COPY`. 09's hole (a file over 32 MB that the person changed): `committer::check`, called in `factory_act` before anything is recorded, refuses `CommitMoveToTask`. `LeftFile` has no new field. The Committer's own question ("move" as an answer) does not pass `check`; there `put_away` refuses and the record takes the move back. Test `what_has_no_copy_is_neither_discarded_nor_moved`.
- **C3: closed for the sheet, the question, the candidate, the work, the edit by hand and the pull-request question.** `diff.rs` `masked(dir, diff)` (`committer::masked_diff`) reads both sides of every file whole, by the object names in the diff, or from the folder where Git has not stored the new side. It looks at every file, not only at those with "PRIVATE KEY", because 09's helper also knows values whose name is above the hunk. Callers: `of()`, `ops/factory.rs` (three), `review.rs` `describe`. Tests `a_private_key_changed_in_its_middle_is_in_no_diff`, two in `diff.rs`. `describe`, the edit diff and the work diff have no test of their own for this.
- **C6: closed.** The index is always put back, and the error is the first one, with how many commits stay. When some stay, their files are unstaged after that, or the old index would stage taking them back. The typed reason is dropped then, so that the page shows the host's sentence and not "Nothing was committed". Tests `a_commit_that_cannot_be_taken_back_is_told_with_the_reason_of_the_failure` (a hook refuses the second undo), `what_is_left_of_a_try_is_said`. An app that is killed in the middle still leaves the first commits.
- **B8, my half: closed.** Both ways a folder is set aside are checked for the mark: `a_folder_a_crash_left_is_moved_and_the_hand_over_goes_on`, `a_copy_that_cannot_be_saved_does_not_stop_its_commits`.
- **C8, my half: closed.** `two_repositories_at_the_same_commit_are_refused`. The choice is now `only()`, over a list of repositories.
- **An Include that stops between index and folder: closed.** The copy made before it names the move. When it runs again and its commit is there, the folder gets the commit's version, only where the file is still exactly what was handed in. Test `an_included_file_gets_what_a_hook_made_of_it_after_an_interruption` (four steps, with and without an edit in between).

### Other places found, not changed
- **05, `tools.rs`:** the diff an agent gives with a question (about line 1190) and a stored diff shown as proof (about line 1727) use `mask_diff` alone, and so does **`cli.rs`** (about line 644). For the first two, `committer::masked_diff(root, &diff)` fits when the diff came from this repository.
- **08, `find_edits`:** a file that was committed when the turn ended and that the person then leaves out is open and not in the list of the agents' files. By my reading, after two minutes the look calls it the person's edit, and Discard is then refused although it was the Builder's.
- **`plugins/mod.rs`** (about 5331 and 5361): two more tests that set a `tracing` dispatcher. They can have the same problem.

### For the integrator
- `cargo fmt`; tests `factory::committer` in `ide-host`, once alone and once in the full run.
- Outside my files: `ops/factory.rs` (three diffs, one line in `factory_act`), `review.rs` (one line). `git.rs` `contents`: an ambiguous short name counts as missing.
- No type changed, so no new bindings from me. No page text changed, so there is no `text2/committer.*`.

### For testers
- After a restart, Discard is refused until an agent has finished a turn in that task's folder. The order asks for this. A person who comes back in the morning and presses Discard meets it: is it too strict? Leave Out and Move still work.
- Sort and Commit with a pre-commit hook that fails, with the box ticked and unticked.

### For the translation table
- The factory can't tell now whether you changed {file} yourself, so it is not discarded. It can again once an agent has finished a turn in this task's folder.
- The message of a commit got a secret while it was committed. Nothing was committed.
- 1 commit stays on the branch.
- {n} commits stay on the branch.
- What was staged before could not be staged again.

The last three stand on a line of their own after the reason of the failure, which may be the output of a hook. "{file} got a secret while it was committed. Nothing was committed." stays; when commits stay, its second sentence is missing. "{file} is too large to be moved to another task." is 09's.

### For the docs
- Discard is not possible for a file that holds a secret, for one over 32 MB, for one the person changed, and after a restart until an agent has finished a turn in the task.
- "Run Git hooks" off leaves out the hooks that can refuse a commit (pre-commit, commit-msg). A post-commit hook still runs.
