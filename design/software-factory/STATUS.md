# OpenIDEA factory: status and decisions

As of 25 December 2026, about 09:00. Folder places are relative to the repository. "You" is the owner of this fork. The plans and reports behind it are in [build/](build/README.md).

## In Applications now

Commit `f5e078906`, installed 05:00 and pushed to `origin/dogfood`. Restart OpenIDEA to see it.

- The approved designs: New Project, Welcome, project dropdown, `.http` editor.
- The game fixes.
- The deletion fix: a worktree that can't be checked is kept.

## Written, not installed

**It compiles.** Passed so far: engine 752, Jira 50, factory host 773. Frontend: 14 of 4,627 fail, all texts or looks, being fixed. The tables below say what was written; the checks on screen are still to come. It goes to Applications first, after a short set of checks, then through all tests, then to `origin/dogfood`.

| Part | What it does | State |
|---|---|---|
| Several repositories | One factory works in home and its neighbours. One task has one repository, one worktree and one pull request | Written, partly tested |
| Repositories page | Reads neighbours, shows how they connect, whose they are, and the line of code that proves it | Written, partly tested |
| The brief | Says which repositories a ticket touches, and waits for you when unsure | Written, partly tested |
| Jira sub-tasks | One for each repository, after you approve | Written, partly tested |
| Wrong repository | A task can move, stay, or need both | Written, partly tested |
| Follow | Watch what any member does, look back, step in | Written, partly tested |
| Spend by role and model, Undo of a declined proposal, one name for CPU | Leftovers | Written, partly tested |
| Five review fixes | From the other session | Merged into the build, partly tested |
| Waiting briefs hold up only their own ticket | Your decision today | Written, partly tested |

## Design canvas: merged

The approved designs are in the original canvas: https://claude.ai/artifact/7vKdiyfy4fd4bun7VP29tM (55 boards before, 175 now). Sources of the boards: [`design/work-board/`](../work-board/README.md). The canvas is almost full (248 of 256 MB).

## Commits

Pushed to `origin/dogfood`: 88 commits up to `b3438fe77`. The app has not been started with this change yet, and the main browser tests were still running at the time of the push.

## Not done

**On hold, as you asked:** no new tests or builds after the install that is under way. The complete test suites, the look at every screen, testing by hand and the second install wait for your word.

- Resolve on a comment: comes back, in the app and on the canvas. Queued, not started. "Improve With Claude" stays out, because you can ask the team to reword a ticket in the task's chat.

- Showing each sub-task's title and description in the brief before you approve. The rest of the ticket style, and the removal of the "Made by OpenIDEA" line, are written.
- All tests of the new build, and a look at every new screen. Nobody has seen them on screen.
- Testing by hand with cheaper models, then a round of fixes.
- Checks in the real app: the model list in Team, starting a member, an empty editor area, keyboard focus, opening a real older factory.
- A stand-in for Jira and the Git host in the end-to-end tests.
- Removing old worktrees beside the repository: `../openidea-designs`, `../openidea-game`, `../openidea-safety`, `../openidea-deploy`, later `../openidea-repos`.

## Your decisions

**Today**

1. Remove the "Made by OpenIDEA" line and track without saying anything anywhere.
2. Include the five review fixes.
3. Waiting briefs don't count towards the three open questions that stop new work.
4. Sub-tasks are assigned to you and follow your team's own ticket style.
5. Merge the approved designs into the original canvas.
6. Don't bring in changes from the original OpenIDEA project for now.
7. Install locally as soon as possible.

**Earlier**

- One Lead and one Architect for all repositories; Builders and the rest per repository.
- Work starts without asking only when one repository is clearly right and the code proves it.
- Only the repositories closest to the project are read, not all of them.
- A new repository is set up, then you are asked once.
- A Jira task is always named by its key.
- Follow is one tab, one line and one key. "Watch It Live" and All Live are gone. A followed Jira ticket is called "Watching". Steps are kept as long as the task's worktree.
- All code is written first; one agent builds and tests; one push.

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
- One `ide-agent` test fails now and then. It passes alone.
