# fix1: factory-view (`src/features/factory/manage/`)

Last run: `pnpm vitest run src/features/factory/manage src/features/app/__tests__/closeGuard.test.ts src/features/factory/sample/scenes.test.ts`.
4 tests fail, all "says what waits and how many rules hold" in `Health.test.tsx`: they need `factory.health.waiting` and
`factory.health.inEffect` from `text2/factory-view.*.json`. The same file run with that fragment loaded passes whole.
Everything else passes. Not run: typecheck, lint, format, e2e, the app.

## Rows
- **E1 closed.** Tip of Health in the rail: "3 suggestions wait, 7 rules in effect". `Health.tsx`. Unit test (needs the texts), e2e assertion.
- **E2 closed, page half.** Open proposals of the newest look-back are among the suggestions with Approve and Decline; Health and Plan share one list. `health/LookBackRows.tsx`, `health/retros.ts`, `Retro.tsx`. Tests: approve, decline, refused, empty state. The count (`view.rs`, samples) is not mine.
- **E3 closed.** The dialogs of Settings change limits and team together and put back the first when the second is refused. Same fault in the team dialog, fixed. Tests in `manage.test.tsx`.
- **E5 closed.** Rail entries show their tooltip on keyboard focus. E2e only, not run. Same fault in `board/WorkBar.tsx` (tabs, no `data-tooltip-focus`): not fixed, belongs to board.
- **E6 closed.** Busy buttons are `aria-disabled` and keep the focus: Team, Limits, dialogs, Skills, Sources, Edits, Versions, Turn Off, Retro, Look Back Now, waiting starts, rules. Tests: Team save refused then Escape; Look Back Now.
- **E8 closed.** Unused exports removed.
- **G12 closed.** `hourglass` for waiting.
- **C4 closed.** No effort control for the Committer on the page or in the dialog, "Chosen by the model"; only Claude models. The page is tested, the dialog is not.
- **T3 closed** for `teamDraft.ts`.
- **Unsure: tooltips.** Reachable by keyboard and screen reader: team rows, Lately, tiles, models, days of a wait, details of Skills/Edits/Versions/Sources, notes, where the rules are kept. Tested for tiles, models and days.
- **Unsure: `registerHealth`** returns its unsubscribe, used in `activate.ts`. Tested.

## Unsaved edits
- Limits, team with delegation, and the wording of each rule keep their draft by project. Rail mark "Unsaved changes"; Cancel becomes Discard after coming back; Discard has Undo.
- Changed underneath: untouched fields follow; a field both changed is named and nothing is saved before Keep Mine or Take the New Values. Words for a removed rule can be copied.
- Closing the tab or project asks once; Cancel has the focus; a save that fails keeps it open at that section.
- Skills, Sources, Access, Versions, Edits apply each change at once: no draft to keep.
- Drafts are in memory only: a crash or a forced quit loses them. The dialogs in Settings keep none (Cancel there is explicit).
- Tests: `drafts.test.tsx` (14), `closeGuard.test.ts`. The Work tab's own close hook in `board/activate.ts` has no test.

## Failing tests at the start
- LimitsTable "tells all numbers of a row": **test** outdated (lines are separated by newlines).
- LimitsTable "has every tooltip on something the keyboard reaches": **code** (face tooltips), fixed in `PartName.tsx`.
- limits "tells the agents from what they build": **code** (face named in the row), fixed.
- Changed on purpose: "you" is now "You"; the FactoryView test now says that only untouched fields close with the section.

## Ticket key said twice (`shared/names.ts`)
Changed: `Edits.tsx`, `Skills.tsx`, `Memory.tsx`, `records.tsx` (TaskLink), `Usage.tsx`, `PartName.tsx`, `activate.ts` (history hits), `limits.ts` (`queueText`, tested).

## Read of the pages at 900 px
From CSS and scenes only; nobody has looked at a rendered page in either theme. Colours are tokens throughout.
- Tiles in three columns had no line between their two rows, and a stray missing border: fixed.
- "Found too late" was cut to one line: it wraps now, with the warning icon.
- Time of an evidence line was only in a mouse tooltip: it is written at the end of the line.
- Focus outline added to table rows, tiles, days, models.
- Rail: the unsaved mark sits bottom right, the count top right.

## Design decisions
1. One quiet 6 px dot marks unsaved changes, as on a file's tab.
2. Fields nobody touched close when the section is left.
3. The conflict banner stands over the fields; Save leads to it.
4. A look-back's proposals are ordinary suggestion rows.
5. Discard is undone from its notice instead of being asked about.
Scenes: `FactoryUnsaved`, `FactoryUnsavedNarrow`. `FactoryReword` was moved to the new draft store.

## Outside `manage/`
`src/workbench/contributions/shellServices.ts` (`provideUnsavedEdits`), `src/features/app/closeGuard.ts` and its test, `src/features/factory/board/activate.ts` (close hook), `sample/scenes/factory.ts`, `e2e/factory.spec.ts` (SCREENS), `e2e/factory-sections.spec.ts`.

## Integrator
- Merge `text2/factory-view.en.json` and `.zh.json`. `factory.lookBack.found` exists already: its text **changes**. No renames or removals. A scan of `manage/` finds no text left without Chinese, which covers the list in fix1-samples.md.
- Typecheck, lint and format: none was allowed here, and types in the new files are unchecked.
- Run `e2e/factory-sections`, `factory-limits`, `factory-rules`, `factory-health` and `factory.spec.ts`.

## Testers
Leave Limits, Team and a rule's wording half typed; switch section and project; close the tab and the window; change the same field from the Lead meanwhile. Rail at 900 px by keyboard. Both themes.

## For the translation table
No new host sentences.

## For the docs
`software-factory/index.mdx` "Looking back": its proposals are answered under The Lead suggests. `limits.mdx`: unsaved changes stay until saved or discarded.
