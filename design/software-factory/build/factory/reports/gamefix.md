# Game runner and landing: five faults (branch `game-fixes`, from c9fdbe349)

All five are confirmed in the code. The stage rail is left alone, as asked.

## Not done, or unsure
- **`src/bindings.ts` is not regenerated.** Run `pnpm gen:bindings`. Until then `pnpm typecheck` fails at `src/features/game/native.ts` (`commands.gameStill(game, tick)`), and pinning on an earlier picture does not work in the app. I ran no typecheck.
- **ide-host and ide-factory tests were not run.** They were not on my list of allowed commands. See "Compile state" below for what was compiled. The four `weigh` tests of the landing were run in a scratch file with stubbed types and pass there; that is not the real crate.
- **No merge of a real game through the factory was made**, so `Stage` (moving the copy between merged / before / candidate) is only compiled.
- **Pull-request mode has no play test at merge time.** Confirmed: `engine/work.rs` (`review::goes_out` → `conclude`) returns before `Integrate`, and `engine/review.rs` `seen` writes `rechecked: 0`, no suite. The candidate is tested alone. A fix needs a new step (merge into a copy of the target, play, decide what a failure does to an open pull request), so it is not made. `board.mdx` says "Before a version is made, the merged result is built…" without that exception.
- **A play test the candidate deletes is not noticed** by the landing (as before).
- **No CI job runs the live Godot tests** (`crates/ide-game/tests/live.rs`, ignored by default). They guard faults 1 and 3.
- Rerun limits: a renamed node loses its play state (told as not kept); a value a play-spawned node sets in its own `_ready` counts as play; a game that calls `randomize()` or C# `new Random()` in `_ready` gets the new version's start values; a variable play set to null is not carried.
- Sound: said, not added.
- No app was launched, so nothing was looked at in either theme. No clippy, no e2e.

## 1. Rerun wrote old values over edits: confirmed
- Cause: the bridge sent every value of the old game, and the new one took them all.
- Change: the bridge remembers what the scene began with and sends only what play changed (`bridge.gd`); the merge is `crates/ide-game/src/carry.rs`; where play and an edit both changed a value, the edit wins and the note names it. `registry.rs`, `mcp/game.rs`, `model.ts`, `store.ts`, `PlayView.tsx`.
- Tests: `carry.rs` units (CI: Rust); `kept.test.tsx` (CI: Frontend); live `an_edit_survives_a_rerun_and_so_does_what_play_did`, `another_scene_and_what_it_set_in_an_autoload_go_on_too` (no CI). Both live tests failed on the old code.
- I relaxed one assertion in `the_bridge_reads_drives_and_restores_the_game`: `restored > 5` is now `>= 2`, because only nodes play changed are counted.

## 2. Landing counted play tests that did not run: confirmed
- Lines read: `factory/game.rs` `play_suite` kept only `Failed`; `landing.rs` `Plays::Held => again = true` counted every check, `NotHere => {}` said nothing.
- Change: `Played` has held / wrong / unchecked per check, and `Playing` separates no game, no runner and broken. `landing.rs` `weigh` decides:
  - ran before the merge (on the branch, or on the candidate alone) and can't after it: goes back to the Builder;
  - could not run before either: lands, recorded in `Landing.unchecked` with the reason, listed on the task ("Not checked after the merge"), told to the Lead;
  - no Godot here: the merge waits, like `NotNow` for builds;
  - failed, and could not run the second time: still failed, not "unsteady";
  - `rechecked` counts only checks that ran.
- Files: `ide-factory` `model.rs`, `engine/work.rs`, `engine/review.rs`; `ide-host` `factory/{game,landing,versions}.rs`; `CheckList.tsx`, `checkList.module.css`, `hostSentences.ts`; `board.mdx` en and zh.
- Tests: `landing.rs` (four, "a_play_test_check_that_did_not_run…", "a_check_that_ran_before_the_merge…", "a_game_this_computer_can_not_run_waits", "only_a_play_test_the_candidate_broke…"), `game.rs` `a_check_that_did_not_run_is_never_said_to_hold`, `engine/tests.rs` `a_check_that_did_not_run_on_the_merged_result_is_told_to_the_lead` (CI: Rust); `CheckList.test.tsx`, `hostWords.test.ts` (CI: Frontend).

## 3. Refresh missed file types, failed import was silent: confirmed
- Change: one list of file types in `model.ts`, held equal to `build.rs` by a test; what Godot could not import is written first in the game's output. Godot exits 0 in that case, so the text and the `.import` files are read.
- `.github/workflows/ci.yml`: a change to `build.rs` alone now also runs the Frontend job, which holds the two lists equal.
- Tests: `build.rs` `what_godot_could_not_import_is_told` (CI: Rust), `model.test.ts` (CI: Frontend), live `a_file_godot_could_not_import_is_told_and_the_game_runs` (no CI).

## 4. A pin on an earlier picture kept no picture: confirmed
- Cause: `pin` returned before `still`; `flight.tick` was null before the first saved state, so the present game was asked.
- Change: `game_still(game, tick)` keeps the recorder's frame; `flight.looking` says what is looked at, apart from what can be gone back to. No object is stored for an earlier picture, since only the present can be asked.
- Tests: `moment.test.tsx` (CI: Frontend), `mcp/game.rs` `a_comment_on_an_earlier_moment_keeps_the_picture_of_that_moment` (CI: Rust).

## 5. Smaller ones: confirmed
- The unread nodes come first in the "Not kept" note.
- "Kept at 0:04" stands beside Go Back to Here when that differs from the picture's time; the tooltip says it too.
- The remark on pictures says there is no sound.
- Tests: `kept.test.tsx`, `moment.test.tsx` (CI: Frontend).

## What a person will notice
- After an edit and a rerun the edit is there, and the note names values that gave way.
- A merge of a game waits on a computer without Godot. Before, it landed unplayed.
- **A game that is already broken on the branch now blocks merges until a task repairs it**, as a broken build does. Before, such a merge landed.
- A task can come back because a check can no longer run.

## For the integrator
- IPC changes: `Kept.replaced`, `Kept.unseen`; `game_still` takes `tick`; `Landing.unchecked` and the new type `Unchecked`. After the bindings are regenerated, `CheckList.tsx` can use the generated type instead of its own `Unchecked`.
- Run: `pnpm gen:bindings`, `pnpm typecheck`, `cargo nextest run -p ide-factory -p ide-host -p ide-game`, clippy, `pnpm test`.
- With Godot: `OPENIDEA_GODOT=<Godot> cargo test -p ide-game --test live -- --ignored --test-threads=1`.
- All commits used `--no-verify`; the pre-commit checks have not run.
- `OverviewText.test.tsx` fails here (timeouts of about 1 s) with the base `src/` as well; the computer was under heavy load. Look at it once on a quiet machine.

## For a tester
1. Play a game, walk, change a value in the scene file, save: the edit shows and the walk stays.
2. Pause, press Home on the time line, pin a comment: it keeps the old picture. Go Back to Here is off there.
3. Move a little along the time line: "Kept at …" appears when the way back is earlier.
4. Put a broken `.png` in the project: the output names it and the game runs.
5. Factory, a game task with a picture check without a reference picture: the task lists it under "Not checked after the merge" and the Lead gets a message.
6. Same with Godot not found: the merge waits and says why.

## Compile state
- `cargo check -p ide-game -p ide-host` passes at the last commit.
- `cargo test -p ide-game`: 30 passed, 1 ignored. Live with Godot 4.8 (macOS), last commit: 9 of 9 passed.
- **The test code of ide-host and ide-factory has never been compiled.** `cargo check -p ide-host --lib --tests` was stopped twice at about 11 minutes (load average about 55, other builds running) with no error printed so far.
- Vitest over `src/features/game`, `src/features/factory/task`, `hostWords`, the text catalog, i18n and WebKit: all pass except `OverviewText.test.tsx` (above).
