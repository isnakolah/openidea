# Report: the places that already exist (`ide`)

Six boards. Each one is a place the product or the canvas has today, with only this round's parts added.
`FollowTask` and `FollowReview` are built from `PrTask` and `PrWindow`, the others from the style of `FollowAzure`.

## Boards

### FollowCard, 1440 × 800

The board at 11:01. ORD-812 waits: the card names the change, and its button opens the key, where the answer is given.
Under the lanes the same card is shown closer, in five states: in two places, two agents at once, a change that waits, a finding, at its limit.

- Tweak `moment`: Agents at work, A change waits (default), A finding. Flags: `pos` quiet/ask/offer, `off` (the news dismissed), `more` (600 more reads allowed).
- The product's: lanes, card, Follow in the card's top row, role face, checks ring, More, the news card in the status bar.
- New: the line that says where the agent is (icon, thing, what it does), a change that waits, a finding on a delivered task, the limit.

### FollowTask, 1440 × 1354

The task's page. What was read is one line in Activity and unfolds to its steps. A command that was stopped is one line, with what was used instead.
The Lead's sentences carry their sources. The change that waits stands over the message box, with the exact command.
Three cells below show the reads of the Lead, a Builder and the Tester, opened.

- Tweak `moment`: A change waits (11:01, default), The team works (11:52), Afterwards. Flags: `step` 0 to 2, `chg` ask/why/done/no, `tab` a/c/t/h, `evo` (`{"evr12":true}` unfolds the Lead's 13 steps), `float` more.
- The product's: header, Activity with its tabs and rows that unfold, details, message box, Agents window.
- New: Follow in the header, Show What the Agents Did beside Activity, Agents at work in the details, the change in the dock, "1 change waits" in the status bar.

### FollowReview, 1440 × 960

The review window at 12:01, round 3. "What they read for this" has one line per role and unfolds to places. The first proof opens to where it comes from: who asked, the request, the answer.
"Nobody looked at the logs of the bff" is an open point, with Let the Lead Look. A source in the Lead's message shows that file in the review.

- Flags: `read` lead/builder/tester or empty (builder is the default), `noPf` (the proof closed), `gap` (the Lead looks), `pic`, `file` (rep, hc, np and the others), `stage`, `float`.
- The product's or round 3's: everything else in the window.

### FollowLead, 1440 × 960

The Lead's window beside App Configuration. "Where is it empty?" is answered in one line and by lighting the cell.
If he did not ask where, nothing on the page is lit: the answer has Show Me. A source lights its thing too. A change asks under the key and in the window, as one question.

- Tweak `moment`: Where? (default), Sources, It points, A change. Flags: `sel` np/n8/n9/n10/prod, `chg` ask/why/done/no (with the moment A change).
- New: the lit cell, Show Me, sources, the change over the message box.

### FollowSettings, 1440 × 724

One new page, Agents › Follow: the quiet mark and when it goes, findings an hour, reads an hour, how long an answer is shared, how long the record is kept.
The stopped commands are on Agents › Permissions, and how a finding shows is a group on Notifications, because the product has both pages. The dialog opens any of the three; the other two stand beside it.

- Tweak `page`: Follow, Permissions, Notifications. Flags: `page` follow/perm/note, `noMark`, `off` (a list of rules unticked), `drop` (the popup type list open), `kind`, `clear` (Clear asks first).

### FollowWatchIdea, 1440 × 760

A watch left on a key, from the menu row Alert Me When… that the canvas has already. It says what to look for, until when, how often, and how many of the reads it takes.
A bell on the row and one line under Watched Here show it. It tells him once in the status bar, with the reason. It ends by itself when the task is delivered.

- Tweak `moment`: From the menu, Left on the key (default), Watching, It empties again, It ends by itself. Flags: `at` menu/form/watch/trip/end/none, `noWhy`, `off`.

## Ideas beyond the plan

- FollowReview: a gap is an open point of the review, so "nobody looked" is seen before Approve and not only in the record.
- FollowReview: a proof opens to the request it comes from, and can be sent again.
- FollowCard: the card's line is a place, not a sentence, so the board says where everybody is.
- FollowCard: a finding returns to the delivered card it belongs to.
- FollowWatchIdea: the watch ends with the task, and the Lead finds out why before it tells him.

## Where the design or the kit did not fit

- The kit's `.rf` (a role's face) is the file row in the review window. The boards from `PrTask` and `PrWindow` use the product's `.face` instead.
- The product has pages for command rules and notifications, so the settings are in three places and not on one page.
- No read of a Builder is on the record before 11:52. The review is therefore drawn at round 3, and before that a Builder on a card "writes".

## New facts, to confirm

- 10:44, 10:54 and 10:55: his questions to the Lead in FollowLead.
- FollowReview: the sample answer of the request, `orders-api` with 12 days left and no issuer. The 58 reads are 13, 31 and 14 added up.
- FollowWatchIdea, "It empties again" at 11:30: made up to show the state. It is not in the story, where the key stays.
- FollowSettings: the commands in the list, beyond the ones that were stopped that day.

## Open questions

- An unticked command asks each time. Should it run without asking instead?
- Should a gap hold back Approve, or only be shown as here?

Not seen rendered: checked by the source checks and by adding up widths and heights only.
