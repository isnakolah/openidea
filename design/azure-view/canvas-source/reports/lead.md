# Lead designer: the kit and the anchor screens

Nothing here has been seen rendered. Checked by `check.mjs`, by calling every handler of `Azure`, `AzureIdea` and `Map` in Node
(no errors), by building a test screen from `KIT.md`'s own blocks (no problems, both themes, all five `show` states),
and by adding up widths at 1428, 1102 and 1088 px of page.

| Screen | Height | Words before → after |
| --- | --- | --- |
| `Azure` (System) | 1070 (was 1150) | 672 → 389, the map's 112 included |
| `Map` | 320 (same) | 129 → 112 |
| `Signals` | 1012 (was 840) | 498 → 340, everything shown twice |
| `AzureIdea` (new) | 720 | 105 |

0 hex, 0 off-scale in all four. The only problems `check.mjs` reports are links to screens not drawn yet:
`Resources`, `Logs`, `Redis`. `Main` and `Ask` still resolve with the new `Map` and show the same three facts.

## System (`Azure`)

Changed
- Order: state, one action, the Lead's line, numbers, map beside Waiting for you, Rewind, Suspects | Coming up, Pipelines | Alerts.
- Time is one control in the tabs row, for the whole view. Title, numbers, map, waits, suspects, pipelines, alerts and the
  Lead's line all follow it. The past is blue, has Back to Now, and changes nothing except by Restore to This Time….
- Healthy pipelines (7) and quiet rules (4) are one line each.
- Every row, map box, wait and suspect has the menu of `INTEGRATION.md` 3.1, and the composer. `show` opens menu, point, confirm or lead.
- Confirms show the command, who is on it now, and the undo.

My own ideas, drawn in it
- **Suspects are tested, not just listed**: before / in stack / not in dev. Three ticks explain the ranking without a sentence.
- **Catch Me Up**: a dashed line marks when he last looked (10:31); one press plays what changed since, and the Lead's line tells it.
- **Coming up starts with a trap**: the next config run empties the Issuer again. The restore's confirm warns of it too.

Against round 1 or the brief
- The Lead's window is closed when the page opens (it was always open).
- The "Query the logs" panel is gone from System: Logs is a tab now. Its KQL, chart and "Make an alert…" belong on `Logs`.
- "3 subscriptions · signed in with az CLI" left the first bar: it is in Settings.
- The search field became an icon, as the brief says. Its hint text is gone.
- Primary is Restore Issuer…, not Let the Lead Fix It: it stops the failures now. The fix is the Lead's button.
- A heartbeat is on the alert rules only; on every row it was noise.

## The map (`Map`)

- One list of boxes, tokens, both themes. `env`, `mode`, `focus`, `paused` and all box positions are as before, so `Ask`'s hotspots fit.
- New props: `theme`, `at`, `fit`, `open`, `ask`, `plan` (`KIT.md`, 2).
- Every box has its own menu; Redis links to its page; the bottom line opens Logs.
- "p95" left the api's line and the pull time left the registry's, so both fit. Shadows at rest are gone.

## The parts (`Signals`)

The kit in both themes, side by side. The explanations and "house rules" are gone; what still holds is in `KIT.md`.

## The idea (`AzureIdea`)

Bets that he thinks in time, not in topology: one lane per part, changes pinned where they landed, one red line from the
cause to what it broke. It loses the picture of who calls whom.

## What every designer must do the same way

- Paste 1a and 1b whole. Pass `theme` to `Map`; `Main` and `Ask` do not yet, so their map stays dark in light.
- Suspects: same three, same order, same ticks.
- Restore command: `az appconfig kv restore --name appcs-orders-np-eus-001 --key "Certificates:Issuer" --datetime "2026-12-26T10:36:00Z" --yes`.
  `Ask`, `Incident`, `Local` and `Config` each have another form today.
- Labels from `INTEGRATION.md`: Move Traffic…, not Shift or Roll back; Start an Incident without "…".
- Nonprod spend is forecast at 95% of $1,700; `phrase-api-token` expires 4 Jan; the Contributor role ends 12:40.

## Decided by the director

- The Lead's window is closed by default and remembered. "Tell the Lead…" is in the Lead's line on every page.
- The past blocks changes, except Restore to This Time… (asks first) and Compare with Now. `show: past` on `Azure` draws it: 10:36, the
  Issuer's menu open. A suspect's name now goes to the minute before it landed, where restoring makes sense.
- The app remembers when he last looked. Two rows of chips stay. The light comment colour stays.
- `Map` declares `ask` and `plan` with `"editor": null` and keeps its links for when they are absent.

## Round 3: the settled facts, the kit's second half, the small window

Heights and words now: `Azure` 1094 (398), `Map` 320 (114), `Signals` 1760 (572, everything shown twice), `AzureIdea` 720 (105),
`Narrow` 2800 × 1100 (879, one page three times). The table at the top of this file is round 2's.

**Facts** (`FACTS.md`)
- `Map`: dev's bff is `r-3b7e0`; prod's numbers; 4 replicas of prod's api from 10:57; "1 role refused" from 09:58. The line to Key Vault
  leaves the bff. The api has one in dev only.
- `Map` takes `pin(ev, thing)`, like `ask` and `plan`. System passes it: the thing is pinned, a balloon says so, its menu offers Unpin.
- System: 10:28 is PR 8841, 10:31 is PR 8837. "1 failing, 5 to watch", storage named in the tooltip. In the past the count follows the
  time, so nonprod before 10:41 reads "nothing is failing", to watch, and no longer "healthy".
- The tile is December: $589, $1,304, $2,700, booked to 25 December. Nonprod is to watch, "forecast 95%".
- Pipelines: six rows as on `Pipeline`, #51947 running among them, then "24 healthy" with their real names.
- Coming up links All; `phrase-api-token` says "act by 30 Dec".
- Confirms name `orders-ca-01` and have the row As: "you, Contributor until 12:40". Restart has it too, as it runs with the same role.
- The api before 10:41 is 250 ms on `Map`, System and the idea (was 220).

**Kit** (`KIT.md`, shown on `Signals`)
- New block 1c: picked row with list and detail, charts that set the time, diff lines, stages, what just happened, switch, balloon with
  actions, the IDE around it. In 5: a choice or a field in the confirm. In 7: "as read at 08:14". Each is one designer's version, tokens tidied.
- `shape()` takes `copies` and `watch`. The balloon says a whole sentence: `ran: { s, word, text }`.
- Left out, built once: the composer's parts to strike out (`Ask`), the page's own kebab, the KQL editor.

**Small window** (`Narrow`)
- Page 1000 and under: Logs, Access and Cost go under More; "live", the speed and "VPN" go; numbers are three across.
- Page 880 and under: Environments, Resources and the settings go under More too. The current tab always stays.
- Below each cut, the tabs row at its fullest: in the past, on Cost.
- The rules are the last two lines of 1b, and the chrome, More and `moreTabs()` changed with them. **Only my screens have them.** The others
  still behave as before until 1b, 2 and 3 are pasted again.
- Not drawn: the dialog and the menus of a window under 700 px.

Checked: `check.mjs` on the five in all `show` states, both themes, and at nine moments; every handler called in Node; a test screen from
`KIT.md`'s blocks. Widths are added up from estimated text widths. Nothing has been seen rendered.

## Comments

### "when I click on any of these cards, do I get anything?" (on `AzurePast`)

Before: not on the first click. The board starts with a menu open, and its backdrop took that click only to close the menu. After that a
number was a plain link to another page, and nothing said so. The IDE's own `Popup` lets the click through on the desktop, so the kit was wrong.

Now: a press outside closes a menu and still reaches what was pressed. On System every card answers:

| Click | What he sees |
| --- | --- |
| One of the six numbers | the number closer, in place: the morning with 10:37 and 10:41 marked, what it is made of, its actions. December shows its days. Double-click opens the page |
| A box on the map | its page |
| Waiting for you | its page: Follow a request, Pipelines, the board |
| A suspect | the whole page at the minute before that change |
| Coming up | Config, Access or Cost |
| A pipeline, an alert | Pipelines, Alerts |
| A mark on Rewind | the page at that minute |
| Copy, Pin, Alert, Open In in any menu | a balloon that says what happened (they closed in silence before) |

What leaves the page says "Opens …" in its tooltip and shows an arrow under the pointer.

The peek is the single click, not navigation: a number raises a question ("since when, where?") that can be answered without losing the page.
Only System has the peek; the other pages' numbers are still links, and their menus still have the backdrop until block 2 and 5 are pasted.

### "I always interact with the lead" (on `Main`)

He is right: Send Fix to Builder had him address a worker. The action is now **Let the Lead Fix It**, on every page. It sends "Fix this on ORD-812." to
the Lead with the thing quoted. The record says "Asked the Lead to fix it", the status "The Lead has it on ORD-812: a Builder is on it".
Builders, the Tester and the Reviewer still appear as workers (who sent a check, who drafted comments), never as someone he writes to.

### "this page needs to be reimagined, this is not very readable" (on `Upcoming`)

`Upcoming` (872 high) is an agenda: one grid, sorted by the day he must act, under Today, Next 7 days, January and 2 after 25 Jan (folded).
The strip on top is the only picture. A row and its mark light each other; dragging or playing the strip moves what has hit to the top.

- **Next 7 days, not This week.** 26 December is a Saturday: this week ends tomorrow, and the freeze would fall outside it.
- **First is the config run, not Contributor.** It can start at any minute; 12:40 has a clock. So the filled button is Let the Lead Fix It.
- **The freeze is a band** where it starts. bff's approval is now a row of its own above it, since it is what the freeze makes urgent.
- `sp-orders-deploy` is act by 7 Jan, as in FACTS.md; the 6 Jan of round 2 was invented.
- A click opens the peek: act by, hits, what breaks, why, the exact command. ↑ ↓ move, ↩ opens it, ⌥↩ runs the row's action.
- Narrow: Hits folds at 1000 wide, Otherwise at 860, the button becomes an icon at 640. At 1100 all columns fit.

`UpcomingIdea` (808 high) is the same data as five calendar weeks. A chip stands on the day to act, a thin line runs to the day it hits.
A click on a coming date shows what has hit by then. It shows gaps and crowding better; the agenda reads faster and has the actions in sight.

## The sweep: one standard on the 34 boards

- **News** is a card in the status bar of 32, not a balloon. Every board got the bar; its height grew by 38. `Everywhere` shows three as pages: one card, two edges, "1 of 3".
- **Quiet marks**: the Lead on `r-0f3a2` (`App`), a Builder on ordersdb (`Postgres`), with Follow on the Lead's line. Only in nonprod and only now: the past has none.
- **Code** goes through one `code()`. Blocks keep their lines and scroll sideways: confirms, diffs, SQL and plans, the KQL editor, run logs, the terminal, a request's source.
- **Menus** are sorted by one method: groups in one order, an icon each, red last, the Lead in the foot (⌥⌘I). A greyed row says why where its shortcut would be.
- **Confirms** close on an answer only. The verb has the focus; Cancel when something is lost; the field when there is one.
- **Cards**: head and foot of 36, no ×. They close on a press outside or Escape. `Editor`'s card stays 560 wide, over the standard's 480: its table of environments has up to seven columns.
- **A number opens its page** with one click, and says so. Its peek comes after a rest of 600 ms, or with F1. This replaces the single-click peek above.
- **Trace a Request** is the name of the page, since Follow now means following an agent.
- **`null` in Registry's confirm** is the `/dev/null` that `az acr run` needs as its source; the checker only points at the word.
- **Classes**: `late`, `late2`, `gear`, `wd`, `sum`, `lo`, `lo2`, `wm` are styled in the narrow widths only. `spent` was a leftover and `hit2` a hook for the script: both gone.
