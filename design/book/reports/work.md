# Report: package `work`

Nothing was run: no type check, no test, no formatter. All of it is unverified until the builder runs it.

## Files

| File | What changed |
| --- | --- |
| `src/features/factory/design/work.ts` | frames in a state with that state's size, the found frames of a comparison, the task's number, layout that moves neighbours of a larger state |
| `src/features/factory/design/WorkDesign.tsx` | state switch and **What Changed** in the head, link to Coming Next in the empty state, standing of a task in another copy |
| `src/features/factory/design/WorkStage.tsx` | the built screen beside the design (Chosen), the captured document beside the design (Built), differences, **Make It a Task** |
| `src/features/factory/design/WorkDesign.module.css` | the parts above, and a head that wraps under 560 px |
| `src/features/factory/design/work.test.tsx` | new types and calls, 16 new tests |

Not changed, though owned: `board/workViews.ts`, `board/WorkBar.test.tsx` and `e2e/factory-board.spec.ts`. Nothing in them depends on
what changed. The e2e lines about the design use the scene `DesignBook` with its entry "Checkout", so that scene has to keep it.

## Behaviour

- **States.** The switch is in the head for Chosen and Built, and under each option for Options. The state shown is `useDesign.states`, so the
  canvas and the Work tab show the same one, and it stays between steps.
- **What Changed** (Chosen, only for a state with `from`): the drawing from `from/` on the left, the design on the right, `Differences` beside them.
- **Built.** Where the comparison has a document for the frame and state, it stands beside the design. Else the Tester's screenshot, as before.
  The count is what the Tester named plus what was found in every state. What differs in other states is listed and leads there.
  **Looks Right** works with either proof.
- **Notes** with a state are pinned on that state only. Opening one shows its state.

## Departures from the plan

1. `chosenFrames` now has the frames without an option too, after the chosen option's, as section 4 says for the task. In the sample shop the
   Lead's sketch can therefore be picked under "Screen shown".
2. The list keeps its own words ("2 options, waits for you", "Built, matches"). `standingOf` is used for being built, waiting for the capture, and a
   task of another copy.
3. "See what is coming next" shows only when that shelf has pages.
4. **Make It a Task** is in Chosen too, for a page that no task of this factory builds. The plan names `MakeTask` for this package, not the place.
5. The way back names page, frame and state in the pin's `surface` when a captured document was looked at. `still` is null then: a document is no picture.
6. A state larger than its frame moves its neighbours in the Work tab. The canvas does not do this.
7. Used from `shelves` beyond the promised names: `DifferenceList`, `KeptPicture`, `forgetDrawings` (tests), `showState`, `stateOf`, `sizeOf`, `spotOf`.

## Text keys

New. The catalog names a hole after the last part of its expression.

| Key and English text | Chinese, a proposal where the plan has none |
| --- | --- |
| `See what is coming next` | in the plan |
| `What Changed` | in the plan |
| `Make It a Task` | in the plan |
| `The product changed since` | in the plan |
| `Captured from this version.` | 截取自此版本。 |
| `Differences in this state` | 此状态的差异 |
| `Differences elsewhere` | 其他位置的差异 |
| `{count} things differ` | the text of `{length} things differ`, which leaves when nothing else uses it |

Already there and still used by these files:

- List and empty state: `Design, {title}`, `The design book could not be read`, `Try Again`, `No design yet`, `A task gets one when it changes what people see. The Designer draws it before the Builder starts.`,
  `Open the Design Book`, `Open the Canvas`, `Designs`, `{count} options, waits for you`, `A mix is being drawn`, `Built, matches`, `Built, one difference`, `Built, {differ} differences`,
  `{screens} screens, built`, `Sent back, being built again`, `Option {letter} chosen`, `Being drawn`, `One screen`, `{screens} screens`.
- Head and messages: `Screen shown`, `Steps of the design`, `Zoom Out`, `Zoom In`, `Fit to Window`, `Brief`, `Chosen`, `Design`, `Built`, `{a} or {b}`, `Choose {letters} first.`, `It is not drawn yet.`,
  `It is not built yet.`, the two about the Builder being at work or starting, `Option {letter} is chosen.`, `The Builder has it.`, `Sent back with your note.`, and the one about the Builder working again.
- Stages: every other text in `WorkStage.tsx` is as it was, among them `{title}, as it was built`, `Differences from the design`, `One thing differs`, `Matches the design`, `Looks Right`, `Send Back With a Note`.

From `standingOf`, `StateSwitch`, `Differences` and `MakeTask`: in the report of `shelves`.

## What others must do

- **shelves**: the sample (`designShop.ts`, `design.ts`) in the new types. The tests need the page "Shop closed message" first, with task 52, an option A, a sketch without an option,
  one state per frame with a digest, and notes `n1` and `n2` without a `frameState`. When this was written the sample was not yet changed.
- **shelves**: `ThreadActions` in `Thread.tsx` calls `onBefore(before)`, and `WorkStage.tsx` puts that into `useDesign.compare`. It has to be a `Compare` now.
- **shelves**: `factory.design.showNext` has to work right after `factory.design.open`.
- **shelves**, wished for: a sample scene with `from`, two states and `built.frames`, so that both comparisons have a picture and an e2e test. There is none now.
- **host**: `DesignBuiltFrame.frame` is `page/frame` and `state` the state's id. `DesignBuilt.differences` holds only what the Tester named: a found difference repeated there is counted twice.

## Not known

- How `DocumentPicture` and `KeptPicture` look at small scales. They were read, not seen.
- Whether many differences in sample data make "things differ" too loud. If so, the Tester's own list alone should decide the verdict.
- Whether the head has room for the page title, the screen, the state and the button between 560 and 780 px with long Chinese names.
