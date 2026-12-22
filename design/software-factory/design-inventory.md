# Software Factory: design inventory

**DESIGN DELIVERED · 22 December 2026.** Every row of [design-requirements.md](design-requirements.md) mapped to the screens that answer it, with how each was checked. Nothing here is built: these are designs with sample content.

- **Canvas (private):** <https://claude.ai/artifact/5Zie65rum9CHNFYAyL82yE>, page "Software factory". Live version `1797893956-76b8` (Design list narrows to icons; before that `1797893766-8efb`: list folding, no "working" word; before that `1797893670-d802`: 68 v2 screens, DesignChoose added; before that `1797893517-c99a`: Design tab shows only designs; before that `1797893423-cac5`: design canvas; before that `1797893274-de58`: Done card and Builder dropdown, 28 screens sent; before that `1797893150-c358`: 67 v2 screens; new bars, design book, Resume; 20 of 67 looked at after the bar change, the rest share the same kit; before that `1797891976-9020`: game view edge to edge; all five game screens looked at; before that `1797891679-719a`: board cards reworked; looked at Board and BoardSmall full size and Decisions3, BoardDark, BoardLong, CoinBoard, FirstBoard, BoardEmpty, QuipuLinked, Resources on sheets; before that `1797891268-8d7f`: arrival note moved into the address bar row on eight screens, all eight looked at; before that `1797890101-ba42`: smaller card description on every board; looked at TeamView, BoardSmall full size and Board, BoardLong, CoinBoard on a sheet). Before that `1797889906-86f4` (63 screens: the title bar now uses the existing session control on every screen, plus the access record, the overnight update, the done status in the address bar and the new screen SessionCard; before that `1797889075-f10b`, 22 screens changed after the owner's rule that the Lead decides inside its delegation). After this change all 63 were rebuilt with 0 problems; looked at: TaskGrant, GrantDenied, Morning, SessionCard full size in light, TaskGrant and Morning in dark, and on contact sheets GrantLedger, TaskPassed, TaskTesting, BoardSmall, TaskSmall, Reconnect, TaskUnavailable, TaskTyping, CoinTask, TaskDark, BoardDark, Decision, TaskDone. The other screens changed only in the title bar and were not looked at one by one.
- **Starting screen:** "Start here", the first artboard (top left) of the page the canvas opens on. Direct link, by the canvas's link pattern (not clicked to confirm): <https://claude.ai/artifact/5Zie65rum9CHNFYAyL82yE#artboard-StartHere.dc.html>. From there, "Start with step 1" walks task #42.
- **Sources:** [canvas-source/v2](canvas-source/v2/). `python3 build.py shots` rebuilds every screen, checks it, and renders pictures into `shots/`.
- **Earlier work:** the 31 screens of the earlier rounds are on the canvas page "Earlier rounds", unchanged. A copy from before this round is in [canvas-baseline-2026-12-21](canvas-baseline-2026-12-21/).

## How the screens were checked

| Check | What it covers | Result |
| --- | --- | --- |
| Structure | Tags closed, no button or link inside another, every link has a target that exists, every image has alt text, one heading per screen | 62 of 62 pass |
| Tokens | No colour literals, type sizes only 11, 12, 13, 15 px, no emoji, in screen sources | 62 of 62 pass |
| Viewed as a picture, full size, light | Each designer rendered and read their own screens | 62 of 62 |
| Viewed by the lead | Contact sheets at two-thirds size (56 screens) and full size (Board, TaskTesting, StartHere, BoardEmpty, BoardLong, BoardSmall, TaskSmall) | 62 of 62 |
| Dark theme | BoardDark and TaskDark are screens. Designers also looked at 16 others in dark: TaskScope, TaskInterrupted, TaskGrant, TaskUnavailable, PlanTalk, Handoffs, Rebuild, NewFactory, Decision, LeadOffline, Cli, Resources, Links, Memory, CoinRound, CoinPin | 18 seen; the other 44 not seen in dark |
| 900 × 600 | BoardSmall and TaskSmall are screens, designed for that size | 2 seen. The other 60 are **not** adapted to the small window; several are known to overflow there (TaskHistory, FirstBoard, Activation, the Settings dialogs, CoinRound) |
| Live canvas | Opened after the update: the page, the nine rows and the artboards render | Seen at overview zoom only. Single artboards were not inspected on the live canvas; the local pictures come from the same markup and styles |
| Links between screens | Checked that every target exists | Not clicked through on the live canvas |
| Keyboard paths, focus | Described in [design-interaction-notes.md](design-interaction-notes.md) and hinted on screens | Not testable: these are static pictures |

Faults found by looking and fixed: clipped stripe labels (the stripe is now 58 px with an ellipsis); utility class names that leaked into components (amber text in warning cards, stretched dots, one-line cards); a small-window class that collided with the small-button class; a squeezed evidence card at 900 × 600 (TaskSmall was redrawn).

## Requirement rows

Status: **Seen** = viewed as a picture, light theme, 1440 × 900. Notes say what is thin.

| Requirement row | Screens | Status | Notes |
| --- | --- | --- | --- |
| New factory | Welcome, NewFactory, Activation | Seen | One sentence, three pre-answered questions, assumptions beside them, one review |
| Existing project | Enable | Seen | Discovery progress, source scope, Jira not signed in, dirty worktrees, partial history, cancel and continue in background. "Resume" is a line of text, not a separate state |
| Reconstruction | Rebuild | Seen | Origin of each card, delivered against verified, merge, split, correct attribution, one uncertain match |
| Activation | Activation, FirstBoard | Seen | Files, team, models, limits, backlog and questions together; an edited value; safe retry as one line; first populated board |
| Source refresh | Sources | Seen | GitHub, Jira, Azure DevOps read-only, last refresh, a remote change settled by the Lead with its record, recovery after reconnect |
| Factory host | HostChoice, Closed, Reconnect, Cli, TaskUnavailable, Morning | Seen | Local or server; continuing work; labelled stale copy; pause; reconnect; the same decision in the command line and the IDE. The command line is marked as proposed |
| Lead delegation | Delegation, Activation, Morning, TaskScope, Routing, TeamView, Briefing, PlanTalk | Seen | Goal and limits, automatic child approval (#48) with its reason, an exception (#50), review date, pause. Test proof against merge permission is stated on Delegation and shown on TaskPassed |
| Agent permission request | TaskGrant, GrantDenied, OwnerException, GrantLedger, LeadOffline | Seen | One extra file, scoped grant, automatic resumption, recorded use and expiry; narrowing, denial, revocation; offline Lead; owner escalation; active grants on inspection |
| Quipu project | QuipuLinked | Seen | Read-only inspection, Issue numbers kept, pending Writer receipt, late proof, no automatic move |
| Skills | SkillsView, SkillUpdate | Seen | Personal and project sources, discovery folders, a collision, an update applied to all worktrees, roll back, unsupported provider, the version used on a past run |
| Work | Board, BoardEmpty, BoardLong, BoardDark, BoardSmall, CoinBoard, Decisions3 | Seen | Five columns, empty and busy, ordered backlog, size, priority, owner, checks, elapsed time, returns, capacity and held starts. Dependencies are shown as card text and on Links, not as lines between cards |
| Task workspace | TaskPlanned, TaskBuilding, TaskTesting, Decision, TaskDone, TaskUnavailable | Seen | One screen per column's card; arrival note, active agent, candidate identity, result, editor, branch, evidence, Back, unavailable workspace |
| Shared conversation | TaskBuilding to TaskPassed, Handoffs, Links | Seen | Individual and role mentions, replies, a failing clip and a diff attached, linked work from a message, an edited message with its earlier wording |
| Live agent activity | TaskBuilding, TaskScope, TaskHandoff, ManualEdits | Seen | Select one person, folded tools, ask alongside the work, the step line, drafts kept. Switching from one followed person to another is described in the notes, not drawn as its own screen |
| Handoffs | Handoffs, TaskHandoff, TaskReturn | Seen | Queued, picked up, blocked, answered in place; two recipients; busy worker; changed message; replacement; failed retry; Follow on the latest |
| Lead and briefing | Briefing, PlanTalk, Morning, Board | Seen | Plan conversation, project-wide question, task link, Now / Since / Next / Watch / Needs you, Earlier, evidence, a proposed change with affected tasks |
| Team and specialists | TeamView | Seen | Builders, Testers, Designer, Architect, Reviewer, availability, responsibilities, a specialist the Lead added, with its tools and Undo, an ownership transfer |
| Routing | Routing | Seen | Model and effort on inspection, reason, failed provider, effort before model, one request from a Builder that the Lead approved in part, with Undo |
| Decisions | Decision, Decisions3, TaskScope, CoinRound, Morning | Seen | One at a time, impact, recommendation, evidence, a revised check, Keep / Ask for changes / Stop, three pending, protected actions |
| Linked work | Links, ManualEdits, TaskScope | Seen | Adjustment on the card, independent follow-up, discovered-during child, dependency, duplicate, planning exchange, grouped manual edits, unassigned draft. "Regression of" appears as an empty slot with its meaning |
| Iteration | CoinPin, CoinRound, CoinRestore, CoinReturn | Seen | Pin on the paused game, two comments, a reply at the pin, request-to-result time, Before / After, promote to a check, restore a version |
| Verification | TaskTesting, TaskPassed, TaskInterrupted, MissingRunner, CoinTask | Seen | Tester on the exact candidate while the Builder moves on, independent proof, the failing moment, untested conditions shown as "Not run", last working result. An assisted diagnostic run and staged verification are not drawn |
| Resources | Resources, Board, Routing | Seen | CPU, memory, disk and spend with reserved and peak, a held start, per-task cost for finished cards, an estimate labelled as one, approval before raising a limit |
| Project memory | Memory, TaskHistory | Seen | Search by text with filters for task, person, time and version; the exact exchange with proof; transcript, diff, run and version; partial history; a replaced member |
| Retrospective | Retro | Seen | Where time went, returns, a defect found late, model outcomes, three proposals to approve or decline, one earlier proposal with its later result (sample figures) |
| Archive and recovery | Restore, TaskDone, TaskInterrupted | Seen | Cleanup receipt, bytes freed, protected copies, a missing dependency, recreate the workspace, an interrupted delivery that resumed |
| Project kinds | KindsTwo, CoinBoard, CoinTask | Seen | The same card, result tab, proof and conversation on a web app and a game; a service with request and response proof as a sketch |

## The first interaction: task #42

| Step in the requirements | Screen |
| --- | --- |
| 1. The Lead tags @Builder-1; click the card in Building | TaskBuilding |
| 2. Candidate A, @Tester, one Tester picks up, offer to follow | TaskHandoff |
| 3. Reopen from Work; five of six; open the failed check; ask the Tester | TaskTesting |
| 4. Sent back with evidence; queued, then picked up; @Designer; ownership | TaskReturn |
| 5. A bigger idea; the Lead proposes a linked task; the fix continues | TaskScope |
| (Permission inside the task) | TaskGrant |
| 6. Candidate B passes; integration evidence; Done; cost; history; A against B | TaskPassed, TaskHistory |
| 7. After cleanup: search "footer", the exchange, recreate, retro proposal | Memory, Restore, Retro |
| Coin Run: change the score, seeded failure, correction, further change, restore | CoinTask, CoinReturn, CoinPin, CoinRound, CoinRestore |

## Design acceptance

| Acceptance point | Where | Status |
| --- | --- | --- |
| Shortest path board → workspace → agent → evidence → back, with focus and keyboard | Board, TaskBuilding, TaskTesting; section 1 of the interaction notes | Drawn and described; not interactive |
| Islands Light and Dark, 900 × 600 | BoardDark, TaskDark, BoardSmall, TaskSmall | Two screens each; see the table above for what was not covered |
| Long labels, visible focus, text beside colour, tooltips, accessible names | BoardLong; kit rules | Seen. Focus rings are in the styles but no screen shows a focused control other than the message box |
| New activity while typing; handoff while viewing another agent; reply after navigation | TaskTyping, TaskHandoff, Handoffs | Seen |
| Transcripts available without flooding; no handoff form, no inbox, no approval for ordinary work | Every task screen; GrantLedger is a record, not a queue | Seen |
| Each row marked with its screen and status | This document | Done |
| Canvas protected, live revision compared, recoverable copy, private | Baseline folder; live files matched the baseline before the update; the canvas is owner-only | Done |

## What is not designed

- The other 60 screens at 900 × 600, and 44 screens in the dark theme.
- A focused-control state on screens other than the message box.
- An assisted diagnostic run and staged verification.
- Switching between two followed people as its own picture.
- Dependency lines between cards on the board.
- Chinese labels. BoardLong uses German-length stand-ins as a length test only.

## Details the designers invented

These are sample values that the brief did not fix. They are consistent across screens but nobody approved them: dates (setup on 18 December, task #42 on 22 December, cleanup on 23 December); spend after 10:10 ($22 to $41); models for roles other than the Lead (Builders, Designer and Reviewer on Sonnet 5.6, Testers on Haiku 5.5, Architect on Opus 5.6); extra tasks (#49 a merged duplicate, #54 and #55 publishing decisions); file names and code; skill names; all retrospective totals; the third sample projects "Parcel Desk" (Quipu) and "Postcode Lookup" (service).

## One way for agents (added 2026-12-22, own canvas page)

OneMap (today against one way), OneHome, OneAll (every task live), OneLive, OneOther (the next task, nothing moved), OneResult, OneNeeds, OneOwn, OneNew, OneGame, OneDark, OneSmall. All twelve were rendered and looked at. Source: `canvas-source/v2/s_one.py`. Built on 2026-12-22; see `design-decisions.md` section 4b.
