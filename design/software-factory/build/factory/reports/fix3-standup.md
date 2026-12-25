# Fix round 3: standup

## Not done
- Not built, type-checked, linted, formatted, run in e2e or looked at in the app (as asked). Widths and both themes were checked by reading only. `e2e/factory-standup.spec.ts` was changed and never run.
- The Rust of the second pass (below) was neither compiled nor run.

## Asked
| Item | Now | Files | Test |
| --- | --- | --- | --- |
| 17 task named twice in the box | With a task in the question only the chip stands there; the button below is for "Whole standup" and the sections. The shared box is unchanged | `board/Standup.tsx` | "has the ticket's key in the question's box…", "takes a task into the question…" |
| Up to when | "Since yesterday, 09:15 ⌄ up to 15:06 ⟳". Today it follows the clock while the host answers, because the page reads again with every change of the board; otherwise it stays at the last reading. An earlier standup says its own time, without refresh. The button has the action's name, "Write the Standup Again", and says "The Lead writes it from the record as it is now". While the Lead writes it keeps the focus and sends nothing | `Standup.tsx`, `standupView.ts` (`untilText`), css | "says up to when…", "keeps the focus on that button…", "changes nothing while…", "names the days…" |
| One name for one state | Words come from `stateWord`: "Building", "Testing", "In review", "Needs you"; then "…, changes asked" and "…, sent back once". "Stopped" is "Stuck", as on the card. The mark is `StatusMark`, with the stuck shape too; only the mark has colour | `standupView.ts` (`markOf`, `whereText`), `Standup.tsx`, css | "uses the names and marks…", "says where a task is…" |

## Found on the way, fixed
- "Changes asked" always said "In review", also when the task was back in Building. It follows the task's state.
- After answering a question in the page the task moves to another section and the focus went to the message box. It now stays with the task. Test "goes from an answered question to its task".
- An earlier standup said "Today", "yesterday" and "Released today" as seen from its own day. Its days are now named from today ("That day", "Since Friday, 09:15").
- What a task does was cut with "…" between 620 and 860 px. It wraps at every width.
- "Copy" and "Remove" are icons with tooltips.
- The copied text said "Waits for you" to colleagues; it says "Waits for an answer".
- Sample: CRT-733 stood under Moving while it needs you, which the host never does, so Standup counted two that wait and the board three. It is under Held up now: 2, 3, 4, 2. `StandupTask` asked why it came back twice; it came back once.

The new and changed tests were run against a copy of c9fdbe349 with the new sample: after both passes 15 of 45 in `Standup.test.tsx` fail there, all pass now. The count test and the change of the sample's draft only concern the sample.

## For the integrator
- Texts: `text5/standup.{en,zh,rename,remove}.json` (4 new, 9 removed). Until the merge `textCatalog.test.ts` misses them. "{word}, changes asked" uses the entry "{id}, changes asked", which has the same shape.
- New scenes `StandupWriting` and `StandupLongName`, in `SCREENS`.
- Shared files touched: `e2e/factory.spec.ts` (two names). No shared component.

## For a tester
1. `StandupTask`: CRT-733 once in the box. × or Esc brings "Whole standup" back; what is typed stays.
2. `Standup`: "up to 15:06"; press refresh: "Written by the Lead, 15:06".
3. `StandupWriting`: "Stuck", "Building, sent back 2 times", "Building, changes asked"; refresh sends nothing.
4. `Standup`: answer CRT-733 with the keyboard: it moves to Moving with the focus on it.
5. `Standup` at 1440 and 900 with the Lead open, both themes: the head wraps without parting the time from its button; no sentence is cut.
6. Pick Monday, 21 December: "Since Friday, 09:15", "up to 09:14", no refresh.

## Second pass: what the first one left
| Item | Now | Files | Test |
| --- | --- | --- | --- |
| 1 the Lead's brief | "building", "testing", "in review", "stuck"; "building, sent back once", "building, changes asked" by the task's own state. The person's "Needs you" is "needs the person", since "you" in the brief is the Lead. The brief also asks the Lead to use these names | `crates/ide-factory/src/standup.rs` (`state_name`, `where_it_is`, `brief`) | asserts added to `what_moves_says_where_it_is_and_why` and `what_is_held_up_comes_with_its_reason_and_the_persons_first`; not run |
| 2 the copy says how far it reaches | Second line, for text and Markdown: "Since yesterday, 09:15 · up to 15:06", from the functions of the head. The time is that of the reading the copy makes | `standupView.ts` | "is plain for a chat", "is Markdown for a ticket…" |
| 3 one sign after a question | No notice. The line "The Lead is looking it up…" is scrolled into view when it appears, once, so it is not missed off screen | `standupView.ts` (`awaited`), `Standup.tsx` (`useAwaited`) | "has one sign that it was asked…", "does not scroll to what stood there before" |
| 4 long branch names | `MiddleCut`, as in Details and Found Work: the middle goes, the tooltip has the whole name. In the question's box the branch stands as the chip's title, which gives way in its middle. "After <branch>" wraps, and a suggested question that is too long ends in "…" with a tooltip | `Standup.tsx`, css | "takes a long branch name's middle…"; widths in `e2e/factory-standup.spec.ts`, not run |

Least sure of in the Rust: rustfmt's wrapping of the brief's last string, and the struct update `StandupItem { returns: 2, ..get(…) }` in a test. `TaskState` is `Copy` (checked in `model.rs`). `digits` is still used for the comments of a pull request, so its import stays.

For a tester: `StandupLongName` at 1440, 900 and 700: the row and the box name the branch by both ends, and nothing passes the edge. In `Standup` press "What is still open on #48?": no notice, and the answer is in view (the sample answers at once; the waiting line needs a real host).
