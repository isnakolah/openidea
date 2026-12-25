# 11 commit-engine

Nothing was built, tested, linted or formatted. Everything below was only read against the code on disk.

## Files

- New: `crates/ide-factory/src/engine/commits.rs`, `crates/ide-factory/src/engine/commits/tests.rs`
- Changed: `crates/ide-factory/src/engine/{work,team,decide}.rs`, `crates/ide-factory/src/change.rs`, `crates/ide-host/src/factory/landing.rs`

01's calls and names on disk were matched; no name differs from the brief. Added to the public API: `commits::{stopped, reminder, patch_file}`.

## Checklist

All lines are written. Where the result is not exactly the line:

- **"2 commits. The checks run" is stored, but the board does not show it** until 01 changes `view.rs` (request 1).
- **`waiting_out` answers file names** (as in C2). The full sentence is `commits::reminder(state, task) -> Option<String>`.
- **Either-way wording** is composed from the file's `why`; the canvas sentence can't be derived from the record. A `why` that starts with a question ("Keep …? It stops …") is used as the question.
- **Picture against source:** the picture's history says "5 left out"; the source and the checklist say "2 commits, 3 files". The latter is built.
- **An old record that lands with its own files** has no new test: the existing `with_own_files` tests cover it.
- **No Undo** for: the answers about a held-back secret; anything after the push or in Done; a move whose new card has started.
- The -1100 and -900 pictures were not looked at. This package has no UI.

## Requests

1. **01, `engine/view.rs`, `line()`, Testing arm:** `if parts.is_empty() { "Being tried out.".into() }` → `if parts.is_empty() { stored("Being tried out.".into()) }`.
2. **10, how a move is carried out**
   - All `SheetMove`s of one action share one id. A message change has `path` = the commit id and `decision: Included`; the new words are already in `sheet.commits`.
   - Taking back has the id `undo-<id>` and the reverse decision: `LeftOut` undoes include, discard and move; `Included` undoes a leave-out.
   - For `Moved`, write the change to `commits::patch_file(move_id)` in the factory's data folder **before** `committed`. The new card waits ("Its change is being moved here.") until then.
   - `committed` needs the real new commits and left files in `sheet`, and `facts` whenever the commit changed.
   - A held-back sheet names the file in `left` with reason `Secret` and its `secrets`; otherwise `sorted` refuses it.
   - When a sorting fails or is cancelled, call `commits::stopped(c, task)`.
3. **08**
   - Run `Recommit`s of one task one after another, never beside its StartWork, merge or push.
   - `runner.rs` near line 1178 turns the failure of an interrupted effect into `Unclear`. For `Recommit` that asks the person and leaves the move unfinished. Answer `Failed` or `Done` after looking at the branch.
   - Use `commits::reminder` before a pull request.
4. **06/08/28:** call `landing::keep_own_files(root, own)` when a setup starts and when the setting changes. Otherwise the status is only clean from the first landing on. It is idempotent. Files already in the history stay tracked.
5. **03:** an include or leave-out after the hand-over makes a new candidate letter, so Health counts it as one more hand-over.
6. **28 and others:** the Committer's `m.task` is always `None`. Who has a card is in `card.people`.

## For the integrator

- Needs 06's Committer in `default_team()` (on disk now, `TEAM_EDITION` 3).
- Expected test changes: tests that count members or roles, index `team`, or list the names of a new team find one more ("Committer", after the Builders).
- `rustfmt` will want to reflow parts of the new files.
- Riskiest to check first: `engine::commits::tests`, `engine::scenarios`, `engine::tests`, `factory::landing::tests`.

## Tests written, not run

- **`commits/tests.rs`:** sorting to ready · one message, two names · a cut-off sorting · **two hand-overs of a task count as two in Health** · either way with its three answers and own words · held back with both answers · several secrets in a file · every move with Undo before the host began, after a Tester started, while the Builder has it, before the push (the pull request waits for it), after the push (refused) and in Done (refused) · refused moves · message keeps the checks, include does not · old team gets one Committer, once · never none or two.
- **`landing.rs`:** a new project lands without its own files and with a clean status · back to InHistory · two projects in one repository.

## New host sentences

`{n}` number, `{f}` file name or "3 files", `#{id}` task, `{from}` ticket key or `#{id}`, `{k}` key/password/token.

**Card lines and holds**
- Sorting {n} changed file(s)
- {n} commit(s). The checks run
- Adding {f} · Adding {n} files · Leaving out {f}
- Moving the {k} out of the code
- Taken out of {from}
- Its change is being moved here.
- Its change is back in {from}.
- The person has answered.

**Committer's messages**
- {n} commit(s), {n} file(s) · {n} commit(s), {n} file(s). Nothing left out
- Left out {n} files, among them {a} and {b}. None of them is needed here.
- Left out 1 file: {a}. It is not needed here. (`{a}`: "a {k} in `x`", "your edit in `x`", "`x`")
- {f} could not be included / left out / discarded / moved to a task of its own / put back. {why}
- The message could not be changed. {why}
- @Tester Candidate {X} is ready. (known sentence, new author)

**Messages to the Builder**
- @Builder There is a {k} in `{f}`, line {n}. Move it to `.env.local`, see that Git ignores that file, read it from there and hand over again. Never write the value in a message or a commit.
- @Builder The person says that `{f}`, line {n} holds no secret. Hand over again.

**Questions**
- Keep the change in {f} for everyone? — `{f}`: {why}. Everyone who works on the project gets it. No check needs it.
- `{f}` was changed too. (when there is no why)
- Leave It Out · Include It · Move to Its Own Task
- Move this {k} out of the code? — `{f}` holds a {k} on line {n}. It is in no commit. The test/The code can read it from `.env.local`, which Git ignores.
- Move It to .env.local · Not a Secret

**What the person did**
- Included {f} · Left out {f} · Discarded {f} · Moved {f} to #{id} · Changed the message of a commit · Said that {f} holds no secret
- Undone: {one of these} · Undone: Moved {f} to a task of its own

**New card**
- Reformat / Add / Delete / Rename / Change {f} (and ", from {from}" when the title is taken)
- A change that was in the way of {from} gets its own place.
- The change is in, and nothing else changes

**Next steps and reminder**
- It goes in with the next hand-over.
- The Committer adds a commit, then a Tester starts again.
- #{id} starts with this change when its turn comes.
- 1 file still waits for you: {f}. It is not in the pull request. / {n} files still wait for you: {f}. They are not in the pull request. (without pull requests: "in what is merged")

**Errors**
- #{id} is not being built now. · #{id} waits for the person's decision. · #{id} waits for your answer first.
- A hand-over is held back only for a file that holds a secret
- #{id} is done. Its commits stay as they are. · #{id} is set aside. Take it back first.
- Nothing is sorted for #{id} yet. · The Committer still sorts #{id}. Try again when it is done.
- The commits of #{id} are pushed and stay as they are. Files can still be included. · This commit is pushed and stays as it is.
- Name at least one file · {f} is being moved right now. Try again when it is done. · {f} is not in the last hand-over of #{id} · {f} is in #{id} now. · {f} is discarded already. · {f} waits for your answer first.
- {f} is in a commit already. · {f} is in a commit. Leave it out first. · {f} holds a secret. It goes in only when you say that it is none. · {f} holds a secret and is in no task.
- Nothing of #{id} would be left. Set it aside instead. · You changed {f} yourself. The factory never discards that. · {f} can't be discarded here.
- #{id} is being built right now. Its next hand-over gets new commits. · These commits have changed since you read them. Look again. · A commit needs a message · This message holds a secret. Write it without.
- Nothing in this file is held for a secret. · This file has changed since you read it. Look again. · Name the values that are no secrets
- This can't be undone any more. · #{id} has started with this change. It can't be undone any more. · The new task is gone
- The Committer is at it right now. Try again when it is done. · The Committer has #{id} right now. Try again when it is done. · The Committer has #{id}. Then a Tester takes it. · #{id} is being pushed right now. Try again when it is done.
- There is one Committer: every hand-over goes through it · The Committer starts anew at every hand-over. There is nobody to replace. · The team needs a Committer

## Follow-up from 08: the project's own commands

- **Tests:** `landing.rs` takes `ide_factory::files::commands(&places.root).tests` first, else `checks::suite` on the merged copy as before (`suite_line`). It is read in the project's folder, never in the copy, so a candidate can't change how it is tested. Test written, not run: `the_merged_result_is_tested_with_the_agreed_command`.
- **Build:** see the next section.
- **`keep_own_files`:** confirmed in 08's code. `factory/mod.rs` (`activate`) calls it with `(&places.root, own_files)` for `KeptOut`, and `undo_start.rs` with `(root, OwnFiles::InHistory)`. Both match `(&Path, OwnFiles) -> IdeResult<()>`. Request 4 is done for the start; 28's change of the setting is still open.
- **05:** `tools.rs` still calls `checks::suite` in two places (near lines 1293 and 1360). Not my file.

## Follow-up: landing builds before it tests

Decided by the coordinator. Only `landing.rs` changed (`Merged::check`, `Checked`). Nothing was run.

- **Order:** merge in a copy, a game's play tests, packages, the agreed build, the tests. With an agreed build the copy is always made anew, so what a cut-off try built can't stand in. The command is read in the project's own folder.
- **The build fails on the merged result (twice):** the branch as it was is built in a new copy, with its packages. This is done even when setup remembers that it worked.
  - The branch builds: the candidate goes back, with the build's own sentence and log. No test is run.
  - The branch does not build either: the landing ends as `Failed`, says that the branch does not build, and is tried again by itself. The candidate keeps its checks and does not go back. After three times the Lead is told, as for every failing merge.
  - The build can't be run on this computer (exit 126, 127, or killed): `Failed`, tried again.
- **The merged result builds, its tests fail, the branch did not build before:** its tests could not run, so the candidate is not blamed and lands. This is what landing already did when the tests failed before too.
- **A build that fails once and then passes** goes to the log only. `unsteady` tells the Lead about a *test* that can't be relied on.
- **Cancelling** ends the build and its whole process tree, and nothing lands.
- **Without an agreed build** landing does what it did.
- **`rejected` in `work.rs`** still begins with "It worked alone and failed together with the rest of the product: ", then the sentence below.

**Tests written, not run** (`landing.rs`, Unix only, they use `sh`): build then tests in one copy · a broken build stops before the tests, with its sentence · the branch does not build although setup remembers both as passed · tests that could not run before are not held against a repair · a build this computer can't run · no build command, with and without tests · cancelling during the build. `integrate` as a whole has no new test.

**New host sentences (22).** `{cmd}` command, `{how}` "exit code {n}", "stopped after {n} minutes" or "stopped", `{branch}` the project's branch. They stand after "It worked alone and failed together with the rest of the product: ", or on the card as "{sentence}. It is tried again."
- the project's build (`{cmd}`) fails with it: {how}
- the project's build (`{cmd}`) could not be run here: {how}
- {branch} does not build by itself (`{cmd}`: {how}), so nothing can be merged into it. The task is not the cause

## Follow-up from 10: no secret in an earlier commit is merged

Nothing was run. Changed: `landing.rs`, `engine/work.rs`, `engine/commits/tests.rs`.

- **Before a merge:** `integrate` asks `committer::may_leave` after it has looked whether the candidate landed already, and before the merge, the build and the tests. A refusal is `Rejected`: the task goes back to its Builder, whose next hand-over makes the commits anew.
- **Different from 10's change B:** only the refusal (`InvalidInput`) sends the candidate back. When Git can't be asked, the landing fails and is tried again. Nothing is merged in either case.
- **`work.rs` `rejected`:** the refusal stands alone. Before, it would have begun with "It worked alone and failed together with the rest of the product:". It is known by its first words (`HOLDS_SECRET`), so 10 must keep "An earlier commit on this branch holds a secret in ".
- **The diff of a conflict** is masked where it is made (`conflict_diff`), so the proof, the page and what agents read all get the masked one. `mask_diff` alone was not enough: it does not know the hunks of a conflict (`@@@`, two signs before each line), and such a diff may show only the middle of a key. The values are now read from the whole files of both sides. A file that is a secret by its name (`.env`) shows no content. The line of the file that Git repeats in a hunk header is left out.

**Every path that moves a branch or lands (searched in `ide-host/src/factory`):**

| Path | State |
|---|---|
| `landing::integrate` | Guarded now. The only one that merges a candidate. |
| `runner.rs` opening a pull request, `PushUpdate` | 08 has wired `may_leave` in both. |
| `versions::restore` | A tree of a version the branch already has. Nothing new comes in. |
| `versions.rs`, a workspace brought back | Only moves the task's branch to its own version. |
| `committer.rs` `advance` | Moves the task's branch to the sorted commits. |
| `permit.rs`, an agent's own `git push` | 10's change C for 05: **not wired** at the time of writing. |

**Limits**
- A secret in the person's own start commit can't be removed by a new hand-over. After the usual number of tries the person is asked.
- A commit that is on a remote already is not looked at (10's rule).
- Conflict diffs that were stored before this change stay as they are.
- The logs of builds and tests are not masked: what a project prints there is kept as it is.

**Tests written, not run:** refused with the whole sentence although a later commit took the secret out, allowed with the person's word, a failed look is no refusal · conflict with a value on each side, in the middle of a key, in `.env`, and one without secrets · the refusal goes back to the Builder without the wrong beginning. The guard is tested as a function; no test runs the whole `integrate`.

**Host sentences (22):** none is new. This one, already in 10's report, is now also a message in the task, and without its last full stop part of the card's line "Putting right what went wrong: …": An earlier commit on this branch holds a secret in {file}, line {n} / in {file} / in its message. Nothing was pushed or merged. Hand over again, so that the commits are made without it.

## Follow-up from 08: nothing written in a `land-*` copy is lost

Only `landing.rs` changed. Nothing was run.

- **Before every removal and every reset** of the copy, `rescue` calls `saved::keep`: before a merge, when it goes back to the branch (tests, build, play tests), before the factory's own files join, after the landing, and in `forget`. No bare `git::drop_checkout` or `git::detached` of a `land-*` copy is left without it.
- **`keep` and not `needed` and `save`,** as 08's report suggested: `keep` has the lock, looks for commits made by hand, and keeps the same content once. The factory's own merge is on no branch, so its commit is passed as known, by its `Factory-Landing` line.
- **When it can't be saved, the copy stays.** Before or during a landing that is a failed try: it is tried again, and after three times the Lead is told. After the branch has moved it is only logged.
- **A merge that was cut off** by a crash would have made every later try fail ("in the middle of a merge"). Its files are now staged and saved like any change.

**Worth knowing**
- What a build or the tests leave behind and Git does not ignore can't be told from what a person wrote, so it is saved too. The same content is kept once, but output that differs each time adds a folder per landing, and `recovered/` is never tidied up. 08 has the same with the Testers' copies. Somebody should decide how long it is kept.
- It is only logged, as for the Testers' copies. The person gets no notification.
- Files Git ignores are not saved (08's rule).
- Someone who amends the factory's own merge in the copy keeps its `Factory-Landing` line, so that commit is taken for ours and is not kept.

**Tests written, not run:** a new and a changed file saved before the copy is moved, reset and removed, the same content once · a commit made by hand keeps the copy · a merge that was cut off · the way back to the branch during the tests. No test covers the play tests' way or `integrate` as a whole.

**Host sentences (22):** none is new. 08's "{folder} stays as it is, because it could not be saved: {why}" can now also stand on a card, followed by "It is tried again."
