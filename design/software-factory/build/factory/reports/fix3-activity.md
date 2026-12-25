# Fix round 3: activity

## Not done
- Not built, type-checked, linted, formatted or run in e2e, and nobody has looked at it in the app. Layout, motion and both themes are unseen. The new and changed e2e tests were never run.
- Unread in the app: whether a pull request, `file:line` or conversation link leads to the right place (the sample has no host).
- `textCatalog.test.ts` fails until the fragments are merged.
- GU suggestion 5: the key is gone from the ticket box only. The tab, the head, "In Jira" and message chips still have it.
- `board/Sync.tsx` has the same "read 24 h 7 min ago" fault. It is lead-board's file; not touched.

## Tester items (test2-A)
None of 1 to 13 was already gone at `c9fdbe349`. Checked by reading.

| Item | Now | Test |
| --- | --- | --- |
| 1 Show All grows upward | The text's start stays when it opens; its button stays when it closes | `holdPlace.test.ts`, `MessageText.test.tsx`, e2e activity |
| 2 header pushed off | `useFold.ts` measures: file tree, files, when read, then views go, the open one last; Details and More never | `useFold.test.tsx`, e2e task (1100, 1000, 900, 720) |
| 3 reply thrown away | Words stay after Esc and Cancel, until sent. Also for an edited comment, a changed finding, an own review comment, a link's note | `ThreadRow`, `CommentCard`, `ReviewPage`, `pages` tests |
| 4 overview still waits | Written lines older than an answer are not shown; while they are rewritten only the surplus "you" lines go | `overviewLines.test.ts` |
| 5 draft told as Opened | "Opened as a draft" | `workHistory.test.ts` |
| 6 "Ida Holm, You" | Two people in the filter and in "N changes"; "You" finds the commits | `Activity.test.tsx` |
| 7 row moves | The row being read keeps its height across tab, filter and order; if the list lacks it, the nearest one | `Activity.test.tsx`, e2e activity |
| 8 focus lost | Back on Reply. "Stop Following" becomes "Follow Again" on the same button; Undo returns to it | `ThreadRow`, `TicketPage` tests |
| 9 said three times | What the overview shows (the last four) is not in the activity or its counts; a link to it goes to the overview | `Activity.test.tsx` |
| 10 side History | Up to two lines, no branch name; one past day is said once and the lines have times | `Details.test.tsx`, `workHistory.test.ts` |
| 11 order on its own line | Only the arrow in a narrow activity, with its name for screen readers | `Activity.test.tsx`, e2e activity |
| 12 key's side | Before the name on both kinds of page, and never folded | `TicketPage.test.tsx` |
| 13 "24 h 7 min ago" | See GU 4 | |
| Suggestions | "Carried over to Sprint 31", earlier ones in the tooltip; who made each commit; the side-panel icon for Details | `historyLines`, `workHistory` tests; none for the icon |

Item 9, the 48 px the exchange pushes down: stays. It opens where the person asked.
The conversation row: the app honestly says "This agent task no longer exists". Only the sample lacked the sessions; they are there now (`scenes.test.ts`).

## Added by the orchestrator (test2-GU)
| Item | Now | Test |
| --- | --- | --- |
| 6 CommitWork 8 / 3 files | `changeOf` in `workSoFar.ts` is the one count for the header tab and the panel; the sample hands over the 8 files it sorts | `Details.test.tsx`, `scenes.test.ts` |
| 6 CommitTask 4 / 5 | Another coder added `leftOutIn` in `commit/sheet.ts` while I worked; I kept it | theirs |
| Suggestion 4, one age | `agoIn` in `ticketModel.ts`: minutes and hours up to 12 h, then the day. Used by the ticket box, "Updated", "read ..." and the merge strip | `ticketModel`, `TicketCard`, `TicketPage`, `pages` tests |
| Suggestion 5, the key | Gone from the ticket box. It stays there for a pull request under review, whose head has the request's number | `TicketPage`, `TicketCard` tests |
| Tell Jira something | Comment icon in "In Jira", tooltip "Comment on CRT-733 in Jira, as you": picks Jira, focuses the box. Absent in a review and when the factory is out of reach | `Details.test.tsx`, e2e ticket |
| What goes into the commit | "2 commits, 5 left out" is one link to Changes; if a file waits for the person, it opens at that file | `sheet.test.ts`, `Details.test.tsx`, e2e commit |

## How the tests were checked
In a copy of the tree I took out 34 single pieces of the fixes, one at a time, and ran their tests: each time a test failed that passes with the fix. (Two tests already failed in that copy, in the first run; I did not count those.) Not checked that way: the Details icon, the key's place before the name, the two-line History, the width at which the order becomes an arrow (e2e only).
Last run of `task`, `shared` and `sample`: 1187 passed, 1 failed: `TaskStatus.test.tsx`, because of `stateWord(` in `board/standupView.ts`, which is not my file.

## Design decisions
- A header gives up what is also in the More menu or the panel, by measuring, not at fixed widths.
- Unsent words are kept until sent; the button then says "Finish Your Comment" or "Finish Your Change".
- Stop Following and Follow Again are one button, so the keyboard has somewhere to be.
- After 12 hours a day says more than hours.
- "2 commits, 5 left out" is one link because both lead to the same page.

## Outside my files, or shared
`store.ts` (`dropDraft`); `shared/MessageText.tsx`, `shared/CommentThread.tsx`; `sample/task-sessions.ts`, `sample/scenes/onePage.ts`, `sample/scenes/commit.ts`. `ActivityBox.tsx` (`placesOf` moved to `activityState.ts`), `Details.tsx`, `historyLines.ts` and `commit/sheet.ts` were edited by others at the same time: read those diffs together.

## For the integrator
- Texts: `text5/activity.{en,zh,rename,remove}.json`, 7 new, none renamed or removed.
- New scenes, in `SCREENS`: TaskFailedNarrow, TaskAnswered, TaskAnsweredLight, TicketNarrow, TicketUnfollowed, TicketUnfollowedLight.
- Run first: `e2e/factory-{task,ticket,activity,commit}.spec.ts`. Least sure: the read-row test and the header widths.
- The formatter will re-indent the "In Jira" heading in `Details.tsx`.

## For a tester
1. `TicketWork`: Show All on Noor Bakr's long comment; its first line stays.
2. `TaskFailedNarrow`, `TicketNarrow`, and `TaskLight` at 1000: Details and More are visible.
3. `TaskAnswered`: nothing in the overview waits for you.
4. `TicketWork`: scroll to the middle, switch tab, filter and order; the row stays.
5. `Task`: comment icon in "In Jira"; at 900 from the Details panel too, which closes first.
6. `CommitWork`, `CommitTask`: the same numbers in tab, panel and activity.

## For the translation table
Follow Again 重新关注; Finish Your Comment 继续写评论; Finish Your Change 继续修改; Carried over to 已延续到.

## For the docs
Unsent replies and comments are kept until they are sent. "Follow Again" takes a ticket back. The comment icon beside "In Jira" writes to Jira.
