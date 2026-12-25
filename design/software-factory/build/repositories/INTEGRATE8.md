# The one final integration (one agent; nobody else builds or writes)

Tree: `../openidea-repos`, branch `repos`. Its three `wip(factory)` commits hold several repositories, Follow and the brief: written, never compiled. Goal: all of it compiles, is tested, is clean, goes to `origin/dogfood` in ONE push and is installed once.

Read first: `reports/4X.md` (the joined integrator list: follow its order), `CODERS.md`, `TESTPLAN.md`, `RISKS.md`, `CONTRACTS.md` where a fault needs it, `../factory/integration/INTEGRATE7.md` (how the last one was built, installed and pushed; its part B is part of this job), the repo's `CLAUDE.md`.

## Rules
- PATH: Node 22.23.5, pnpm 11.28.12 and Cargo (the mise toolchain). No nextest: `cargo test`. Playwright: Chromium only. One heavy job at a time; each long check is its own background shell call with a log in `scratchpad/run8/`.
- Fix causes, not tests. A test is changed only when the contract or a report shows the test is wrong; say which. Never delete, skip or loosen a test to get green. Goldens and `evals/budgets.json` are not yours.
- Code that deletes folders (`resources.rs` `left_behind`, `in_use`; `moved.rs`; `reading/copies.rs` `clean`): read it yourself against `../factory/reports/safety-delete.md`. A look that fails means the folder stays. Prove it with tests that fail when the look is taken out.
- No test talks to a real Jira, Azure DevOps or Git host, or starts a real agent. The person's real factory data and the certificate project are not touched. Migration: only with made-up records and the tests in the repo.
- Made-up examples only. No pictures, logs, machine paths, real project names or keys in commits.
- Not included: branch `review-fixes`. Leave `openidea-review`, `openidea-sync` and other sessions' files in the main checkout (`design/README.md`, `design/game-factory-first-idea/critique.md`, `design/game-studio/`) alone. The rule that three open questions stop new starts stays.
- Never quit, relaunch or kill the installed app. No process-name kills. Stop only what you started.
- Note progress in `reports/INTEGRATE8.md` after every step, so the work can go on after a break.

## Order
1. Merge `dogfood` into `repos`. Texts, `Cargo.lock`, compile in 4X's order, `cargo fmt --all`, bindings, generated types instead of the hand-written ones, `pnpm typecheck`, lint, `format:check` (fixtures in `crates/ide-host/tests/fixtures/reading` left out), knip.
2. Tests: `cargo test --workspace`; clippy for the workspace with `-D warnings`; `pnpm test`; `pnpm build`; the whole e2e; the theme docs and text catalog checks. Then the TESTPLAN's own list. For every new feature name the check that covers it (table in the report); write the missing ones. Add `dogfood` to the branches of `ci.yml`.
3. Look at every new scene in Islands Dark and Light at 1440 and 900 px (pictures in `scratchpad/shots8/`), read them, fix what is cut off, crowded, untranslated or unlike the boards.
4. Clean up: dead code, leftovers, unused texts, stale docs; docs pages in `docs/en` and `docs/zh` for what is new.
5. Commits: replace the three `wip` commits by proper ones by subject (engine, reading, brief, sub-tasks, window, Follow, tests, docs), each with the trailer `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Keep a local branch `repos-wip-backup` first. The final tree must equal the tested tree (`git diff` empty).
6. Bring `dogfood` in the main checkout forward by merge or fast-forward without touching the uncommitted files there; `git fetch` first; if `origin/dogfood` moved, merge it and test again what it touches. Push plainly to `origin/dogfood`, never forced, never `main`. Install with `pnpm dogfood:local` as in INTEGRATE7. Don't launch the app.

Push and install only when compile, clippy, typecheck, lint and all tests pass, or when a failure is shown to be older than this work (run the same test at `f5e078906`). Otherwise stop before step 6 and report.

Report `reports/INTEGRATE8.md`: what ran with counts, what failed and why, what was changed in tests, what was not run, limits, what a manual tester should try first.
