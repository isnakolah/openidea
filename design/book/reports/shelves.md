# `shelves`: report

Nothing was run: no type check, no test, no formatter. Everything below is as written.

## Files

New in `src/features/factory/design/`: `drawings.ts`, `standing.ts`, `StateSwitch.tsx`, `Differences.tsx`, `Differences.module.css`,
`MakeTask.tsx`, `PageTree.tsx`, `PageHead.tsx` (not in the plan: the line over the canvas, the notices, and the place of the task box), `shelves.test.tsx`.

Changed there: `model.ts`, `state.ts`, `activate.ts`, `Canvas.tsx`, `CanvasView.tsx`, `DesignEditor.tsx`, `SideList.tsx`, `BookView.tsx`, `HistoryView.tsx`,
`Versions.tsx`, `Picture.tsx`, `Thread.tsx`, `CommentsPanel.tsx`, `frameDocument.ts`, the CSS modules `Book`, `Canvas`, `Design`, `Picture`, `Versions`,
`design.test.tsx`, `canvas.test.ts`.

Elsewhere: `src/features/factory/client.ts`; `sample/client.ts`, `client.test.ts`, `current.ts`, `design.ts`, `designShop.ts`, `scenes/design.ts`;
the four keymaps, `shortcuts.test.ts`, `eclipse.test.ts`; `e2e/factory-design.spec.ts`, and the scene names in `e2e/factory.spec.ts`.

New scenes: `DesignBuiltShelf`, `DesignNext`, `DesignStates`, `DesignChanges`, `DesignConflict`, `DesignUnreadable`, `DesignMakeTask`. All are dark.

## Actions and keys

| Id | Title | macOS / Windows and Linux |
| --- | --- | --- |
| `factory.design.showBuilt`, `.showNext` | Design: Built, Design: Coming Next | none |
| `factory.design.findPage` | Find in Pages | none; typing in the list starts it |
| `factory.design.newPage`, `.newGroup` | New Design Page…, New Group of Pages… | none |
| `factory.design.renamePage` | Rename… | F2 (IntelliJ also Shift+F6) |
| `factory.design.removePage` | Remove Page | Backspace, Delete / Delete |
| `factory.design.pageUp`, `.pageDown` | Move Up, Move Down | Alt+Shift+Up, Alt+Shift+Down |
| `factory.design.copyToNext`, `.makeTask`, `.openTask` | Copy to Coming Next, Make It a Task, Open the Task | none |
| `factory.design.nextState`, `.previousState` | Next State, Previous State | Alt+. , Alt+, |
| `factory.design.allStates`, `.changes`, `.earlier` | All States, What Changed, Earlier Drawings | none |
| `factory.design.caption`, `.rowTitle`, `.makeEntry` | Edit Caption…, Row Title…, Add to the Book… | none |
| `factory.design.copyName`, `.copyCapture` | Copy the Name for an Agent, Copy the Capture Command | none |

Eclipse inherits them from IntelliJ. Three pairs were added to the reviewed conflicts in `eclipse.test.ts`; each needs the list to have the keyboard.

## Where this departs from the plan

1. **What Changed** shows the differences in a column beside the two pictures (under them in a narrow window), not in a `Popup`. A popup covers the proposal and closes at the first click on it.
2. The actions marked C and L have the context as `keyWhen`, and `when` is `projectOpen` with an `enabled` check. As `when` it would switch them off in menus, because an open menu takes the keyboard from the list.
3. Groups and pages are rows of one level in the `Tree`, pages set in. `Tree` lets rows change places only among the children of one parent, so a page could not be dragged into another group otherwise.
4. All States hides frames that lie where the states are drawn, until it is pressed again.
5. "Empty Frame", the add menu under the canvas and Undo after removing a frame are gone, because the plan removed `designFrameSave`. Removing a frame asks first, as for a page. The plus now opens the file picker.
6. An entry says "In use" in place of "Version 7": format 2 has no version number.
7. The Book's Screens list every Built frame by group, also those without an entry. Their pictures are drawn only near the screen.
8. A page changed on both sides also has **Keep Both** (`copySettled`). The plan has the change but no control for it.
9. **Remove State** and **Move to Group** are in the menus, beside the actions of the plan.
10. History has the heading "Left Coming Next" and also shows pages that were dropped ("Removed on …").
11. Add to the Book asks for the name, then the kind, in two small dialogs.

## What could not be known

- Whether the capture showed a change. "Built by #{0}. The capture shows no change." is therefore never shown: no field says it. A field on `DesignPage` would be needed.
- Whether **Copy Again from Built** makes a new state. It sends `draw({type: "copy", from, allStates: false, page, title})` with the page it is on.
- How the tree, the drag between groups, the task box and the fixed heights look: none of it was seen.

## Needed from others

- `host`: `receipt.made` of a copy is the new page, or `page/frame`; the page is read from it for the frames that follow.
- `host`: a copy with `allStates: false` onto a page that has a frame of that screen becomes a new state of that frame, and replaces nothing.
- `host`: a state's `digest` changes when the page's `page.css` or a sheet changes. Drawings are kept by name and digest, so an old one stays otherwise.
- `host`: `designFrameChange` with `caption: ""` takes the caption away. `null` leaves it.
- `host`: `DesignTrouble.path` starts at the project, `.openidea/design/…`, as the plan says. **Open File** opens it in the main checkout.
- `words`: the texts below, and the ones of the host's sentences. The texts nothing uses now: "Saved {…}", "Empty Frame", "New frame", "Removed {…}.", "Earlier versions", "Earlier Versions", "Compare with version {…}", "What changed", "Add a Frame, a Picture or a File", "Chosen before", "To choose", "A frame that is being drawn cannot be moved. You can always comment on it." Check each against the rest of `src` before it leaves.
- `work`: nothing. It already uses `DifferenceList`, `KeptPicture`, `DocumentPicture`, `FramePicture`, `StateSwitch`, `MakeTask` and `standingOf` as they are.

## Look at first in the running app

`/?factory=DesignNext`: the list, a page dragged from one group to the other, the state switch, the line over the canvas. Then `DesignChanges` and `DesignMakeTask`, and the first two at 760 and 560 px, in light and in Chinese.

## Texts

Found by a script over the sources, against `text/en.json` with the names of placeholders ignored. The key is the English text; `{0}` stands for a value, and the catalog may name it. A few were called before this round.

- `1 frame, 1 state`
- `1 frame, {0} states`
- `A task of another copy`
- `Add to the Book…`
- `All States`
- `Another copy of this project has a task for this design.`
- `Asked on the design: {0}`
- `Being built by #{0}`
- `Build the design “{0}”.`
- `Built by #{0}. Waits for the capture`
- `Built · {0}`
- `Changed from the built screen`
- `Choose an option first. A design with an open choice can't be built.`
- `Class`
- `Coming Next`
- `Coming Next · {0}`
- `Compare with the drawing of {0} {1}`
- `Component`
- `Copy Again from Built`
- `Copy a built screen to start a design.`
- `Copy the Capture Command`
- `Copy the Name for an Agent`
- `Copy to Coming Next`
- `Design of the main checkout`
- `Design of {0}`
- `Design of {0}: {1}, {2}`
- `Design: Built`
- `Design: Coming Next`
- `Drawn`
- `Earlier Drawings`
- `Edit Caption…`
- `Find in Pages`
- `Includes`
- `Keep Both`
- `Left Coming Next`
- `Move to Group`
- `Moved`
- `Name of {0}`
- `New Design Page…`
- `New Group of Pages…`
- `New group`
- `New page`
- `Next State`
- `No earlier drawings on this computer. Git has those that were committed.`
- `Not captured yet: {0}`
- `Nothing differs from the built screen.`
- `Nothing is captured yet`
- `Nothing is coming next yet`
- `On the Built shelf since {0}`
- `One line under the title`
- `Only the capture changes what is built.`
- `Open File`
- `Previous State`
- `Remove Group`
- `Remove Page`
- `Remove State`
- `Remove from Coming Next`
- `Remove “{0}”? Git keeps what was committed.`
- `Removed on {0}`
- `Row Title…`
- `Screen`
- `Shelf`
- `Show the chosen design`
- `Stands above the first frame of the row`
- `State shown, {0}`
- `Style`
- `Style rule`
- `Styles of this page`
- `Task #{0}`
- `That it looks as designed`
- `The capture shows {0} as built`
- `The differences could not be read`
- `The drawing was not changed`
- `The earlier drawings could not be read`
- `The product changed since`
- `This drawing can't be shown`
- `This frame is being drawn. Comment on it instead.`
- `This page can't be read. Nothing on it was changed.`
- `This page was changed here and on disk. Both are kept.`
- `Value`
- `View`
- `Waits for your choice`
- `What Changed`
- `What is it?`
- `What the task will say`
- `You judge`
- `{0} frames, {1} states`
- `{0} has no drawing yet.`
- `{0} is chosen`
- `{0} states`
- `{0}, as it is built`
- `{0}, before`
- `{0}, beside the built screen`
- `{0}: {1}. It is a new screen`
- `{0}: {1}. It is {2}`
- `“{0}” looks like its design in each state: {1}`
