# Lead designer: the review window

## The closing pass

49 boards on one kit, revision 3. Nobody has seen a render. Checked: the source checker in dark on all 49 (defaults and the touched states), the colour check, and a script that
presses every handler in many states. No browser, app, build or test was run.

| Asked | Done |
| --- | --- |
| Classes without a style | `wt` is back in the kit; `ltr` is the file's icon and colour; `nxf` is gone |
| Code never wraps | One rule in `REVKIT.md` 2: `.cdb`, `.lns`, `.sbs`. The boards' own overrides are gone |
| Parts taken into the kit | Queued; the narrow foot; the round's number; words per window; stage `proof`; rows that lead somewhere; host and second teammate; host's mark; suggested change; kind tag; Vote beside Send; second button and link |
| One hand | Queue keys: ⇧↩ Main window, ⇧F4 New window. "3 waiting" when this one waits for nobody. Details beside the page on `PrDesk`. No bell: Show Notifications in More. `PrQueueIdea` says that its vote goes with one press |
| Conflicts between designers | PR 8849 and #214 now read alike everywhere (+88 −4, +82 −9, their findings and branches). Hold released 13:37, not 13:36 |
| Questions | In `DESIGN.md` 10, calls 29 to 39. Three are left for the owner: A, B, C |

Found on the way: on the narrow and docked boards the kit's width of a side-by-side row had the same name as their own "wide"; it is `sideW` now. On `PrMeaning` side by side had no width.

### Not drawn, not working, not known

- Scrolling two sides together, the sticky line numbers and the scrollbars were never seen in a browser.
- `PrNative`: the blame column does not stay in place when the code scrolls sideways.
- `PrProof`: the recording does not play. `PrTryIdea`: Run, Reload and Stop do nothing. `PrThread`: Mark as Unread, Copy and Delete Thread… do nothing.
- `PrUnderWay`: the queued comment is picked up by a flag, not by time.
- `PrGitHub`: Commit… beside Apply Locally is not drawn. `PrFollow`: the unanswered thread's line does not open.
- `PrTourIdea`: the case without a recorded request is a rule in `DESIGN.md` 5, not a picture. Side by side shows no values.
- Show Notifications closes the menu; Notifications itself is not on these boards.

## The first three boards

This part is from the passes before. Nobody has seen any of this rendered, and nothing was run in a browser or in the app. What was done: the source checker, a Node
script that called every handler of the three boards in 140 states each (no errors), printed diff rows read line by line, and widths and heights added up.

| Board | Size | Words | Checker, dark |
| --- | --- | --- | --- |
| `PrWindow` | 1440 × 840 | 383 | 0 problems, 0 warnings |
| `PrRead` | 1440 × 960 | 326 | 0 problems, 0 warnings |
| `PrDesk` | 2560 × 1040, two windows of 1244 × 992 | 464 | 0 problems, 0 warnings |
| Scratch board from `REVKIT.md` alone, kept out of `project/` | 1440 × 900 | – | 0 problems, 0 warnings, in 11 states |

75 runs in dark: the defaults and the states below. Dark is the only theme designed for (the owner's word, ruling 9). Light was passing before
that ruling came and is not looked after.

## State flags

| Flag | Values | Boards |
| --- | --- | --- |
| `float` | `more` `queue` `rounds` `ask` `file`; `thm:find`, `thm:log`, `thm:rep`, `thm:n<line>` the menu of an open thread | all |
| `thr`, `draft`, `say`, `st` | by thread id (`find`, `log`, `rep`, `n<line>`): open or minimized, typed, replied, host's status | all |
| `write`, `asked`, `exOff` | typed to the Lead, sent, the talk over the box closed | all |
| `evo` | a run of events unfolded | `PrWindow`, `PrDesk` |
| `page`, `pn` | the pages of news in the review window, in the project window | all; `PrDesk` |
| `file` | `np` `ce` `mt` `map` `opt` `hc` `prg` `web` `ot` `yml` `chk` `ren` `oas` `gen`; empty is the overview | all; the overview only on `PrWindow` |
| `view`, `by` | `uni` `split`; `mean` `file` `commit` | all |
| `stage` | `wait` `held` `open` `back` | all |
| `walk` | 1 to 3 | `PrWindow` |
| `hover`, `at`, `text`, `to`, `notes`, `find`, `seen`, `all` | see `REVKIT.md` 3 | all |
| `pic` | true: the missing picture was asked for | `PrWindow` |
| `step`, `sel`, `whole` | 0 to 2; `log` `rep`; true | `PrDesk` |

Tweaks: `theme`; `view` and `card` on `PrRead`; `moment` on `PrDesk`.

To try: on `PrWindow` click a file, then Approve, then Undo in the status bar. On `PrRead` press Add Comment: it becomes one quiet line and the filled button changes; click the line to go on writing. Open the Reviewer's line under 47.
On `PrDesk` set the moment to Comments written, send, and wait four seconds for round 3; click either comment in any of its three places.

## Decisions

- Revision 2: events, talk, head, stages, lists, proof and diff are the product's parts (the table at the top of `REVKIT.md`). The Lead's one-line sentence, the field "Tell the Lead…", the lettered faces, the proof tiles, the marks on the stage line and the strip of a round are gone.
- The foot has the box at the left and the decision at the right. The buttons never move; the Lead's words open upwards.
- The task window's Checks, Delivery, Follow and Details are not in this head: checks are in the overview, delivery is a stage.
- The box has no Mention Someone: here he writes to the Lead only.
- Overview and reading are two states of one body. Things and files are the same rows in both.
- The filled button follows what he did: with comments for the Lead it is Ask for Changes. The buttons keep their places.
- Ten seconds of Undo after Approve, in place of a question, as news in the status bar.
- The window has a status bar (32). The keys of the reading view moved into it, so reading loses no height; the overview does.
- A comment not sent is a minimized line; opening it is the box again. It needs no Edit and no Discard.
- A finding has no Dismiss: it is minimized like any thread.
- A reply to the Lead goes at once and starts no round; if it means work, the Lead adds it to Ask for Changes and says so.
- The tab of Search Everywhere is called Reviews. The word is mine.
- A round is grouped by his comments.
- Checks (agreed, all must pass) and proof (the project's rule) are kept apart. Missing proof is said and never blocks.

## Against the brief or the product

| Against | Why |
| --- | --- |
| Brief: "proof beside the change" | Proof is on the overview; while reading, the code gets the width |
| Brief: the Reviewer joins only for payment, sign-in, other people's data, deletion (product) | A live setting is as risky; the sample has a Reviewer's finding because of it |
| Product: Enter sends a comment to Claude at once | Here it collects. Ask Now sends one |
| Product: C turns Comment Mode on | Here it opens the box on the line |
| Product: opening the change closes the question | The window is the question |
| IntelliJ: tree first, side by side first | Meaning first; unified first, because lines of code do not fit twice under 1200 |

## Ideas beyond the brief

| Idea | Where |
| --- | --- |
| A round is the list of his comments, each with the files that answer it | Drawn, `PrDesk` |
| The live value of a changed setting in every environment, beside the change | Drawn, `PrWindow`; in the hover card, `PrRead` |
| The filled button moves to the answer he is already giving | Drawn, `PrRead` |
| Undo for the push | Drawn, `PrWindow` |
| Ask Now: a question that starts no round | Drawn, `PrRead` |
| "Did not change, but uses it" as facts from find usages | Drawn, `PrWindow` |
| Pictures of two tries laid on each other; what happens if I merge now; a private word before a public comment; one page of questions | Planned: `PrRounds`, `PrMergeIdea`, `PrMateIdea`, `PrQueueIdea` |

## Not drawn, or not working on the boards

- Clicking the words of news does not open Notifications; it only leaves the bar.
- The boxes on `PrDesk` that write to the Lead share one draft.
- The bands between the two sides of the diff are not drawn.
- Mark as Unread, Delete Thread…, Copy and Open in Browser in a thread's menu do nothing. A thread does not minimize by a click elsewhere.
- The ten seconds do not stop under the pointer on the board.
- The queue's arrows, most menu rows, Add Files, Improve With Claude, Diff Options and the folds in the diff do nothing when pressed.
- Seven files have real lines. The others show one fold with their count.
- Approving with unsent comments should ask first (`DESIGN.md` 2). It does not on the boards; `PrSend` draws it.
- Keys are shown, and only ↩, ⌘↩ and Esc in the comment box work.
- In side by side, long lines are cut; the product scrolls or wraps them.
- The docked form is in `REVKIT.md` and proved by the scratch board; its own board is `PrDocked`.

## Only read, not checked

- Keys against the two IntelliJ keymaps by text search; not the other keymaps, and not what macOS itself takes.
- That Git revisions of a hidden worktree give hover and navigation (`CONTEXT.md` 11 says the same).
- The sample C# was not compiled.

## Answered by the director

New facts are in `FACTS.md`, last section. Restore Issuer… was pressed at 11:02. ORD-812 holds two changes. Comment… is ⌃⌘M everywhere, C the short form here. ⇧F4 only opens in a new window.
A Must fix asks once; a failed check, a conflict or a secret holds Approve back.

After the merge he releases the hold himself, with the exact command. The ten seconds after Approve carry Under way.

## Questions

None. `FACTS.md` still says at 13:35 that the hold goes with the merge; `flow` has him release it at 13:37.
