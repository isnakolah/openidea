# Canvas source

The documents and scripts behind the screens in `../project/`.

| File | What it is for |
| --- | --- |
| `BRIEF.md` | The brief of round 2: the aims, the hard rules, the look |
| `PLAN.md` | What each screen is for, and who drew it |
| `DESIGNER.md` | How a designer joins the round and what they hand in |
| `FACTS.md` | The story's facts, settled, and the director's calls |
| `KIT.md` | The shared style, parts and script blocks |
| `INTEGRATION.md` | What OpenIDEA has today, and the actions for each kind of thing |
| `NEEDS.md` | What the app must gain to build the designs, and open questions |
| `REVIEW.md` | Both rounds reviewed: what changed and why, what is not seen rendered |
| `reports/` | Each designer's report; `baseline.txt` is the checker's run on round 1 |
| `popups/` | The popup rework, the canvas's second page, with its own brief |
| `check.mjs` | Checks the screens' source (below) |
| `wrappers.py` | Writes the Light boards, `MainVolume` and `AzurePast`, sized from the screen they show |
| `layout.py` | Writes `../project/canvas.json`: rows, sizes, titles |

After a screen's height or title changes, run `wrappers.py`, then `layout.py`.

## Checking

`check.mjs` checks the screens' source, because the canvas runtime fails silently. Plain Node, nothing to install; it never writes.

```sh
node design/azure-view/canvas-source/check.mjs                # every screen, plus canvas.json
node design/azure-view/canvas-source/check.mjs App Map        # only these; add --state '{"ask":"restart"}' to open a dialog
```

- Also: `--props '<json>'` (tweaks), `--dir <folder holding project/>`, `--json`, and `--strict`
  (hex colours, off-scale sizes and a missing theme count as problems). Exit code 1 means problems.
- **Only what is on show is checked.** A closed `sc-if` is not looked into beyond its markup, and
  no handler is called. Run again with `--state` for each menu, dialog and tab. `--json` lists the
  branches that stayed closed under `notRendered`.
- **Problem:** something breaks, or a rule of the format is broken. **Warning:** a count to bring
  down, or a thing to look at. `(light theme only)` means the dark run was fine.
- **Counts.** Words are those in sight for this state, imported screens included, hover text and
  closed `sc-if`s not. Hex colours and font sizes are this screen's own, counted once per repeated row.
- An unclosed `div` is reported where it opens, which can be far from the slip: follow the lines it names.
- `undefined` or `NaN` in a value from `renderVals()` is always a problem. If a log line really
  says it, write that word in the markup.
- `reports/baseline.txt` is the round 1 run, to compare with.
