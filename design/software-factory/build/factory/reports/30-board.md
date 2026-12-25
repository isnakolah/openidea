# 30 board

Nothing was run: no type check, tests, formatter, lint or browser. `Board.tsx` does not compile until 32's `setup/page/SetupPage.tsx` is on disk.

## Files
- `src/features/factory/board/`: `Board.tsx, Card.tsx, Lane.tsx, Tools.tsx, Sync.tsx, menu.ts, model.ts, waits.ts, updates.ts, Notes.tsx, SetAside.tsx, Quit.tsx, Resume.tsx, Update.tsx, Inspecting.tsx`, `board|card|quit|resume.module.css`
- `src/features/factory/shared/`: `NeedsBadge.tsx`, `NeedsBadge.module.css`
- Tests: `Board.test.tsx, menu.test.ts, model.test.ts, waits.test.ts, NeedsBadge.test.tsx`, `e2e/factory-board.spec.ts`
- Text: `30.en.json`, `30.zh.json`, `30.rename.json`, `30.remove.json`
- In my list, nothing to change: `Restart.tsx, TurnedOff.tsx, TurnedOff.test.tsx, kept.ts, leaving.ts, leaving.test.ts, NeedsYou.tsx, NeedsYou.module.css, WhenQuitting.tsx, quitChoice.ts`

## Not done, or not as the brief says
- Every checklist line has code. None of it was seen on a screen.
- "Links…" keeps today's name "Links to Other Tasks…".
- A question holds nothing up when its id starts with `commit-` and `blocks` is empty (`holdsNothing` in `model.ts`). Its card looks and counts like any other that needs the person, but keeps its place in the column, as in the picture. In the card's popover "Not blocking" stands where the others say "waits 2 min".
- Hand to Team on the board (card and menu) stays on the board and says "CRT-820 is handed to the team." The ticket page still uses `factory.ticket.handOver`, which opens the task.
- A branch of yours that also has a pull request shows no separate pull request mark: `OwnWork` does not say its state.
- "Read. Nothing new." comes when the next reading has ended, at most 60 s later. If none ends by then, nothing is said.

## Expectations changed on purpose
- `Board.test.tsx`: the comments mark is a button named "2 in Jira"; the second key chip is gone. `SetupPage` and `StartedStrip` are mocked there.
- `menu.test.ts`: Hand to Team acts on the board; "Open CRT-733" and "Open in Jira" are one entry, "Open CRT-733 in Jira"; notices end with a full stop.
- `e2e/factory-board.spec.ts`: Factory stays in the row, so the test of More Pages uses Browser.

## For the integrator
- Regenerate the bindings first: `TaskCard.own` and the role `"committer"` are used.
- The e2e spec needs the scenes `FactoryBoard`, `CommitAsk`, `MotionBoard` and `MotionHand`.
- `30.remove.json` takes out the two sentences of the old "factory is running" note. If 32 uses them again, its fragment keeps them.
- `store.ts` `started` is no longer read by the board. `setup.test.tsx` still checks it.

## For other packages
- 32: `Board.tsx` imports `{ SetupPage, StartedStrip }` from `../setup/page/SetupPage`. Export `StartedStrip` from that file too. `Inspecting.tsx` says "Choose Make {project} a Factory and review the plan."; keep the action's name in line, in Chinese too ("将 {project} 变成工厂").
- 24: nothing open. `styles.long` and `styles.short` of `work.module.css` are used.
- 31: `Wait.ref` is now the plain name ("CRT-733"), and a commit question has `blocking: false`. `question` and `why` keep `#52`; draw them with `LinkedText` or `withNames`. For a commit question the tooltip of "Not blocking" (`Dock.tsx`) is "It is left out until you answer. The work goes on" on the canvas; the key is in `30.*.json`, `holdsNothing` in `board/model.ts`.
- 42: `CommitAsk` needs a decision with an id `commit-…`, `blocks: []` and the options "Leave It Out", "Include It", "Move to Its Own Task". CRT-733 must be in Testing with an `order` after #44, and not in the state `needsYou`, or it goes to the top. In `MotionHand`, CRT-820 must be a mirror of kind `assigned`.
- 18: `task/menu.ts` line 119 still says "Ask the Lead About #52"; use `nameOf(card)` and the key "Ask the Lead About {m}".
- 18: `e2e/factory-task.spec.ts` line 262 expects "#52 is set aside"; the notice is now "CRT-733 is set aside."

## Host sentences
None new.

## Not checked
Types, tests, formatting, lint, knip, the text catalog test. On screen: both themes, 1440/1100/900 px, focus ring, motion of the cards, the counters as numbers. `merge-text.mjs` ran without `--write` and reported no problem.

## Added later (nothing was run)
- One way to name a card: `cardName` is deleted; `Card.tsx, waits.ts, menu.ts, Board.tsx, model.ts, SetAside.tsx, Inspecting.tsx` use `nameOf` from `shared/names.ts`. Your own conversation without a branch and a ticket is "#72", never "Conversation". `model.test.ts` expects that.
- The notice after Hand to Team uses the same name for your own work, too: "card-deposits is handed to the team."
- `shared/NeedsBadge.tsx`: the question also shows its impact (a list), its proof (tags) and "Show What It Changes", between what the Lead suggests and the answers, as 21 asked. A card and "More" in the activity open the same component, so they look the same. Opening a proof or the change closes the question. `./Message` brings no import cycle (followed by script from `Message.tsx`; dynamic imports not followed).
  - There is no picture of this: the canvas popover (`src/shell.mjs:212`) has only the question, why and the answers. Text sizes and greys follow it; the tags get their own background, because the page's one is hardly seen on a light popup.
  - Tests: two in `NeedsBadge.test.tsx`, one in `e2e/factory-board.spec.ts` in both themes at 300 px. The look is not checked on a screen.
- `menu.ts`: a review's card says "Open on the Pull Request" (key of 22) in place of "Open in Azure DevOps"; test changed too. `task/ReviewPage.tsx:161` (not mine) still has the old name for the same action, so its key stays.
- `menu.ts`: "… is handed to the team." has Undo through 18's `takingBack` (none once somebody has the task or it left Planned); after it the keyboard is on that card. Tests in `menu.test.ts`, `Board.test.tsx` and the e2e spec, which needs 15 to add `takeFromTeam` to `sample/client.ts` (code at the end of 18's report).
- `Lane.tsx`, `Card.tsx`: optional `marks` / `mark` (33's `CardMark`) for the setup's board; without it a card is as before. The card itself never shows a number below 1 ("New" stands there, key `factory.new` of the setup packages) or a time of 0. Tests in `Board.test.tsx`.
- `shared/NeedsBadge.tsx`: "Show What It Changes" calls 34's `factory.changes.proposal` with the question's id, so the page opens on that proposed change and not on the newest result. Test changed.
- `activate.ts` (32's file, changed on the coordinator's word), `menu.ts`: `factory.board.open` takes `{ task }` and puts the keyboard on that card once it is drawn, or on Done's head when Done hides it; without it the focus is left alone. Four tests in `Board.test.tsx`.
  - For 18 or the integrator: `e2e/factory-ticket.spec.ts`, test "Undo of Hand to Team is on the board, …", before `done()`: `await expect(card.locator("> button")).toBeFocused();`
