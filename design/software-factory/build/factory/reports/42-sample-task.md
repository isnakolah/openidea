# 42 Sample: task, ticket, commits, notices, motion

Nothing was run: no type check, lint, format, unit or browser test, and no scene was opened. Imports, exports, scene names and line lengths were compared by a read-only script.

## Files (all in `src/features/factory/sample/`)

| File | |
|---|---|
| `scenes/onePage.ts`, `scenes/commit.ts`, `scenes/motion.ts` | new, as the brief says; exports `onePageScenes`, `commitScenes`, `motionScenes` |
| `story.ts` | new: #52 / CRT-733 at eight moments, 14:20 to 15:33. One set of numbers, names and times |
| `sheet.ts` | new, not in the brief: the Committer's sheet of #52, its patches and what the diff viewer reads |
| `ownCommit.ts` | new, not in the brief: the person's own changes, and the window's Git calls for them |
| `press.ts` | new, not in the brief: presses a button by its name once it is drawn |
| `told.ts` | new, not in the brief: the notices of the scenes, and "this question was told before" |
| `changes.ts`, `scenes/changes.ts`, `scenes/taskPage.ts`, `ticket.ts` | a third try of #52, parts exported for the new scenes. All older scenes are kept |

No new texts, so no `text/42.*.json`.

## Scenes

All 44 names are in the lists of `e2e/factory.spec.ts`; none is missing there. "factory only" below means that no other spec opens it.

| Scene | Spec | Holds |
|---|---|---|
| Task | factory-activity, factory-overview, factory-task | 15:07, in review, 3 of 3 pass, one question open, history 11 |
| TaskReword | factory-overview | plain wording, the form open, the person's words and the Lead's answer; Undo works |
| TaskChat, MotionChat | factory-chat | question in the box, Ida Holm's comment attached; Enter gives the answer after 900 ms |
| TaskChatWriting | factory-chat | the question is sent, the Lead writes |
| TaskChatAnswer | factory-chat | the answer with a drafted reply for Ida Holm |
| TaskChatJira | factory-chat | light; the person's own reply, notice "Posted in Jira as you." with Undo |
| TaskTicket, TaskLight | factory-documents, factory-task | whole ticket open; the second is light |
| TaskTable | factory-documents | the wide table open, its columns widened |
| TaskComment | factory-activity, factory-documents | comments oldest first, Noor Bakr's long one open |
| TaskHistory, TaskHistoryJira | factory-activity | history; the second "Showing 4 of 11: Jira" |
| TaskNarrow, TaskNarrowDetails | factory-task | 900 wide; the second with Details open |
| TicketNew, TicketFollowed | factory-overview, factory-ticket | CRT-820 with one found conversation; CRT-806 with branch, 4 commits, draft PR |
| TaskBuilding, TaskFailed | factory-overview, factory-task | 14:20 and 14:37; the second with the failed flow. Comments 2: Noor Bakr's of Friday and Ida Holm's |
| TaskDone | factory-overview, factory-task | light, merged as version 8, **4 of 4 pass**, Comments 4, Team 8, History 15 |
| FactoryBoard | factory-board, factory-sections | the board, 3 suggestions |
| Notice | statusNews | "#53 is set aside." with Undo; the card of #53 still stands on the board, as in the picture |
| NoticeWarn, NoticeLight | statusNews | memory at its limit, "1 of 3" |
| NoticeError | statusNews | #49, one build problem before the memory warning |
| NoticeNarrow | statusNews | 1000 wide, two build problems, the second in front, Lead's window shut |
| CommitTask | factory-commit | 2 commits, 5 left out, Comments 2, history 9 |
| CommitLeft, CommitLeftLight | factory-commit | Changes view on `OrderMapper.cs`; light on `.env.test` |
| CommitWork | factory-commit | sorting 8 files, with the Committer, Comments 2 |
| CommitClean | factory-commit | light, nothing left out |
| CommitSecret | factory-commit | a masked key in a test holds the hand-over back |
| CommitAsk | factory-board, factory-lead | board; the settings question open, 2 blocking and 2 not |
| CommitTeam, CommitRules | factory-team | Factory › Team; the second being edited |
| CommitOwn, CommitOwnPlan | sortCommit | 8 changed files; light with 2 commits and 3 left out. Create and Undo work. Analyze code and Check TODO are off in the commit options, so the plan has no "do not run here" line, as in the picture |
| MotionStory | factory-activity | Add It: answered, tested, approved, merged, ticket moved |
| MotionBoard | factory-board, motion | the same story on the board |
| MotionHand | factory-board | CRT-820 ready to be handed over |
| MotionLead | factory-lead | light board with the Lead's window |
| MotionAsk | factory-lead | a question in the Lead's box; it is answered |
| MotionAttach, MotionTicket | factory-chat | comments with nothing attached; the ticket folded |

No state with the "do not run here" line was added: `e2e/sortCommit.spec.ts` does not expect it; package 35's `sortCommit.test.tsx` tests it. CommitOwn has the same options, since its button leads to the same plan.

Steps wait 900 ms, and not at all under reduced motion.

## Different from the pictures or the brief

- TaskDone has 4 checks, as the canvas and `factory-task.spec.ts` have. `factory-overview.spec.ts` expects 3 (see below).
- TaskDone counts 8 under Team, the picture 7. The extra row is the answered question "Add opensAt to the refusal?" (`opens-at`). The canvas drops it after the review stage (`k: 'ask'`, `x: 3` in `design/work-board/canvas-source/logic/one.js`). The product keeps it: `rowsOf` in `task/stream.ts` makes a row of every question from `questionsOf(detail, …)`, answered or not, and `tabOf` puts it under Team. The history line "You answered Add It" is made from the same decision (`task/historyLines.ts`), so taking it out of the data would make History 14 instead of the picture's 15.
- Lines added and removed are those of the real patches (`+4 −1`, `+3 −3`), not the canvas's `+26 −1` and `+9 −0`.
- TaskBuilding, TaskFailed and the commit scenes with #52 before review count 2 comments, the pictures 1. The pictures' list has only Noor Bakr's of Friday, while their Lead's window has "Ida Holm asks in Jira". In the product that row is made from a comment of the task (`waitsOf` in `board/waits.ts`, `needsOf` in `shared/needs.ts`), so her comment must be in the list too.
- The link line reads "Linked CRT-733 by itself: the plan names it", as the product words it.
- The epic CRT-700 has no status until it was read.
- The draft PR of CRT-806 is 8812; the canvas's 8790 is the review on the board.
- Notice only shows the notice: in the canvas Set Aside says so and never takes the card away (`design/work-board/canvas-source/logic/board.js`), and the picture has the card and "Set aside 2". Its Undo therefore only closes the notice. The real action is tested from the scene Main in `statusNews.spec.ts`.
- NoticeWarn has two plain notices behind the warning: a build error, as in the picture, would rank before it.
- `CommitHealth` is package 43's.

## For package 19 / the integrator

`e2e/factory-overview.spec.ts`, test "what is done says what works now": `"3 of 3 pass"` must be `"4 of 4 pass"`.

## For the integrator

- Format the new files, then type check: `TaskOverview`, `CommitSheet`, `OwnCommitPlan` and others need the regenerated `src/bindings.ts`.
- `reports/46-migration.md` did not exist when this was finished. If it asks for changes in the sample, they are open.
- Look first at: MotionBoard and MotionStory (timers), CommitOwn and CommitOwnPlan (the window's Git calls are answered by the sample), and the pictures against `shots2/`.
