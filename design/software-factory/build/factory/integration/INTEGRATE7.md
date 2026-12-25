# Merge the three finished branches into `dogfood`, make it green, install, push

You are the ONE integrator for the repository (branch `dogfood`). Fix round 3 is committed and pushed there (tip `217cb38fa` or a little later: check). The owner decided to push everything: three finished branches go in now, in this order, each approved:

1. **`safety-fixes`** (`8322a6a62`, from `c9fdbe349`): the worktree clean-up no longer deletes on a failed check. Report: `factory/reports/safety-delete.md`. Its `ide-agent` tests (two new) never compiled; `factory::review` and `factory::runner` tests compiled but never ran; no test was shown to fail on the old code.
2. **`game-fixes`** (five commits ending `c9a2c2f27`, from `c9fdbe349`): game rerun keeps edits; landing never counts an unrun play test as passed; refresh list; pins; notes. Report: `factory/reports/gamefix.md`. Needs `pnpm gen:bindings` (`Kept` gains `replaced`/`unseen`; `game_still` takes `tick`; `Landing.unchecked` + type `Unchecked`); its new landing tests in `ide-host`/`ide-factory` never compiled in the crate. It changed `.github/workflows/ci.yml` (a path filter: the owner approved the merge).
3. **`designs`** (tip `63d58abb0`; contains `dogfood` up to `c9fdbe349`): new Welcome and project dropdown, the New Project window, one editor for flows / endpoints / `.http` files. Report: `factory/reports/integration5.md` (read "For the merge into `dogfood`", "Never ran", the browser specs' state, the feature → checks table). A trial merge against `217cb38fa` had no conflicts; both branches changed `e2e/factory.spec.ts`, the text catalogs, `src/workbench/TitleBar.tsx`, `TitleBar.module.css`, `src/workbench/contributions/registry.ts`, and fix round 3 changed `src/features/factory/setup/` and `e2e/factory-setup.spec.ts` (its own step-by-step New Project test overlaps `e2e/startProject.spec.ts:210`: keep one, the better). `window_open_clone`/`window_open_connect` are removed: anything on `dogfood` that used them opens New Project instead.

## Read first
- `CLAUDE.md`; `factory/integration/INTEGRATE2.md` (rules that stand: the "Never" list, commits, install without quitting a running app); `factory/reports/integration6.md` (the last integrator, same checkout: its scripts, what it left unrun, its feature → checks table, the browser specs without a clean run).
- The three reports above.

Toolchain: `export PATH="$HOME/.local/share/mise/installs/node/22.23.5/bin:$HOME/.local/share/mise/installs/npm-pnpm/11.28.12/node_modules/.bin:$HOME/.cargo/bin:$PATH"`. `cargo test` (no nextest). Playwright: Chromium only. `gh` is not installed.

Running report from your first command on: `factory/reports/integration7.md`.

## Around you
- You are the only heavy job on this machine now: keep it so (one cargo or test run at a time; Playwright with at most 3 workers). An earlier pile-up of runs cost hours.
- Do not touch `../openidea-repos` (coders write there), `openidea-deploy`, `openidea-sync` (another session's), nor delete the worktrees of the merged branches (`openidea-designs`, `openidea-game`, `openidea-safety`): the orchestrator does that.
- Untracked or modified files of another session (`design/game-factory-first-idea/critique.md`, `design/README.md`'s link to it): leave them, never commit them.
- Push only `dogfood` to `origin`, plainly, never forced. Never `main`.

## Part A: merged, green enough to trust, installed, pushed (urgent: go directly)
1. `git status --short`; `git fetch origin`; note HEAD.
2. `git merge safety-fixes`, then `git merge game-fixes`, then `git merge designs` (merge commits, no squash; trailer line `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>` on commits you write). Resolve conflicts by reading both sides and keeping both behaviours; text catalogs: union (a key in both with different texts: read both call sites); `src/bindings.ts`: regenerate; `e2e/factory.spec.ts` `SCREENS`: every scene of both sides, none twice.
3. `cargo check --workspace --all-targets` until clean; `cargo fmt --all`; `pnpm gen:bindings` + the commands snapshot; `pnpm typecheck` until clean (a "cannot find name" may be a dead control: check it works); `pnpm lint`; `pnpm format:check`; `pnpm knip`; the catalog suites (`pnpm vitest run src/platform/locales/textCatalog.test.ts src/platform/i18n.test.ts src/platform/webkitCompatibility.test.ts src/features/factory/shared/hostWords.test.ts`).
4. Tests, one call each: `cargo test -p ide-agent --lib`; `cargo test -p ide-host --lib factory::`; `cargo test -p ide-factory`; `cargo test -p ide-game`; `cargo test -p ide-http -p ide-vcs`; `pnpm vitest run src/features/factory src/features/welcome src/features/http-client src/features/api src/features/game src/features/app src/workbench src/platform src/ui` (the folders that exist). For the safety fix, prove the main test fails on the old code (revert the fix's lines in `resources.rs` in your working tree, run that test, restore: say what you saw). Repair failures: the code where the code is wrong, the test where its expectation is outdated; say which.
5. Look once at the merged result where the branches meet (own Vite on a free port, not 1462; Dark and Light; 1440 and 900): the title bar with the run widget and the new project dropdown together; Welcome with a factory project that has a question; New Project (720×480) through its steps; a task page; the board; the `.http` editor Form and Source; Setup's first page (focus). Pictures under `scratch/shots7/`; look at each; repair what is plainly broken.
6. Browser specs that guard the seams, one per call: `startProject`, `factory` (scene list), `factory-setup`, `welcomeProjectsLayout`, `projectSwitcherLayout`, `newProjectLayout`, `apiTesting`, `httpSource`. A failure under load is rerun alone once before you call it failing.
7. Commit repairs in small commits by area (pre-commit hook; explicit paths). `git status --short` shows only the other session's files.
8. `pnpm dogfood:local`: if `/Applications/openidea_dogfood.app` is running, never quit or relaunch it: install the bundle under it as the earlier integrators did. Report the binary's time and commit. `git push origin dogfood`.
9. **End your turn** with the report: numbers first (each suite passed/failed), merge commits and repair commits (hashes), installed build (time, commit, was the app running), push range, what looked wrong and was repaired, and plainly what has NOT run. You will be resumed for part B.

## Part B (after you are resumed)
Everything the three earlier integrators left: `cargo test -p ide-host --lib` whole and `--tests`, `-p openidea`, `cargo test --workspace` (one call), `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm test` once, `pnpm build`, every browser spec without a clean run (lists in `integration5.md` and `integration6.md`), then the whole `pnpm e2e` once with each failure decided (spec outdated / page wrong / load) and repaired; the loose Java test (`a_loose_java_file_shares…`, 30 s limit); the combined feature → checks table for fix rounds 1–3, the designs, the game fixes and the safety fix, with what is covered by nothing; then commit, install, push again.

Sample content is made up: no real names, projects, hosts, paths or ticket keys anywhere.
