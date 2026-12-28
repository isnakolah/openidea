# states: States, StatesEmpty, Upcoming

Nobody has seen these rendered. Checked with `check.mjs` in every `show` state and with the state flags of each fix, filter,
fold, day and time. Every handler reached from the default state was also called in Node; two calls failed, both because the test
gave them no element or no open composer. Heights are added up from the parts at 1440. At 1100 the catalogue goes to two columns and the
boards grow. Left in `check.mjs`: links to screens not drawn yet (`Compare`).

| Screen | Height | Words before → after |
| --- | --- | --- |
| `States` | 1230 | new → 441 |
| `StatesEmpty` | 1710 | new → 367 |
| `Upcoming` | 770 | new → about 260 |

`States` is over the 350 words for a board of states: nine page frames, each with a tab, a clock and a head, cost about 90.

## States (nine frames) and StatesEmpty (nine frames and one full page)

One board would have held 19 states, so it is split. Each links to the other. Each frame is a page at 468 px, with the kit's tabs row
(narrow form), head and sections. A fix works: press it and the frame shows what follows; the arrow at its caption brings the state back.

- `States`: behind a network rule, a role is missing, the sign-in ended, another team's, Azure says wait, Azure itself is down,
  partly read, paused, viewing the past.
- `StatesEmpty`: none of this kind, nothing matches, a store without keys, no Azure CLI, not signed in, no environments yet, reading,
  a slow query, nothing wrong, and a lot (200 resources: wrong first, folded by kind, filter, 12 at a time).

My own ideas
- **As read at 08:14.** A read that fails keeps its last answer under the problem, with its time. The page is old, never blank.
- **From your own builds.** What another team's resource hides, his own side still knows: what he uses from it.
- **Nothing matches offers the closest name** ("isuer" → Certificates:Issuer).
- **A slow query offers the smaller question**: Last Day Instead, beside Cancel.
- **First run is one list of three steps**, the same in each frame, one button at a time.

## Upcoming

A timeline: today by the hour takes the first 22%, then 30 days. The text of each thing sits where it hits. System is its tab.

My own ideas
- **Act by.** A bar runs from the last safe day to the day it hits: the certificate's role needs an approver, so 11 Jan, not 14.
- **The freeze crosses everything.** Its grey days run through all rows. It makes `phrase-api-token` (4 Jan) due by 30 Dec.
- **Play ahead.** Play or drag into January: what has hit by then turns red, and the headline counts it, "if nothing is done".

## Against the brief or the kit

- Frames have no Lead's line and no first bar: at 468 px and eighteen times over they would drown the state. Pages keep both.
- Each first-run frame has its own filled button. One per page holds, one per board does not.
- "Done" is the word of a finished setup step, in its tooltip only: the six state words do not fit a step.
- A state's title says what the page knows; the failed read is in its section. Only an ended sign-in goes on top, since it stops all.
- Problem titles follow `KIT.md`, not the built app ("Only reachable from the company network").
- The brief says four environments may answer: the fourth here is `local`.
- `States` and `StatesEmpty` hold samples that are not this morning's (an Azure incident, throttling, 200 resources). Their header says so.

## New facts I made up; overrule or match them

- Prod freezes from 30 Dec 18:00 to 4 Jan 08:00 (`Delivery`, `Pipeline` mention a change window without dates).
- A 60-day rule for `ordersdb-connection` and `redis-connection`, last changed 12 Nov, so due 11 Jan (`Config`).
- Prod logs reach their 10 GB daily cap on 20 Jan, from 6.2 GB a day (`Logs`, `Environments`).
- New label: Raise Cap…. `phrase-api-token` uses Replace…, as `Access` does for the client secret.

## Others must match

- `Azure`: "Coming up" needs a link "All" to `Upcoming.dc.html`. Its four items are here in the same words and times.
- `Access` "Ends next" already links here. `Config`, `Cost`: link their expiries and the forecast here.
- `layout.py`: add `StatesEmpty` to the row "Every state", after `States`.
- Worth adding to the kit: the "as read at …" note beside a section title, the setup step, and the bare text row with its buttons.

## Backend needs

Azure Service Health, certificates, dates of app secrets, a log growth forecast and the change window are not read today.

## Questions for the director

1. Is the freeze right for the story, and may it carry dates?
2. Turn Off Pipeline… is the primary on Upcoming. It stops the trap but also every other config change. Or should it be the fix of PR 8837?
3. After Connect VPN, should other pages read again too, or only the one he is on?

## Fix round: brought to FACTS.md

- `Upcoming`: the filled button is Let the Lead Fix It; Turn Off Pipeline… is in the menu of the trap, called a stopgap. The Lead's line has no
  button now (it would repeat it). "Move traffic back". Nonprod ends $86 under. The cap names `infra/monitoring/main.tf`.
- `States`: "A role is missing" is prod now, since he reads nonprod's dead letters through `grp-orders-sb-ops`; its one dead letter is a sample.
  Restore and Move Traffic… say "You, Contributor until 12:40". The Issuer shows `orders-ca-01`. fe in nonprod is `r-9b210`. 116 of 118 resources
  are outside Azure's incident.
- `StatesEmpty`: 143 keys in nonprod; 40, 38 and 40 resources found; the query's result names the api only.
- Heights are unchanged: 1230, 1710, 770. The answers settle this report's three questions and its made-up facts.
- `sp-orders-deploy`'s secret (7 Jan) and the TLS certificate (14 Jan) stay on `Upcoming`: FACTS.md's list leaves them out, but `Access`,
  `Config`, `Network` and `Environments` show them. To be ruled on.
- `States`: the readable secret in the Key Vault frame is `redis-connection`, used by the bff. FACTS.md says the api reads no secret, while `Config` still lists `ordersdb-connection` as the api’s.
- `Upcoming`, after the corrections: the trap is nonprod's only. Replace… of `phrase-api-token` lists the three vaults (a list inside the confirm, new to the kit): dev and
  nonprod run, prod is greyed with Activate in PIM…. The client secret and the certificate stay; FACTS.md lists them now.
- `Upcoming`: Raise Cap… on prod’s logs is greyed, in the row and the menu, with Activate in PIM… beside it. Its confirm is gone from this page.
