# fix1-run: run, debug and build by place

Last test run: `src/features/run src/features/build src/features/debugger/__tests__ src/workbench/backgroundWork.test.ts src/features/factory/task/placeItems.test.ts`: 4090 passed, 2 failed (both in `debugger/__tests__/java.test.ts`, see "Open"). No typecheck, lint, format or e2e was run.

## Closed

- **H1** `run/ConfigChooser.tsx`, `run/placed.ts` (`isShown`): a click puts the run in the title bar with its place. The marked row, the first active row and "Chosen" follow the run that is really shown. Test: `chooserRunning.test.tsx`.
- **H2** `build/store.ts` (`followLaunchBuild(…, builtIn)`), `workbench/contributions/runDebug.ts`, `run/store.ts`, `run/applicationUpdate.ts`, `debugger/actions.ts`, `debugger/hotswap.ts`: a build before a launch belongs to the folder it builds. Test: `build.test.tsx` (the store only; the callers have no test of the place they pass).
- **H3** `run/autoRerun.ts`: saves are kept per place; a save reruns the tabs of its place only. Tests: `autoRerun.test.ts` (2).
- **H4** `run/executors.ts`, `run/index.ts`, `run/RunView.tsx`, `ConfigChooser.tsx`: coverage, profiler and plugin executors start nothing in a worktree and say why; in the menu they are off with the reason. Tests: `executors.test.ts`, `chooserRunning.test.tsx`.
- **H5** `run/store.ts` (`attachRun`), `processes.ts`, `owner.ts` (`awayHandOver`), `PlacedRuns.tsx`: a run of another window gets its tab first, then Show Console, Rerun, Take Over or Hand Back. Test: Show Console, and that the menu has the others.
- **H6** `RunningItem.tsx`, `RunWidget.tsx`, `index.ts`, `store.ts` (`chooserAtRuns`): `+N` and "Waits" open the list on the first run. Test: `chooserRunning.test.tsx`; `e2e/runPlaces.spec.ts` extended, not run.
- **H7** `placed.ts`, `PlacedRuns.tsx`, `processes.ts` (`giveUp`): Do Not Start for your waiting start without a tab. Not offered when two of one name wait in a place this window does not know. Test: `chooserRunning.test.tsx`.
- **H8** new `factory/shared/passable.ts`, used by `manage/WaitingStarts.tsx` and `task/waitingStarts.ts`: Start Now only for processor, memory and disk. Tests: `placeItems.test.ts`, `chooserRunning.test.tsx`.
- **H9** `processes.ts` (`sayStopped`, `stopRun`, `stopAway`): the notice comes from the title bar, list, menu, shortcut, console and Services, once. "Stop All of Yours" says how many, and that the team's go on. Test: list row and Stop All of Yours; shortcut, console and Services have no test of the notice.
- **H10** `PlacedRuns.tsx`: Stop names the place and who is told. Test: `chooserRunning.test.tsx`.
- **H11** `owner.ts` uses `agoText` of `places.ts`. Test: `RunView.test.tsx` (65 minutes).
- **T2** `text2/run.remove.json`. The catalog test stays red until the fragments are merged.
- **R2** `build-sweep` is now `Sweep` in `src/ui/motion` (`Sweep.tsx`, `motion.module.css`), with both reduced-motion rules. No test.
- **Windows spelling** `platform/project.ts` (`pathKey`, `samePath` built on it), `build/store.ts`, `build/places.ts`, `run/places.ts`. Test: `build.test.tsx`, `C:\` and `c:/`.
- **buildTask.ts**: one line of builds per folder; stale is judged by the new context key `build.runningIn`. Test: `buildTask.test.ts`.
- **backgroundWork.ts**: port, start and owner removed with the host call that fed them. Test adapted.

## Failing tests at the start

- Code was wrong: a rerun stopped a run twice, and the second stop kills it (`run/store.ts`); 57% was shown as 56% (`build/places.ts`).
- Test was wrong: `agentPlace.test.ts` lacked `RunDialogsOverlay` in its mock.

## Title bar, read in CSS and code (not seen in a browser)

- "Exit 1", "Failed" and "Paused" were only in the slot, which is hidden in a narrow window: now also in the chooser button's tooltip and label.
- A long branch or key above the console was cut with no way to read it: the tooltip has it in full, with the title for a task.
- Keys longer than 54 px were cut in the list: the column takes the longest key, up to 120 px.
- The Build window named the place twice: the sentence no longer repeats it.

## Design decisions

- One refusal for all executors, rather than trying which of them would work in a worktree.
- "Works only in the project, not in CRT-733" is both the notice's title and the menu entry's tooltip.

## Open

- `debugger/__tests__/java.test.ts`, "debugs from … with the main class module" (2 cases): expects `javaDebugServer`, the code asks `javaDebugAdapter`. I changed neither file. It also failed in my first run that included the debugger tests, which was after my first edits; I have no run from before them.
- A saved Java file in a worktree does not offer HotSwap to a java-analyzer session there (`debugger/hotswap.ts`, `onJavaSourceSaved` accepts the project's files only). Same kind of fault as H3, not in a row, left.
- With `allowParallel`, two runs of one configuration in one place: the title bar's Stop takes the newest, whichever row was clicked.

## For the integrator

- Merge `text2/run.en.json`, `run.zh.json`, `run.remove.json`.
- Run typecheck, lint, format, knip, and `e2e/runPlaces.spec.ts`, `e2e/buildControl.spec.ts`.

## For testers

- One configuration in the project and in a worktree: click each row, then Stop.
- 900 px and 860 px, both Islands themes: a failed run's tooltip, long keys in the list, the Build window's header, the moving line while building.
- Two windows on one project: open the console of the other window's run.

## For the translation table

Nothing.

## For the docs

`docs/en|zh/guide/software-factory/known-limits.mdx`, "Run and build in a worktree": Run with Coverage, the profiler and run options of plugins work only in the project. To use them on a task's worktree, open its folder as a project.

## After the samples report

- Its list for `run/` was made while I was still editing. All of it is settled: the four texts of `PlacedRuns.tsx` and `executors.ts` are in `text2/run.en.json` and `run.zh.json` under their final wording. The description at `index.ts:1259` is back to its old text, so its entries in all languages are in use again.
- The two stale "…, in {ref}, …" build sentences are in `text2/run.remove.json`.
- The catalog test, run again, names no other text of `run/`, `build/` or `debugger/` without Chinese.
- I added no scene. `sample/scenes.test.ts`: 2 passed.

# Closers

This part replaces what is said above about `java.test.ts`, `allowParallel`, thin tests and the wording of the executor refusal.

Last test run: the same files as above: 4096 passed, 0 failed, no unhandled error.

**Correction to H9 above:** the console's Stop did nothing in my first version. `RunView.tsx` called `stopRun` without importing it; no test pressed that button and I may not run typecheck. The new test found it, it is fixed. I then searched my files by script for used but not imported names of `run/`, `build/` and the helpers I added, and found no other. That does not replace a typecheck.

1. **`java.test.ts`: the test was wrong, the code is right.** The code asks `javaDebugAdapter` which debugger it is and then, for java-debug, `javaDebugServer`; both commands are in the bindings. The code has asked for the adapter since before this round. Commit `11e03f3e3` ("the approved Work canvas, pages") added a test that leaves the mock's `debugAdapter` at `java-analyzer`, and the two cases after it have no reset. They now set `java-debug` themselves. So the failure was there before my edits.
2. **`allowParallel`:** a pick in the chooser is kept as the run itself (`topRun` in `run/store.ts`, `Shown.run` and `shownKey` in `run/top.ts`), also when the tab is changed and changed back. Name, time, owner, port, Stop and Rerun are about that run (`RunWidget.tsx`, `sessionTargets.ts`, `index.ts`). When it ends, or something new starts, the newest is shown again. Test: `chooserRunning.test.tsx`.
   - Consequences: the other run of the same configuration now counts in `+N`; only the shown run is marked in the list; a child of a compound that is clicked comes to the title bar itself, where the compound stayed before; picking another Flutter device drops the pick. The last two have no test.
3. **Tests added:** H2 `run/store.ts` passes the place (`places.test.ts`). H5 Rerun (`places.test.ts`) and Take Over (`chooserRunning.test.tsx`) act after attaching. H9 the notice from the shortcut and from the console's Stop (`RunWidget.test.tsx`). Still without a test: the place passed by `debugger/actions.ts`, `hotswap.ts` and `applicationUpdate.ts`; the notice from Services.
4. **Refusals:** the notice and the menu entry's tooltip now say "Run 'Orders API' with Coverage works only in the project, not in CRT-733": the executor by its menu name, and the folder. The notice adds "Run it in the project, or open that folder as a project." The entries are off in the chooser. Tests: `executors.test.ts`, `chooserRunning.test.tsx`. `text2/run.en.json` and `run.zh.json` have the new wording.

For testers: two runs of one configuration that allows several, in one place: click the older, check the port, Stop. Then the console's Stop button on any run.
