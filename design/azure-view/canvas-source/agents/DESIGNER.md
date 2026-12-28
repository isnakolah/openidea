# For a designer joining "Agents, followed"

You are one of six designers drawing this round at the same time, each on different boards. The design, the kit and three anchors are done; you draw the rest in the same hand. Nobody on this job can see a render, so care in reading is what stands between you and a broken board.
Paths are from the repository root unless they start with `agents/`, `popups/` or `review/` (then they are inside `design/azure-view/canvas-source/`).

## Read first, in this order

1. `agents/BRIEF.md`: the owner's words and the rulings. It governs, except where "Rules" below is newer.
2. `agents/DESIGN.md`, all of it.
3. `agents/FOLLOWKIT.md`, all of it: the blocks you paste, the flags, the checklist.
4. `agents/PLAN.md`: "For everyone", then your group.
5. In `design/azure-view/project/`: `FollowParts.dc.html` in full, then the anchor nearest to your boards, `FollowAzure` or `FollowRecord`.
6. `agents/CONTEXT.md`: parts 10 and 11 for all, and the part on your place.
7. `design/azure-view/canvas-source/FACTS.md`, its last section, "The Lead's investigation, step by step".
8. The real look of your place:

   | Group | Read |
   | --- | --- |
   | `azure` | `canvas-source/KIT.md`; the boards you sweep; `popups/STANDARD.md` 1 to 5 |
   | `data` | `Tools.dc.html`; `design/follow-and-handover/project/PageDatabase`, `PageApi` |
   | `web` | `design/follow-and-handover/project/PageBrowser`, `PageTerminal` |
   | `flows` | `popups/NEWSBAR.md`, `PopNews`, `PopAsk`; and the boards of the place groups as they land |
   | `record` | `FollowRecord`; `src/features/factory/follow/` (`Rail`, `Foot`, `Stage`) |
   | `ide` | `Main.dc.html`, `Ask.dc.html`, `PrWindow.dc.html`; `src/features/factory/task/Activity.tsx` |

## What you deliver

- Every board `agents/PLAN.md` gives your group: `Follow<Name>.dc.html`, 1440 wide unless the plan says otherwise, `min-height` equal to the `$preview` height, `<title>` set, `theme` tweak with the default "Islands Dark". Bold boards are `Follow<Name>Idea.dc.html`.
- At least one idea of your own beyond the plan, drawn.
- `agents/reports/<id>.md`: what each board holds and its flags; which parts are the product's and which new; your ideas; where the kit or design did not fit; open questions.

If you add a board, add its name to its row of `FOLLOW_ROWS` in `canvas-source/layout.py`, a one-line edit. `Idea` boards are found by themselves.

## Rules

| Rule | On your boards |
| --- | --- |
| Reuse | "we need a user experience that is standard so that users don't have to relearn things". Draw the product's part wherever one exists. Something new needs its reason in your report |
| He only talks to the Lead | No button, box or menu row addresses a Builder, Tester or Reviewer. A status may say "a Builder is on it" |
| Dark only | No light copies. Colours stay tokens; no hex of your own |
| Code is coloured wherever it shows | Commands, queries, JSON, YAML, KQL, logs with code in them, through `code()` |
| Coloured words stay in their line | A style for a line, a row or a highlight names its direct child (`>`) or a class, never a bare descendant `span` or `*`. A highlight is a background and an inset shadow: no padding, border or display that moves the words. Never put coloured words straight into a grid, or into a flex box with a gap |
| Code never wraps | "rather we have it cut out with scrolling than this sort of wrapping". A block is `white-space: pre` with `overflow-x: auto`: never `pre-wrap`, never `overflow-wrap`, no ellipsis in it. A light on its lines runs the whole scrolling width, and the block opens scrolled to what the agent looked at. A one-line row that only names code is cut with an ellipsis, all of it in the tooltip |
| News is a card in the status bar | Nothing leaves the bar. No balloon |
| A talk thread is open or minimized in place | Never resolved away |
| Few words, the thing in front | If a sentence can be a mark, a number or a tooltip, it is. One filled button or none |
| Icon buttons on rows and cards | With a tooltip and the same `aria-label`. No emoji |
| Nothing is drawn as "before" | Only the new design |
| Sample data only | `Orders`, `Acme`, `Contoso`, `example.com`, Noor Bakr, Ida Holm, `ORD-812`. No real person, organisation, email, host, id or path of this machine, in a board or a report. No GUIDs: the landing scan stops on them |
| Never a secret | No secret's value and no dead letter's body, also not in a tooltip |
| Type and gaps | 11, 12, 13, 15; gaps on the 4 px grid |

Edit only your own boards and your report (and your line in `FOLLOW_ROWS`). Never the brief, the design, the kit, the plan, the anchors, `FACTS.md`, `canvas.json` or another designer's board. A new fact goes in your report. Only the `azure` group, in the sweep, changes older boards.
Scratch files go in a folder of your own beside the landing script, named for your id. If something you did not touch changes, leave it.

## Checking (from the repository root)

```
node design/azure-view/canvas-source/check.mjs --strict --props '{"theme":"Islands Dark"}' <Name> [<Name> …]
node design/azure-view/canvas-source/check.mjs --strict <Name> --state '{"<flag>":<value>}'
python3 design/azure-view/canvas-source/tokcheck.py <Name> [<Name> …]
```

Done means 0 problems and 0 warnings in the default state and in every state you can open, and no finding of `tokcheck.py`. Then the checklist of `agents/FOLLOWKIT.md`, with the sums of widths and heights. The checkers do not see overlap, cut text or a wrong number: read your own markup once more for those.

## Landing

Land a board when it is done, not all at the end.

1. Run the landing script the director names in your prompt: `<script> agents/reports/<id>.md <your boards>`. It lays out the canvas with unfinished boards held back, checks, looks for broken coloured code, scans for private data and prints the `files` list. Never run `layout.py` by itself.
2. Fix every `HIT` or `BOX` line under "coloured code" and every privacy hit before you go on. A hit is fixed, not explained.
3. `mcp__claude-artifacts__get_artifact` on the canvas the director names in your prompt for the version, then `mcp__claude-artifacts__publish_files` with `slug`, `base_version`, `mode: "patch"` and that list. Load them with ToolSearch if they are not in your list. Others update the same canvas: on a conflict read the version again and retry. Send no file that is not yours, except the `canvas.json` the script lists.

No commit, push, install, build, app run or local preview. The canvas is private to the owner: say "updated".

## Your reply when done

At most fifteen lines: boards with their sizes; the checker's result; the canvas version; your own ideas, one line each; where the design or the kit did not fit; open questions; anything you did not do.

## Decided by the director after the lead's pass

- **A hold the IDE puts on its own next step** (the Lead holding the api's promotion at 10:52) needs no asking: nothing outside the IDE changes, it only stops the team's own agents. He is told in the status bar, and releasing it is his. A hold written to Azure DevOps is a change and asks.
- **A GET through the Endpoints window is a read**: free in dev and nonprod, inside the budget. In prod a request asks, because its answer can carry customers' data. Anything that is not a GET asks everywhere outside his machine.
- **Names**: Take Over (for "Take the Lead", which now reads as the agent), and Trace a Request (for the Azure page's "Follow a request"). Both stand in "For the owner".
- **Budgets** (4 offers an hour, 600 reads an hour) are defaults he can change in Settings; draw them as that.
- **The sweep of the existing boards** (S1 and S2 in `PLAN.md`) is not yours: the lead of the Azure pages does it. The `azure` group draws its six boards only.
- **Order of landing**: `FollowDatabase`, `FollowRequest`, `FollowBrowser`, `FollowTerminal` land first; `flows` and `ide` copy from them once they are in `project/`, and until then build on the anchors.
