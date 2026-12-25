# Fix round 3: factory-view

## Not done, not proven
- Nothing was looked at in a browser or the app: layout (900 px, both themes, WebKit) is only checked by `manage/narrow.test.ts`, which reads the stylesheets. Not type-checked, linted, formatted, no e2e run; the edited and new e2e tests have never run.
- **Spend by role is not shown: the host does not count it.** `Usage.byTask` has cost by task, `Usage.days` by day. Cost by role and model exists only in `TaskDetail.usage.sessions[].turns[].costUsd`, one task at a time. Needed: a `byRole` sum (role, model, usd, atLeast) in `Usage`, made in `crates/ide-factory`. Until then: the model of each role stands under "Finished tasks" with a link "Choose the Models" to Team. There is no link back from Team to Limits.
- **Decline of a look-back proposal has no Undo**: the host cannot make a proposal wait again, and approving it would apply it. Approve has Undo.
- "CPU" is renamed when shown (`worded`), not in `limits.rs` / `retro.rs`: old records and older hosts say CPU too. zh was right already.
- From test2-GU item 6, the "4 left out / 5 left out" and "Changes 8 / 3 files" lines are not this area.
- Popups (status bar Limits) still cut long names, with the whole text in the tooltip.
- Sample English in Chinese (cleanup lines, "until this run ends", rules) stays: it is what a host or an agent wrote.

## test2-D
None of the 15 was already gone.
| # | What | Cause and fix | Test |
|---|---|---|---|
| 1 | Esc on a menu dropped the form | React sends a popup's keys on to what rendered it, before the popup's own `document` listener. `src/ui/Popup.tsx` and `src/ui/Dialog.tsx` keep Esc; Team also ignores keys from outside itself. Every form with a popup gets it | `ui/Popup.test.tsx`, `TeamPage.test.tsx` (8 menus) |
| 1b | Esc threw typed words away | Team, Limits and rule wording ask first (`saving.ts` `leave*`); untouched forms just close; Cancel/Discard as before, with Undo | `TeamPage`, `LimitsTable`, `Rules` tests |
| 2 | Edit lost the focus | the tab took it afterwards; `land.ts` | `TeamPage.test.tsx` |
| 3 | "3 starts wait" | all waiting starts with both buttons under the table | `LimitsTable.test.tsx` |
| 4 | Edit/Run in Chinese | `wordedAction` | `AccessPage.test.tsx` |
| 5 | Sources at 900 | the button never shrinks, text wraps, what it reads goes under the name | `narrow.test.ts` |
| 6, 7, 10 | cut titles, tiles, notes, heads ("W..") | wrap; the fact of a head goes under its buttons | `narrow.test.ts` |
| 8 | 200 px of empty space | a flex width that became a height in a column | `narrow.test.ts` |
| 9 | raw model ids | `modelName`, id in the tooltip | `LookingBack.test.tsx` |
| 11 | rule names cut mid-sentence | `ruleNameOf` | `Rules.test.tsx` |
| 12 | same dot for unsaved and waiting | a ring and a dot | `narrow.test.ts` |
| 13 | broken patterns saved | `isBroken`; `**` refused only in "Never goes in" | `TeamPage.test.tsx` |
| 14 | no tooltip on focus | `data-tooltip-focus` on the icon buttons | `TeamPage.test.tsx` |
| 15 | what stopped | the notice names it | `Health.test.tsx` |

Board's Team page: an undone decision stays, struck, with the focus, until the page is opened again (`board/Team.tsx`, `Team.test.tsx`).
Sample: Add One raises Team and Limits; Health counts look-back proposals; members have the model of their role; Approve/Decline of a look-back proposal work.

## test2-GU
- **6** `placesTaken` (`manage/limits.ts`) is the one count for the limits and the Team table. Tasks that take no place now follow as "waiting: #50".
- **11** Limits: "What uses it", tasks, record lines and "starts wait" wrap; also Your edits, Versions, Sources. Health and Team as above.
- **16** one box: the page's own goes while the Lead's conversation is shown (`health/ask.ts`). What was begun there moves to the Lead's box; "Ask the Lead About It" goes there too. With another agent in that window the page keeps its box.
- **Suggestion 3** "Processor" everywhere. **U, "Make it cheaper"** see above.
- The 6 failing tests are fixed. The scene `FactoryFullYours` was removed (`FactoryFull` already has a start of the person), so nothing is missing from `SCREENS`.

## Tests
Last run (manage, place, sample, board, shared, ui/Popup): 1294 passed, 2 failed. `shared/TaskStatus.test.tsx` names `board/standupView.ts:199,212`, which another coder is editing. `board/BrowserView.test.tsx` "takes the product and hands it back" failed in the big runs and passed when run with one other file: probably a timeout under load.
Seen to fail with the fix undone: Popup, Dialog, asking on Esc, focus of Edit, waiting starts, Chinese actions, rule names, model names, both undone decisions, one box, CPU. The other new tests were not tried that way. The eight Team menu tests also pass without the Popup fix, because of Team's own guard.

## For the integrator
- Texts: `scratch/impl3/text5/factory-view.*.json` (remove: 2 keys). `{role}: {model}` uses the shape zh has already.
- Changed outside the area: `src/ui/Popup.tsx`, `Dialog.tsx`; `place/context.ts` (`of` in the box), `place/Conversation.tsx` (passes it), `board/leadAsk.ts` (clears it); `shared/hostWords.ts`.
- New scenes, all in `SCREENS`: FactoryNarrow, FactoryNarrowLight, FactoryRulesNarrow, FactoryLookBack, FactoryFullNarrow, FactoryTeamNarrow, FactoryTeamEditNarrow, FactoryAccessNarrow, FactorySourcesNarrow, FactorySourcesNarrowLight. FactoryAsk and MotionHealthAsk now open without the Lead's window.
- e2e edited: factory-health, -rules, -team, -limits. Least sure: the head check at 900 px in factory-team (its selector), and the 46 px row height in factory-health.
- Look first at type errors in `health/ask.ts`, `TeamPage.tsx` (`taken[role]`), `sample/client.ts`.

## For a tester
1. `FactoryTeam`: Edit with Enter, type a goal, open each menu, Esc: only the menu closes. Esc in the goal asks; Keep Editing has the focus.
2. `FactoryFullNarrow`: which starts wait, and both buttons.
3. `Factory`, Lead's window open: one box. Close it, write under Health, open it: the words are in the Lead's box.
4. All `…Narrow` scenes in both themes: no head, title or tile ends in "…".
5. `TeamView`: Undo a decision by keyboard: the line stays, struck.
6. `FactoryLookBack`: Approve, Undo.

Docs: Esc asks before typed changes go; Health has no box of its own beside the Lead's window. No new host sentences.
