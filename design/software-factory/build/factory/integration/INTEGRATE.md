
# Integration: from 44 packages to a green `dogfood`

You are the only one who builds, tests, formats and commits. The coders ran nothing: expect compile errors at every seam, and expect them to be small. Repository the repository, branch `dogfood`. Everything of this round is in `scratch/impl3/` (below: `scratch/impl3/`): `PLAN.md` (contracts, decisions, what can't be built), `INVENTORY.md`, the briefs `pkg-*.md`, the coders' `reports/`, text fragments in `text/`.

## Rules

- **Fix forward, in the owning package's files.** `PLAN.md` section 4 says who owns what. The contract in section 5 decides who is wrong when two sides differ.
- **Never weaken a test.** An old expectation changes only when the brief names the change. A new test that fails shows a bug in the code until you have proved that the test is wrong. No `skip`, no longer timeouts, no looser matchers.
- **The five promises of the Committer are not yours to relax**: snapshot before anything else, no secret value anywhere, no rewriting after a push, the branch moves only when all commits are made, the person's own edits are never discarded. If one of its tests can't be made green, stop that part and say so; ship without it before shipping it weakened.
- One heavy command per shell call, in the background when it may take over 10 minutes. No clippy while iterating. Never `pkill openidea`; stop only what you started. No `CARGO_TARGET_DIR` tricks.
- No push, no pull request, no reset, no stash. Nothing from the scratch folder goes into the repository: no pictures, reports, fragments.
- Sample and test content is made up. If a coder left a real-looking name, host, machine path or key, replace it before the first commit (step 2).

## Steps

1. **Before.** `git status` must show only the coders' files. Read all of `reports/` first and collect: requests to other packages, new host sentences, expected test changes, things not done. Run `node scratch/impl3/tools/check.mjs` ("EXISTS ALREADY" lines are now expected; "TWO OWNERS" and "MISSING" are not) and compare `git status --short` with it: a changed file outside every package needs a reason in a report.
2. **Look for spills.** Search the diff for `/Users/`, e-mail addresses, `http` hosts that are not `example`, and long random strings. Search `src/features` for imports from one feature to another (`check` in `pnpm lint` finds them too), `#[0-9a-f]{3,6}` in changed CSS and TSX, `(?<` in changed TypeScript, `@keyframes` added outside `src/ui/motion`.
3. **Carry out the requests** from the reports that name a file nobody wrote, in the owner's file.
4. **Texts.** From the repository root: `node scratch/impl3/merge-text.mjs`, read its list, fix the fragments, then `--write`. It may be run again. The host sentences the reports list must be in 22's table (`hostSentences.ts`, `hostWords.ts`).
5. **Rust compiles.** `cargo check -p ide-factory`, then `-p ide-host`, then `-p openidea` (01, 09, 11 first: all else leans on them). Missing crates: `blake3`, `globset` and `regex-lite` are there already; add a new one only if a report proves the need.
6. **Bindings.** `pnpm gen:bindings`. It rewrites `src/bindings.ts` and `src-tauri/tests/commands.snap`: read every new line of the snapshot and compare trust class with the brief of 01 (anything that runs commands, writes files or talks to others is never `always`).
7. **`pnpm gen:theme-docs`** (new tokens), then `pnpm exec oxfmt <changed files>` and `cargo fmt --all`.
8. **Frontend compiles.** `pnpm typecheck`. Work by seam: 14 and 15 first, then 17, 18-23, 24-29, 30-33, 34-35, 36-39, 40-43. An `any` or a cast to get through is not a fix.
9. **Rust tests.** `cargo nextest run -p ide-factory`, `-p ide-host`, `-p ide-run -p ide-jira -p ide-vcs -p ide-core -p ide-remote`, then `cargo nextest run --workspace`, then `cargo clippy --workspace --all-targets -- -D warnings`. Read the Committer's tests yourself, not only their result: the planted key must be looked for in *all* objects of the repository, in messages, logs and sheets.
10. **Frontend tests.** `pnpm vitest run src/ui/motion src/platform src/workbench`, `pnpm vitest run src/features/factory`, `pnpm vitest run src/features/run src/features/build src/features/vcs`, then `pnpm test`. Then `pnpm lint`, `pnpm format:check`, `pnpm knip` (unused exports of the old pages are to be deleted, not excused), `pnpm build`.
11. **Browser tests**, in groups: `pnpm e2e factory`, `pnpm e2e motion.spec.ts` (Chromium and WebKit), `pnpm e2e statusNews.spec.ts statusBarLayout.spec.ts`, `pnpm e2e mainToolbarLayout.spec.ts toolbarHover.spec.ts compactMode.spec.ts workPlace.spec.ts`, `pnpm e2e run build commit sortCommit`, then all.
12. **Look at it.** For each of the 96 artboards open its scene beside its picture, dark or light as drawn, at the drawn width (`INVENTORY.md` has picture and scene). Then all in the other theme, and at 1100 and 900 px. Write down every difference that the plan does not name, and fix it in the owner's files. A page counts only when it was looked at.
13. **The real app.** The `verify` skill (`pnpm dev:app`, Tauri MCP, the port of `pnpm dev:status`), on a *copy* of a fixture project: make it a factory, start one task, watch the Committer, undo a move, run in a worktree, take over, undo the start of a second copy. This is WebKit: look at the motion there. **The debug app has its own data. Do not open the owner's real factory with it**: the record becomes format 2 and older apps can't open it any more.
14. **Smoke and speed.** `cargo build -p ide-host --bin openidea-server`, then `pnpm smoke smoke/run.test.ts -t typescript`, `-t java` and `-t rust` (12 and 37 changed every run), `pnpm smoke smoke/debug.test.ts -t typescript`, `pnpm perf` against `perf/budgets.json`.
15. **Docs.** Read 44's pages against the running app. `npx mint dev` in `docs/` if a page looks doubtful.

If something can't be finished, it is left out as a whole (entry off with a reason, or not shown), never half shown, and it is named in your report.

## Commits

On `dogfood`, many small ones, each with explicit paths (`git add <paths>`, never `-A`), in the repository's style `feat(factory): …`, `fix(factory): …`, `test(factory): …`, `docs(factory): …`. Each should build; where the seams don't allow it, the group builds at its end. Order:

1. `fix(factory)`: hand edits, `tmp/`, `test-results/` and secret files stay out of an agent's commit (git.rs, secrets; its tests): this one is right on its own
2. contracts, record format 2, bindings, command snapshot
3. engine: overview, asking, posting, history · rules · limits
4. the Committer: sorting · Git · record · tools and prompts
5. setup: review · reading and trying · start and undo
6. runs and builds by place (host)
7. motion parts, tokens, DESIGN.md, theme docs
8. icons, faces, names, client, place service
9. notices
10. documents · one task page · overview and criteria · details and history · activity · rows · chat
11. the Factory view · Health · rules · limits · team and access · the other sections
12. board · Lead window
13. setup page and plan
14. Changes with the Committer · Sort and Commit
15. title bar · Run · chooser and console · Build
16. names and lines on the other pages
17. sample scenes and browser tests (with the feature where they belong to one)
18. texts go with the commit that uses them; what can't be split comes last
19. docs

End each message with the attribution lines your own instructions give you. Before each commit run what `CLAUDE.md` asks for the files in it; before the last one, steps 9 to 11 once more on the final state.

## Your report

`factory/reports/integration.md`: result of every command of steps 5-14 with numbers · what you changed in whose files · expectations you changed and why · left out and why · differences from pictures that stay · commits with their hashes · what the testers should look at first.

## Addendum from the orchestrator (binding)

- **Start state:** `dogfood` at `18f25e47b` (round 2 committed as 21 commits + the merge of `origin/dogfood`), clean tree. Round 2's report: `scratch/impl/reports/MERGE2.md` (known failing Rust tests, the CodeMirror patch repair with `pnpm install --frozen-lockfile --config.optimistic-repeat-install=false`, the unstable `HoverCard.test.tsx`).
- **No failing spec is left unexplained.** Round 2 left 128 failing browser specs that already failed before it ("specs that no longer match changed pages"). For every spec in an area this round touches (factory, run, build, workbench title bar and status bar, vcs commit view, search everywhere, settings): make it pass by correcting the spec to the designed behaviour, or the code where the code is wrong; never by skipping or weakening. For failures outside those areas: list each with the first line of its error and whether it fails on `eb287d65c` too.
- **Real names out.** Sample and test content uses made-up names only ("orders", Ida Holm, Noor Bakr, `CRT-…` keys, `example.test` hosts). [removed]
- **Commits:** many small commits on `dogfood`, explicit paths, no push (the orchestrator pushes at the very end after the manual test campaign).

## Addendum, 23 Dec: existing factories migrate (decided by the owner)
- Package 46 (`pkg-46-migration.md`, report `reports/46-migration.md`) audits and tests the upgrade of a factory made by the previous version (`18f25e47b`). Run its upgrade tests early, right after the engine compiles: a failure there blocks everything else.
- Evidence the PR table asks for under "Settings / persisted data": behaviour when starting from data written by the previous version. Produce it: build the previous version's record with its own code (check out `18f25e47b` in a scratch worktree, run a factory scenario through its engine tests' helpers to write a record with made-up content), open it with the new build, and record the result in your report.
