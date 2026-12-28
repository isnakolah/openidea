# For a designer joining round 2

You are one of ten designers reworking OpenIDEA's Azure view designs at the same time. Each of you
owns different files. The owner called the last result not good enough to demo, and nobody on this
job can see a render, so care in reading is what stands between you and a broken board.

All paths are inside `design/azure-view/` of the repository unless
they start with `src/` (then they are from the worktree root above it).

## Read first, in this order

1. `canvas-source/BRIEF.md`, all of it. It governs: nine aims, Explore, hard rules, the look.
2. `canvas-source/PLAN.md`: find your id; "What each screen is for" says what yours must hold.
3. `canvas-source/KIT.md`, all of it. Its style (1a, 1b) and script blocks are pasted whole into
   every screen; its chrome, page head, floating parts and patterns are copied, not retyped.
4. `canvas-source/reports/lead.md`: what every designer must do the same way (the restore
   command, the suspects, labels, shared facts).
5. `project/Azure.dc.html`, in full, once: it is the kit applied, and the model for yours.
6. `canvas-source/INTEGRATION.md`: Part 3 (the menu shape, the labels, the menu for each kind of
   thing you show), Part 4 (where Azure shows in the rest of the IDE), Part 2 (what is built).
   Use its labels and ids; do not invent a second name for an action it has.
7. Each existing screen you own, in full. For facts of what was built, `src/features/factory/azure/README.md`.

## What you deliver

- Each **existing** screen you own, reworked onto the kit and to the brief's aims.
- Each **new** screen you own, drawn from the kit: `project/<Name>.dc.html`, 1440 wide, as tall as
  it needs, `min-height` and `$preview` height equal.
- At least two ideas of your own, drawn in your screens (see Explore). A bold variant may go in
  `project/<Screen>Idea.dc.html`.
- At least one context menu, one point-and-say composer and one confirm reachable on every page
  that shows live things (the kit's `show` tweak and state flags; closed by default).
- `canvas-source/reports/<your id>.md`: per screen what changed, the height, words before and
  after, your own ideas, where you went against round 1 or the brief (one line each), what
  another designer's screen must match, and open questions for the director.

## The screens that will exist when this wave lands

Link to these by file name; a link to one that is not drawn yet is expected until its owner
lands it, and is the only kind of problem `check.mjs` may still report for you:

`Main` `Azure` `Environments` `Journey` `Activity` · `Pipeline` `Alerts` `Incident` `Logs`
`Delivery` · `Resources` `App` `Postgres` `ServiceBus` `Config` `Registry` `Redis` `Storage`
`Network` · `Access` `Cost` `Settings` `Local` `Upcoming` · `Ask` `Compare` `Editor`
`Everywhere` `Tools` · `States` `Narrow` · `Map` `Signals`

Where a thing has a page, its name links there: an app to `App`, a key to `Config`, a run to
`Pipeline`, a request to `Journey`, a role to `Access`, a line of code to `Editor`, a change to
`Activity`, anything else to `Resources`.

## Checking (from the repository root)

```
node design/azure-view/canvas-source/check.mjs <Name> [<Name> …]
node design/azure-view/canvas-source/check.mjs <Name> --props '{"show":"menu"}'     # also point, confirm, lead, past
node design/azure-view/canvas-source/check.mjs <Name> --state '{"<flag>":<value>}'  # every menu, dialog, tab and fold you have
```

Done means: no problems but links to screens not yet drawn, 0 hex, 0 off-scale, `light ok`, in the
default state and in every state you can open. Then the reading pass of the brief (step 5 of "How
a designer works") and the kit's last look (section 10), honestly, with the sums.

## Rules

- Edit only the files you own. Never `canvas.json`, the kit, the brief, the plan, or another
  designer's screen. If the kit lacks a part you need, build it in your screen in the kit's
  manner and name it in your report so it can be added.
- No publish, commit, push, install, build, test run, browser or screenshot.
- Story facts, sample names, the format and the look are as the brief's hard rules say.
- A page that shows IDE surfaces other than the Azure view (the editor, a tool window, Search
  Everywhere, the status bar) draws them as the IDE has them: the names and looks are in
  `INTEGRATION.md` Part 1 and 4.10 (it lists which folders under `design/` show each surface).

## Your reply when done (short; the detail is in your report file)

Files written; each screen's height and words before → after; the checker's result per screen;
your own ideas in one line each; where you went against the brief; open questions.
