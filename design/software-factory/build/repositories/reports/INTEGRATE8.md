# Integration 8

- 25 Dec 07:54 started; repos at f7142d9dc
- merged dogfood f5e078906 into repos (no conflicts); backup branch `repos-wip-backup` at f7142d9dc
- texts merged with run8/texts.py (removals first, 4X last): text/en 15396 -> 16237, en 1102 -> 1171 keys
- read against safety-delete.md: resources.rs (left_behind, in_use, finish_move, home_of), moved.rs, copies.rs (clean, remove, look), repositories.rs (clear_part), steps/store.rs forget: a failed look keeps the folder in each. Mutation proofs still to run
- first cargo check --workspace --all-targets running: run8/check1.log
- ADDED TASK (coordinator, from the owner): remove 'Made by OpenIDEA…' line from Jira sub-tasks; track only in the factory's record (attempt recorded before the request: part, parent key, summary, time, known sub-task keys; then key). One candidate: take; none: make; several or failed look: ask. Undo deletes only recorded keys that are unused. Old records read. Tests listed in the message; docs/reports updated. List (don't change) all other texts written to Jira/ADO/PRs/commits that name OpenIDEA, the factory or an agent.
- CHANGED (coordinator: the owner decided): merge branch review-fixes too, its five commits kept as they are; notes in REVIEW-FIXES-BRANCH.md
- merged review-fixes (exactly the five commits, clean worktree there); one conflict: imports of store.test.ts; its committer test adapted to saved_before's new argument
- CHANGED (coordinator: the owner decided): a waiting brief (DecisionKind::Brief) does not count towards the three open questions; everything else counts; engine and window must say the same; 3 tests
- ADDED TASK 2 (coordinator, from the owner): sub-task title+description follow the team's own standard: host gives the Architect up to 5 recent sub-tasks (else ordinary tickets) of the same Jira project + parent's text, masked, limited, quoted as data; returns title+description per part; none -> verb title + Context/What to do/Acceptance criteria; no word about us; shown folded in the part's row before approving; approved text = sent text, kept in the record, also on second try. Tests listed in the message (prompt data, common format, injected instruction, approved = sent twice, no word about us, brief shows it in both themes and at 900). Assignee stays the signed-in person.
- brief-doesn't-count change written (policy::holding_starts; view, briefing, prompts, scenarios; tests in engine/brief/tests.rs), not yet compiled
- sub-task tasks 1+2: engine/host/jira code and Rust tests written; UI of title/description in the brief row still to do
- NEW ORDER (coordinator, from the owner): EARLY INSTALL with a short gate, the push still waits for the full gate. Gate: compile, bindings, typecheck, build; mark removal + waiting-brief change; ide-factory, ide-host factory::, mutation proofs of the deletions, format 2->3 upgrade (copy kept before write, failure leaves old), vitest factory, e2e factory.spec. Then copy /Applications/openidea_dogfood.app to ../openidea-dogfood-previous.app, `pnpm dogfood:local`, heading "EARLY INSTALL" here, SendMessage to "main". Afterwards everything else, push, second install.
- ide-factory: 752 passed, 1 ignored (secrets timing). ide-jira 50 passed. Whole workspace compiles. Bindings generated (2 passed).
- Tests changed: moved.rs `staying...` (looked at the question's message instead of the answer's); brief/tests.rs `answers` marks the step as started, as the host does; names.rs `task_in` and `Pulls.problem` removed (nobody used them) with their two test lines; landing.rs test got the new third argument.
- ide-host `factory::`: 773 passed, 0 failed (first run 13 failed). Faults fixed: landing failed when the knowledge folder is ignored by Git (landing.rs with_own_files); a clean-up receipt lost what it finished of an earlier one (resources.rs clean); a game's picture was kept as the Tester's browser picture (steps/words.rs). Set-ups of tests that were not like the host: may_touch in the landing test, version records in the try test, record taken over after a restart (reading/run.rs), host set in mod.rs `opened`, a task under way instead of planned, only the branch question counted, candidate on its own branch, tokio in push_check, has_type back in sub_tasks.
- vitest factory+platform: 14 of 4627 failed, all texts/looks (list in run8/v-factory.log), being fixed.
- NEXT: mutation proofs with temporary switches (files saved in run8/mut/, MUST be restored), then build, e2e factory.spec, install.
- vitest factory+platform again: 4618 passed, 0 failed, 9 skipped; typecheck clean. Tests changed: see list above plus TaskStatus (SubTasks.tsx draws the mark beside its word), board/repositories (tasks are called by their key), overviewLines (a sample with an open question), Activity (opened the scene twice), sample/client (this scene has no connections). A host list {names} no longer swallows a whole paragraph.
- NEW ORDER: another agent commits and pushes a snapshot (branch repos-snapshot). No commits on `repos` until the coordinator gives the pushed head; then fetch, `git reset --soft <head>`, commit only what changed since, small commits.
- Mutation proofs: 16 of 16 make a test fail (two needed new assertions: a locked/open/shared left folder in resources.rs, the owner in a copy's marker in reading/copies/tests.rs). Switches removed, checked with git grep.
- Snapshot pushed: origin/dogfood = b3438fe77. AFTER the install: fetch, `git reset --soft b3438fe77` (keep repos-wip-backup), check `git diff --cached`, run skill `verify` once before the first commit (or start the debug app and read its log), small commits, push after the full gate.
- e2e/factory.spec.ts: 385 of 389 passed; the four "Notice…" scenes stayed on the app's loading screen at the same moment (machine load had reached 54), and passed when run again one at a time. Counted as load, not as a fault.
- NEWEST ORDER: install, then `git reset --soft b3438fe77`, small commits, plain push, then STOP; everything left under "HELD".

## EARLY INSTALL

- Installed 25 Dec 2026 09:22 to /Applications/openidea_dogfood.app (0.1.62, signature valid). One build, not launched. The app was running (old version) and was not touched: the new one starts at the next start of the app.
- Pushed plainly: origin/dogfood = 0837c9666. It is what is installed, apart from layout and three lint comments (compared with whitespace, brackets and semicolons left out; typecheck clean after).
- NOT the full gate: the push went out on the owner's order after the short gate.

Ran: `cargo test -p ide-factory` 752 passed, 1 ignored · ide-jira 50 · ide-host `factory::` 773 passed (afterwards only tests, one number format and nothing else changed in resources.rs; `factory::resources` + `factory::reading::copies` 45 passed after that) · 16 mutations of the looks before a deletion, each makes a test fail · vitest factory + platform 4618 passed, 9 skipped · `pnpm typecheck`, `pnpm build` ok · e2e/factory.spec.ts 385 of 389, the other four passed when repeated alone (load 54 on the machine).
Not run: `verify` (nobody has started this version), clippy, whole lint, knip, all other Rust crates, whole `pnpm test`, every other e2e spec, screens in both themes, an upgrade of a copy of a real record.

Known faults: none of the kind the gate names. en docs (board.mdx line 37) do not yet say that a waiting brief does not count towards three waiting decisions. Limit: a sub-task with the same title made by the same account between our look and our request can't be told from ours if Jira's answer is lost.

Sub-task text: the brief shows title AND description of each sub-task before approval, inside the row of the repository, which has to be opened (only when two or more repositories change; with one no sub-task is made). Jira gets exactly that text. Missing ones are filled in before it is shown: title "<task>: <repository>", description = the row's own text. Tested in the engine, host and window; not seen on screen.

Going back:
1. Quit OpenIDEA. `rm -rf /Applications/openidea_dogfood.app && ditto ../openidea-dogfood-previous.app /Applications/openidea_dogfood.app`
2. Records: a factory opened with the new version was moved to format 3, which the previous app can't open. In `<data dir of OpenIDEA>/factory/<key>/` the copy from before is `factory.format2.sqlite3`. With the app closed, put `factory.sqlite3`, `factory.sqlite3-wal` and `factory.sqlite3-shm` aside, and copy `factory.format2.sqlite3` to `factory.sqlite3`. Work done since the upgrade is not in it. A factory never opened with the new version needs nothing.

Mistake made and put right: `npx prettier` was run instead of `oxfmt`; the layout got into the snapshot and is repaired in 0837c9666.

## HELD (stopped on the owner's order; in this order)

In ../openidea-repos (branch `repos`, clean, at 0837c9666), with the PATH of INTEGRATE8.md, one at a time:
1. First start of the app: skill `verify`, or `pnpm dev:app`, `pnpm dev:status`; read its log.
2. Upgrade on a copy of each existing record (TESTPLAN §2; counts only). Best before relying on the new app.
3. `cargo fmt --all --check` · `cargo clippy --workspace --all-targets -- -D warnings` · `cargo test --workspace` · `cargo test -p ide-factory --release secrets -- --ignored` · `pnpm gen:bindings` (no difference). Watch `work_on_a_task_does_not_begin_while_its_commits_change`.
4. `pnpm lint` · `pnpm format:check` · `pnpm knip` · `pnpm test` · `pnpm build` · `pnpm vitest run src/platform/locales/textCatalog.test.ts src/platform/i18n.test.ts` · `pnpm gen:theme-docs`.
5. `OPENIDEA_E2E_PORT=1478 pnpm exec playwright test --project chromium` (all; factory-team.spec.ts must pass unchanged).
6. TESTPLAN §4-7 flows; the table feature -> check of §8; missing tests, also hostWords tests for factory.host.parts.unclear / notSaid / notMadeHere.
7. Screens of all new scenes in Islands Dark and Light at 1440 and 900 px into S/shots8/, compared with S/shots2/repos/final/; the sub-task fold of the brief is one of them.
8. Window texts of Limits / holds: check that they say a waiting brief does not count; docs/en/guide/software-factory/board.mdx line 37 (zh is done).
9. Clean-up: generated commands instead of `invoke` by name in repositoryCalls.ts, networkCalls.ts, follow/client.ts; `as unknown as` in the samples; unused texts; docs pages en + zh for what is new; `dogfood` in the branches of .github/workflows/ci.yml.
10. List of all other texts written to Jira, Azure DevOps, pull requests and commits that name OpenIDEA, the factory or an agent. Known: commit trailer `Factory-Landing: #…` (landing.rs), branches `factory/…` (names.rs). Not complete.
11. Bring `dogfood` of ../openidea forward (8 behind): `git -C ../openidea merge --ff-only origin/dogfood`.
12. Small commits, plain push, second `pnpm dogfood:local`. Local branch repos-wip-backup can go then.
