# Wave 4 brief (all coders). Read after CODERS.md.

You work in `../openidea-repos` (branch `repos`). You RUN NOTHING: no cargo, pnpm, vitest, playwright, formatter, linter; no Git state changes. You write code AND its tests; one single agent builds and tests everything afterwards. Example content is made up. You are the ONLY coder of your package; never message another agent.

Your package is its section in `PACKAGES.md`, with `CONTRACTS.md` and `RISKS.md`. Boards: `design/work-board/canvas-source/src/repos.mjs`, `design/work-board/canvas-source/logic/repos.js`, `design/work-board/canvas-source/boards-repos.mjs`. Text fragments `text/<pkg>.{en,zh,remove}.json`; report `reports/<pkg>.md` with "Not done or different", "Needed from others" (exact text), "Tests", "Least sure of". Waves 1 to 3 are written, uncompiled: where a report (last section first) differs from a contract, the report is right. Read those you build on.

All of wave 4 writes at once: change only the files your section owns, call the others by the contract's names, and at the end read their code as it then is and make your calls fit. Icon buttons with tooltips for row actions; little text; keyboard; nothing overflows at 900 px; both themes; a Jira task is named by its key only. Keep every line of earlier waves and the Follow hooks (`follow/FOLLOW-PACKAGES.md`, "Hooks for other packages").

## Leftovers of earlier waves that fall in your files (do them too)
- **4A** (`F/{model,state,policy,engine}.rs`, `view.rs`): 3C: a reading with `trouble` AND a commit was read in part: the merge removes nothing (`F/network/merge.rs`: that file goes to 3X; you only if it needs a model field). 3G 7: `takeOutKnowledge` leaves a `NetworkChange` that `undoKnowledge` with `mine` takes back (3X writes it in `F/engine/network.rs`; model part yours).
- **4C** (`H/{runner,prompts,tools,mod}.rs`): `mod landing;` → `pub(crate) mod landing;`; keep `about_repositories` in `prompts::rules`; call `engine::network::refresh` before a brief is written; the hooks of 4D (`MakeSubTask`) and 4F.
- **4E** (`U/task/Overview.tsx`, `hostSentences.ts`, `U/sample/client.ts`): 3G 1 (`LearnedInTask`); 3F 9; patterns for every host sentence without one in `text/{3A,3C,3D,3E}.en.json` and, at the very end, 4A to 4F.
- **4G**: keep the follow icon, "Follow", "Watching", the repository mark and first-work "Open". A parent has no follow icon.

## 3X: the seams of wave 3 (one coder; owns exactly these files)
`H/repositories.rs` (3D 4), `H/reading/*` (3D/3C 1 and 2, `Owner.why`), `crates/ide-host/src/ops/factory.rs` (3D 1), `F/network/*`, `F/engine/network.rs`, `F/factory.rs` `hand_edit` (3A 2), `F/upgrade_tests.rs`, `H/undo_start.rs`, `H/discovery/quipu.rs`, `H/cli.rs` (3A 3), `U/place/context.ts`, `U/board/Notes.tsx` (3F 1, 2), `U/manage/repositories/{model.ts,ask.ts}`, `U/shared/networkTypes.ts`, `U/sample/network.ts` (3G 2 to 4, 3D 6), 3F's Chinese for "Queue" (队列), `U/follow/activate.ts` (`enabled`, FF's text), `src/ui/icons.tsx` icon `hand` and `U/follow/Stage.tsx` (FD's wish), `e2e/factory-sections.spec.ts` (3F 5), `src/features/agents/place/AgentsFrame.test.tsx` (FF), `U/sample/scene.ts` and `SCREENS` in `e2e/factory.spec.ts` for ALL scenes named in every report (2C to FF; wave 4's own scenes: `sample/scenes/{brief,wrongRepository,parts}.ts` as `briefScenes`, `wrongRepositoryScenes`, `partsScenes`, names from the boards), `e2e` stand-in `standin.mjs` answers (3D integrator note).
Then check the seams between 3A, 3B, 3C, 3D and 3E by reading: every call against the real signature, `FactoryChanged.network`, `network.notice == "repositories"`, "`name` joined, read only" against `hostSentences.ts`. Fix what is in your files, report the rest.

## 4X: the seams of wave 4 (one coder, alone in the tree: may edit any file)
Write only, run nothing. Read "Needed from others" and "Not done or different" of reports 3X and 4A to 4H; check each request against the code as it is now; apply those still open, each with its test. At least:
1. 4F 1: Clean Up of left folders, in `resources.rs`, `runner.rs`, `state.rs`, `limits.rs` together. Uncommitted work is never lost: a check that fails or can't be made means the folder stays (`../factory/reports/safety-delete.md`).
2. "Try Again" for a refused sub-task: 4A's action `MakeSubTaskAgain` to 4B's `parts::try_sub_task_again`, sent from 4G's menu. One name everywhere.
3. 4D: the `DropSubTask` arm and its lane, both `move_whole` calls, `parent: None` in every `Mirror` literal, no second board card for a sub-task that Jira's sync brings before its part is linked. 4B: `take_parts_away` puts the ticket back to Planned.
4. 4A: new actions in the match of `engine/scenarios.rs`, field names in `store/upgrade_tests.rs`.
5. Own words given as an answer to a brief reach the Architect (4A, 4C, 4E).
6. 4E: `task/overviewLines.ts`, `shared/hostWords.ts`. 4G: `<SubTasks>` in `Overview.tsx` after `<Brief>`. 3X: `Owner.why` in `One.tsx`. `board_wrong_repository` in `H/steps/words.rs`.
7. `SCREENS` in `e2e/factory.spec.ts` and `sample/scene.ts`: every scene of 4E, 4F, 4G, 4H, once each.
8. `hostSentences.ts`: a pattern for every sentence in `text/{3A,3C,3D,3E,4A,4B,4C,4D,4F,4H}.en.json` that the host sends and that has none.
Then read across the seams 4A/4B/4C/4D/4F: every call against its real signature, every `EffectKind` and `Action` handled in every match, no effect sent twice after a restart.
Leave the integrator's jobs alone (Cargo.lock, bindings, merging text fragments, formatting). Do not change the rule that three open questions stop new starts: that is the owner's decision.
Report `reports/4X.md`: a table (request, applied where, or why not), then ONE list "For the integrator" that joins what is left from ALL reports 1A to 4X, without doubles.
