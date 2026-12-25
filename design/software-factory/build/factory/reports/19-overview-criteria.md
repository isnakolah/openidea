# 19 overview-criteria

Nothing was run: no build, type check, formatter or test.

## Files

Changed: `src/features/factory/task/CheckList.tsx`, `checkList.module.css`, `standing.ts`.
New: `src/features/factory/task/OverviewText.tsx`, `OverviewText.module.css`, `OverviewText.test.tsx`, `overviewLines.ts`, `overviewLines.test.ts`, `CheckList.test.tsx`, `e2e/factory-overview.spec.ts`, and one extra: `overviewState.ts` (whether the line to write in is open).
Texts: `text/19.en.json`, `19.zh.json`, `19.remove.json`; `19.rename.json` is empty.

## Different from the brief, and why

- An opened criterion wraps to show all its words; closed, it is one line with an ellipsis.
- The quick chips are hidden when the overview is under 480 px wide. The menu has the same three. On the canvas they run out of the frame there.
- A task closed on somebody's word keeps the heading "Checks": nothing proves its criteria.
- "added by the Lead" matches by words (`criteriaOf`). It is not shown for a check that came from a comment.
- After Undo the row says "The old wording is back." instead of offering Undo again: the host's second undo is a redo.
- While the Lead rewrites an overview that is out of date, the old lines stay: the host sends them and gives no sign that they are old.
- The computed lines leave out a hold only while the strip over the page says it, decided by the same `troubleOf` (so 18's `heldOverPage` is not needed): what was built takes its place, else "Nothing built yet." or "It waits.". With the factory out of reach or a merge conflict, the strip says that and the overview says the hold.
- Copy says nothing, as the other copy commands of the factory do.

## For other packages

- **18**: `CheckList` takes `{ page }` now, so `Overview.tsx` does not compile until it passes `page={page}` and renders `<OverviewText page={page} onAnswer={(d) => showQuestion(detail.card.id, d)} />` in place of the goal. Drop the planned and hold line of `Agreed` (the first entry of `lines`), it is in the overview now. The status sentence of Jira and "added by the Lead" read `useKnownTicket`, so somebody on the page must call `useTicket(key)` (today `Overview.tsx` does). `Banner` and `Criteria` of `TicketPage.tsx` are replaced by these two parts.
- **42**: ring lines take `mark: "waits"` or `"none"`; both draw the dashed ring, as the canvas does. Messages about the overview need `about.place: "overview"`. For Undo in `TaskReword`: `reworded` and `canUndo` true, and `overview.atMs` not later than the answer's `atMs`. To show the line open, call `openOverviewForm(52)` from `task/overviewState` in the scene's `open`. The flow of `TaskFailed` needs `run.candidate` equal to the check's `candidate`, else the row opens Checks. "added by the Lead" needs every criterion of the ticket to have a check in the same words.
- **22**: the host's sentences below are shown through `CodeText` and `LinkedText`, so they need rules in `hostSentences.ts`.

## For the integrator

- Needs the generated bindings (`TaskOverview`, `OverviewLine`, `CommitSheet`, `OwnWork`, `Role` with `committer`) and 15's text "Committer".
- Expected test changes, all on purpose:
  - `task/pages.test.tsx`: "5 of 6, 1 failed" is "5 of 6 pass, 1 failed". "opens a check to what each agent did for it" uses a criterion that failed: it is open at first now, so drop the first click and the `aria-expanded` "false", and press "Show what each agent did" before looking for "Built in try A"; the button after that is the one whose tooltip is "Opens the proof". Tests that look for "When this is done" or the region "Checks" find "Acceptance criteria" (done: "What works now").
  - `e2e/factory-task.spec.ts`: region `Checks` at line 15, and the counts in its table ("1 of 3, 1 failed" is "1 of 3 pass, 1 failed").
  - `e2e/factory.spec.ts:86`: "4 of 6, 1 failed" is "4 of 6 pass, 1 failed".
- `19.remove.json` drops "When this is done", "Open Checks" and "{passed} of {length}, {failed} failed". "Open Changes" has no user in `src/` now either, but 18's brief names it, so it is not in the list.
- `e2e/factory-overview.spec.ts` needs the scenes of 42 and 43, and `showQuestion` of 21. It finds the Flows view as a pressed button, as `TaskHeader` has it today; if 18 makes it a tab, change that one line.
- `e2e/factory-overview.spec.ts` was compared by reading with 42's scenes on disk: `TaskDone` has 4 checks, so it now expects "4 of 4 pass" (was "3 of 3 pass"); no other expectation had to change.

An opened failed criterion shows only its result, as the picture does ("Got 201, expected 409. Sent back to the Builder", time). When the Tester wrote prose instead of two answers, a second line under it says "Expected: …"; no picture shows that case. When more than the building was recorded for it (a screenshot, a test), a line "Show what each agent did" follows, closed at first, so that proof can still be opened. `TaskFailed` has none of that, so it matches the picture.

## Host sentences (from 02)

"Shorter, please." · "Plainer words, please." · "More detail, please." (also followed by the person's own words) · "Reworded. The facts are the same, and the old wording is one click away." · "The overview is written for where the work is now."

## Not checked

How it looks in both themes and at 1440, 1100 and 900 px, all motion, whether the types fit the generated bindings, and every test.
