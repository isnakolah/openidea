# Report of the flows group

## Boards

| Board | Size | Holds | Flags and tweaks |
| --- | --- | --- | --- |
| `FollowAcross` | 1440 × 1896 | 8 frames: Logs, a file, App Configuration, ordersdb, a request; then a Builder's command and a Tester's page with the same line; then the 15 steps | none |
| `FollowOffer` | 1440 × 1616 | 7 frames: arrives, waits behind an error, three as one, put right first, dismissed, found in Notifications, Show Me | `off`, `find` |
| `FollowAsk` | 1440 × 1700 | 6 frames: on the key and in the dock (one state: answer either), his terminal, the result, Not Now with a reason, the reason used later | tweak `answer`; `chg` ask, done, no; `told` |
| `FollowAskMany` | 1440 × 900 | one window: six changes, prod first, one out of date; the count, the queue over the Lead's message box | tweaks `change`, `role`; `sel` 1 to 6, `pim`, `gone` |
| `FollowSidePath` | 1440 × 1236 | 3 frames: `az`, `psql`, a script halfway. Left: tried, told, read instead. Right: the place that answered | none |
| `FollowBusy` | 1440 × 980 | one window at rest while 4 agents make 1,726 reads. What he may open: who works, findings, changes | tweak `opens`; `open` who, find, chg |
| `FollowSplitIdea` | 1440 × 900 | his editor, the followed place beside it: line only, small, half | tweaks `place`, `room`; `sel` 6, 8, 11, `room`, `flip` |

## The product's and new

- The product's, unchanged: news card and its pages, Notifications, step line, steps, frame, confirm, terminal tab, the Lead's window, Azure pages.
- `FollowAcross` redraws the places of `FollowDatabase`, `FollowRequest`, `FollowTerminal` and `FollowBrowser` at 676 wide with their own data; it is a copy, so a later change there has to be made here too.
- New: the queue of changes over the message box (the dock shows one question today), the list of who works behind "4 agents work", the followed place at the side.

## Ideas beyond the plan

1. An offer that was put right before he looked says so, and leaves after 8 s (`FollowOffer` 4).
2. The reason of a Not Now is a condition the Lead comes back to: "after the fix is in" (`FollowAsk` 6).
3. The queue says when his role ends and how many changes need it (`FollowAskMany`).
4. A stopped script can be saved as a flow, so nobody needs `curl` for it again (`FollowSidePath` 3).

## Facts added

- `FollowSidePath` 3: 26 Dec 14:20, a Builder on ORD-821, `scripts/smoke.sh`, 6 GETs, the first one sent (the same stop as on `FollowTerminalWork`). A fourth stop that day, after the count of 14:05.
- `FollowAsk` 6: 13:44, the Lead comes back to the 2 dead letters.
- `FollowAskMany` and `FollowBusy` are another day, 29 Dec 10:00 to 11:00, because 26 Dec has only 3 changes. Made up for them: api `r-c41e7` (2026.12.28.2), ORD-824, ORD-826, PR 8871, `Import:MaxRows` set to 8000 at 10:31, a role until 12:30, the ACR task `purge-untagged`, and the 10 findings.

## Where the kit or the design did not fit

- The news card's edge has a colour per level; a finding has none. The Lead's colour is used.
- "3 findings, Show" needs somewhere to go. The boards take Notifications.
- `DESIGN.md` 4 never offers an end. Idea 1 is an offer closing itself, not a new one, but it comes close.
- The step line at 676 leaves about 200 for its words, so the second part is often cut; the tooltip has it.
- A reason for Not Now needs its own button. It is the filled one while the field is open.

## Open questions

1. Once he has activated his prod role for one change, may the next prod change use it? The boards say yes: the role is his, and each change still asks.
2. May Follow on "Who works" start with a Builder? The boards say yes; writing still goes to the Lead.

## Nobody has seen

No render. Most at risk: heights of the frames in `FollowAsk` 1 and `FollowAcross` 3 and 4 (counted, under 10 px to spare), and the word Notifications in the 58 px stripe.
