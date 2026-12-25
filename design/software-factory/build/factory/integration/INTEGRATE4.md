# Integration of fix round 2 (24 Dec, evening): build, test, commit, install, push

You are the ONE integrator for the repository (branch `dogfood`, HEAD `63532dbca`, which is installed in /Applications and pushed). Six coders wrote fix round 2 into the working tree without compiling or type-checking anything. It is urgent: this round fixes the choice of the model each role starts on. **Get a correct build into /Applications and pushed as directly as you can (part A), then finish everything else (part B).**

## Read first
- `CLAUDE.md` (commands; one heavy build at a time; long checks one per shell call; never broad process kills).
- `factory/integration/INTEGRATE2.md`: the previous brief. Its rules stand (the "Never" list, how to commit, how to install without quitting a running app, what to do when something is bigger than a repair). Its bottom section overrides its steps.
- `factory/reports/integration2.md`: what the previous integrators did and left ("Second part": the `ide-dap` test repair in `crates/ide-dap/src/lldb_server.rs` is in the tree, uncommitted: it is good, commit it). What they left unrun or failing is your part B.
- `factory/rounds/FIXROUND2.md` (what the coders were told) and the six reports `factory/reports/fix2-models.md`, `fix2-create.md`, `fix2-area.md`, `fix2-lead.md`, `fix2-decisions.md`, `fix2-status.md`: each has "For the integrator" and lists the Rust its author is least sure of: start there.
- `factory/build-log.md` from "24 Dec ~15:45" to the end for anything addressed to the integrator.

Toolchain: `export PATH="$HOME/.local/share/mise/installs/node/22.23.5/bin:$HOME/.local/share/mise/installs/npm-pnpm/11.28.12/node_modules/.bin:$HOME/.cargo/bin:$PATH"`. `cargo nextest` is not installed: `cargo test`.

Keep a running report from your first command on at `factory/reports/integration4.md` (if you are interrupted and resumed: read it and `git log --oneline -30` first).

## Things around you
- Do not touch `../openidea-designs` (a side checkout where other coders build other designs) nor `../openidea-deploy` (a frozen copy serving testers on port 1462). Do not use port 1462.
- One coder may still be finishing a last small piece in `src/features/factory/board/Plan.tsx` (Undo as an icon) when you start: if that file looks half-edited or fails to type-check, wait a few minutes and look again before repairing it.
- Never push anything but `dogfood` to `origin`, plainly, never forced. Never `main`.

## Part A: to an installed, pushed build
1. `git status --short | wc -l`; `git fetch origin` (note whether `origin/dogfood` has commits `HEAD` lacks).
2. **Texts.** This round's fragments are in `scratch/impl3/text3/` (`<area>.{en,zh,rename,remove}.json` for models, create, area, lead, decisions, status). The previous integrator wrote `scratch/impl3/merge-text2.mjs` for `text2/`: make it take the folder as an argument (or copy it as `merge-text3.mjs`), dry run, then write. A key in two fragments with different texts: decide by reading both call sites. Then `pnpm vitest run src/platform/locales/textCatalog.test.ts src/platform/i18n.test.ts src/platform/webkitCompatibility.test.ts src/features/factory/shared/hostWords.test.ts` until green (missing Chinese: write good Chinese in the catalog's style; never add an exception).
3. `cargo check --workspace --all-targets` until it compiles; `cargo fmt --all`. Then `pnpm gen:bindings` (new commands: `factory_models`, `factory_new_repository`, the Lead's `askAgain` / `stopAnswer`, and whatever else the reports name: check each one's trust level is right for what it does; a command that changes something is never `always`), `src-tauri/tests/commands.snap`. `pnpm typecheck` until clean: treat every "cannot find name" as a possibly dead control and check the control works. `pnpm gen:theme-docs` (new tokens `--status-testing`, `--status-review`, `--status-on-selected`).
4. Tests that matter for this round, one call each: `cargo test -p ide-factory`, `cargo test -p ide-host --lib`, `cargo test -p ide-host --tests`; `pnpm vitest run src/features/factory`, then `src/workbench src/platform src/ui src/features/app src/features/agents src/features/jira`, then `pnpm test` once. Repair failures (code where the code is wrong, the test where the expectation is outdated: say which for each).
5. `pnpm lint`, `pnpm format:check` (format what the round touched), `pnpm knip`.
6. **Look at the new things** in a browser (start your own Vite on a free port other than 1462; stop it when done), Islands Dark and Light, 1440 and 900 wide, and look at each picture yourself; save them under `scratch/shots4/`: `Statuses`, `StatusesLight`; `TaskDecisions`, `TaskDecisionsLight`; the ten `NewProject…` scenes; `PageFailed`, `SetupStartedTwo` (+Light); the Lead's scenes named in `fix2-lead.md`; the models scenes named in `fix2-models.md` (the menu with an unavailable model, "Other…" open, the list not loadable, the board's warning); the Team page with "Set All To…". Repair what is plainly broken (overflow, cut text, a thing said twice, raw Markdown, misalignment, an icon without a tooltip); list matters of taste.
7. **The model list for real.** `factory_models` starts Claude Code once without a prompt to read the account's models. Check it against the real thing without spending tokens: find how the Rust obtains the list and run that one path once (an ignored test, or a few lines in a scratch binary or test outside the repository's committed code) and write down: did it return a list, how long it took, and whether the default models are in it. Do not print account details. If it cannot be run here, say so plainly: this matters most, so do not report it as verified when it is not.
8. Commit in small commits by area (explicit paths; conventional messages in the repository's style; the `ide-dap` test repair as its own commit; trailer exactly `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`; try the pre-commit hook, skip it only if it is itself the obstacle and lint + both formatters are green on the whole tree). `git status --short` empty afterwards.
9. `git fetch origin`; merge `origin/dogfood` if it has anything new and re-check.
10. `pnpm dogfood:local`: if `/Applications/openidea_dogfood.app` is running (`pgrep -fl "/Applications/openidea_dogfood.app/Contents/MacOS/"`), do not quit or relaunch it; install the bundle under it as the previous integrator did and say the new build is used after a restart. Report the binary's time and commit.
11. `git push origin dogfood`.
12. **End your turn** with a short report (numbers first: each suite passed/failed; commits count with first and last hash; installed build time and commit, whether the app was running; the push range; the result of step 7; what is unrun or failing). The orchestrator resumes you for part B.

## Part B: everything else (after you are resumed)
- What the earlier integrators left: the four Rust tests repaired but not rerun, `cargo test --workspace`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm build`, every `e2e/factory*.spec.ts` and the other touched areas' specs (the list is in `integration2.md` and in each `fix1-*`/`fix2-*` report), with each failure decided as "spec outdated" or "page wrong" and repaired; the remaining pictures; then the whole `pnpm e2e` once.
- Findings of the manual testers will be given to you or to coders by the orchestrator; do not wait for them.
- Commit, install, push again as in part A.
