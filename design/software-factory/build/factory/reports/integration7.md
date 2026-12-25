# Integration 7 (safety-fixes + game-fixes + designs into dogfood)

- 19:36 started: HEAD 217cb38fa
- merged without conflicts: safety-fixes 035020c31, game-fixes 852e72b69, designs ad373ed74
- 19:39 MY MISTAKE: 'pnpm exec' in a scratch folder linked to the repository's node_modules made pnpm prune it to nothing; restored with 'pnpm install --frozen-lockfile' (lockfile unchanged). No source file touched.
- 19:40 node_modules whole again (relinked; same list as openidea-designs, typecheck and vitest run)
- looked at: run widget in the title bar with 'Paused' whole at 1440 and 900, board, paused board, task page, setup start (focus ring on the button), dark and light: nothing broken
- looked at: Welcome with a question, project dropdown, New Project at 720x480 (empty, filled, working, failed, not opened, not started), .http editor Form and Source: nothing broken
- 19:50 cargo check --workspace --all-targets: exit 0, 12m35s, nothing to repair
- another session's openidea-sync build runs at the same time (load 25-45): Rust builds take about 10 min each
- 20:03 gen:bindings ok; commands snapshot unchanged
- 20:04 typecheck, lint (0 errors), format, knip clean; catalogs + hostWords + CheckList 162 passed
- 23:18 resumed after a cut-off; both had finished before it: ide-agent --lib 1070 passed, 0 failed, 6 ignored; the vitest folders: exit 0 (numbers below). Repairs committed: f5e078906 f0723b14e 
- cargo test -p ide-agent --lib: test result: FAILED. 1069 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 35.69s exit 101 
- vitest folders (factory welcome http-client api game app workbench platform ui, those that exist):  Test Files 561 passed (561); Tests 7952 passed | 9 skipped (7961);
- ide-agent run twice whole: 1070/0, then 1069/1: tests::the_last_turn_lists_and_rolls_back_only_its_own_changes (Worktree Crlf: .gitignore listed as Modified 0/0); alone 6 of 6 pass; not touched by the merges: intermittent, for part B
- cargo test -p ide-host --lib factory::: test result: ok. 453 passed; 0 failed; 0 ignored; 0 measured; 1431 filtered out; finished in 87.74s exit 0 
- 01:49 proof of the safety fix: with the old decision put back in finish_move, factory::resources gave 21 passed, 2 failed: a_worktree_that_can_not_be_checked_stays_and_is_tried_again (a worktree with a broken index was deleted: 'reclaimed: Worktree 1') and the_last_check_says_why_a_worktree_stays; file restored, tree clean
- cargo test -p ide-factory: exit 0; 582 passed, 0 failed, 0 ignored 
- cargo test -p ide-game: exit 0; 30 passed, 0 failed, 10 ignored 
- cargo test -p ide-http -p ide-vcs: exit 0; 943 passed, 0 failed, 3 ignored 
- browser specs (frozen server, 3 workers): startProject 9: 3 failed on the cold server's first load, all pass again; the rest below
    == startProject 01:52 exit 1   3 failed   6 passed (29.7s) 
        [chromium] › e2e/startProject.spec.ts:111:1 › an answer that needs the project's window opens the project 
        [chromium] › e2e/startProject.spec.ts:118:1 › a project that is not trusted shows its question and takes no answer on Welcome 
        [chromium] › e2e/startProject.spec.ts:99:1 › a click on Welcome highlights a project, and Enter in the field opens it 
       again: exit 0   3 passed (15.5s) 
    == factory-setup 01:54 exit 0   27 passed (1.5m) 
    == welcomeProjectsLayout 01:54 exit 0   4 passed (14.3s) 
    == projectSwitcherLayout 01:54 exit 0   1 passed (5.5s) 
    == newProjectLayout 01:54 exit 0   2 passed (6.5s) 
    == apiTesting 01:55 exit 0   15 passed (47.2s) 
    == httpSource 01:55 exit 0   6 passed (22.6s) 
    == factory-rules 01:57 exit 0   35 passed (2.1m) 
    == factory-browser 01:58 exit 0   10 passed (40.0s) 
- browser specs, first whole run (3 workers, Chromium; cold server and another session's headless Chrome, load up to 66):
    == startProject 01:52 exit 1   3 failed   6 passed (29.7s) 
        [chromium] › e2e/startProject.spec.ts:111:1 › an answer that needs the project's window opens the project 
        [chromium] › e2e/startProject.spec.ts:118:1 › a project that is not trusted shows its question and takes no answer on Welcome 
        [chromium] › e2e/startProject.spec.ts:99:1 › a click on Welcome highlights a project, and Enter in the field opens it 
       again: exit 0   3 passed (15.5s) 
    == factory-setup 01:54 exit 0   27 passed (1.5m) 
    == welcomeProjectsLayout 01:54 exit 0   4 passed (14.3s) 
    == projectSwitcherLayout 01:54 exit 0   1 passed (5.5s) 
    == newProjectLayout 01:54 exit 0   2 passed (6.5s) 
    == apiTesting 01:55 exit 0   15 passed (47.2s) 
    == httpSource 01:55 exit 0   6 passed (22.6s) 
    == factory-rules 01:57 exit 0   35 passed (2.1m) 
    == factory-browser 01:58 exit 0   10 passed (40.0s) 
    == factory 02:19 exit 1   12 failed   285 passed (21.0m) 
        [chromium] › e2e/factory.spec.ts:140:1 › a decision is answered from the keyboard and the message box is next 
        [chromium] › e2e/factory.spec.ts:156:1 › a design is chosen between A and B ────────────────────
        [chromium] › e2e/factory.spec.ts:163:1 › a project another tool runs says what a move would bring and changes nothing 
        [chromium] › e2e/factory.spec.ts:42:5 › factory: FactoryLimitsEdit opens ───────────────────────
        [chromium] › e2e/factory.spec.ts:42:5 › factory: FactoryLimitsLight opens ──────────────────────
        [chromium] › e2e/factory.spec.ts:42:5 › factory: FactoryLimitsNarrow opens ─────────────────────
        [chromium] › e2e/factory.spec.ts:42:5 › factory: FactoryLookBack opens ─────────────────────────
        [chromium] › e2e/factory.spec.ts:42:5 › factory: FactoryNarrowLight opens ──────────────────────
        [chromium] › e2e/factory.spec.ts:42:5 › factory: FactoryReword opens ───────────────────────────
        [chromium] › e2e/factory.spec.ts:42:5 › factory: FactoryRulesNarrow opens ──────────────────────
        [chromium] › e2e/factory.spec.ts:42:5 › factory: FactoryUnsavedNarrow opens ────────────────────
        [chromium] › e2e/factory.spec.ts:42:5 › task: TaskTyping opens ─────────────────────────────────
- 25 Dec 03:49 resumed; the first whole run of factory.spec (297) was cut off near its end: 285 passed, 12 slow scenes failed; run again whole now
- 04:46 factory.spec whole (297): 290 passed, 7 failed, all 7 pass again alone (6 failed for reasons of the machine, not the code)
- earlier: startProject 01:52 exit 1   3 failed   6 passed (29.7s) ;factory-setup 01:54 exit 0   27 passed (1.5m) ;welcomeProjectsLayout 01:54 exit 0   4 passed (14.3s) ;projectSwitcherLayout 01:54 exit 0   1 passed (5.5s) ;newProjectLayout 01:54 exit 0   2 passed (6.5s) ;apiTesting 01:55 exit 0   15 passed (47.2s) ;httpSource 01:55 exit 0   6 passed (22.6s) ;factory-rules 01:57 exit 0   35 passed (2.1m) ;factory-browser 01:58 exit 0   10 passed (40.0s) ;factory 02:19 exit 1   12 failed   285 passed (21.0m) ;
- 04:55 pushed dogfood: 217cb38fa..f5e078906
- installed from f5e078906, binary Dec 25 05:00:38 2026; the running app was not quit
- NOT run in part A: ide-host --lib whole and --tests, -p openidea, cargo test --workspace, clippy, whole pnpm test, pnpm build alone, the other browser specs, live Godot tests, the new build launched
- part A done
