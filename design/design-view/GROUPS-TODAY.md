# The designs as they are: the state of each

The 261 pages of Coming Next on 30 December 2026, with the state each would have under [SPEC-GROUPS.md](SPEC-GROUPS.md). Read from the pages in the
main line, from the product's code and from Built. The app was not opened, and "by the Lead's word" was not checked again.
**Nothing in the book was changed**: no group moved, no field added.

**190** Drawn, **40** Approved, **10** Built, **5** Waits for your choice, **2** Chosen, and **14** to rule. No page is a Draft or Replaced: neither could be written until now.

## To rule

| Page | State | Why it can't be told |
| --- | --- | --- |
| `agent-workbench-deep-links` Deep links | Approved, or half built? | it has a task; links to a task, a ticket and a file work already, a link that starts a task does not |
| `azure-view-follow-review` The review: what was read for this change | Drawn, or Will be replaced? | it draws a review of its own; the approved review window draws one too |
| `azure-view-follow-mode` Follow is a mode | Built, or Drawn? | the switch is in the product, off at first; the places in Azure it goes to are not |
| `azure-view-signals` The parts, in both themes | Drawn, or thrown away? | a sheet of the parts in both themes; the owner designs for dark only |
| `azure-view-pop-review` Pull requests, issues and reviews | Drawn, or Will be replaced? | the approved review window becomes the place where a change is read |
| `azure-view-pop-review-more` Pull requests: comments, choices and accounts | Drawn, or Will be replaced? | the same: the window draws its comments and choices again |
| `azure-view-pr-mate-idea` Idea: a private word first | Approved, or only an idea? | it has a task, but its own caption says nobody has chosen this idea |
| `azure-view-pr-merge-idea` Idea: what happens if I merge now | Approved, or only an idea? | it has a task, but its own caption says nobody has chosen this idea |
| `azure-view-pr-part-idea` Idea: approve a part | Approved, or only an idea? | it has a task, but its own caption says nobody has chosen this idea |
| `azure-view-pr-part-wait-idea` Idea: the smaller change is checked | Approved, or only an idea? | it has a task, but its own caption says nobody has chosen this idea |
| `azure-view-pr-ripple-idea` Idea: who feels this change | Approved, or only an idea? | it has a task, but its own caption says nobody has chosen this idea |
| `azure-view-pr-tour-idea` Idea: follow one request through the change | Approved, or only an idea? | it has a task, but its own caption says nobody has chosen this idea |
| `azure-view-pr-try-idea` Idea: try it here | Approved, or only an idea? | it has a task, but its own caption says nobody has chosen this idea |
| `team-kind-and-branch` The kind and the branch of a factory | Being built, or Waits for your choice? | two halves in one page: the kind is being written, the branch waits. Best cut into two pages |

## Groups to consider

Every page stands in the group of its feature. Four could stand better; each waits for a yes.

- `azure-view-pop-review`, `azure-view-pop-review-more`, `azure-view-follow-review`: to **Azure: Review**, beside the window that may replace them.
- `team-kind-and-branch`: about a factory of any kind, not only a plain project. It needs a group for the Team page.

**Azure: Popups** draws every popup of the IDE. "Popups" would be the honest name.

## Agent workbench (1)

| Page | State | Why | Group, if another |
| --- | --- | --- | --- |
| `agent-workbench-deep-links` Deep links | To rule | it has a task; links to a task, a ticket and a file work already, a link that starts a task does not |  |

## Azure: Agents, followed (41)

| Page | State | Why | Group, if another |
| --- | --- | --- | --- |
| `azure-view-follow-parts` Agents, followed: every part | Drawn | has no task |  |
| `azure-view-follow-card` The board: who works where | Drawn | has no task |  |
| `azure-view-follow-offer` The offer, from start to end | Drawn | has no task |  |
| `azure-view-follow-azure` Following the Lead through Azure | Drawn | has no task |  |
| `azure-view-follow-across` One Follow, through every place | Drawn | has no task |  |
| `azure-view-follow-map` The system map with three agents on it | Drawn | has no task |  |
| `azure-view-follow-app` Following the Lead on one app | Drawn | has no task |  |
| `azure-view-follow-logs` Following the Lead through the logs | Drawn | has no task |  |
| `azure-view-follow-config` Following into App Configuration and Key Vault | Drawn | has no task |  |
| `azure-view-follow-runs` Following the Lead through two runs | Drawn | has no task |  |
| `azure-view-follow-bus` Following the Lead to two dead letters | Drawn | has no task |  |
| `azure-view-follow-database` Following the Lead into ordersdb | Drawn | has no task |  |
| `azure-view-follow-request` Following the Lead through a request | Drawn | has no task |  |
| `azure-view-follow-requests` What the agents sent to the API | Drawn | has no task |  |
| `azure-view-follow-browser` Following the Tester in the browser | Drawn | has no task |  |
| `azure-view-follow-browser-take` Taking over the page, and giving it back | Drawn | has no task |  |
| `azure-view-follow-terminal` Following the Builder in the terminal | Drawn | has no task |  |
| `azure-view-follow-terminal-work` Several terminals: yours, the agents’, a run | Drawn | has no task |  |
| `azure-view-follow-ask` A change, from question to answer | Drawn | has no task |  |
| `azure-view-follow-schema` A change to rows (an example, not of the day) | Drawn | has no task |  |
| `azure-view-follow-ask-many` Six changes wait (29 Dec) | Drawn | has no task |  |
| `azure-view-follow-side-path` A side path, stopped | Drawn | has no task |  |
| `azure-view-follow-busy` A busy hour (29 Dec) | Drawn | has no task |  |
| `azure-view-follow-gap` What the Lead wrote, and what nobody looked at | Drawn | has no task |  |
| `azure-view-follow-then` A place as it was, beside now | Drawn | has no task |  |
| `azure-view-follow-trail` A trail of 400 steps | Drawn | has no task |  |
| `azure-view-follow-record` What the agents did | Drawn | has no task |  |
| `azure-view-follow-day` A day of the agents | Drawn | has no task |  |
| `azure-view-follow-lead` The Lead’s window: it answers by pointing | Drawn | has no task |  |
| `azure-view-follow-task` The task’s page: what the agents did | Drawn | has no task |  |
| `azure-view-follow-review` The review: what was read for this change | To rule | it draws a review of its own; the approved review window draws one too | Azure: Review |
| `azure-view-follow-settings` Settings: how agents are followed | Drawn | has no task |  |
| `azure-view-follow-states` Every state of the trail and the record | Drawn | has no task |  |
| `azure-view-follow-data-idea` What if: a question pinned to a row | Drawn | an idea nobody has chosen |  |
| `azure-view-follow-gap-idea` What if: the same trouble, read twice | Drawn | an idea nobody has chosen |  |
| `azure-view-follow-map-idea` What if: the map, shaded by what was read | Drawn | an idea nobody has chosen |  |
| `azure-view-follow-split-idea` What if: following beside your own work | Drawn | an idea nobody has chosen |  |
| `azure-view-follow-watch-idea` What if: a watch left on a thing | Drawn | an idea nobody has chosen |  |
| `azure-view-follow-web-idea` What if: the walk as a film | Drawn | an idea nobody has chosen |  |
| `azure-view-follow-mode` Follow is a mode | To rule | the switch is in the product, off at first; the places in Azure it goes to are not |  |
| `azure-view-follow-cost` What a task cost | Drawn | has no task |  |

## Azure: Live in the board (33)

| Page | State | Why | Group, if another |
| --- | --- | --- | --- |
| `azure-view-main` Factory board with the live Azure band | Drawn | the second round; the product has the first |  |
| `azure-view-azure` Azure view of the whole Orders system | Approved | it has a task, and A is chosen |  |
| `azure-view-environments` Every environment, live | Drawn | the second round; the product has the first |  |
| `azure-view-journey` Trace one test request through Azure | Drawn | the second round; the product has the first |  |
| `azure-view-activity` Activity: who changed what, and when | Drawn | the second round; the product has the first |  |
| `azure-view-pipeline` Pipelines, native in the IDE | Drawn | the second round; the product has the first |  |
| `azure-view-alerts` Alerts: what fires, and the rules behind it | Drawn | the second round; the product has the first |  |
| `azure-view-incident` Incident: what happened, what was tried, what is next | Drawn | the second round; the product has the first |  |
| `azure-view-logs` Ask the logs | Drawn | the second round; the product has the first |  |
| `azure-view-delivery` A ticket's delivery: runs, gates, quality and where it runs | Drawn | the second round; the product has the first |  |
| `azure-view-resources` Azure resources: everything the system has | Drawn | the second round; the product has the first |  |
| `azure-view-app` Container App: api | Drawn | the second round; the product has the first |  |
| `azure-view-postgres` Postgres: ordersdb | Drawn | the second round; the product has the first |  |
| `azure-view-service-bus` Service Bus: sbt-fulfilment | Drawn | the second round; the product has the first |  |
| `azure-view-config` Config and secrets | Drawn | the second round; the product has the first |  |
| `azure-view-registry` Container registry: images, findings, cleanup | Drawn | the second round; the product has the first |  |
| `azure-view-redis` Redis: the cache, healthy and quiet | Drawn | the second round; the product has the first |  |
| `azure-view-storage` Storage: containers, growth and a rule that never ran | Drawn | the second round; the product has the first |  |
| `azure-view-network` Network: what reaches what, and why not | Drawn | the second round; the product has the first |  |
| `azure-view-access` Access: PIM roles, groups and who can do what | Drawn | the second round; the product has the first |  |
| `azure-view-cost` Cost: spend, forecast and what to save | Drawn | the second round; the product has the first |  |
| `azure-view-settings` Azure settings: azure.toml as a form and a file, and first run | Drawn | the second round; the product has the first |  |
| `azure-view-local` Your machine and nonprod | Drawn | the second round; the product has the first |  |
| `azure-view-upcoming` What will hurt next: by the day to act | Chosen | B is chosen, and it has no task yet |  |
| `azure-view-ask` Ask the Lead about anything live | Drawn | the second round; the product has the first |  |
| `azure-view-compare` Compare anything with anything | Drawn | the second round; the product has the first |  |
| `azure-view-editor` Azure in the editor | Drawn | the second round; the product has the first |  |
| `azure-view-everywhere` Azure across the IDE | Drawn | the second round; the product has the first |  |
| `azure-view-tools` Azure in the tool windows | Drawn | the second round; the product has the first |  |
| `azure-view-states` Every state of a page: failed reads, paused, the past | Drawn | the second round; the product has the first |  |
| `azure-view-states-empty` Every state of a page: empty, first run, reading, a lot | Drawn | the second round; the product has the first |  |
| `azure-view-narrow` The kit in a small window | Drawn | the second round; the product has the first |  |
| `azure-view-signals` The parts, in both themes | To rule | a sheet of the parts in both themes; the owner designs for dark only |  |

## Azure: Popups (55)

| Page | State | Why | Group, if another |
| --- | --- | --- | --- |
| `azure-view-pop-hover` Hovering code | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-hover-more` Hovering code, the other cards | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-complete` Completing code | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-fixes` Fixes and refactorings | Waits for your choice | its options are open |  |
| `azure-view-pop-targets` Going to code | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-gutter` Beside the code | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-editor-tools` Editor tools | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-debug` Debugging | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-diff` Diff, merge and comparison | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-find` Find and Replace in Files | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-hover-idea` Hover, in the margin | Drawn | an idea nobody has chosen |  |
| `azure-view-pop-debug-idea` A value that remembers | Drawn | an idea nobody has chosen |  |
| `azure-view-pop-system` The popup system | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-menu` Context menus | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-fields` Fields, selects, tooltips | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-news` News that arrives | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-ask` Questions | Waits for your choice | its options are open |  |
| `azure-view-pop-board` The board and its cards | Waits for your choice | its options are open |  |
| `azure-view-pop-task` A task’s page | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-team` The team and its health | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-setup` Repositories, setup, design | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-search` Search Everywhere | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-search-kinds` Search Everywhere, each kind | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-recent` Recent, and what is in this file | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-choose` Choose one | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-title` The title bar | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-targets-run` Where it runs, what it speaks | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-status` The status bar | Waits for your choice | its options are open |  |
| `azure-view-pop-tabs` Tabs, crumbs and conversations | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-stripe` Tool windows, bars and what is dragged | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-project` Project | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-commit` Commit | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-commit-message` Commit message and options | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-log` Git log | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-log-filter` Git log: commits and filters | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-stash` Stash, shelf, patches and more | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-review` Pull requests, issues and reviews | To rule | the approved review window becomes the place where a change is read | Azure: Review |
| `azure-view-pop-review-more` Pull requests: comments, choices and accounts | To rule | the same: the window draws its comments and choices again | Azure: Review |
| `azure-view-pop-composer` The message box | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-session` Sessions: menus | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-session-cards` Sessions: cards, pickers and settings | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-run` Running and testing | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-build` Building | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-data` Database | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-grid` Data grid | Waits for your choice | its options are open |  |
| `azure-view-pop-terminal` Terminal and browser | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-lists` Lists in tool windows | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-settings` Popups over Settings | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-http` Popups of the HTTP client | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-thread` The comment thread | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-reading` Reading and writing | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-plugins` Plugins and the smaller tools | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-welcome` Popups of the Welcome window | Drawn | the new standard for popups; has no task |  |
| `azure-view-pop-log-idea` A commit and its whole story | Drawn | an idea nobody has chosen |  |
| `azure-view-pop-reading-idea` One strip for whatever is selected | Drawn | an idea nobody has chosen |  |

## Azure: Review (45)

| Page | State | Why | Group, if another |
| --- | --- | --- | --- |
| `azure-view-pr-window` Review: a finished task | Approved | it has a task |  |
| `azure-view-pr-read` Review: reading the change | Approved | it has a task |  |
| `azure-view-pr-desk` Review: beside the task | Approved | it has a task |  |
| `azure-view-pr-approved` Review: approved, and out | Approved | it has a task |  |
| `azure-view-pr-checks` Review: checks run | Approved | it has a task |  |
| `azure-view-pr-merge` Review: ready to merge | Approved | it has a task |  |
| `azure-view-pr-merge-hosts` Review: the merge on each host, and what holds it back | Approved | it has a task |  |
| `azure-view-pr-merged` Review: merged, then delivered | Approved | it has a task |  |
| `azure-view-pr-failed` What if: a check fails | Approved | it has a task |  |
| `azure-view-pr-conflict` What if: main moved, and the change is in conflict | Approved | it has a task |  |
| `azure-view-pr-each-push` What if: a fourth round, with and without Ask Before Each Push | Approved | it has a task |  |
| `azure-view-pr-meaning` Review: by meaning | Approved | it has a task |  |
| `azure-view-pr-native` Review: the code is the IDE’s own | Approved | it has a task |  |
| `azure-view-pr-large` Review: 312 files | Approved | it has a task |  |
| `azure-view-pr-rounds` Review: nine rounds, any two compared | Approved | it has a task |  |
| `azure-view-pr-comment` Review: write a comment | Approved | it has a task |  |
| `azure-view-pr-thread` Review: what became of a comment | Approved | it has a task |  |
| `azure-view-pr-send` Review: sending the comments | Approved | it has a task |  |
| `azure-view-pr-under-way` Review: the Lead has the comments | Approved | it has a task |  |
| `azure-view-pr-back` Review: the comments, answered | Approved | it has a task |  |
| `azure-view-pr-proof` Review: proof | Approved | it has a task |  |
| `azure-view-pr-azure` Review: a teammate’s change, Azure DevOps | Approved | it has a task |  |
| `azure-view-pr-git-hub` Review: a teammate’s change, GitHub | Approved | it has a task |  |
| `azure-view-pr-vote` Review: a vote and Send, both hosts | Approved | it has a task |  |
| `azure-view-pr-follow` Review: their answers, then merged | Approved | it has a task |  |
| `azure-view-pr-entry` Review: every way in | Approved | it has a task |  |
| `azure-view-pr-task` Review: the task’s page | Approved | it has a task |  |
| `azure-view-pr-notice` Review: its news | Approved | it has a task |  |
| `azure-view-pr-lists` Review: the pull request lists | Approved | it has a task |  |
| `azure-view-pr-queue` Review: what waits, one after the other | Chosen | A is chosen, and it has no task yet |  |
| `azure-view-pr-docked` Review: as an editor tab | Approved | it has a task |  |
| `azure-view-pr-narrow` Review: when there is less room | Approved | it has a task |  |
| `azure-view-pr-narrow-small` Review: the narrowest | Approved | it has a task |  |
| `azure-view-pr-keys` Review: without the mouse | Approved | it has a task |  |
| `azure-view-pr-session` Review: an agent session | Approved | it has a task |  |
| `azure-view-pr-states` States, samples: what the window knows | Approved | it has a task |  |
| `azure-view-pr-states-changed` States, samples: it changed meanwhile | Approved | it has a task |  |
| `azure-view-pr-states-stuck` States, samples: what stands in the way | Approved | it has a task |  |
| `azure-view-pr-mate-idea` Idea: a private word first | To rule | it has a task, but its own caption says nobody has chosen this idea |  |
| `azure-view-pr-merge-idea` Idea: what happens if I merge now | To rule | it has a task, but its own caption says nobody has chosen this idea |  |
| `azure-view-pr-part-idea` Idea: approve a part | To rule | it has a task, but its own caption says nobody has chosen this idea |  |
| `azure-view-pr-part-wait-idea` Idea: the smaller change is checked | To rule | it has a task, but its own caption says nobody has chosen this idea |  |
| `azure-view-pr-ripple-idea` Idea: who feels this change | To rule | it has a task, but its own caption says nobody has chosen this idea |  |
| `azure-view-pr-tour-idea` Idea: follow one request through the change | To rule | it has a task, but its own caption says nobody has chosen this idea |  |
| `azure-view-pr-try-idea` Idea: try it here | To rule | it has a task, but its own caption says nobody has chosen this idea |  |

## Design view (6)

| Page | State | Why | Group, if another |
| --- | --- | --- | --- |
| `design-view-canvas` The canvas | Built | the canvas is in the product and in Built (`factory-canvas`) |  |
| `design-view-approve` Approve a feature | Built | built, by the Lead’s word |  |
| `design-view-answers` Approve always answers | Built | built, by the Lead’s word |  |
| `design-view-board` The story on the board | Built | built, by the Lead’s word; the story’s card and page are in Built (`factory-stories`) |  |
| `design-view-after` From approved to built | Built | built, by the Lead’s word |  |
| `design-view-book` The book, filled | Built | built, by the Lead’s word; the foundations are in Built (`factory-design`) |  |

## Game studio (73)

| Page | State | Why | Group, if another |
| --- | --- | --- | --- |
| `game-studio-game` Play | Drawn | one round, never built |  |
| `game-studio-game-paused` Pause: everything can be pointed at | Drawn | one round, never built |  |
| `game-studio-game-pointed` Point at the bell post and say it | Drawn | one round, never built |  |
| `game-studio-game-pack` What Claude gets with your words | Drawn | one round, never built |  |
| `game-studio-game-said` Said: how the Lead read it, and the work | Drawn | one round, never built |  |
| `game-studio-game-watch` Watch the 3D artist at the bell | Drawn | one round, never built |  |
| `game-studio-game-keep` Back at the same moment: keep it, or undo it | Drawn | one round, never built |  |
| `game-studio-game-kept` Kept: the game goes on, nothing waits | Drawn | one round, never built |  |
| `game-studio-game-hands` Take the controls: the bell post in Blender | Drawn | one round, never built |  |
| `game-studio-game-notes` Notes while playing: hold a key and talk | Drawn | one round, never built |  |
| `game-studio-game-feel` One knob: the walk, and what it costs | Drawn | one round, never built |  |
| `game-studio-game-compare` Three versions, flipped at the same moment | Drawn | one round, never built |  |
| `game-studio-game-xray` See how it works | Drawn | one round, never built |  |
| `game-studio-game-catch-up` While you were away: what broke, what is new | Drawn | one round, never built |  |
| `game-studio-game-goal` Something big: three pictures, one line, one choice | Drawn | one round, never built |  |
| `game-studio-game-like` Make this like that: point at two things | Drawn | one round, never built |  |
| `game-studio-game-try` Play an agent's unfinished work, then let go | Drawn | one round, never built |  |
| `game-studio-game-runs` The 24 runs as figures, where they got to | Drawn | one round, never built |  |
| `game-studio-game-timeline` One run, second by second | Drawn | one round, never built |  |
| `game-studio-game-playtests` What do we really know? The same place, seen three ways | Drawn | one round, never built |  |
| `game-studio-game-people` The five people, each where they got stuck | Drawn | one round, never built |  |
| `game-studio-game-decision` A decision: three futures of one moment | Drawn | one round, never built |  |
| `game-studio-game-experiments` The one knob, tried at ten stops while you were away | Drawn | one round, never built |  |
| `game-studio-main` Work: being made, waits for you, in the game | Drawn | one round, never built |  |
| `game-studio-request` One request: what each craft makes for it | Drawn | one round, never built |  |
| `game-studio-art-task` One task on its stage: the bell post | Drawn | one round, never built |  |
| `game-studio-team` The team: sees, does, knows, checks | Drawn | one round, never built |  |
| `game-studio-landing` Landing, when a check did not run | Drawn | one round, never built |  |
| `game-studio-plan-readiness` How far is my game? | Drawn | one round, never built |  |
| `game-studio-plan-place` Point at a place: what is left here? | Drawn | one round, never built |  |
| `game-studio-plan-slice` One place, ticked off beside the one you accepted | Drawn | one round, never built |  |
| `game-studio-plan-brief` The brief: one page, every line can be asked about | Drawn | one round, never built |  |
| `game-studio-plan-release` Out to players, and what came back | Drawn | one round, never built |  |
| `game-studio-design-bible` Design: the look book is the game, with its rules on it | Drawn | one round, never built |  |
| `game-studio-design-looks` Design: which look? 9 December | Drawn | one round, never built |  |
| `game-studio-design-board` Design: the wall for Gull Steps at dusk | Drawn | one round, never built |  |
| `game-studio-design-paint` Design: your own hands, paint over the game in Krita | Drawn | one round, never built |  |
| `game-studio-design-story` Design: the letter, and the story it belongs to | Drawn | one round, never built |  |
| `game-studio-design-storyboard` Design: the opening, being drawn | Drawn | one round, never built |  |
| `game-studio-design-hud` Design: the interface, on the game | Drawn | one round, never built |  |
| `game-studio-world` The map: who works where, and Gull Steps pointed at | Drawn | one round, never built |  |
| `game-studio-world-agent` Watch the Level designer: a rock where you pointed | Drawn | one round, never built |  |
| `game-studio-world-editor` Take the controls: Gull Steps in Godot | Drawn | one round, never built |  |
| `game-studio-world-greybox` One place, seen as blocks | Drawn | one round, never built |  |
| `game-studio-world-light` One place, in the light of the whole evening | Drawn | one round, never built |  |
| `game-studio-world-routes` One place, and where five people walked | Drawn | one round, never built |  |
| `game-studio-assets` Everything the game is made of | Drawn | one round, never built |  |
| `game-studio-asset-boat` The rowing boat: point at a part of it | Drawn | one round, never built |  |
| `game-studio-asset-blender` Take the controls: the boat in Blender | Drawn | one round, never built |  |
| `game-studio-asset-lamp` Watch the 3D artist at the lamp | Drawn | one round, never built |  |
| `game-studio-asset-keeper` The Keeper, and how he moves | Drawn | one round, never built |  |
| `game-studio-asset2d` Take the controls: the flame in Pixelorama | Drawn | one round, never built |  |
| `game-studio-asset-library` Something new: found, and tried in its place | Drawn | one round, never built |  |
| `game-studio-asset-generate` Something new: made from your words | Drawn | one round, never built |  |
| `game-studio-sound` Sound: every sound at its moment, one click from being heard | Drawn | one round, never built |  |
| `game-studio-sound-bell` The bell in the game, three ways | Drawn | one round, never built |  |
| `game-studio-sound-point` Point at a piece of a sound and say it | Drawn | one round, never built |  |
| `game-studio-sound-mix` One knob: the waves make room for the bell | Drawn | one round, never built |  |
| `game-studio-sound-music` The music over one tide, while it is made | Drawn | one round, never built |  |
| `game-studio-sound-clip` Take the controls: the bell in AudioMass | Drawn | one round, never built |  |
| `game-studio-sound-notes` Take the controls: the music in Signal | Drawn | one round, never built |  |
| `game-studio-new-game` A new game: say it, then choose one of three | Drawn | one round, never built |  |
| `game-studio-set-tools` What your team can see and do, and what is missing | Drawn | one round, never built |  |
| `game-studio-set-engine` What the game is built on, named where you see it | Drawn | one round, never built |  |
| `game-studio-set-libraries` Free libraries: what is in your game, and what needs your key | Drawn | one round, never built |  |
| `game-studio-game-small` In a small window: pointing still works | Drawn | one round, never built |  |
| `game-studio-agent-asks` It failed twice, so it stopped and asks | Drawn | one round, never built |  |
| `game-studio-tool-missing` No Blender on this MacBook: the stage says so | Drawn | one round, never built |  |
| `game-studio-tool-crashed` Blender stopped, the work is kept | Drawn | one round, never built |  |
| `game-studio-too-big` Too big for this Mac | Drawn | one round, never built |  |
| `game-studio-import-failed` The new rock did not get into the game | Drawn | one round, never built |  |
| `game-studio-empty-game` The first minute of a new game | Drawn | one round, never built |  |
| `game-studio-other-platform` The same game, seen from atlas | Drawn | one round, never built |  |

## Hover card (2)

| Page | State | Why | Group, if another |
| --- | --- | --- | --- |
| `symbol-hover-card-scenarios-master-agent` Agent change on a line | Approved | it has a task |  |
| `symbol-hover-card-scenarios-master-errors` Error states | Approved | it has a task |  |

## A plain project (5)

| Page | State | Why | Group, if another |
| --- | --- | --- | --- |
| `plain-board` Board on a plain project | Built | built, by the Lead’s word |  |
| `plain-quick-new` Start a quick task | Built | B is chosen; the product’s New Task is one line where tasks are quick |  |
| `plain-quick` A quick task | Built | built, by the Lead’s word |  |
| `plain-workflow` The workflow of a project | Built | A is chosen; built, by the Lead’s word |  |
| `team-kind-and-branch` The kind and the branch of a factory | To rule | two halves in one page: the kind is being written, the branch waits. Best cut into two pages | a new one, Team |
