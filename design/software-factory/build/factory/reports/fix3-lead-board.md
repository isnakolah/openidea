# Fix round 3: lead-board

Nothing was built, type-checked, linted, formatted, run in the app or in e2e, and nothing was committed. No screenshot was taken: every layout claim below rests on CSS and unit tests until the e2e run.

## Not done, or done only in part

- **Board wider than the Lead's window at 900 (BC suggestion 1, GU suggestion 1).** The default width of the Lead's window is not reduced in a small window. The width is the person's own and is kept; capping it would stop them from widening the chat. The bar can therefore still put views under More Pages at 900. The window now has a minimum of 280 px, and the counters keep their marks.
- **Task header cut at 900 (BC item 9)** belongs to the activity area (`task/TaskHeader*`); not touched.
- **"Put My Words Back" and "Use the Lead's Draft"** stay words: they are choices between two texts, not a row action. Only Undo Improve is an icon.
- **No Undo after posting from the review box** (`postOnPullRequest`); it had none before.
- **"Safe to go home" shows as an icon with a tooltip in a narrow bar**; the sentence needs 270 px of free room, "Keep this computer awake." 440 px.
- **Pause: what still runs** covers members that are ending their step and the Run/Debug processes of this window. Other agent conversations of the person are not listed. It is asked every 2 s while the line shows, as nothing announces the end of a run.
- **The number counts tasks, not questions.** Two questions on one task count once, so the Lead's window can list more rows than the number. A drafted reply or a comment from outside is "N comments to see to" beside it.
- **"Builders busy" stands only on the card that is next.** The others wait for their order.

## Tester BC

| Item | Cause and fix | Test |
|---|---|---|
| 1 Long message pushes Send out, dock over the chat | The box had no limit. The message area is limited, its text scrolls; the chat keeps 72 px (`agents/Composer.module.css`, `agents/talk/Talk.*`) | `talk/Talk.test.tsx`; e2e "a long message to the Lead…" |
| 2 Undo after Posted loses the words | `postNow` gets `putBack`; words, attachments and focus return, before what was written since (`shared/comments.ts`, `task/activityState.ts`, `task/ActivityBox.tsx`) | `ActivityBox.test.tsx` |
| 3 Status count and tooltip disagree; triangle | One function `workNow` (`board/model.ts`); bell of `StatusMark` | `Status.test.tsx` |
| 4 Raw backticks in plain text | `plainNames` in `shared/names.ts`, used in the board, menus, notices, status, NeedsBadge | `names`, `menu`, `notify` tests |
| 5 Narrow Lead window | `minWidth` for tool windows (Agents 280 px); answers wrap; the list fades where more follows (`shared/goesOn.ts`) | `toolwindows/store.test.ts`, `goesOn.test.ts`, `Dock.test.tsx` |
| 6 Ticket named twice in a sentence | `namedOnce` | `names.test.ts`, `MessageText.test.tsx` |
| 7 No tooltip on keyboard focus | `data-tooltip-focus` on the bar's controls | `Board.test.tsx` |
| 8 Page moves on send | It follows only when the newest rows are at the end | `ActivityBox.test.tsx` |
| 10 Date under a card's dots | The date steps aside | `cardStyles.test.ts` |
| Undo Improve | Icon button with tooltip (`shared/WriteBox.tsx`) | `ActivityBox.test.tsx` |
| Suggestions 2–5 | Own actions do not raise the bell's count; "Not on the team" in the @ list; pictures as chips; long code lines fade at the right | `notificationStore`, `ActivityBox`, `Talk`, `MessageText` tests |

## Tester GU (added later)

- **13 Column cut to a letter: fixed in code.** The width is shared among whole columns (180 px or more, 240 px with Done open) and scrolling stops on a column. Columns out of sight are named over the board ("Testing 2 ›"); a click shows one and puts the keyboard in it. New `board/Lanes.tsx`, also used by the setup plan. Tests: `Lanes.test.tsx`, e2e.
- **14 Paused cards: fixed in code.** No opacity. The card lies flat and says "Paused" with an icon instead of its running time. The 4.5:1 was not measured: the text now has the ordinary token colours. Tests: `cardStyles.test.ts`, `Board.test.tsx`, e2e.
- **15 Key twice: fixed.** Another coder had already changed the sample sentence when I came to it. `namedOnce` keeps displayed sentences of that form ("…; it is on #52") from saying the key twice; the host writes no such sentence itself, it is the Lead's own wording.
- **Suggestion 1, marks: done.** Bell for "need you", an incoming arrow for updates, also where only numbers show. `StatusMark` has no shape for an update, so that one is a plain icon.
- **What needs me: done.** `needYou` and `needYouText` (`board/model.ts`) feed the board bar, the status bar, its tooltip and the Lead's window: "3 need you". "Blocking" stays on each question.
- **Why stuck: done.** "Builders busy: #49, #50", each a link; for the keyboard they are in the card's menu.
- **Stop everything: done.** "Stopped: 3 agents. Still running: 2 runs." and a Stop icon that names the runs (`board/Paused.tsx`). A member still ending its step is not called stopped.
- **Safe to go home: done, see the limit above.** "If you leave: 2 tasks go on · 3 need you", and "Keep this computer awake." only when the team works on this computer. A click opens Settings › Software Factory (`board/GoingHome.tsx`).
- **⌘Z: done.** Runs the Undo that the status bar shows, only with the focus on the board and not in a text field (`board/undo.ts`, new `undoShown` in the notification service).

## For the integrator

- Files outside my area with small changes: `setup/plan/PlanBoard.tsx` (uses `Lanes`), `sample/{client,board,people}.ts` (members are paused with the factory, as the host does), `workbench/notificationStore.ts`, `workbench/contributions/{shellServices,registry,talk}.ts`, `workbench/toolwindows/*`, `agents/Composer*`, `agents/talk/*`, `agents/index.ts`, `task/ActivityBox.tsx`, `task/activityState.ts`, `place/Conversation.tsx`, `shared/*`.
- Run type-check, lint, format and knip: none was run here.
- Texts: `text5/lead-board.{en,zh,rename,remove}.json`. Until merged, `textCatalog.test.ts` fails for them (and for other areas' texts).
- `TaskStatus.test.tsx` "is how the factory draws a state everywhere" fails because of `board/standupView.ts:202,215` (the Standup coder's).
- `src/features/build/zzDump.test.tsx` is not mine and looks like a leftover.

## For others

- Plain text that can still show backticks (`withNames`): `task/{open,historyLines,waitingStarts,OpenExchange,ReviewAside}`, `task/commit/SheetChanges`, `manage/*`, `setup/page/{UndoStart,StartedStrip}`, `shared/{Message,answering}`, `design/WorkStage`.
- The ordinary agent conversation (`Session.module.css`) may cut its box in a very low window as the Lead's did.

## For a tester

New scenes in `SCREENS`: `LeadLong`, `LeadLongLight`, `LeadNarrow`, `LeadNarrowLight`.
1. `LeadLong` at 1440×640: Send and Add Context are whole, the chat is visible.
2. `LeadNarrow` at 900: the window is about 280 px or wider, no answer is cut.
3. `FactoryBoard` and `SetupReady` at 900 with the Lead open: only whole columns; press a name over them.
4. `Paused` in both themes: cards readable, the line says what stopped. In the app, pause with a run going, then press Stop.
5. Set a card aside, press ⌘Z on the board, then the same while typing in the search field. In the app on macOS too: Edit › Undo has the same key there.
6. Compare the number in the board bar, the status bar and the Lead's window; answer one question.

## Tests

Changed e2e specs: `factory.spec.ts`, `factory-board.spec.ts`, `factory-lead.spec.ts` (written, not run). Last vitest run over board, shared, sample, setup/plan, place, five task files, the composer, talk, notifications and tool windows: 96 of 97 files, 1538 of 1539 tests; the one failure is the Standup one above. A run over all of `factory` a little earlier also failed one test each in `Activity`, `Details` and `OverviewText`, files others were editing; they pass now.
