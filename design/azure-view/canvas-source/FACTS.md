# The story's facts, settled

Ten designers drew one morning and found where their screens disagree. This file is the ruling on
each. Where a screen says otherwise, the screen changes. A fact that is not here stays as its
home page has it (the home of a fact is the page about the thing: a key's facts are `Config`'s,
a run's are `Pipeline`'s, a resource count is `Resources`'s, money is `Cost`'s, drift is
`Environments`'s).

## The morning (26 Dec 2026, now 10:58)

| Time | What |
| --- | --- |
| 08:08 | bff 2026.12.26.1 live in dev as `r-3b7e0` (ORD-799, PR 8830) |
| 08:20 | bff live in nonprod as `r-5d2c8`. Its promotion to prod waits for his approval |
| 09:40 | deploy-orders gave the api's identity Key Vault Secrets User in dev (ORD-807) |
| 09:58 | deploy-orders #51918 refused in nonprod: `sp-orders-deploy` may not assign roles on `kv-orders-np-eus-001` (it lacks Role Based Access Control Administrator). It changed nothing |
| 10:28 | PR 8841 merged: ORD-812. (The Lead's note about it is stamped 10:31; nothing says "merged at 10:31") |
| 10:31 | PR 8837 merged: the config change for ORD-812 |
| 10:36 | api 2026.12.26.4 live in dev as `r-4e1c9` (run #51938). 0 errors: dev's Issuer is set |
| 10:37 | deploy-configuration #51941 (from PR 8837), nonprod stage: emptied `Certificates:Issuer`, added `Certificates:IssuerName` (which no code reads) and turned CertificateRotation on. One run, one change, one suspect |
| 10:41 | api live in nonprod as `r-0f3a2` (last good `r-8c1d4`). 3.1% of requests fail, 212 so far |
| 10:41:30, 10:42:10 | two messages start failing; dead-lettered 10:48:10 and 10:48:50. "2 dead letters" from 10:49 |
| 10:52 | the Lead's read; it holds the api's promotion to prod |
| 10:57 | prod's api scales from 3 to 4 replicas (its scale rule at work, nothing wrong) |
| 10:58 | now. No incident is open yet: System and `Alerts` offer Start an Incident, and `Incident` shows it started at 10:58 from that button, with what the Lead had gathered and done before (held the promotion at 10:52) |

The trap: PR 8837 changed one file only, `appconfig/nonprod.json`. It now says
`"Certificates:Issuer": ""` and carries the value under `Certificates:IssuerName`, which no code
reads. So the next deploy-configuration run on nonprod empties the key again after any
restore. `dev.json` and `prod.json` are untouched: #51941's dev stage (10:35) and prod stage
changed nothing, and dev and prod keep their Issuer (`orders-ca-01`). Prod is not in danger from
this run. The Lead holds the api's promotion to prod because the same build fails in nonprod, until
the cause is confirmed. The remedy at the source is the fix to that file: Let the Lead Fix It.

## Revisions, builds, traffic

| | dev | nonprod | prod |
| --- | --- | --- | --- |
| fe | `r-4e1c9`, 2026.12.26.4, since 10:36 | `r-9b210`, 2026.12.23.1 | `r-77ad1`, 2026.12.19.1 |
| bff | `r-3b7e0`, 2026.12.26.1, since 08:08 | `r-5d2c8`, 2026.12.26.1, since 08:20 | `r-77ad1`, 2026.12.19.1 |
| api | `r-4e1c9`, 2026.12.26.4, since 10:36 | `r-0f3a2`, 2026.12.26.4, since 10:41 (before: `r-8c1d4`, 2026.12.19.1) | `r-77ad1`, 2026.12.19.1 |

- Nonprod now: bff 610/min, 0.9%, 1.9 s. api 400/min, 3.1%, 1.9 s (before 10:41: 0.1%, 250 ms).
- Prod now: people 2.4k/min. bff 2.4k/min, 0.02%, 260 ms. api 2.4k/min, 0.02%, p95 240 ms. 7 days without an alert.
- Prod replicas: fe 2, bff 3, api 3 → 4 at 10:57. So 8 of 8 until 10:57, 9 of 9 after.

## Counts

- Resources: 40 in dev, 38 in nonprod, 40 in prod (`Settings` too).
- Nonprod state: 1 failing (api), 5 to watch (bff, Postgres, Service Bus, App Configuration, and
  storage `st-orders-np-eus-001`). The map shows the first four; storage is not on the map. System's
  chip says "1 failing, 5 to watch". Dev and prod: all healthy.
- The registry `acrsharednpeus` is one resource, counted once, in nonprod, and Healthy: its
  findings are in images no environment runs. Prod pulls from it and lists it as a dependency, not as a state.
- An alert rule that is firing is a Healthy rule; its row says since when it fires.
- Waiting for you: 4. Alerts: 4 from 3 rules, one cause. Suspects: 3, same order and ticks.
- Pipelines: 30. 24 healthy, #51947 running, the rest as `Pipeline` shows them. System folds "24 healthy".
- Keys: dev 142, nonprod 143, prod 140. `Config` makes "before 10:37" add up.
- Registry: 37 untagged images, 6.1 GB, of 18.6 GB in all.
- Postgres in nonprod: CPU 31% before, 61% after; storage 41 GB of 128.

## Access

- He is Reader everywhere through `grp-orders-developers`. His Contributor role on nonprod is
  active through PIM until 12:40, on both of nonprod's resource groups
  (`rg-orders-containers-nonprod-eus-001` and `rg-orders-data-nonprod-eus-001`), so it covers
  the apps and App Configuration, Redis and Storage. In dev he is Contributor all the time
  (standing, no PIM). In prod no such role is active: it needs PIM and an approval. So the same
  change is free in dev, runs with the PIM role in nonprod, and is greyed with
  "Activate in PIM…" in prod. Restore Issuer… and Move Traffic… run with it; their confirm
  has one row saying so ("As you, Contributor until 12:40"). No other role is needed. Without
  it the item is greyed with the reason and leads to Activate in PIM….
- Dead-letter bodies: in nonprod he reads them through `grp-orders-sb-ops`, so Show Bodies works
  there (masked first). In prod it needs a PIM role first.
- Key Vault: in nonprod the api does not read the vault itself yet. It uses `ordersdb-connection`,
  `redis-connection` and `servicebus-connection`, but the deploy pipeline copies them in at deploy
  time. ORD-807 moves the api to its own identity (Key Vault Secrets User): done in dev at 09:40,
  refused in nonprod at 09:58. So in nonprod the api's Key Vault role is "Not yet", which breaks
  nothing today and is one of nonprod's two drifts. The vault's 6 references that resolve in every
  environment are the bff's.

## Drift (home: `Environments`)

- Nonprod: api max replicas 4 in `infra/containerapps/api.tf` (the file sets one per environment: dev 2, nonprod 4, prod 10), 6 live since 23 Dec, by hand.
- Nonprod: the api's Key Vault role is in the file, not live (since #51918 was refused).
- Prod: the log cap is 5 GB in `infra/monitoring/main.tf`, 10 GB live since 12 Dec.
- No other drift. (`Editor` shows the first one, not a request-count rule.) The storage clean-up
  rule that never ran is not drift: it is in the repo and applied; its filter matches nothing.

## Money (home: `Cost`)

- Azure has not booked today, so nothing shows "spend today". System's tile is the month.
- December so far $4,592; forecast $5,688 of $6,400. Nonprod forecast $1,614 of $1,700: 95%, $86 under.

## Coming up (home: `Upcoming`; System shows the first four and links "All")

- The next config run empties the Issuer again (the trap).
- Contributor on nonprod ends 12:40.
- Prod freezes 30 Dec 18:00 to 4 Jan 08:00. `phrase-api-token` expires 4 Jan, so act by 30 Dec.
- Nonprod spend reaches 95% of its budget on 31 Dec.
- The `sp-orders-deploy` client secret expires 7 Jan.
- `ordersdb-connection` and `redis-connection`: 60-day rule, due 11 Jan.
- The TLS certificate expires 14 Jan.
- Prod logs reach their 10 GB daily cap on 20 Jan, from 6.2 GB a day.

## Words and commands

- He only ever addresses the Lead; the Lead puts Builders on the work. The action is Let the Lead Fix It.
- The Issuer is a setting, not a secret: its value may show. It is `orders-ca-01`. Nothing else.
- Restore: `az appconfig kv restore --name appcs-orders-np-eus-001 --key "Certificates:Issuer" --datetime "2026-12-26T10:36:00Z" --yes`
- Starting a run: `az pipelines run …`. `az rest` only where the CLI has no command (retry a stage, approve).
- Replay… of dead letters runs the project's pipeline `bus-dead-letters`, because
  `.openidea/azure.toml` names one. Without one the app replays them itself. The key is proposed
  (the loader has none today): `[service_bus] replay_pipeline = "bus-dead-letters"`.
  `Settings` shows it in the file and the form, like any other setting; `NEEDS.md` lists it as new.
- Replace… of a secret is one change per vault: it runs in dev (standing role) and nonprod (PIM
  role); prod's part is greyed with "Activate in PIM…". The confirm lists the three.
- The connection secrets hold host and database names, no password: sign-in is Entra.
- Open In › Database is the way from `Postgres` to the Database tool window (`Tools`).
- Move Traffic…, never Shift or Roll back. Replace… for a secret or a client secret (never Rotate…).
  Raise Cap…. Send Again from HTTP Client… keeps its "…". Start an Incident has none.
- The request on `Journey`: log times 13.821 and 14.006.
- The key is named in `CertificateExpiryMapper.cs:27` (`CertificatesKeys`), bound in `Program.cs:44`, thrown on at `:41`.

## The director's calls on the designers' questions

- A page's one filled button is the remedy of the thing on that page: Restore Issuer… on System,
  `Config` and `Main`; Move Traffic… on `App`. Where the remedy is a file in the repo (the storage
  lifecycle rule, the trap in PR 8837's file), it is Let the Lead Fix It, and the direct stopgap sits in the menu.
- Resolving an incident keeps its holds and lists them, each with its own release.
- After Connect VPN every read that failed behind the network rule reads again, on every page. Nothing else reloads.
- The VPN choice, notices and quiet hours are kept on this machine, not in `azure.toml`.
- `Network` may answer for the api, the bff and Pipelines as well as his machine, saying which
  answers were tested from here and which are worked out from the rules.
- The IDE boards (`Editor`, `Everywhere`, `Tools`) carry no time control and no "Tell the Lead…" line. `Settings` has no time control.
- On `Tools` the restore has just run; nonprod still fails there until the api's next refresh.
- Sample prices and command output are samples; the build checks them.
- The Lead may see settings (plain App Configuration values, such as the Issuer). It never sees a
  secret's value, a Key Vault reference's target value, or a dead-letter body.
- "Swap in my machine" on `Local` is an idea that needs support in the app being run (a switch the
  bff reads) and a tunnel; the page says what it needs before it offers the swap.

## After 10:58: the fix and its review

The review window's boards go on from here (`review/DESIGN.md` 12 has the files, checks and proof). Azure boards stay as they are: they show 10:58, or `Tools` the restore just run.

| Time | What |
| --- | --- |
| 10:58 | He asks the Lead to fix it at the source (Let the Lead Fix It). ORD-812 is opened again (Open It Again): its card goes back from Done |
| 11:02 | He presses Restore Issuer… (the command above). Nonprod's live value is `orders-ca-01` again, set by hand; the file on main still says `""` |
| 11:04 | The api has read it: nonprod's failures stop |
| 11:21 | Try A. The Tester returns it: the list stayed blank |
| 11:36 | Try B; 11:41 6 of 6 checks passed; 11:42 it waits for his approval |
| 11:49 | He sends two points |
| 11:58 | Try C; 12:01 round 3, 6 of 6 checks passed |
| 12:04 | He approves. PR 8852 opens at 12:05; its 3 checks pass at 12:11 |
| 13:12 | Noor Bakr's thread on PR 8852: "Why not an error?" |
| 13:20, 13:32 | Noor Bakr and Ida Holm approve |
| 13:35 | PR 8852 merged. The review window offers Release the Hold… on `deploy-configuration` |
| 13:37 | He presses it: `az pipelines update --name deploy-configuration --queue-status enabled` |
| 13:39 | Config run #51952 (dev 13:38, nonprod and prod 13:39): the file and nonprod's live value agree, `orders-ca-01`. `Certificates:IssuerName` is gone |
| 13:43 | The api is live in dev (run #51953) |
| 13:48 | Live in nonprod |
| 14:24 | Live in prod, after 30 healthy minutes and his approval |

- The restore does not last by itself: the next config run with today's file would empty the key again. So the hold on `deploy-configuration` stays from 11:02 until PR 8852 is merged.
- One ticket, two changes: ORD-812 has PR 8841 (merged 10:28) and PR 8852. "Done with 6 files" on `Delivery` is the state at 10:58.
- PR 8852: branch `ORD-812-empty-issuer`, 15 files, 4 commits (`b7c1e04`, `5fd20a9`, `e3186bc`, `a40f6d8`), +164 −27. Before round 3: 14 files, 3 commits, +164 −27.
- Others that wait: ORD-821 "Show the expiry in days" (6 files, finished 11:19); PR 8849 "Cache the certificate list", Noor Bakr, Azure DevOps (9 files, since 10:44, pushed again 11:20);
  orders-tools #214 "Send dead letters again in batches", Ida Holm, GitHub (6 files, since yesterday).
- For a very large change: ORD-830 "Rename Orders.Shared to Orders.Core", 312 files, 9 that matter, 9 rounds, 80 comments, 9 unread.
- A plain agent session: "Tidy the health page", 3 files, no ticket.

What the review boards added:

| What | Values |
| --- | --- |
| His five comments | Questions at 11:45 and 11:46, a note at 11:47, two for the Lead at 11:49. A sixth at 11:53, during the round: "Bring this test back", on `Map_trims_the_issuer`; not done, with a reason |
| Proof | The dark picture arrives 12:03. p50 118 before, 117 after; p99 402 and 399 ms; on main the call fails in 41 ms |
| Who uses `CertificateExpiry.Issuer` | `CertificateExpiryMapper.cs:48`, `CertificateExpiryMapperTests.cs:25`, `ExpiryReport.cs:14`, `ExpiryMail.cs:22`, `CertificateEndpoints.cs:36`; beyond the code `ExpiryList.tsx:23`, `orders.v1.json:118`, `certificates.md:31`, the service `orders-worker` |
| Blame of the removed line | `4be09c2`, ORD-640 |
| ORD-821 | +58 −9, `ExpiryRow.cs:21`, `CertificateList.tsx`; try A 11:12, 4 of 4 checks 11:18, 12 tests, 5 new |
| PR 8849 | `noor/cache-certificates`, +88 −4, a list kept 5 minutes; pushes 10:44, 11:02, 11:20, 12:18; build 11:26; answers 12:20, 12:21, 12:29; he approves 12:31, Ida Holm 13:52; merged 14:05. Must fix: line 6 of `CertificateListCache.cs` has one key for all callers |
| orders-tools #214 | `batch-replay`, +82 −9, 2 pushes, opened 16:20 the day before; 3 of 3 checks. Must fix: line 14 of `BatchSender.cs` ignores what `TryAddMessage` answers |
| Policies | main in the orders service: 2 reviewers; a wait or a reject holds the merge. main in orders-tools: 1 approval; changes requested hold it |
| ORD-830 | 303 trivial = 214 + 52 + 18 + 11 + 8; 5 commits; rounds from 9:40 to 14:20; 41,200 events in 6 s; 1,412 tests; 4.2.0 to 5.0.0. Its day is not 26 Dec |
| The session "Tidy the health page" | `HealthPage.tsx` +18 −31, `HealthPage.module.css` +6 −22, `healthRows.ts` +9 −2. From a ticket: ORD-836 |
| Rows of the lists | PR 8846, PR 8838; orders-tools #211, #209, #206; run #8849 |

What if, not the story: `PrFailed` (tests fail 12:09, 1 of 64), `PrConflict` (PR 8849 merged 12:46, before this one), `PrEachPush` (Noor Bakr comments 12:40, round 4 at 12:52, pushed 12:53).
`PrMergeHosts` and the three `PrStates` boards are samples of a state; their times are not one morning.

## The Lead's investigation, step by step

What the Lead did between the alerts (10:44) and its read (10:52). Boards of "Agents, followed" (`agents/`) use these numbers; step numbers are the sources in the read, once he has them named.

| Step | Time | Place | What it read | What it got |
| --- | --- | --- | --- | --- |
| 1 | 10:45 | Alerts | HTTP 5xx and API errors | 3 fire: HTTP 5xx on api and bff, API errors on api |
| 2 | 10:45 | App, api | failures by revision, 10:41 to 10:45 | `r-0f3a2` 3.1%, `r-8c1d4` 0.1% |
| 3 | 10:45 | Activity | changes since 10:30 | 4 of 4 in nonprod |
| 4 | 10:46 | none | `az containerapp logs show …` | Not run: stopped, and sent to Logs |
| 5 | 10:46 | Logs | the query "Where the api throws" | 1 kind of error, 62 times |
| 6 | 10:47 | Logs | 50 of 2,140 lines | `r-0f3a2`, newest first |
| 7 | 10:47 | Files | `CertificateExpiryMapper.cs`, `Program.cs` | lines 27, 41 and 44 |
| 8 | 10:48 | App Configuration | `Certificates:Issuer` in nonprod | empty |
| 9 | 10:48 | App Configuration | its history | 3 of 3: 10:37 empty, 18 Nov and 2 Oct `orders-ca-01` |
| 10 | 10:49 | Pipelines | runs #51941 and #51938 | #51941 emptied the key |
| 11 | 10:49 | ordersdb | 1 query, read only | 41 rows match, no error |
| 12 | 10:50 | API requests | GET /api/v1/certificates in nonprod | 500 in 1,876 ms |
| 13 | 10:50 | API requests | the same in dev | 200 |
| 14 | 10:51 | Service Bus | `sbts-orders` | 2 dead letters: names and errors, no bodies |
| 15 | 10:52 | none | wrote why nonprod fails | 5 sentences; when he has the sources named, 4 have one |

- 13 reads (steps 1 to 3 and 5 to 14), 1 stopped command. 12 failures a minute: 50 by 10:45, 62 by 10:46, 75 by 10:47, 87 by 10:48, 137 by 10:52.
- The sentence without a source: "The bff only passes the errors on". Nobody looked at the logs of the bff, Redis, or `Certificates:Issuer` in prod.
- 10:52: the offer in the status bar, "Certificates:Issuer is empty, in nonprod, since 10:37", Show Me. The hold on the api's promotion is kept in the IDE; nothing is written to Azure DevOps.
- 10:58, for the quiet mark on the older Azure boards: the Lead reads `r-0f3a2` on `App`, and a Builder (ORD-821) reads ordersdb on `Postgres`. Nobody reads anywhere else.
- The rest of 26 Dec: 11:01 the Lead asks for the restore on the key, he runs it at 11:02. 11:06 it asks to replay the 2 dead letters; Not Now at 11:07, "after the fix is in". 11:12 a Builder on ORD-821 tries `psql`, stopped, asks ordersdb in the Database window. 11:31 a Builder on ORD-812 tries `curl` at the local API, stopped, sent from Endpoints, 200 in 41 ms. 13:41 the Lead checks nonprod, 6 reads.
- Tokens (invented, "about" where the IDE estimates): what came back from the reads of ORD-812 by 14:05 is 42,900 for 64 reads: the Lead 7,600 and 1,800, a Builder 23,600, the Tester 9,900. By place: files 24,100, Azure 5,700, database 700, API requests 4,200, browser 8,200. The agents report 2.2 M for the task, 277 k of it new.
- Reads counted by 14:05 on 26 Dec: 120. Changes asked: 3 (2 done, 1 refused). Stopped: 3. No agent worked on 25 Dec.
- **Steps and reads.** 15 steps, 13 reads: Azure 8 (nine looks, one answered from a read made seconds before), API requests 2, files 2 (one step), ordersdb 1. A query or request sent in place of a stopped command at 11:12 and 11:31 stands on the stopped row and is not in the 120.
- **The bff**: 0.9% of 610 requests a minute, so 5 to 6 failures a minute: 22 by 10:45, 60 by 10:52, 93 by 10:58. The api's 50, 137 and 212 are the api's only.
- 10:49: the Lead and a Builder (ORD-821) read ordersdb, the Tester looks at fe. That Builder also reads `Certificates:RotationDays` in three environments and the name and dates of `ordersdb-connection`. `m7d2q` fails like `x2k4p`. The newest 50 log lines span about 9 seconds.
- 10:44, 10:54 and 10:55: his questions to the Lead (why nonprod fails, where the key is empty, whether prod is safe).
- 11:28 to 11:34, a Builder on ORD-812, 7 steps: a test fails at 11:29 (exit 1, 1,212 lines, 40 read), `curl` at 11:31, all 64 pass at 11:34 (1,187 lines, 8 read).
- 11:38 to 11:41, the Tester on try B: 16 steps, of them 14 reads (browser 9, API requests 5) and 2 runs; the six checks are the six proofs of `PrProof`.
- 11:52, a Builder on ORD-812 for his two points: 31 reads (files 24, API requests 5, ordersdb 2). It also sends POST …/8807/renew twice to the local API (202, then 409), which changes 1 row in the local container and does not ask.
- API requests by 14:05: 16 sent (Lead 3, Builder 8, Tester 5), 2 failed (500 at 10:50, 409 at 11:52), 1 command not run.
- 13:44: the Lead comes back to the 2 dead letters. 14:00: the job in `CertificateExpiryJob.cs:27` sets the rotation dates. 14:05: the api fails 0.1%, the alerts are quiet since 11:04.
- 14:20, ORD-821: `scripts/smoke.sh`, 6 GETs, stopped after the first was sent. The fourth stop of the day, after the count of 14:05.
- ordersdb in nonprod is read-only for him: a data fix ships as a migration. Ids 8802 to 8842 expire within 30 days; 8812 is renewed at 12:20.
- 24 Dec: 318 reads. ORD-830's trail is 400 steps over 23 and 24 Dec, 386 tests; two stops (23 Dec 09:32, 24 Dec 10:25); a log level added in dev on 24 Dec at 09:14.
- **29 Dec, 10:00 to 11:00** (`FollowAskMany`, `FollowBusy`), because 26 Dec has only 3 changes: api `r-c41e7` (2026.12.28.2), ORD-824, ORD-826, PR 8871 took an index away, `Import:MaxRows` set to 8000 by hand at 10:31, his role until 12:30, the task `purge-untagged`, 10 findings, 1,726 reads of 4 agents.
- **Examples, not of the day**: `FollowSchema` (a change of 3 rows in dev, and one on his machine), the GET to prod at 10:51 on `FollowRequest`, steps 16 to 18 on `FollowGap` if he sends the Lead (the bff's errors are the api's, Redis has no part, prod keeps its Issuer), the 9 reads of the Reviewer on `FollowGapIdea`, "It empties again" at 11:30 on `FollowWatchIdea`. None is in the counts.
