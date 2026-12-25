# Risks

## Where it is most likely to go wrong

| # | Risk | What would catch it |
|---|---|---|
| 1 | **Work in the wrong repository.** One forgotten `self.places` in `runner.rs` commits, cleans or pushes in home for a task of payments. | 1B's table of every use, the integrator's `rg` searches after wave 1, and one test per effect with two real Git repositories that asserts home's refs, files and worktrees are byte for byte the same afterwards. |
| 2 | **Something is deleted.** More repositories mean more worktrees to clean, some of them made by another factory or by the person. | Tests: a folder that can't be looked at stays; two factories in one repository; the person's main checkout is never in a plan; Undo of the start removes no clone. In the app: note `git worktree list` and folder sizes of all fixture repositories before and after each flow. |
| 3 | **Data upgrade of an existing factory** (format 2 to 3). | `F/store/upgrade_tests.rs` (cut off at every step, nothing lost), then the check on a copy in `TESTPLAN.md`. The kept file `factory.format2.sqlite3` must open with the old build. |
| 4 | **Work that was under way at the upgrade.** The record is **not** rebuilt from old events: it stores the current state, and events are only history. What is repeated after a restart is the list of open effects. So the danger is an effect stored by the old version that the new one reads differently (`Started` without a branch, a pull request without a repository). | Upgrade tests with each kind of open effect stored as format 2 wrote it. Install only while no Builder is in the middle of a turn, and do it once on purpose with one that is. |
| 5 | **Places under concurrency.** Two factories start at the same moment, or wait for each other. | `Machine::enter` under one lock, the test with 50 threads, the test against endless waking, and the flow with two factories open. |
| 6 | **Jira is written under the person's name.** Sub-tasks are seen by their team; a lost answer could make them twice. | Only `ApproveBrief` leads there. Before making one, the parent's sub-tasks are searched. Test with a server that makes it and then drops the connection. Real Jira is never used in tests; the first real use is the person's own. |
| 7 | **Text of other repositories taken as an order.** The Architect reads files nobody here wrote. | Copies are read-only and never trusted, nothing in them runs, their `CLAUDE.md` is not loaded. Tests with a planted instruction in a README, a ticket and a code comment. The reading's `Ground` allows no shell command that writes and no network. |
| 8 | **A brief that is wrong and starts by itself.** | The rule of C14 is a table test. Evidence must be found by the host in the copy. In use: compare the first twenty briefs with what the person would have chosen, before trusting it. |
| 9 | **Knowledge that looks complete and is not.** Rules read five languages by patterns, and names built in code are missed. | The expected list of the fixture network as a test: what must be found, and what must be shown as open. The page says "one end read" and "no owner found", never a percentage. |
| 10 | **Running a new repository's build and tests.** On Windows, and for Xcode projects, there is no sandbox. | `try_in` refuses before approval without a sandbox; the page then says "Tried when you approve". Test with the sandbox reported as missing. |
| 11 | **Landing outside Azure DevOps.** | Refused at approval with the reason, tested with a GitHub remote. Reading still works. |
| 12 | **Existing users of one repository notice something.** | After wave 1 every existing test passes unchanged; each page has a "home alone" test. One intended change: limits now count all open factories of the machine. Say so in the release note. |
| 13 | **Coders who cannot compile.** 28 packages, long shared types. | Contracts are printed as code; the integrator builds after each package in the given order, not all at once. |

## What I could not find out by reading

- Whether the Git host in use has code search, and whether the token may read branch policies and other repositories. Without code search, repositories that call home but that home does not know are not found; they appear once they are added or read.
- Whether the issue tracker's projects have a sub-task type, which fields it requires, and whether a sub-task may be deleted.
- How well a model call per repository keeps to time and cost. "About 10 min and $4" is the design's sample. The fixed figure before the first own reading (90 s and $0.55 a repository) is a guess to be replaced by measurements.
- Whether the Git server allows clones without blobs. The fallback is a full clone of depth 1.
- How `runner.rs`, `landing.rs` and `permit.rs` behave line by line in every corner: I read them in parts. 1B and 1G must read them whole.
- How far the uncommitted fix round, `designs` and `safety-fixes` move the named lines. The names were right on 2026-12-24.
- Whether Edit There on another repository's worktree in a second window works well with language servers. Nothing in the code speaks against it.

## Not drawn in the design, and what each package does

| Case | Behaviour, with parts that exist |
|---|---|
| Choosing the repository by hand (needed at the install point) | "Repository" row in Details and in the card's menu, with the items of "Add a Repository" (2D, 2E). |
| Cloning or preparing a repository that runs or fails | The task's status line says the step; a failure shows in the existing strip with Try Again (2E). |
| Asking for access, second account | "Ask Its Owner…" opens the write box with a text to copy; signing in opens the existing sign-in settings page. No new dialog (3F). |
| One part landed, the next one fails | The parent's line says both; the part is stuck as any task. Nothing is rolled back (4B, 4G). |
| "Together" after approval | Pull requests open together; one question tells the order to merge. No other page (4B). |
| Jira refuses a sub-task, or the project has none | The part goes on as `#61`, with the reason in its line and "Try Again" in its menu (4D, 4G). |
| The folder of a task is on another branch | A question with two answers, in the existing form (1A, 1G). |
| Limits and use per repository | None. The count for the machine is on the Team page (2G). |
| Pages at 900 px other than the list | The same breakpoints as the list; facts go under each other, tables lose columns in the order the list does (every page package). |
| Remote development | The factory runs on the host. "From a Folder…" browses that host. No separate design; one check in the app per wave. |
| Windows | No sandbox: commands are tried only after approval, and the existing words about it are shown. |
| A repository is renamed or moved on the Git host | The id stays; reading says it was not found; the person gives the new address (3D). |
