# Designer `point`: Ask, Local, Compare

Nothing here has been seen rendered. Checked by `check.mjs` in every state below, by calling every handler two levels
deep in Node (no throw, no `undefined`), and by adding up widths at 1440 and 1100.

| Screen | Height | Words before → after |
| --- | --- | --- |
| `Ask` | 1136 (was 820) | 519 → 415, the map's 112 included |
| `Local` | 784 (was 1520) | 702 → 287 |
| `Compare` (new) | 640 | 215 (432 with every fold open) |

All three: no problems, 0 hex, 0 off-scale, `light ok`, in the default state and with `show` at menu, point, confirm, lead
and past. Also: `Ask` with 3 selected, two things quoted, a submenu open; `Local` swapped in, reproduced, stopped,
restored, folds open; `Compare` with each pair (`against`), tested, folds open, filtered.

## Ask

- A catalogue: 11 kinds in one list. Picking one shows its menu and its composer standing in the page, with what is grey
  and why, and what is kept from the Lead. Right-click, the kebab and the map open the floating ones.
- One, 3 selected, At 10:36: the menu for one thing, for several, and in the past (the real time control moves).
- The composer lists what the Lead will see; a click strikes a part out. The answer says "Saw 4 of 5 parts".
- The Lead's window starts open: the quoted thing, the answer, its evidence as links, the change that asks first.
- Round 1's hotspots over the map are gone: the map has its own menus now, and hands Ask and changes to this page.
- Budget: 415 words against 350 for a board of parts, because map, menu and the Lead's window are all open at once.

Own ideas
- **Point at two things**: + in the composer quotes a second one and asks "Are they connected?".
- **The answer stays on the thing**: once asked, the row carries the Lead's note.

## Local

- Order: what is the state, swap in, what differs, replay, my machine. Services and console fold.
- Swap in my machine: a small map with his route dashed until it runs, solid after. It ends at 11:58, when OpenIDEA closes,
  or with End Swap…. Affected: 0 of 400 requests a minute. ordersdb is read-only, events stay local. `swap: on` draws it running.
- Kept: replay, Nonprod's empty Issuer, Send Again, Copy as curl, stop, start, restart, the console, the hand-off to the
  Builder (now the Lead's button). Run with This Configuration… is new.

Own ideas
- **The swap is previewed on the map before it runs**, the route it would add drawn over what is there.
- **The repro travels with the fix**: once it fails here too, Let the Lead Fix It takes the repro along.

## Compare

- One table of facts, any two sides: dev, nonprod, prod, nonprod at 10:36, 10:38 or 10:40, and r-0f3a2 against r-8c1d4.
  My Machine goes to `Local`. Four questions at the right are ready-made pairs.
- Eight kinds with their number or "same", which also filter. The one that explains the failure is first, with its diff and
  four proofs. The rest follows; "on purpose" and "the same" fold with a count.
- Each name opens its page. Restore…, Move Traffic… and Turn Off… sit where they make sense, only on nonprod, and ask first.
- When the whole view is in the past, the page compares that minute with now. At 10:38 the Issuer was already empty on both
  sides, so the release is what explains it, and the primary would be Move Traffic….

Own ideas
- **On purpose or not**: a value the repo sets per environment is folded away from one that nobody meant.
- **Test Each on My Machine**: replays the failing request with one difference undone at a time, and shows 200 or 500 per row.

## Against round 1 or the brief

- `Compare` sits under Environments (breadcrumb), not a tab.
- Ask's menu and composer stand open in the page, though the kit says closed by default: the board is about them.
- A greyed change that the repo owns says "Change it there" instead of offering a change in Azure.
- Network rules show "same" for every pair: `Network` has private endpoints everywhere, so I did not invent a difference.

## For the kit, and other screens

- `shape()` in my three files has four more options: `copy`, `watch` (P, W, I as in 3.3), `many`, and no az command for a secret.
- New labels: Swap In My api…, End Swap…, Test Each on My Machine, Send Again, Restart api.
- Worth sharing: the parts to strike out in the composer (`.part`).
- `Compare` follows `Config` for RotationDays, Sentinel, the flags and the value orders-ca-01, and `Network` for the private endpoint.
- The restore command is lead.md's in all three.

## Still open

- "Test Each" can test images, keys, flags and migrations. Roles, scale and network show "–".
- The `devtunnel` commands and `action=discard` are samples; none was run.

## Fix round, to `FACTS.md`

Heights now: `Ask` 1136, `Local` 784, `Compare` 664 (was 640). Words 415, 299, 246. The table at the top is round 2 as delivered.

- **Confirms**: Restore Issuer… and Move Traffic… have the row "As: you, Contributor until 12:40", worded as on `Main`.
- **`Compare`**: "api: Key Vault Secrets User" is since 09:40 in dev, "Not yet" in nonprod and prod, and says "Not the cause".
  api replicas moved from "on purpose" to the differences whenever nonprod is a side: 6 by hand, the file says 4.
  `sp-orders-deploy` may not grant roles in prod either, as `Access` has it. The Issuer's sample is `orders-ca-01`.
  Prod's log cap is not in the table: no page gives nonprod's cap to set beside it.
- **`Local`**: Swap In My api… left the head and sits in its own section, after "Needs a switch the bff reads, and a dev
  tunnel"; the confirm starts with the same need. The filled button is now Restore Issuer…. Nonprod has 143 keys (was 42).
  The 6 secrets are the bff's, so the api's console reads none.
- **`Ask`**: the Issuer's value shows (`orders-ca-01` in dev and prod) and nothing about it is kept from the Lead. Secrets and
  message bodies still are. The dead letters gave up at 10:48; the alert fired at 10:49. `pin` is passed to `Map`; here it
  only closes the menu, as Pin to Band does elsewhere on this page, because this page has no band.

Checked with `check.mjs` in the default state, every `show`, and 10:38: 0 problems. `Ask` keeps one warning until `Map`
declares `pin`. Every handler of all three called again in Node: no faults. Not seen rendered.

After that, in `Compare`: #51941 changed three things at 10:37 and no more (Issuer emptied, IssuerName added, CertificateRotation on).
RotationDays and Sentinel no longer change then. Your role in prod reads "none active".
