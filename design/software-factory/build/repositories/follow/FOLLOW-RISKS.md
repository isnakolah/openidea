# Risks: Follow

Names of tests are what they check; packages as in `FOLLOW-PACKAGES.md`.

## Where it is most likely to go wrong

| # | Risk | What prevents it | The test that catches it |
|---|---|---|---|
| 1 | **A secret is shown.** Follow puts output in view far more often than today. | `MaskedText` can only be made through the masker; masked before storing and before sending. | FB: one planted secret in every field of every kind of step; none in any file under `steps/`, none in any event. |
| 2 | A secret comes in two chunks of a stream. | Never a piece: the whole kept end is masked each time. | FA (conversation) and FB (step): the value cut at every position. |
| 3 | A secret without its name, or one that looks like a word. | Values of the worktree's own secret files are hidden everywhere. What remains: a password that looks like a word and stands in no secret file. **This gap stays**; `F/secrets.rs` says so today. | FA: a value of `.env.test` printed alone. |
| 4 | A secret in a **picture**. It can't be masked. | Only pictures of the Tester's browser are kept, never of a secret file. | FB: other images leave no file. A page that shows a key would still show it: say so in the docs. |
| 5 | Secrets that were stored **before**: raw activity in the record, conversations on disk, logs kept as proof. | New ones are masked. Old conversations are masked when they are read (FA). Old proof logs and the agent program's own files are not touched. | FA: `entries()` of a session saved raw. |
| 6 | Too much is hidden and the output becomes useless. | Same rules as the Committer, which are in use. | FA: ordinary build, Git and lock-file output. |
| 7 | **The person's window is moved.** This is the promise of the design. | The store may not import the editor, tool windows or actions (S5). No old code of the chat's follow is used, because that moves editors. | FC: the import test. FE: typing in a file while 5 steps come; caret, scroll, tab, tool windows, place are the same. |
| 8 | The place in the title bar: Run or Git acts on the task's folder although the person thinks they are at home. | Only while the tab is in front, as for a task's other tabs. | FE: `placeOfInput`, and that Run and Git are as before after leaving. |
| 9 | The key does the wrong thing: chat and factory share ⌃⌥F and ⌃⌥P. Stopping the wrong agent is worse than following it. | `takes()` decides in one place; the tooltip and toast name who was stopped. | FE: a table: chat at work or not × task followed or not × which tab is in front. |
| 10 | **Cost.** Six members, output all the time. | Nothing goes into the record. Bodies at most every 5 s on disk; limits in S2; nothing is sent when nobody follows. | FB: the limits, and a follower that does not read. The integrator measures once: the limits are chosen, not measured. |
| 11 | The host's loop gets slower: today `listen` is what keeps members alive. | Steps have their own subscription and worker; the sink only sends into a channel. | FB: a worker that hangs does not delay `session_changed`. |
| 12 | **Steps are deleted that should stay**, or the other way round. | `forget` only for a task just recorded as `Reclaimed`, by number, never through a link. | FB: a worktree out of reach keeps its steps; undo of the start removes them. |
| 13 | Something in a step is taken for an instruction, or runs. | Steps are shown to people only; no agent gets them. Output is text, never HTML; links in it are not made clickable. | FD: output with HTML and terminal codes. |
| 14 | Removing the Live views breaks saved tabs and samples. | A case for each old kind. | FF: an old saved tab and an old task tab. |
| 15 | FF ships without FD and FE: nothing left to watch with. | They are integrated together. | The integrator's search in `FOLLOW-PACKAGES.md`. |

## Remote host and two windows

- **Remote**: the host writes, joins and masks; the window gets finished steps through the command's channel. A dropped connection: "Reconnecting", the picture stays, then the stream starts again with the last 200 steps. Test: FC (a gap), by hand against a real `openidea-server`.
- An **older host** without the commands: the tab says that the host has to be updated. The entry points stay.
- **Two windows** follow on their own (position, what is new, the look). An answer, a stop or a message is a change of the factory and shows in both. Test: FE, two pages of one project; by hand with two windows.
- **Two processes** on one factory (app and scheduler): one writes, the other reads the files, up to 2 s later. Test: FB.

## Not drawn, and what to do there

| Case | Behaviour, with parts that exist |
|---|---|
| Follow from the team strip, a hand-over, the run list, a notice, Search Everywhere | The same icon and the same action (FF); Search Everywhere finds actions (FE). |
| The person has a file open that a member changes in the task's folder | The line's tooltip gets a second sentence: "It also changes Shop.cs, which you have open. Your file stays as it is." No sound, no color, no mark in the editor (FE). |
| Nothing happens for a while | From 6 min without a step the line and the row say "quiet for 6 min" in place of the evidence. No warning color; the host's own "does not answer" stays the alarm (FC). |
| The factory is off, belongs to another tool, or the host is away | The tab shows the sentence the board has for it. What was followed is kept (FC, FD). |
| A task with parts | Follow opens Everyone with its parts on top (FC). |
| More than nine at work | 1 to 9 for the first nine; the others with the mouse or ↑ ↓. The faces at the top scroll sideways. |
| A step whose content is no longer kept | "Its content was not kept." The line of the list stays (FD). |
| Follow opened on a finished task | It stands at the last step, as Done; ← goes back through it (FC). |
| The task's folder was cleaned up while it is followed | "Its steps went with its folder", and a button to the task's Activity. |
| Chinese | Sentences are made in the window for each language; names are cut in the middle (`MiddleCut`). FD looks at the narrow board with Chinese texts. |
| Windows and Linux presets | Tooltips show that preset's key. Presets without keys for previous and next step have none here either. |

## What I could not find out by reading

- How often the agents send tool updates and how large their output is in a normal hour. S2's limits and the 1.8 s of the pace are judgements.
- How well `checks::counts` reads the output of the project's usual test programs. Where it finds nothing, a test run is shown as a command.
- Whether masking 64 KiB four times a second is noticeable. FA has a time limit to meet; if it does not, FB lowers the rate, not the masking.
- How many ordinary words the masker hides in long outputs of other languages.
- Whether a member's session can change its task without a new `AgentEvent::Task`. FB must read `open_session` in `H/runner.rs` for that.
- Wave 1 is being written in the same checkout: lines moved, and `Places` has a field `tag` now. The names were right on 2026-12-24.
