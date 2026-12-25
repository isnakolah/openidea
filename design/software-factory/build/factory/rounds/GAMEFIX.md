# Five faults in the game runner and the factory's landing (to fix)

Source: another session's review against `dogfood` at `c9fdbe349`. Everything below was READ in the code by that session or a checker it spot-checked; nothing was run. **Verify each in the code before you fix it**; if one is wrong when you look, say so and do not "fix" it. No navigation or default changes are asked for: only fixes.

## 1. A rerun writes the old game's values over your edits (the worst one)
- Path: a saved change reruns the game (`src/features/game/store.ts` `watchChanges` -> `runGame("change")`, with `from` = the running game); `registry::open` takes that game's state (`crates/ide-game/src/registry.rs:92`) and `carry_over` (:400) asks the new game to `restore` it; `_restore` and `_put` (`crates/ide-game/src/bridge.gd:954`, :995) then set every saved value. The agents' `game_run` does the same (`crates/ide-host/src/mcp/game.rs:190`).
- What is saved (`bridge.gd:902` `_state`): transform and visibility of every Node2D/Node3D, Control text, velocities, timers, the playing animation, and every plain script variable.
- Result: move a node in the `.tscn`, or change `var speed = 5` to 8, and the rerun shows the old value. An instanced scene removed from the level is instantiated again (`bridge.gd:984`). An agent can judge its own change on old values. The only guard is a type check. Stop then Run starts clean.
- Shape of a fix: remember each node's values as they were when the old run's scene became ready, and carry only what play changed since then. A value play never touched takes the new version's; a node that was in the old scene from the start and is absent from the new one stays absent. `crates/ide-game/tests/live.rs` only checks that state survives; add one that an edit survives.

## 2. Landing counts play tests that did not run
- `crates/ide-host/src/factory/game.rs:135`: `play_suite` turns only `Outcome::Failed` into `wrong`, so a `NotRun` picture check counts as held. `NotRun` comes from `crates/ide-game/src/play.rs:618` (no picture, in practice a Linux host with no display) and :660 (reference PNG missing, on any machine).
- `crates/ide-host/src/factory/landing.rs:165-173`: `Plays::Held => again = true`, so `Landing.rechecked` (:223) counts every check; `Plays::NotHere => {}` skips the play tests without a word when no runner is found at merge.
- It contradicts `docs/en/guide/software-factory/board.mdx:171` ("A check that did not run is never counted as passed") and the newer `NotNow` handling of build and test commands in the same file (:335, :359).
- Shape of a fix: `Played` gets three outcomes (held, failed, not checked with a reason); the unchecked list goes into the landing record beside `unsteady`, is shown on the task and told to the Lead; a check that ran before the merge and cannot run on the merged result rejects; `NotHere` for a project that is a game ends like `NotNow`.
- Reported by the checker and not re-read: in pull-request mode this merge step does not run, so there is no merge-time play test at all. (Verify; say what you find; fix only if the fix is clear and small, otherwise describe it.)

## 3. The refresh misses file types the importer knows
- `src/features/game/model.ts:135` `isGameFile` lacks blend, fbx, obj, dae, bmp, tga, exr, hdr, woff, woff2, csv and po, all of which `crates/ide-game/src/build.rs:88` imports. Saving only such a file does not rerun the game. Keep one list, or a test that holds the two equal.
- Nearby: `import` (`build.rs:124`) drops Godot's error lines when it exits 0, so an asset that failed to import is not reported. Godot's exit code in that case was not verified.

## 4. A pin on an earlier picture keeps no object and no picture
- `src/features/game/PlayView.tsx:144-172`: when an old picture is shown the pin stores position, time and version only, and the recorder's frame is gone after 60 s. Keep that frame with the pin.
- Probable bug: `src/features/game/flight.ts:96` gives `tick: null` when no saved state precedes the chosen picture, so `looking` is null and the pin asks the present game what is there and stores the present screenshot. The window is the first second of the track, up to about 10 s in a heavy scene.

## 5. Smaller, same area
- The "Not kept" note shows four names and the 4,000-node cut-off comes last (`PlayView.tsx:422`, `bridge.gd:910`), so it hides behind "and more". Put it first.
- Go Back to Here lands on the last saved state at or before the chosen picture (`bridge.gd:958`), up to about 10 s earlier, and does not say so.
- On Windows, Linux and remote windows the live game has no sound (`registry::hidden` uses `Run::default()`), and the remark about pictures does not mention it.

## Left out on purpose (do NOT fix)
The stage rail never advances (`crates/ide-factory/src/engine/start.rs:44` sets it once; `engine/decide.rs:750` moves it only for the option id `next-stage`, which nothing produces). Game designs in another session will replace stages.
