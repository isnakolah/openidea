# 25 health

Nothing was built, tested, formatted or type checked. Only reading, `grep`, and small scripts that edited my own files and compared text keys with the catalogs.

## Files

Changed: `src/features/factory/manage/{Health.tsx, Health.module.css, Health.test.tsx, healthNumbers.ts, healthWords.ts}`, `e2e/factory-health.spec.ts`.
New: `manage/health/{SuggestionRow.tsx, Repairs.tsx, Tiles.tsx, row.module.css, state.ts}` and, not in the brief, `manage/health/RowList.tsx` (heading plus list; it uses 26's `Part`).
Texts: `text/25.{en,zh,rename,remove}.json`.

**A file that is not mine:** 26 and I both made `manage/health/Part.tsx` at the same time. Theirs is on disk. A script of mine added an unused prop `id` to it for a moment; I took exactly that out again. Nothing else of theirs was changed. My first version of that file is gone, `RowList.tsx` replaces it.

## Different from the brief

- **Order.** The brief says Rules come before "Fixed by itself". The pictures and `health.mjs` show Suggests, Fixed by itself, In effect, Looking back. I followed the pictures. To change it, swap two lines in `Health.tsx`.
- "Asked you" notes and the others say only what the host counts; "in a long test run" and "for a missed edge" of the canvas are not sent.
- Evidence is at most 5 lines, because the host sends no more (`LINES` in `health.rs`).
- The `leftOut` cause does not say "Pictures of trials": the host knows only the pattern. The count note is "3 tasks, 6 commits" as drawn.
- The flight to "In effect" needs the answer's receipt before Health is read again. When a host event overtakes the receipt, the row just leaves and the rule arrives.
- A put-off row can be opened too, to see why. Read only (another tool, or out of reach): no answers and no chat, More has only "Show the Tasks".
- The old footer (Retrospective, history search) and "Kept with the project" are gone from my page: the frame, 26's Looking back and Rules have them.

## For the integrator

- Needs 01's bindings first (`proposals`, `leftOut`, `ignore`), and 26's `Proposals`, `Rules`, `LookingBack`, `TalkBox`, `Part`, `retros`.
- Run the formatter: some lines are over 120.
- `healthDot`, `decidedBy` and `AGREED` are removed with their texts.
- Expected test changes, all on purpose: the old tests of `Health.test.tsx` and `e2e/factory-health.spec.ts` are replaced. "8 went through first time" is "8 at first try", "This week, …" is "Last 7 days", a put-off now has a notice.
- The unit tests have their own made-up record and stand-ins for 26's parts, so they do not need 43. The Chinese test needs the merged catalogs.
- `text/25.remove.json`: "Kept with the project, in" and the "since …, decided by …" family were only used by my old code. 26 uses other keys.

## Requests

- **43** (`sample/health.ts`, scenes `Factory`, `FactoryOpen`, `FactoryLight`, `FactoryApplied`, `CommitHealth`, `MotionHealth`):
  - Open a row in the scene's `open` function, after the factory is set: `useHealthPage.setState({ open: "edge" })` (`"ignore"` for `CommitHealth`). A change of project folds everything.
  - My browser tests expect in `Factory`: the three suggestions in the order edge, permission, waiting; 4 evidence lines for edge; 3 tasks for permission; one repair with a lesson. `FactoryLight`: the same repair. `FactoryApplied`: edge in `rules`. `CommitHealth`: pattern `test-results/`, and an accept that returns `made`, so that Undo is offered.
  - `applyHealth` must take `ignore`, and `undoChange` for it.
  - The lesson of `db`: three sentences or more. The first is the title, the second the cause, the rest the line.
- **26**: nothing open. `HEALTH_BOX`, `rowName`, `becomes` and `Part` are used on both sides as they are now.

## New host sentences

None.

## Could not be checked

Everything that needs running: types, the tests, both themes, the look at 1440, 1100 and 900, the flight to "In effect", and focus in WebKit (a click does not focus a button there; the row remembers that it was clicked).
