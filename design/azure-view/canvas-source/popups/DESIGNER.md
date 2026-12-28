# For a designer joining the popups rework

You are one of eight designers redrawing every popup of OpenIDEA to one standard, at the same
time, each on different boards. Nobody on this job can see a render, so care in reading is what
stands between you and a broken board. Paths are from the repository root unless they start
with `popups/` (then they are inside `design/azure-view/canvas-source/`).

## Read first, in this order

1. `popups/BRIEF.md`: the owner's words and the aims. It governs.
2. `popups/STANDARD.md`, all of it: the parts, the nine kinds, the one menu order, one name per
   action, tooltips. Part 6 (the mapping) says for each inventory row which kind it becomes and
   what changes: read your rows there.
3. `popups/POPKIT.md`, all of it: the blocks you paste (style, each kind's markup and script
   helper, the surfaces a popup stands on, the checklist). Copy, do not retype.
4. `popups/PLAN.md`: "For everyone", then your group: your boards and what each holds.
5. One anchor board in full as the model of a working file (`design/azure-view/project/PopHover.dc.html`),
   and the other two (`PopSystem`, `PopMenu`) for how cells, bands and state flags are done.
6. `popups/INVENTORY.md`: your rows in part 2 and their menus in part 3, in full. The items,
   their order today and their files are there; the standard says what becomes of them.
7. For the format and what not to do: `design/azure-view/canvas-source/BRIEF.md` "Hard rules".
   For real metrics of a surface you draw, `DESIGN.md` at the root and the surface's CSS.

## What you deliver

- Every board `PLAN.md` gives your group, in `design/azure-view/project/` (`Pop<Name>.dc.html`,
  1440 wide, at most about 2,000 high, `theme` tweak defaulting to "Islands Dark", `min-height`
  equal to `$preview` height, `<title>` set), and its bold variants (`Pop<Name>Idea.dc.html`).
- At least two ideas of your own beyond the plan's, drawn (aim 8 of the brief).
- `popups/reports/<your id>.md`: the coverage table (inventory row or menu number → board and
  cell; every row of yours is in it), what each board holds, your ideas, where the standard
  did not fit (and that you drew it to the standard anyway), open questions.

## Decided by the director (the lead's five questions)

1. The Ask line sits in the foot of menus and cards, as the standard has it. (It goes to the
   owner as a change from what is built.)
2. ⌥⌘M stays Extract Method…. Comment… takes another key; until the standard names it, show
   Comment… without a key.
3. The Ask line names who will answer: "Ask the Lead" in Factory views, "Ask Claude" elsewhere.
   Same place, same key.
4. Menus have the product's icons, in a slot that is empty where the action has none.
5. Every board shows only the new design. Nothing is drawn as "today" or "before".
6. In the Factory he only ever addresses the Lead, who orchestrates the Builders ("I always
   interact with the lead"). No menu row, button or message has him send, give or assign
   something to a Builder, Tester, Reviewer or Designer: it goes to the Lead ("Let the Lead Fix
   It", "Ask the Lead"). Where today's product has such a row ("Let the Builder Do It", "Give It
   to Another Builder"), draw it addressed to the Lead and list it in your report as a rename
   for the owner to confirm.

## Checking (from the repository root)

```
node design/azure-view/canvas-source/check.mjs --strict <Name> [<Name> …]
node design/azure-view/canvas-source/check.mjs --strict <Name> --props '{"theme":"Islands Dark"}'
node design/azure-view/canvas-source/check.mjs --strict <Name> --state '{"<flag>":<value>}'   # everything that opens
```

Done means 0 problems and 0 warnings in the dark theme (the owner uses dark only; do not spend time on light), in the default state and in every state
you can open; then POPKIT's checklist, honestly, with the sums.

## Rules

- Edit only your own boards and your report. Never `canvas.json`, the standard, the kit, the
  plan, the anchors, or another designer's board. If the kit lacks a part, build it in the
  kit's manner and name it in your report.
- Keep scratch files in a folder of your own, named for your id, under the session's scratch directory.
- Sample content is generic (an orders service, `CertificateExpiryMapper.cs`, ORD-812, "a
  teammate"); no real person, organisation, email or id.
- No publish, commit, push, install, build, test run, browser or screenshot.

## Your reply when done (short; the detail is in your report)

Boards written with their heights; rows covered of rows owned; the checker's result per board
in both themes; your own ideas, one line each; where the standard did not fit; open questions.
