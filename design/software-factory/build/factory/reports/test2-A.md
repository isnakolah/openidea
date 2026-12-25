# Test round 2, track A: the task page

Frozen copy, port 1462. **Chromium only**: Playwright's WebKit is not installed, so line breaks, fades and motion are not checked in the app's engine. Pictures are in `scratch/test2/A/` (paths below are file names in that folder).

## Tested
- Pictures at 1440 and 900, both Islands themes: Task, TaskLight, TaskHistory, TaskHistoryJira, TicketFollowed, TicketWork, TicketWorkLight, CommentsLong, CommentsLongLight, TaskNarrow, TaskNarrowDetails, TaskDone, TaskFailed. I looked at a selection of them, not every file. Header overflow also at 1000 and 1100.
- Positions measured at three scroll positions while switching tab, order, "who" filter and clear, and "N changes": TicketWork (1440, 900), Task (1440), TaskFailed (900), CommentsLong (1440), TaskHistoryJira (1440), TicketFollowed (900). Kind filter (two kinds) in History: TicketWork.
- Long comment (TicketWork, and a 3,600-character Markdown comment posted through the Jira tab on Task), side "Show All", old work by mouse and keyboard, a review reply, Plainer Words, the table (expand, arrow sizing, Esc), Take off and Undo, Stop Following and Undo, Details at 900, answering the question, same tab from card, link and Search Everywhere.
- Console: only `database consoles: no consoles folder … invoke` warnings (no host in the browser).

## Not tested
- TaskTicket, TaskComment, TicketNew, TaskBuilding, MotionTicket. TaskReword only through the menu on Task.
- Table: Reset Widths, Copy and paste into an editor.
- "Say How It Should Read" with sending and undo (only open, type, Esc). Restoring the first wording.
- Where a pull request link, the file:line link or a conversation really lead: the sample has no host. A conversation row opens the Agents window with "This agent task no longer exists" (`open-conversation-row.png`); check it in the app. A commit opens the Git Log tool window.
- Side "Show All" with the activity wholly below the fold. The Team tab in the position measurements.
- Lead window closed on purpose, except where a scene at 900 comes that way.

## Position measurements
- **Page header (top 83) and activity header (323 or 123): Δ 0 in every step, scene, width and position.**
- Back to All, newest first, filter cleared: the item is exactly where it was (Δ 0).
- "N changes" open and shut: item and button Δ 0 (button 413→413, 417→417, 561→561).
- Side "Show All 21": button stays at 615.6; page scroll 400→332 and 1049→332.

## Bugs

**1. wrong · "Show All" on a long comment grows upward and throws the reader out of the comment**
TicketWork and Task, dark, 1440.
Steps: TicketWork → scroll to Noor Bakr's "Six things about how the reason is kept" → click "Show All".
Expected: the first lines stay where they are and the text grows downward.
Actual: "Show Less" stays where "Show All" was (y 443). The card's top goes 208 → 72, so author and first lines slide under the sticky header. With a 3,600-character comment the card's top goes 208 → **−570**: you land at the end of the comment. "Show Less" restores the old place.
Pictures: `long-shut-300.png` → `long-open-300.png`; `md-shut-1440.png` → `md-open-1440.png`. Always.

**2. wrong · The task header's buttons are pushed off the page**
TaskFailed 1100 dark; TaskLight 1000; CommentsLong 900.
Steps: open the scene at that width and look at the right end of the task header.
Expected: every button visible; the title or the views give way.
Actual:
- TaskFailed 1100: header ends at x 654; "Details" is at 652–680 and "More About This Task" at 688–716. Usage, worktree, Details and ⋯ are all gone (`TaskFailed-1100-h.png`).
- TaskLight 1000 (header ends at 554): Checks is cut at "3/", and Flows, Usage, Details and ⋯ are gone (`TaskLight-1000-h.png`).
- CommentsLong 900, Lead closed (header ends at 860): ⋯ is at 851–879 (`CommentsLong-900-h.png`).
Always. At 900 with the Lead open the header does fold into "i" and ⋯ (`Task-900.png`).

**3. wrong · A half-written reply is thrown away by Esc or Cancel**
TicketWork, dark, 1440.
Steps: "Reply on the Pull Request" on the 15:35 comment → type "half a thought" → Esc → click Reply again.
Expected: the words are still there.
Actual: the box is empty. Same after Cancel. Always.

**4. wrong · After answering, the overview still says the task waits for you**
Task, dark, 1440.
Steps: click "Add It" on the Lead's question.
Expected: the overview line goes or says it was answered.
Actual: header "In review", "Now with: Its reviewers", but the overview still reads, with the bell, "Ida Holm asks for the next opening time in the refusal. It changes the API, so it waits for you." Only the "Answer" link is gone (`answered-nofocus.png`). Always in the sample.

**5. wrong · A draft pull request is told as "Opened"**
TicketWork and TicketFollowed.
Steps: side panel → "2 pull requests".
Expected: the list, the activity and History agree.
Actual: the list says "8812 … Draft"; the activity and History say "Pull request 8812 Opened" (`list-2-pull-requests.png`). Always.

**6. wrong · The "who" filter offers a person "Ida Holm, You", and "You" hides your commits**
TicketWork, dark, 1440.
Steps: filter → the list reads You 4, Noor Bakr 12, Ida Holm 5, Claude Code 2, **Ida Holm, You 1** (in History: 4, 9, 4, 2, 1). Tick "You".
Expected: two people, not a third made of both; "You" shows the "4 commits … Ida Holm, You" line.
Actual: "You" shows four rows (one approval, two assignments, "Ticket created") and no commits (`filter-you.png`). Always.

**7. rough · The item being read moves when the view changes**
All scenes measured, at middle and end. The item is still in the new view and is somewhere else:

| Scene / width | History tab | Two-person filter | Comments tab |
| --- | --- | --- | --- |
| TicketWork 1440 | +223, +265 px | +171, +529 px | item not in view |
| TicketWork 900 | +229, +163 px | — | item not in view |
| TicketFollowed 900 | +157, +173 px | +433 px (end) | item not in view |
| Task 1440 | +77 px (end) | — | item not in view |
| TaskFailed 900 | +81 px (end) | −75 px (middle) | −101 px (middle) |

Two-kind filter in History (TicketWork): the 09:30 sprint row moves 163 → 209 and 154 → 209 (+46, +55 px).
Order → Oldest First moves the item by +263 to +1392 px at every position (a reversed list cannot keep all of it; listed because the item you read is gone from view).
Expected: the item that stays in the list stays at its height. Actual: the list jumps to its start (scroll 332, 370, 362 …). Always.

**8. rough · Focus is lost to the page body**
TicketWork / TicketFollowed, keyboard.
Steps: (a) Reply on the Pull Request → Esc, or Cancel. (b) "Stop Following" with Enter. (c) its Undo.
Expected: (a) back on the Reply button, (b) on Undo or the new control, (c) on "Stop Following".
Actual: focus is on the whole page each time; a second Esc after (a) leaves for the Board. The More menu does return focus. Always.

**9. rough · One rewording request is said three times**
Task, dark, 1440.
Steps: ⋯ beside the overview → Plainer Words → wait.
Actual: under the overview "You Plainer words. / Lead Reworded. …"; in the activity a "You — Plainer words." card and a "Lead" card that quotes "You: Plainer words." again above the same sentence. Comments goes 3 → 4. The overview exchange also pushes Acceptance criteria down 48 px (358 → 406) (`reword-done.png`). Always.

**10. rough · Side History cuts most of its lines**
TicketWork, TaskDone, TaskFailed, 1440.
Actual: "4 commits on feature/CRT…", "Conversation Which colum…", "Moved from Sprint 29, Spri…", "Status In review → Done ver…". In TicketWork all five dates read "yesterday", which tells nothing apart (`TicketWork-1440.png`, `TaskDone-1440.png`). Always.

**11. rough · At 900 "Newest First" drops to a line of its own**
Task, TicketWork and History at 900 with the Lead open.
Actual: the activity header is two rows, with the sort control alone on the second (`Task-900.png`, `TicketWorkLight-900.png`). With Lead closed it fits.

**12. rough · The header puts the key on a different side on the two kinds of page**
Task: "In review · CRT-733 Refuse orders after closing". TicketWork / TicketFollowed at 1440: "In Progress · Refund report for shops CRT-806" (`Task-1440.png`, `TicketWork-1440.png`). At 900 the ticket page drops the key from the header altogether (`TicketWorkLight-900.png`).

**13. rough · "Changed 24 h 7 min ago"**
TicketWork, TicketFollowed, ticket card. The rest of the page says "yesterday". Always.

## Suggestions
- Sprint moves: "Moved from Sprint 29, Sprint 30 to Sprint 31" reads as if the ticket was in two at once, just after two "Added to" lines. "Carried over to Sprint 31" is enough; the earlier ones can go in the tooltip.
- Side History: give the words the room (drop the branch name from the commits line) and show the time when all dates are the same day.
- Opened commit list: show who made each commit when the line names two people; now it is only in a tooltip.
- The "i" (Details) at narrow widths looks like help. The side-panel icon would say what it opens.

## Things that held
Tried and could have failed, no finding: comments against events are told apart at a glance (bordered block with face, name and time against a 24 px line). Card borders are visible in dark (1.42:1) and light (1.33:1); small grey text is at least 4.9:1. A code block scrolls inside its card and a long word and link wrap. The table's arrow sizing works and Esc returns to "Expand the Table". Details at 900 opens with keyboard, shuts with Esc and returns focus. Conversation and pull request lists open by keyboard and Esc returns to their button. Card, Lead link and Search all open the same one tab.
