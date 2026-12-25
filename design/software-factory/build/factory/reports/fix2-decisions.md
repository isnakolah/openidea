# fix2: decisions in a task's activity

## The fault
- `src/features/factory/shared/Message.tsx`, `isEvent`: only `round`, `landed`, `manualEdit` and `notice` counted as events. A message of kind `change` was drawn by `RowOfMessage` as a comment block, and `Records` then put the `LeadRecord` card in it. The card repeated the sentence, added a Why row, an Undo button and the "Say so here…" line.
- The star: `roleOf("Factory")` in `shared/ui.tsx` falls through to the specialist's face.
- Raw backticks: `LeadRecord` drew the host's sentence as plain text, and `HistoryWords` did not strip backticks inside `**…**`.
- The sample cleared a task's ticket on the undo of any change (`sample/client.ts`, `undoChange`).

## What changed
- New `task/decisions.ts`: one record per decision, the wording table, short reasons, and what can be redone.
- New `task/DecisionRow.tsx` and `.module.css`: the line.
- `task/stream.ts`: a history row can carry `decided`. The telling message, the `linked:` line, the Factory's notice beside it and the person's "Undone: …" message are folded into it. Decisions now count toward "N changes", also when they can be undone.
- `HistoryRow` lost its word button. `Message.tsx`: no decision card in the activity; the card stays in the Lead's talk and on the Team page, now without raw backticks.
- `sample/client.ts`: undo clears the ticket only when the change linked the ticket; putting work back clears "undone" on its change. `sample/task42.ts`: removed event m16, which said the same as the decision before it.
- `FoundWork.module.css`: the × has a 24 px hit area (was 22).

## Design
1. Mark (Lead's face, or the board icon for the Factory, as there is no Factory icon), act with its thing, muted reason, actions, time.
2. Branch and model are code chips; a branch is cut in the middle and opens the log. Ticket, task, pull request, commits and conversation are links where something can be opened.
3. A reason of up to four words stands in the line; a longer one is behind an info icon (tooltip, and a click unfolds it). A plan edit unfolds its before and after there.
4. Reply, Undo and Redo keep 48 px reserved, so nothing shifts. They show on hover, on focus in the row, and always on touch.
5. Undone: struck and muted, "Undone". Redo only for linked work (`putBackWork`), the only redo the engine has. An undone conversation offers Redo only in the window that undid it, because the record lacks its id. A change only the Lead can take back says "The Lead was asked to undo it".

## Word buttons
- Now icons: Undo/Unlink, Follow, Try Again (two places), Open Task (side panel), Show Changes (access record), Show/Hide Earlier Wording.
- Kept as words: "Show All N" and "Show all N failed checks" (the count is the message), "Move to <status>" (the target is the message), "Open the Decision" (the one action of a waiting question), "Open the Whole Session" (an item in a list).
- Not touched, outside the named areas: the overview's word links (`OverviewText.tsx`) and "Change" on the Links page.

## Tests
New `task/DecisionRow.test.tsx`: wording, tooltips, Undo by keyboard, Redo, Undone without Redo, reply chip, a scan of every sample scene's history rows for raw backticks and `**`, no four-word phrase twice in a decision row, the fold in `TaskDecisions`. Changed `stream.test.ts` and `Activity.test.tsx` for the new rows.
Run: 54 files, 724 tests, all pass on the final code. One run just before failed in 40-odd files on a "Transform failed" error in a file I did not identify; the same code passed 45 seconds later, most likely another coder's half-saved edit.
Files: `task/` (whole folder), `shared/Message.test.tsx`, `sample/scenes.test.ts`, `sample/client.test.ts`, `board/Team.test.tsx`.

## New host sentences
None.

## Unverified
- Not run, as the rules ask: typecheck, lint, formatter, e2e, the app. Layout at 900 px and both themes were checked by reading CSS only.
- Chinese has not been seen on screen: the fragment is not merged.
- "Closed as done · pull request N was merged" (merged outside the factory) has a unit test but no sample scene.

## Tester steps
1. `/?factory=TaskDecisions` and `/?factory=TaskDecisionsLight`: a branch linked by the Factory, a status moved by the Lead, an undone link with Redo, "6 changes" that opens to six decisions.
2. Hover a row, then Tab through it: Reply and Undo show and nothing moves. Enter on Undo: the line is struck, focus stays on it, Redo links it again.
3. Reply: the box opens with the decision attached.
4. Narrow the window to 900 px: the branch is cut in the middle, the time stays at the right.
5. In the app: undo a linked branch, then a set-aside; only the branch offers Redo.

## Scenes
`TicketWork` was left as it is: a ticket nobody handed over has no decision record, so the engine never gives it these rows. The cases are in the two new scenes, listed in `SCREENS`.

## Facts for docs
Decisions are single lines in the activity and in History; Undo is an icon at the row's end; Redo exists for linked work only.

## For others
- Lead coder: `LeadRecord` in `Message.tsx` (the Lead's talk, Team page) still has the card with "Say so here if you want it otherwise". I changed only how its title is drawn, two word buttons, and split `GrantRecord` out of `Records`.

## For the integrator
- Merge `text3/decisions.en.json` and `decisions.zh.json`; nothing to rename or remove. `src/platform/locales/textCatalog.test.ts` needs the merged catalog. The key "Follow" may be unused now; I did not remove it.
- Run the formatter: several new lines are longer than 120 characters (`decisions.ts`, `DecisionRow.tsx`, its test, `sample/scenes/onePage.ts`, `Activity.tsx`).

---

# Closer: the old card on the Team pages and in the records

## What was there
- `board/Team.tsx` drew `LeadRecord` twice: under the list (who the Lead brought in) and on a member's page (the last decision that can be undone).
- `manage/TeamPage.tsx`, "What it decided lately", did not use the card but a table with the sentence, a Why column and "Undo" as a word. `manage/Delegation.tsx`, "Recent uses" (Settings), had the same table.
- Edits, Versions, Skills, Memory, Access and Health's records do not use the card and show no Lead decision with Undo. Nothing to convert there.

## What changed
- All four now draw `ToldDecision` from `shared/DecisionLine.tsx`, the piece the Lead window uses. No third component.
- `ToldDecision` without a `message` stands alone: it shows who decided and when (with the day, if not today), and names its task when the sentence does not. Without that, "Set aside" in a list would not say of what. New props: `fixed` (no actions), `mute` (no Reply, for the Settings window, which has no Lead to write to).
- Who made it, in a list: read from the sentence (`makerOf` in `shared/decisionWords.ts`), since the message is not at hand. "Linked KEY to …" is the Factory's, "Put … back" is the person's, the rest the Lead's.
- Before and after, which the tables showed inline, are behind the info icon.
- After Undo on the Team page the keyboard stays on the line; before, it went to the next row or the heading.
- "Set All To…", refresh, "Other…" and the model warnings are untouched.

## Tests
New: `manage/TeamPage.test.tsx` (task named once, who made it), `board/Team.test.tsx` (the quiet line with its icon). Changed: "takes back what the Lead decided". The Settings list has no test of its own.
Run of `manage/` (four files), `board/`, `task/`, `shared/`, `sample/`: 1527 of 1530 pass. The three that fail:
- `shared/hostWords.test.ts`, two: sentences of other coders that are not in the catalog yet.
- `board/Lead.test.tsx` "keeps a message that failed…": the lead coder saved that test while I ran, and it passes now.

Last run, after my final edit: all of `manage/` and `board/`, and `task/DecisionRow.test.tsx`: 36 files, 605 tests, all pass.

## Unverified
As above: no typecheck, lint, formatter, e2e or app. Not seen at 900 px or in either theme.

## Tester steps
Factory › Team, "What it decided lately": hover and Tab through a line, Undo, Reply. Then Settings, "Recent uses": the same without Reply. Then the board's Team page and a member's page.

## For others
- Lead coder: nothing draws `LeadRecord` any more. Only its definition in `shared/Message.tsx` and one test in `shared/Message.test.tsx` are left; please delete both, with styles only it used. I left it because `fix2-lead.md` does not exist yet, so you are still in that file. I also edited `shared/DecisionLine.tsx`, its CSS and `shared/decisionWords.ts`: re-read them.
- `board/Plan.tsx`, `Changed`: what the Lead changed on a planned task still has "Undo" as a word. It is another drawing, outside `manage/`, and I did not touch it.

## For the integrator
Once `LeadRecord` is deleted, the text "Decided by the Lead. Say so here if you want it otherwise." has no use and can go. No new text keys.

---

# Last closer: the plan, and every other "Undo" drawn as a word

## Converted
- `board/Plan.tsx`: what the Lead changed on a planned task, and "Also changed by the Lead", are the shared `ToldDecision` line. The green strip and the blue frame round the task are gone. In its task's row the line does not name the task (new prop `inRow`). Before and after are behind the info icon; they used to be open. A change taken back while the plan is open stays, struck, so the keyboard keeps its place; it is gone the next time the plan opens.
- `task/ChangesThread.tsx`: "Undo" and "Reopen" of a thread on the changes.
- `task/OverviewText.tsx`: "Undo" after the Lead reworded the overview.
- `task/LinksPage.tsx`: "Undo the Merge" on a card merged into this one.

All have a tooltip and keep their old accessible name, except the plan's, now "Undo: <what>".

## Kept as words, and why
- `setup/page/StartedStrip.tsx` "Undo the Start…" and `manage/Edits.tsx` "Undo These Edits…": page buttons that open a confirmation.
- `setup/Review.tsx` "Undo your changes to the limits": a section's link that puts several values back; an icon would not say which.
- `shared/WriteBox.tsx` "Undo Improve": in the message box, the lead coder's.
- Notices and dialogs, as agreed.

## The old card
The lead coder has deleted `LeadRecord` and its test; nothing in `src/features/factory` names it now. This replaces what "For others" says above. The text "Decided by the Lead. Say so here if you want it otherwise." has no use left in the factory and can be removed from the catalog.

## Known gap
On the board's Team page a decision that is taken back leaves the list, as before, so the keyboard loses its place there.

## Tests
New: `manage/Delegation.test.tsx` (four: the last five uses newest first with Undo as an icon, Reply only in the main window, nothing to press while read-only) and one in `board/Plan.test.tsx`.
Final run of `manage/`, `board/`, `task/`, `shared/` and `sample/`: 121 files, 1711 tests, 1709 pass. The two that fail are in `shared/hostWords.test.ts`: other coders' sentences that are not in the catalog yet.
Unverified, as above: typecheck, lint, formatter, e2e, the app, 900 px and both themes. No new text keys.

## Tester steps
Plan with a task the Lead changed: hover and Tab through the line, open the info icon, Undo; the line stays struck with the focus on it. Resolve a thread on the changes, then Undo with the icon. Reword the overview, then Undo. Links page of a task with a merged card: the icon undoes the merge.
