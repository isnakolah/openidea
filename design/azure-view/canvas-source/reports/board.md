# Designer `board`: Main, Delivery, Journey

Nothing here has been seen rendered. Checked by `check.mjs` (default, every `show` value, both themes, each ticket and tab of the
band, each stage, several times of the morning), by calling every handler of the three screens in Node (no errors), and by adding up
widths at 1428, 1102 and 1088 px of page.

| Screen | Height | Words before → after |
| --- | --- | --- |
| `Main` | 1064 (was 1100) | 457 → 458, the map's 112 and the live cards included |
| `Delivery` | 1110 (was 1000) | 606 → 371 |
| `Journey` | 860 (was 1200) | 530 → 340 |

No problems, 0 hex, 0 off-scale, light ok in all three. `Main` with `show: volume` holds 814 words: it is the stress case.

## Main

- The card is the live card: rows, sizes and marks of `Card.tsx` and `card.module.css`, its actions button moved to the 9 px the code has now.
  Colours became tokens. Azure's part is the chip and its menu (Open Delivery, Show in Azure, Copy Link, Pin to Band, Ask the Lead).
  The card's own menu also opens, with Show in Azure after Open Pull Request.
- The band: live tickets as buttons, worst first; healthy ones behind one count that opens a list with a filter. Then the state, the
  Lead's line, the pins, the stages, the five tabs. "Right now" is rows that link, not paragraphs. The map's legend is gone.
- Pins work: Pin to Band and Unpin from Band in the menus of this page, an x on the pin. Menus inside `Map` do not pin yet.
- `show: volume`: 14 live tickets, long titles, the list open.
- Time sits in the band's head, because the band is where Azure shows. At 10:37 the band and the chips follow; the cards stay as they
  are now, and the band says so.

## Delivery

- Order: state, stages with the picked one's facts and steps, report card | suspects, way back | prod, gates | quality, runs.
- The report card follows the picked stage: failures, latency, the slow query, dead letters, requests, cost, before and since.
- Run, YAML, commit, pull request and ticket are one click, top right. The aside "Where the work is" is gone: it repeated the page.
- Approve… and Reject… open the kit's confirm. Twelve events of the day are behind one line.
- Time: stages, gates, runs, suspects and events are as they were at that minute.

## Journey

- One table of steps with the last good trace under each bar and its time beside it. The row of hops is gone: the steps say the same.
- Under the head: the throwing line, Send Again from HTTP Client…, Replay on My Machine, Debug on My Machine…, Compare With….
  Every step and every log line has its own menu; copies are Copy Operation Id, Copy SQL, Copy Stack Trace, Copy Line.
- Time: a request happens once, so the page shows the newest one by then. At 10:37 that is the good one from 10:12; before 10:12, none.

## Ideas of my own

- **Way back** (Delivery): what can be undone and what cannot. Traffic and config can; the dropped index cannot.
- **If it went to prod now** (Delivery): what the ticket meets in prod. Its Issuer is set there; the migration would drop the index there too.
- **Play the Request** (Journey): the 1.92 s, slowly; bars and log lines appear as they happened. It can be dragged.
- **The thread** (Journey): one red line from where the empty Issuer was read to where it was trimmed, 1.66 s later.
- **Lands next** (Main): the cards that reach a failing nonprod next, whose release checks would fail for a fault that is not theirs.

## Against round 1 or the brief

- `Main` did not lose words: pins and Lands next took what the texts gave back.
- `Main`'s primary for ORD-812 is Restore Issuer…, not Hand to the Builder; that is the Lead's button, as on System.
- Round 1's approval text said the release ships the failure to prod. Prod has an Issuer, so the confirm now says what fails in nonprod, why, and that prod's is set.
- Two log times on `Journey` moved (13.762 → 13.821, 13.871 → 14.006): they were before the steps they report.
- The comparison on `Journey` is on when the page opens.

## Others must match

- `Pipeline`, `Incident`: prod keeps its Issuer; #51941 changed nothing in dev and prod (only `nonprod.json` changed).
- `Logs`, `Tools`, `Editor`: the log times above, if they show this request.
- `Map`: Pin to Band could take a function from its importer, as `ask` and `plan` do.

## For the kit

- The balloon says a whole sentence (`ran: { text, s, word }`), because not everything runs in Terminal.
- `live()` takes `copies` (instead of Copy Name) and `rows` (a menu of its own). `restoreKey` is the Issuer's row in the past.
- `.stage`, the strip of four stages, is the same on `Main` and `Delivery`.

## Facts I assumed

- Dev's latency was 180 ms before the release too, and replicas were 2 in nonprod and 1 in dev before it.
- r-8c1d4 runs on the migrated database, because the migration only adds a column and drops an index.
- The ten extra tickets of `volume` (ORD-761 to ORD-788) went out with 2026.12.19.1.

## Fix round, to `FACTS.md`

- Restore Issuer…, Restore to This Time… and Move Traffic… say "As you, Contributor until 12:40" in their confirm.
- PR 8837 is ORD-812's config change. All three screens said it was not this ticket's; they no longer do. Its merge at 10:31 is in `Delivery`'s events.
- #51941 also added IssuerName and turned CertificateRotation on: in `Main`'s What it changed; the flag is off in nonprod before 10:37 on `Main` and `Delivery`.
- Latency before the release is 250 ms (was 220). Dev's bff is `r-3b7e0`, its fe `r-4e1c9` on `Delivery`.
- The Issuer shows as `orders-ca-01` on `Journey` and on `Delivery`'s dev stage; "set" stays in the narrow columns.
- The ordersdb connection row left `Main`'s Config and secrets: the api reads no secret yet.
- `Main` passes `pin` to `Map`, called as `pin(event, thing)` like `ask`. It pins or unpins by name.
- `show="volume"` works from an importer and fits the 1064 px: the Done column scrolls, the list floats.
- Neither "1 failing, 5 to watch" nor prod's replica count shows on these three, so nothing changed for them.
- Heights are unchanged: 1064, 1110, 860.
