# Plan: build the approved canvas, all of it

96 artboards, 44 packages, 2 phases: every coder at once, then one integrator. The proof that nothing is left out is `INVENTORY.md`; every package has a self-contained brief `pkg-<nn>-<name>.md`; the integrator works from `INTEGRATE.md`, the testers from `TEST-PLAN.md`.

## 1. How the work is cut

- **Start only on a quiet tree.** The coders start from the tree as the present integration leaves it, committed. Not before.
- **All 44 at the same time, or in any order.** Nobody waits for anybody, because the names and shapes between packages are fixed in section 5 and nobody builds. If not all can run at once, take them in the order of section 3's waves: it lowers guessing, it is not needed for safety.
- **One owner per file.** A script checked 763 files: none has two owners, every existing one exists, every new one does not (`node tools/check.mjs`; run it again before the coders start, since the tree has moved).
- **Files nobody edits:** `src/platform/locales/text/*.json` (fragments in `text/`), `src/bindings.ts` (generated), `src/features/index.ts`, keymaps (nothing new is needed), `Cargo.toml`, `Cargo.lock`, `package.json`, `plugins/themes.md` (generated).
- **The sample-scene registry** `src/features/factory/sample/scene.ts` belongs to 15. 42, 43 and 37 write the scenes, named exactly as the artboards.
- The tree does not compile between the first coder's first line and the integrator's last fix. That is planned.

## 2. Packages

| | Package | What | Files | Artboards |
|---|---|---|---|---|
| 01 | [contracts](pkg-01-contracts.md) | Every shared Rust type, action, effect and command of this round, and their dispatch | 11 + 0 new | - |
| 02 | [task-engine](pkg-02-task-engine.md) | Overview text, asking the Lead inside a task, posting at once, Jira history, approvals and build state, taking found work off and back | 23 + 1 new | Task, TaskReword, TaskChatWriting, TaskChatAnswer, TaskChatJira, TaskHistory, TaskHistoryJira, TicketFollowed |
| 03 | [rules-engine](pkg-03-rules-engine.md) | Rules with a name, a group and earlier wordings; proposals that come from a message; look-backs as values; Health's offer for .gitignore | 7 + 1 new | FactoryRules, FactoryProposal, FactoryReword, FactoryApplied, CommitHealth |
| 04 | [limits-engine](pkg-04-limits-engine.md) | What the IDE takes apart from what the project takes, your own starts in the line, giving access back | 8 + 0 new | FactoryLimits, FactoryFull, RunWaits, FactoryAccess |
| 05 | [agent-tools](pkg-05-agent-tools.md) | The agents' tools and instructions: ticket keys, the overview, rules for everybody, rule proposals, the Committer at the hand-over | 5 + 0 new | CommitWork, FactoryProposal, TaskReword |
| 06 | [setup-review](pkg-06-setup-review.md) | The kept review of a project: found work with its column and owner, facts, the plan's order, corrections while it is read | 5 + 1 new | SetupReading, SetupReady, SetupCard, SetupNothing |
| 07 | [setup-host](pkg-07-setup-host.md) | Reading the project, building and testing a copy of main, the Lead before the start, a repository for a project without one | 8 + 4 new | SetupStart, SetupReading, SetupReady, SetupNoGit, SetupRemote, SetupTool, SetupFailing |
| 08 | [start-undo-runner](pkg-08-start-undo-runner.md) | Starting with the team's cards and yours, a task that goes on from your branch, Undo the Start, and the runner's new effects | 9 + 1 new | SetupStarted, SetupUndoLight |
| 09 | [commit-sort](pkg-09-commit-sort.md) | The Committer's pure half: finding secrets, sorting files, checking the agent's answer, masking diffs | 0 + 4 new | CommitTask, CommitLeft, CommitLeftLight, CommitSecret |
| 10 | [commit-git](pkg-10-commit-git.md) | The Committer's Git half: the snapshot on a hidden ref, the commits in a separate checkout, never past a push, the agent that groups and names; Sort and Commit for your own checkout | 1 + 6 new | CommitTask, CommitWork, CommitSecret, CommitOwn, CommitOwnPlan |
| 11 | [commit-engine](pkg-11-commit-engine.md) | The Committer in the record: its role, its sheet on the task, its questions, your moves with Undo; the factory's own files at landing | 5 + 2 new | CommitTask, CommitLeft, CommitAsk, CommitSecret, CommitTeam |
| 12 | [run-host](pkg-12-run-host.md) | A run knows its place, its start and its owner; Take Over; ports by place | 8 + 0 new | RunTask, RunOpen, RunTaken, RunWaits |
| 13 | [build-host](pkg-13-build-host.md) | Building in a place and remembering how it went there | 2 + 1 new | BuildRunning, BuildFailed, RunPlaces |
| 14 | [motion-tokens](pkg-14-motion-tokens.md) | The motion parts every page uses, the new tokens, and the sentences in DESIGN.md | 6 + 12 new | MotionSheet, MotionSheetLight |
| 15 | [seams](pkg-15-seams.md) | What several frontend packages share: icons, faces, names, the client, the store, where the tab works, the list of sample scenes | 16 + 22 new | - |
| 16 | [notices](pkg-16-notices.md) | Notices at the left of the status bar, where the path was | 14 + 0 new | Notice, NoticeWarn, NoticeError, NoticeLight, NoticeNarrow |
| 17 | [documents](pkg-17-documents.md) | One way to draw a ticket, a comment and a message, with a real table | 6 + 7 new | TaskTicket, TaskTable, TaskComment |
| 18 | [task-shell](pkg-18-task-shell.md) | One page for a task and its ticket: routing, header, ticket card, order of the page, Escape | 37 + 5 new | Task, TaskTicket, TaskLight, TaskNarrow, TaskNarrowDetails, TicketNew, TicketFollowed, TaskBuilding, TaskFailed, TaskDone, MotionTicket |
| 19 | [overview-criteria](pkg-19-overview-criteria.md) | What a task is for and where it stands, reworded on request, and its acceptance criteria | 3 + 7 new | Task, TaskReword, TaskBuilding, TaskFailed, TaskDone, TicketNew, TicketFollowed |
| 20 | [details-history](pkg-20-details-history.md) | Details beside or over the page, and the history of a task put together from every source | 11 + 6 new | Task, TaskNarrowDetails, TicketNew, TicketFollowed, TaskDone, TaskHistory, CommitTask |
| 21 | [activity](pkg-21-activity.md) | Activity: tabs, one filter button, newest first, days, history rows, questions in place | 10 + 2 new | Task, TaskComment, TaskHistory, TaskHistoryJira, MotionStory |
| 22 | [rows](pkg-22-rows.md) | One row for a message and a comment, with state as an icon and two buttons | 31 + 0 new | Task, TaskComment, TaskChatJira, MotionAttach |
| 23 | [chat](pkg-23-chat.md) | The chat docked under a task: where words go, what they are about, the answer right above the box | 10 + 7 new | TaskChat, TaskChatWriting, TaskChatAnswer, TaskChatJira, MotionChat, MotionAttach |
| 24 | [factory-frame](pkg-24-factory-frame.md) | The Factory view of the Work tab with its eight sections, its count, and the way every older link gets there | 13 + 5 new | Factory, FactoryBoard, FactoryLimitsNarrow, FactoryFull |
| 25 | [health](pkg-25-health.md) | Health: five numbers, what the Lead suggests in folded rows, what was fixed by itself | 6 + 5 new | Factory, FactoryOpen, FactoryLight, FactoryApplied, CommitHealth, MotionHealth |
| 26 | [health-rules](pkg-26-health-rules.md) | Rules in effect one line each, changed in place; the Lead's new wordings; the box under Health; looking back | 1 + 11 new | FactoryRules, FactoryRulesLight, FactoryManyRules, FactoryAsk, FactoryProposal, FactoryProposalLight, FactoryReword, MotionHealthAsk |
| 27 | [limits](pkg-27-limits.md) | Limits and use as one table, edited in place, and the popup of the status bar | 7 + 3 new | FactoryLimits, FactoryLimitsNarrow, FactoryLimitsEdit, FactoryLimitsLight, FactoryFull, RunWaits |
| 28 | [team-access](pkg-28-team-access.md) | Team and delegation edited where they stand, what the Committer keeps to, access given | 3 + 7 new | FactoryTeam, FactoryTeamEdit, FactoryAccess, CommitTeam, CommitRules |
| 29 | [record-sections](pkg-29-record-sections.md) | Your edits, Versions, Skills and Sources as tables in the Factory view | 6 + 1 new | Factory |
| 30 | [board](pkg-30-board.md) | The board: cards by their Jira key, short counters, the empty and first states, the ask popover | 37 + 0 new | FactoryBoard, CommitAsk, MotionBoard, MotionHand |
| 31 | [lead-window](pkg-31-lead-window.md) | The Lead window: names, one Health line, the exchange from Health; and where the tab works, told to Run, Build and Git | 35 + 2 new | MotionAsk, MotionLead, FactoryAsk, CommitAsk, RunBoard, RunPlaces |
| 32 | [setup-page](pkg-32-setup-page.md) | From one command to a plan on the Work tab: start page, reading, facts, what is missing, the start and its Undo | 22 + 13 new | SetupFind, SetupSettings, SetupStart, SetupReading, SetupReady, SetupReadyLight, SetupStarted, SetupUndoLight, SetupNoGit, SetupRemote, SetupNothing, SetupNarrow |
| 33 | [setup-plan](pkg-33-setup-plan.md) | The found work as cards before the start: whose each is, where it came from, the popovers of the facts, and the Lead who only reads | 0 + 10 new | SetupReading, SetupReady, SetupReadyLight, SetupCard, SetupTool, SetupFailing, SetupNothing |
| 34 | [changes-commit](pkg-34-changes-commit.md) | Changes with the Committer's commits and what it left out, and why | 15 + 7 new | CommitTask, CommitLeft, CommitLeftLight, CommitWork, CommitClean, CommitSecret |
| 35 | [own-commit](pkg-35-own-commit.md) | Sort and Commit… for your own changes in the Commit window | 3 + 5 new | CommitOwn, CommitOwnPlan |
| 36 | [title-bar](pkg-36-title-bar.md) | The place button, the branch of the tab, the order and the narrow rules of the title bar | 13 + 4 new | RunBoard, RunTask, RunTaskLight, RunPlaces, RunNarrow |
| 37 | [run-widget](pkg-37-run-widget.md) | Run works in the tab's place: one identity per place, faces, no jump to what an agent starts | 17 + 4 new | RunBoard, RunTask, RunTaskLight, RunNarrow, RunWaits, BuildRunning, MotionRun |
| 38 | [run-chooser](pkg-38-run-chooser.md) | The Run dropdown and the console header: what runs everywhere, what can start here, Take Over | 8 + 3 new | RunOpen, RunOpenLight, RunTaken, RunWaits |
| 39 | [build](pkg-39-build.md) | Build in its own group with its state, its menu and its window | 8 + 4 new | RunBoard, RunTask, BuildRunning, BuildFailed, BuildFailedLight, MotionRun |
| 40 | [sweep-work](pkg-40-sweep-work.md) | Names by Jira key and stronger lines on Standup, Plan, Team, Browser and Design | 47 + 0 new | - |
| 41 | [sweep-task-views](pkg-41-sweep-task-views.md) | Names by Jira key and stronger lines on Review, Checks, Flows, Usage and proof | 52 + 0 new | - |
| 42 | [sample-task](pkg-42-sample-task.md) | The made-up story of a task, its ticket and its commits, one scene per artboard | 24 + 4 new | - |
| 43 | [sample-factory](pkg-43-sample-factory.md) | The made-up factory and the made-up project before its start, one scene per artboard | 12 + 3 new | - |
| 44 | [docs](pkg-44-docs.md) | The guide in English and Chinese says what the pages now show | 18 + 0 new | - |

## 3. What leans on what

Backend: **01** declares every shared type, action, effect and command and sends each to its function. The functions live in 02 (overview, asking, posting, history), 03 (rules), 04 (limits), 08 (start, undo, runner), 11 (commits in the record). 05 gives the agents their tools and words. **09 → 10 → 11**: 09 is pure (find secrets, sort, check the answer), 10 does Git, 11 keeps the record; 05 calls `committer::hand_over` of 10 at `board_built`. 06 is the kept review, 07 reads and tries the project and fills it, 08 starts from it. 12 declares the run types, 13 the build types; both use 04's `person_start`.

Frontend: **14** (motion) and **15** (icons, names, client, store, the place service, scenes) are used by all. **17** draws text for 18-23, 26, 41. **18** places what 19, 20, 21, 23 export. **24** gives the frame to 25-29. **31** publishes where the tab works; 36-39 and 35 read it. **30** shows 32's start page and 33's plan where the board would be; 31 shows 33's Lead. **34** gives 20 one line for Details. **16** changes how every notice looks; nobody has to do anything for it but choose level and words well.

Waves, if they can't all start together: 01 09 14 15 17 · 02 03 04 06 10 11 12 13 · 05 07 08 16 18 24 31 36 · 19-23 25-30 32-35 37-39 · 40-44.

The five that need the most care, so the best hands: **10** (nothing may be lost, nothing may leak), **12** (every project's Run goes through it), **18** (two pages become one), **01** (all others compile against it), **08** (undo of a start).

## 4. Files by package

**01 contracts** `crates/ide-factory/src/model.rs`, `crates/ide-factory/src/state.rs`, `crates/ide-factory/src/store.rs`, `crates/ide-factory/src/engine.rs`, `crates/ide-factory/src/policy.rs`, `crates/ide-factory/src/lib.rs`, `crates/ide-factory/src/engine/view.rs`, `crates/ide-factory/src/engine/scenarios.rs`, `crates/ide-factory/src/engine/tests.rs`, `crates/ide-factory/src/engine/tests/on_word.rs`, `crates/ide-host/src/ops/factory.rs`

**02 task-engine** `crates/ide-factory/src/engine/talk.rs`, `crates/ide-factory/src/engine/comments.rs`, `crates/ide-factory/src/engine/comments/tests.rs`, `crates/ide-factory/src/engine/worked.rs`, `crates/ide-factory/src/engine/mirror.rs`, `crates/ide-factory/src/engine/review.rs`, `crates/ide-factory/src/engine/reviewing.rs`, `crates/ide-factory/src/standup.rs`, `crates/ide-factory/src/engine/standup.rs`, `crates/ide-host/src/factory/comments.rs`, `crates/ide-host/src/factory/mirror.rs`, `crates/ide-host/src/factory/review.rs`, `crates/ide-host/src/factory/reviewing.rs`, `crates/ide-host/src/factory/worked.rs`, `crates/ide-jira/src/activity.rs`, `crates/ide-jira/src/comment.rs`, `crates/ide-jira/src/wiki.rs`, `crates/ide-jira/src/lib.rs`, `crates/ide-jira/src/api.rs`, `crates/ide-host/src/ops/jira.rs`, `crates/ide-factory/src/engine/orders.rs`, `crates/ide-factory/src/engine/ticket.rs`, `crates/ide-factory/src/engine/outside.rs`. New: `crates/ide-factory/src/engine/overview.rs`

**03 rules-engine** `crates/ide-factory/src/health.rs`, `crates/ide-factory/src/health/tests.rs`, `crates/ide-factory/src/engine/heal.rs`, `crates/ide-factory/src/engine/learn.rs`, `crates/ide-factory/src/retro.rs`, `crates/ide-factory/src/engine/goal.rs`, `crates/ide-factory/src/memory.rs`. New: `crates/ide-factory/src/engine/rules.rs`

**04 limits-engine** `crates/ide-factory/src/limits.rs`, `crates/ide-factory/src/line.rs`, `crates/ide-factory/src/usage.rs`, `crates/ide-factory/src/engine/access.rs`, `crates/ide-host/src/factory/resources.rs`, `crates/ide-host/src/factory/gate.rs`, `crates/ide-host/src/factory/serving.rs`, `crates/ide-host/src/factory/usage.rs`

**05 agent-tools** `crates/ide-host/src/factory/tools.rs`, `crates/ide-host/src/factory/prompts.rs`, `crates/ide-host/src/factory/craft.rs`, `crates/ide-host/src/factory/permit.rs`, `crates/ide-host/src/factory/cli.rs`

**06 setup-review** `crates/ide-factory/src/setup.rs`, `crates/ide-factory/src/setup/cards.rs`, `crates/ide-factory/src/setup/evidence.rs`, `crates/ide-factory/src/setup/tests.rs`, `crates/ide-factory/src/kinds.rs`. New: `crates/ide-factory/src/setup/facts.rs`

**07 setup-host** `crates/ide-host/src/factory/discovery.rs`, `crates/ide-host/src/factory/discovery/files.rs`, `crates/ide-host/src/factory/discovery/trackers.rs`, `crates/ide-host/src/factory/discovery/history.rs`, `crates/ide-host/src/factory/discovery/sessions.rs`, `crates/ide-host/src/factory/discovery/tests.rs`, `crates/ide-host/src/factory/checks.rs`, `crates/ide-host/src/factory/discovery/quipu.rs`. New: `crates/ide-host/src/factory/discovery/look.rs`, `crates/ide-host/src/factory/discovery/trying.rs`, `crates/ide-host/src/factory/discovery/talk.rs`, `crates/ide-host/src/factory/discovery/repository.rs`

**08 start-undo-runner** `crates/ide-factory/src/engine/start.rs`, `crates/ide-factory/src/factory.rs`, `crates/ide-factory/src/factory/tests.rs`, `crates/ide-factory/src/files.rs`, `crates/ide-host/src/factory/mod.rs`, `crates/ide-host/src/factory/runner.rs`, `crates/ide-host/src/factory/versions.rs`, `crates/ide-host/src/factory/on_word.rs`, `crates/ide-host/tests/integration/factory.rs`. New: `crates/ide-host/src/factory/undo_start.rs`

**09 commit-sort** no existing file. New: `crates/ide-factory/src/secrets.rs`, `crates/ide-factory/src/secrets/tests.rs`, `crates/ide-factory/src/commits.rs`, `crates/ide-factory/src/commits/tests.rs`

**10 commit-git** `crates/ide-host/src/factory/git.rs`. New: `crates/ide-host/src/factory/committer.rs`, `crates/ide-host/src/factory/committer/snapshot.rs`, `crates/ide-host/src/factory/committer/stage.rs`, `crates/ide-host/src/factory/committer/ask.rs`, `crates/ide-host/src/factory/committer/own.rs`, `crates/ide-host/src/factory/committer/tests.rs`

**11 commit-engine** `crates/ide-factory/src/engine/work.rs`, `crates/ide-factory/src/engine/team.rs`, `crates/ide-factory/src/engine/decide.rs`, `crates/ide-host/src/factory/landing.rs`, `crates/ide-factory/src/change.rs`. New: `crates/ide-factory/src/engine/commits.rs`, `crates/ide-factory/src/engine/commits/tests.rs`

**12 run-host** `crates/ide-run/src/lib.rs`, `crates/ide-run/src/process.rs`, `crates/ide-remote/src/target.rs`, `crates/ide-host/src/ops/run.rs`, `crates/ide-host/src/checkout_ports.rs`, `crates/ide-host/src/mcp/run/configs.rs`, `crates/ide-host/src/mcp/run/exec.rs`, `crates/ide-core/src/event.rs`

**13 build-host** `crates/ide-host/src/ops/build.rs`, `crates/ide-host/src/mcp/run/build.rs`. New: `crates/ide-host/src/ops/build/record.rs`

**14 motion-tokens** `src/ui/index.ts`, `src/styles/tokens.css`, `src/styles/global.css`, `DESIGN.md`, `src/platform/motion.ts`, `playwright.config.ts`. New: `src/ui/motion/index.ts`, `src/ui/motion/names.ts`, `src/ui/motion/engine.ts`, `src/ui/motion/MotionGroup.tsx`, `src/ui/motion/Fold.tsx`, `src/ui/motion/CountText.tsx`, `src/ui/motion/Dots.tsx`, `src/ui/motion/useLeave.ts`, `src/ui/motion/motion.module.css`, `src/ui/motion/motion.test.tsx`, `src/ui/motion/engine.test.ts`, `e2e/motion.spec.ts`

**15 seams** `src/ui/icons.tsx`, `src/features/factory/shared/RoleFace.tsx`, `src/features/factory/shared/RoleFace.module.css`, `src/features/factory/shared/RoleFace.test.tsx`, `src/features/factory/shared/ticketSummary.ts`, `src/features/factory/shared/ticketSummary.test.ts`, `src/features/factory/client.ts`, `src/features/factory/store.ts`, `src/features/factory/store.test.ts`, `src/features/factory/index.ts`, `src/features/factory/sample/client.ts`, `src/features/factory/sample/client.test.ts`, `src/features/factory/sample/current.ts`, `src/features/factory/sample/scene.ts`, `src/features/factory/sample/people.ts`, `src/workbench/contributions.ts`. New: `src/ui/openidea/general/hourglass.svg`, `src/ui/openidea/general/hourglass_dark.svg`, `src/ui/openidea/general/expand.svg`, `src/ui/openidea/general/expand_dark.svg`, `src/ui/openidea/general/gauge.svg`, `src/ui/openidea/general/gauge_dark.svg`, `src/ui/openidea/general/idea.svg`, `src/ui/openidea/general/idea_dark.svg`, `src/ui/openidea/general/pulse.svg`, `src/ui/openidea/general/pulse_dark.svg`, `src/ui/openidea/general/doneSmall.svg`, `src/ui/openidea/general/doneSmall_dark.svg`, `src/ui/openidea/general/failedSmall.svg`, `src/ui/openidea/general/failedSmall_dark.svg`, `src/ui/openidea/agents/roleCommitter.svg`, `src/ui/openidea/agents/roleCommitter_dark.svg`, `src/ui/RoleFace.tsx`, `src/ui/RoleFace.module.css`, `src/features/factory/shared/names.ts`, `src/features/factory/shared/names.test.ts`, `src/workbench/contributions/workPlaces.ts`, `src/workbench/contributions/workPlaces.test.ts`

**16 notices** `src/workbench/StatusNews.tsx`, `src/workbench/StatusNews.module.css`, `src/workbench/StatusNews.test.tsx`, `src/workbench/newsModel.ts`, `src/workbench/notificationStore.ts`, `src/workbench/notificationStore.test.ts`, `src/workbench/StatusBar.tsx`, `src/workbench/StatusBar.module.css`, `src/workbench/StatusBar.test.tsx`, `src/workbench/Workbench.test.tsx`, `src/features/factory/board/notify.ts`, `src/features/factory/board/notify.test.ts`, `e2e/statusNews.spec.ts`, `e2e/notificationBalloonLayout.spec.ts`

**17 documents** `src/features/factory/shared/MessageText.tsx`, `src/features/factory/shared/MessageText.module.css`, `src/features/factory/shared/message-blocks.ts`, `src/features/factory/shared/message-blocks.test.ts`, `src/features/factory/shared/ui.tsx`, `src/features/factory/shared/ui.module.css`. New: `src/features/factory/shared/DocTable.tsx`, `src/features/factory/shared/DocTable.module.css`, `src/features/factory/shared/DocTable.test.tsx`, `src/features/factory/shared/tableColumns.ts`, `src/features/factory/shared/tableColumns.test.ts`, `src/features/factory/shared/MessageText.test.tsx`, `e2e/factory-documents.spec.ts`

**18 task-shell** `src/features/factory/task/TaskPage.tsx`, `src/features/factory/task/TaskHeader.tsx`, `src/features/factory/task/TaskHeader.module.css`, `src/features/factory/task/Overview.tsx`, `src/features/factory/task/Overview.module.css`, `src/features/factory/task/JiraText.tsx`, `src/features/factory/task/JiraText.module.css`, `src/features/factory/task/JiraText.test.tsx`, `src/features/factory/task/TicketPage.tsx`, `src/features/factory/task/TicketPage.module.css`, `src/features/factory/task/TicketPage.test.tsx`, `src/features/factory/task/ticket.ts`, `src/features/factory/task/jira.ts`, `src/features/factory/task/jira.test.ts`, `src/features/factory/task/ticketModel.ts`, `src/features/factory/task/ticketModel.test.ts`, `src/features/factory/task/activate.ts`, `src/features/factory/task/activate.test.ts`, `src/features/factory/task/menu.ts`, `src/features/factory/task/open.ts`, `src/features/factory/task/open.test.ts`, `src/features/factory/task/places.ts`, `src/features/factory/task/places.test.ts`, `src/features/factory/task/task.module.css`, `src/features/factory/task/pages.test.tsx`, `src/features/factory/task/Trouble.tsx`, `src/features/factory/task/Trouble.module.css`, `src/features/factory/task/banner.tsx`, `src/features/factory/task/banner.test.tsx`, `src/features/factory/task/taskViews.ts`, `src/features/factory/task/taskViews.test.ts`, `src/features/factory/task/TicketPullRequests.tsx`, `e2e/factory-task.spec.ts`, `e2e/factory-ticket.spec.ts`, `src/features/factory/shared/StatusChip.tsx`, `src/features/factory/shared/StatusChip.module.css`, `src/features/factory/shared/StatusChip.test.tsx`. New: `src/features/factory/task/TicketCard.tsx`, `src/features/factory/task/TicketCard.module.css`, `src/features/factory/task/TicketCard.test.tsx`, `src/features/factory/task/pageOf.ts`, `src/features/factory/task/pageOf.test.ts`

**19 overview-criteria** `src/features/factory/task/CheckList.tsx`, `src/features/factory/task/checkList.module.css`, `src/features/factory/task/standing.ts`. New: `src/features/factory/task/OverviewText.tsx`, `src/features/factory/task/OverviewText.module.css`, `src/features/factory/task/OverviewText.test.tsx`, `src/features/factory/task/overviewLines.ts`, `src/features/factory/task/overviewLines.test.ts`, `src/features/factory/task/CheckList.test.tsx`, `e2e/factory-overview.spec.ts`

**20 details-history** `src/features/factory/task/Properties.tsx`, `src/features/factory/task/Properties.module.css`, `src/features/factory/task/LinksPage.tsx`, `src/features/factory/task/parts.tsx`, `src/features/factory/shared/ticketWork.ts`, `src/features/factory/shared/ticketWork.test.ts`, `src/features/factory/shared/needs.ts`, `src/features/factory/shared/needs.test.tsx`, `src/features/factory/shared/pullRequest.ts`, `src/features/factory/shared/pullRequest.test.ts`, `src/features/factory/shared/format.ts`. New: `src/features/factory/task/Details.tsx`, `src/features/factory/task/Details.module.css`, `src/features/factory/task/Details.test.tsx`, `src/features/factory/task/historyLines.ts`, `src/features/factory/task/historyLines.test.ts`, `src/features/factory/task/jiraHistory.ts`

**21 activity** `src/features/factory/task/Activity.tsx`, `src/features/factory/task/Activity.module.css`, `src/features/factory/task/Activity.test.tsx`, `src/features/factory/task/stream.ts`, `src/features/factory/task/stream.test.ts`, `src/features/factory/task/activityActions.ts`, `src/features/factory/task/activityState.ts`, `src/features/factory/task/log.ts`, `src/features/factory/task/log.test.ts`, `e2e/factory-activity.spec.ts`. New: `src/features/factory/task/ActivityFilter.tsx`, `src/features/factory/task/HistoryRow.tsx`

**22 rows** `src/features/factory/shared/Message.tsx`, `src/features/factory/shared/Message.module.css`, `src/features/factory/shared/Message.test.tsx`, `src/features/factory/shared/CommentCard.tsx`, `src/features/factory/shared/CommentCard.module.css`, `src/features/factory/shared/CommentCard.test.tsx`, `src/features/factory/shared/CommentThread.tsx`, `src/features/factory/shared/CommentThread.module.css`, `src/features/factory/shared/comments.ts`, `src/features/factory/shared/comments.test.ts`, `src/features/factory/shared/decide.ts`, `src/features/factory/shared/decide.test.ts`, `src/features/factory/shared/hostWords.ts`, `src/features/factory/shared/hostWords.test.ts`, `src/features/factory/shared/hostSentences.ts`, `src/features/factory/task/Brought.tsx`, `src/features/factory/task/Brought.module.css`, `src/features/factory/task/snippet.ts`, `src/features/factory/task/snippet.test.ts`, `src/features/factory/task/doing.ts`, `src/features/factory/task/took.ts`, `src/features/factory/shared/mentions.ts`, `src/features/factory/shared/mentions.test.ts`, `src/features/factory/shared/voice.ts`, `src/features/factory/shared/voice.test.ts`, `src/features/factory/shared/Unread.tsx`, `src/features/factory/shared/unread.module.css`, `src/features/factory/shared/FileLabel.tsx`, `src/features/factory/shared/FileLabel.module.css`, `src/features/factory/shared/FileLabel.test.tsx`, `src/features/factory/shared/attachments.ts`

**23 chat** `src/features/factory/task/ActivityBox.tsx`, `src/features/factory/task/ActivityBox.module.css`, `src/features/factory/task/TicketBox.tsx`, `src/features/factory/task/TicketBox.module.css`, `src/features/factory/task/askLine.ts`, `src/features/factory/task/askLine.test.ts`, `src/features/factory/shared/WriteBox.tsx`, `src/features/factory/shared/WriteBox.module.css`, `src/features/factory/shared/improve.ts`, `src/features/factory/shared/improve.test.ts`. New: `src/features/factory/task/Exchange.tsx`, `src/features/factory/task/Exchange.module.css`, `src/features/factory/task/exchange.ts`, `src/features/factory/task/exchange.test.ts`, `src/features/factory/task/Attached.tsx`, `src/features/factory/task/ActivityBox.test.tsx`, `e2e/factory-chat.spec.ts`

**24 factory-frame** `src/features/factory/manage/state.ts`, `src/features/factory/manage/activate.ts`, `src/features/factory/manage/ManageTab.tsx`, `src/features/factory/manage/parts.tsx`, `src/features/factory/manage/manage.module.css`, `src/features/factory/manage/Overlays.tsx`, `src/features/factory/manage/search.ts`, `src/features/factory/manage/TurnOff.tsx`, `src/features/factory/board/workViews.ts`, `src/features/factory/board/WorkBar.tsx`, `src/features/factory/board/WorkBar.test.tsx`, `src/features/factory/board/work.module.css`, `src/features/factory/board/view.ts`. New: `src/features/factory/manage/FactoryView.tsx`, `src/features/factory/manage/FactoryView.module.css`, `src/features/factory/manage/FactoryView.test.tsx`, `src/features/factory/manage/sections.ts`, `e2e/factory-sections.spec.ts`

**25 health** `src/features/factory/manage/Health.tsx`, `src/features/factory/manage/Health.module.css`, `src/features/factory/manage/Health.test.tsx`, `src/features/factory/manage/healthNumbers.ts`, `src/features/factory/manage/healthWords.ts`, `e2e/factory-health.spec.ts`. New: `src/features/factory/manage/health/SuggestionRow.tsx`, `src/features/factory/manage/health/Repairs.tsx`, `src/features/factory/manage/health/Tiles.tsx`, `src/features/factory/manage/health/row.module.css`, `src/features/factory/manage/health/state.ts`

**26 health-rules** `src/features/factory/manage/Retro.tsx`. New: `src/features/factory/manage/health/Rules.tsx`, `src/features/factory/manage/health/Rules.test.tsx`, `src/features/factory/manage/health/Proposals.tsx`, `src/features/factory/manage/health/WordDiff.tsx`, `src/features/factory/manage/health/words.ts`, `src/features/factory/manage/health/words.test.ts`, `src/features/factory/manage/health/TalkBox.tsx`, `src/features/factory/manage/health/TalkBox.test.tsx`, `src/features/factory/manage/health/LookingBack.tsx`, `src/features/factory/manage/health/rules.module.css`, `e2e/factory-rules.spec.ts`

**27 limits** `src/features/factory/manage/Usage.tsx`, `src/features/factory/manage/limits.ts`, `src/features/factory/manage/limits.module.css`, `src/features/factory/manage/limits.test.tsx`, `src/features/factory/manage/LimitsPopup.tsx`, `src/features/factory/manage/SpendStatus.tsx`, `e2e/factory-limits.spec.ts`. New: `src/features/factory/manage/LimitsTable.tsx`, `src/features/factory/manage/LimitsTable.module.css`, `src/features/factory/manage/LimitsTable.test.tsx`

**28 team-access** `src/features/factory/manage/Delegation.tsx`, `src/features/factory/manage/team.ts`, `src/features/factory/manage/EditDialog.tsx`. New: `src/features/factory/manage/TeamPage.tsx`, `src/features/factory/manage/TeamPage.module.css`, `src/features/factory/manage/TeamPage.test.tsx`, `src/features/factory/manage/CommitRules.tsx`, `src/features/factory/manage/AccessPage.tsx`, `src/features/factory/manage/AccessPage.test.tsx`, `e2e/factory-team.spec.ts`

**29 record-sections** `src/features/factory/manage/Edits.tsx`, `src/features/factory/manage/Versions.tsx`, `src/features/factory/manage/Skills.tsx`, `src/features/factory/manage/Sources.tsx`, `src/features/factory/manage/Memory.tsx`, `src/features/factory/manage/manage.test.tsx`. New: `src/features/factory/manage/records.module.css`

**30 board** `src/features/factory/board/Board.tsx`, `src/features/factory/board/Board.test.tsx`, `src/features/factory/board/board.module.css`, `src/features/factory/board/Card.tsx`, `src/features/factory/board/card.module.css`, `src/features/factory/board/Lane.tsx`, `src/features/factory/board/Tools.tsx`, `src/features/factory/board/Sync.tsx`, `src/features/factory/board/menu.ts`, `src/features/factory/board/menu.test.ts`, `src/features/factory/board/model.ts`, `src/features/factory/board/model.test.ts`, `src/features/factory/board/SetAside.tsx`, `src/features/factory/board/waits.ts`, `src/features/factory/board/waits.test.ts`, `src/features/factory/board/Quit.tsx`, `src/features/factory/board/quit.module.css`, `src/features/factory/board/Resume.tsx`, `src/features/factory/board/resume.module.css`, `src/features/factory/board/Update.tsx`, `src/features/factory/board/updates.ts`, `src/features/factory/board/Notes.tsx`, `src/features/factory/board/leaving.ts`, `src/features/factory/board/leaving.test.ts`, `src/features/factory/board/Restart.tsx`, `src/features/factory/board/TurnedOff.tsx`, `src/features/factory/board/TurnedOff.test.tsx`, `src/features/factory/board/Inspecting.tsx`, `src/features/factory/board/kept.ts`, `src/features/factory/shared/NeedsBadge.tsx`, `src/features/factory/shared/NeedsBadge.module.css`, `src/features/factory/shared/NeedsBadge.test.tsx`, `src/features/factory/shared/NeedsYou.tsx`, `src/features/factory/shared/NeedsYou.module.css`, `e2e/factory-board.spec.ts`, `src/features/factory/shared/WhenQuitting.tsx`, `src/features/factory/shared/quitChoice.ts`

**31 lead-window** `src/features/factory/board/Lead.tsx`, `src/features/factory/board/lead.module.css`, `src/features/factory/board/Lead.test.tsx`, `src/features/factory/board/Dock.tsx`, `src/features/factory/board/dock.module.css`, `src/features/factory/board/Dock.test.tsx`, `src/features/factory/board/HealthLine.tsx`, `src/features/factory/board/leadAsk.ts`, `src/features/factory/board/Status.tsx`, `src/features/factory/board/status.module.css`, `src/features/factory/board/Status.test.tsx`, `src/features/factory/board/sessions.ts`, `src/features/factory/board/sessions.test.ts`, `src/features/factory/place/About.tsx`, `src/features/factory/place/AllLive.tsx`, `src/features/factory/place/Compose.tsx`, `src/features/factory/place/Conversation.tsx`, `src/features/factory/place/TaskTools.tsx`, `src/features/factory/place/WorktreeBar.test.tsx`, `src/features/factory/place/WorktreeBar.tsx`, `src/features/factory/place/about.module.css`, `src/features/factory/place/context.test.ts`, `src/features/factory/place/context.ts`, `src/features/factory/place/held.test.ts`, `src/features/factory/place/held.ts`, `src/features/factory/place/place.module.css`, `src/features/factory/place/place.test.ts`, `src/features/factory/place/rows.ts`, `src/features/factory/place/seen.ts`, `src/features/factory/place/source.tsx`, `src/features/factory/place/talk.ts`, `src/features/factory/place/views.ts`, `src/features/factory/place/worktreeBar.module.css`, `e2e/factory-lead.spec.ts`, `src/features/factory/shared/reveal.ts`. New: `src/features/factory/place/workPlaces.ts`, `src/features/factory/place/workPlaces.test.ts`

**32 setup-page** `src/features/factory/setup/Findings.tsx`, `src/features/factory/setup/HostChoice.tsx`, `src/features/factory/setup/MissingRunner.tsx`, `src/features/factory/setup/NewFactory.tsx`, `src/features/factory/setup/Reading.tsx`, `src/features/factory/setup/Review.tsx`, `src/features/factory/setup/SetupStatus.tsx`, `src/features/factory/setup/SetupTab.tsx`, `src/features/factory/setup/WelcomeFactories.tsx`, `src/features/factory/setup/activate.ts`, `src/features/factory/setup/newProject.ts`, `src/features/factory/setup/parts.tsx`, `src/features/factory/setup/setup.module.css`, `src/features/factory/setup/setup.test.tsx`, `src/features/factory/setup/store.ts`, `src/features/factory/setup/tabFollows.test.ts`, `src/features/factory/setup/tabFollows.ts`, `src/features/factory/board/activate.ts`, `src/features/factory/board/tabs.ts`, `src/features/factory/board/tabs.test.ts`, `src/features/factory/manage/settingsPages.tsx`, `src/features/github/share/shareProject.tsx`. New: `src/features/factory/setup/page/SetupPage.tsx`, `src/features/factory/setup/page/StartPage.tsx`, `src/features/factory/setup/page/SetupHead.tsx`, `src/features/factory/setup/page/Facts.tsx`, `src/features/factory/setup/page/facts.ts`, `src/features/factory/setup/page/StartedStrip.tsx`, `src/features/factory/setup/page/UndoStart.tsx`, `src/features/factory/setup/page/page.module.css`, `src/features/factory/setup/page/page.test.tsx`, `src/features/factory/setup/page/names.ts`, `e2e/factory-setup.spec.ts`, `src/ui/FilePickDialog.tsx`, `src/ui/FilePickDialog.module.css`

**33 setup-plan** no existing file. New: `src/features/factory/setup/plan/PlanBoard.tsx`, `src/features/factory/setup/plan/foundCard.ts`, `src/features/factory/setup/plan/foundCard.test.ts`, `src/features/factory/setup/plan/CardPopover.tsx`, `src/features/factory/setup/plan/FactPopover.tsx`, `src/features/factory/setup/plan/PlanLead.tsx`, `src/features/factory/setup/plan/planMenus.ts`, `src/features/factory/setup/plan/plan.module.css`, `src/features/factory/setup/plan/plan.test.tsx`, `e2e/factory-setup-plan.spec.ts`

**34 changes-commit** `src/features/factory/task/ChangesPage.tsx`, `src/features/factory/task/changesDiff.tsx`, `src/features/factory/task/changesView.ts`, `src/features/factory/task/changes.module.css`, `src/features/factory/task/changes.test.tsx`, `src/features/factory/task/ChangesThread.tsx`, `src/features/factory/task/changesThreads.ts`, `src/features/factory/task/changesThreads.test.ts`, `src/features/factory/task/workSoFar.ts`, `src/features/factory/task/activateChanges.ts`, `src/features/factory/task/patch.ts`, `src/features/factory/task/patch.test.ts`, `src/features/factory/task/PatchView.tsx`, `src/features/factory/task/PatchView.module.css`, `e2e/factory-changes.spec.ts`. New: `src/features/factory/task/commit/sheet.ts`, `src/features/factory/task/commit/sheet.test.ts`, `src/features/factory/task/commit/SheetList.tsx`, `src/features/factory/task/commit/ReasonBar.tsx`, `src/features/factory/task/commit/sheet.module.css`, `src/features/factory/task/commit/SheetList.test.tsx`, `e2e/factory-commit.spec.ts`

**35 own-commit** `src/features/vcs/CommitView.tsx`, `src/features/vcs/CommitView.module.css`, `src/features/vcs/index.ts`. New: `src/features/vcs/SortCommit.tsx`, `src/features/vcs/SortCommit.module.css`, `src/features/vcs/sortCommit.ts`, `src/features/vcs/sortCommit.test.tsx`, `e2e/sortCommit.spec.ts`

**36 title-bar** `src/workbench/TitleBar.tsx`, `src/workbench/TitleBar.module.css`, `src/workbench/TitleBar.test.tsx`, `src/workbench/mainToolbar.ts`, `src/workbench/mainToolbar.test.ts`, `src/workbench/activate.ts`, `src/ui/ToolbarGroup.tsx`, `src/ui/ToolbarGroup.module.css`, `src/features/vcs/BranchWidget.tsx`, `src/features/vcs/activeRepository.ts`, `e2e/mainToolbarLayout.spec.ts`, `e2e/toolbarHover.spec.ts`, `e2e/compactMode.spec.ts`. New: `src/workbench/PlaceItem.tsx`, `src/workbench/PlaceItem.module.css`, `src/workbench/PlaceItem.test.tsx`, `e2e/workPlace.spec.ts`

**37 run-widget** `src/features/run/RunWidget.tsx`, `src/features/run/RunWidget.test.tsx`, `src/features/run/RunControl.module.css`, `src/features/run/RunMark.tsx`, `src/features/run/RunningItem.tsx`, `src/features/run/top.ts`, `src/features/run/processes.ts`, `src/features/run/index.ts`, `src/features/run/store.ts`, `src/features/run/beforeLaunch.ts`, `src/features/run/beforeLaunch.test.ts`, `src/workbench/flutterDevices.ts`, `src/workbench/backgroundWork.ts`, `src/features/factory/board/browserRun.ts`, `src/features/factory/board/browserModel.ts`, `src/features/factory/board/browserModel.test.ts`, `e2e/runControl.spec.ts`. New: `src/features/run/places.ts`, `src/features/run/places.test.ts`, `src/features/factory/sample/scenes/run.ts`, `e2e/runPlaces.spec.ts`

**38 run-chooser** `src/features/run/ConfigChooser.tsx`, `src/features/run/ProcessRow.tsx`, `src/features/run/chooserRunning.test.tsx`, `src/features/run/chooserPinned.test.tsx`, `src/features/run/RunView.tsx`, `src/features/run/RunView.test.tsx`, `src/features/run/Run.module.css`, `e2e/runConfigChooser.spec.ts`. New: `src/features/factory/task/placeItems.ts`, `src/features/factory/task/placeItems.test.ts`, `src/features/run/RunOwner.tsx`

**39 build** `src/features/build/Build.module.css`, `src/features/build/BuildTitleItem.tsx`, `src/features/build/BuildView.tsx`, `src/features/build/build.test.tsx`, `src/features/build/followedBuild.ts`, `src/features/build/followedBuild.test.ts`, `src/features/build/index.ts`, `src/features/build/store.ts`. New: `src/features/build/places.ts`, `src/features/build/places.test.ts`, `src/features/build/BuildMenu.tsx`, `e2e/buildControl.spec.ts`

**40 sweep-work** `src/features/factory/board/Standup.tsx`, `src/features/factory/board/Standup.test.tsx`, `src/features/factory/board/standup.module.css`, `src/features/factory/board/standupView.ts`, `src/features/factory/board/Plan.tsx`, `src/features/factory/board/Plan.test.tsx`, `src/features/factory/board/PlanForm.tsx`, `src/features/factory/board/plan.module.css`, `src/features/factory/board/planView.ts`, `src/features/factory/board/Team.tsx`, `src/features/factory/board/team.module.css`, `src/features/factory/board/teamView.ts`, `src/features/factory/board/BrowserView.tsx`, `src/features/factory/board/BrowserView.module.css`, `src/features/factory/board/BrowserView.test.tsx`, `src/features/factory/board/browserActivate.ts`, `src/features/factory/board/NewTask.tsx`, `src/features/factory/board/panels.ts`, `src/features/factory/design/Book.module.css`, `src/features/factory/design/BookView.tsx`, `src/features/factory/design/Canvas.module.css`, `src/features/factory/design/Canvas.tsx`, `src/features/factory/design/CanvasView.tsx`, `src/features/factory/design/Comments.module.css`, `src/features/factory/design/CommentsPanel.tsx`, `src/features/factory/design/Composer.tsx`, `src/features/factory/design/Design.module.css`, `src/features/factory/design/DesignEditor.tsx`, `src/features/factory/design/HistoryView.tsx`, `src/features/factory/design/Picture.module.css`, `src/features/factory/design/Picture.tsx`, `src/features/factory/design/SideList.tsx`, `src/features/factory/design/Thread.tsx`, `src/features/factory/design/Versions.module.css`, `src/features/factory/design/Versions.tsx`, `src/features/factory/design/WorkDesign.module.css`, `src/features/factory/design/WorkDesign.tsx`, `src/features/factory/design/WorkStage.tsx`, `src/features/factory/design/activate.ts`, `src/features/factory/design/addFiles.ts`, `src/features/factory/design/state.ts`, `src/features/factory/design/work.ts`, `src/features/factory/design/work.test.tsx`, `src/features/factory/design/design.test.tsx`, `e2e/factory-standup.spec.ts`, `e2e/factory-browser.spec.ts`, `e2e/factory-design.spec.ts`

**41 sweep-task-views** `src/features/factory/task/ReviewAside.tsx`, `src/features/factory/task/ReviewBox.tsx`, `src/features/factory/task/ReviewFindings.tsx`, `src/features/factory/task/ReviewPage.module.css`, `src/features/factory/task/ReviewPage.test.tsx`, `src/features/factory/task/ReviewPage.tsx`, `src/features/factory/task/ReviewTalk.tsx`, `src/features/factory/task/ReviewThreads.tsx`, `src/features/factory/task/review.ts`, `src/features/factory/task/review.test.ts`, `src/features/factory/task/reviewActions.ts`, `src/features/factory/task/ChecksPage.tsx`, `src/features/factory/task/checks.module.css`, `src/features/factory/task/checks.test.tsx`, `src/features/factory/task/checksActions.ts`, `src/features/factory/task/checksModel.ts`, `src/features/factory/task/CodeLines.tsx`, `src/features/factory/task/CoveragePane.tsx`, `src/features/factory/task/coverage.ts`, `src/features/factory/task/coverage.test.ts`, `src/features/factory/task/Flows.module.css`, `src/features/factory/task/FlowsPage.tsx`, `src/features/factory/task/FlowsPage.test.tsx`, `src/features/factory/task/flowActions.ts`, `src/features/factory/task/flowActions.test.ts`, `src/features/factory/task/flowRuns.ts`, `src/features/factory/task/flows.ts`, `src/features/factory/task/flowsPlace.ts`, `src/features/factory/task/flowsView.ts`, `src/features/factory/task/ProofContent.tsx`, `src/features/factory/task/ProofPage.tsx`, `src/features/factory/task/proof.module.css`, `src/features/factory/task/proof.ts`, `src/features/factory/task/RowPane.tsx`, `src/features/factory/task/TestsTree.tsx`, `src/features/factory/task/UsagePage.module.css`, `src/features/factory/task/UsagePage.tsx`, `src/features/factory/task/UsagePage.test.tsx`, `src/features/factory/task/UsageTrace.tsx`, `src/features/factory/task/usage.ts`, `src/features/factory/task/usage.test.ts`, `src/features/factory/task/usageActions.ts`, `src/features/factory/task/usageView.ts`, `src/features/factory/task/usageWords.ts`, `src/features/factory/task/surface.ts`, `e2e/factory-review.spec.ts`, `e2e/factory-checks.spec.ts`, `e2e/factory-flows.spec.ts`, `e2e/factory-usage.spec.ts`, `e2e/unifiedDiffGutter.spec.ts`, `src/features/factory/task/checksModel.test.ts`, `src/features/factory/task/flows.test.ts`

**42 sample-task** `src/features/factory/sample/activity.ts`, `src/features/factory/sample/board.ts`, `src/features/factory/sample/changes.ts`, `src/features/factory/sample/checks.ts`, `src/features/factory/sample/comments.ts`, `src/features/factory/sample/flows.ts`, `src/features/factory/sample/review.ts`, `src/features/factory/sample/standup.ts`, `src/features/factory/sample/table.ts`, `src/features/factory/sample/task-files.ts`, `src/features/factory/sample/task-others.ts`, `src/features/factory/sample/task-parts.ts`, `src/features/factory/sample/task-pictures.ts`, `src/features/factory/sample/task-sessions.ts`, `src/features/factory/sample/task42.ts`, `src/features/factory/sample/ticket.ts`, `src/features/factory/sample/usage.ts`, `src/features/factory/sample/scenes/activity.ts`, `src/features/factory/sample/scenes/board.ts`, `src/features/factory/sample/scenes/changes.ts`, `src/features/factory/sample/scenes/review.ts`, `src/features/factory/sample/scenes/standup.ts`, `src/features/factory/sample/scenes/task.ts`, `src/features/factory/sample/scenes/taskPage.ts`. New: `src/features/factory/sample/story.ts`, `src/features/factory/sample/scenes/onePage.ts`, `src/features/factory/sample/scenes/commit.ts`, `src/features/factory/sample/scenes/motion.ts`

**43 sample-factory** `src/features/factory/sample/health.ts`, `src/features/factory/sample/manage.ts`, `src/features/factory/sample/limits.ts`, `src/features/factory/sample/lead.ts`, `src/features/factory/sample/lead.test.ts`, `src/features/factory/sample/talk.ts`, `src/features/factory/sample/setup.ts`, `src/features/factory/sample/scenes/manage.ts`, `src/features/factory/sample/scenes/lead.ts`, `src/features/factory/sample/scenes/setup.ts`, `e2e/factory.spec.ts`, `src/features/factory/sample/kindsTwo.module.css`. New: `src/features/factory/sample/rules.ts`, `src/features/factory/sample/scenes/factory.ts`, `src/features/factory/sample/scenes/setupPage.ts`

**44 docs** `docs/en/guide/software-factory/board.mdx`, `docs/en/guide/software-factory/decisions.mdx`, `docs/en/guide/software-factory/index.mdx`, `docs/en/guide/software-factory/known-limits.mdx`, `docs/en/guide/software-factory/limits.mdx`, `docs/en/guide/software-factory/recovery.mdx`, `docs/en/guide/software-factory/start.mdx`, `docs/en/guide/run.mdx`, `docs/en/guide/build-tools.mdx`, `docs/zh/guide/software-factory/board.mdx`, `docs/zh/guide/software-factory/decisions.mdx`, `docs/zh/guide/software-factory/index.mdx`, `docs/zh/guide/software-factory/known-limits.mdx`, `docs/zh/guide/software-factory/limits.mdx`, `docs/zh/guide/software-factory/recovery.mdx`, `docs/zh/guide/software-factory/start.mdx`, `docs/zh/guide/run.mdx`, `docs/zh/guide/build-tools.mdx`

## 5. Contracts

The same text stands in the briefs. Rust form first (`add X` = new fields on an existing struct with `#[serde(default)]`; `action` = variant of `FactoryAction`; `edit` = variant of `SetupEdit`), then what `pnpm gen:bindings` makes of it.

### C1. The role Committer

```text
enum Role += { Committer }
```

```ts
// Role gains: "committer"
```

- `Role::Committer` is added after `Builder` in the enum. JSON name `"committer"`. Shown name "Committer" (zh "提交员"), short code `C`, icon `role-committer`.
- It has one place, never more. Defaults for a new team and for an old team that has none: count 1, provider `claude`, model `claude-sonnet-5-6`, effort `high`, fallback `["claude-haiku-5-5"]`, when "Every hand-over", responsibility "Sorts what a hand-over changed, leaves out what the task did not need, and writes the commits.", no tools.
- It never holds a task, has no session of its own and no worktree. It is a check at the hand-over, inside the Builder's own tool call.
- Every exhaustive `match` on `Role` needs an arm (rule: it edits nothing, sees what a Reviewer sees, can not be messaged as a holder; `@Committer` goes to the Lead). Sites: `policy.rs:391` (01) · `usage.rs:161` (04) · `health.rs:304` (03) · `engine/talk.rs:263, 696` (02) · `engine/team.rs` ROLES, `engine/work.rs:1481, 1491` (11) · `H/craft.rs:26, 124`, `H/permit.rs:398, 731`, `H/prompts.rs:25` (05) · `H/runner.rs:2510` role_id (08). TypeScript `Record<Role, …>`: `board/BrowserView.tsx:43` (40) · `task/ActivityBox.tsx:44` (23) · `task/standing.ts:27` (19) · `setup/Review.tsx:14` (32) · `sample/people.ts:10`, RoleFace (15) · `place/Conversation.tsx:39` (31) · `manage/healthWords.ts:186` (25) · `manage/team.ts:5, 15` (28).

### C2. The Committer: sheet, rules, moves

```text
enum CommitState { Sorting, Ready, Asks, HeldBack }
enum CommitFileState { Added, Modified, Deleted, Renamed }
enum LeftReason { Made, Generated, NotPartOfTask, Yours, Secret, EitherWay, TooLarge, OnlySpaces }
enum LeftDecision { Included, LeftOut, Discarded, Moved }
enum SecretKind { FileName, PrivateKey, Token, Password, LooksRandom }
struct SecretFound { line: u32, masked: String, kind: SecretKind, print: String }
struct SheetFile { path: String, from: Option<String>, state: CommitFileState, added: u32, removed: u32 }
struct LeftFile { file: SheetFile, reason: LeftReason, why: String, by: Option<String>, secrets: Vec<SecretFound>, decision: Option<LeftDecision>, can_discard: bool, moved_to: Option<u32> }
struct SheetCommit { commit: String, subject: String, body: Option<String>, files: Vec<SheetFile>, pushed: bool }
struct CommitSheet { state: CommitState, candidate: Option<String>, commits: Vec<SheetCommit>, left: Vec<LeftFile>, sorting: Vec<SheetFile>, adding: Vec<String>, decision: Option<String>, note: Option<String>, undo: Option<String>, pushed: bool, at_ms: f64 }
enum CommitGroup { Concern, HandOver }
enum CommitMessageStyle { History, Conventional, SubjectAndReason }
enum CommitLastLine { Nothing, SignedOff, CoAuthored }
struct CommitRules { never: Vec<String>, larger_than_kb: u32, group: CommitGroup, message: CommitMessageStyle, last_line: CommitLastLine }
enum OwnFiles { InHistory, KeptOut }
struct PlannedCommit { id: String, subject: String, body: Option<String>, files: Vec<SheetFile> }
struct OwnCommitPlan { id: String, branch: String, head: String, commits: Vec<PlannedCommit>, left: Vec<LeftFile>, note: Option<String> }
struct OwnCommitDone { branch: String, commits: Vec<String>, note: Option<String> }
add TaskDetail { sheet: Option<CommitSheet> }
add Delegation { commit: CommitRules, own_files: OwnFiles }
action CommitInclude { task: u32, paths: Vec<String> }
action CommitLeaveOut { task: u32, paths: Vec<String> }
action CommitDiscard { task: u32, paths: Vec<String> }
action CommitMoveToTask { task: u32, paths: Vec<String> }
action CommitMessage { task: u32, commit: String, message: String }
action CommitNotSecret { task: u32, path: String, prints: Vec<String> }
action CommitUndo { task: u32, undo: String }
command factory_sheet_diff(task: u32, commit: Option<String>) -> String
command factory_commit_plan(paths: Vec<String>, request: RequestId) -> OwnCommitPlan
command factory_commit_create(plan: OwnCommitPlan, request: RequestId) -> OwnCommitDone
command factory_commit_undo(commits: Vec<String>) -> ()
```

```ts
export type CommitState = "sorting" | "ready" | "asks" | "heldBack";
export type CommitFileState = "added" | "modified" | "deleted" | "renamed";
export type LeftReason = "made" | "generated" | "notPartOfTask" | "yours" | "secret" | "eitherWay" | "tooLarge" | "onlySpaces";
export type LeftDecision = "included" | "leftOut" | "discarded" | "moved";
export type SecretKind = "fileName" | "privateKey" | "token" | "password" | "looksRandom";
export type SecretFound = { line: number; masked: string; kind: SecretKind; print: string };
export type SheetFile = { path: string; from: string | null; state: CommitFileState; added: number; removed: number };
export type LeftFile = { file: SheetFile; reason: LeftReason; why: string; by: string | null; secrets: SecretFound[]; decision: LeftDecision | null; canDiscard: boolean; movedTo: number | null };
export type SheetCommit = { commit: string; subject: string; body: string | null; files: SheetFile[]; pushed: boolean };
export type CommitSheet = { state: CommitState; candidate: string | null; commits: SheetCommit[]; left: LeftFile[]; sorting: SheetFile[]; adding: string[]; decision: string | null; note: string | null; undo: string | null; pushed: boolean; atMs: number };
export type CommitGroup = "concern" | "handOver";
export type CommitMessageStyle = "history" | "conventional" | "subjectAndReason";
export type CommitLastLine = "nothing" | "signedOff" | "coAuthored";
export type CommitRules = { never: string[]; largerThanKb: number; group: CommitGroup; message: CommitMessageStyle; lastLine: CommitLastLine };
export type OwnFiles = "inHistory" | "keptOut";
export type PlannedCommit = { id: string; subject: string; body: string | null; files: SheetFile[] };
export type OwnCommitPlan = { id: string; branch: string; head: string; commits: PlannedCommit[]; left: LeftFile[]; note: string | null };
export type OwnCommitDone = { branch: string; commits: string[]; note: string | null };
// TaskDetail gains (optional, absent from an older host): sheet?: CommitSheet | null
// Delegation gains (optional, absent from an older host): commit?: CommitRules; ownFiles?: OwnFiles
act({ type: "commitInclude", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitLeaveOut", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitDiscard", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitMoveToTask", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitMessage", task: number, commit: string, message: string })   // Option fields may be null
act({ type: "commitNotSecret", task: number, path: string, prints: string[] })   // Option fields may be null
act({ type: "commitUndo", task: number, undo: string })   // Option fields may be null
commands.factorySheetDiff(task: number, commit: string | null): string
commands.factoryCommitPlan(paths: string[], request: RequestId): OwnCommitPlan
commands.factoryCommitCreate(plan: OwnCommitPlan, request: RequestId): OwnCommitDone
commands.factoryCommitUndo(commits: string[]): null
```

- `Default` of `CommitRules` = the presets on the canvas: never `.openidea/**`, `.env*`, `*.pem`, `*.key`, `test-results/**`, `tmp/**`; 1024 KB; Concern; History; Nothing. `Default` of `OwnFiles` = `InHistory` (what an old record meant); a NEW setup writes `KeptOut`.
- `SecretFound.masked` never holds more than the first 4 characters and dots. `print` is a blake3 hash (hex) of the value: "Not a Secret" remembers the print, never the value. No other field, log line, error, prompt or diff may hold the value.
- `sheet.decision` is the id of the open decision that belongs to the sheet (a normal `Decision` of kind `choice`, id prefix `commit-`). Its options, in this order. EitherWay: `leaveOut` "Leave It Out" (recommended), `include` "Include It", `move` "Move to Its Own Task". Secret: `moveKey` "Move It to .env.local" (recommended), `notSecret` "Not a Secret". An EitherWay question blocks nothing (`blocks` empty, the file stays out, the candidate goes on to the Tester). A Secret question holds back only when the file is needed (state `HeldBack`).
- `undo` names the last move that can be taken back; `CommitUndo` answers it. After the first push there is no undo and no message change: `pushed` is true and the page hides both.
- `factory_sheet_diff`: unified diff of one commit of the sheet, or with `commit: null` of every file left out, being added or being sorted, against the base. Always masked. Files over the size limit and binary files have a header and no body.
- `CommitMoveToTask` answers a receipt whose `made` is the number of the new card (as text). Its title is the file's reason in words ("Reformat OrderMapper.cs"), its one check "The change is in, and nothing else changes", and it starts from a patch kept in the factory's data folder.
- Effects and results (Rust only, in `state.rs`, dispatched by 08): `EffectKind::Recommit { move_id: String }`; the engine keeps the wanted moves on the record (`TaskRecord.moves_wanted: Vec<SheetMove>`), the host answers with `engine::commits::committed(c, task, Recommitted)` or `engine::commits::refused(c, task, move_id, why)`.
- Rust functions between packages:
```rust
// 09 → 10, 11, 06, 01 (ide-factory, no I/O)
pub mod secrets {
  pub fn by_name(path: &str) -> bool;                          // .env, .env.*, *.pem, *.key, *.pfx, id_rsa…; not .env.example
  pub fn scan(path: &str, text: &str) -> Vec<SecretFound>;     // sorted by line, capped at 50
  pub fn allowed(found: &SecretFound, prints: &BTreeSet<String>) -> bool;
  pub fn mask(text: &str) -> String;                           // every value found becomes its masked form
  pub fn mask_diff(diff: &str) -> String;                      // the same for a unified diff; hunk sizes do not change
}
pub mod commits {
  pub struct Changed { pub file: SheetFile, pub bytes: u64, pub binary: bool, pub only_spaces: bool, pub ignored: bool, pub by_hand: bool, pub secrets: Vec<SecretFound> }
  pub struct Scope { pub title: String, pub key: Option<String>, pub goal: String, pub includes: Vec<String>, pub excludes: Vec<String>, pub may_touch: Vec<String>, pub checks: Vec<String> }
  pub struct Sorted { pub open: Vec<Changed>, pub left: Vec<LeftFile> }     // open = for the agent to group
  pub struct Grouped { pub commits: Vec<PlannedCommit>, pub left: Vec<LeftFile> }
  pub fn sort(changed: Vec<Changed>, rules: &CommitRules, decided: &BTreeMap<String, LeftDecision>, prints: &BTreeSet<String>) -> Sorted;
  pub fn question(scope: &Scope, open: &[Changed], diff: &str, history: &[String], rules: &CommitRules) -> String; // the agent's prompt; diff must be masked already
  pub fn read_answer(answer: &str, open: &[Changed]) -> Result<Grouped, String>;    // each open file exactly once; Err is the sentence for the one retry
  pub fn one_commit(scope: &Scope, open: &[Changed]) -> Grouped;                     // the fallback
  pub fn message(commit: &PlannedCommit, rules: &CommitRules, person: &str, author_role: &str) -> String;
}
// 10 → 05, 08, 01 (ide-host::factory::committer)
pub async fn hand_over(running: &Arc<Running>, session: &str, seat: &AgentTaskFactory, task: u32, cancel: &CancellationToken) -> IdeResult<CandidateFacts>;
pub async fn recommit(running: &Arc<Running>, task: u32, move_id: &str, cancel: &CancellationToken) -> IdeResult<()>;
pub async fn sheet_diff(running: &Arc<Running>, task: u32, commit: Option<String>) -> IdeResult<String>;
pub mod own { pub async fn plan(host, window, paths, cancel) -> IdeResult<OwnCommitPlan>; pub async fn create(host, window, plan, cancel) -> IdeResult<OwnCommitDone>; pub async fn undo(host, window, commits) -> IdeResult<()>; }
// 11 → 10, 01, 02 (ide_factory::engine::commits)
pub fn sorting(c: &mut Change<'_>, task: u32, files: Vec<SheetFile>) -> IdeResult<()>;
pub fn sorted(c: &mut Change<'_>, task: u32, sheet: CommitSheet) -> IdeResult<()>;   // raises the decision when the sheet asks
pub fn include / leave_out / discard / move_to_task(c, task: u32, paths: Vec<String>) -> IdeResult<()>;
pub fn message(c, task: u32, commit: String, message: String) -> IdeResult<()>;
pub fn not_secret(c, task: u32, path: String, prints: Vec<String>) -> IdeResult<()>;
pub fn undo(c, task: u32, undo: String) -> IdeResult<()>;
pub fn answered(c, decision: &Decision, option: &str) -> IdeResult<bool>;            // called from decide.rs; false = not one of its decisions
pub fn waiting_out(state: &State, task: u32) -> Vec<String>;                          // undecided files, for the reminder before the pull request
pub struct Recommitted { pub sheet: CommitSheet, pub facts: Option<CandidateFacts>, pub same_tree: bool }
```

### C3. The overview of a task

```text
enum OverviewMark { None, Passed, Failed, You, Waits }
enum OverviewTone { Shorter, Plainer, Detailed }
struct OverviewLine { mark: OverviewMark, text: String }
struct TaskOverview { lines: Vec<OverviewLine>, tone: Option<OverviewTone>, reworded: bool, at_ms: f64, asked: Vec<String>, pending: bool, can_undo: bool }
add TaskDetail { overview: Option<TaskOverview> }
action OverviewAsk { task: u32, text: String, tone: Option<OverviewTone> }
action OverviewWrite { task: u32, lines: Vec<OverviewLine> }
action OverviewUndo { task: u32 }
action OverviewFirst { task: u32 }
```

```ts
export type OverviewMark = "none" | "passed" | "failed" | "you" | "waits";
export type OverviewTone = "shorter" | "plainer" | "detailed";
export type OverviewLine = { mark: OverviewMark; text: string };
export type TaskOverview = { lines: OverviewLine[]; tone: OverviewTone | null; reworded: boolean; atMs: number; asked: string[]; pending: boolean; canUndo: boolean };
// TaskDetail gains (optional, absent from an older host): overview?: TaskOverview | null
act({ type: "overviewAsk", task: number, text: string, tone: OverviewTone | null })   // Option fields may be null
act({ type: "overviewWrite", task: number, lines: OverviewLine[] })   // Option fields may be null
act({ type: "overviewUndo", task: number })   // Option fields may be null
act({ type: "overviewFirst", task: number })   // Option fields may be null
```

- `overview` is `null` when nobody wrote one, or when what was written no longer fits the state of the task. The page then shows lines it computes itself from the record (`task/overviewLines.ts`), so there is never an empty overview.
- `asked` = ids of messages in `TaskDetail.messages` that are about the overview (their `about.place` is `overview`). `pending` = one of them is not answered yet.
- `OverviewAsk` needs text or a tone. `OverviewWrite` is the Lead's only (tool `board_overview`), 1 to 5 lines, each at most 240 characters.
- The Lead is not woken for a new stage. It is told with the next thing it is awake for that the overview is old; it is woken at once only by `OverviewAsk`.
- Rust: `engine::overview::{ask, write, undo, first}(c, …)`, `engine::overview::shown(state, record) -> Option<TaskOverview>`, `engine::overview::stale(state) -> Vec<u32>` (02). Kept on `TaskRecord.overview: Option<KeptOverview>` (01 declares it in `state.rs`: `{ lines, first: Option<Vec<OverviewLine>>, before: Option<Vec<OverviewLine>>, tone, stand: String, at_ms, asked: Vec<String> }`).

### C4. Asking inside a task, and where a question comes from

```text
enum TalkPlace { Health, Overview, Comment, History }
add TalkAbout { place: Option<TalkPlace>, of: Option<String> }
action AskInTask { task: u32, text: String, about: Option<TalkAbout>, proof: Vec<Proof> }
```

```ts
export type TalkPlace = "health" | "overview" | "comment" | "history";
// TalkAbout gains (optional, absent from an older host): place?: TalkPlace | null; of?: string | null
act({ type: "askInTask", task: number, text: string, about: TalkAbout | null, proof: Proof[] })   // Option fields may be null
```

- `AskInTask` puts the person's message into the task's own talk, addressed to the Lead unless the text names a member. The receipt's `message` is its id. `about` says what it is about: `of` is the id of the comment, message or history row; `quote` holds its words.
- The answer is found as today: `message.deliveries[].answer` is the id of the answering message; `queued` or `pickedUp` = being read.
- For a card that is only yours in Jira (`mirror`), the Lead answers and changes nothing: the action is allowed there.
- A message from Health is `askLead` with `about: { place: "health", of: <suggestion, rule or proposal id> | null, … }`. Text with `place: health` never goes through `orders::carry_out` ("Those are done" under Health closes nothing).
- Rust: `engine::talk::ask_in_task(c, task, text, about, proof)` (02).

### C5. Posting at once

```text
action CommentPostNow { task: u32, source: TaskCommentSource, text: String, reply_to: Option<String> }
command jira_add_comment(base_url: Option<String>, key: String, markdown: String) -> JiraComment
command jira_delete_comment(base_url: Option<String>, key: String, id: String) -> ()
```

```ts
act({ type: "commentPostNow", task: number, source: TaskCommentSource, text: string, replyTo: string | null })   // Option fields may be null
commands.jiraAddComment(baseUrl: string | null, key: string, markdown: string): JiraComment
commands.jiraDeleteComment(baseUrl: string | null, key: string, id: string): null
```

- `CommentPostNow` posts in Jira or on the pull request as the person, without waking the Lead. The receipt's `made` is the id of the comment (`TaskComment.id`). Undo is the existing `commentDelete { task, comment }`.
- `jira_add_comment` answers the comment now (was nothing). Both are for a ticket without a card.
- `replyTo` in Jira: a new comment on the ticket (Jira has no threads); the page nests it. In Azure DevOps: a real reply.
- Rust: `engine::comments::post_now(c, task, source, text, reply_to)` (02); `comments::goes_outside` in `ops/factory.rs` (01) must be true for it.

### C6. History of a ticket, and a pull request's state

```text
enum TicketMover { You, Lead, Outside }
struct TicketMove { from: Option<String>, to: String, by: TicketMover, who: Option<String>, at_ms: f64 }
enum BuildState { Running, Passed, Failed }
add TaskDetail { ticket_moves: Vec<TicketMove>, workspace_ms: Option<f64> }
add PullRequest { required: Option<u32>, build: Option<BuildState>, build_url: Option<String> }
action PutBackWork { task: u32, work: String }
command jira_activity(base_url: Option<String>, key: String, limit: Option<u32>) -> Vec<JiraActivity>
```

```ts
export type TicketMover = "you" | "lead" | "outside";
export type TicketMove = { from: string | null; to: string; by: TicketMover; who: string | null; atMs: number };
export type BuildState = "running" | "passed" | "failed";
// TaskDetail gains (optional, absent from an older host): ticketMoves?: TicketMove[]; workspaceMs?: number | null
// PullRequest gains (optional, absent from an older host): required?: number | null; build?: BuildState | null; buildUrl?: string | null
act({ type: "putBackWork", task: number, work: string })   // Option fields may be null
commands.jiraActivity(baseUrl: string | null, key: string, limit: number | null): JiraActivity[]
```

- `jira_activity` keeps its shape; new kinds: `"priority"`, `"created"`, `"assignee"` (when missing today), `"description"`, `"attachment"`, `"link"`, `"sprint"`. Unknown kinds are left out. Cap 200, oldest dropped first.
- `required` = approvals the target branch asks for; `null` = not known (then say "1 approval", not "1 of 2").
- `PutBackWork` undoes "Take the branch off CRT-806" (`work` = the id that was taken off). Rust: `engine::worked::put_back(c, task, work)` (02).
- `TaskRecord.workspace_ms`, `TaskRecord.ticket_moves` (01 declares; `workspace_ms` is filled in `engine.rs` when a workspace starts (01); `ticket_moves` in `engine/mirror.rs` and `H/mirror.rs moved` (02)).

### C7. Rules, wordings and proposals in Health

```text
enum RuleGroup { Work, Report, Hands }
enum RuleProposalKind { NewRule, NewWording }
struct RuleWording { text: String, at_ms: f64, by: String }
struct RuleProposal { id: String, kind: RuleProposalKind, rule: Option<String>, name: String, group: RuleGroup, text: String, before: Option<String>, message: Option<String>, said: Option<String>, at_ms: f64 }
struct RetroFound { text: String, task: Option<u32>, fixed_by: Option<u32> }
enum RetroSpan { Building, Testing, WaitingForTester, WaitingForYou, BuildingAgain }
add HealthRule { name: Option<String>, group: Option<RuleGroup>, text: Option<String>, suggested_by: Option<String>, ran_under: Option<u32>, reworded_ms: Option<f64>, earlier: Vec<RuleWording> }
add Health { proposals: Vec<RuleProposal> }
add FactorySnapshot { rules_in_effect: u32 }
add RetroTime { span: Option<RetroSpan> }
add RetroModel { size: Option<TaskSize>, at_least_usd: Option<f64> }
add Retro { late: Vec<RetroFound>, looked_at: Option<u32> }
enum HealthAbout += { LeftOut { pattern: String, times: u32 } }
enum HealthFixKind += { Ignore }
action ProposeRule { rule: Option<String>, name: String, group: RuleGroup, text: String, message: Option<String> }
action AnswerRule { proposal: String, accept: bool }
action ReopenRule { proposal: String }
action RewordRule { rule: String, text: String }
action UndoWording { rule: String }
```

```ts
export type RuleGroup = "work" | "report" | "hands";
export type RuleProposalKind = "newRule" | "newWording";
export type RuleWording = { text: string; atMs: number; by: string };
export type RuleProposal = { id: string; kind: RuleProposalKind; rule: string | null; name: string; group: RuleGroup; text: string; before: string | null; message: string | null; said: string | null; atMs: number };
export type RetroFound = { text: string; task: number | null; fixedBy: number | null };
export type RetroSpan = "building" | "testing" | "waitingForTester" | "waitingForYou" | "buildingAgain";
// HealthRule gains (optional, absent from an older host): name?: string | null; group?: RuleGroup | null; text?: string | null; suggestedBy?: string | null; ranUnder?: number | null; rewordedMs?: number | null; earlier?: RuleWording[]
// Health gains (optional, absent from an older host): proposals?: RuleProposal[]
// FactorySnapshot gains (optional, absent from an older host): rulesInEffect?: number
// RetroTime gains (optional, absent from an older host): span?: RetroSpan | null
// RetroModel gains (optional, absent from an older host): size?: TaskSize | null; atLeastUsd?: number | null
// Retro gains (optional, absent from an older host): late?: RetroFound[]; lookedAt?: number | null
// HealthAbout gains: { type: "leftOut"; pattern: string; times: number }
// HealthFixKind gains: "ignore"
act({ type: "proposeRule", rule: string | null, name: string, group: RuleGroup, text: string, message: string | null })   // Option fields may be null
act({ type: "answerRule", proposal: string, accept: boolean })   // Option fields may be null
act({ type: "reopenRule", proposal: string })   // Option fields may be null
act({ type: "rewordRule", rule: string, text: string })   // Option fields may be null
act({ type: "undoWording", rule: string })   // Option fields may be null
```

- `rule` everywhere is `HealthRule.id`. `text` is the exact text agents read. `name` is at most 60 characters; `null` for rules of an earlier version (the page then uses the first words of the text). `group` `null` counts as `Work`, except a permission rule: `Hands`.
- `ProposeRule` is the Lead's (tool `board_rule`); with `rule` set it is a new wording and replaces an older open proposal for the same rule. The person's `RewordRule` applies at once: new text, `ran_under` counts from zero, the old text goes to `earlier` (10 kept). `UndoWording` puts the newest of `earlier` back.
- `AnswerRule` with `accept: true` applies it, `false` drops it; the Lead is told either way with its next turn. `ReopenRule` = Undo of the toast (puts the rule and the proposal back as they were).
- `FactorySnapshot.healthWaiting` counts proposals too.
- Every agent reads every rule in effect when it starts, the Lead included. Rust: `engine::rules::for_role(state: &State, role: Role) -> Vec<String>` (03), used by `H/prompts.rs` (05). A new wording reaches a running agent with its next task.
- `HealthAbout::LeftOut`: what the Committer left out in 3 commits or more, from `TaskRecord.sheet` (kept there by 11). Accepting it adds the pattern to `Kept.ignore: Vec<String>`; `engine::rules::to_ignore(state) -> Vec<String>` is read by 10, which adds one commit "Ignore test-results/" with the next task.
- Rust: `engine::rules::{propose, answer, reopen, reword, undo_wording}(c, …)` (03).

### C8. Limits, waiting starts, access

```text
add UsagePart { agents_cpu: Option<f64>, agents_memory_gb: Option<f64> }
add WaitingStart { id: Option<String>, yours: bool, config: Option<String>, place: Option<String> }
action GiveBackAccess { grant: String }
command factory_start_now(id: String) -> ()
```

```ts
// UsagePart gains (optional, absent from an older host): agentsCpu?: number | null; agentsMemoryGb?: number | null
// WaitingStart gains (optional, absent from an older host): id?: string | null; yours?: boolean; config?: string | null; place?: string | null
act({ type: "giveBackAccess", grant: string })   // Option fields may be null
commands.factoryStartNow(id: string): null
```

- IDE column = parts with `place: "ide"` + the `agents*` numbers of every other part. Project column = every other part without its `agents*` numbers. The sum equals the total by construction; the total never comes from adding.
- `agents*` count the agent's own process and the helpers it started for itself as far as the process tree tells; what it builds, tests and runs is the project's.
- `yours` = a start of the person that waits at a limit. `config` = its configuration name, `place` = "orders" or the task's name as `#52`. `factory_start_now` lets that one start past the limit, once. "Do Not Start" cancels the `RequestId` of `run_start` (`cancel_request`).
- Your start stands before the agents' starts that wait, never before one that has begun.
- `GiveBackAccess` undoes `revokeAccess` with the grant's old end, when that end has not passed. Rust: `engine::access::give_back(c, grant)` (04).
- Rust (04 → 12): `gate::person_start(host: &Host, root: &Path, wanted: PersonStart { config: String, task: Option<u32> }, cancel: &CancellationToken) -> IdeResult<Option<Room>>`. `None` = no running factory for this project: start as always. The `Room` must live as long as the process.
- Rust (04 → 01): `gate::start_now(running: &Running, id: &str) -> IdeResult<()>`.

### C9. The project before its start

```text
enum FoundWhose { Team, You, Other }
enum OwnWorkKind { Branch, Conversation, PullRequest }
struct OwnWork { kind: OwnWorkKind, label: String, branch: Option<String>, commit: Option<String>, commits: u32, uncommitted: u32, last_ms: Option<f64>, session: Option<String>, agent: Option<String>, pull_request: Option<u32>, url: Option<String>, threads: u32, author: Option<String>, asks_review: bool }
struct FoundEvidence { id: String, kind: EvidenceKind, text: String, meta: Option<String>, url: Option<String> }
enum EvidenceKind { Ticket, Branch, Commit, PullRequest, Conversation, Document, File, Comment }
enum TryState { NotTried, Trying, Passed, Failed, CanNotRun }
struct TriedCommand { command: Option<String>, from: Option<String>, state: TryState, ms: Option<f64>, passed: Option<u32>, total: Option<u32>, failing: Vec<FailingTest>, missing: Option<MissingTool>, note: Option<String> }
struct FailingTest { name: String, why: Option<String> }
struct MissingTool { name: String, said: String, install: Option<String> }
struct FollowedFile { path: String, lines: Option<u32>, items: Option<u32>, skill: bool }
struct LeftFolder { path: String, uncommitted: u32, here: bool }
struct TicketCounts { tracker: String, mine: u32, others: u32, pull_requests: u32, read: u32, total: Option<u32> }
enum GitState { Ready, NoRepository, NoCommit }
struct SetupFacts { build: TriedCommand, tests: TriedCommand, runs: Vec<String>, follows: Vec<FollowedFile>, tickets: Vec<TicketCounts>, left: Vec<LeftFolder>, old_branches: u32, git: GitState, commits_read: u32 }
struct SetupLine { id: String, who: String, text: String, at_ms: f64, options: Vec<String>, question: Option<String>, answered: bool, pending: bool }
struct SetupLook { stacks: Vec<String>, branches: u32, trackers: Vec<String>, trackers_signed_in: bool, agent: Option<String>, agent_installed: bool, agent_install: Option<String>, git: GitState, first_commit_files: u32, left_out: Vec<String>, host: Option<String>, can_open_pull_requests: bool, kept: bool }
struct FirstCommitFile { path: String, folder: bool, wanted: bool, why: Option<String> }
enum StartUndoKind { Folder, Copies, Messages, Record }
struct StartUndo { possible: bool, why_not: Option<String>, removes: Vec<StartUndoLine>, stays: Vec<StartUndoLine>, kept_files: Vec<String> }
struct StartUndoLine { kind: StartUndoKind, text: String, meta: Option<String> }
add FoundTask { whose: FoundWhose, column: TaskState, reason: Option<String>, order: Option<u32>, work: Option<OwnWork>, key: Option<String>, status: Option<String>, assignee: Option<String>, drafted: Vec<String>, evidence: Vec<FoundEvidence>, number: Option<u32> }
add Setup { facts: Option<SetupFacts>, talk: Vec<SetupLine>, stopped: bool, accepted_ms: Option<f64>, progress: Option<String>, share: Option<f64> }
add TaskCard { own: Option<OwnWork> }
add FactorySnapshot { started_ms: Option<f64>, start_can_be_undone: bool }
edit Whose { task: String, whose: FoundWhose }
edit First { task: String }
edit Same { task: String, other: String }
edit NotPart { task: String, evidence: String }
edit Add { title: String }
edit Command { which: SetupCommand, line: String }
edit Follow { path: String, on: bool }
edit AnswerQuestion { line: String, text: String }
enum SetupCommand { Build, Tests }
command factory_setup_look() -> SetupLook
command factory_setup_forget() -> ()
command factory_setup_try(which: Vec<SetupCommand>) -> ()
command factory_setup_ask(text: String) -> ()
command factory_setup_first_commit() -> Vec<FirstCommitFile>
command factory_setup_repository(files: Vec<String>, message: String) -> ()
command factory_undo_start_preview() -> StartUndo
command factory_undo_start() -> ()
```

```ts
export type FoundWhose = "team" | "you" | "other";
export type OwnWorkKind = "branch" | "conversation" | "pullRequest";
export type OwnWork = { kind: OwnWorkKind; label: string; branch: string | null; commit: string | null; commits: number; uncommitted: number; lastMs: number | null; session: string | null; agent: string | null; pullRequest: number | null; url: string | null; threads: number; author: string | null; asksReview: boolean };
export type FoundEvidence = { id: string; kind: EvidenceKind; text: string; meta: string | null; url: string | null };
export type EvidenceKind = "ticket" | "branch" | "commit" | "pullRequest" | "conversation" | "document" | "file" | "comment";
export type TryState = "notTried" | "trying" | "passed" | "failed" | "canNotRun";
export type TriedCommand = { command: string | null; from: string | null; state: TryState; ms: number | null; passed: number | null; total: number | null; failing: FailingTest[]; missing: MissingTool | null; note: string | null };
export type FailingTest = { name: string; why: string | null };
export type MissingTool = { name: string; said: string; install: string | null };
export type FollowedFile = { path: string; lines: number | null; items: number | null; skill: boolean };
export type LeftFolder = { path: string; uncommitted: number; here: boolean };
export type TicketCounts = { tracker: string; mine: number; others: number; pullRequests: number; read: number; total: number | null };
export type GitState = "ready" | "noRepository" | "noCommit";
export type SetupFacts = { build: TriedCommand; tests: TriedCommand; runs: string[]; follows: FollowedFile[]; tickets: TicketCounts[]; left: LeftFolder[]; oldBranches: number; git: GitState; commitsRead: number };
export type SetupLine = { id: string; who: string; text: string; atMs: number; options: string[]; question: string | null; answered: boolean; pending: boolean };
export type SetupLook = { stacks: string[]; branches: number; trackers: string[]; trackersSignedIn: boolean; agent: string | null; agentInstalled: boolean; agentInstall: string | null; git: GitState; firstCommitFiles: number; leftOut: string[]; host: string | null; canOpenPullRequests: boolean; kept: boolean };
export type FirstCommitFile = { path: string; folder: boolean; wanted: boolean; why: string | null };
export type StartUndoKind = "folder" | "copies" | "messages" | "record";
export type StartUndo = { possible: boolean; whyNot: string | null; removes: StartUndoLine[]; stays: StartUndoLine[]; keptFiles: string[] };
export type StartUndoLine = { kind: StartUndoKind; text: string; meta: string | null };
// FoundTask gains (optional, absent from an older host): whose?: FoundWhose; column?: TaskState; reason?: string | null; order?: number | null; work?: OwnWork | null; key?: string | null; status?: string | null; assignee?: string | null; drafted?: string[]; evidence?: FoundEvidence[]; number?: number | null
// Setup gains (optional, absent from an older host): facts?: SetupFacts | null; talk?: SetupLine[]; stopped?: boolean; acceptedMs?: number | null; progress?: string | null; share?: number | null
// TaskCard gains (optional, absent from an older host): own?: OwnWork | null
// FactorySnapshot gains (optional, absent from an older host): startedMs?: number | null; startCanBeUndone?: boolean
SetupEdit gains: { type: "whose"; task: string; whose: FoundWhose }
SetupEdit gains: { type: "first"; task: string }
SetupEdit gains: { type: "same"; task: string; other: string }
SetupEdit gains: { type: "notPart"; task: string; evidence: string }
SetupEdit gains: { type: "add"; title: string }
SetupEdit gains: { type: "command"; which: SetupCommand; line: string }
SetupEdit gains: { type: "follow"; path: string; on: boolean }
SetupEdit gains: { type: "answerQuestion"; line: string; text: string }
export type SetupCommand = "build" | "tests";
commands.factorySetupLook(): SetupLook
commands.factorySetupForget(): null
commands.factorySetupTry(which: SetupCommand[]): null
commands.factorySetupAsk(text: string): null
commands.factorySetupFirstCommit(): FirstCommitFile[]
commands.factorySetupRepository(files: string[], message: string): null
commands.factoryUndoStartPreview(): StartUndo
commands.factoryUndoStart(): null
```

- Found cards are drawn by one adapter in the page (`setup/plan/foundCard.ts`). `number` is the number the card gets at the start; before that only a team card without a ticket shows it ("#58").
- `SetupEdit`s that name their target (`whose`, `first`, `same`, `notPart`, `editTask`, `accept`, `command`, `follow`) are accepted at ANY revision while the target exists. Only `factory_activate(revision)` is strict.
- After the start `factory_setup` still answers the review, read-only, with `acceptedMs` set ("What Was Found"). A page must therefore test `acceptedMs == null` for "setup is open".
- `factory_setup_try` and `factory_setup_ask` answer at once; results arrive through `FactoryChanged` and `Setup`.
- `own` on a card = work of the person that is not a Jira ticket; such a card has no `mirror`. `handToTeam { task }` works for it too and starts the task from `own.commit` on a new branch; the person's branch is never moved.
- `Setup.share` 0…1 for the progress line; `progress` = the sentence beside it in English host words ("Jira tickets, 14 of 31"), translated by the page like other host sentences.
- Undo the Start: `possible` until the first finished task, push, pull request or comment; `whyNot` says which.

### C10. A run knows its place

```text
enum RunOwnerKind { You, Member, Agent }
struct RunOwner { kind: RunOwnerKind, name: String, role: Option<String>, task: Option<u32>, started_by: Option<String>, taken: bool }
add RunInfo { root: Option<String>, started_ms: Option<f64>, owner: Option<RunOwner>, port: Option<u16> }
event RunsChanged { root: String }
command run_place_list() -> Vec<RunInfo>
command run_take_over(id: RunId) -> RunInfo
command run_hand_back(id: RunId) -> RunInfo
command run_start(config: RunConfig, place: Option<String>, on_output: Channel<OutputChunk>, request: Option<RequestId>) -> RunInfo
```

```ts
export type RunOwnerKind = "you" | "member" | "agent";
export type RunOwner = { kind: RunOwnerKind; name: string; role: string | null; task: number | null; startedBy: string | null; taken: boolean };
// RunInfo gains (optional, absent from an older host): root?: string | null; startedMs?: number | null; owner?: RunOwner | null; port?: number | null
onIdeEvent: { type: "runsChanged"; root: string }
commands.runPlaceList(): RunInfo[]
commands.runTakeOver(id: RunId): RunInfo
commands.runHandBack(id: RunId): RunInfo
commands.runStart(config: RunConfig, place: string | null, onOutput: Channel<OutputChunk>, request: RequestId | null): RunInfo
```

- `root` = the folder the run belongs to: the project's root or the worktree of a task. It is the identity together with the configuration: the same configuration may run once per root. `run_start`'s new `place` is that root; `null` = the window's project, exactly as today.
- `role` is the role id of the factory (`"tester"`) and `name` its shown name, stored when the run starts, because a member may be replaced later.
- `taken`: the person took it over. An agent's stop, restart or start of the same configuration in the same root is refused with "The person took this run over. Leave it alone, and use the one that runs." Hand back removes that.
- When the person stops a run of an agent, the agent's next question about it answers `stoppedByUser`, for all three ways it can have started it.
- `run_place_list` lists the runs of the project and of every worktree in `<project>.worktrees`. `RunsChanged` is sent when one starts, stops or changes hands.
- `RunId` as today. `port` = known from the declared address or, on macOS and Linux, from the process; `null` otherwise. The slot is chosen by the run's root, not by the window's.

### C11. A build knows its place

```text
enum BuildResultKind { Passed, Failed, Stopped }
struct BuildProblem { file: Option<String>, line: Option<u32>, column: Option<u32>, message: String }
struct BuildMark { root: String, running: bool, share: Option<f64>, result: Option<BuildResultKind>, ended_ms: Option<f64>, by: Option<RunOwner>, problems: Vec<BuildProblem>, more: u32, changed_since: Option<String>, known: bool }
event BuildsChanged { root: String }
command build_marks() -> Vec<BuildMark>
command build_run(kind: BuildKind, file: Option<String>, cmake: Option<String>, place: Option<String>, request: RequestId, clear: Vec<String>, on_event: Channel<BuildEvent>) -> BuildResult
```

```ts
export type BuildResultKind = "passed" | "failed" | "stopped";
export type BuildProblem = { file: string | null; line: number | null; column: number | null; message: string };
export type BuildMark = { root: string; running: boolean; share: number | null; result: BuildResultKind | null; endedMs: number | null; by: RunOwner | null; problems: BuildProblem[]; more: number; changedSince: string | null; known: boolean };
onIdeEvent: { type: "buildsChanged"; root: string }
commands.buildMarks(): BuildMark[]
commands.buildRun(kind: BuildKind, file: string | null, cmake: string | null, place: string | null, request: RequestId, clear: string[], onEvent: Channel<BuildEvent>): BuildResult
```

- `place` = root of a worktree of this project, or `null` for the window's project. Any other path is refused.
- `changedSince` = one file that changed after the build ended ("Shop.cs"), `null` = up to date. `known: false` = no record: say "Nobody has built it here yet" only if there is no record at all.
- `problems` at most 20, `more` = the rest. For an agent's build that went through a routed command there is only `result` (no problems): the page says "Failed", never a number.
- `share` only where the tool reports one (the IDE's Java build, Maven with several modules).
- `RunOwner` is the type of C10, declared in `ide-run` (12) and reused.

### C12. Names: the Jira key everywhere (frontend)

```ts
// src/features/factory/shared/names.ts (15)
type Named = Pick<TaskCard, "id" | "ticket" | "external" | "mirror" | "review" | "own">;
type Known = Pick<FactorySnapshot, "cards" | "setAside">;
/** "PR 8768", "CRT-733" or "#53". When a second card has the same key: "CRT-733 #57". */
export function nameOf(card: Named, factory?: Known | null): string;
/** For code that has only the number. Unknown → "#53". Default factory = the store's. */
export function taskName(id: number, factory?: Known | null): string;
export function useTaskName(id: number): string;
/** "CRT-733 Refuse orders after closing". */
export function taskTitle(card: Named & Pick<TaskCard, "title">, factory?: Known | null): string;
/** "#53" of a known task in a plain sentence becomes its name. For tooltips, aria-labels, notices. */
export function withNames(text: string, factory?: Known | null): string;
```

- The record and the agents keep `#N`; only what is drawn changes. Nothing is rewritten in the store. `shared/mentions.ts linkTo` (`#42/message-a1`) is data: leave it.
- `withNames` runs AFTER `worded()`/`inOneVoice()`, never inside (they cache by text). It leaves alone unknown numbers, `` `code` ``, `#42/message-a1`, headings, and other trackers' `#1044`.
- Text keys change from `#{task}` to `{task}`: put each old key and its new one in your `<pkg>.rename.json`.
- On the page of a ticket itself, do not write "The team works on it as CRT-733": say "The team works on it".

### C13. Where the tab works (frontend)

```ts
// src/workbench/contributions/workPlaces.ts (15), re-exported by src/workbench/contributions.ts
export interface WorkPlace {
  id: string;                 // "project", "task:52", "pr:8790"
  root: string;               // folder; for "project" the project's root
  ref: string;                // "orders", "CRT-733", "#43", "PR 8790"
  title: string;              // "orders", "Refuse orders after closing"
  branch: string | null;
  task: number | null;
  isProject: boolean;
  order: number;              // place in the menu
}
export interface PlaceFace { role: string | null; name: string; }          // who runs or built something
export const useWorkPlaces: UseBoundStore<StoreApi<{ factory: boolean; tab: string | null; places: readonly WorkPlace[]; kept: string | null }>>;
export function publishWorkPlaces(next: { factory: boolean; tab: string | null; places: readonly WorkPlace[] }): void;   // 31 calls it
export function keepPlace(id: string | null): void;                        // kept per project in localStorage "openidea.place.kept:<root>"
export function useWorkPlace(): WorkPlace | null;                          // kept, else the tab's, else the project; null without a project
export function placeOfRoot(root: string | null | undefined): WorkPlace | null;
export interface PlaceItem { id: string; icon: ReactNode; label: string; detail: string; run(): void; }
export function registerPlaceItems(source: (place: WorkPlace) => readonly PlaceItem[]): () => void;   // 38 registers, "Only in CRT-733"
export function placeItems(place: WorkPlace): readonly PlaceItem[];
export interface PlaceState { text: string; tone: "danger" | "info" | "muted"; }        // "2 errors", "building", "1 running"
export function registerPlaceState(source: { read: (root: string) => PlaceState | null; subscribe: (changed: () => void) => () => void; rank: number }): () => void;   // 39 (rank 0), 37 (rank 1)
export function usePlaceState(root: string): PlaceState | null;                                // the first source that has something
```

- Without a factory: `factory: false`, one place (the project), and Run, Build and the branch behave exactly as today, with no place button.
- A kept place whose worktree is gone falls back to following the tab, silently.

### C14. Motion (frontend)

```ts
// src/ui/motion/index.ts (14)
export type MotionKind = "row" | "say" | "fold" | "pop" | "dialog" | "panel" | "page" | "fade" | "card";
/** Attributes that name a thing: <li {...mo("card:52", "card", { trace: true })}>. The name stays with the thing. */
export function mo(name: string, kind?: MotionKind, o?: { out?: MotionKind | "none"; from?: string; to?: string; trace?: boolean; list?: string; size?: boolean; value?: string | number }): Record<string, string>;
/** Watches its named descendants. When `when` changes, what moved moves, what came arrives, what went leaves. */
export function MotionGroup(p: { when: unknown; page?: string; off?: boolean; className?: string; as?: "div" | "section" | "ul"; children: ReactNode }): JSX.Element;
export function Fold(p: { open: boolean; children: ReactNode; className?: string; id?: string }): JSX.Element;  // height, 220 ms; content unmounted when closed
export function CountText(p: { value: string | number; className?: string }): JSX.Element;                        // old value leaves, new one comes, 8 px, 140 ms
export function Dots(): JSX.Element;                                                                              // somebody writes; still under reduced motion
export function useLeave(open: boolean, ms?: number): { shown: boolean; leaving: boolean };                      // keeps a thing mounted while it leaves
export function trace(el: HTMLElement | null): void;                                                             // the 600 ms tint
export function calm(): boolean;                                                                                  // reduced motion, or no Web Animations
```

- Kinds: `row` opens its height and fades in 220 (leaves 140) · `say` is read in, at most 440 · `fold` 220 · `pop`, `dialog` 140 · `panel` 220 (leaves 140) · `page`, `fade` 140 (leaves 80) · `card` travels to where it is now, 280.
- A thing with the same name in another `list` travels there. Over 700 px, or out of sight, it drifts 48 px and fades instead.
- Nothing moves on the first render, while the person types, drags, scrolls or resizes, or when `off`.
- Reduced motion (the IDE's setting or the system's): nothing moves, fades take at most 80 ms.
- Focus, clicks and screen readers get the real element at once; only its picture is late. Never wait for an animation in code, and never make a test wait for one.
- Do not write `@keyframes` or `transition` over 80 ms in your own CSS when a part above does it. Only transforms, opacity, `clip-path: inset()` and height through these parts. No View Transitions API (WebKit floor is Safari 15.4).

### C15. New tokens (14)

```ts
--border-content   /* lines of cards, tables and panels in the factory: dark #33353b, light #dddfe4, high contrast #55585f */
--dur-move: 280ms; --dur-read: 440ms; --dur-trace: 600ms; --ease-leave: cubic-bezier(.4, 0, 1, 1);
```

- In every CSS file you own under `src/features/factory/`, replace `var(--border)` by `var(--border-content)`. Names such as `var(--border-strong)` stay. Hover and focus edges are `--border-strong`.
- Canvas names → tokens: `--line` `--border-content`, `--edge` `--border-strong`, `--edge-pop` `--border-popup`, `--sec` `--fg-secondary`, `--muted` `--fg-muted`, `--faint` `--fg-faint`, `--strong` `--fg-strong`, `--ok` `--success`, `--bad` `--danger`, `--warn` `--warning`, `--elev` `--bg-elev`, `--track` `--bg-progress-track`, `--code-bg` `--code-wash`, `--row-hover` `--bg-hover`, `--sel` `--bg-selected`, accent-soft `color-mix(in srgb, var(--accent) 16%, transparent)`.

### C16. New icons and faces (15)

```ts
<Icon name="hourglass" /> "expand" "gauge" "idea" (outline bulb) "pulse" "done-small" "failed-small" (10 px marks) "role-committer"
// src/ui/RoleFace.tsx — moved from features/factory/shared/RoleFace.tsx, which re-exports it
export function RoleFace(p: { role: Role | "person"; size?: number; title?: string }): JSX.Element;
```

- `hourglass` = somebody or something is waited for. `clock` = a time. Do not mix them.
- Check the exact component and names in `src/ui/icons.tsx` (how other icons are used there wins over this sketch).

### C17. Notices (16)

```ts
notify({ level: "info" | "warning" | "error", title, body?, actions?: [{ label, run, undo?: boolean }], key?, tone?: "ok", sticky? })
```

- Tone: `ok` when `tone: "ok"` or an action has `undo: true`; else from the level. Info leaves after 8 s, with Undo after 12 s. A warning or an error stays until handled.
- One short sentence with a full stop as `title`: "CRT-733 is set aside." No body for a plain result. One action besides Undo at most: it is shown as text in the notice.
- So: use `warning` only for what the person has to act on. A mere hint is `info`.
- Only send Undo when it really puts everything back.

### C18. Sections of the Factory view (24)

```ts
// src/features/factory/manage/state.ts
export const SECTIONS = ["health", "limits", "team", "access", "edits", "versions", "skills", "sources"] as const;
export type SectionId = (typeof SECTIONS)[number];
/** Any older name: "usage" → "limits", "retro" → "health" (part "retro"), unknown → "health". */
export function sectionOf(data: unknown): SectionId;
export type SectionPart = "days" | "retro" | "suggestions" | "edit" | "workspace" | null;
export function openSection(section: SectionId, part?: SectionPart, of?: string | number | null): Promise<void>;   // opens Work › Factory there
export const useSection: UseBoundStore<StoreApi<{ section: SectionId; part: SectionPart; of: string | number | null; editing: "limits" | "team" | null }>>;
export function editNow(what: "limits" | "team"): void;      // opens the section with its fields open; before a start it opens the old dialog
export function leaveEdit(): void;
// src/features/factory/manage/FactoryView.tsx: registerSection
export function registerSection(id: SectionId, view: { render: () => ReactNode; count?: (f: FactorySnapshot) => { n: number; tone: "info" | "warning" } | null; tip?: (f: FactorySnapshot) => string }): void;
// src/features/factory/manage/parts.tsx
export function PageHead(p: { title: string; fact?: ReactNode; children?: ReactNode }): JSX.Element;   // h1 13/600, fact, actions at the right, min-height 28
export function GridTable(p: { label: string; columns: string; head: ReactNode[]; children: ReactNode; className?: string }): JSX.Element;
```

- Each section package registers its section in its own module's `register…()` function, which 24's `manage/activate.ts` imports by these names: `registerHealth` from `./Health` (25), `registerLimits` from `./Usage` (27), `registerTeam` and `registerAccess` from `./TeamPage` and `./AccessPage` (28), `registerEdits`, `registerVersions`, `registerSkills`, `registerSources` from `./Edits`, `./Versions`, `./Skills`, `./Sources` (29).
- The view id stays `"health"` in stored state and in `openWorkView("health")`; only its title is "Factory". An editor tab of the old kind `factory.manage` restores and then forwards itself.
- Widths (container of the view): 700 or less → the section list is a 44 px rail with icons, tooltips and a 6 px dot instead of a count.

### C19. Seams of the task page (18–23)

```ts
// 18 task/pageOf.ts
export type PageOf = { kind: "task"; detail: TaskDetail } | { kind: "ticket"; key: string; card: TaskCard | null; dossier: JiraDossier | null } | { kind: "review"; detail: TaskDetail };
// 19 task/OverviewText.tsx, task/CheckList.tsx
export function OverviewText(p: { page: PageOf; onAnswer: (decision: string) => void }): JSX.Element;
export function CheckList(p: { page: PageOf }): JSX.Element | null;
// 18 task/TicketCard.tsx
export function TicketCard(p: { page: PageOf }): JSX.Element | null;
// 20 task/Details.tsx, task/historyLines.ts
export function Details(p: { page: PageOf; over: boolean; onClose: () => void }): JSX.Element;
export type HistoryKind = "status" | "jira" | "pullRequest" | "code" | "decision";
export interface HistoryLine { id: string; atMs: number; kind: HistoryKind; who: string; icon: ReactNode; text: string; detail?: string; open?: () => void }
export function historyLines(page: PageOf, jira: readonly JiraActivity[]): HistoryLine[];      // newest first
export function useJiraHistory(key: string | null): readonly JiraActivity[];
// 21 task/Activity.tsx, task/activityState.ts
export function Activity(p: { page: PageOf }): JSX.Element;
export type ActivityTab = "all" | "comments" | "team" | "history";
export function showQuestion(task: number, decision: string): void;                            // tab All, newest first, scroll, focus its first answer
export interface Attached { place: TalkPlace; of: string; who: string; text: string; source: Destination | null }
export function attach(task: number | string, what: Attached | null): void;                    // 22 and 21 call it, 23 draws it
// 23 task/ActivityBox.tsx
export function Chat(p: { page: PageOf }): JSX.Element;                                        // docked; keeps data-activity-box
// 22 shared/Message.tsx, shared/CommentCard.tsx
export function MessageRow(p: { message: Message; detail: TaskDetail; answered: boolean; unread: boolean }): JSX.Element;
export function CommentRow(p: { view: CommentCardView; onAsk?: (what: Attached) => void }): JSX.Element;
// 17 shared/MessageText.tsx, shared/DocTable.tsx
export function DocText(p: { text: string; people?: ReadonlyMap<string, string>; files?: readonly JiraAttachment[]; onFile?: (name: string) => void; id: string; lines?: number }): JSX.Element;
export function DocTable(p: { id: string; caption: string; head: readonly ReactNode[] | null; rows: readonly (readonly ReactNode[])[]; plain: readonly (readonly string[])[] }): JSX.Element;
```

- The page, top to bottom: header · trouble strip (when there is one) · overview · ticket card · acceptance criteria · "What it found" (when there is something) · activity · docked chat; Details at the right, 280 px.
- A page is keyed by the card's number, or by the ticket key when there is no card; stores that were keyed by number take `number | string`.
- `data-factory-task`, `data-view`, `data-activity-box` and the `data-…` hooks of `useKeyboardKept` stay: other code finds the page by them.
- Existing exports that other packages import keep their names until the end of this round: `WrittenText` and `MessageText` (17), `setActivity`, `writeInBox`, `focusBox` (21), `ReviewThreads`' use of `CommentCard`, `CommentThread`, `WriteBox` (22, 23). Add the new one beside the old, and let the old one call it.

### C20. Seams inside Health (25, 26)

```ts
// 25 manage/health/SuggestionRow.tsx
export function FoldRow(p: { id: string; icon: ReactNode; tone: "info" | "warning" | "danger" | "success" | "muted"; title: ReactNode; meta?: ReactNode; line: ReactNode; action?: ReactNode; menu?: () => MenuEntry[]; onAsk?: () => void; muted?: boolean; children: ReactNode }): JSX.Element;
// 25 manage/health/state.ts
export const useHealthPage: UseBoundStore<StoreApi<{ open: string | null; about: { id: string; name: string } | null; draft: string }>>;
export function askAbout(id: string, name: string): void;            // puts it in the box under Health and focuses the box
export function useHealth(): { health: Health | null; error: string | null; reload(): void };
export function say(text: string, undo?: () => void): void;          // a notice with Undo
// 26
export function Proposals(p: { proposals: readonly RuleProposal[]; rules: readonly HealthRule[] }): JSX.Element;   // rows, first in "The Lead suggests"
export function Rules(p: { rules: readonly HealthRule[]; keptIn: string; kept: boolean }): JSX.Element;            // "In effect"
export function TalkBox(): JSX.Element;                                                                             // under the page, above the edge
export function LookingBack(): JSX.Element;                                                                         // the end of Health
```

### C21. Seams of setup (32, 33)

```ts
// 32 setup/store.ts (kept: loadSetup, startSetup, editSetup, cancelReading, acceptSetup; new:)
export function lookAtProject(): Promise<SetupLook | null>;
export function undoStart(): Promise<boolean>;
export const useSetup: … & { look: SetupLook | null; open: { fact: FactId } | { card: string } | null; foundShown: boolean };
export type FactId = "build" | "tests" | "run" | "finish" | "only" | "limits" | "follow" | "tickets" | "left";
export function setupPhase(s: { setup: Setup | null | undefined }): "start" | "reading" | "stopped" | "question" | "ready" | "started";
// 32 setup/page/SetupPage.tsx
export function SetupPage(): JSX.Element;              // 30 renders it in the board's place while there is no factory (Board.tsx, null branch)
export function StartedStrip(): JSX.Element | null;    // 30 renders it above the lanes
// 33 setup/plan/*
export function PlanBoard(p: { setup: Setup }): JSX.Element;
export function CardPopover(p: { setup: Setup; card: string; anchor: HTMLElement; onClose(): void }): JSX.Element;
export function FactPopover(p: { setup: Setup; fact: FactId; anchor: HTMLElement; onClose(): void }): JSX.Element;
export function PlanLead(p: { setup: Setup }): JSX.Element;   // 31 renders it in the Agents window while there is no factory
```

### C22. Commit actions (34, 35)

```ts
// 34 task/commit/sheet.ts
export interface SheetRow { path: string; name: string; state: CommitFileState; group: "sorting" | "waits" | "commit" | "adding" | "left"; commit: string | null; left: LeftFile | null }
export function rowsOf(sheet: CommitSheet): SheetRow[];                 // in the order of the list; the diff toolbar uses the same order
export function sheetLine(sheet: CommitSheet | null | undefined): { text: string; open: string | null }[];   // 20 draws them in Details: "2 commits", "5 left out" / "1 to decide" / "1 file held back" / "Sorting 8 files" / "1 more being added"
// action ids (34): factory.changes.leaveOut, factory.changes.include, factory.changes.editMessage
// action id (35): vcs.sortAndCommit  "Sort and Commit…"
```

## 6. Cannot be built as designed

For each: why, and what is built instead. The briefs say the same.

**The Committer**
1. *Finding every secret by its content.* A scan knows key formats, names beside values and random-looking strings; a plain word as a password looks like any word. Built: the scan, secret file names always, the limit on size, and the either-way question. The guide says that it can miss one.
2. *Knowing who wrote a change inside one file.* The IDE records edits per file, not per line. A file both the person and an agent touched counts as the person's: it stays out and is named. Only whole files go in or out.
3. *Making new commits of old steps after a push.* History that was pushed is never rewritten. Before the first push the steps are sorted into clean commits; after it, only new ones are added, and leaving out or changing a message is no longer offered.

**The task page**

4. *The Lead's answer appearing word by word.* The host gets whole answers. Built: three dots, then the answer is read in within 440 ms.
5. *A reply under a comment in Jira.* Jira Server has no threads. The page shows it under its comment, in Jira it is a new comment that names the person.
6. *Undo of a posted comment.* It is deleted again; mails already sent are not called back, and it needs the right to delete. If Jira refuses, the notice says so.
7. *"Raised from Medium 6 min ago by …" on a card's priority.* The board reads no history per card. The History tab has it; the tooltip says "High priority in Jira".
8. *"1 of 2 approvals"* only where the pull request says how many are needed; else "1 approval".
9. *A worktree's time of birth, who merged.* Kept from this version on; older tasks leave the line out.
10. *Two cards with one Jira key* can't both be "CRT-733": the second is "CRT-733 #57".

**Health and limits**

11. *Reasons on the number tiles* ("4 for a missed edge", "in a long test run"): the record has the count of the same reason, not its name in two words. Built: "4 for the same reason", "both in one task".
12. *"Stopped. The Lead will ask next time."* Nothing asks. Built: "Stopped. Nobody is told this any more."
13. *IDE and project split to the byte.* Processes are told apart by who started them; shared helpers count for the IDE. Agents count for the project. Close, not exact.

**Run and Build**

14. *Ports 5000 + n and 5173 + n.* A taken port is replaced by a free one. The page shows the port that is really used.
15. *A percentage while building* exists only for the IDE's own Java build and Maven with several modules. Others get a moving line without a number.
16. *"Built by the Builder, 2 errors"* when the Builder built with a plain shell command: the IDE sees only commands that go through it. Those count; for others the state is "Not built" or the last known one, and without parsed errors it says "Failed".
17. *"The Builder has these errors too."* Nothing proves it. Left out.
18. *Java configurations whose class path comes from the opened project* can't run in a worktree. They are refused there with the reason; Maven, Gradle and all other kinds work.
19. *Undo of a Stop* is a new start.

**Setup**

20. *"Claude Code, signed in"* before it is asked anything: not knowable. Built: "Claude Code is installed".
21. *Pull requests outside Azure DevOps*: the factory opens them only there today. The entry is off elsewhere, with the reason.
22. *Names of failing tests* for .NET, Jest/Vitest and Cargo; for others the count and the end of the log.
23. *The command that installs a missing tool* is known for .NET; for others the field is empty to fill in.
24. *Undo the Start* after the first push, comment or finished task: what others have seen can't be taken back. The entry is off and says why.
25. *Drafted checks and reasons without an agent*: the plan has the ticket's own criteria and plain facts.
26. *The Lead before the start as a full conversation*: no team exists yet. Built: single questions to an agent without tools, which can change the plan only through checked edits.
27. *The note beside the command in Search Everywhere's row*: it would change every action's row. It stays in the footer, where descriptions are.

**Everywhere**

28. *The dimmed window behind dialogs* on the canvas: DESIGN.md says dialogs never dim the workbench. DESIGN.md wins.
29. *Undo of an answer* ("CRT-733: Add It. The Lead has it." with Undo): the team may already act on it. The notice comes without Undo.
30. *Hand to Team with Undo* in the notice on a running board: work may have started. Without Undo; Set Aside and Stop are there. In setup, before the start, it has Undo.
31. *Own motion for Commit and Setup, and for Standup, Design, Browser, Changes, Checks*: the canvas has none. They get the shared kinds and fade as whole pages.

## 7. Decisions taken on the owner's behalf

The designer's recommendation as built on the canvas, unless it says otherwise. "Later" = what a change costs afterwards.

**Decided by the owner through the coordinator (listed for completeness).** The agent is called Committer · an unanswered either-way file stays out, work goes on, one reminder before the pull request · no `Factory-Task:` line, last line preset to nothing · the project's hooks run for the Committer's commits, a failing hook goes back to the Builder · the factory's own files stay out of the history by default, with a choice in setup · `commit_all` is fixed first · motion times 280, 440, 600 ms · the tint on new arrivals · the Agents button is unlit while the Lead window is hidden.

| | Decision | Later |
|---|---|---|
| 1 | Setup builds and tests a *copy* of main before the start; nothing else runs | small: one switch in `trying.rs` |
| 2 | Unfinished branches, conversations and pull requests found stay the owner's until handed over | small: default in `Review` |
| 3 | Uncommitted files of a branch that is handed over are not taken along, and it is said | medium: needs the snapshot of 10 |
| 4 | Finished work goes out as a pull request where the factory can open one, else it is merged with a yes each time | small: default |
| 5 | The start can be undone until the first finished task or the first thing others see | medium |
| 6 | An agent's start never takes over Run; the person's own starts still do | small: one rule in 37 |
| 7 | The person's own starts wait at a limit, first in line, with Start Now | small: one call in 12 |
| 8 | "Build Before Every Run" is one switch per project, off for configurations with their own list | small |
| 9 | Stopping an agent's run asks nothing; the agent is told | small |
| 10 | The branch in the title bar is the shown place's | small |
| 11 | Pinned, Recent and All Configurations stay, inside "Start in …" (the canvas draws four rows) | none |
| 12 | The hammer shows only where there is something to build | none |
| 13 | The gear, device choosers and everything the canvas leaves out of a bar stay | none |
| 14 | Retrospective is no section any more: Health has "Looking back", the Plan tab keeps earlier ones | small |
| 15 | The Factory tab opens where it was left; everything named Health opens Health | none |
| 16 | Health has its own box beside the Lead window's | medium: two places to test |
| 17 | Every agent reads every rule, so the sentence on the page is true | small; costs a few hundred tokens per start |
| 18 | The title beside the key is the team's title, not Jira's summary | small: `taskTitle` |
| 19 | The key in the header opens Jira; keys in text open the task | small |
| 20 | Warnings and errors stay until handled, in the whole IDE; Settings per group win | small: one table |
| 21 | The ✕ of a notice closes that one; "Hide All" stays as an action | none |
| 22 | Merge commits and pull requests name the ticket key, without the factory's number | small; old ones stay |
| 23 | The Lead writes the overview with its next turn; until then the page computes the lines | medium: a turn of its own per stage costs tokens |
| 24 | A comment in Jira or on a pull request is posted at once, with Undo; drafts only when the Lead writes them | medium |
| 25 | A new token `--border-content` for the factory's lines; `--border` of the IDE does not change | small |
| 26 | New Factory Project… (an idea, no project) keeps today's review | large: its own design |
| 27 | "added by the Lead" only when all of the ticket's criteria are matched by others | small |
| 28 | The Committer reads names, not contents, of files over the size limit | small |
| 29 | Effort `xhigh` and models not in the menu are kept and shown | none |
| 30 | What the app can do beyond the canvas stays, one step deeper (modes and versions of skills, diffs of edits, sign-in of sources, receipts of clean-ups) | none |
| 31 | No notice for each comment that arrives: the card's blue line and the news are enough | small |
| 32 | ROUND2's four open points: no standup at fixed times yet; #N set aside does not start what waits for it; a second Take Back means "try again"; what a person writes to a busy agent is passed on when it is free | small each |

## 8. Settings and data of the previous version

Everything below must load, and each has a test in the package named.

- **Factory record**: every new field is `#[serde(default)]` (01). Rules without a name, group or wordings (03). Tasks without `sheet`, `overview`, `own` (01, 02, 11). Look-backs with English sentences (03). `OwnFiles` missing means `InHistory`: a running factory does not change what it does in the history until somebody chooses (11).
- **Teams of edition 2** get the Committer with the defaults when they are loaded, other changes stay (11). The record becomes format 2 (01, `store.rs`): an older OpenIDEA then says "last run by a newer OpenIDEA" instead of failing on the unknown role. **Going back to an older app is not possible once the new one has opened a factory**, also between the dogfood app and the installed release, which share their data.
- **Agreement files** in `.openidea/factory/` without build, tests and commit rules (08).
- **A kept review** `setup.json` of the previous version: no `whose`, `column`, `talk`, `facts` (06).
- **Tabs**: `factory.ticket:<KEY>` becomes the task's tab; `factory.manage` opens the Factory view with its section and closes; `factory.setup` opens Work (18, 24, 32). View id `health` stays.
- **Local storage**: `openidea.run.selected:<root>`, `openidea.factory.editsLeft`, drafts, toolbar layouts keep their keys and meaning (37, 29, 21, 36).
- **Runs** with ids `factory:<task>:<id>` are still understood (37). `RunInfo` without `root` = the project (12).
- **Remote**: an older `openidea-server` lacks the new commands and fields: the page treats missing fields as "not known" and a missing command as today's behaviour (15).
- **Notification settings** per group (16).

## 9. What this plan does not know

- Whether a routed command of a sandboxed member reaches the app on every platform (`confine.rs`): it decides how often the Builder's build is seen. To be tried in the running app (track R2 of the test plan).
- The real cost of the Lead's overview turns. Counted in the test plan, track H1.
- WebKit's smoothness of long lists with `clip-path` and height: the canvas was tried in Chromium only. Track M1 in the desktop app decides; the switch is `off` on `MotionGroup`.
- The tree is still being integrated while this is written: line numbers move, files may have been added. Run `tools/check.mjs` before starting.
