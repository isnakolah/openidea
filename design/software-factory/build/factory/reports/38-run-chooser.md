# 38 run-chooser

Nothing was run: no type check, tests, formatter, lint, knip or browser. Package 37 had written nothing when I finished, so I coded against contract C10 and tolerant field reads.

## Files
- Changed: `src/features/run/{ConfigChooser,ProcessRow,RunView}.tsx`, `Run.module.css`, `chooserRunning.test.tsx`, `chooserPinned.test.tsx`, `RunView.test.tsx`, `e2e/runConfigChooser.spec.ts`.
- New (brief): `src/features/run/RunOwner.tsx`, `src/features/factory/task/placeItems.ts` + `.test.ts`.
- New (helpers): `src/features/run/{owner.ts,placed.ts,PlacedRuns.tsx,RunFace.tsx}`, `src/features/factory/task/waitingStarts.ts`.
- Text: `38.en.json`, `38.zh.json`. Nothing to rename or remove.

## Without a factory
Everything new depends on `useWorkPlaces().factory`. Without it: same labels, widths, order, row buttons and menus. No existing expectation in the three vitest files or the e2e file was changed; I only added tests.

## Not as drawn, or not done
- Run mode of the chooser on a row of "Start in": calls the action `run.run` ("widget") after selecting, so 37's place applies. It restarts a run that is already there.
- Order: this place first, in each place waiting last, then newest. The picture shows waiting starts above other places' runs; the brief wins.
- The project's place shows its branch ("main" in the sample), falling back to its name.
- "Current File", "Save '...' Configuration", the reload button and the tags (test, user, temporary) stay in "Start in"; the canvas lacks them. Fewer than 5 configurations without pins are one flat list; otherwise Pinned, Recent and All stay as groups.
- `RunOwner` is a row above the console, under the window's tabs. Stop is not repeated there: the console toolbar has it. It replaces `AgentRunHeader` in a factory project.
- "Debug" is checked but disabled for a run that is being debugged: there is no call that restarts it without the debugger.
- A waiting start that has no process here has no Stop / Do Not Start: nothing can cancel it from this window. Its "Start Now" works.
- Test counts in a factory project read "14 of 61" as drawn (asked by 37; the brief said "14 / 61"), message key `run.tests.done`: the plain text "{} of {}" is taken by "{index} of {total}". Without a factory the row keeps "14 / 61".
- The build is not listed among the runs in a factory project (39 has it).

## For package 37 (please match)
1. `RunSession` (or `RunProcess`) gains `root`, `owner`, `port` as in `RunInfo`. I read them from the process first, then from the session. Without them every run counts as the project's.
2. Update `owner` in `useRun.sessions` on `runsChanged`. I write it myself after Take Over / Hand Back.
3. A start that waits is a session with status "starting" (or "waiting") and the configuration's name; its `stop()` must give the start up. I match it to the factory's queue by name and task.
4. `putOnTop(configId)` is called for a run in another place too; make it show that place's run if the widget needs the root.
5. "... started past the memory limit." is said by my action `factory.starts.now`. Do not say it a second time. "... will not start." is yours, in `stop()`.
6. Scenes `RunOpen`, `RunOpenLight`, `RunTaken`, `RunWaits`: sessions need a numeric `runId`, `root`, `owner`, `port`; first run Orders API of the Tester in CRT-733 (task 52); `RunWaits` needs `usage.queue` entries with `id`, `yours`, `config`, `place` and memory at 4 of 4. The first three e2e groups expect the dropdown open with the search focused (`RunTaken`: the console).

## For package 18
Call `registerTaskPlaceItems()` from `./placeItems` in `task/activate.ts` and keep its disposer. It also registers the hidden actions `factory.starts.follow` and `factory.starts.now`. Until then there is no "Only in", no waiting row from the queue and no Start Now.

## For the integrator
- Regenerate `src/bindings.ts` first (`RunOwner`, `runTakeOver`, `runHandBack`, `RunInfo.owner`, `WaitingStart.id/yours/config/place`, role `committer`).
- 37 may bring the same text "Open {host} in the Browser"; keep one.
- `e2e/runConfigChooser.spec.ts` needs 37's scenes.

## Host sentences
None new.

## Not checked
Types, tests, format, knip; the look in both themes and at 1440, 1100 and 900 px; motion; long translations; a real Take Over against the host.
