# 34 changes-commit

Nothing was built, type-checked, tested, formatted or seen on a screen. Everything was only read against the code on disk.

## Files (`src/features/factory/task/`)

- New: `commit/{sheet.ts, SheetList.tsx, ReasonBar.tsx, sheet.module.css, sheet.test.ts, SheetList.test.tsx}`, `e2e/factory-commit.spec.ts`
- New, extra, in `commit/`: `SheetChanges.tsx` (the view) · `FilesDiff.tsx` (the diff parts moved out of `ChangesPage.tsx`) · `moves.ts` (actions, notices, Undo) · `reasons.ts` (icons and words) · `texts.ts` (both sides from the masked patch) · `shownFile.ts` (for the actions) · `tops.ts` (top of the repository and of the worktree) · `walk.ts` + `walk.test.ts` (when the diff follows the list) · `testSheet.ts` (test data)
- Changed: `ChangesPage.tsx, changesView.ts, activateChanges.ts, workSoFar.ts, patch.ts, patch.test.ts, changes.module.css`, `e2e/factory-changes.spec.ts` (name of the message box)
- Changed outside, as assigned later: `src/features/vcs/{DiffEditor,ImageDiffHost}.tsx` (`counterText`), their tests `src/features/vcs/__tests__/{diffToolbar,imageDiffHost}.test.tsx`, `src/platform/keymaps/{intellij-macos,intellij-windows,vscode-macos}.ts`, `src/platform/keymaps/eclipse.test.ts`
- Not changed: `changesDiff.tsx, ChangesThread.tsx, changesThreads*, PatchView*, changes.test.tsx`
- Texts: `34.en.json`, `34.zh.json`

## For package 30 (or the integrator)

The proposed change of a question now opens whatever else the task has, through the new action `factory.changes.proposal`. The old call still works, but still opens the newest result.

- `shared/NeedsBadge.tsx`, "Show What It Changes":
  `void executeAction("factory.changes.proposal", { task, decision: decision.id });`
- `shared/NeedsBadge.test.tsx`, about line 130: expect `"factory.changes.proposal", { task: 50, decision: "d50" }`.

The page says "Proposed by Lead", the question, and "Show the Task's Changes". Once the question is answered, the task's own changes show.

## For package 20

Nothing. `sheetLine` has the shape that `Details.tsx` uses.

## For package 42

- `52:sheet:left` in `texts`: the masked patch of every file in `left` and `sorting`. A file that is too large has only its `diff --git` line; a picture has an `index a..b` line and no body.
- `vcs_file_at` must answer for the candidate's `base` and `commit`, and `fs`/image reads for `test-results/refused-order.png` in the worktree.
- The e2e spec expects the canvas files and reasons: 2 commits, 3 kept and 5 left files in `CommitTask/CommitLeft/CommitLeftLight`, `.env.test` with its key on line index 1.
- No unmasked value anywhere in a scene, not even in the worktree files. The spec looks for the canvas value with a letter after its dash, in the markup and the console.

## Differs from the brief or the pictures

- **A secret has Discard** when the host allows it, as on the canvas; the brief names only Not a Secret.
- **`sheet.note` is shown** as one line above the list. The canvas has no place for it, but it is how a refused move is told.
- **After the push:** no Leave Out, Discard, Move, Undo or message edit. The commit's tooltip and F2 say why, and the notice after Include says that it can't be undone.
- **Leave Out** shows the file under "Left out" at once, without buttons, until the commits are new.
- **Lines the patch leaves out** come from the file before the change. Where a secret was found, or that text does not match, they show as "…", so that nothing unmasked is read.
- **A file in two commits** shows the change of each commit; comments and coverage stand on the last one.
- **While a proposal waits, the worktree is read too** (`workSoFar.ts`), so that the way back has something to show. What is shown first is as before.

## Added after the first report

1. **`counterText`** is an optional prop of the diff viewer, for text and pictures. Without it the counter is as before. Packages 20, 21 and 35 pass no counter, so there is only this one.
2. **The keys of the list are actions with default shortcuts**, which Settings shows and can change:

   | Action | Default |
   | --- | --- |
   | `factory.changes.leaveOut` | Space |
   | `factory.changes.include` | Space |
   | `factory.changes.editMessage` | F2 |
   | `factory.changes.moveToTask` (new) | none; the list never had a key for it |

   - `keyWhen: "factoryChangesList"` limits the keys to a file row that has the keyboard. `when` stays `projectOpen`, so Search Everywhere finds the actions also when the keyboard is in the diff.
   - Leave Out and Include share Space: only the one that is possible is enabled.
   - F2 on a pushed commit still says why the message stays.
   - A row that gets the keyboard is now always the shown one, because the actions are about the shown file.
   - The other presets take the keys from IntelliJ or VS Code. In Eclipse F2 is also Quick Documentation; the pair is listed in `eclipse.test.ts`.
3. **Paths start at the top of the repository** (`commit/tops.ts`, `useTops`): the root from the host's list (`useVcs`) that holds the project, and the worktree's folder without the project's folder at its end. Until the list is read, or when the root is spelled another way there (a link), the project's folder is used, as before. Tests: "a project that is a folder of its repository" in `SheetList.test.tsx`.

4. **Discard and Not a Secret are actions too:** `factory.changes.discard` and `factory.changes.notASecret`, without a default key and enabled when the bar would show the button. **Discard has no confirmation**, in the bar or as an action: neither the brief nor the canvas has one. It is done at once, the copy is kept, and the notice has Undo.
5. **Moving through the list.** Before this, every row that an arrow key reached gave the viewer a new file, also while the key was held. The Commit window has no delay to copy: its preview follows the selection directly. Now (`commit/walk.ts`, `useWalk`):
   - The list and the bar follow every key. The diff shows the first step at once; steps less than 150 ms apart show only the file where they end.
   - Steps from the diff itself, links and a changed list start no delay. A changed list also ends one.
   - Until the keys rest, the diff can be of another file than the row and the bar. The actions and the bar are about the row.
   - Tested in `walk.test.ts` with a clock that is set by hand. How smooth it is was not measured; hold the arrow key in a long list in the real app.

## For package 41

In a project that is a subfolder of its repository, the diffs of a **try** and of **unfinished work** don't find their files. `candidate_diff` and `work_diff` (`crates/ide-host/src/factory/versions.rs`) name files from the top of the repository, but the page joins them to the project's folder. In `src/features/factory/task/ChangesPage.tsx`:

- line 51 (`FileChange`, for `openDiff` at 32), line 332 (`CandidateChanges`) and line 425 (`WorkChanges`): `root` is the project's folder; `diffOf` joins it in `commit/FilesDiff.tsx`, lines 29 and 40.
- lines 388 and 429: `workspace.path` is the project's folder in the worktree; it is joined at 211 (`source`), at 408 (`readNow`, which then fails) and for coverage in `commit/FilesDiff.tsx`, line 154.

The fix is `const { root, checkout } = useTops(detail, project)` from `./commit/tops` in the three components, with `project` as the `root` of today. `FileChange` has no `detail`, so it needs `root` as a prop.

## Check first

- The toolbar rules for narrow widths in `sheet.module.css` go by the order of the buttons, because the viewer gives them no names.
- Focus after a move in WebKit; both themes; 1440, 1100 and 900 px; motion between the groups.
- No test runs the action `factory.changes.proposal` itself; the page behind it is tested.
- Shortcuts in the real app: Space and F2 on a row, and Space in the message field, which must type a space.
- `oxfmt` will reflow some lines.

## New host sentences

None. Eight texts are also in fragment 22 and six in 35, with the same Chinese.
