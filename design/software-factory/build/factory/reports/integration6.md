# Integration 6 (fix round 3)

Started Thu Dec 24 17:52:45 EAT 2026

## Log
- reading the briefs
- 17:52 part A started: HEAD c9fdbe349, 280 changed paths, origin/dogfood has nothing new; safety copy i6-backup.tgz
- texts merged with merge-text5.mjs (24 fragments, 152 added, 46 removed, no clash). design/README.md's change is the foreign session's (links critique.md): left uncommitted
- 17:55 typecheck clean after 5 repairs: dead Edit > Undo (activate.ts never imported undoOnBoard), Sync.tsx on the one age formatter agoIn (3 texts new, 2 removed), one double template (skill), e2e factory-ticket open() call, two test types
- factory vitest: 2250 tests, 2 failed, repaired: Board (expectation: age now '12 min', plus a new test for a day), TaskStatus (list of files whose words stand beside a mark: standupView.ts added, its row draws StatusMark). Lint: 0 errors (1 excuse in Lanes.tsx: measuring after layout)
- cargo check --workspace --all-targets: exit 0. Repaired after looking at pictures (shots6/): the order arrow of the activity stood alone on a second line at 900 (filter + order now one group, tabs closer); 'Sent ba…' on a paused card; 'Sonnet …' in Team's edit form at 900; 'resets Mon 09:…' in Limits at 900
- cargo test -p ide-factory: 581 passed, 0 failed. vitest workbench+platform+ui+app+agents+jira+run+build+search+browser+vcs: 13621 passed, 9 skipped, 0 failed
- pictures: also repaired: a branch name longer than a line in a message ran out of the Lead's window; the message box of a task at <=320 px pushed Send off the page. Next: contrast, Chinese, keyboard specs
- paused board contrast measured: dark min 4.86:1 (#50), light min 4.27:1 only for the amber '--warning' words on a card (all boards, not only paused; token of the theme, left), everything else >= 4.56
- 18:13 e2e run going (i6-e2e.sh, summary i6-e2e.sum). New browser tests written and green alone: model chosen/typed/saved, Set All To + Undo (factory-team); new project steps with failure + Try Again, failed page left + Reload (factory-setup); Stop / Try Again of the Lead (factory-lead); decision Undo/Redo (factory-activity); Undo after Posted returns the words (factory-chat); half-written reply survives Esc (factory-review); cmd-Z in a text field leaves the board (factory-board). TODO after the run: zh 'Merged into main' (future), zh 'At once' cut head
- 18:27 factory.spec: 288, 276 passed; 10 'scene did not open in 20s' under load 50-75 all pass alone, 2 outdated (menu says 'Open CRT-692 in Jira'; criteria said twice) repaired. Other specs restarted with 3 workers on 1487 (factory-setup's 28 failures were all load 75-120 of other checkouts). zh repairs done; catalog+setup suites 301 passed
- 19:03 e2e now on a frozen server (1497, no watching) with a second try of what failed. Repaired: comment posted in Jira on a ticket the team does not have showed only after 3 min (ActivityBox reads it again), 'By request' row grew in Team's form by a rounding, 'Works on' cut -> two lines, stale specs in board/lead/ticket/activity/setup-plan
- 19:08 ordered: browser runs stopped, go to checks, commits, install, push
- 19:16 12 commits 9eb13726c..217cb38fa; vitest factory+run+catalog running (i6-vf.log), then dogfood:local, push

## 8c: feature -> tests -> CI job
Unit = Vitest in the `Frontend` job; Rust = `Rust` job; browser = Playwright in the `E2E` job. `ci.yml` does not run for `dogfood`.
"Exists" is not "passed": see "Browser specs" below for what has run.

| Round | Feature | Unit / Rust | Browser |
| --- | --- | --- | --- |
| 1, 3 | Activity: read row stays, long text, history lines | holdPlace, historyLines, stream, Activity | factory-activity |
| 1 | Work from before the factory | workHistory; Rust work_history | factory-activity, factory-ticket |
| 1, 3 | Board, Undo, names by ticket | Board, Lanes, names, menu, model | factory-board |
| 1 | Browser page is not lost | store tests | factory-browser |
| 1, 3 | Health, rules, limits, team form | Health, LimitsTable, TeamPage, narrow | factory-health, -rules, -limits, -team |
| 1, 3 | Run by place, chosen twice, chooser | RunWidget, chooserRunning, RunView | runPlaces, runConfigChooser |
| 1 | Reruns on save, by place | autoRerun | NONE |
| 1 | Coverage, profiler, plugin executors by place | executors | NONE |
| 1, 3 | Title bar in a narrow window | toolbarLabelWidth, narrowBars | workPlace, mainToolbarLayout, runPlaces |
| 1, 3 | Setup, plan, branches, first commit | setup, page, plan, startLands | factory-setup, factory-setup-plan |
| 1 | Markdown, comments, mentions | MessageText, CommentCard | factory-documents, -ticket, -chat |
| 1 | Secrets, commit sheet | sheet; Rust engine/commits | factory-commit |
| 2 | Page that failed: leave, Reload | area tests | factory-setup |
| 2 | New project, failed step | create tests; Rust | factory-setup |
| 2 | Decisions, Undo and Redo | Activity | factory-activity |
| 2 | Lead: answer, Stop, Try Again | Lead, Talk; Rust engine/talk | factory-lead |
| 2 | Models, Set All To | TeamPage; Rust models | factory-team |
| 2 | State marks | TaskStatus, Status | only seen in scenes, no assertion on the mark |
| 3 | Standup | Standup; Rust standup | factory-standup |

Covered by nothing: real Git worktree lists, real agent sessions, the real WebView (focus between it and the page); whether Claude Code's model list leaves out restricted models.

## Part A end
- 12 commits 9eb13726c..217cb38fa, pushed c9fdbe349..217cb38fa; installed from 217cb38fa (binary time: see ls), under the running app.
- vitest factory + run + catalogs: 347 files, 4748 passed, 9 skipped. Whole `pnpm test` NOT run on the final tree.

## Browser specs
- Clean whole run: factory-task, -commit, -lead, -standup.
- Whole run with failures, each repaired and passed alone or load-only: factory, -ticket, -activity, -health, -limits.
- factory-team: 9 failures, one cause, repaired; the light 1440 cases not rerun.
- factory-board, -setup, -setup-plan: repaired cases pass alone; never run whole afterwards.
- factory-rules, factory-browser: one failure each, decided and repaired; the repair has NOT been run.
- Never run in this round: factory-sections, -chat (whole), -overview, -review (whole), -rows, -usage, -changes, -checks, -design, -documents, -flows, runPlaces, buildControl, runConfigChooser, workPlace, mainToolbarLayout, compactMode, all others.
- Run control: slot 46 -> 52 px for "Paused"; not looked at afterwards.
