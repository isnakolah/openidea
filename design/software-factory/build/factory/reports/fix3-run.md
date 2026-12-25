# Fix round 3, area run

## Not done, or not proven
- Nothing was built, type-checked, linted, formatted or run in the app or in Playwright. The e2e specs below are written, not run.
- A real window was not looked at. Widths were measured on dumped HTML with the real CSS in Chromium. The Build button (title bar) and "Fix with Claude" (Build header) were missing from those dumps: a stand-in took the place of the first, the room for the second is only calculated.
- Compact mode was not measured again after the last title-bar change (before it, one case overflowed: Windows, 400 px, a run of another place).
- "Fails without the fix" was tried by switching the fix off for 8-S (vcs), 8-P (place button), 10, 11, 15, 16 and the stacked Build window. For the others it is only expected. 4 (header), 12 (Browser), 14 and 18 are CSS: their test reads the style sheet, it does not measure.
- A Build window between 960 and about 1100 px still cuts a long message beside the output. The tooltip has it whole.
- The new Chinese texts were not read by a native speaker.

## Tester items (test2-EF)
| # | Result | Files | Test |
|---|---|---|---|
| 1 | A running run is only shown, in every mode, by Enter, digit or click. A start needs Shift+Enter or an action | run/ConfigChooser.tsx | chooserRunning.test.tsx |
| 2 | A run of another place has that place before its name, never cut | run/RunWidget.tsx, placed.ts, RunControl.module.css | RunWidget.test.tsx |
| 3 | The title bar gives things up in 7 steps, no overflow measured at 1440-400 (web, mac, Windows) | workbench/toolbarLabelWidth.ts, TitleBar.* | toolbarLabelWidth.test.tsx |
| 4 | Below 960 px the messages stand over the output; below 800 px the header's words become icons with tooltips | build/BuildView.tsx, Build.module.css, ToolWindows.module.css | build.test.tsx, run/narrowBars.test.ts |
| 5 | One count, `leftOutIn` (sheet.ts), used by the history too | task/historyLines.ts, commit/sheet.ts | sheet.test.ts, historyLines.test.ts |
| 6 | The Lead's sentence names each thing once | sample/talk.ts | scenes/run.test.tsx |
| 7 | The coverage button no longer promises a way a worktree does not have | commit/FilesDiff.tsx | SheetList.test.tsx |
| 8 | A kept project shows its name beside the pin; the project's branch is there at once | PlaceItem.tsx, vcs/store.ts | PlaceItem.test.tsx, shownPlace.test.ts |
| 9 | Run tabs of several places say the place; of one place only in the tooltip | run/RunView.tsx | RunView.test.tsx |
| 10 | While files are sorted the task is with the Committer, not "Nobody yet". The count of files came from the activity coder's `changeOf` | task/Details.tsx | Details.test.tsx |
| 11 | The list keeps the keyboard when the focused row goes away | commit/SheetList.tsx | SheetList.test.tsx |
| 12, 13 | Follow from 2 and 1 | | |
| 14 | The list may take half the height | commit/sheet.module.css | narrowBars.test.ts |
| 15 | A row that is off and has a reason is reached by arrows and says it; Enter does nothing | ui/Menu.tsx (`why`), ConfigChooser.tsx | chooserRunning.test.tsx |
| 16 | "Yours", generated, made and too large keep their reason after leaving out again | commit/reasons.ts | sheet.test.ts |
| 17 | The bar says "Your edit, 14:20" and "It stays in the folder." | reasons.ts, SheetChanges.tsx | SheetList.test.tsx |
| 18 | Below 520 px who runs it gets a second line | run/Run.module.css | narrowBars.test.ts |
| 19 | The run scenes know their Jira issues | scenes/run.ts | scenes/run.test.tsx |
| 20 | The sample key is masked as the host masks it | sample/sheet.ts | none of its own |
| - | An empty commit message stays open and says why | SheetList.tsx | SheetList.test.tsx |

## From test2-GU
- 6, first part: same as 5 above.
- 12: below 800 px the Browser's driver, device and Take Over / Hand Back lose their words (icon, tooltip, same name for screen readers); below 480 px the address has its own row. Measured 1100-300 px: the sample address is never cut, nothing leaves the bar.

## New scenes (in SCREENS)
RunExit, RunExitLight, RunFailed, RunPaused, RunPausedLight, RunTwice, RunElsewhere, RunElsewhereLight, RunElsewhereNarrow. RunExit, RunFailed, RunPaused, RunElsewhere and RunTwice are opened in scenes/run.test.tsx.

## Differs from what was asked
- Configuration rows, captioned "Run", still start on Enter in the chooser opened by the Run shortcut, as in IDEA.
- In extreme narrowness (about 520 px on Windows, 400 elsewhere) the conversation control leaves the title bar; the Agents window has it.
- The tree of the Build window starts at 40 % instead of 33 %.
- The branch may be up to about 96 px wide while the project name is cut; `mainToolbarLayout.spec.ts` was adapted (66 -> 97).

## For the integrator
- Texts: text5/run.{en,zh,rename,remove}.json (4 new, 1 removed). No Rust, no bindings.
- Run prettier: one long line in ui/Menu.tsx, and scenes/run.ts.
- Least sure for the type check: `scenes/run.ts` (sessions with `ended`, the debug session), `scenes/run.test.tsx` (casts), `Details.tsx` (`sorts ??`).
- e2e changed: runPlaces, buildControl, factory-browser, workPlace, mainToolbarLayout, factory (SCREENS). Run runConfigChooser and compactMode as well.
- `.headerTabbed` is now a size container named `toolwindow-header`: every tool window with its own header content gets it. Look at Terminal, Git and Services once.
- Temporary test files (src/workbench/zzDump.test.tsx, src/features/build/zzDump.test.tsx) were in the tree for some seconds and are gone.

## For others
- task/Details.tsx (activity): only `sorts` in NowWith is mine.
- board/BrowserView.* (lead-board or factory-view): the bar is changed as the coordinator asked.
- The task header shows CRT-733 twice (key and worktree chip): activity.
- GU-6, second part ("At once 3" while four work): not mine, not touched.

## Steps for a tester
1. RunOpen: choose the running Orders API with Enter six times, also from the lists of Run and Debug. The number of runs stays.
2. RunElsewhere at 1440, 900, 600, 400: "CRT-741" stands before Shop Web, nothing overlaps.
3. BuildFailed at 1440, 900, 600: messages readable; the icons have tooltips.
4. BrowserLight at 900 with the Lead window, then narrower: address readable; Take Over and Hand Back by keyboard.
5. Commit scenes: leave a file out with Space, go on with the arrows; F2, empty the message, Enter.
6. RunExit, RunFailed, RunPaused, RunTwice, light and dark; long Chinese texts at 900.
