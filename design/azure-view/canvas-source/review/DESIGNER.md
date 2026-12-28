# For a designer joining the review window

You are one of six designers drawing the review window of OpenIDEA, at the same time, each on different boards. The window, its kit and three
anchors are done; you draw the rest in the same hand. Nobody on this job can see a render, so care in reading is what stands between you and a
broken board. Paths are from the repository root unless they start with `review/` or `popups/` (then they are inside `design/azure-view/canvas-source/`).

## Read first, in this order

1. `review/BRIEF.md`: the owner's words and the rulings. It governs, except where "Newer rules" below says otherwise.
2. `review/DESIGN.md`, all of it: the window, the stages with their buttons and sentences, comments, proof, actions and keys, the sample.
3. `review/REVKIT.md`, all of it: the blocks you paste, the state flags, the checklist. Copy, do not retype.
4. `review/PLAN.md`: "For everyone", then your group: your boards and what each holds.
5. One anchor in full as the model of a working file, the one nearest to your boards: `design/azure-view/project/PrWindow.dc.html` (overview),
   `PrRead.dc.html` (reading, comments) or `PrDesk.dc.html` (two windows, a round).
6. `review/CONTEXT.md`: only the parts your group needs, and 8 (words and actions) for all.

   | Group | Parts of `CONTEXT.md` |
   | --- | --- |
   | `flow` | 1, 4, 6, 10 |
   | `read` | 5, 9, 10 |
   | `talk` | 3, 6 |
   | `mate` | 3, 4 |
   | `ide` | 1, 2, 4 |
   | `states` | 2, 5, 9 |

7. `FACTS.md` (in `canvas-source/`), its last section, "After 10:58: the fix and its review": every time, number and name of the story.
8. When you draw it: `popups/STANDARD.md` and `popups/POPKIT.md` for menus, cards, popovers and confirms; `PopReading` for a minimized thread;
   `popups/NEWSBAR.md` for news; `canvas-source/BRIEF.md` "Hard rules" for the format.

## What you deliver

- Every board `review/PLAN.md` gives your group, in `design/azure-view/project/` (`Pr<Name>.dc.html`, 1440 wide unless the plan says otherwise,
  `min-height` equal to the `$preview` height, `<title>` set, `theme` tweak defaulting to "Islands Dark"), and its bold boards (`Pr<Name>Idea.dc.html`).
- At least two ideas of your own beyond the plan, drawn. On a board of yours, or on one more `Pr<Name>Idea` board.
- `review/reports/<id>.md`: what each board holds and its state flags; your ideas, one line each; where the kit or the design did not fit; open questions.

If you add or split a board, add its name to its row of `PR_ROWS` in `canvas-source/layout.py`, a one-line edit. `Pr*Idea` boards are found by themselves.

## Newer rules

These came after the brief. Where they differ from it or from an older board, they are right.

| Rule | On your boards |
| --- | --- |
| **Find the product's part first** | "Lets avoid reinventing the wheel ... standard so that users don't have to relearn things." Look in the table at the top of `REVKIT.md`, then in `src/ui/` and `src/features/`. A new part needs its reason in your report |
| Events and talk are the task window's | Everything that happened is an event row (`.ev`). Everything said is a message (`.ms`), written in the one box (`.wrb`). The head is the task window's |
| Dark only | He uses dark mode exclusively. Judge and check nothing in light; colours stay tokens |
| He only talks to the Lead | No button, menu row or message sends, gives or assigns anything to a Builder, Tester or Reviewer. A status may say "a Builder is on it" |
| A thread has no Resolve and no Reopen | Open, or minimized in its place to one quiet line. A click or ↩ opens it with the caret in the reply; a click on its head or Esc minimizes it. Nothing puts it away. The code host's status is a small tag, changed in the thread's menu |
| Code is coloured wherever it shows | Diff lines, cards, code in a comment or in the Lead's sentence, commands in a confirm, logs. `this.words` and `this.code` do it |
| News is a card in the status bar | As high as the bar less a margin above and below, with Undo where there is one. Several lie behind it as pages, side by side, only their edges showing. Nothing leaves the bar: no balloon, no deck, no column (`popups/NEWSBAR.md`) |
| What waits is found with ⇧⇧ | The tab Reviews of Search Everywhere, beside Switch Session, Manage Projects and Run Anything |
| What holds Approve back | A failed check, a conflict or a secret. A Must fix that is open asks once: "A must fix is open. Approve anyway?" |
| Keys | Comment… is ⌃⌘M (Ctrl+Alt+Shift+M on Windows and Linux), C inside this window. ⇧F4 opens in a new window and nothing else |
| Only the new design | Nothing is drawn as "before" or "today". A screenshot pair that is proof is content, and fine |

## Rules

- **The thing in front, few words.** The change and the one decision first. If a sentence can be a mark, a number or a tooltip, it is.
- One filled button, or none. The line beside it says what the press does.
- Row actions are icon buttons with a tooltip and the same `aria-label`. No emoji.
- Tokens only, no hex of your own. Type 11, 12, 13, 15. Gaps on the 4 px grid.
- Sample data only: ORD-812, an orders service, Noor Bakr, Ida Holm, example.com. No real person, organisation, email, host or id, and no path of this
  machine in a board or a report. A secret's value never shows.
- A fact that is not in `FACTS.md` or `review/DESIGN.md` 12 goes in your report as new. Do not change either file.
- Edit only your own boards and your report (and your line in `PR_ROWS`). Never the brief, the design, the kit, the plan, the anchors, `canvas.json`, a `Pop*`
  board or another designer's board. If the kit lacks a part, build it in the kit's manner and name it in your report.
- Scratch files go in a folder of your own, named for your id, under the scratch folder the director names in your prompt. Use only that folder.
- You are on your own files at the same time as five others. If something you did not touch changes, leave it.

## Checking (from the repository root)

```
node design/azure-view/canvas-source/check.mjs --strict <Name> [<Name> …]
node design/azure-view/canvas-source/check.mjs --strict <Name> --state '{"<flag>":<value>}'
```

Done means 0 problems and 0 warnings in dark, in the default state and in every state you can open: each menu, card and popover, each stage, a thread open and
minimized. Then the checklist of `review/REVKIT.md`, honestly, with the sums of widths and heights. The checker does not see overlap, cut text or a wrong
line number: read your own markup once more for those.

## Landing

Land a board when it is done, not all at the end.

The landing script the director names in your prompt, called with `review/reports/<id>.md <your boards>`, lays out the canvas while keeping unfinished boards off it, checks, scans for private data and prints the `files` list; never run `layout.py` by itself; then `mcp__claude-artifacts__get_artifact` on the canvas the director names in your prompt for the version and `mcp__claude-artifacts__publish_files` with `slug`, `base_version`, `mode: "patch"` and that list; other agents update the same canvas, so on a conflict read the version again and retry; if those tools are not in your list load them with ToolSearch `select:mcp__claude-artifacts__get_artifact,mcp__claude-artifacts__publish_files`; no commit, push, install, build or local preview

Do not publish while the scan reports a privacy hit or a board of yours is missing from the canvas.

## Your reply when done (short; the detail is in your report)

Boards with their sizes; the checker's result; the canvas version; your own ideas, one line each; where the design or the kit did not fit; open questions;
anything you did not do.

## Decided by the director after the lead's last pass

- **The hold after a merge.** A change in Azure or Azure DevOps always asks him (his ruling for agents: they read, every change comes to him as a confirm on the thing with the exact command). So the merge does not let the hold on `deploy-configuration` go by itself: once PR 8852 is merged the window offers Release the Hold… as his next step, with the command.
- **The ten seconds of Undo after Approve** carry the mark Under way, not Needs you: nothing waits for him then.
- **A comment written while a round is under way** joins that round, as the task window's chat hands a message to an agent that is working: it shows as waiting until the Lead picks it up.
- **Approve a part** runs the checks again on the smaller change before the push. The board shows that wait plainly.
- **A merge aside.** The Lead may try the merge in its own worktree before he asks for it; nothing leaves the machine.
- **Merge…** is his press in a popover that shows the host's options and the exact command. That is the confirm; there is no second one.
- **Wait for the Author** holds the merge only where the branch's policy says so. The board names the policy.
- **Lists and the queue** keep the order the product's lists have (newest first).
- **⌘Z** takes back an approval within the ten seconds, the same as Undo on the news card.
- **Unsent comments on a teammate's merged pull request** can still be posted there, or kept as notes to self. He chooses; nothing is posted by itself.
- **The Ask for Changes sheet** never covers the button that opened it.
- **Coloured code must stay in its line.** A style written for a line of a diff or a row (`.dif span`, `.row span`, `.x > *`) also hits every coloured word inside it, and then each word stands on a line of its own; the owner found a board broken this way. The landing script now checks for it and prints `HIT` or `BOX` lines: fix every one before you send. Never put coloured words straight into a grid, or into a flex box that has a gap.
- **Code never wraps.** The owner, on the hover card: "rather we have it cut out with scrolling than this sort of wrapping". A block of code keeps its lines (`white-space: pre`); a line too long is cut at the box's edge and the block scrolls sideways with the product's thin scrollbar. No ellipsis inside a block of code. A one-line row that only names code still ends in an ellipsis and has the whole text in its tooltip. In this window the diff is the IDE's own diff viewer, which already behaves so; the rule bites on code inside comments, the Lead's messages, proof and cards.
