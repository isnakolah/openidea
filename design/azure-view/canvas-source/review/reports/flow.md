# Designer `flow`: from approval to delivered

Nobody has seen these rendered. They use kit revision 2. The source checker is clean in dark in the default state and in 115 more; a script
pressed the controls of every board from up to 60 states without an error; no coloured-code finding.

| Board | Size | Holds | State flags beyond the kit's |
| --- | --- | --- | --- |
| `PrApproved` | 1440 × 840 | The text that goes out; what goes out, in order; ten seconds of Undo; PR 8852 open | `stage`: `wait` `held` `push` `open` `back`. Tweak `moment` |
| `PrChecks` | 1440 × 840 | Checks run, passed, 1 of 2 approved; what waits on whom; Merge When Ready… | `stage`: `run` `passed` `one` `back`; `float: auto`; `auto`, `said`, `pic`, `form`. Tweak `moment` |
| `PrFailed` | 1440 × 940 | The log lines, the test at its line in the diff, the Lead's words over the box (foot 140), passed here and failed there | `stage`: `failed` `again` `fix`; `pane: files`; `each` |
| `PrConflict` | 1440 × 900 | Two files: this change, main, and both together | `stage`: `conflict` `fix` `hand`; `each` |
| `PrMerge` | 1440 × 900 | Ready; Merge… open with its command | `stage`: `ready` `merging` `back`; `float: merge`; `form.merge.k` 0 to 3, `del`, `wi`. Tweak `card` |
| `PrMergeHosts` | 1440 × 912 | Added. The same card for Azure DevOps, GitHub, and before all is done; five reasons that hold it back | `form.ado`, `form.gh`, `form.auto` |
| `PrMerged` | 1440 × 900 | Release the Hold… and its confirm; config run and api by environment; file against live; delivered | `stage`: `merged` `conf` `dev` `all`; `hold`, `again`. Tweaks `moment`, `card` |
| `PrEachPush` | 2560 × 840 | Two windows: round 4 waits, round 4 went out; the approval that is out of date | Per window, under `0` and `1`: `stage` `wait` `held` `out` `back`, `each`, `seen4`, `float`, and the kit's `thr`, `draft`, `say` for thread `c4` |
| `PrMergeIdea` | 1440 × 900 | From the merge to each environment, with the gates on the way | `when` 0 to 2; `pick` `m` `d0` `np0` `p0` `d1` `np1` `p1`; `float: merge`. Tweak `when` |

## My own ideas

- The merge command is written from the choices as he makes them, for both hosts (`PrMerge`, `PrMergeHosts`).
- In a conflict the Lead shows the two changes together, tried aside, before he says yes (`PrConflict`).
- What a push costs, said before it: "Noor Bakr must approve again" (`PrEachPush`).
- Merge now, on Monday or on Wednesday: the map moves and says what waiting costs (`PrMergeIdea`).
- The failed test beside its own pass: here it ran first, there third (`PrFailed`).

## Not in the story

`PrFailed`, `PrConflict` and `PrEachPush` are what-ifs. In `FACTS.md` the checks pass at 12:11, main does not move, and there is no round 4.

## New facts, for the director to take or change

- Hold released at 13:37. The waiting run #51952 does dev at 13:38, nonprod and prod at 13:39. Api run #51953.
- Delivered: nonprod 13:48, prod 14:24 after 30 healthy minutes and his approval.
- What-ifs: Tests fail at 12:09, 1 of 64. PR 8849 merged at 12:46. Noor Bakr comments at 12:40 and approves at 12:46; round 4 at 12:52, pushed 12:53.
- Test code of `CertificatesOptionsTests.cs` (28 lines), and `_said` being static. The C# was not compiled.
- The map's times are "from the last 10 runs"; the product has no such forecast.

## Where the kit or the design did not fit

- The foot needed a second plain button and a link (Run Again, Merge When Ready…, Show Delivery).
- The queue said "1 of 4" also when this change waits for nobody. Then it says "3 waiting".
- The commands use `‹Azure DevOps›` for the resource id: the privacy scan stops on ids. `‹org›` and `‹you›` are placeholders too.

- `who` in the kit has no name for a check that ran on the code host, nor for a second teammate. I added `host` ("Azure DevOps") and `ida`.
- The kit's `.sig` and `.cf .code` still wrap code. My boards override `.sig` and `.cdb` to scroll sideways; `.cf .code` is not used here.
- One thread and one talk per window need one state per window. `PrEachPush` runs the kit's methods on a scoped copy of the board.

## Parts

Everything that happened (rounds, pushes, checks, approvals, merge, hold, config run, delivery) is an event row under Activity, older ones folded
in one. The Lead's words, Noor Bakr's comment and its answer are messages; the box, thread, head and news card are the kit's. What still has to
happen is the kit's checked list. Commands and code keep their lines and scroll sideways; a command has one option a line.

Also the product's: the choice group, the check box, the stage and environment marks. My own, with the reason:

- The map of `PrMergeIdea`: nothing in the product draws a path through environments.
- The line under a failed test in the diff: problems do not show in a diff today.
- The three-way block of `PrConflict` (this change, main, together): the merge editor needs the whole width and an open file; this is read, not edited.
- The lanes on `PrMerged`: the words and marks of `Delivery` and `Pipeline`, in a table small enough for this window.

## Questions

None open. The director answered both: the Lead may try a merge aside, and Merge… with its command is the confirm.
