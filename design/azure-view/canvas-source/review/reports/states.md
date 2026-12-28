# `states`: states and forms

Nobody has seen a render. On kit revision 2. Checked with `check.mjs --strict` in Islands Dark: every board in its default state, and 631 states with the flags
below (each menu, card and popover, each stage, threads open and minimized, every width of `PrNarrow`): 0 problems, 0 warnings. `tokcheck.py`: nothing found.

| Board | Size | Holds | Flags |
| --- | --- | --- | --- |
| `PrStates` | 2152 × 1536, four windows of 1040 × 680 | Loading, first reading not done, nothing needs you, no changes | under `load` `first` `none` `empty`: `done`, `write`, `asked` |
| `PrStatesChanged` | 2152 × 844, two windows of 1040 × 720 | The question changed before the answer; merged while you were reading | under `race` `late`: the same, and `kept` |
| `PrStatesStuck` | 2152 × 1656, four windows of 1040 × 740 | Signed out, no access, offline, the pull request is gone | under `sign` `role` `off` `gone`: the same |
| `PrNarrow` | 1552 × 1284 | One live window at a width of your choice | `width`; the kit's flags under `live`, and `float: 'pick'` |
| `PrNarrowSmall` | 1552 × 1336 | 760 with the file list open; 720 with a comment; 720 × 480 twice | the kit's flags under `pick` `say` `min` `low` |
| `PrDocked` | 1440 × 900 | The same window as an editor tab | `form`: `tab` `split` `out` (also a tweak); `float: 'tab'` the tab's menu; the kit's flags |
| `PrDockedSplit`, `PrDockedOut` | 1440 × 900 | The same board: beside the code, and moved out | none, they show `PrDocked` |
| `PrSession` | 1440 × 720 | An agent session: three stages, "Not tested here", the session's own chat | `tests`: `run` `done`; the kit's flags |
| `PrSessionTicket` | 1440 × 720 | The same for work from a ticket | none, it shows `PrSession` |
| `PrKeys` | 1440 × 1972 | Ten numbered frames, then where the focus goes when something closes | the kit's flags under `k1` to `k10` |

## Parts taken from the product

| State | Part | Path |
| --- | --- | --- |
| Offline, signed out with something read, the question changed | The warning strip over a task's page, with its button under the words | `src/features/factory/task/Trouble.tsx` |
| No changes, no access, gone | `EmptyState`: centred grey lines, one small button | `src/ui/Feedback.tsx` |
| Loading | The progress stripe over the top edge; the content stays | `src/features/github/list/ListPanel.tsx` |
| First reading | The Lead's message with its three dots, at work | the kit's message |
| Decided today | Event rows, your own decisions | the kit's event |
| The talk of a session | Your message as a bubble at the right, the agent's reply as plain text, the composer with model, effort and mode | `src/features/agents/session/messages.tsx`, `Session.module.css`, `Composer.tsx` |
| Words | Sign In…, Reconnect, Add account…, "This is what was here last", Split Right, Unsplit | the same files, `src/editor/core/actions.ts` |

Parts of my own, with the reason: the row of dots on "Nothing needs you" (no part of the product shows where a change comes back to you); the file name that
opens the list below 960 (the list has no room of its own); the list of widths on `PrNarrow` and the frames of `PrKeys` (they explain the design and are not in the product).

## Ideas of my own

- **Nothing needs you says where it comes back.** Each change that goes on shows its stages as dots, with the one that is yours next. `PrStates`
- **A late yes shows only the difference.** The approval did not count, so the window shows the few lines that differ from what was approved. `PrStatesChanged`
- **Merged while you were reading.** Unsent comments are not lost: Post 2 Comments, or Keep as Notes; nothing goes by itself. `PrStatesChanged`
- **A session is grouped by what you asked for**, one thing for each of your messages, as no Lead sorted it. `PrSession`
- **⌘Z is Undo for the ten seconds after Approve**, so the way back needs no mouse. `PrKeys`. Decided by the director
- **The window folds live**: press a width and see what goes. `PrNarrow`

## Sums

| Board | Sum |
| --- | --- |
| Window over 1040 | 40 + 36 + body + 90 (140 with the Lead's words) + 32 |
| Window to 1040 wide | The decision goes under the box: foot 130 (8 + 62 + 8 + 32 + 8, and 12 around it), 50 more with the Lead's words. At 720 × 480 the body is 242 |
| `PrDocked`, tab | 58 + 1324 + 58 |
| `PrDocked`, beside the code | 500 + 6 + 818 = 1324. The window is 818 wide, so its list is in the file name |
| `PrKeys` | 24 + 684 + 24 + 684 + 24 = 1440; frames of 296 |

## Where the kit or the design did not fit

- **Code never wraps.** The kit's `.dl > .tx` cuts a long line and cannot scroll. On my boards the unified diff scrolls sideways as a whole (`.unw`), and `.cdb`, `.sig`
  and `.cf .code` scroll. Code inside a sentence moves to the next line whole. Side by side still only cuts. The kit should take this over.
- `.wt`, the project window's head, has no style in revision 2; `PrDocked` carries its own. **`PrDesk` uses it too and has no rule for it**: its project window's head is likely broken.
- The docked sheet Ask for Changes stands at 40, as the status bar is outside the window; else the kit's 78.
- The kit's names (To the Lead) are fixed in its script; a session needs the agent's name, so `PrSession` replaces them.
- At 720 × 480 the Lead's words stay away while reading, until you write: they would take 50 of 242.
- At 960 a stage without its name is a bar with a tooltip and an `aria-label`.
- Under 760 the line beside the button is shortened ("Pushes 3 commits, opens a pull request into main."); the whole sentence is its tooltip.
- `DESIGN.md` 1 has no way back from reading by mouse once the list is folded: a back arrow stands before the file name.

## New facts, samples

The three `PrStates` boards say "Samples, not one morning": their times do not follow the story. New: ORD-821's one-word fix at 11:33; the approvals of
12:06 and 12:08; PR 8849 merged at 11:47 or abandoned at 11:50; the session's three files (`HealthPage.tsx` +18 −31, `HealthPage.module.css` +6 −22,
`healthRows.ts` +9 −2), its messages of 11:24 and 11:31 and its 12 tests; ticket ORD-836. The files of PR 8849 are those of `mate`.

## Not drawn, or not working

- The buttons of the window's head on the `PrStates` boards open nothing. On `PrKeys` the keys are shown, not live.
- Dragging the tab out is not drawn; the button, the menu and ⇧F4 are.
- That the keys are free was read from `DESIGN.md` 9 and the macOS keymap only. `comments.add` is ⌥⌘M in the code today.

## Questions

None open; the two asked before are answered in `DESIGNER.md`.
