# B: the Rust host (packages 05, 07, 08, 12, 13, 46) and the docs (44)

Read-only, state on disk at 23:38. Nothing was compiled, no test was run: "done" means the code is on disk and reads right. Package 46's coder is still writing (`store.rs`, `store/upgrade_tests.rs`, `reviewing.rs` changed after 23:32; its report is still the one of 23:30).

## Counts

| Check | Total | Done | Done but untested | Partly | Missing | Deliberate | Integrator |
|---|---|---|---|---|---|---|---|
| 1. INVENTORY, host part (App. C §3: 14 rows, 5 "up to date" bullets, the gate; App. D §C.1-3, 6-11; App. D §G 6, 7, 8, 13) | 33 | 31 | 1 | 1 | 0 | 0 | 0 |
| 2. Checklists, tests and addenda with a box (05: 15, 07: 18, 08: 18, 12: 13, 13: 10, 44: 8 of 10) and 46's items 1-11 | 93 | 87 | 3 | 1 | 0 | 2 | 0 |
| 3. Requests in my reports (07: 2, 08: 5, 12: 6, 13: 2, 44: 1, 46: 9) | 25 | 22 | 0 | 0 | 1 (optional) | 0 | 2 |

How far these counts reach:
- Tests were matched to the checklist lines by name. Only part of the bodies was read.
- HANDOFFS lines from my packages were used to look for gaps and were not ticked one by one, so they have no count.
- `landing.rs`, `versions.rs`, `resources.rs`, `permit.rs` and the later part of the `ops/build.rs` diff were read in parts only.
- App. D §C.4 and §C.5 are counted in A. The other ten traps of §G are about the pages and were not checked here. App. C "must not regress" (19) was not checked line by line.
- 44: two boxes of its list ("None", reduced motion) do not concern docs. For 14 pages in each language, links, anchors, `docs.json` entries and the number of headings and list items were compared by script: no difference. The text was read in full for 8 English pages; of the Chinese pages only the corrected passages (`updating`, `recovery`, `vcs`) were read. Numbers looked up in the code and right: 60 days, 14 days, 30 days, 32 MB. Most of the "Claims not verified in the code" in 44's report stay unverified.

Seams a compile trips on, looked at by script and by eye, no fault found:
- `mod` lines of all new files; `use` paths; arity of the changed functions (changed lines only); the `domain!` lists (`run_place_list`, `run_take_over`, `run_hand_back`, `build_marks`, all factory commands).
- `may_leave`: `runner.rs:1091, 1231` (through :1215), `landing.rs:618`, `permit.rs:786, 1215`, `tools.rs:98, 1401`.
- `without_push`: `runner.rs:297`, `checks.rs:120`.
- `saved::keep` / `save`: every caller passes a kind (`mod.rs`, `runner.rs`, `landing.rs`, `committer/stage.rs`, `discovery/trying.rs`, `undo_start.rs`).
- `src-tauri/tests/commands.snap` lacks 18 commands. `pnpm gen:bindings` writes them (integrator).

## Gaps

| # | Rank | Check | Item (source) | Verdict | Evidence (file:line) | Package | Exact work to order |
|---|---|---|---|---|---|---|---|
| B1 | wrong behaviour | 3 | A named test that the Committer leaves out is not noticed (HANDOFFS:44) | missing | `tools.rs:907-910`: `tested(…)` looks at files on disk, then `committer::hand_over`. Files left out are no longer "uncommitted" (`committer.rs:807-814`), so the candidate goes on without the test its criterion names. | 05 | In `tools.rs`, `board_built`, after `hand_over` and before `factory.hand_over`: for each `tests[].test`, take the file as `tested` does (`flow_runs::file_of`, line number cut off, from the project folder or the root) and check that it is in the tree of `facts.commit`. If not, return `IdeError::invalid` with the check, the file and the reason from the sheet's `left`, and say: have it taken in, or give `why` instead of `test`. Test in `tools.rs`: a test left out is refused by name, one that is committed passes, one with `why` passes. |
| B2 | wrong behaviour | 1 | "Use another machine" does nothing (INVENTORY App. D §G.6). It was so before this round | partly | `setup/HostChoice.tsx:62-68` sends `host`; `SetupStart.host` (`model.rs:3836`) is read nowhere in `discovery.rs`. The project is read again here, and the dialog closes as if it had moved. Reached from `setup/Review.tsx:191` (project from an idea). | 07 and 32 | 07: at the head of `Discovery::start`, when `start.host` is set and is not this host's name, return `IdeError::unavailable` with "The factory lives where the project is. Open the project on {host} to set it up there." Test: refused, and the kept review is unchanged. 32: remove the "Use another machine" link and the dialog, or show that sentence in it. Sentence to 22. |
| B3 | wrong behaviour (language) | 2 | The sentence for a copy that can't be written has no translation now (46, second round) | partly, coder at work | `store.rs:435-436` ends with "Nothing was changed, and the project's files open as usual." The entry `shared/hostSentences.ts:432` still ends at "({why}).", so the Chinese page shows English. The three new notes of `reviewing.rs` are in (`:897-899`). | 22 | Add the last sentence to `:432` and to its Chinese text; one line for it in `hostWords.test.ts`. Remove the old key. |
| B4 | missing test | 2 | Hand Back while a real member still works on the task (brief 12) | done but untested | `ops/run.rs:1723` `still_works`: the branch with a role has no test. The test at `:1978` has no factory member as owner. | 12 | In `ops/run.rs` tests, with a running factory: hand back works while the member is on the task; refused with "… does not work on this any more" once `member.task` is another one or the member is gone. |
| B5 | missing test | 1, 2 | A member's own build: `build_project` and a routed build command followed to its exit code (brief 13) | done but untested | Report 13:41: "No test covers a real factory member as the owner". | 13 | In `ops/build.rs` tests: a member's `build_project` marks its worktree with role and task and leaves the project's mark alone; a routed command that ends with 1 becomes "failed". |
| B6 | missing test | 2 | Shortcuts of the previous version still work (brief 46, item 8) | done but untested | Report 46: "read only: every old id was searched". Run selection is tested (`run/places.test.ts:396`), skills and plans too (`upgrade_tests.rs:558`). | 46 | One frontend test with the action ids of `18f25e47b` that had a default shortcut or stood in a menu: each is still registered. |
| B7 | missing test | 2 | `board_push` as a whole, and the two `permit::may_leave` calls in `tools.rs` | done but untested | `tools.rs:897-901`, `:98`, `:1401`. The functions behind them are tested in `permit.rs`. | 05 | A test through `call(…, "board_push", …)`: a granted push goes out; with a secret in a commit it is refused and the remote is unchanged. |
| B8 | missing test | 2 | What the person changed in a copy to try, and in the Committer's copy, is saved first | done but untested | `mod.rs:316-350` `try_candidate`; `committer/stage.rs:98, 119` `mark_whole`. | 08, 10 | In `mod.rs` tests: change a file in `try-*`, try another candidate, the file is in `recovered/` marked `task`. In `committer/tests.rs`: a copy set aside is marked whole. |
| B9 | missing test | 2 | A start with tickets, from the plan to the board | done but untested | The parts are tested (`discovery/tests.rs:575-700`). `ops::factory_activate` is tested without tickets (`tests/integration/factory.rs:741`). | 07 | Extend that integration test: a review with a Jira ticket of the person and a site; after `factory_activate` the card is theirs, the site is in `workflow.toml`, and Undo takes it out. |
| B10 | cosmetic | 3 | The Jira queries exist twice (HANDOFFS:103) | done, doubled | `mirror.rs:17-19` and `discovery/trackers.rs:28-29`; `ticket` (`mirror.rs:131`) and `on_board` (`trackers.rs:343`). If one changes, the plan and the board show different tickets. | 07 | Make `ASSIGNED` and `FOLLOWING` `pub(super)` in `mirror.rs`, use them in `trackers.rs`, delete the copies. |
| B11 | cosmetic | 3 | `undo_start.rs` repeats `resources::OUTPUT` (report 08, request 5, optional) | missing | `undo_start.rs`, `resources.rs` | 08 or integrator | Make that list `pub(super)` and use it. |

Also open, ordered in A: `person_start` with a running factory (A2), `"try"` in `TEMPORARY` (A4), `FactoryService::start_now` without a caller (A5).

For the integrator: some tests end early without their tools and then pass without having checked anything. `a_java_application_in_a_worktree_runs_the_worktrees_classes` needs `mvn` and `JAVA_HOME`; the worktree output tests in `ops/build.rs:3967, 4059, 4137` need a JDK. Look for "skipped" in the output.

## Deliberately not done

- .NET results from the console output, not from trx (brief 07 allows either): report 07, "Not as the brief says"; HANDOFFS:82.
- A new desktop with an older paired server is not refused, which brief 46 item 9 asks for: "The desktop never reads the record, the server does, so formats can't clash there. … I kept that and did not lock the whole factory." Report 46, "Not made safe" 2. The coordinator should confirm it, because it departs from the brief.
- No Jira fallback for older factories: "nothing changed, no fallback was needed". Report 46, "Corrections".
- A second OpenIDEA that only follows does not show the update notice: report 46, "Not made safe" 5.
- Members keep the person's sign-ins; pushing is closed through Git's settings, and what still gets through is listed: report 05; HANDOFFS:156, 168. `known-limits.mdx` says so.
- Tomcat, artifact builds, external tools and Java Debug are refused in a worktree, with the reason: report 12; `run/places.ts:86-120`.
- Runs over SSH or in a container keep the project's place and do not wait at a limit: report 12; `limits.mdx:56`.
- An absolute output folder in Project Structure or CMake is not moved for a worktree build: report 12, "For package 13"; HANDOFFS:180.
- The Lead proposes a rule instead of rewording a Health suggestion; an agent's own `git diff` is not masked: HANDOFFS:44.
- Uncommitted files are not taken along at a hand-over: brief 08; the message names their number.

## Unsure

- No test makes `Factory::rehearse` fail (report 46, 7). An old record whose first change can't be stored would settle it; none was found.
- Going back to the older version was never tried by anybody. Part B of 46's steps for the testers settles it.
- `Discovery::accept` waits up to 10 s for the copy of main (`discovery.rs:477`) and then starts all the same. What a build that ends later does to the new factory's notes was only read. A test with a build that does not stop would settle it.
- Whether the final report of 46 changes more than B6: read it again when its coder has finished.
