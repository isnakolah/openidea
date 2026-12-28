# res2: Postgres, Service Bus, App Configuration and Key Vault

Nobody has seen these rendered. Checked with `check.mjs` in every `show` state, in each environment, at seven times of the morning and in
each selection, fold and filter; every handler was called in Node in the main states (no errors). Widths and heights are sums, at 1428 and
1088 px of page. No problems, 0 hex, 0 off-scale, `light ok`.

| Screen | Height | Words before → after |
| --- | --- | --- |
| `Config` | 1120 (was 1300) | 640 → 403 |
| `Postgres` | 990 (was 1280) | 699 → 333 |
| `ServiceBus` | 860 (was 1240) | 539 → 287 |

`Config` is 53 words over the kit's 350 for a resource: 14 keys, 4 flags and the vault are on one page.

All three follow `res1`'s skeleton: breadcrumb, `.here`, "`<name>` in nonprod is `<state>`", the thing, charts that set the time, settings and access.
All were rewritten, not edited: list at the left, the selected thing at the right. The kebab beside the breadcrumb is the resource's own menu.

## Config

- 143 real, filterable keys. Differences (14) by default; All groups them by prefix. Wrong keys first, then today's changes.
- Rows are buttons now, with Find Usages, Ask and the kebab. An environment's heading picks it and has its menu.
- A key's history starts with what comes **next**: the next run empties the Issuer again. Then the diff of PR 8837 and the lines that read it.
- `store: dev has no keys` (a tweak) draws the empty store: "no keys" in the heading, dashes in the cells, not counted as different.
- Key Vault: 24 names, the dated ones first. A name opens its versions. No values anywhere; secrets have no Copy Value or Copy az Command.
- Mine: **As of 10:36**, one press. The table shows each value as it was, with "now empty" beside it. Restore to This Time… sits in the history.
- Mine: **Looks like a rename.** A key that appeared in the same run with the value another one lost is named as such.

## Postgres

- Four queries by total time, migrations with where each one ran, connections by client, five charts.
- The fix is a migration for the Builder on ORD-812. No DDL. Open In › Database goes to `Tools`.
- Mine: **the plan as one diff**: the index scan goes, the full scan comes, in four lines.
- Mine: **what it would do in prod**: 2.1 million rows a call, about 7 s. Scaled up from nonprod's rows and time; the build must call it an estimate.

## Service Bus

- Messages that fail come first: 2 dead, 3 retrying. Then topics and queues, healthy ones folded.
- Replay… asks first and says it would fail again while the Issuer is empty. It runs the project's pipeline `bus-dead-letters`.
- Fulfilment's namespace: not readable with this sign-in, with what the api's own calls still tell us.
- Mine: **the countdown.** Ten ticks per message and when it dies: restore before 10:58:49 and `e07c55a1` is saved.
- Mine: **Replayed now**: each message says whether a replay would pass today.
- Bodies are drawn open, masked, so the mask can be judged. The app should start with them hidden, as built.

## Against round 1 or the brief

- Postgres has no filled button: its only remedy is the Lead's Let the Lead Fix It.
- The query console left the Postgres page, with its masked rows and its refused UPDATE. The Database tool window does that; `Tools` should show both.
- Replay is no longer disabled until the fix. It warns.
- Service Bus is To watch, not Failing, as on the map.

## Others must match

- Dead letters: arrived 10:41:30 and 10:42:10, dead 10:48:10 and 10:48:50, so there are 2 from 10:49 as System says. Round 1 had 10:51 for the second.
- Postgres in nonprod: CPU 31% before and 61% after, storage 41 GB, 32% of 128. `Environments` had 78% in round 1.
- Keys: dev 142, nonprod 143 (142 before 10:37), prod 140. `StatesEmpty` and `Environments` say 142 for nonprod.
- New names: queues `sbq-mailer` and `sbq-imports`, `sb-fulfilment-shared-<env>` with `sbt-partner-events`, the handlers' file names, and the 123 filler keys.

## For the kit

- `shape()` here also takes `copies` (Copy Value, Copy SQL…) and `watch: false`. The confirm can hold one field (Set…).
- `.split` (list and detail), the draggable chart, diff lines in `.code`.

## Not read by the app today

Migrations per environment, connections by client, plans before and after, and the rename guess.

## Fix round, to FACTS.md

Checked again in every `show` state, environment and time: 0 problems. Still nobody has seen it rendered.

- `Config`, #51941: three parts only. RotationDays and Sentinel no longer change in it. Nonprod had 142 keys before 10:37, 143 now.
- `Config`, prod: healthy. PR 8837 changed only `appconfig/nonprod.json`, so prod keeps its Issuer.
- `Config`, vault: `ordersdb-connection` and `redis-connection` are used by "bff, api by copy", `servicebus-connection` by "api by copy" (in dev the api reads them itself since 09:40).
  The six reference keys are the bff's; three were added in place of filler keys.
- `Config`, roles: the api is "Not yet (ORD-807)", `sp-orders-deploy` "Refused 09:58", he is Reader all the time and Contributor until 12:40.
- `Config`, dates: phrase-api-token (act by 30 Dec, Replace…), the two connection secrets (11 Jan) and prod's TLS certificate (14 Jan) link to `Upcoming`. Two more rows, so 50 px taller.
- `ServiceBus`: Replay… is `az pipelines run --name bus-dead-letters …`. Bodies in nonprod through grp-orders-sb-ops; prod needs PIM first.
- Roles: his changes run in dev ("As you, Contributor") and nonprod ("As you, Contributor until 12:40"). In prod they are greyed, with Activate in PIM….
- `Config`, Replace… of phrase-api-token lists the three vaults. Dev and nonprod run; Replace in prod is greyed beside Activate in PIM….
- `Config`: the connection secrets' tooltips say they hold names and no password, since sign-in is Entra.
- `Postgres`: the way to the Database tool window is Open In › Database. Explain in Query Console… is gone.

Open:

1. The restore works with Contributor only while the store's access keys are on. With Entra only it needs App Configuration Data Owner.
