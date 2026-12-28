# Azure view: the reviews

Two rounds of designs, reviewed. It replaces the round 1 board `Review`.

## Round 1

The board as it was, before round 2. "Needs" is now `NEEDS.md`; "Colour code" is `Signals`.

Every board looked at as one product: what was wrong, what changed, what is still open. 14 fixed, 3 to build, 3 wait for you, 2 rules.

### One voice

Who speaks on these pages.

| Mark | What was wrong | What it is now | Where |
| --- | --- | --- | --- |
| Fixed | A separate “Claude’s read” panel spoke beside the Lead, with its own name and colour | The Lead’s window, the same on every page. Asking about a thing opens it with the thing quoted | System, Journey, Environments, Ask, Main, Incident |

### Looks like the IDE

The live factory is the reference.

| Mark | What was wrong | What it is now | Where |
| --- | --- | --- | --- |
| Fixed | The card was a redraw, not the card that is live | Rebuilt from Card.tsx and card.module.css. The only addition is the Azure chip after the PR | Main |
| Fixed | Made-up shapes for state: diamonds, rings, polygons | The IDE’s status marks with a word: Healthy, Failing, Waits for you, To watch, Deploying, Not yet | Colour code, Map, System |
| Fixed | Each page had its own header, and some tabs went nowhere | One work bar and one Azure tabs row on every page. Cost is live, settings sit behind the gear | System, Environments, Pipelines, Alerts, Access, Cost |
| Fixed | Code, SQL and plans in plain grey text | Editor syntax colours in code views, SQL, HTTP and query plans | Journey, Postgres |
| Fixed | Explainer tiles on the Ask board | Removed. The board shows the menu on a live thing and the hand-off to the Lead | Ask |
| Fixed | Big empty areas below the content | Every board is as tall as what it holds | System, Environments, Journey |

### One story

The same facts everywhere, at 10:58.

| Mark | What was wrong | What it is now | Where |
| --- | --- | --- | --- |
| Fixed | Counts disagreed: 41 vs 212 failures, 3 vs 2 dead letters, different run numbers | One story: PR 8841, runs #51938 and #51941, about 212 failures, 2 dead letters | System, Delivery, Pipelines, Alerts, Service Bus |
| Fixed | Needs you listed different things on different pages | The same 4, in the same order, wherever it shows | System, Environments, Main |
| Fixed | Delivery began with a Build stage that says nothing after merge | Stages start at Merged, where the card already is | Delivery |

### Safe changes

Looking is free, changing asks.

| Mark | What was wrong | What it is now | Where |
| --- | --- | --- | --- |
| Fixed | PIM could be activated but not ended | Deactivate… with a confirm that shows the exact command | Access |
| Fixed | Restore and roll back looked like ordinary buttons | They end in “…”, ask first and show the exact az command | System, App, Config, Incident |
| Rule | Secret values on screen | Names, versions and who changed them. Never a value, never copied, never sent to an agent | Config, App, Local |
| Rule | Fixing data straight in the database | No DDL from the IDE: the Lead has a migration written on the ticket | Postgres |

### Calm and live

Moving things can stop.

| Mark | What was wrong | What it is now | Where |
| --- | --- | --- | --- |
| Fixed | The map moved all the time | Pause stops it, and reduced motion is respected | System, Map |
| Fixed | Links went to the browser | Every link opens a part of OpenIDEA. A dotted link says where in a popover | System, Journey, Config |

### Still open

Before or while building.

| Mark | What was wrong | What it is now | Where |
| --- | --- | --- | --- |
| Waits for you | Islands Light has not been checked | Dark comes first. Every board needs a light pass before it is built | Needs |
| Waits for you | Changes to prod | Asking may not be enough: a second person or a change window? | Environments, Settings |
| Waits for you | How often to refresh | Metrics every few seconds cost little; Log Analytics queries cost more | Settings |
| To build | Narrow windows | The band at a small window size, and the Lead’s window docked at its narrowest | Main, System |
| To build | Keyboard | Shift+F10 opens the menu on any live thing; focus goes back to it when the Lead’s window closes | Ask |
| To build | Long translated strings | Tabs, chips and stage names in zh must not break the rows | Environments, Delivery |

### Where every click goes

Nothing opens the browser. Each path below was a link on a board.

| From | To |
| --- | --- |
| The Azure chip on a card | That ticket in the band |
| A stage in the band | Azure › Environments |
| A failing request | Follow one request |
| A node on the map | Its page: api, Postgres, Service Bus… |
| A firing alert | Incident mode |
| A hop in the trace | Its resource page |
| Run it on my machine | Your machine vs nonprod |
| Right-click anything live | Act on it, or ask the Lead |
| A gate that waits | The approval in Pipelines |
| A config or secret name | Config and secrets |
| A digest | Registry |
| The PIM role | Azure › Access |
| The gear | Azure settings |

### Checks before it is built

From the contributor guide, for every screen.

| Mark | Check | What |
| --- | --- | --- |
| To build | Islands Light and Islands Dark | Each screen in both themes; tokens only, no hex in components |
| To build | Small window and narrow tool windows | The band, the Lead’s window and the tabs row at their narrowest |
| To build | Keyboard and focus | Everything works from the keyboard; focus lands somewhere sensible |
| To build | Icon buttons | An aria-label and a tooltip on each |
| To build | Text catalog | Every string in en.json and zh.json |
| Waits for you | A maintainer’s decision | A new work view changes navigation: label it needs-decision first |

## Round 2: what changed and why

The round's aims are in `BRIEF.md`: what is wrong comes first, fewer words, one grid, volume, designed failure, both themes, context
actions, part of the IDE, everything covered. Each screen below has what changed, the designer's own ideas, and where it went against
round 1 or the brief. The reports in `reports/` have the detail. Every page also got colour tokens for both themes, and a menu, a composer
and a confirm in reach.

### The system, live

- **Main** (the board). The band takes several live tickets, pins, and a chip with its own menu; `MainVolume` shows it with 14 live tickets.
  Ideas: Lands next (cards about to reach a failing nonprod). Against: it did not lose words, and its primary is Restore Issuer…, not Let the Lead Fix It.
- **Azure** (System). State, one action and the Lead's line come first; time is one control for the whole view. Ideas: suspects are
  tested, not just listed; Catch Me Up; Coming up starts with the trap. Against: the Lead's window starts closed, the log query moved to
  `Logs`, and a heartbeat is only on alert rules.
- **Environments.** Three cards became one table with the gates between the boxes, plus drift between the repo and Azure. Ideas: Ready for
  prod?, and drift that closes both ways. Against: three equal fill columns, and the waiting bff comes before the failing api.
- **Journey** (follow a request). One table of steps with the last good trace beside each. Ideas: Play the Request; one red line from the empty Issuer
  to where it threw. Against: the row of hops is gone, the comparison starts on, and two log times moved to fit their steps.
- **Activity** (new). Who changed what, on one lane per environment, with the diff at the side. Ideas: what each change did to the
  failures; By Hand. Against: an undo has its own name, not "Undo This Change…".

### Run and react

- **Pipeline.** 30 pipelines, six in full and the healthy ones folded, with every built action. Ideas: a stage is judged after it lands;
  runs on one clock with the errors. Against: the api's prod stage is held by the Lead, and runs start with `az pipelines run`.
- **Alerts.** Firings sit under their cause; one row per rule for three environments. Ideas: try another limit over 30 days; what no rule
  saw. Against: one prod firing moved to 18 December to fit "7 days without an alert".
- **Incident.** Now, Tried and Next on top; timeline and log are one list; the write-up fills as it goes. Ideas: steps check themselves; play
  it back. Against: resolving keeps the holds (the build releases them), and replay runs the project's pipeline.
- **Logs** (new, a tab). Words or KQL, a chart or a table, live lines, saved queries. Ideas: try the alert before making it; new kinds of
  lines first. Against: the filled button is Run, in the query row.
- **Delivery.** The picked stage leads; the release has a report card. Ideas: Way back (what can be undone); If it went to prod now.
  Against: round 1 said the release takes the failure to prod; prod has an Issuer, so the confirm now says so.

### Each resource, one page

- **Resources** (new, a tab). 38 resources in nonprod, what is wrong in full, each healthy kind one line. Ideas: a heartbeat per kind; Side by Side
  sorted by what differs; the infra file of each. Against: a firing rule is a healthy rule.
- **App.** Revisions, small charts, what changed, replicas, log. Ideas: a split that says what it will do; the repeated error as one line.
  Against: no number tiles, and prod changes are greyed, not explained in a dialog.
- **Postgres.** Queries by total time, migrations per environment. Ideas: the plan as one diff; what it would do in prod. Against: no
  filled button, and the query console moved to the Database tool window.
- **ServiceBus.** Messages that fail come first. Ideas: a countdown to when each dies; would a replay pass today. Against: replay warns and
  is not blocked, and the namespace is To watch, not Failing.
- **Config.** 143 keys, differences first, what comes next at the top of a key's history. Ideas: As of 10:36; "looks like a rename". Against: 53 words over budget.
- **Registry.** Images by digest with where each runs. Ideas: an image's way to prod in minutes; a clean-up that shows its result first.
  Against: no filled button on prod's page, and a nonprod clean-up is marked prod, because prod pulls from it.
- **Redis** (new). Healthy, so short. Ideas: what each app loses if it goes; the line of code that writes each prefix. Against: the bff
  uses it, not a worker.
- **Storage** (new). A clean-up rule that never ran, first. Ideas: a dry run of the rule; growth beside the line it should have followed.
- **Network** (new). A picture of who reaches what. Ideas: pick who is asking; four tests in order. Against: reached is a tick or a cross,
  not one of the six marks, and the page is its own map.

### Access, cost, settings

- **Access.** One list of roles on a time axis, and what a missing role blocks. Ideas: one access table that turns round; the hours drawn
  before asking. Against: Rotate… became Replace…, by federated sign-in.
- **Cost.** Four cards became four rows, one chart, savings with their command. Ideas: try a saving; cost per 1,000 requests; what a release
  costs a day. Against: no "today so far", because Azure has not booked today.
- **Settings.** The form and `.openidea/azure.toml` side by side, and first run. Ideas: a line lights its field; team settings apart from personal ones; what this can read.
  Against: fields the loader refuses are gone.
- **Local.** What differs, replay, services folded. Ideas: Swap in my machine, previewed on the map; the repro travels with the fix. The swap
  says what it needs before it is offered.
- **Upcoming** (new). 30 days as a timeline. Ideas: act by, not expires on; the freeze crosses every row; play ahead.

### Part of the IDE

- **Ask.** A catalogue of 11 kinds, with menu and composer open in the page. Ideas: point at two things; the answer stays on the thing.
  Against: menu and composer start open, and it is over the word budget.
- **Compare** (new). One table for any two sides. Ideas: on purpose or not; Test Each on My Machine. Against: it sits under Environments, not on a tab.
- **Editor** (new). A line that throws, a key's values, is it live, infra lenses. Ideas: As it runs in; the last failure's values in the line.
- **Everywhere** (new). Search, Find Action, status item, notifications. Ideas: Coming today; a pinned number. Against: the PIM notice is
  listed for later, not a balloon.
- **Tools** (new). Terminal, Database, HTTP Client, Debug, Commit, Pull request. Ideas: Send to All; Try Dev's Value; Aftercare. It is over the word budget.
  None of these three has a time control or the Lead's line.

### Every state, and the parts

- **States** and **StatesEmpty** (new). 19 states on two boards, each with a fix that works. Ideas: a failed read keeps its last answer with its time;
  the closest name when nothing matches. Against: no Lead's line in the frames.
- **Narrow** (new). The view at three widths: tabs go under More below 1000 and again below 880. Only the lead designer's screens have these rules so far.
- **Map.** One list of boxes, both themes, a menu per box, and it follows the time. **Signals.** The kit in both themes, without explanations.
- **AzureIdea** (new). Lanes of time in place of the map. It bets that the user thinks in time; it loses who calls whom.
- **The Light boards**, `MainVolume` and `AzurePast` are wrappers written by `wrappers.py`.

### What became of round 1's open items

- Islands Light: drawn, by tokens, in every screen. Not seen rendered.
- Narrow windows: drawn on `Narrow`; other screens need the kit's newer rules pasted in.
- Keyboard: every menu is drawn for Shift+F10; focus is for the build. Long translated strings: not covered.
- Changes to prod and how often to refresh: still open (`NEEDS.md`, section 8).

## Decided by the director

From `FACTS.md`:

- A page's one filled button is the remedy of the thing on that page: Restore Issuer… on System, `Config` and `Main`, Move Traffic…
  on `App`. Where the remedy is a file in the repo, it is Let the Lead Fix It, and the stopgap sits in the menu.
- Resolving an incident keeps its holds and lists them, each with its own release.
- After Connect VPN, every read that failed behind the network rule reads again, on every page. Nothing else reloads.
- The VPN choice, notices and quiet hours stay on this machine, not in `azure.toml`.
- `Network` may answer for the api, the bff and Pipelines, saying which answers were tested and which are worked out.
- `Editor`, `Everywhere` and `Tools` have no time control and no "Tell the Lead…". `Settings` has no time control.
- On `Tools` the restore has just run; nonprod still fails there until the api's next refresh.
- Sample prices and command output are samples. The build checks them.
- The Lead may see settings. It never sees a secret's value, a Key Vault reference's target value, or a dead-letter body.
- "Swap in my machine" is an idea that needs support in the app being run, and a tunnel. The page says so first.

From `reports/lead.md`:

- The Lead's window is closed by default and remembered. "Tell the Lead…" is in the Lead's line on every page.
- The past blocks changes, except Restore to This Time… (asks first) and Compare with Now. A suspect's name goes to the minute before it
  landed.
- The app remembers when the user last looked. Two rows of chips stay. The light comment colour stays.
- `Map` keeps its links for when an importer passes no functions.

## Not seen rendered

Nobody on this round could see a render. Everything was checked by `check.mjs`, by calling handlers in Node, and by reading. Look at these first:

- **Widths and heights are sums**, from estimated text widths. A wrong one shows as clipped text, a wrapped row, or empty space under a page.
- **Islands Light** was checked by reading each colour as its light value.
- **A full page imported by a wrapper** (the Light boards, `MainVolume`, `AzurePast`). The pages are fluid. If the canvas puts an
  imported screen in a box that shrinks to its content, the page will be narrower than its board. Only the small `Map` was imported in round 1.
- **Functions passed through an import.** `Azure`, `Main`, `Ask` and `Narrow` give `Map` its `ask`, `plan` and `pin`. If the canvas drops functions, the
  map's menu falls back to links, and Pin to Band only closes the menu.
- **`value` on a `<textarea>`**: the KQL editor on `Logs` relies on it. No round 1 screen does.
- **Dragging**: Rewind, the charts that set the time, traffic splits and alert limits. Their handlers ran in Node, with no pointer.
- **Playing** (the morning, a request, an incident, the days ahead) was not watched over time.
- **Keyboard and focus**: where the focus lands after a menu, dialog or composer closes.
- **Long strings, and a window under 700 px**, were not drawn.
