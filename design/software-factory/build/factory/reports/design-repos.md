# Several repositories, for the factory: the design

Canvas: the proposal canvas (137 boards, 22 of them new). No repository file was changed.

**In one sentence:** the agents keep a short list of the repositories yours works with, a brief says which of them a ticket needs, and each task then works in one repository of its own, on the one board you have.

## 1. The boards

All are clickable, and every board but the sheet opens the whole prototype. The content is the canvas's example world, and every number on it is invented.

**Several repositories: how it works, and how the agents learn them**
- [ReposModel](Work board canvas, board ReposModel): The model on one sheet: what they know, a brief before work, one task in one repository. Who reads what, and where it stops
- [ReposFirst](Work board canvas, board ReposFirst): The first time: orders alone was read, by rules, and works with six others. You tick the list once
- [ReposReading](Work board canvas, board ReposReading): While it reads: what is known so far can be corrected at once. You can leave, or stop and keep what is there
- [ReposList](Work board canvas, board ReposList): What they know: a list, seen from orders. What has no owner stays in sight; one step further is only a name
- [ReposChanged](Work board canvas, board ReposChanged): Later, in Islands Light: what changed since you last looked. Your word stands until you change it
- [ReposOne](Work board canvas, board ReposOne): One repository: who uses it, what it uses, what it provides, where things are, and what the team learned
- [ReposEvidence](Work board canvas, board ReposEvidence): One connection: the line of code at both ends, and how the two were matched
- [ReposLearned](Work board canvas, board ReposLearned): While building: the Builder asks the Architect, a neighbour nobody had seen is read, and what was learned goes back

**The brief on a ticket: which repositories, and why**
- [BriefClear](Work board canvas, board BriefClear): One repository and clear evidence, in Islands Light: one line with its reasons and Undo. The work has started
- [BriefWaits](Work board canvas, board BriefWaits): Several change, so it waits for you: a word for each repository, its evidence under it, and how it lands. Everything can be changed
- [BriefCard](Work board canvas, board BriefCard): The same on the board: the bell on the card asks, and can be answered there
- [BriefUnread](Work board canvas, board BriefUnread): Something it needs could not be read, and a queue has no owner, in Islands Light: settle both in place, then approve
- [BriefSubTasks](Work board canvas, board BriefSubTasks): Approved: three sub-tasks in Jira, one for each repository. A sub-task carries its parent’s key; two wait for the first
- [BriefParent](Work board canvas, board BriefParent): The parent: where each part stands, and the brief folded to a line. It is Building as soon as one part is, and Done when all are

**One window for all of them**
- [ReposBoard](Work board canvas, board ReposBoard): One board, in Islands Light: a repository is named only where it is not orders. The icon narrows the board to one
- [ReposPlace](Work board canvas, board ReposPlace): Open a task and the window goes to its worktree, in its repository. The title bar says which, and lists the others
- [ReposTeam](Work board canvas, board ReposTeam): The team: one Lead and one Architect, Builders and Testers per repository, one limit for the machine
- [ReposNew](Work board canvas, board ReposNew): The first work in a repository asks once: where it is cloned, commands, team. The commands were tried already

**When it is not so simple**
- [ReposWrong](Work board canvas, board ReposWrong): In the wrong repository, found halfway: the Builder stops and says why. What was written is kept
- [ReposUpgrade](Work board canvas, board ReposUpgrade): A factory you have already, in Islands Light: one line, once. Nothing changes until you say so
- [ReposAlone](Work board canvas, board ReposAlone): No neighbours: the page is one line, and no card, filter or bar shows any of this
- [ReposNarrow](Work board canvas, board ReposNarrow): A window of 900 px: the columns that can wait are gone, the rest reads the same

22 is the top of the 16 to 22 asked for.

## 2. The model

The pain: a ticket for another repository cannot be worked on in this factory. The smallest thing that removes it is a task that knows its repository. Everything else serves that.

**1. A task carries one repository.**
- Its worktree, build and test commands, Builder and pull request follow from it. The board, the window and the Lead stay one.
- **What a task is:** its repository, its worktree and its own pull request id. Never a branch name: the person may switch the branch in the worktree, and two repositories can have the same branch.
- A ticket that needs several repositories becomes a parent with one Jira sub-task per repository. The parent is Building as soon as one part is, and Done when all are.
- Nothing is deleted when a check fails. "Could not look" counts as "has work in it".

**2. The knowledge: one page, Repositories.**
- For each repository: what it is, its owner, its commands, where things are, and what the team learned there.
- For each connection: what is used, by whom, and the line of code at both ends.
- How sure it is shows as one of four marks, with no percentages: both ends read, one end read, you said so, no owner found.

| Who builds it | What |
| --- | --- |
| Rules, no model | Home: addresses it calls, events, packages, pipelines, settings. Then names matched with the Git host. Then both ends joined |
| Architect | Only what rules leave: what a repository is for, where things are, names built in code |
| A second reader | Only connections seen from one end. It is not told the first answer |

- **How far:** home and its direct neighbours are read in full. One step further is a name, until a ticket leads there.
- **How it stays true:** files that changed are read again after a fetch or a landing, and before a brief. What a Builder learns goes back, as a line with Undo. What you correct wins; if the code says otherwise later, the page asks you.

**3. The brief, before Building.** The Architect gives each repository one word: Changes here, Affected (check it), Reuse from here, Not affected, Could not be read, No owner found. Its evidence is under it. It also says how the change lands: in order, on their own, or together.

| It starts by itself | It waits for the person |
| --- | --- |
| One repository, clear evidence. One line with the reasons and Undo | Several repositories change |
| | Something the change depends on could not be read, or has no owner |
| | The first work in a repository: copy, commands, team, once |

### Rejected

| Idea | Why not |
| --- | --- |
| A factory per repository, or a window per repository | Several boards for one Jira project. It is the pain again |
| One task with several worktrees | Checks, review, pull request and undo would each need "which one?". Few tickets need it, and sub-tasks cover them |
| A drawn network of everything | Pretty, and answers no question. One repository's page shows who uses it and what it uses |
| Reading every repository of the organisation | The owner decided on the closest ones. It costs money and goes stale |
| Percentages of certainty | Nobody can act on 72 % |
| Asking the model to find everything | Rules find addresses and packages exactly, for free, and can show the line |

### Where it could be overbuilt, and what I cut

- Cut: a settings page for reading, a history of the knowledge, teams with their own Lead, notes to other owners, linked landing with automatic roll-back.
- "Together" as a way to land is only "both approved, then merged one after the other". It is not one atomic step, and the page must not promise that.
- The second reader is the first thing to drop if the rules turn out good enough.
- Home alone stays as today: one more entry in the Factory list, with one line on its page. No marks, no filter, no notice.

## 3. What exists, and what must change

H = `crates/ide-host/src/factory/`, F = `crates/ide-factory/src/`, UI = `src/features/factory/`.

### It can build on

- **Attached projects.** `.openidea/workspace.json` (`crates/ide-workspace/src/workspace.rs`), attach and discover commands in `crates/ide-host/src/ops/project.rs`, Git over several roots (`crates/ide-vcs/src/roots.rs`), background clone. The factory reads none of it yet.
- **Parent and order.** Tasks already have `parent` and `after` (F`model.rs`), and `after` already holds a task back.
- **Members can already read outside the project**, except secrets and the factory's data (H`permit.rs`, H`confine.rs`). They write only in their own worktree.
- **Jira parent, epic and sub-tasks are read** by the client (`crates/ide-jira/src/model.rs`), but the factory's `Mirror` leaves them out.
- **An endpoint scan** (`crates/ide-host/src/ops/routes.rs`) and dependency reading (`crates/ide-workspace/src/dependencies/`). The parsers of the scan are TypeScript and need the window open.

### Build list, in order

S = days, M = one to two weeks, L = more, for one person. These sizes are my judgement from reading the code, not measured.

| # | What | Where | Size |
| --- | --- | --- | --- |
| 0 | **Faults that exist today and get worse with several repositories** (list below) | several | M |
| 1 | A task carries its repository; older tasks read as home | F`model.rs`, state, bindings | S |
| 2 | Places per repository: root, worktree folder, data. Today there is one `Places {root, data, worktrees}` | H`resources.rs`, `workspace.rs`, `mod.rs` | L |
| 3 | Commands, team and base branch per repository. Today one `Commands` pair and one `Delegation.branch` | F`files.rs`, `model.rs`, landing | M |
| 4 | Pull requests per task: its own remote, and its id kept with the task. Today `origin` | H`review.rs`, `runner.rs`, `mirror.rs` | M |
| 5 | Limits for the machine, over all repositories **and** over all open factories. Today processes of other open projects are not counted | H`resources.rs`, F`model.rs` | M |
| 6 | Approval for the first work in a repository, with its commands tried in a copy | H`discovery.rs`, UI`task/` | M |
| 7 | The board and window: mark, filter, place list by repository, Project window, team rows | UI`board/`, `manage/`, `src/workbench/`, `workPlaces.ts` | M |
| | **After 7 the pain is gone:** a ticket for another repository can be handed over, with the repository chosen by hand | | |
| 8 | Read-only copies of neighbours, kept in app data, fetched and cleaned | H, `ide-vcs` | M |
| 9 | Knowledge: files, reader by rules, matching with the Git host. Queues and pipeline contents have no reader today; endpoint parsers must run in the host | new module in F and H | L |
| 10 | Architect and second reader fill in the rest; refresh; what was learned; corrections | H`prompts.rs`, runner, F | M |
| 11 | Page Repositories: list, one, evidence, first run, changes | UI`manage/` | M |
| 12 | The brief as a step in `hand_to_team`. Today the card goes straight to Planned | F`engine/mirror.rs`, H`prompts.rs`, UI`task/` | L |
| 13 | Jira sub-tasks: create them (no call creates an issue today), read parents in the mirror, roll the parent up | `ide-jira`, H`mirror.rs`, F | M |
| 14 | Landing in order, on their own, together | F engine, H`landing.rs` | M |
| 15 | Wrong repository found halfway: move, needs both, stay | F engine, UI`task/` | S |
| 16 | An existing factory: nothing changes, one notice | F state, UI | S |

### Step 0: faults in today's code

Found by a teammate or by me, and read in the code. None was run. None is fixed or decided.

| Fault | Where |
| --- | --- |
| Clean-up deletes when its last look fails: `changed.is_ok_and(…)` is false on an error, so it falls through to the deletion | H`resources.rs`, `finish_move` |
| The recorded branch is whatever is checked out in the worktree, or the one before. A known folder is given back without looking, on purpose: the person may switch the branch | F`engine/work.rs:374`, H`workspace.rs:43` |
| A pull request is looked up by branch name, and a finished one is taken as this task's. A branch name used twice gives an old, merged pull request | H`review.rs:147`, `crates/ide-azure-devops/src/api.rs:150` |
| The snapshot for a commit does not compare the recorded branch with the one checked out | H`committer/snapshot.rs:52` |
| A review vote is posted by pull request number, not for the commit that was read | H`reviewing.rs:396` |
| A new branch name is checked against local branches only, not those on the remote | H`workspace.rs:135` |
| History of a ticket is kept by its key alone | UI`task/workHistory.ts:43` |
| Details are kept by task number and drafts are not cleared when the project changes | UI`store.ts` |


## 4. Risks

1. **A wrong placement that starts by itself.** Work is written in the wrong repository. Eased by: evidence on the line, Undo, a Builder who stops, no landing without a pull request.
2. **Knowledge that looks complete and is not.** Names built in code, addresses set at deployment, queues made by hand. Eased by: the mark for one end, and "No owner found" staying in sight. A brief must say what it could not read.
3. **Sub-tasks are seen by the person's team.** They are made in Jira under the person's name. So only after Approve. Undo in Jira may not be allowed for them; then the line must say so.
4. **Reading other repositories brings foreign text to an agent.** A file there can carry instructions. Neighbours are read-only and their text is data.
5. **No sandbox on Windows, nor for Xcode projects.** "Read only" is then a rule the member is told, not one the machine keeps.
6. **Several pull requests are not one.** Between the first and the second landing, main in one repository is ahead of the other. The order in the brief must keep each step working alone.
7. **Azure DevOps only.** Pull requests of the factory work with no other host today. A neighbour on another host can be read, not landed.
8. **Disk and time.** Copies, worktrees and builds for each repository.

## 5. Questions for the person

None of these is decided. Each has the default I drew.

| # | Question | Recommended |
| --- | --- | --- |
| 1 | How far outward does it read? | Direct neighbours in full, one step further as names |
| 2 | Does a newly found neighbour join by itself? | Yes, read only, with its evidence and Undo. Working there asks once |
| 3 | What happens to a factory you have already? | Nothing by itself. One notice, once, that leads to the list to tick |
| 4 | What does the Project window show? | Home, and the repository of the task you are in. "Every Repository" is in its menu |
| 5 | Where is the knowledge kept, and is it committed? | Plain files beside the factory's others in `.openidea/factory/`, not committed until you choose it. Copies stay in app data |
| 6 | Does a ticket wait when it touches something with no known owner? | Yes, but only when the change depends on it. Otherwise the brief says so and goes on |
| 7 | Who makes the sub-tasks in Jira? | The factory, under your name, only after you approve the brief |
| 8 | Is your own folder of a neighbour used, or a separate copy? | Yours for worktrees if there is one, else it is cloned when you approve. Reading always uses a separate copy, so your folder is never touched |
| 9 | Build it all at once, or stop after step 7 to try it? | All of it, as decided, but use steps 1 to 7 first: they remove the pain without any knowledge |
| 10 | Are the faults of step 0 fixed first? | Yes, the deletion one now, whatever happens with the rest |

## 6. What is not drawn

- The dialog to ask for access, and signing in to a second Git host
- The parent when one part lands and the next fails
- "Together" beyond its choice in the brief
- Jira refusing to make a sub-task, or a project without sub-tasks
- The clone of a neighbour while it runs, or when it fails. ReposNew shows only that it is not on this machine and will be cloned
- Remote development and Windows
- Limits and use per repository: the machine-wide count is on the Team page only
- Only the Repositories list has a board of its own at 900 px

## 7. How it was checked

- Each new board was looked at in Islands Dark and Islands Light at 1440 px. Only one theme of each is on the canvas.
- By script, on the final build: 137 boards render with no page errors, no unfilled text and no page overflow. The first picture of each of the 115 older boards is pixel for pixel what it was.
- A click test of the new boards passes, and 11 main steps were done with Tab and Enter alone.
- At 900 px I looked at the pages Repositories (list, first run, reading, one, evidence), Team and the ticket pages. Text wraps, and the two pieces of code stand under each other. Two things stay: the last column of the older role table on the Team page is cut, and the board scrolls sideways, as before.
- The last change was to the 22 new boards only. The 115 older ones on the canvas are from the build just before it; the difference between the two does not show on them.
- Shared canvas files I had to touch, in `scratch/wb2/`: `src/board.mjs` (places on a card and the filter icon), `src/run.mjs` (repository in the title bar and headings in the place list), `src/pages.mjs`, `logic/one.js` (one line), `build.mjs`, `boards.mjs`, `canvas2.mjs`. The new parts show only on the new boards.
- My own files there: `src/repos.mjs`, `logic/repos.js`, `boards-repos.mjs`. Click test: `scratch/tools/repos-walk.mjs`.
