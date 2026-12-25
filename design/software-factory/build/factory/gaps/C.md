# C: the Committer and Git (09, 10, 11, 34, 35, 45)

Read only: nothing was built, run or tested. `F/` = `src/features/factory/`, `H/` = `crates/ide-host/src/factory/`, `E/` = `crates/ide-factory/src/`, `V/` = `src/features/vcs/`.

## Counts

| Check | Total | Done | Done but untested | Partly | Missing | Deliberate | Integrator |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1. Inventory: 12 Commit… artboards, branch menu row (INVENTORY:1109) | 13 | 11 | 0 | 2 (CommitLeftLight, CommitTeam) | 0 | 0 | 0 |
| 2. Checklists: 81 boxes (09: 14, 10: 20, 11: 16, 34: 19, 35: 12), 5 items of 45, 7 addendum lines | 93 | 88 | 0 | 4 (09:41, 10:44, 10:49, 34:64) | 0 | 1 (10:45, effort) | 0 |
| 3. Requests to others that need code | 27 | 25 | 0 | 0 | 2 (rows 5, 7) | 0 | runs not itemised |

"Done" means that code and a test are on disk, not that the test passes. Of the 88, four are motion lines (34:74-75, 35:52-53): seen in code only.

**Not checked:** anything on screen, sizes against the pictures, `text/*.json`, e2e specs beyond their titles, the older Git code around 45's edits. 45's guards: each call site was found by search, not each function read whole.

**The five promises, by reading**

| Promise | Result |
| --- | --- |
| Snapshot first | Holds. |
| No secret value anywhere | Holds for commits, hidden refs and logs. Holes: row 3 (diffs and the prompt), and whole files in the viewer (first line under "Deliberately not done"). |
| No rewriting after a push | Holds, in the engine and again in the host. |
| The branch moves only when all commits are made | Holds for tasks (one guarded `update-ref`). The person's own commits are made one by one: row 6. |
| The person's edits are never discarded | **Does not hold: row 1.** |

**The Committer as a member:** present in team, faces, role words, defaults, policy, usage, health, prompts, permits, activity, upgrade. Left out on purpose in `E/engine/talk.rs:275` (handled at 290-293) and in the agents' board list. Open: effort (row 4).

**Git on the shown place:** shortcuts, menus, branch menu, Commit window, Log, GitHub, Azure DevOps and window title go through `useVcs.place` / `activeRepository()`. Every push from the IDE's interface goes through `runRemoteRound`, which has the secret check (`V/ops.ts:354`). No gap found.

## Gaps

| # | Rank | Check | Item (source) | Verdict | Evidence | Package | Exact work to order |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | wrong behaviour | 2 | "`by_hand` (08's `versions::by_hand`)", "never for the person's own edits" (pkg-10:44, 49) | partly | `H/versions.rs:669-673` returns the last look only; its doc: "an edit of the last minutes may be missing". The look skips a folder while an agent writes and after a host restart until a turn ends (`H/runner.rs:2663-2680`), and files changed in the last 2 minutes (`versions.rs` `QUIET`). At a hand-over the Builder is always at work, so an edit the person made during that turn counts as the task's: it can be committed, and Discard or Move takes it out of the folder. A copy stays on the hidden ref and Undo brings it back. `H/committer.rs:203` does not look again. The test `an_edit_by_hand_is_never_discarded` (`H/committer/tests.rs:805`) sets `by_hand` itself. | 08 + 10 | 08: record each file the person saves through the IDE inside a task's worktree (path, content hash) at once, also while an agent works. `versions::by_hand` returns the last look plus every recorded file whose content is still that hash. 10: call it at the start of `hand_over` and again right before a Discard or Move in `recommit`. If it can't be known whose an edit is (`left_in` is `None`), refuse Discard with a sentence. Tests through `Running`, not an injected set: (a) the person saves a file while the Builder's turn runs, then hand-over: the file is `Yours`; (b) the same after a host restart; (c) Discard of it is refused. |
| 2 | wrong behaviour | 1, 2 | "A secret: only the reason and Not a Secret" (pkg-34:64) | partly | `E/commits.rs:115` and `H/committer/sheet.rs:91` set `can_discard: !by_hand`, for secrets too. `F/task/commit/SheetChanges.tsx:320` then shows Discard. The host has no copy of such a file and refuses: "No copy of … can be kept: it holds a secret, or it is too large." (`H/committer/moves.rs:341-344`), after the page said that it is deleted. Move to Its Own Task fails the same way for a file over 32 MB. No test has either case. | 09 + 10 (34: test) | 09: in `commits.rs` `can_discard: !by_hand && reason != LeftReason::Secret && file.secrets.is_empty()`, and false for a file too large for the copy. 10: the same in `sheet.rs` `left()` and `holds()`. The engine then refuses by itself (`E/engine/commits.rs:855`); let `move_to_task` refuse a file too large for the copy. Tests: a secret file and a 33 MB file have `can_discard: false`; `discard` of a secret is refused before anything is recorded; `SheetList.test.tsx`: no Discard on a secret. In `E/engine/commits/tests.rs:31` the helper must follow. |
| 3 | wrong behaviour | 2 | "`mask` and `mask_diff` change only the value" / no planted value in `question` or `mask_diff` (pkg-09:41, 51) | partly | `E/secrets.rs:348-400` finds a private key only by its BEGIN or END line. A hunk from the middle of a long key shows neither and is not masked. Report 11 fixed this for conflict diffs only. `H/committer/diff.rs:51` (sheet diff and the Committer's prompt), `ops/factory.rs:437, 453, 510, 644` and `H/review.rs:70` use `mask_diff` alone. Needs a key that is in the repository already and is changed in its middle. | 09 + 10 | 09: `pub fn mask_diff_knowing(diff: &str, texts: &[&str]) -> String`, which first learns the values of the whole files. 10: in `diff.rs` `of()` pass both sides of each file that `git grep -l "PRIVATE KEY"` or the file itself names. The other callers use the same helper. Test: a 40-line key, one line changed at line 20: no key line in the sheet diff, the question or the candidate diff. |
| 4 | wrong behaviour | 1, 2 | Committer row with model, effort, fallback (CommitTeam; pkg-10:45) | partly | `H/committer/ask.rs` cannot pass the effort (HANDOFFS:109), and only Claude is asked. The form still offers it: `F/manage/EditDialog.tsx` "Effort of {role}", and the team page. The choice does nothing and nothing says so. | 28 | For `role === "committer"` show the effort as muted text "Chosen by the model" instead of a `Select`, in `EditDialog.tsx` and in the row of `TeamPage.tsx`; offer only Claude models there. Texts in en and zh. Test: the Committer's row has no effort control. |
| 5 | wrong behaviour | 3 | "a named test the Committer leaves out is not noticed: integrator adds a check or a test" (HANDOFFS:44) | missing | `H/tools.rs:907-910`: `tested(…)` runs before `committer::hand_over`, and nothing compares afterwards. The check then points to a test that is in no commit. | 10 (or integrator) | In the `board_built` arm, after `committer::hand_over`: read the sheet; if the file of a named test (`flow_runs::file_of`) is in `sheet.left`, return an error to the Builder: "{file} is named as the test of {check}, and it is left out: {why}." Better: treat named test files as needed before sorting, so only a secret or a never-pattern can leave them out. Test: a named test that the Committer's answer puts in `out` ends up in a commit, or the hand-over says so. |
| 6 | wrong behaviour | 2 | "on a failure in the middle the commits made so far are undone" (pkg-10:51) | done, with a hole | `H/committer/own.rs:367-375` `take_back` stops at the first undo that fails: the index is then not put back, and the person sees the undo's error, not why the commit failed. A kill of the app in the middle leaves the first commits; the brief's way (`commit_with_cancel` one by one) allows that. | 10 | Always try `put_index`; return the first error with "{n} commits stay on the branch." added. Test: an `undo_commit` that fails in the middle. |
| 7 | cosmetic | 3 | Text for "Sort and commit" (report 35, "For package 44") | missing | `docs/en/guide/vcs.mdx:99` and `docs/zh/guide/vcs.mdx:96` still have the old sentence. | 44 | Replace both with the sentences in report 35, "For package 44". |
| 8 | missing test | 2 | Declared by the packages themselves | missing | No test runs the whole `integrate` with the secret guard (HANDOFFS:134); `twoRepositories` has none (report 10); Windows quoting, hook timeouts and a real agent have none (HANDOFFS:109). | 10, 11 | 10: a test in `own.rs` with two repositories at the same commit. 11: a test that runs `integrate` to its end with a secret in a step commit. The rest belongs to the test tracks. |

## Deliberately not done

- **Whole files in the diff viewer, Checks and Coverage are not masked:** "known limit: the diff viewer, Checks code view and Coverage read whole files unmasked (the person's own machine; patches are masked)" (HANDOFFS:171). While the Builder works, `F/task/ChangesPage.tsx` `readNow` puts a key that is in the worktree on the page, though the host masked its patch. That contradicts "masked everywhere" (pkg-34:64). A small way out for 34: in `WorkChanges`, show the patch alone when `work.diff` has the mask's dots, as it does for binary files.
- "only Claude is asked to sort; effort cannot be passed to a one-shot agent; files over 32 MB are not saved on the hidden ref unless included" (HANDOFFS:109)
- "the scan can miss a password that is a plain word, a very short one, or a value split over several strings" (HANDOFFS:50)
- "No Undo for answers about a held-back secret, or a move whose new card already started" (HANDOFFS:54)
- "Amend turns Sort and Commit off; the line's title says "Left out"" (HANDOFFS:136)
- "Discard runs at once with a kept copy and Undo, as the canvas; no confirmation" (HANDOFFS:145)
- "renaming/moving a file out of an agent's folder and replacing a file by paste or move ask nothing" (HANDOFFS:148)
- The other before-commit checks do not run in Sort and Commit; the plan names them (HANDOFFS:188)
- Only the factory's members count as agents at work; worktrees of a bare repository or a submodule are refused (report 45, Limits)
- "an agent's own `git diff` in its shell is not masked" (HANDOFFS:44)

## Unsure

- **A stop between "index" and "folder" during an Include** loses the copy of what a formatting hook changed in the folder; the commit has it (report 10, follow-up 4). To settle: accept it, or let `recommit` compare folder and commit when it runs again.
- **A Discard on a file edited in the last seconds:** `moves.rs` compares with the copy, and the copy is made right before, so a very fresh edit is in the copy and goes. Same cause as row 1; its test (c) settles it.
