# Azure view, round 2: the brief

The governing brief for reworking the Azure view designs. Read all of it before touching a screen.
If `KIT.md` and this file disagree, this file wins on direction and `KIT.md` wins on exact markup.

## What this is

`../project/` holds 22 screens (`*.dc.html`) and `canvas.json`: the Azure view inside OpenIDEA's
factory board. Round 1 drew them and most of it was then built (`src/features/factory/azure/`,
its `README.md` lists what was built and decided). The owner used the built view against a real
system and was not happy with it. Round 2 makes the designs better and brings them up to date,
so the next build starts from something he would demo.

It is **designs only**. No app code changes.

## The owner, in his words

- "heavily integrated with azure, everything I might need as an engineer, devops, well put in a
  beautiful ui, way way more intuitive than any that is currently offered"
- "making the designs intuitive and have details that an engineer building something would need,
  with the color coding and everything … something extra ordinary"
- "when things are a lot in ui, we should anticipate those, you are intelligent enough"
- "it shouldn't scroll horizontally, do the ellipsis thing and provide just enough info for a view"
- "we will need the pim and show the errors better"
- On other canvases: "align things well, not just here everywhere"; of big boxes holding one word,
  "aren't these so big"; "icons with tooltips are preferred"; "not too much wording".
- "I just want to view what is going on and chat with the agent to do this and this."

He is an engineer who runs this system. He wants density with order: the facts an engineer needs,
laid out so the eye finds what is wrong first. He does not want a tutorial on the screen.

## The six aims of this round

1. **What is wrong comes first, healthy things are quiet.** Every page opens with one sentence that
   states the state (status mark, then words) and, when something needs him, the one thing to do.
   Failing and waiting things are listed first and in full. Healthy things fold into one line with a
   count ("9 healthy") that opens on click. A page with nothing wrong is short.
2. **Fewer words, same facts.** Keep every fact an engineer needs: names, numbers, times, versions,
   commands. Cut what explains the interface: subtitles that describe a section, hints, legends
   repeated on every page, sentences that restate a number. A hint that is still needed moves into
   a tooltip (`title`) on the thing it explains. Row and card actions are icon buttons with a
   tooltip and an `aria-label`; a page's primary action and anything that changes Azure keep their
   words (and end in "…" because they ask first).
3. **Aligned and sized to what it says.** One grid per page: section edges, column edges and
   numbers line up across sections. Numbers are right-aligned and tabular. A box is as big as its
   content needs; no large tile for one word. Equal things are equal in size. The 4 px grid, the
   flat type scale and the row and control heights below hold everywhere.
4. **A lot is expected.** Design for the real case: 40 resources, 30 pipelines, 200 config keys,
   long names (`ca-orders-fulfilment-worker-nonprod-eus-001`). Lists fold or page ("Show 12
   more"), a filter appears from about 12 rows, a table has exactly one fill column that clips
   with an ellipsis and carries the full text in `title`, the other columns keep to one line.
   Nothing scrolls sideways, at 1440 or at 1100 wide.
5. **Failure is designed.** A read that fails says what happened in his words and offers the one
   fix: Connect VPN, Activate in PIM…, Sign In to Azure…, or "shared with another team: not
   readable with this sign-in". Azure's own message sits under Details. Empty, loading and
   first-run states exist for every page that can have them.
6. **Both themes, by tokens.** Islands Light is the product's default theme and round 1 was only
   ever drawn dark. Every screen takes a `theme` tweak and draws correctly in both, because every
   colour is a token. No hex outside the token block.

Also wanted, where it fits the screen you own:

- **One agent voice, the Lead, the same on every page.** Any live thing can be pointed at: its
  menu has Open, Copy Name and "Ask the Lead" (the thing is quoted in the Lead's window). Where the
  Lead has a read on what is on the page, it shows as one line under the headline with the action
  it proposes; the long form lives in the Lead's window. No second agent, no "AI" badge, no
  sparkle icons.
- **Looking is free, changing asks.** Every change opens the confirm that shows the exact `az`
  command, what it does and how to undo it. Secret values are never shown, copied or sent to the
  Lead: names, versions and dates only.

## Added by the owner during the round (these rank with the six aims)

"now lets make it better, more user friendly with more context actions and very very integrated
to our project, as much as possible, and cover all things in the design, all of it"

7. **Context actions on every live thing.** Anything that names a real thing (an environment, an
   app, a revision, a replica, a run, a stage, an alert, a role, a key, a queue, an image, a log
   line, a request, a cost line, a ticket) answers to a right-click and to Shift+F10 with the same
   menu shape: what it opens, what it copies, what you can do to it, then Ask the Lead. The same
   action has the same name, place and shortcut wherever it shows. The most used one or two also
   sit on the row as icon buttons on hover or focus. `INTEGRATION.md` lists the actions per kind
   of thing: use those names, do not invent others. Show at least one such menu open on every
   screen you own (a state flag, off by default, so the board reads clean and the menu shows in Play).
8. **Part of OpenIDEA, not a portal inside it.** A thing in Azure links to the thing in the project
   it comes from, and back: a failing request opens the line that threw in the editor; a config
   key shows where the code reads it; a resource opens the infra file that declares it; a
   pipeline run opens its YAML, its commit, its pull request and its ticket on the board; a
   Postgres server opens in the Database tool window; a failed request can be sent again from
   Endpoints or reproduced locally in the debugger; every command runs in a terminal tab; Search
   Everywhere and Find Action find Azure things and actions; the status bar and notifications
   carry what needs him. Use the IDE's own windows, names and patterns for all of it
   (`INTEGRATION.md` has the real names). Nothing opens the system browser.
9. **Everything is covered.** Every kind of resource the system has, every state a page can be in,
   and every place the view touches the IDE has a screen. New pages this round: Resources (the
   whole inventory), Logs, Activity, Redis, Storage, Network, the states board, the context
   actions board, Azure in the editor, Azure across the IDE (search, status bar, notifications),
   and the tool window hand-offs. If a kind of thing in your area has no place yet, give it one
   and say so in your report.

**User friendly** means, concretely: he never has to remember where something is (search finds
it, every name is a link); he never has to read a paragraph to know the state (mark, word,
number); he never has to guess what a button will do (a change shows its command first); he
never loses his place (opening a thing keeps the page, Back returns to it, focus returns to
where it was); and the next useful step is always one click from what he is looking at.

### Navigation (the Azure tabs row, the same on every page)

System · Environments · Resources · Pipelines · Alerts · Logs · Access · Cost, then search (an
icon button that opens Search Everywhere on its Azure tab), the VPN state, the live clock with
Pause, and the gear for settings. Counts sit on the tabs that have something waiting. A page
that is not a tab shows under its tab with a breadcrumb: Resources › Container App `api`,
System › Activity, System › Follow a request, Azure › Incident. At a narrow width the tabs that
do not fit go under a More button, as the IDE's own tabs do.

## Explore (the owner, later in the round)

"but we are not limited to that, please explore, be creative and play around with things"

The aims above are the floor, not the ceiling. He wants to be surprised by something better than
he could have asked for. So:

- **Bring ideas of your own.** On the screens you own, draw at least two things that neither round
  1 nor this brief names and that an engineer would miss once he had them. Draw them properly,
  inside the real screen, not as a note.
- **You may reshape a screen.** If a page would be better as something else (a timeline instead of
  a table, a diff instead of two lists, the map instead of a list), make it that. Keep the facts
  and the working controls; the layout is yours.
- **One bold variant is welcome.** If you have a daring take that might be wrong, draw it as a
  second board named `<Screen>Idea.dc.html` and say in one line what it bets on. The mainline
  screen stays sound.
- **The owner's favourite way of working, from another project of his:** "I can just play, pause
  and click something for the agent to fix, or I have an opinion on." Look, play time, pause,
  point at a thing, say what you want. The agent does the handwork; the tool's own controls are one
  click down. Carry that into Azure wherever it fits.

Seeds, to take, twist or beat. None is required, and the list is not the limit:

- **Play the system.** Time is a control of the whole view, not of one page: play the morning at
  speed and watch the map, the numbers and the lists change; pause; drag back. Every page can be
  seen "as of 10:37", with one way back to now.
- **Point and say.** Point at anything live and a small composer opens right there, with the thing
  quoted, instead of sending him to a side window. The Lead's answers can sit on the thing as a
  margin note.
- **Suspects.** When something breaks, the changes that landed just before it (a release, a config
  key, a flag, a migration, a scale rule, a role) are lined up and ranked, each one click from
  its diff and its undo.
- **Compare anything with anything.** Dev against nonprod, now against 10:30, this revision
  against the last good one: one diff of image, config, flags, secret versions, scale, network
  rules, roles and migrations. "Why does it work in dev?"
- **Is it live?** In the editor, any line or commit says which environments run it, since when,
  and how it behaves there (calls, p95, failures).
- **What will hurt next.** A strip of what is coming: a certificate that expires in 12 days, a PIM
  role ending, a budget forecast to break on the 29th, a secret due for rotation, a quota at 80%.
- **Heartbeats.** A 24-hour state strip on every row that names a live thing, so health reads at
  a glance and a blip at 03:00 is visible without opening anything.
- **You are here.** A small map on every resource page showing the thing and its neighbours;
  click a neighbour to go there.
- **Preview a change.** Before a change runs, show what it will do: the diff, who is on it right
  now (requests a minute), what it costs, how to undo. A traffic split you drag between revisions
  with each one's failure rate beside it.
- **Swap in my machine.** Run one service locally and put it into nonprod's map in place of the
  deployed one, for his requests only.
- **Watch.** Pin any number or thing to the band on the board or to the status bar.
- **A release's report card.** What each release did to failures, latency and cost, before and
  after, on the ticket.

Explorations must still obey the hard rules below (story facts, sample names, the format, the
look, changes ask first, secret values never shown) and must not make the plain case harder: the
state and the next step still read at a glance.

## Hard rules

- **The story stays.** One system (Orders), one morning, the same facts on every screen: ORD-812
  merged, api revision `r-0f3a2` went live in nonprod at 10:41, about 212 failed requests (3.1%),
  the cause is the empty `Certificates:Issuer` key emptied by run #51941 from PR 8837, 2 dead
  letters, 4 alerts from 3 rules, 4 things waiting for him, now is 10:58. Do not invent new
  incidents, numbers or names that contradict another screen. New sample data (for volume) uses
  the same naming style.
- **Sample names only.** No real company, person, tenant, subscription id, GUID or email. The
  names in the files are already generic: keep that.
- **Keep what works.** Every handler, state and link that works today still works after your
  change. Do not turn a working control into a picture. Links between screens are plain
  `<a href="Other.dc.html">`.
- **The format** (the canvas runtime fails silently on each of these):
  - Keep `<script src="./support.js"></script>` and the `<x-dc>` / `<helmet>` / script skeleton.
  - `{{ path }}` is a dotted lookup into what `renderVals()` returns, never an expression. Compute
    in `renderVals()` and expose by name.
  - `<sc-if value="{{ x }}" hint-placeholder-val="{{ true }}">`, `<sc-for list="{{ xs }}" as="x"
    hint-placeholder-count="3">`: always with the `hint-*` attribute.
  - Events are whole-value attributes: `onClick="{{ item.pick }}"`.
  - Close every non-void element, quote every attribute. Real `<button>`, `<a href>`, `<input>`
    with a label; never `onClick` on a `div` or `span`. Icons are inline SVG in `currentColor`,
    never emoji. An icon-only button has `aria-label` and `title`.
  - No network except the Google Fonts link. No `iframe`. No global key handlers.
  - A screen is a PAGE: fluid root, no fixed px width, `min-height` equal to its board height.
  - `data-props` is single-quoted JSON. `$preview` is the board's `w` × `h`.
- **Do not touch** files you do not own, `canvas.json`, anything outside `design/azure-view/`.
  Do not publish, commit, push, install, build or open a browser. Checking is by `check.mjs` and
  by reading (below).

## The look (OpenIDEA's design system, `DESIGN.md` at the repo root)

A quiet workbench: rounded islands (10 px) on a grey frame with 6 px gaps, tonal steps instead of
shadows, one blue accent. Shadows only on things that float (menus, popovers, dialogs).

- **Type:** Inter for UI, JetBrains Mono for code, names of resources and numbers that are ids.
  Sizes are 11, 12, 13 and 15 px and nothing else (round 1 has 10, 10.5, 11.5, 12.5, 14, 16, 17,
  18 and 22 in places: bring them onto the scale). Emphasis is weight 600 or stronger ink, not size.
- **Metrics:** rows 24 px, fields and buttons 28 px (small 24), tabs 28 in a 38 bar, tool window
  header 40. Gaps from 2, 4, 6, 8, 12, 16. Radius 4 for controls and rows, 6 for chips, tabs and
  toolbar buttons, 8 to 10 for popups, 10 for islands. Nothing rounder than 10.
- **Buttons:** one filled primary per page at most. Secondary has a 1 px inset frame. Toolbar and
  row actions are icon buttons, 24 px, no frame until hover.
- **State is never colour alone:** the six status marks with their word. Healthy, Failing, Waits
  for you, To watch, Deploying, Not yet. No other state vocabulary, no made-up shapes.
- **Not a web app:** no big rounded cards, no airy whitespace, no gradients, no left-border cards,
  no decoration. Every hue other than the accent means status, VCS, diff, syntax or a chart series.

### Tokens, both themes

Every colour in a screen is a `var(--token)`. The token block is identical in every file and is
given in `KIT.md`; copy it, do not retype it. Values come from `src/styles/tokens.css`
(dark at `:root`, light at `:root[data-theme="light"]`). The ones round 1 used:

| Token | Islands Dark | Islands Light |
| --- | --- | --- |
| `--bg-frame` | `#26282c` | `#e9eaee` |
| `--bg-island` | `#191a1c` | `#ffffff` |
| `--bg-elev` | `#212326` | `#f7f8f9` |
| `--bg-popup` | `#26282c` | `#ffffff` |
| `--bg-hover` | `#ffffff17` | `#00000012` |
| `--bg-pressed` | `#ffffff29` | `#00000020` |
| `--bg-selected` | `#2a4371` | `#d0dffe` |
| `--border-content` | `#33353b` | `#dddfe4` |
| `--border-strong` | `#40434a` | `#d1d3d9` |
| `--fg-strong` | `#dfe1e5` | `#000000` |
| `--fg` | `#d1d3d9` | `#000000` |
| `--fg-secondary` | `#9fa2a8` | `#5f6269` |
| `--fg-muted` | `#8c8f95` | `#6c707e` |
| `--fg-faint` | `#5f6269` | `#9fa2a8` |
| `--accent` | `#3871e1` | `#3871e1` |
| `--link` | `#71a1fe` | `#2f5eb9` |
| `--danger` | `#f57e84` | `#c54e58` |
| `--warning` | `#d59637` | `#a56906` |
| `--success` | `#6db083` | `#338555` |
| `--info` | `#548af7` | `#3871e1` |

Anything else a screen needs (syntax colours, feedback fills and borders, chart series, the
environment chips, the Lead's mark, shadows) becomes a token in the kit with a value for both
themes, taken from `tokens.css` where one exists (`--syn-*`, `--bg-feedback-*`,
`--border-feedback-*`, `--shadow-popup`). Tints are `color-mix(in srgb, var(--token) N%, transparent)`,
not a new hex. White text on the accent is `var(--on-accent)`.

The theme is a tweak: `data-props` declares
`"theme":{"editor":"enum","options":["Islands Dark","Islands Light"],"default":"Islands Dark"}`,
`renderVals()` returns `theme: (this.props.theme ?? 'Islands Dark') === 'Islands Light' ? 'light' : 'dark'`
(a bare `light` or `dark` passed by an importing screen also counts), and the root is
`<div class="ide" data-theme="{{theme}}">`. Colours computed in `renderVals()` are returned as
`var(--token)` strings, never hex, so they follow the theme.

## What was built and decided since round 1 (the designs must now say the same)

- Settings live in `.openidea/azure.toml`, not in `workflow.toml`. **Find Environments** reads the
  subscriptions and proposes one environment per subscription or per environment word in the
  resource group names.
- The **rewind** is one control: an activity graph you drag (requests and failed requests per
  5 minutes), with Earlier and Later jumping to marks, peaks and where failures start.
- **Pipeline actions:** Run Pipeline… on a branch, Run Again on the same commit, Cancel Run, Retry
  a failed stage, Run Again for a stage that succeeded (on hover or focus). A stage that maps to a
  prod environment makes the confirm say so.
- **A failed read says what to do:** behind a network rule → Connect VPN (the system's VPN, it
  reads again once up); a missing role → Activate in PIM…; an ended sign-in → Sign In to Azure…
  Azure's words are under Details.
- **PIM for Groups** needs its own one-time sign-in in the browser (the Azure CLI's token cannot
  ask for it). Activating asks first, then says to run `az login` again and wait a few minutes.
- **Config:** feature flags show as their name and On/Off. An environment whose store has no keys
  shows "no keys" in its header and a dash in its cells; it does not count as Missing.
- **No sideways scrolling:** one fill column per table, ellipsis and tooltip. Revision and replica
  names show only their own part. Alert rules copied per environment share one row.
- **Volume:** resources fold by kind (more than 3 fold), the activity feed pages 14 at a time,
  config keys get a filter from 15, settings groups a filter from 12.
- Azure waits (approvals, fired alerts, PIM roles ending within 15 minutes) show but do not block.
- **Redis and Storage** have pages in the app and no screen on the canvas yet.
- A registry and a Service Bus namespace shared with another team are not readable with his
  sign-in; the page says so.

## How a designer works

1. Read this file, then `KIT.md`, then each of your screens **in full**. Read
   `src/features/factory/azure/README.md` for the facts of what was built.
2. Write down, per screen, what is wrong against the six aims before changing anything. Be
   concrete: which sentence goes, which list needs a fold, which columns do not line up.
3. Rework the screen with targeted edits. Rewrite a section when its structure is wrong; do not
   rewrite a whole file for style. Apply the kit: token block, theme, chrome, shared classes.
4. Run `node design/azure-view/canvas-source/check.mjs <Name> …` from the repo root until it
   reports no problems for your screens. It parses the screen, runs `renderVals()` and resolves
   every hole, list and import, and counts words, off-scale sizes and hex colours.
5. Do the reading pass, because nobody can see a render: go through the markup the way a browser
   lays it out. For each row add up widths against 1440 minus the chrome (and think of 1100); for
   each text block work out how it wraps; check that nothing is clipped, overlaps or is left
   empty; check the light theme by reading every colour as its light value (dark-on-dark and
   white-on-white are the usual faults). Set the root's `min-height` and `$preview` height to what
   the page now holds.
6. Write `canvas-source/reports/<your id>.md`: per screen, what changed (short list), the new
   board height, the word count before and after from `check.mjs`, what you challenged or left
   for the director, and anything another designer's screen must match.

Lead with the best screen you can form, including ideas this brief does not name, as long as they
serve the six aims. Say in your report, in one line each, where you went against round 1 or
against this brief, so it can be overruled.
