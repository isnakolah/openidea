# 33 setup-plan

Nothing was built, type-checked, tested, linted or formatted. It was only read against the code on disk.

## Files (all new)
`src/features/factory/setup/plan/`: `PlanBoard.tsx`, `foundCard.ts`, `foundCard.test.ts`, `CardPopover.tsx`, `FactPopover.tsx`, `PlanLead.tsx`, `planMenus.ts`, `plan.module.css`, `plan.test.tsx`, and two that the brief does not name: `PlanPopover.tsx` (the popover both kinds share) and `corrections.ts` (each change with its notice and Undo). `e2e/factory-setup-plan.spec.ts`. Texts `33.{en,zh,rename,remove}.json`; rename and remove are empty.

## Needed from 30: `marks` on `Lane` and `Card`
`PlanBoard` already passes `marks` to `Lane` in a spread, so it should type-check before and after. **Until this is in, these checklist lines do not show:** the tags First to Seventh, the tooltip "3 checks are drafted" (it says "3 checks"), the names "New", "#58" and "Conversation" (a card shows its internal number, e.g. "#-3"), and the branch icon. Finished cards show "1 Jan 1970". Review opens the popover instead of the pull request.

- `board/Lane.tsx`: `LaneProps` gains `marks?: ReadonlyMap<number, CardMark>` (type from `../setup/plan/foundCard`); pass `mark={props.marks?.get(card.id)}` to `Card`.
- `board/Card.tsx`: `CardProps` gains `mark?: CardMark`.
  - `Refs`: `mark?.name ?? name`. With `mark.branch`, draw `<Icon name="branch" size={12} />` with that tooltip.
  - `CardTag`: with `mark?.tag`, show it in place of the card's own tag.
  - `CheckRing`: `mark?.checks` replaces its tooltip.
  - Hand to Team: also require `!mark?.kept`. Review: also require `!mark?.kept`, and call `mark?.onReview ?? (() => onOpen(card))`.
  - Line with `styles.when`: `{done && card.sinceMs > 0 && …}`.

## For 22: one host sentence
`shared/hostSentences.ts` needs `{title} is finished already` in `SENTENCES`, beside `{title} is not in the plan`, which is there now. 06 says it when a finished card is handed over or put first, and when Leave It Alone is undone on one. The words are in `33.*.json`. Without it the notice stays English in other languages.

## For 32
- `SetupPage` draws both popovers, so `PlanBoard` draws none. It opens Done and scrolls when `useSetup.open.card` is a card there.
- `FactPopover` returns null for `finish` and `limits`, which are menus of the page.
- An existing project can't start without a team card. `SetupHead` hides Start then and says "Hand a card to the team to start." The addendum asks for a **disabled** Start with the reason as its tooltip and a visible line. The line is there; the disabled button is not. Exact condition: phase `ready` or `question`, and `!teamCards(setup).length`. Reason: "Tell the Lead what should come first." in `question`, else "Hand a card to the team to start."
- `corrections.ts` clears `useSetup.error` after saying it in a notice, so the head does not repeat it.

## For 42/43
- The e2e spec needs `SetupReading`, `SetupReady`, `SetupCard`, `SetupTool`, `SetupFailing`, `SetupNothing` with the canvas's titles (`SU_CARDS`, `SU_FIX`). `sample/scenes/setupPage.ts` is not on disk yet.
- The sample has to carry out `whose`, `first`, `order` (with `undoFirst` and `toTeam`), `accept`, `notPart`, `answerQuestion` and `correct` with `apart:` and `own:merge:`. `SetupCard`, `SetupTool` and `SetupFailing` start with `useSetup.open` set.
- One Lead line of `SetupReady` names CRT-733. In `SetupCard` the last row of Card deposits is removable.

## Different from the checklist
- Do First is greyed out on the card that is first already.
- After Hand to Team the focus goes to the card, as the brief says. The canvas moves it to Start.
- The Lead takes words only before the start, because `setupAsk` takes only text. A message with files stays in the box and a notice says why.
- After Install a notice offers Try Again; nothing tells the page when the terminal is done.
- A ticket nobody has is drawn as work of the person's own with the line "To Do, nobody has it", so it can be handed over.

## Undo of Do First
- Every change of a card, and every × in a popover, has a notice with Undo.
- Undo of Do First is one edit of 06: `order` with `undoFirst`. It is all or nothing, and "put first by the person" is again what it was.
- Undo of Leave It Alone is one `order` with `toTeam`, all or nothing: the card is the team's again at its old place.
- After another change in between, Undo is applied: the card goes back behind the cards that stood ahead of it and are still the team's; what was moved or handed over since keeps its place.
- A refusal shows as a notice: 06's "{title} is not in the plan", or "{title} is not on the board any more." with the name of the card that is gone.
- Tests in `plan.test.tsx`, "the order of the plan" (not run, with a mock host): exact order after Undo in one edit, refusals that change nothing, a card that is gone, a plan with one card, Do First undone on a card left alone since, other changes in between, changes still on their way, Undo of Leave It Alone.
- Integrator: `src/bindings.ts` must be generated again for `order`.

## Text
"Hand a card to the team to start.", "Tickets" and "Follows" are also in 32's fragment, with the same Chinese. 33 also translates 06's host sentences "{title} is not in the plan" and "{title} is finished already". No new host sentences of its own.

## Not checked
- Types, tests, lint, knip, formatting, text catalog tests, the e2e spec.
- On screen: both themes, 1440/1100/900 px, focus ring, motion, the popover's place beside a card.
- That `azureDevOps.pullRequest.open` answers false for a pull request of another repository; the browser fallback depends on it.
