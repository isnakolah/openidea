# 18 task-shell

Nothing was run: no type check, test, formatter, build, browser or app. By script only: every import of my files exists on disk and is used, CSS classes exist, text keys are in the catalog or in a fragment.

## Files (under )
`src/features/factory/task/`
- New: `pageOf.ts`, `pageOf.test.ts`, `TicketCard.tsx`, `TicketCard.module.css`, `TicketCard.test.tsx`, and two the brief does not name: `TicketKey.tsx`, `TicketKey.module.css`.
- Changed: `TaskPage.tsx`, `TaskHeader.{tsx,module.css}`, `Overview.{tsx,module.css}`, `TicketPage.{tsx,module.css,test.tsx}`, `TicketPullRequests.tsx`, `Trouble.{tsx,module.css}`, `task.module.css`, `ticket.ts`, `jira.{ts,test.ts}`, `ticketModel.{ts,test.ts}`, `places.{ts,test.ts}`, `open.{ts,test.ts}`, `menu.ts`, `activate.{ts,test.ts}`, `banner.{tsx,test.tsx}`, `pages.test.tsx`.
- Deleted: `JiraText.{tsx,module.css,test.tsx}` (`DocText` in `TicketCard` replaces it).
- Unchanged, nothing needed: `taskViews.ts`, `taskViews.test.ts`.

`src/features/factory/shared/StatusChip.{tsx,module.css,test.tsx}`, `e2e/factory-task.spec.ts`, `e2e/factory-ticket.spec.ts`: changed.
Text: `text/18.{en,zh,rename,remove}.json` (12 new, 2 renamed, 24 removed). `Moved {key} to {status}.` is also in 16 `{name} is handed to the team.` in 30 and `Open on the Pull Request` in 22, with the same words.

## How it works now
- `OnePage` in `TaskPage.tsx` draws a task and a ticket alone. Handing over changes its words, not the page.
- `factory.ticket.open` goes to the team's task, else to the card, else to the ticket's own tab. That tab gives way to the card's tab once there is one, but only while it is in front.
- `useDossier` in `jira.ts` is shared: a ticket is read once for all parts of the page.
- Gone from `ticketModel.ts` and `jira.ts`, since only tests or nothing used them: `recordOf`, `mentionOf`, `forTheTeam`, `waitingComments`, `useTicket`.

## Differs from the brief or from a request
- **"The team works on it"** (31's request) is not a banner any more: the ticket's page is the task's page. 19's overview and 20's Details say it where it still applies.
- **"What it touches" and "Pages"**: for a ticket alone they are only in Details, as 20 asked. The card keeps "Ask the Lead" there while nothing was found, because Details shows nothing then. On a task's page Details does not have them, so the card does.
- A file in the ticket's text opens in Jira: the IDE has no viewer for it.
- While the merge question waits, the strip has no "Open the Merge"; the question's row has it.

## For the integrator
- First: the generated bindings, then 15's `ticketHistory` in both clients (see 20). Without it `TicketPage.test.tsx` fails, since it draws the real Details.
- Run `oxfmt`: about 17 lines are longer than 120.
- Expected test changes, all on purpose:
  - "Properties" is "Details"; its rows are tested in 20's `Details.test.tsx`, so `pages.test.tsx` stubs Details, Activity and Chat.
  - Counts say "5 of 6 pass, 1 failed"; region "Checks" is "Acceptance criteria" or "What works now".
  - What keeps a task (silent, merge) is in the strip over the page, not in the activity.
  - The key in the header opens Jira. "Read"/"Less" are "Read the Whole Ticket"/"Fold the Ticket".
  - Stop Following keeps the page open.
  - A linked ticket has no `data-ticket` page; the `TicketLinked` tests look at task 52.
  - "Try It Yourself" is in More, not in the activity.
- Dropped from my specs: overlap in comment headers at 760 and 640 px, and answering at the comment itself. The first belongs to 22; the second is now the question's row (21).
- `e2e/factory.spec.ts:86`: "4 of 6, 1 failed" is "4 of 6 pass, 1 failed" (19 says so too).
- Expected first failures: e2e tests of `TaskTicket`, `TaskLight`, `TaskNarrow`, `TaskNarrowDetails`, `TicketNew`, `TicketFollowed` until 42 lands.
- The rename of "{key} already has the status {status}" gives the Chinese text no full stop; add "。" by hand if wanted.

## For other packages
- **31**: `place/TaskTools.tsx` has no importer in `src/` any more, as far as a search shows.
- **22**: a thread in `TicketPullRequests` now says "Open on the Pull Request", as your rows do. `ReviewPage.tsx:161` and `board/menu.ts:218` still say "Open in Azure DevOps"; neither is mine.
- **23**: the `ActivityBox` wrapper beside `Chat` is only for old callers; `Overview.tsx` uses `Chat`.
- **42**: `TaskNarrow` and `TaskNarrowDetails` need the Lead's window open at 900 px; `TaskNarrowDetails` opens Details with the header button. `TaskTicket` and `TaskLight` press "Read the Whole Ticket". `TicketNew` needs a ticket "To Do" that is the person's own. In `sample/ticket.ts`, `unfold` looks for folded comments; comments are not folded now, so it waits two seconds for nothing.

## Host sentences
None new.

## Not checked
Every test and type; both themes; 1440, 1100 and 900 px; the container steps 760/640/540/440 (400 is my addition: the chip shows only its sign); motion; focus in WebKit; long Chinese texts in the header.

# Follow-ups

Nothing was run for these either.

1. **Undo of a hand-over: done.** The notice of `handOver` in `task/ticket.ts` has Undo, which sends `takeFromTeam` through `act` and then opens the Work board, as `hand()` in the canvas does.
   - A refusal is the usual notice of `act`, with 22's sentence and the ticket's key: "The team has begun CRT-820. Use Set Aside to stop it." The person stays where they are.
   - Undo is left out when the board, read again after the hand-over, shows that somebody has the task or that it left Planned. That covers the person's own work with ready checks, and still offers Undo for it when no Builder was free.
   - The notice names the card as it was before, as 30's does.
   - Tests in `TicketPage.test.tsx`: the round trip, the refusal, and two cases without Undo. In `e2e/factory-ticket.spec.ts`: the round trip.
2. **Each fact once.**
   - "No longer yours in Jira": the canvas says where a ticket stands in the overview line and has nothing above it. `GoneStrip` is gone. Open in Jira is in the header and in More. `TicketPage.test.tsx` checks that the page says it once. This leaves the brief's strip list on purpose.
   - The hold sentence: the canvas says it together with its buttons, once (`logic/talk.js:103`), and the brief puts that into the strip. So the strip keeps it and 19's overview line drops it: next section. 19 has done it.
3. **Fold icon.** The canvas draws `collapse` when the ticket is open. `TicketCard.tsx` asks for `icon="collapse"` now, which 15 has added. The existing `collapse-all` is another drawing.

## For packages 19 and 15
Done on disk: the hold line (19, by `troubleOf`), the `collapse` icon and `takeFromTeam` in the samples (15).

## For the integrator (follow-ups)
- `takeFromTeam` needs the regenerated bindings.
- 02 also needs one line in `engine/scenarios.rs`; it is at the end of 02's report.

# Second follow-ups

Nothing was run for these: no type check, test, formatter or browser.

1. **Undo of a hand-over ends on the Work board.** `task/ticket.ts` runs `factory.board.open` with `{ task }` once the factory took it back. A refusal leaves the person where they are. Changed tests: `TicketPage.test.tsx` (Undo, and the refusal) and `e2e/factory-ticket.spec.ts`.
   - The keyboard is then on the ticket's card: 30 made `factory.board.open` take `{ task }`. The e2e test checks it.
2. **One name, "Set Aside".** The canvas has both: "Set It Aside" in the task's menu (`logic/task.js:18`), "Set Aside" on the board (`logic/board.js:37`). The board, the engine's sentence and their tests say "Set Aside", so `task/menu.ts` and `e2e/factory-task.spec.ts` do now too. The board needs no change. The text is in both catalogs already.
   - The key "Set It Aside" stays: the engine still offers an answer of that name.
3. **`registerTaskPlaceItems()`** was already called in `task/activate.ts`. New test in `activate.test.ts`: a task's place has its items, and `factory.starts.follow` and `factory.starts.now` exist, while the task pages are on, and are gone afterwards.

## For package 02 (a decision, not a fault)
`engine/decide.rs:427, 443, 584` name an answer "Set It Aside". If one name should hold there too, it becomes "Set Aside" in the three places, and the key "Set It Aside" can go from the catalogs.
