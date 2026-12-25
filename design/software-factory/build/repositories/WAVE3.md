# Wave 3 brief (all coders). Read after CODERS.md.

You work in `../openidea-repos` (branch `repos`). You RUN NOTHING: no cargo, pnpm, vitest, playwright, formatter, linter; no Git state changes. You write code AND its tests; one single agent builds and tests everything at the very end. Example content is made up: never real names, hosts, URLs or ticket keys.

Your package is its section in `PACKAGES.md` (3A-3G) or `follow/FOLLOW-PACKAGES.md` (FD, FE, FF; also its "Hooks for other packages" and "Cannot be built as drawn"), with the contracts in `CONTRACTS.md` / `follow/FOLLOW-CONTRACTS.md` and the risks in `RISKS.md` / `follow/FOLLOW-RISKS.md`. Boards: `design/work-board/canvas-source/src/{repos,follow}.mjs`, `design/work-board/canvas-source/logic/`, `design/work-board/canvas-source/boards-*.mjs`. Text fragments `text/<pkg>.{en,zh,rename,remove}.json`, report `reports/<pkg>.md`.

Waves 1 and 2 are written, uncompiled. The reports are the truth where they differ from the contracts: read those of the packages you build on, last section first.

Still being written while you start (re-read the file just before you edit, keep hunks small, never undo their lines):
- 2B: `H/{mod,runner,resources,repositories}.rs`, `H/discovery/trying.rs`, `ops/factory.rs` (only `factory_repository_look`)
- 2C: `src-tauri/src/checkouts.rs`, `src/features/vcs/store.ts`, one line in `U/task/Details.tsx`, `crates/ide-host/src/ops/run.rs`
- 2E: `U/task/firstWork/`, `U/sample/scenes/reposTask.ts`
- FB: `H/steps*`, `crates/ide-agent/src/{lib,factory}.rs`, `H/committer` (commit subjects)
All other wave-3 coders write at the same time: only your own files. What you need in another's file goes into your report as exact text under "Needed from others".

## Extra for one package
- **3F**: the Follow patterns (`HOST_DOING`) are ALREADY in `U/shared/hostSentences.ts` (2E): do not add them again. Add FB's one new line (reports/FB.md, "Needed from others" 4) if it is missing. Adding the `repos` section makes 2D's "Open Repositories" appear in the board's filter menu.
- **3G**: 3F writes `marks.tsx` and `model.ts` now, as printed in C18: use exactly those names.
- **3D**: reviewers are empty in 2B's repository look until you read them: say in your report the call 2B's code must make.
- **FD**: lock and "Hidden: it looks like a key" ONLY for `hasSecret(step)`; `isWithheld(step)` shows kind, path, numbers and state quietly, no sentence about its content (`U/follow/model.ts`; reports/FC.md last section). Following a parent = Everyone with `partsOf`, passed to `followRows`. `FollowRow.number` can be null.
- **FE**: `activateFollow` must call `startFollowStore()` (reports/FC.md). Export `activateFollow` from `U/follow/activate.ts`; FF calls it.
- **FF**: `U/index.ts` also needs 2F's line `startRepositoryFolders()` and its mock in `index.test.ts` (exact text in reports/2F.md). Keep 2D's and 2E's changes in the card, menus and details (repository mark, "Repository", first-work "Open").

## ONE coder per package (added 25 Dec 02:22)
Wave 3 was started twice by mistake; the second set is stopped for good. The ONLY coders are: 3A (agent), 3B (agent), 3C (agent), 3D (agent), 3E (agent), 3F (agent), 3G (agent), FD (agent), FE (agent), FF (agent). Never message another id: a message wakes a stopped agent.
Before your next edit, re-read your files: they may hold pieces the stopped coder wrote between 02:09 and 02:20. Take them over: keep what is good, one consistent whole, nothing doubled; say in your report what you found.
