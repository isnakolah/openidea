# observe: Environments, Logs, Activity

Nothing here has been seen rendered. Checked by `check.mjs` in the default state, every `show` value and every tab, filter,
query and dialog; by calling every handler in Node with a stand-in event; and by adding up widths at 1428 and 1088 px.
Remaining checker problems are only links to `Compare`, not drawn when this was written.

| Screen | Height | Words before → after |
| --- | --- | --- |
| `Environments` | 824 (was 1240) | 737 → 335 |
| `Logs` (new) | 920 | 289 |
| `Activity` (new) | 984 | 246 |

0 hex, 0 off-scale in all three.

## Environments
- Three cards became one table read left to right: dev, gate, nonprod, gate, prod. Each app is a row with its build, revision and
  since when; the gate between two boxes says what waits and for whom.
- Data and platform are one line each when something is wrong in any environment; the rest fold ("3 healthy in all three").
- Each environment's last change is a button to the minute before it. Compare sits between each pair and in the head.
- Drift: file, value in the file, value live, who changed it, and both ways to close it.
- Gone: the live events (now `Activity`) and "Your day" (its parts are on System, `Upcoming`, `ServiceBus`, `Cost`).
- Idea: **Ready for prod?** Each waiting release is checked against what prod has now: nonprod healthy, keys, migration, access, image.
- Idea: **drift closes both ways**, and the Lead's note says when the file is the wrong one (the prod log cap).

## Logs
- Words or KQL (coloured, editable), Run and Cancel, chart or table, live lines with Pause, saved and recent queries, sources.
  Four sample queries work, each with its own result.
- Idea: **try the alert before making it**: set the limit, a line moves on the chart, and it says how often it would have fired.
- Idea: **New in the logs**: lines grouped by shape, only the kinds not seen in the day before, with count, first time and source.
- Idea: changes are marked on the chart; a mark opens the minute before.

## Activity
- Time and list: the strip has one lane per environment. Dragging it moves the whole view; the list then holds only what had
  happened by then and says how many came later. A time in the list opens the minute before.
- Suspects are System's section, same order, ticks, note and undo. The chosen change shows its diff at the side.
- Idea: **what it did**: the api's failures 10 minutes before and after the chosen change.
- Idea: **By Hand**: changes made without a pipeline, linked to the drift they caused.

## Against round 1 or the brief
- Environments has three equal fill columns, not one: the environments are equal.
- On Logs the filled button is Run, in the query row; the head has none.
- In "Ready for prod?" the bff comes before the failing api, because it is the one he can act on.
- An activity entry's undo has its own name (Restore…, Move Traffic…), as on System, not "Undo This Change…".
- `Activity` opens the thing it touched from the menu; a click on the row shows the diff beside it.

## Other screens must match
- Drift, new facts: api max replicas 4 in `infra/containerapps/api.tf`, 6 live in nonprod since 23 Dec by hand; the api's Key Vault role
  missing in nonprod since #51918 was refused; the prod log cap 5 GB in `infra/monitoring/main.tf`, 10 GB live since 12 Dec.
  Nonprod has 2 differences, prod 1 (`Editor`, `Compare`, `App`, `Access`).
- New names: fe build `2026.12.23.1`, `infra/monitoring/main.tf`, saved queries in `.openidea/queries`.
- Prod numbers are System's (2.4k/min, 0.02%, 240 ms). `App` had 1,500/min, 0.1%, 340 ms in round 1.

## For the kit
Used here and not in it: the KQL editor (a textarea over coloured code), the time lanes, the diff lines (`.dl`), the row divider.
The KQL editor relies on `value` working on a `<textarea>` in the canvas runtime, which no round 1 screen does: look at it first.

## Open questions
- Dev's bff: `Map` and System say `r-4e1c9` everywhere; `Delivery` and round 1 say `r-3b7e0` since 08:08. Drawn as `r-3b7e0`.
- `Config` has CertificateRotation turned on at 10:37 in nonprod for ORD-812. It is not in the list here, because it would be a fourth suspect.
- PR 8841 merged at 10:28 (`Delivery`), but the Lead's line on System says ORD-812 merged at 10:31. Here: 10:28.
- Alert price ("about $1.50 a month") is from memory, not looked up.

## Fix round: brought to `FACTS.md`

Heights now: `Environments` 796, `Logs` 920, `Activity` 1056. This part wins over what is above.

- `Environments`: nonprod is "1 failing, 5 to watch"; Storage joined the rows and Registry and Key Vault went quiet, since prod is all
  healthy. 143 keys, Postgres CPU 31% then 61%, 41 GB of 128, replicas 8 then 9 in prod, api p95 250 ms before 10:41. The bff's
  numbers are in the tooltip of an environment's numbers.
- "Ready for prod?": the api's keys are fine in prod, because PR 8837 changed only `appconfig/nonprod.json`. The api fails one check,
  nonprod itself; its migration is To watch. The Lead holds it until the cause is confirmed.
- The Key Vault role is Key Vault Secrets User and "Not yet", so it is listed last in the drift.
- `Logs`: the one-request query shows `Journey`'s five lines, 10:46:12.104 to 14.006.
- `Activity`: #51941 is one entry that opens to its three parts; a part shows its own lines of the diff. The dev role at 09:40 is
  new, and #51947 (running) replaced an invented #52011. PR 8837 belongs to ORD-812.
- Restore Issuer… and Move Traffic… say "As you, Contributor until 12:40". The Issuer's value shows: `orders-ca-01`.

Settled: dev's bff, the merge times, CertificateRotation and the alert price.
