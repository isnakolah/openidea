# Designer `ide`: Editor, Everywhere, Tools

Not seen rendered. Checked by `check.mjs` in the default state, all five `show` states and every flag below, by calling every
handler once in Node (550 calls, no errors), and by adding up widths and heights on paper. 0 hex, 0 off-scale. What the checker
reported in round 1 was links to `Compare` and `Logs`, drawn since. The fix round below is the current state.

| Screen (new) | Height | Words |
| --- | --- | --- |
| `Editor` | 1124 | 285 (`check.mjs` count, code included) |
| `Everywhere` | 948 | 377 |
| `Tools` | 1270 | 398 (48 over the budget of a board of parts) |

## Editor
- The whole IDE window: title bar, stripes, Project, `CertificateExpiryMapper.cs` over `api.tf`, status bar.
- The row above the window says what is open and switches it. Tweak `open`, flag `open`: nothing, fail, key, days, secret, live, intent,
  infra, identity, use. Default: the hover on line 41. Other flags: `low` (`tf`, `yml`), `env`, `vals`.
- One card shape for every hover: name, one sentence, one row per environment, actions.
- Find Usages of the key replaces the lower editor: code, the file that sets it, Azure.

## Everywhere
- Search and Find Action filter as you type. A search word can be a name, kind, environment or state ("failing prod").
- The status item in seven states (flag `item`), each with its popup. Flags: `q`, `aq`, `env`, `pop`, `gone`.
- Three balloons, one per cause, and the Notifications window.

## Tools
- Terminal, Database, HTTP Client, Debug, Commit, Pull request. Each heading says where it was opened from.
- Flags: `to`, `sent`, `fixed`, `resumed`, `queried`, `ro`, `off`.

## My own ideas
- **As it runs in** (Editor): see the file as dev, nonprod or prod runs it. Prod dims it: it does not have this file.
- **The last failure's values** (Editor): what the failing request read, inside the line.
- **Send to All** (HTTP Client): one request to this machine, dev and nonprod, answers side by side.
- **Try Dev's Value** (Debug): swap the one setting that differs, in this run only.
- **Aftercare** (Terminal): after a change, the tab watches the number it should fix and keeps Undo… beside it.
- **Coming today** (Notifications): a notice that is due later, with its action already there.
- **A pinned number** in the status bar.

## Against the brief or `INTEGRATION.md`
- The PIM notice is not a balloon: now is 10:58 and the role ends 12:40, so it is listed for 12:25.
- The fired alert is in the Notifications window; its balloon is the one about ORD-812 (one per cause).
- The gutter mark opens the last trace; the hover opens from the code.
- No time control and no page head: these are not Azure pages. "Tell the Lead…" is therefore absent; Ask the Lead is in cards and menus.
- The Agents stripe button opens the kit's Lead window.

## New work each panel needs
| Panel | Exists today | Needs IDE work | Needs backend work |
| --- | --- | --- | --- |
| Line that throws | gutter, hover card | the mark, the table in the card | file and line from the stack trace (not read today) |
| Config key, secret | keys, history, secret names and dates | hover, inlay, Find Usages both ways | finding keys in code |
| Is it live?, As it runs in | runs, revisions | lens, blame text, the switch, the banner | commit to revision, file at a revision |
| Infra and pipeline lens | lens, run state | the lenses, compare | live state against the file (drift) |
| Context actions | the popup | all the Azure ones | none beyond the above |
| Search Everywhere | added tabs with title and description | mark, environment chip, menu on a row | one index of Azure things |
| Find Action | four actions | the other sixteen | none |
| Status bar | the item mechanism | item, popup, pin | none |
| Notifications | balloons, the window | group Azure, "Coming today" | something that raises them |
| Terminal | confirmed command in a tab named Azure | tab name and state, the watch strip | none |
| Database | tree, console, Read-only box | environment on the source | Entra sign-in |
| HTTP Client | rebuild a failed request for this machine | send to an environment, Send to All | addresses and sign-in per environment |
| Debug | debugger; replay on this machine | the hand-off, swapping a value | environment's settings in a run |
| Commit | the notice slot | both notices | migrations applied per environment (not read today) |
| Pull request | checks and policies | Where it runs | before and after per revision |

## For the director
- The output under the restore command is a sample. `az` was not run; check its real wording before the build.
- For the kit: the IDE chrome (title bar, stripes, status bar), the environment card, the balloon with actions, the switch.

## Fix round: brought to `FACTS.md`

- **Editor.** The Issuer shows its value: `orders-ca-01` in dev and prod, empty in nonprod since 10:37 (hover and Find Usages).
  The infra lens, its card and the value in the line show the real drift: max replicas 4 in the file, 6 live since 23 Dec, by hand.
  The secret's hover says the api reads no secret yet, shows the api's role per environment, and is due 11 Jan. Find Usages lists all three `appconfig` files.
- **Everywhere.** The status item reads "nonprod: 1 failing, 5 to watch · 4 wait"; its popup gives the same per environment.
  Notifications are marked as the group Azure. Search facts for prod's api, the bff and `ordersdb-connection` corrected.
- **Tools.** Database: a query with `holder_name` and `holder_email` masked, then an UPDATE that was refused. It replaces the query plan here; `Postgres` shows the plan itself, but its `Explain in Query Console…` leads to a console that no longer draws one.
  Terminal: ran as him, Contributor until 12:40, and the preview shows the Issuer. p95 was 250 ms. Debug shows dev's Issuer.
- **All three.** The Restore, Undo and Move Traffic confirms have the row "As you, Contributor until 12:40". The Debug confirm no longer counts secrets.
- Heights: Editor 1124, Everywhere 948, Tools 1270 (was 1112).
- `check.mjs`: 0 problems, 0 warnings in the default state, `menu`, `point`, `confirm`, `lead`, and the changed flags. Every handler called once in Node (564), none failed. Still not seen rendered.
- `api.tf` holds one maximum per environment (dev 2, nonprod 4, prod 10), so that `Compare`'s "3 to 10" in prod also holds.
