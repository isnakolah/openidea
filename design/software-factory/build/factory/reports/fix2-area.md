# fix2-area

Tests, all passing: `src/editor/core/view/tabFailure.test.tsx` (new, 7), `src/editor/core/opening.test.ts` (new, 5), `src/features/factory/setup/startLands.test.tsx` (new, 5), `src/features/factory/sample/startScenes.test.ts` (new, 1). Also run: `src/editor/core`, `src/workbench`, `src/features/factory/{setup,place,board,sample}`, `factory/store.test.ts`, `platform/errorLog.test.ts`: 4678 passed, 11 failed, all in `setup/newProject.test.tsx` (another coder's file, in progress then). `textCatalog.test.ts` fails until the fragments are merged. Not run: type check, lint, formatter, browser tests, the app. Nothing here was seen in a window.

## Cause

The exact line that threw in the reported case is NOT found. Two faults that turn one small error into an empty middle are found and proved by tests that failed before the fix. Either gives every symptom, and which one it was cannot be told from here.

**A. One page's error took the whole area.** `src/workbench/EditorArea.tsx` had the only error boundary around all tabs, with a fixed blank fallback (`EmptyEditor`).
1. Start gives a new snapshot and Work draws the board with two building tasks.
2. Anything in the page, its frame or the tab row throws while drawing.
3. The boundary replaces the tab row and all tabs with the empty editor, and never tries again.
4. A click on a file changes `useTabs`, but nothing that shows it is mounted. Tool windows have boundaries of their own. A restart mounts it again.

**B. One listener's error froze the area.** Over twenty features listen to tab changes (`onActiveInputChange`, `controller.ts`), among them the factory's place store (`place/workPlaces.ts`, `publish`). A zustand store calls listeners in order, and one that throws stops the rest, so the view is never told; `openFile` rejects and its callers drop that. This fits the reported link with worktrees best, because `publish` reads the new worktrees on each tab change. That it threw is inferred, not proved.

Neither left anything in the log file: a caught render error went to the console only.

## Other suspects

- Tabs filtered by the shown place: ruled out by reading. A place never hides or closes tabs.
- Group removed when the last tab closes: the model keeps the last group (test). Now also repaired if it ever happens.
- Factory read as "none" for a moment: Work closes and comes back with the next answer (test). Not the cause.
- Two starts at once, sample data, 92 variants with missing or null fields, and card motion with faked sizes (last two were throwaway probes, not kept): only `card.hold` missing threw, and the host always sends it.
- Still possible: `prepareClose` (`controller.ts`) counts as "closing" while it waits for the tab removal queue. If a removal hangs, every open is refused. That explains the files but not the empty middle. It is now said in a notice.
- Not covered: real Git worktree lists, real agent sessions and the real WebView.

## Changes

- Each tab page, each page inside the shared agents' tab, its frame, each group, the tab actions and group panels have their own boundary (`src/editor/core/view/EditorArea.tsx`). The new `src/workbench/PageFailure.tsx` shows "This page could not be displayed", the first line of the error, Reload, and Details with the stack. Another page in the tab, or a change of the group's tabs, tries again by itself.
- `ErrorBoundary` has `resetKey` and writes to the log file. This applies to every user of it (tool windows, status bar, overlays).
- `src/platform/isolateListeners.ts` (new): a listener that throws is logged and the others still hear. Used by `useTabs`, `useWorkPlaces`, `useFactory`.
- `controller.ts`: `openFile` and `openInput` that fail show a warning with the reason, except while another project opens. They still reject. An open whose group is gone uses the active group; before, it was dropped silently.
- `model/tabs.ts` `withGroup`: a layout without a group, or with a missing one, is repaired at once and keeps its tabs.
- A shared tab's title, icon or marker that throws no longer breaks the tab row.
- Start opens and focuses Work (`setup/page/SetupHead.tsx`). `factory.setup.started` opens the board before it closes the setup tab.
- Ways back to Work, checked by reading and left as they are: `factory.board.open` (⌘1 / Alt+1 in IntelliJ and VS Code keymaps, unbound in Eclipse on purpose), Search Everywhere, and the "N tasks" button in the status bar. No title bar or tool window bar entry was added.
- `maximizeInSplitAction.test.ts`: its made-up layout had no groups; they were added.

## Tests that failed before

Page that throws; page that starts to throw; frame that throws; listener that throws; no editor group; group closed on the way; refused open; another page opened during Start. The rest passed before too and guard behaviour: two starts at once, a kept place whose folder is not there, last tab closing while another opens, factory missing for a moment.

## Texts

`text3/area.en.json`, `area.zh.json`: 2 new keys. Rename and remove are empty. "This page could not be displayed" has a Chinese entry already and none in `en.json`.
New host sentences: none. An open that fails for another reason than closing shows the first line of that error as it is.

## For a tester, dev build

1. Small Git repository, make it a factory, get a plan with two tasks for the team that don't depend on each other, press Start.
2. Work must be open and in front with both cards in Building. Click three files in Project, go back with ⌘1, then once from Search Everywhere ("Work") and once with the status bar button.
3. Repeat with another tab opened right after pressing Start: Work comes to the front.
4. If a page fails: the tab row stays and other tabs open. Copy what Details shows.
5. In the console and in the log file (target `frontend`) look for `[workbench] editor factory.board crashed`, `[workbench] editor tab …`, `[workbench] editor group crashed`, `A listener of the editor tabs failed`, `A listener of the work places failed`, `A listener of the factory failed`. That line names the real fault, which still has to be fixed.

Sample: `/?factory=SetupReady` and press Start; `SetupStartedTwo`, `SetupStartedTwoLight`; `PageFailed`, `PageFailedLight` (Reload fails again there on purpose; click Work). All four are in `SCREENS` of `e2e/factory.spec.ts`.

## Facts for docs

A page that cannot be shown says so in its tab and offers Reload; other tabs go on. After Start the board is in front.

## For others

`src/features/factory/store.ts` (shared): `useFactory` is wrapped in `isolateListeners`, nothing else.

## For the integrator

- Merge the text fragments, run the formatter (the `actions` line in `EditorArea.tsx` needs it), type check and lint.
- Look at `PageFailed` and its Light twin at 900 px.
- Run `e2e/factory.spec.ts` and `e2e/factory-setup.spec.ts`.
