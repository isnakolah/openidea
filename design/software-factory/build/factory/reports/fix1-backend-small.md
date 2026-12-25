# Fix round 1: backend-small

**Nothing in Rust was compiled, formatted or run** (no `cargo` by order). The only test run: `pnpm vitest run src/features/earlierActions.test.ts`, 1 passed.

## Items

1. **E2, engine half: closed.** Open proposals of the newest look-back count in `health_waiting` and in the sentence that tells of them. Only the person answers one; the Lead is refused, and `answerProposal` is out of its tools. Approving applies it at once and informs the Lead without waking it. "Look Back Now" tells the Lead as the automatic one does. Files: `crates/ide-factory/src/{retro,policy,engine}.rs`, `engine/{goal,heal,view,tests}.rs`, `crates/ide-host/src/factory/{prompts,tools}.rs`, `crates/ide-host/src/ops/factory.rs`. Tests: `the_lead_carries_out_nothing_the_person_has_not_approved`, `what_the_newest_look_back_proposes_is_counted_in_health_until_it_is_answered`, a row in `what_only_the_person_or_only_the_lead_may_do`. The page and the sample data belong to another coder.
2. **A2: tests written.** Reading found no fault in the code. `factory/gate.rs`: `a_start_of_the_person_stands_first_and_goes_when_they_say_so`, `a_start_the_person_gives_up_leaves_the_line`, `a_factory_that_is_paused_meanwhile_holds_the_person_no_longer`. `ops/run.rs`: `stopping_a_start_that_waits_for_room_gives_it_up`. Helpers for a running factory: `factory::testing` in `factory/mod.rs`.
3. **G1, C8: closed.** `factory/landing.rs`: a merge is named `{title} (CRT-733)`, or by the title alone; the key is not doubled. Tests: `a_merge_is_named_by_its_ticket_and_never_by_the_factorys_number`, `a_secret_in_a_step_is_refused_before_anything_is_merged_and_a_clean_candidate_lands` (runs `integrate` to its end).
   Search for other outgoing texts with `#{task}`: `landing.rs` was the only one. Left as they are: the `Factory-Landing: #52A …` mark line (ordered to stay); the branch `factory/<n>` of a task without a ticket (`workspace.rs`, a name). Local only: the session title `#{task} {title}` in `runner.rs` (its coder's), the place in `gate.rs`.
4. **B4: test written.** `ops/run.rs`: `a_run_goes_back_to_a_member_only_while_it_works_on_the_task`.
5. **B5: closed.**
   - Test `a_member_marks_the_worktree_it_builds_and_leaves_the_projects_mark_alone`: a real session with a seat, `build_project`, then a routed command that ends with 1. It is in `crates/ide-host/src/mcp/run/build.rs`, not `ops/build.rs`, because the tool, `follow` and their test project are there.
   - CMake (`ops/build.rs`): a profile's absolute build folder is mapped into the worktree; one outside the project becomes the default folder. A preset, saved configuration or `-B` option that still leads out is refused before anything is written.
   - javac (`ops/build.rs`): `-d`, `-s` and `-h` in the extra options are mapped; one that points outside the project is left out. An argument file (`@file`) that names a folder outside is refused.
   - Tests: `a_cmake_build_of_a_worktree_never_uses_the_projects_build_folder`, `the_extra_javac_options_of_a_worktree_name_its_own_folders`.
   - Not covered: output folders in CMake cache options such as `-DCMAKE_RUNTIME_OUTPUT_DIRECTORY=…`.
6. **B6: closed.**
   - `src/features/earlierActions.test.ts` (ran, passed): 163 factory and run actions of `18f25e47b` against the real registry. **Two exceptions, not one:** `factory.setup.host` is gone as well, removed in this round with the "Use another machine" dialog (row B2). It had no key.
   - A text search over all of `src` found no other lost id. `run.coverage*` and `run.profile*` are registered by other features and were checked by that search only.
   - `a_record_whose_first_change_cannot_be_stored_stays_in_format_1` (`crates/ide-factory/src/store/upgrade_tests.rs`): an amount of 1e305 makes a day's sum overflow. The error said only "This change can't be stored: …"; `Factory::rehearse` now says the whole sentence (below).
7. **B10:** already done by the setup-host coder. B11, A4, A5: skipped as ordered.
8. **`git status` in `/`: the test was wrong, not the code.** The fixture in `crates/ide-host/src/mcp/run/git_guard.rs` gave its session the folder `/`. Since `949514a37`, `run_command` runs by default in the folder the session works in, so it ran in `/`. A real session has a real folder; the fixture now uses the project's.
9. **Added by the coordinator, masking of diffs: closed.**
   - Proof diffs (`factory/tools.rs`, `evidence`) use `committer::masked_diff`.
   - A diff the Lead proposes (`board_ask`) and the command line use a new `committer::masked_proposal`. Such a diff often names no Git objects and its new side exists nowhere, so the old side is read from the folder and the new one worked out from it. If the hunk's lines are not in the file, only what the diff and the old file show is masked.
   - The command line masked its text but not its `--json`; both are masked now.
   - Test: `a_private_key_changed_in_a_proposal_is_not_in_what_the_person_reads` (`factory/committer/tests.rs`, 40-line key changed at line 20).
   - `mask_diff` in `ops/factory.rs` (`factory_sheet_diff`) stays: its input is masked by the new helper already.

## For the integrator

- `cargo fmt --all`, clippy, then the tests of `ide-factory` and `ide-host`. No command signature was changed on purpose; `pnpm gen:bindings` will show whether the bindings differ.
- `factory/mod.rs`, `factory/tools.rs`, `committer.rs`, `committer/diff.rs`, `committer/tests.rs` and `ops/run.rs` also hold work of others.
- The build test needs `cargo` on the machine; the CMake test needs no CMake.

## For testers

- Look Back Now with a proposal: it waits in Health and is counted; the Lead does nothing before it is approved.
- Merge a task with a ticket and one without; read the merge commit's name.
- Build a worktree of a CMake project whose profile has an absolute build folder; the project's folder must not change.

## For the translation table

- `Only the person answers what a look back proposes. It waits in Health.`
- `A look back at {title} proposes:` then lines `- {title}: {why}`, an empty line, then `Each waits in Health for the person to approve or decline. Carry out none of it before they approve it.` (replaces "A look back at the last {n} finished tasks proposes: …")
- `Approved: {title}. {effect}` · `No longer in effect: {title}` · `Declined: {title}`
- `The factory can't go on, because its record can't be brought up to date ({why}). Nothing was changed, and the project's files open as usual.` Here `{why}` is `This change can't be stored: {system text}` or `Task #{id} can't be stored: {system text}`.
- `The output folder {folder} leads out of the worktree. Nothing was built.` (not new; now also for CMake and javac)
- No longer said by `retro.rs`: "Only the Lead or the person answers a proposal.", "Only the person and the Lead answer a proposal", "The person has answered this proposal", "Only the person widens what the team may change", "Only the person allows more to be tried out at once". "Only the person raises a limit" stays: `limits.rs` still says it.

## For the docs

- What a look-back proposes waits in Health for the person. The Lead carries out none of it before that.
- A merge commit has the task's title and its ticket's key, never the factory's number.
- A build in a worktree keeps CMake and javac output in the worktree, or is refused.
