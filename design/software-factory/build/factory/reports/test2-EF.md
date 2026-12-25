# Test 2, tracks E (Changes and the Committer) and F (Run and Build)

Pictures named below are in `scratch/test2/EF/` (written as `EF/…`).

## Tested
- Page with made-up data, port 1462, frozen copy `63532dbca`, **Chromium** (Playwright's WebKit is not installed; line breaks, looks and motion in WebKit are **not** checked).
- Pictures of all 21 scenes of E and F in Islands Dark and Light at 1440, 1100 and 900 × 900. I looked at about 40 of them and at the pictures of the scripted steps, not at every one. No console error on loading any scene.
- Keyboard: run list, row menus, place menu, task Changes list, Sort and Commit plan.
- Title bar from 1440 down to 480 (the app's smallest width is 400).
- Secrets: rendered text, DOM source, every attribute, input values, editor selection, row context menu on `CommitSecret`, `CommitLeftLight`, `CommitLeft`. The only key in these scenes is the made-up, already masked `EXAMPLE-••••••••`; nothing longer was found. The sample holds no unmasked key, so **the masking itself was not tested** here.

## Not tested
- "Exit 1", "Failed", "Paused" in the slot and its tooltip: no scene has such a run.
- Two runs of one configuration in one place: no scene.
- Stop All of Yours: no scene where you have two running runs.
- What Stop, Take Over and Hand Back do afterwards: the sample does not change its runs (Stop says its notice, the row stays; Take Over answers with an error). Not counted as bugs.
- Motion (`MotionRun` only as a still picture).

## Bugs

### Wrong

**1. wrong. Choosing a running run by keyboard a second time starts a launch.** `RunOpen`, dark, 1440.
Steps: the list is open; press Enter (on CRT-733 Orders API); press ⌃⌥R; press Enter again. Also: choose `#43` with arrows and Enter twice; or choose CRT-741, then ⌃⌥R and `#43`.
Expected: the title bar shows the run; nothing starts.
Actual: a build/launch starts "by you". In the sample it fails with "Build failed … transformCallback", the Build window opens, and the chooser reads **"Select Configuration"** next to `:5002`, with "Stop Select Configuration in CRT-733, the Tester is told". `EF/k4-1.png`, `EF/k8-2.png`, `EF/z-pick-43.png`. Every time from the second keyboard choice on (6 of 6); the first never. What a real host would start (perhaps a rerun of an agent's run) I could not see.

**2. wrong. The title bar shows another place's run beside this place's name.** `RunOpen`, dark, 1440.
Steps: click the row `CRT-741 Shop Web :5176` (or `main Orders API :5000`).
Expected: it is plain that the shown run is CRT-741's (or the project's).
Actual: it reads `CRT-733 ▾ … Shop Web :5176 ■`. Stop stops CRT-741's run (the notice says so), Rerun reruns it. Only the tooltips say where it is. `EF/k-picked-741.png`, `EF/k-main.png`. Always.

**3. wrong. Narrow windows: Search and Settings leave the window, the hammer is drawn over the branch.** `RunNarrow`, dark, Lead window closed.
Steps: narrow to 600, 520, 480.
Expected: something else gives way; never a button.
Actual: at 600 Search Everywhere and Settings are outside the window, at 520 also New; at 600 and 480 the Build button overlaps the branch. A conversation box that shows only a warning icon and an arrow stays 213 to 240 px wide the whole time. `EF/bar-RunNarrow-dark-600.png`, `EF/bar-RunNarrow-dark-480.png`. Always (same on `RunPlaces` at 520 and 480).

**4. wrong. The Build window can't be read at 900.** `BuildFailed` / `BuildFailedLight`, Lead window open.
Expected: what failed, and where.
Actual: the header reads `B.  #49  Fa… Fix with Claude  Build Again`; the two error messages have 0 px width, file names 5 px ("V"), only `:31:19` and `:18:27` are left. Nothing to hover for the header. `EF/BuildFailedLight-light-900.png`. Always. At 1100 the messages are cut to about a third.

**5. wrong. "4 left out" and "5 left out" on one page.** `CommitTask`, `CommitLeft`, both themes.
Steps: open the task page.
Actual: the Committer's comment, its chip and "Where the work is" say **5** left out; the history row in Activity and in the side History says "2 commits, 3 files. **4** left out". The list has 5. `EF/CommitTask-dark-1440.png`. Always.

**6. wrong. The Lead names one key twice in a sentence.** Every scene with the Lead window.
Actual: "CRT-741 was raised to High, so **CRT-741** goes ahead of #44. Ida Holm commented on CRT-733; it is on **CRT-733**." `EF/RunBoard-dark-1440.png`. Always.

**7. wrong. The task's diff asks for something the IDE refuses.** `CommitLeft` (any file in Changes).
Steps: hover or read the coverage button in the diff toolbar.
Actual: "Show Coverage: **run the tests with coverage in the worktree first**". In the same worktree the run list says "Run 'Order Tests' with Coverage works only in the project, not in CRT-733" (`RunOpen`, row menu of Order Tests). Always.

**8. wrong. "Keep one place: orders" on a task's tab removes the branch and names no place.** `RunPlaces` or `BuildFailed`, dark, 1440.
Steps: place menu › orders.
Expected: `orders` or `main`, and the branch of that place.
Actual: the branch button disappears; the place button is a bare pin icon (the name is only in its tooltip). On the board the branch stays. `EF/br-RunPlaces.png`, `EF/bd-BuildFailed-orders.png`. Always on a task tab.

**9. wrong. Run window tabs don't name the place.** `RunOpen`, after clicking any row.
Actual: `Orders API | Orders API | Shop Web | Order Tests | Orders API`, each tab's tooltip the bare name. Three places look the same. `EF/k-picked-741.png`. Always.

**10. wrong. While the Committer sorts, the page disagrees with itself.** `CommitWork`.
Actual: header "Changes **8**", "Where the work is" "Changes **3 files**, +27 −2" beside "Commits Sorting **8 files**"; "Now with: **Nobody yet**" while the line under Activity says "Committer: Sorting 8 files". `EF/CommitWork-dark-1440.png`. Always.

**11. wrong. Keyboard focus falls out of the list after every action on a file.** `CommitLeft`.
Steps: select a left-out file; Tab or focus Include (also Discard, Move to Its Own Task, Leave Out, Undo) and press Enter; press ↓.
Expected: focus on a row, arrows go on.
Actual: focus is on the whole Changes area (no ring anywhere on a row); ↓ does nothing. Always.

### Rough

**12. rough. The wrong things go first when the title bar narrows.** `RunNarrow`.
Actual: at 900 the configuration name is gone and the branch is "f…", while `+2` and `:5002` still stand; at 860 `+2` and `:5002` go and the branch **grows back** to "fix/C…". `EF/bar-RunNarrow-dark-900.png`, `EF/bar-RunNarrow-dark-860.png`. Full names are in the tooltips.

**13. rough. The Run window does not follow a run chosen by keyboard.** `RunOpen`.
Steps: choose CRT-741 with arrows and Enter (the Run window opens on it); ⌃⌥R, choose main or `#43`, Enter.
Actual: the title bar shows the new run, the Run window still shows CRT-741 with its Take Over. `EF/z-pick-43.png`. 2 of 2.

**14. rough. At 900 and 1100 with the Lead window the left-out files are hidden in a 195 px box.** `CommitLeft`, `CommitLeftLight`, `CommitSecret`.
Actual: the list is capped at 195 px of 325 while the diff below takes some 400 px. Loaded at 900 one of five left-out files shows; narrowed from 1440 to 900, "Left out 5" shows with **no** file under it, and no scrollbar. `EF/CommitLeft-dark-900.png`, `EF/nar-CommitLeft-900-900.png`.

**15. rough. Why coverage and the profiler are off is told to the mouse only.** `RunOpen`, row menu of Orders API or Order Tests.
Actual: the greyed entry has its reason only as a browser title; with the keyboard nothing says why. `EF/ex-RunOpen-OrderTests.png`.

**16. rough. A file taken in and out again forgets why it was out.** `CommitLeft`.
Steps: Shop.cs › Include; select it again › Leave Out.
Actual: "Your edit, 14:20" becomes "You left it out". It does not become "Yours", and Discard stays absent. Always.

**17. rough. "Yours  Your edit, 14:20." says the same twice.** The bar above Shop.cs. `EF/y-shop.png`.

**18. rough. Run window at 900 cuts its own title and the owner sentence, with no tooltip.** `RunTaken`, light.
Actual: "R…" and "Yours. The Tester start…". `EF/RunTaken-light-900.png`.

**19. rough (sample). Six run scenes open with a Jira error from the sample itself:** "Jira can't be read right now. The sample has no ticket CRT-733" (`RunTask`, `RunTaskLight`, `RunPlaces`, `RunOpen`, `RunTaken`, `RunNarrow`). It pushes the page down and is not what these pictures are about.

**20. rough (sample). The masked key shows eight characters,** `EXAMPLE-••••••••`; the rule is the first four.

## What worked when attacked (no finding)
Secret file: no Discard, no key beyond the mask. Own edit: no Discard, no revert arrow, no context menu. "Stays out and why": 1 click. Plan: move a file by keyboard (⇧F10), F2 on both messages, empty and Esc, create, undo, focus returns each time. Hooks line and Commit Options (Esc closes only them). Footer at 240 px and at 140 px. File rows show tooltips on keyboard focus. Coverage and profiler are off in a worktree and name the executor and folder (see 15). `+N` counts the other running runs and opens the list on the first one. The Build red mark follows the place shown; the Build header names the place once. A click on a run of another place puts that run's name and port in the title bar (see 2).

## Suggestions
- In the title bar, when the shown run is not of the place button's place, write its key before the name (`CRT-741 · Shop Web`). From bug 2: I could not tell whose run Stop would end without hovering.
- Put the place on each Run window tab, or group the tabs by place. From bug 9.
- Give the left-out list the height it needs before the diff gets the rest; five files are the reason the person is on this page. From bug 14.
- An empty commit message is refused silently (F2, clear, Enter keeps the old one). Say "A message can't be empty." so the person knows the edit was not taken.
- The task header shows `CRT-733` twice (the ticket key and the worktree chip with the same name). An icon-only worktree chip with the name in its tooltip would name the issue once.
