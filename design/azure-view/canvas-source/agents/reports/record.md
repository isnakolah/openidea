# Report of `record`

## The boards

| Board | Size | Holds | Tweak and flags |
| --- | --- | --- | --- |
| `FollowTrail` | 1440 × 960 | ORD-830, 400 steps in 16 rows: a stretch of one purpose is one row with its face and count; changes and stopped commands stand between them in full. Step 214 in the picture. Under it the 40 ticks and, beside them, all 400 steps as one band | `view`; `sel` 1 to 400, `open` (a stretch's first step, 0 for none), `mid`, `q`, `only`, `play` |
| `FollowThen` | 1440 × 900 | App Configuration as at 10:48 beside now (14:05); ordersdb and a request as copies; every one of the Lead's 15 steps; Replay turns them | `place`; `sel` 1 to 15, `two`, `again`, `play` |
| `FollowGap` | 1440 × 900 | The Lead's five sentences, the one without a source and what is known about it, the three things nobody looked at with one filled button, the ten that were | `moment`; `sel` (`none` or a step), `asked`, `found` |
| `FollowDay` | 1440 × 1060 | 26 Dec: 120 reads by hour and role, 3 changes and 3 stopped commands in full, the rest folded by task. 24 Dec is the heavy day, 25 Dec the empty one | `day`; `at_day`, `hour`, `open` |
| `FollowStates` | 1440 × 1200 | Ten states: opening, nobody works, the limit, no access, the place gone, the copy no longer kept, offline, no tool, a hole in the trail, nothing found | `did` |
| `FollowGapIdea` | 1440 × 900 | The same trouble read by the Lead and by a Reviewer it sent: what both saw, what only one saw, where they differ, the evidence of both under it | `sel`, `show`, `ls`, `rs`, `join`, `look` |

## The product's, and new

- The product's: the rail's width (264), rows, the 40 ticks, Previous and Next Step, the picture with its head, the diff, "Nobody is working right now", the Azure time control, the record's rows.
- New in the rail: a stretch as one row. A head per member, as today, would double a long list, so the face stands in the row. Inside an open stretch the ends, the failures and the steps beside the current one show; the rest is one row that says what it was ("12 edits, 4 builds").
- New in the foot: the band. 40 of 400 ticks say nothing about where he is.
- New on a page as it was: the columns Now and Since Then.
- New in the record: the bars by hour. A press on one narrows the day to that hour.

## Ideas beyond the plan

1. **Is it still so?** Each step of a trail says "changed" when the thing is different now, so an old answer does not mislead (`FollowThen`).
2. **What a missing source means**: Known, Not known, and what would show it, instead of only a mark (`FollowGap`).
3. **Nothing found is a finding**: no step names Redis, so nobody looked at it, with Let the Lead Look (`FollowStates`).
4. **A hole in the trail** is drawn as a hole, with the files that differ on both sides of it (`FollowStates`).
5. **The limit shows where the reads went**, so he can tell a hard question from an agent that repeats itself (`FollowStates`).
6. **The band marks what typing found** (`FollowTrail`).

## New facts

- ORD-830's trail: 400 steps on 23 and 24 Dec, 386 tests; a log level added in dev on 24 Dec at 09:14; two stopped commands (23 Dec 09:32, 24 Dec 10:25). 24 Dec: 318 reads.
- After 10:58, only if he sends the Lead to look: every error of the bff is the api's, Redis has no part in it, prod keeps its Issuer (steps 16 to 18, 10:59).
- `FollowGapIdea`: a Reviewer reads 9 times from 10:53 to 10:57. It is "what if", and is not in the 120 reads of 26 Dec.
- `FollowThen` at 14:05: the api's failures at 0.1% and the alerts quiet since 11:04; the ordersdb query and the GET give the shown answers when asked again.

## Where the design or the kit did not fit

- `DESIGN.md` 3 draws the trail beside a place at 320 and in the Follow tab at 264. At 264 a command is cut after about 25 characters; the tooltip has all of it.
- The trail counts a joined read as one step, the record counts each read. So 169 steps and 318 reads on 24 Dec are both right, and he may ask why.
- `FollowTrail` leaves out the row of faces at the top of the Follow tab. The stretches carry the faces.
- The bff's alert on `FollowAzure` shows the api's count (212). The bff fails 0.9% of 610 a minute, which is fewer. I show no count for the bff on `FollowGap`; `FollowThen` step 1 follows the anchor.

## Open

1. "Changed since" needs the thing read again. On opening the trail for free places, or only when he asks? The boards read Azure again and wait to be asked for a database and a request.
2. Who names a stretch? The boards take the purpose the agent gave its work; without one it would be the place and the count.
3. A second read costs a second agent. Is Have It Read Twice worth a button on each answer, or only on trouble in prod?

## Nobody has seen

No render. Most at risk: the band's 1 px steps, the flag over the first lit row of the two-column table, and the sentence rows of `FollowGap` if they wrap.
