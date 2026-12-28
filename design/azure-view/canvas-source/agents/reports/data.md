# Report: database and API requests

## Boards

| Board | Size | Holds | Tweak, flags |
| --- | --- | --- | --- |
| `FollowDatabase` | 1440 × 900 | Step 11: the Lead's query on ordersdb in nonprod, its statement and its 41 rows lit, two columns masked | `position`; `pos` `quiet` `follow` `after`, `held`, `away`, `again` |
| `FollowSchema` | 1440 × 900 | A statement that asks on the 3 rows it will touch, with what each becomes; a Builder and the Tester on one table; a Builder followed through its columns | `show`; `chg` `ask` `reason` `no` `done` `old` `prod` `none`, `pos` `quiet` `follow`, `held` |
| `FollowRequest` | 1440 × 900 | Steps 12 and 13: nonprod's 500 beside dev's 200, the field the Lead names lit; a GET that asks in prod | `position`; `pos` `quiet` `follow` `after` `prod`, `sel` 12 or 13, `part` `request` or `field`, `held`, `away` |
| `FollowRequests` | 1440 × 900 | Everything the agents sent on 26 Dec, by agent and task, the stopped `curl` where it happened, Save as Flow per group | `who`, `shut`, `sel`, `saved` |
| `FollowDataIdea` | 1440 × 900 | A question pinned to row 8807: the answer comes to it, and at 14:00 it says it is no longer true | `answer`; `st` `ask` `true` `old` `new`, `open` |

Checked with the checkers in the default state and in the states above, and by adding widths and heights. Nobody has seen a render.

## The product's, and new

- **The product's**: the Database and Endpoints windows at the right, the console with its bar, result bar and grid, the endpoint rows with their flow state, the request tab with Response, Data, SQL and Log, the rows of Claude's Requests, "Not run, Sent from Endpoints", Save as Flow. The answers table with Send to All is the one of `Tools`.
- **New, from the kit**: the quiet mark, the lit rows and field, the change that asks, the trail.
- **New here**: the Lead's query has a tab of its own beside his, so his console never changes. Claude's Requests becomes Agents' Requests: grouped by agent and task, with whose requests to show, and Save as Flow on each group, because one flow of four agents' requests makes no sense. The pinned question.

## Ideas of mine

- **Run Again** in the look back (`FollowDatabase`, `again`): the Lead's query runs now, and the row that is gone since 10:49 is struck through.
- **Becomes**: the rows a statement touches show their new value in a column before he says yes (`FollowSchema`).
- **Your Questions** under the tree: every pinned question with whether its answer still holds (`FollowDataIdea`).

## Where the kit or the design did not fit

- **Writing to ordersdb.** The facts give him read-only in nonprod ("A data fix ships as a migration"). So the change that asks is on the local container, and in nonprod the same statement leads to Let the Lead Write It.
- **A copy of the rows.** `DESIGN.md` 8 keeps the answer of a read only when the Lead cites it; step 11 is not cited. The look back still shows a copy from 10:49, as `DESIGN.md` 2 and `PLAN.md` (`FollowThen`) want. One of the two must give.
- **The trail beside an IDE window** has less height than on the Azure pages (the title bar takes 40), so its steps scroll.
- **`code()` has no language for an address.** The colours of a request line are set by hand on `FollowRequest`.
- **Stopped scripts.** The day's facts have one stopped request command, so the list shows one; `FollowTerminalWork` has the script.

## Facts added

- ordersdb in nonprod: ids 8802 to 8842 expire within 30 days; 8812 is renewed at 12:20. The local ordersdb has 24 certificates, 3 without a rotation date; asked 11:34, run 11:35.
- The job in `CertificateExpiryJob.cs:27` runs at 14:00 and sets the rotation dates.
- Requests by 14:05: 11 sent, 2 failed, 1 command not run. The Tester sends 2 at 11:39; a Builder on ORD-821 sends 5 at 11:52, two of them POSTs to the local API.
- The GET in prod at 10:51 is a state to look at, not part of the story: the trail has no such step.

## Open questions

1. Are rows masked in the copy that is kept, or only when shown? The boards say before they are kept.
2. May an agent send a POST to the local API without a yes? The boards say yes, as `DESIGN.md` 5.
3. A pinned answer reads its row again when the table is opened, once a minute at most. Does that count against the budget of the task?
