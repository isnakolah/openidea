# 21 activity

Nothing was run (no tests, type check, formatter, build or app). Only names, imports, CSS classes, text keys and brackets were compared by script.

## Files (under )
Changed: `src/features/factory/task/{Activity.tsx, Activity.module.css, Activity.test.tsx, stream.ts, stream.test.ts, activityActions.ts, activityState.ts}`, `e2e/factory-activity.spec.ts`.
New: `src/features/factory/task/{ActivityFilter.tsx, HistoryRow.tsx}` and `QuestionRow.tsx` (one more than the brief names, to keep Activity.tsx readable).
Unchanged, nothing needed: `log.ts`, `log.test.ts`.
Text: `text/21.{en,zh,rename,remove}.json` (18 new keys, 11 removed, none renamed).

## Checklist: what differs
- Tab line slides in 220 ms, not 140: the motion engine decides the time of a mark that moves.
- The filter takes several people and kinds at once (sets in the contract); the canvas shows one.
- "Show n earlier": folds only above 20 rows, never fewer than 3, never past something that waits. My choice; the brief has no number.
- Everything else of the checklist is written. The scenes for it are not on disk yet (42).

## Names on disk that differ from the brief, and were followed
- `useJiraHistory` is in `./jiraHistory`, not `./historyLines`.
- The page's key is `idOf` of `./pageOf`; my own `keyOf` is gone (`keyOf` there is the ticket's key).
- What the chat shows comes from 23's `useShownInChat`; I keep no copy of it.
- `TaskActivity` is gone: `Overview.tsx` draws `<Activity page>`.

## For package 18
- `task/pages.test.tsx:52` mocks `TaskActivity`. Change to `vi.mock("./Activity", () => ({ Activity: () => <div role="log" /> }));`. What it checked through `last` belongs to the chat now.
- "See What Changed" and "Try It Yourself" are not in the activity any more; their tests left `Activity.test.tsx`. The More menu should have them covered.

## For package 22
- The list draws the line between rows and, on comments only, the "New since you last looked" edge (`CommentRow` has no `unread`).
- Tests of comment actions (post, edit, resolve, send to the team) left `Activity.test.tsx` and the e2e spec: they belong to the tests of `CommentCard`/`CommentThread`.

## For package 23
- Tests of the box, of sending and of `mentionAt` left `Activity.test.tsx`: they belong to `ActivityBox.test.tsx`/`askLine.test.ts`.
- A row the chat held arrives with `from: "say:<message id>"`. That only plays when chat and activity are inside one `MotionGroup`, or while the old element is still in the page. To be looked at in `MotionChat`.

## For package 30
`shared/NeedsBadge.tsx`, `Question`: the row's "More" promises the whole decision, but the card shows neither impact nor proof nor the change. After the recommendation paragraph add:
```tsx
{decision.impact.length > 0 && (
  <ul>{decision.impact.map((line) => <li key={line}><LinkedText>{line}</LinkedText></li>)}</ul>
)}
{decision.proof.map((p) => <ProofTag key={p.digest} proof={p} />)}
{decision.diff && task !== null && (
  <Button size="small" variant="ghost" onClick={() => void executeAction("factory.task.changes", { task })}>
    Show What It Changes
  </Button>
)}
```
(`ProofTag` from `./Message`; check that this makes no import cycle.) Until then those three are not reachable from the activity. The text "Show What It Changes" is therefore NOT in my remove list.

## For package 42
- `Task`, `TaskComment`: question `opens-at` waiting, newest row; Ida's comment "Can the message tell guests when the shop opens again?".
- `TaskHistory`: `setActivity(52, { tab: "history" })`, oldest line "Ida Holm created the ticket", more than one day.
- `TaskHistoryJira`: `setActivity(52, { tab: "history", kinds: new Set(["jira"]) })`; 4 Jira lines of 11. The e2e expects exactly "Showing 4 of 11: Jira".
- `MotionStory`: after "Add It" at least two more history lines arrive, one after the other.

## For the integrator
- Order: 18, 20, 22, 23, 42 and the new bindings (`TalkPlace`) first; then `oxfmt`, type check, tests.
- `stream.test.ts`, `Activity.test.tsx` and the e2e spec are rewritten. Changed on purpose: newest first, page opens at its top (it used to open at what waits), four tabs instead of the filter menu, no trouble row, two answers in the question's row with the rest behind More.
- `factory.activity.filter` takes a tab id (`all`, `comments`, `team`, `history`) now. `factory.activity.order` is new and has no shortcut.
- Expected first failures: the e2e tests of the new scenes until 42 lands.

## Host sentences
None new.

## Not checked, because nothing was run
Every test, types, lint, formatting; the look in both themes and at 1440/1100/900; motion; holding the reading position in WebKit; long Chinese texts in the head.

## Added after the first report: Jira's part of the history is missing (asked for by 20)
- `Activity.tsx`, `Activity.module.css`: when `useJiraHistoryState` says `"missing"`, the History tab shows "Jira can't be read right now. Its part of the history is missing." as one muted line above the list. It is no row and is not counted. Only History shows it.
- The canvas has no such note, so it stands where Details (20) has the same sentence: above the lines, seen without scrolling.
- While it shows, "Nothing of this kind yet." does not: with Jira missing nobody knows that.
- The History tab stays hidden when it has no line at all, also then; Details still says it.
- The text key is in 20's fragment, not in mine: 20's texts must be merged with this.
- Three tests in `Activity.test.tsx`: shown in History alone, no false "nothing", silent while reading. Not run.

## Clean-up asked for by 23
- `showEnd` and the state `sent` are removed from `activityState.ts`, with the effect in `Activity.tsx` that read it: no caller in `src/` or `e2e/`, and no test named them. `useShownInChat(page, detail)` matches what 23 exports.
