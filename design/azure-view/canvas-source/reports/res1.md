# res1: Resources, App, Registry

Nobody has seen these rendered. Checked with `check.mjs` in the default state, every `show` state, each environment, fold, filter
and time listed below, and by calling every handler in Node (the only throw is the kit's `keys`, which needs a real key event). Widths were added up at 1440 and 1100; heights were added up by hand.

| Screen | Height | Words before → after |
| --- | --- | --- |
| `Resources` (new) | 640 | new → 242 |
| `App` | 1192 (was 1340) | 658 → 377 (budget 350) |
| `Registry` | 870 (was 1300) | 655 → 318 |

0 hex, 0 off-scale, `light ok`. States to try with `--state`: Resources `{"env":"all"}`, `{"open":{"net":true}}`, `{"open":{"app":true},"peek":"cae"}`,
`{"q":"private"}`; App `{"good":90}`, `{"old":true,"same":true,"keys":true}`, `{"only":"x2k4p","lvl":"fail"}`; Registry `{"env":"dev"}`, `{"idle":true}`,
`{"dry":30}` (the real clean-up is offered), `{"days":60}`. All take `{"t":637}`.

## Resources

- 38 resources in nonprod: what is wrong on top in full, every healthy kind one line, one filter over name, kind, group, file and user.
- Kinds with no page of their own (Container Apps environment, action group, workbook) open their facts under the row.
- **Mine: a heartbeat per kind**, the worst of its members each half hour, so a folded kind still shows a blip.
- **Mine: Side by Side sorts by what differs.** 11 of 40 differ across dev, nonprod and prod; the 29 the same are one line.
- **Mine: bold in Changed** means "since you last looked" (10:31, the time Catch Me Up uses).
- **Mine: Declared in**: the infra file of each, or "not in the repo".

## App

- Revisions, five small charts, what changed, replicas, the log, configuration, size and identity. The side column and number tiles are gone.
- **Mine: the split says what it will do.** Drag it: "12 fail a minute now, 1.6 after this". Move Traffic… takes the weights dragged.
- **Mine: What r-0f3a2 changed**, against r-8c1d4: four differences, five the same behind a line.
- **Mine: the repeated error is one line** over the stream ("212× NullReferenceException at …:41"), with its source and a request to follow.
- Kept: levels, search, pause, console per replica, restart. A revision's or replica's name now filters the log to it.
- Prod changes are greyed with "Needs Contributor on prod. Activate it in PIM". Round 1 opened a dialog that said so.

## Registry

- Images by digest with where each runs, the chosen one beside them, findings, clean up, today, access.
- Dev's `acr-shared-d-eus` is the unreadable one: the page says so and shows the images dev's revisions run, read from the apps.
- **Mine: an image's way to prod**, with the minutes: built 10:33, dev 10:36, copied 10:40, nonprod 10:41, prod held.
- **Mine: clean up shows its result first.** Drag the age and see what goes and what stays. The dry run comes first; only then Clean Up….
- **Mine: a finding names the images it is in.** None of them runs. Prod's registry page has no filled button: nothing there needs a remedy.

## What "as of 10:37" means

| Page | Follows the time | Does not |
| --- | --- | --- |
| Resources | state, the fact, Changed, the differences | December's cost and the list of resources |
| App | revisions, split, charts, replicas, log (it stops), settings | size, identity |
| Registry | which revision runs which image, pushes, copies, today | clean up: "No history for this. Shown as of now" |

The charts draw the whole morning in the past too, as Rewind does; the number over each is the one at that time.

## Against the brief or round 1

- Resources counts 1 failing and 5 to watch in nonprod, 0 in dev and prod. The registry is counted once, in nonprod.
- Rows that fire alerts are Healthy: a rule that fires does its job. The fact says "Fires since 10:44".
- No tile row on App or Registry; the charts and rows carry the numbers.
- A clean-up of the nonprod registry is marked prod, because prod pulls from it.
- The page has its own kebab in the head (App, Registry). The kit's head has none.

## The row (Resources, and any list of resources on your page)

```css
.inv{--cols:12px minmax(0,1fr) 76px 232px 96px 96px 144px 52px 104px}
.inv .tr>.acts{gap:2px}
@container page (max-width:1250px){.inv{--cols:12px minmax(0,1fr) 76px 232px 96px 96px 52px 104px}.inv .file{display:none}}
```

| Column | Holds |
| --- | --- |
| mark | the state mark, with its word as label |
| Name (the one fill column) | `<b>api</b> <span class="mono">ca-orders-np-eus-api</span>`: the short name people say, then Azure's own; `title` has both and the resource group |
| State | the word: Healthy, Failing, To watch… |
| Now | the one fact that matters: "3.1% answer 500 since 10:41" |
| 24 h | the heartbeat, `beat()` |
| Changed | "10:41 #51938" |
| Declared in | `containerapps/api.tf`, or "not in the repo". Hidden under 1250 px of page |
| December | dollars so far this month, right-aligned |
| actions | two of the kind's ★, then Ask, then the kebab |

A healthy kind is one line on the same columns: chevron, kind and count, its members' names as links (3 or fewer) and one
heartbeat for the kind (the worst of its members in each half hour). A wrong resource is on top, in full.

## The resource page

1. Breadcrumb row: `Resources › <Kind> <name>`, and at its right end `.here` (callers, this, what it calls).
2. Head: "`<name>` in nonprod is `<state>`", facts, the environment switch, one primary. The page's own remedy is the
   primary; the Lead's button is the other one.
3. The thing itself, full width (revisions and traffic, topics, keys, images): what is wrong first, healthy folded.
4. Measures as one row of small charts from 09:00 to now. Dragging on any of them sets the view's time.
5. `.two`: what changed | the parts (replicas, partitions, clients).
6. `.two`: Settings (kv: size, limits, where it is declared) | who uses it and who may (identity, roles).

No tile row on top of charts that say the same numbers. What has no history says "No history for this. Shown as of now".

## Names in nonprod (`d` dev, `np` nonprod, `p` prod; groups end `-eus-001`)

`psql-orders-np-eus` · `redis-orders-np-eus` · `sb-orders-np-eus` · `appcs-orders-np-eus-001` · `kv-orders-np-eus-001` ·
`acrsharednpeus` · `st-orders-np-eus-001` · `st-orders-np-tfstate` · `vnet-orders-np-eus` · `pe-orders-np-eus-<psql|redis|appcs|kv|st>` (no Service Bus:
Standard takes none, as `res3` says) · `cae-orders-np-eus` · `appi-orders-np-eus` · `log-orders-nonprod-eus-001` · `id-orders-np-<api|bff|fe|integration>`.

## Others must match

- Untagged in `acrsharednpeus`: 37, 6.1 GB, of 18.6 GB in all. `Cost` says 38 and 22 GB, more than the registry holds.
- Prod's api is 2.4k/min, 0.02%, 240 ms, as System and `Environments`. `Map` still says 1.9k/min, 0.1%, 340 ms.
- Prod's api went from 3 to 4 replicas at 10:57. With bff 3 and fe 2 that is 9; System says 8 of 8.
- Dev's bff is `r-3b7e0`. `Map` says `r-4e1c9`.
- The one scale drift: 6 replicas live, 4 in `containerapps/api.tf` (from `observe`). `ide` drew 10 against 20 requests instead.
- `Settings` said 14 resources per environment in round 1; the inventory has 40 in dev, 38 in nonprod, 40 in prod.

## For the kit

`shape()` here also takes `id: true` (Copy Resource ID) and `copy: ['Copy Digest']`. Parts to add: the charts that set the time, the head's
kebab, the drag rail, the row action whose icon comes from data (`stars`).

## Fix round: to FACTS.md

The three questions to the director are answered in `FACTS.md`. What changed:

**Resources**
- 40 in dev, 38 in nonprod, 40 in prod. Nonprod now lacks the workbook and an own Terraform state account; before, dev lacked two.
- Prod's registry is "Shared", counted in nonprod: prod is "all 40 healthy".
- Key Vault is used by the bff, and by the api by copy (dev: by the api itself since 09:40). The api's identity shows "Key Vault not yet, ORD-807" (dev: since 09:40).
- Numbers: nonprod's api was 250 ms before 10:41; bff 610/min; prod's bff 0.02%, 260 ms; December $589, $1,304, $2,700, as `Cost`.
- Prod's Log Analytics shows its cap drift. Logs are declared in `infra/monitoring/main.tf`.
- Side by Side shows the Issuer as `orders-ca-01`.

**App**
- The api's three secrets show by name and version: "Copied in at deploy" in nonprod and prod, "Key Vault" in dev since 09:40.
- A Key Vault row under Size and identity: "Not yet, ORD-807", with the refusal of 09:58 in its tooltip. Dev: "Secrets User since 09:40", 4 roles.
- The Issuer shows as `orders-ca-01`. `Certificates:ExpiryWarningDays` is spelled as in `Config`.
- Prod's next revision shows as held from 10:52, not from 10:36.
- 22 px taller, for the Key Vault row.

**Registry**
- Both high findings are in old tags nothing runs: `orders-bff` 2026.11.21.1 and 2026.11.18.2. A clean-up at 30 days deletes both.
- Prod is healthy. Approve bff… is gone from this page; its place cell still leads to the run that waits.

**Confirm dialogs**: Restore Issuer… and Move Traffic… have the row "As: you, Contributor until 12:40".

Checked again: default and every `show` state, each environment, 09:20, 10:37 and 10:45, folds open. 0 problems. Not rendered.

### One fact to look at

FACTS has 38 resources in nonprod and 40 in dev. My round 2 list had it the other way round, and my report gave the three numbers
without saying which was which. The screens now agree with FACTS (`Settings` and `StatesEmpty` too), so nothing needs to change.

### Still differs elsewhere

- `Pipeline` line 319: "Prod runs the 19 Dec image with 2 high findings. This one fixes both." FACTS says no finding is in an image that runs.
