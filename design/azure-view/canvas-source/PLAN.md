# Azure view, round 2: who owns what

One designer owns each file. Nobody edits a file they do not own. `canvas.json` belongs to the
director. Shared parts come from `KIT.md`; the actions and the IDE's real names from
`INTEGRATION.md`; the direction from `BRIEF.md`.

A new screen starts from the kit's chrome and page head, at 1440 wide, as tall as it needs.

## Designers

| Id | Area | Existing screens | New screens |
| --- | --- | --- | --- |
| `lead` | The kit | `Azure` (System), `Map`, `Signals` (the parts board) | `AzureIdea`, `Narrow`, the `*Light` boards |
| `board` | Board, ticket, request | `Main`, `Delivery`, `Journey` | |
| `run` | Run and react | `Pipeline`, `Alerts`, `Incident` | |
| `access` | Access, cost, settings | `Access`, `Cost`, `Settings` | |
| `res1` | Resources | `App`, `Registry` | `Resources` |
| `res2` | Data and config | `Postgres`, `ServiceBus`, `Config` | |
| `res3` | More resources | | `Redis`, `Storage`, `Network` |
| `observe` | Observe | `Environments` | `Logs`, `Activity` |
| `point` | Point, ask, compare | `Ask`, `Local` | `Compare` |
| `ide` | Part of the IDE | | `Editor`, `Everywhere`, `Tools` |
| `states` | Every state | | `States`, `Upcoming` |

A bold variant of a screen you own may go in `<Screen>Idea.dc.html` (see Explore in the brief).

## What each screen is for

Existing screens keep their purpose (their `<title>` and the first lines of their markup say it).
Notes on what must be added, and the purpose of each new one:

- **Main** — the board with the live band. The card is the live card plus one Azure chip. Add:
  the chip's context menu, pins on the band (Watch), the band at volume (many tickets live).
- **Delivery** — a ticket's way from merged to prod. Add: the release's report card (what it did
  to failures, latency and cost), links to run, commit, pull request, and the suspects when a
  stage went red.
- **Journey** — follow one request across hops. Add: open the throwing line in the editor, send it
  again from Endpoints, reproduce it locally in the debugger, compare with the last good trace.
- **Pipeline** — native runs. Add the built actions (Run Pipeline…, Run Again, Cancel Run, Retry
  Stage, Run Again on a passed stage), the prod warning in the confirm, links to the YAML, commit,
  pull request and ticket, 30 pipelines folded by state.
- **Alerts** — rules and firings. Rules copied per environment share a row; firings group by
  cause; Silence…, Make an Alert…, Start an Incident; where the rule is declared in the repo.
- **Incident** — incident mode. The timeline, the live signal, the Lead's runbook as steps that
  each ask first, owners, the write-up drafted as it goes.
- **Access** — PIM roles (activate, extend, deactivate), PIM for Groups with its one-time
  sign-in, managed identities and role assignments ("who can do what on this"), roles about to end.
- **Cost** — spend per environment and resource, budget and forecast, movers, idle things with
  the change that saves money.
- **Settings** — `.openidea/azure.toml`, Find Environments, sign-in, VPN, refresh rate, first run.
- **Resources** (new, a tab) — the whole inventory in one place: every resource of every kind,
  per environment, folded by kind, filter and search, state and heartbeat per row, the kind's
  page one click away. The place that answers "what do we have, and is it all right?".
- **App**, **Registry**, **Postgres**, **ServiceBus**, **Config** — one page per kind, as built
  (see the feature's README): logs, revisions and traffic, replicas, scale; images, digests and
  findings; health, migrations, slow queries; topics, dead letters and replay; keys across
  environments, feature flags On/Off, "no keys", Key Vault names and expiry (never values).
- **Redis** (new) — the cache: memory, hits and misses, connected clients, evictions, slow
  commands, keys by prefix (names only), failover, what uses it.
- **Storage** (new) — the account: containers, blobs by prefix, size and growth, access tier,
  lifecycle rules, who can read it, what writes to it.
- **Network** (new) — how things reach each other: virtual networks and subnets, private
  endpoints, ingress and DNS, the VPN connection and its state, what is reachable from his
  machine right now and why not.
- **Environments** — the promotion path dev → nonprod → prod, the gates between, what runs where.
  Add: drift between the infra files in the repo and what is live.
- **Logs** (new, a tab) — ask the logs in words or KQL, the live stream, saved queries, a result
  as table or chart, Make an Alert… from a query, a row opens its request or its line of code.
- **Activity** (new, under System) — who changed what and when, across Azure and Azure DevOps:
  filter by kind, person and environment, each entry with its diff and its undo.
- **Ask** — point at anything live: the context menu and the small composer on every kind of
  thing, and the hand-off to the Lead. This board is the catalogue of context actions.
- **Local** — his machine beside nonprod: what differs, run with nonprod's configuration, swap
  his machine in for one service.
- **Compare** (new) — compare anything with anything: environment against environment, now
  against an earlier time, revision against revision.
- **Editor** (new) — Azure in the editor: a line that throws in a running environment, a config
  key's values per environment on hover, the lens on a resource in an infra file, "is it live?"
  on a line or commit, the intentions.
- **Everywhere** (new) — Azure across the IDE's chrome: the Azure tab of Search Everywhere, Find
  Action, the status bar item and its popup, notifications and their actions.
- **Tools** (new) — the hand-offs to tool windows: a confirmed change running in a terminal tab,
  a Postgres server in the Database tool window, a request sent again from Endpoints, a debug
  session with an environment's configuration, the warning in Commit, delivery state on a pull
  request.
- **States** (new) — every state a page can be in, drawn once: the failed reads (behind a network
  rule, a missing role, an ended sign-in, not readable with this sign-in, Azure throttling), empty,
  loading, partly read, first run, paused, viewing the past.
- **Narrow** (new) — the view at 1100 wide and in a small window: tabs under More, the Lead's
  window at its narrowest, the band on the board.
- **Upcoming** (new) — what will hurt next: expiries, roles ending, budgets forecast to break,
  rotations due, quotas filling, change windows.

## The canvas (one page, rows top to bottom)

1. The system, live: `Main`, `Azure`, `Environments`, `Journey`, `Activity`
2. Run and react: `Pipeline`, `Alerts`, `Incident`, `Logs`, `Delivery`
3. Each resource, one page: `Resources`, `App`, `Postgres`, `ServiceBus`, `Config`, `Registry`,
   `Redis`, `Storage`, `Network`
4. Access, cost, settings: `Access`, `Cost`, `Settings`, `Local`, `Upcoming`
5. Part of the IDE: `Ask`, `Compare`, `Editor`, `Everywhere`, `Tools`
6. Every state: `States`, `Narrow`
7. Explorations: the `*Idea` boards
8. Islands Light: light versions of the key screens
9. The parts: `Map`, `Signals`

`Needs` and `Review` (round 1's text boards) leave the canvas and become `NEEDS.md` and
`REVIEW.md` in this folder's parent.
