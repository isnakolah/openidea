# OpenIDEA factory: status and decisions

As of 25 December 2026, about 09:30. Folder places are relative to the repository. "You" is the owner of this fork. The plans and reports behind it are in [build/](build/README.md).

## Installed and pushed

In Applications since 25 December, 09:22, and on `origin/dogfood` (`0837c9666`). It opens at the next start of OpenIDEA. It has been running since 09:30; no check of the running app was made.

| Part | What it does |
|---|---|
| Several repositories | One factory works in its own project (home) and in neighbours. One task has one repository, one worktree and one pull request |
| Repositories page | Reads neighbours, shows how they connect, whose they are, and the line of code that proves it |
| The brief | Says which repositories a ticket touches, and waits for you when unsure. A waiting brief holds up only its own ticket |
| Jira sub-tasks | One for each repository, after you approve. You can read each title and description first: open the repository's row in the brief. Exactly that text is sent, with nothing about OpenIDEA |
| Wrong repository | A task can move, stay, or need both |
| Follow | Watch what any member does, look back, step in |
| Leftovers | Spend by role and model, Undo of a declined proposal, one name for CPU |
| Review fixes | Five fixes from another session |
| Installed earlier the same day | The approved designs (New Project, Welcome, project dropdown, `.http` editor), the game fixes, and the deletion fix |

## Tests

| Ran | Result |
|---|---|
| Factory engine | 752 passed |
| Factory in the host | 773 passed |
| Jira | 50 passed |
| Window: factory and platform | 4,618 passed, 9 skipped |
| Main factory browser tests | 385 of 389 passed; the other four passed when run again alone. The machine was overloaded |
| Checks before a deletion | 16 of 16: with any one switched off, a test fails |

**Not run:** the app itself, the upgrade of a copy of a real factory, the other Rust tests, the complete window tests, the other browser tests, clippy, lint, and a look at the new screens.

## Before the first start, and going back

The new version upgrades a factory's record when it opens that factory. The previous app can't open an upgraded record. A copy of the old one is kept beside it. A factory that was never opened with the new version needs nothing.

To go back:

1. Quit OpenIDEA and put the previous app (`../openidea-dogfood-previous.app`) in place of the one in Applications.
2. For each factory opened with the new version, in its folder under OpenIDEA's data (`factory/<key>/`): move `factory.sqlite3`, `factory.sqlite3-wal` and `factory.sqlite3-shm` aside, then copy `factory.format2.sqlite3` to `factory.sqlite3`. Work done since the upgrade is not in it.

## What to try first

1. Open one factory that matters less. The board shows the same tasks as before.
2. Open **Repositories** and read one neighbour.
3. Follow a Builder at work.
4. Hand over one ticket and read its brief. Approving a brief with several repositories makes real Jira sub-tasks.

## Design canvas: merged

The approved designs are in the original canvas: https://claude.ai/artifact/7vKdiyfy4fd4bun7VP29tM (55 boards before, 175 now). Sources of the boards: [`design/work-board/`](../work-board/README.md). The canvas is almost full (248 of 256 MB).

## On hold

No new tests or builds until the owner says go. Then, in this order (commands: [build/repositories/reports/INTEGRATE8.md](build/repositories/reports/INTEGRATE8.md)):

1. Start the app and read its log.
2. Try the upgrade on copies of the existing factories.
3. The complete Rust, window and browser tests, clippy and lint.
4. Look at every new screen, dark and light, wide and narrow.
5. Testing by hand with cheaper models, then a round of fixes.
6. Resolve on a comment: comes back, in the app and on the canvas. "Improve With Claude" stays out, because the team can be asked to reword a ticket in the task's chat.
7. A neutral prefix for the sample tickets.
   Also: let a project be allowed straight from its menu under Repositories ("Let the Team Work Here…"), before a task waits there. Until a first task comes up the entry is greyed out, with the reason only in a hint.
8. Docs pages for what is new, `dogfood` in the CI branches, unused code and texts.
9. A stand-in for Jira and the Git host in the browser tests.
10. A list of every other text written to Jira, pull requests and commits that names the factory.
11. A second install, then the old worktrees beside the repository can go.

## Your decisions

**Today**

1. Remove the "Made by OpenIDEA" line and track without saying anything anywhere.
2. Include the five review fixes.
3. Waiting briefs don't count towards the three open questions that stop new work.
4. Sub-tasks are assigned to you and follow your team's own ticket style.
5. Merge the approved designs into the original canvas.
6. Don't bring in changes from the original OpenIDEA project for now.
7. Install locally as soon as possible, and make many small commits instead of one push at the end.
8. Keep everything about OpenIDEA in this repository, under version control.
9. Pause new tests and builds after this install.

**Earlier**

- One Lead and one Architect for all repositories; Builders and the rest per repository.
- Work starts without asking only when one repository is clearly right and the code proves it.
- Only the repositories closest to the project are read, not all of them.
- A new repository is set up, then you are asked once.
- A Jira task is always named by its key.
- Follow is one tab, one line and one key. "Watch It Live" and All Live are gone. A followed Jira ticket is called "Watching". Steps are kept as long as the task's worktree.
- All code is written first; then one agent builds and tests.

## Technical choices made along the way

- The factory's record moves to format 3. An older OpenIDEA can't open it after that; a copy of the old record is kept.
- Work in another repository lands only by pull request in Azure DevOps. The factory never merges a pull request.
- "Together" can't land at the same moment. The factory tells you the order and you merge.
- Neighbours are read in private copies. Nothing in them is run, and what they say is never an order.
- What you correct is never overwritten. If the code says otherwise, you are asked.
- Files about repositories stay out of Git unless you choose otherwise.
- Limits, such as three Builders, count every open factory on this Mac.
- Only tickets you hand over get a brief. With one repository, nothing changes.
- Secrets are hidden before a step is stored or shown.
- A check that fails never leads to a deletion.

## Known limits

- Some frameworks are not recognised yet, among them Razor Pages, Django, Ktor, JAX-RS, gRPC and GraphQL.
- A repository your account can't see may show as "no owner".
- A known repository can't be given a new address.
- Folders named inside longer shell commands are not checked for trust.
- Hiding secrets can miss a password that is an ordinary word or is split over two lines.
- Agents can't use the IDE's own run and build in another repository.
- A clone that is cut off starts again.
- If Jira's answer is lost and somebody makes a sub-task with the same title from the same account at that moment, the two can't be told apart.
- One `ide-agent` test fails now and then. It passes alone.
