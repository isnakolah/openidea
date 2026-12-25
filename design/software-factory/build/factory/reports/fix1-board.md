# fix1-board

Unit tests only. **Last run: 35 files, 436 passed, 2 failed** (board, store, index, names, NeedsBadge, place, game, WebKit). The two:
1. `Board.test.tsx` "tells the number of comments and the status of a ticket apart in Chinese": needs my Chinese texts. Not seen passing.
2. `store.test.ts` "what nobody translated": a real fault in `src/platform/i18n.ts`, not my file. Patch under "Integrator".

Not run (not allowed): typecheck, lint, format, build, e2e, the app. The 900 px and theme reading was done from code and CSS; nobody has looked at a screen.

## The rows
| Row | State | What, where | Test |
|---|---|---|---|
| A Jira issue is named by its key | closed | `shared/names.ts`: key only. Never "CRT-733 #57"; a title loses its own key where the key stands beside it | `names.test.ts`, passes |
| G3(a) | closed | `index.ts`: host notices are translated, then named. `notificationStore.ts` needed no change. (b), without a window, is the host's | `index.test.ts`, passes |
| G4, page half | closed, no change needed | The page keeps its own warning. Until the host's half is in, both still show | `notify.test.ts`, passes |
| G5 | closed | `place/source.tsx`, `board/Team.tsx` | `place.test.ts` for source, passes. **Team has no test** |
| G6 | closed | New `board/answered.ts`, used by `board/menu.ts` and `NeedsBadge.tsx`: "CRT-733: Add It. The Lead has it." No Undo | `menu.test.ts`, `NeedsBadge.test.tsx`, pass |
| G7 | closed | `game/place.ts` `nameOfTask`, `titleOfTask`; four views. `game/store.ts:343` left: an agent reads it | `trial.test.tsx`, passes |
| A3 | closed | Set Aside in the menu of an own card | `menu.test.ts`, passes |
| T1 | code closed, waits for texts | The number counts comments (canvas `design/work-board/canvas-source/logic/board.js:133`): "3 comments in Jira", "1 comment in Jira" | English passes; Chinese after the merge |
| F8 | closed | Machine name before the project, also before the start (`board/Status.tsx`) | `Status.test.tsx`, passes |
| T2, my two | closed by the merge | `Back to {task}`, `Can't open {name}` are in `board.remove.json` | `textCatalog.test.ts` after the merge |
| Limit notice as the project opens | closed | `board/notify.ts`: starts that already wait are told once | `notify.test.ts`, passes |

Tests that failed at the start:
- `model.test` "finds a card by the key": **code wrong**, a number also found cards that only mention it. Fixed.
- `index.test`: **test wrong**, it expected raw text for a sentence the catalog now knows. Fixed.
- `store.test`: **code wrong**, in `i18n.ts`. Open.

## Found and fixed besides
Said twice:
- Title repeating its key: cards, Plan, Resume, Standup, Set Aside, Team, Inspecting, waits, NeedsBadge.
- Dock: the task before a question that starts with it. Waits: a result without a line.

Raw "#52" or untranslated host text: the Lead's plan line, facts and "not answering" text.

Cut off:
- Card links, card foot buttons and lane headings shrink with an ellipsis; the New Task row wraps.
- Status bar: machine and folder shrink, the last name stays.
- Resume: "Resumed at" never wrapped and pushed the table wider than the page. It wraps now.

Keyboard and screen readers:
- Comments and the issue link of a card are in its menu too; read-only boards have the links.
- A card is described by its name and state.
- After Take Back the focus goes to the next row, and after the last one to its card.

Themes: no hard-coded colour in the board's CSS.

## Design decisions
1. Two cards for one ticket have the same name; their titles tell them apart.
2. The answer notice comes from cards and the Needs badge, not from the Lead's dock, where the next question shows it.
3. No answer notice for "merge" and "open": they have their own result.
4. The notice leaves out the task when the answer names it: "Allow for CRT-733 Only. The Lead has it."
5. The machine name shrinks before the project or task name does.

## Integrator
1. **Merge texts**: `scratch/impl3/text2/board.{en,zh,rename,remove}.json`. `merge-text.mjs` as it stands reads `text/` and accepts only numbered names (`30.en.json`), so it will not see these.
2. **`src/platform/i18n.ts`, `templatesOf`**: a template without words (`{name}: {error}`, `{title}. {tip}`) matches any raw text, so Git's "fatal: bad object" gets a Chinese colon. After `if (parts.length < 2) continue;` add:
   `if (!/\p{L}/u.test(source.replace(/\{\w+\}/g, ""))) continue;`
   It should also fix `notificationStore.test.ts` "is said by the feature that knows its sentences". Checked only on a copy of the matching rule: neither text matches any more. Run `i18n.test.ts` after it.
3. `nameOf` and `taskTitle` keep an unused `_factory` parameter, because about 20 callers in others' files pass it. Lint may complain.
4. Typecheck, lint, format. Then `e2e/factory-board.spec.ts` and `e2e/statusNews.spec.ts`: the answer notice, "comments in Jira" and the crumbs are new there.

## Others' files, same fault, not touched
- `task/ActivityBox.tsx:203` builds `#${card.id} ${card.title}`: number instead of the key.
- Raw `card.title`, may repeat the key beside it: `place/workPlaces.ts:154`, `manage/Edits.tsx:153`, `manage/Skills.tsx:331`, `manage/Memory.tsx:104`, `setup/MissingRunner.tsx:184`, `setup/plan/PlanLead.tsx:67`. Use `titleBeside(card)`.
- `manage/LimitsTable.test.tsx`: 2 tests failed at 03:54 (row description; tooltips "Reviewer" and "You" out of the keyboard's reach). Not looked into.

## For testers
Islands Light and Dark, 900 px, Lead's window open:
1. Answer a question from a card's menu and from the Needs badge: one notice, with the key, without Undo.
2. A ticket titled "CRT-733: …": the key once on card, Plan, Set Aside, tooltip and notice.
3. Remote project: machine, then project in the status bar, before and after the start; make the window narrow.
4. Keyboard only: comments from a card's menu; Take Back twice, watch the focus.
5. Resume page: no sideways scrolling.
6. Chinese: number of comments and status of a followed ticket.
7. Open a project whose starts already wait: one limit notice.

## For the translation table
No new host sentence.

## For the docs
- `docs/en/guide/software-factory/board.mdx:23` and `docs/zh/…/board.mdx:20` say a second task of a ticket shows `CRT-733 #57`. Wrong now: always the key alone.
- Add: Set Aside for own cards, Show Comments in the card menu, the notice after an answer, the machine name in the status bar.

# Closers

This replaces what is said above about `i18n.ts`, `store.test.ts`, the missing Team test and `_factory`.

1. **`src/platform/i18n.ts` closed.** A template without a word outside its placeholders no longer matches raw text. New test in `i18n.test.ts`: fails before the fix, passes after; it also covers what must keep working (`tx` with such a template, "ruff is not installed", "Laravel Pint: PHP is not installed"). `i18n.test.ts`, `notificationStore.test.ts` and `store.test.ts` pass.
2. **G5 in `board/Team.tsx` closed.** New `board/Team.test.tsx` passes, and fails without `withNames`.
3. **Lookbehind in `shared/names.ts`: already gone** when the samples coder's report arrived; no lookbehind is left in `factory/` or `game/`. New boundary tests: start of text, after a bracket, after a letter, a digit or a hyphen. They found one more fault: "OLD-CRT-733 #52" lost its second name. Fixed. `names.test.ts` and `webkitCompatibility.test.ts` pass.
4. **Texts without Chinese in my files: all covered** by `board.en/zh.json` (cards, answer notice) and `board.rename.json` (the four game texts). Nothing to add.
5. **E5, second half, closed.** The view tabs in `board/WorkBar.tsx` have `data-tooltip-focus`: the keyboard's focus shows "Health: 3 suggestions". `aria-label` and the description are unchanged. New test in `WorkBar.test.tsx` passes, and fails without the attribute. The e2e case the row names is not written.
6. **`_factory`, part 1 done.** All callers in `board/`, `manage/`, `place/` and `shared/` pass the card alone (`setup/` had none). In `place/context.ts` `pageOfTask` lost its own `factory` parameter, which nothing used any more. Run of `board`, `place`, `shared`, `manage`: 1001 passed, 5 failed, all for texts that are not merged yet (4 of Health's `factory.health.*`, 1 Chinese comment count).
   Part 2 done too: the 4 calls in `task/{activate.ts,LinksPage.tsx,commit/moves.ts}` and the parameter in `shared/names.ts` are gone.
7. **One rule for "a title never repeats its own key"**: `withoutName` moved to the new `src/platform/titles.ts`, with its tests (`titles.test.ts`). `shared/names.ts` uses it and passes it on, so the factory's imports did not change.
   Jira feature: ticket card (heading, line, details), tab title, heading of the ticket tab, and the sessions listed in that tab. Test in `TicketCard.test.tsx` for the card and the tab title; the ticket tab's heading and session list have none.
8. **Titles of agent sessions**: the host's `CRT-733 {title}` is right (`prompts.rs` `session_title`), and nothing in the page makes "CRT-733 #52". The page doubled the key in these places, all fixed:
   - `sessions/workflowModel.ts` `workflowTitle`: "[CRT-733] 2/6 CRT-733 Refuse…". It knew "KEY:" and "[KEY]", not "KEY title".
   - `SessionRow.tsx`, `SessionCard.tsx`: the title beside its issue. A row that shows the stage instead of the issue keeps the key.
   - `sessionsModel.ts`: title of a ticket group. `SessionDetails.tsx`: the issue's title behind its key.
   Right as they are: tooltips, tabs, pickers and "Open {title}" show the title alone, so the key stands there once. The heading of a session's details keeps the key; the Ticket row below it is a link of its own.
   Tests: `workflowModel.test.ts`, `sessionsModel.test.ts`, `SessionRow.test.tsx`. `SessionCard` and `SessionDetails` have no test for it.
   Sessions made before this round keep their stored "#52 {title}".

With the rule switched off, 13 tests of these files fail; with it, all pass.

**Final run** (`factory`, `jira`, `agents`, i18n, layers, WebKit): 314 files, 4319 passed, 5 failed. All 5 wait for the text merge: 4 of Health (`factory.health.*`) and the Chinese comment count.

Still for the integrator: merge the texts; typecheck, lint, format; e2e. [removed]
