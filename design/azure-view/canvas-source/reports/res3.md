# res3: Redis, Storage, Network

All three are new. Nobody has seen them rendered. Checked with `check.mjs` in every `show` state and in each environment, tab, fold and time;
every handler was also called in Node in all of those states (about 46,000 calls, no errors, no `undefined`).
The only problems left are links to `Logs`, `Activity` and `Compare`, not drawn yet. They also make `check.mjs` say "light fails": with
stand-ins for those files it says `ok` and `light ok` in every state. Widths and heights were added up at 1440 and 1100.

| Screen | Height | Words before → after |
| --- | --- | --- |
| `Redis` | 680 | new → 237 |
| `Storage` | 880 | new → 277 |
| `Network` | 830 | new → 225 |

They follow `res1`'s skeleton, breadcrumb, `.here`, head sentence and names. `show`: nothing, menu, point, confirm, lead, past; `Network` also has `blocked`.

## Redis (healthy, so short)

- Keys by prefix (counts, size, expiry, the line that writes them), what each app loses if it goes, six measures, failover and patching, settings.
- **Mine: If it goes.** Per app, what happens without the cache: 212 people sign in again; lookups take 120 ms, not 35 (ORD-790's own numbers).
- **Mine: each prefix names the line of code that writes it.**
- Changes: Make an Alert…, Restart Cache….

## Storage (one thing to watch, first)

- `delete-exports-30d` never ran in nonprod: its prefix misses an s. 29,390 exports, 89 GB, are past 30 days. Dev and prod are right.
- **Mine: the dry run.** What the rule deletes, frees and keeps, as it is and with the fix, before anything changes.
- **Mine: growth against the rule.** 90 days as it grew, beside the line had the rule run; each prefix shows how much is overdue.
- Changes: Fix the Rule… (primary; the confirm says what is deleted and that `nonprod.tfvars` must change too), Make an Alert….

## Network (a picture first)

- From (my machine, api, bff, Pipelines) → the way in → private endpoints, apps, public services. One line per zone, one mark per target.
- **Mine: pick who is asking.** The same picture answers for his machine, an app or the pipelines.
- **Mine: four tests in order**, Name, Route, Port, Role. The first that fails is the reason, with its one way out. It clears the network
  of #51918: Pipelines reached Key Vault, it had no role.
- **Mine: Disconnect VPN** shows what needs it: from 9 of 10 reached to 4 of 10. `show: blocked` is where a failed read lands.
- Prod: the certificate of `orders.‹domain›` ends 14 Jan (the `shared-tls-data` one of `Access`).
- Confirms: Run Pipeline… (gives sp-orders-deploy its role), Open a Console….

## What "as of 10:37" means

| Page | Follows the time | Does not, and says so |
| --- | --- | --- |
| Redis | measures, sessions, clients, the apps' states | keys by prefix: "counted now, no history" |
| Storage | request measures | sizes: from the daily blob list, "as of 06:00", so the same all morning |
| Network | the refusal of #51918 | tests: "only tested now", no milliseconds. The VPN has been up since 08:02 |

## Against the brief or round 1

- Redis is used by the api and the **bff**, not a worker: no other screen has a worker.
- No number tiles: the measures are small charts you drag, as `res1` set.
- Network has no `.here` map: the page is the map.
- Reached is a tick or a cross, not one of the six marks: closed on purpose is not ill.
- The VPN chip in the tabs row follows the state on Network. It should open Network, not Settings, on every page.

## Others must match

- `Resources`, `System`, `Environments`: nonprod storage is **To watch**. "4 to watch" is the boxes of the map; storage is not on it.
- `Resources` lists `pe-orders-np-eus-sb`. `ServiceBus` says Standard, and only Premium takes a private endpoint, so I drew it public.
- `Cost`: Redis can link to `Redis.dc.html` now. Prod's cache uses 3% of its memory: a size smaller is a saving to price there.
- `Config` and `Access` say the api lacks Key Vault Secrets User in nonprod; `App` and `Map` say its 6 references resolve. I say they resolve.
- The second account, `st-orders-np-tfstate`, has no page of its own; the Storage page would show it by name.

## Backend needs

- **Network: nothing is read today.** Virtual networks, subnets with free addresses, private endpoints and their DNS zones, ingress addresses and
  certificates; a test from his machine (resolve, connect, no data); disconnecting the VPN (only connecting is built, macOS only).
  From an app or the pipelines a test cannot run: that answer is worked out from the rules, and the page says so.
- Redis: keys by prefix and slow commands need a connection to the cache itself; failover and patch times.
- Storage: lifecycle rules and whether they ran, the blob inventory (must be turned on), role assignments on the account.

## Questions for the director

1. May nonprod storage be "To watch", or must it be healthy so that System's count reads right?
2. Fix the Rule… changes Azure at once, though the file in the repo is the source. Keep it as the primary, or make Let the Lead Fix It the primary?
3. Should Pipelines be offered as "from", when its answers are worked out and not tested?

A kit part to add: `.meas`, a row of small charts that set the view's time (`Redis`, `Storage`).

## Fix round: brought to FACTS.md

Where this section differs from the text above, this section holds. All three pass `check.mjs` with no problems and `light ok`, by default
and in every `show` state, and in the environments, times, sources, folds and the VPN-off state I opened. Heights are unchanged: 680, 880, 830.
Words now: `Redis` 243, `Storage` 275, `Network` 237. Still not seen rendered.

- **Network, Key Vault.** bff → vault passes: its 6 references resolve. api → vault fails at Role in nonprod and prod ("Not yet: ORD-807 gives
  it"), and passes in dev. It is expected, so it is a grey cross and the api stays Healthy; so is the api being closed to his machine.
  Only a real fault is red (the VPN off, `sp-orders-deploy` refused).
- **Network, prod** is Healthy now. Its certificate that ends 14 Jan stays "To watch" on its own row.
- **Network** says "tested from here" for his machine and "worked out from the rules, not tested" for the api, the bff and Pipelines.
- **Storage.** The filled button is Let the Lead Fix It. Fix the Rule… is in the menus of the page and of the container; its confirm calls it a stopgap that
  the next deploy-storage undoes. The dry run stays.
- **Redis.** `redis-connection` is due for a new one on 11 Jan.
- **Roles.** Confirms that need his role have the row "As you, Contributor until 12:40". In dev and prod those changes are greyed ("Needs Contributor on
  prod") and Redis and Storage offer Activate in PIM…. The group is `grp-orders-developers`.
- Redis and Storage commands name `rg-orders-data-<env>-eus-001`, as `Resources` does.

To check in FACTS.md:

1. "The api reads no secret yet" does not fit `Config` and `App`: both list `ordersdb-connection` and `redis-connection` as read by the api
   from Key Vault. Either those rows lose the api, or the ruling needs a word on how the api signs in to Postgres and Redis.
2. "Contributor on nonprod": `Access` gave its scope as `rg-orders-containers-nonprod-eus-001`. The App Configuration store, Redis and Storage are
   in `rg-orders-data-…` on `Resources`, so with that scope Restore Issuer… and my changes would be refused. Give the role both groups.
3. "Coming up" leaves out the prod TLS certificate (14 Jan), which `Upcoming`, `Access` and `Network` show.

## After the three checks were settled

- In dev his Contributor role is standing: changes on `Redis` and `Storage`, and Open a Console… on `Network`, are no longer greyed there. Their confirm says
  "As you, Contributor". Nonprod is as before; only prod is greyed, with Activate in PIM… on `Redis` and `Storage`.
- api → vault says "Not yet: the pipeline copies its secrets in; ORD-807 gives it the role".
