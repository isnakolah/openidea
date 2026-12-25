# Package 39: build

Nothing was run: no type check, no test, no formatter, no screenshot.

## Files
- Changed, all in `src/features/build/`: `store.ts`, `index.ts`, `BuildTitleItem.tsx`, `BuildView.tsx`, `Build.module.css`, `followedBuild.ts`, `build.test.tsx`, `followedBuild.test.ts`.
- New: `src/features/build/places.ts`, `places.test.ts`, `BuildMenu.tsx`, `e2e/buildControl.spec.ts`.
- Texts: `text/39.en.json`, `text/39.zh.json`. No renames or removals.

## Checklist
Written, except what depends on others:
- "Build Before Every Run" is in the menu only once an action `run.buildBeforeRun` is registered (37).
- Somebody else's build can not be stopped (13 has no command): "Stop Build" is then off, with the reason.
- An agent's build has errors but no output: the window says "The output of this build was not kept."
- A new build of the same folder clears the mark's errors when it starts.

## Changed on purpose, for every project
- The group shows when there is something to build, whatever run configuration is selected. Before, a Maven or Gradle project hid the hammer for a script configuration, and Cargo, Go, .NET and TypeScript had none.
- `package.json` without `tsconfig.json` counts as nothing to build, though `build_run` would accept it.
- The Build window's header buttons are always visible (`actionsShown`), and "Build Again" replaces the "Rebuild Last" icon for builds. Compile File, publish and format keep the icon.
- A successful build with warnings is an `info` notice (from 16). Test added.
- Existing expectations are unchanged; only typed `BuildState` literals and the fake backend gained fields.

## For the integrator
- Order: bindings (12, 13) first, then 14, 15, 36, 37, 39. Merge the texts before the tests: sentences with a count use `build.errors.count` and `build.errors.built`.
- `BuildBackend.run` has a last parameter `place`; `commands.buildRun` gets it after `cmake`.
- Look at first: the group at 28 px and in compact mode, the header at 900 px, and other tests that expect Build inside Run's group.
- The npm-only e2e test runs in the browser, where folders are not read: it shows only that nothing appears without a reason. The rule itself is tested in `places.test.ts` (`namesBuild`).
- Unverified most of all: `src/features/build/store.ts`, the change from one build to one per folder (`parked`, `showBuildOf`, `followPlace`).

## For package 37
- Register `run.buildBeforeRun` with `toggled`; the menu takes its title from the action.
- Before-launch builds must pass `place` to `build.buildProject`, `build.buildModule` and `build.buildArtifacts`: `{ place: <root>, activate: false }`. Without it they build the place shown now, which may not be where the run starts. `build.stop` takes `{ place }` too.
- `build.running` is about the place shown now. `build.lastStatus` is set by the build that ended last, in any place: read it right after the action's promise.
- `buildTask.ts` refuses while `build.running`; with a `place`, ask `isActionEnabled(getAction("build.buildProject")!, undefined, { place })` instead.
- Title bar: stop drawing items of group `run` (as 36 asks). `build.project` has no group any more.

## For packages 37, 42, 43 (scenes)
Fill `useBuildMarks` from `src/features/build/places.ts` after the project is open (opening it clears the marks), with `endedMs` on today's date, else the sentence names the day. `e2e/buildControl.spec.ts` expects:
- `BuildRunning`: project `orders`, running, by you, with a `share`.
- `BuildFailed`, `BuildFailedLight`: place `#49`, failed at 15:04 by the Builder, two problems, `WaitingList.cs` with `line: 30` first; Build window open.
- `MotionRun`: project `orders`, `changedSince: "Shop.cs"`.

## Other packages
- 13: used as described. 36: `group: "run"` is gone. 16: done.
- 15: a getter beside `useWorkPlace()` could replace my `workPlaceNow()`.
- New host sentences: none.
