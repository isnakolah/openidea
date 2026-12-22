# Software Factory: design decisions and open approvals

**DESIGN · 22 December 2026.** A record of what the design round of 21–22 December decided, why, and what still needs a maintainer's approval before anything is built. The designs are on the private canvas, page "Software factory". Nothing here is built.

Related: [design-requirements.md](design-requirements.md), [design-inventory.md](design-inventory.md), [design-interaction-notes.md](design-interaction-notes.md), [operating-model.md](operating-model.md).

## 1. Decisions taken in this round

These follow the settled documents. Where a document left room, the choice and its reason are given.

| # | Decision | Why |
| --- | --- | --- |
| 1 | **A task is a place, and the place is its worktree.** Clicking a card performs the IDE's existing checkout switch. | The brief asks for "directly to its workspace". The switch already keeps tabs, terminals, runs and drafts per checkout, so nothing new has to be learned or built to preserve work. |
| 2 | **The title bar keeps today's session control and recent-session buttons, unchanged**; a task is a session (changed 22 December after the owner's comment "can we use what we already have"). The control names the task this window is in; up to three small icon-only state buttons follow, with the existing hover card. | The user already reads those buttons for "what is running and what needs me". The first drawing relabelled them as wide tabs, which was a new pattern nobody asked for. |
| 3 | **An arrival note with Back** under the tab row, and ⌘[ returns to the board or the previous task. | The IDE has no general Back today. Without one, a one-click jump into another checkout is a trap. |
| 4 | **Three places to talk, all in the right tool window:** Lead, Task, and one followed person. | The conversation and the thing it is about stay side by side. A separate chat view would be the "list of chats" the owner does not want. |
| 5 | **A people bar** at the top of the task conversation selects whom to follow. "Everyone" is the shared conversation. | One control answers "who is on this task", "who is working now" and "whom am I talking to". |
| 6 | **A handoff is a message with a mention; its state is one line under the message.** States: Queued, Picked up, Answered, Blocked, Passed on, For information, Not delivered. | No assignment form and no inbox. The line updates in place, so the history of a request is where the request is. |
| 7 | **Mentions are link-blue, weight 600 text**, not chips. | DESIGN.md allows no pills. Today mentions are plain text; colour and weight are the smallest change that makes them findable. |
| 8 | **Tool activity is folded to one line** between messages; "Show Trail" opens it. The factory's own events are thin centred lines. | The shared conversation must stay readable by a person who was not there. |
| 9 | **A permission request is a record under the worker's message.** The owner gets no buttons on a routine grant. | The brief: routine approvals never involve the owner. The record still shows what was asked, granted, used and ended. |
| 10 | **Owner decisions use the existing request dock**, one at a time, with the evidence in the main area. | Reuses a control the user knows. A modal would hide the evidence it asks about. |
| 11 | **The card's top line is: number, size, tags, priority.** Priority appears only when it is High or Low. | Size and priority are different things (settled). Showing "Normal" on every card is noise. |
| 12 | **Cost appears only on cards that are built and tested** (Needs you, Done). | Owner's comment of 21 December. An unknown cost is never shown as zero. |
| 13 | **"Tester" everywhere; "Playtester" only inside the Game tab.** | The board must read the same on every project kind; the kind's own words stay in its own tab. |
| 14 | **The Lead's update has five fixed rows:** Now, Since, Next, Watch, Needs you. "Since" defaults to the last visit. | Fixed rows are scannable in five seconds; the owner learns where to look. |
| 15 | **A local factory asks once on quit** (keep running in the background, or pause). A server factory asks nothing. | Quitting must never silently stop a night's work, and must never nag when nothing would stop. |
| 16 | **A stale client shows a labelled copy and disables actions.** It never starts a local replacement. | Settled in headless-factory.md; the design makes the label impossible to miss. |
| 17 | **Missing proof is shown as "Not run", never as a pass.** | Independent verification is the point of the Testing column. |
| 18 | **The stripe is 58 px and its labels end in an ellipsis when too long.** | Found by rendering the long-label test: "Comments" and translated labels were clipped at 56 px. DESIGN.md gives 58 px for stripes. |
| 19 | **The earlier 31 screens stay on the canvas**, moved to a page called "Earlier rounds". | Nothing is lost and the two rounds can be compared. |
| 20 | **Sample projects:** Table for Two (web app on a Linux server, "atlas") and Coin Run (game on this Mac). Every screen carries "Sample project · design idea, not built" in the status bar. | Two kinds and two hosts cover the two halves of the product. The label keeps ideas from reading as features. |

## 2. Needs a maintainer decision before building

OpenIDEA's own rules require a `needs-decision` for a change to layout, navigation or a default. Each row below is such a change.

| # | Change | Recommendation | If declined |
| --- | --- | --- | --- |
| A | Pinned **Work**, **Plan** and result tabs at the left of the editor tab row, and the **stage marker** at its right end, in factory projects only | Approve. They are the three views every factory project has | Put Work and Plan in a tool window; the board loses its place as home |
| B | New right-stripe tool windows **Lead**, **Task**, **Team** beside Comments | Approve. They are the existing agent panel with a fixed recipient | Keep one "Claude" panel with a recipient picker at its top |
| C | **Card click switches the window without asking**, even when the user's setting "When switching sessions" is "Ask" | Approve for factory projects, because Back exists and nothing is lost by a switch | Honour "Ask"; the first click of every visit costs a confirmation |
| D | A general **Back** across checkouts on ⌘[ | Approve. It extends Navigate Back; it does not replace it | Back only as a button in the arrival note |
| E | **A task's session is titled with its number and name** ("#42 Finish mobile checkout") so the title bar and the board use one name. The buttons themselves are not changed (see decision 2). | Approve | Keep free-form session names; the title bar and the board then use different names for one thing |
| F | **Factory state and resource figures in the status bar**; clicking opens Limits | Approve the factory state. The figures could be on hover only | Figures live only in the Limits view |
| G | **"New Factory Project"** on the Welcome window and **"Enable Factory"** in an open project | Approve. One entry each | Reach both from New Project |
| H | **Follow for any team member**, with the member's name in its wording ("Builder 1 works around it until you give it back.") | Approve. Same control, one more variable | Follow stays limited to one agent; the team cannot be watched |
| I | **Mentions drawn in link blue** in agent messages | Approve | Plain text; requests are harder to spot |
| J | **Settings: a Factory group** (Sources, Delegation, Limits) and **one Skills view** for personal and project skills | Approve the Skills merge; the Factory group can start as one page | Leave Skills as it is and add a second page for project skills |
| K | **Proposed shortcuts** (⌥⌘T for Task, the pinned tabs on ⌘1–3) | Decide with the keymap owner; every action must be in the keymap either way | Actions stay reachable from Search Everywhere only |
| L | **Stripe width 58 px with ellipsis on labels** | Approve; it matches DESIGN.md and fixes a real clip | Shorten the label "Comments" |

## 3. Questions the design answered without asking

None of these blocks the design. Each can be changed cheaply.

- **What the dock offers for a protected action:** "Allow for #50 only", "Ask for changes", "Decline". The existing labels ("Allow Once", "Always Allow") were not reused because "always" must not exist for an action the owner kept.
- **Where delegation, sources and limits are shown:** see each screen. The rule followed: a record to look at goes in a dialog or a settings page; anything that needs an answer goes in the dock.
- **The Lead decides everything inside its delegation** (owner, 22 December: "the lead handles as much decisions as needed"; and a proposal "never counts"). The Lead acts, records what it did and why, and leaves an Undo. Only three things reach the owner: a protected action (payment rules, publishing, secrets), raising a limit the owner set (spend, disk, review date), and a result that only a person can judge (does dragging feel right). An idea that widens scope (#51) becomes a task the Lead plans itself, here for after the release; it never enters the dock and never counts as "needs you".
- **The German labels on BoardLong** are a length test only. The IDE ships English and Chinese.

## 4. Choices the screen designers made while drawing

Eight designers drew the screens from one brief. Where the brief was silent they chose, and reported it. These are worth a look because each one is a small product rule.

| Choice | Where | Alternative |
| --- | --- | --- |
| ~~A proposal from the Lead (#51) sat in the dock and counted as "needs you"~~ **Changed 22 December by the owner:** the Lead makes #51 a task and plans it for after the release; a card with Undo sits under its message | TaskScope, TaskGrant, Links, Cli, Decisions3, Memory | — |
| ~~A request for a stronger model went to the owner~~ **Changed 22 December:** Builder 3 asks the Lead in the task; the Lead approves Opus 5.6 for #43 only, declines it for all of Builder 3's work, and records it with Undo. It reaches the owner only past the $60 | Routing | — |
| ~~The Lead proposed a specialist and waited~~ **Changed 22 December:** the Lead adds the Accessibility specialist itself, with Undo. It reaches the owner only past the $60 or with new tools | TeamView | — |
| **Added 22 December:** the Lead reorders the backlog itself (#52 behind #53) and applies a plan edit the owner asked for in conversation, each with Undo | Briefing, PlanTalk | Show the edit and wait for "Apply" (the earlier drawing) |
| **Left with the owner:** the three retrospective proposals (Approve / Decline). The owner asks for the retrospective, and its proposals change how the team works from then on | Retro | Let the Lead adopt them and report. Open: say if you want that |
| A request to raise a limit takes a place in Needs you | Resources | Show it only in the Limits view |
| After the review date nothing new starts until the delegation is renewed | Delegation | Keep going and remind |
| Any one answer lifts the hold when three decisions wait | Decisions3 | — |
| A result review is shown before an older protected-action decision | Decisions3 | Oldest first |
| A task that needs the owner's permission (#50) has no worktree until allowed | Decision | — |
| Planned, Done and unreachable tasks stay on the current branch, with no worktree tag | TaskPlanned, TaskDone, TaskUnavailable | — |
| A Planned card offers "Hold this task" and asking the Lead; nothing else | TaskPlanned | — |
| The Designer answers a question without joining the task: not in the people bar | TaskReturn, TaskTesting | Add anyone who was mentioned |
| Colliding skills go to no agent until the owner chooses one | SkillsView | First found wins |
| The retrospective lives inside Plan, behind a Plan / Retrospective switch | Retro, PlanTalk | A tab of its own |
| Linux enforces CPU and memory; disk and spend are counted by the factory | Resources, HostChoice | — |
| On a Quipu project, a merged card stays in Testing until the Writer's receipt arrives | QuipuLinked | — |
| In the Comments window, the status chip keeps today's wording "Claude replied" although a Builder replied | CoinPin | Name the member. This needs the same decision as row H above |
| Restoring a version also undoes everything else that round changed, and the Lead says so | CoinRestore | — |
| Setting up gives the first goal its own allowed areas ("the pages named in the first cards"); a later goal narrows them | Activation, Delegation | — |

### Changed after the owner's comments on the canvas, 22 December (version `1797889906-86f4`)

| Comment | What changed | Left open |
|---|---|---|
| TaskGrant: "better design for the access requested, ended and granted, and colors and all" | One **Extra access** record under the asking message instead of three grey cards: header in the colour of the state (asked amber, open green, ended neutral, declined and revoked red), scope line, timeline of Asked, Granted, Ended with reasons, footer with what it was used for. Later messages get one slim coloured line. Same record on GrantDenied (a one-line form for the older record), same colours in GrantLedger. Kit: `access`, `access_line`, `access_tag`. | Taste call; thread left open. |
| TaskPassed: the green banner "is taking up vertical space" | Banner removed; "Done · Version 7 on main" and Back to Work sit at the end of the address bar row (`browser_bar(tail=…)`). | The one-line blue arrival note on other task screens was kept; offered to fold it in too. |
| TaskPassed title bar: "can we use what we already have for multiple agents" | Labelled tabs replaced on every screen by the existing session control and up to three icon-only recent-session buttons. New screen **SessionCard** shows the existing hover card with a question answered in place. | Swarm also exists and was not brought in; asked whether that was meant. |
| TeamView board card: "this can be way smaller font so that we fit a bit more" (version `1797890101-ba42`) | Card description is 11 px on 15 px lines (was 12 on 17) and cards are slightly tighter, on every board. 11 px is the smallest size in the IDE's scale. | Offered a one-line description with the rest on hover; thread left open. |
| Handoffs: the arrival note "can be in the same line as the browser link bar" (version `1797891268-8d7f`) | On every screen with an address bar or game bar (Handoffs, TaskTesting, TaskDark, TaskReturn, TaskInterrupted, CoinTask, CoinReturn, TaskPassed) the banner is replaced by a short label at the end of that row, full sentence as tooltip, then Back to Work. Kit: `where(text, full, kind)`, `browser_bar(tail=)`, `game_bar(tail=)`. | Editor screens have no address bar and keep the one-line note; offered to move it to the title bar's worktree tag. |
| Decisions3 board card: "rework this cards, make them look better" (version `1797891679-719a`) | On every board: columns are full-height lanes (`--el`), cards are white with a hairline; checks are a full-width segmented bar; a footer under a hairline holds people, time and cost; the left edge is red for a failed check, amber for sent back, accent for a card that waits for the owner; the number is quieter. Set in `kit.py` (`.bc`, `.kc`, `kcard`). | Taste call; thread left open. |
| CoinTask game view: "what are the black bars around it, we can go edge to edge" (version `1797891976-9020`) | The dark frame (16 px padding, rounded corners) is removed on CoinTask, CoinReturn, CoinPin, CoinRestore; on CoinRound the two games sit edge to edge with a thin divider and the Before and After labels sit on the pictures. | Open for the build: a real game has a fixed aspect ratio, so bars return unless the game scales to fill or is cropped (engine stretch setting). |
| CoinTask chat: "rework this chat window" (`1797892388-c7f5`) | People named in the row with who is working; Lead blue, Testers green, specialists outlined; owner's messages on the right; mentions as chips; receipts coloured by result; folded work as a grey row; recipient chip in the message box. | Offered, not done: goal and checks pinned at the top; several receipts folded into one line. |
| CoinPin limits text: "it can look better" (`1797893150-c358`) | One status item: four small bars (CPU, memory, disk, spend) and the spend; amber from 80 %, red at the limit; details in the Limits popup. | |
| Session message: use the "OpenIDEA top and bottom bars" designs (artifact `72aa32bf-7ca1-4f5f-9069-551b727f9b1a`, read only) (`1797893150-c358`) | Every window: Checkout, Run and Session capsules; eight marks; bottom bar with path, news, factory, limits, file; the two discs (who leads) at the left of the step line; compact sizes in the small window. | The factory's stage marker and Hold button stay as they were. |
| Session message: a design book, kept and built on (`1797893150-c358`) | New Design tab in every window; DesignStart (built from existing assets), DesignBook, DesignChange (Proposed, Approved, Being built, Checked, In use). Kept by the Designer in `.openidea/design/`. | |
| Session message: "workflows should be durable, if it goes down, it can always resume" (`1797893150-c358`) | New screen Resume. Rule: every step is saved before it starts and when it ends; after a crash the factory restarts itself and each task goes on from its last saved step; at most one step is redone; anything with an outside effect is looked up before it is repeated; unclear means Needs you; three failed restarts hold the task. | Requirement for the build plan. |
| TaskPassed Done card: "better design please" (`1797893274-de58`) | Green header, three figures, a bar showing where the time went, two actions. Same card on #41. | |
| TaskHandoff people row: "for other builders, we can have dropdown in the builder" (`1797893274-de58`) | Builders and Testers have an arrow listing who is on this task, who is on other tasks, "Ask one of them here" and "Ask the Lead for another Builder". "Everyone" is now "All". | Assumed: asking someone from another task does not move them; the Lead moves people. |
| DesignChange: "view the design comment and all here, and all agents doing design maintain it here, the way we have figma or claude design" (`1797893423-cac5`) | The screen is now the design canvas: frames, parts, numbered comment pins, threads in the Comments panel, named agent cursors, one agent per frame. Design tab = Book, Canvas, History. The life of a design moved to DesignBook. | Open: whether the owner also draws and moves things by hand (asked in the thread). |
| DesignStart: "here we focus on design, not any other thing, just the designs" (`1797893517-c99a`) | The Design tab shows only designs. DesignStart is a canvas of the colours, type, components, screens and assets found; questions are pins on the design. DesignBook uses real pictures; process steps, checks and notes removed. No stage marker in the Design tab. | Removed from the screens but still the rule: a design is Proposed, Approved, Being built, Checked, In use; the first book is read from the project's own files and changes none; an empty project starts with an empty canvas. |
| DesignChange: "when we are choosing between A and B, we have a way to actually choose" (`1797893670-d802`) | New screen DesignChoose: A and B side by side with the same content, a Choose button on each, the Designer's pick marked, mix them in words, draw another. Pages waiting for a choice show "A or B" in the page list. | Proposed: the option not chosen is kept; with no answer in time the Lead takes the Designer's pick and leaves an Undo (asked in the thread). |
| DesignBook side list: "we should be able to collapse these" (`1797893723-d7f1`) | First answer (folding groups, hiding the list) was not what was meant. Now (`1797893956-76b8`): a button narrows the whole list to a strip of icons, 196 to 44 px, and the designs take the width. All four Design screens. | Pages and frames show their first letter, since they share one icon; a blue dot marks a frame being drawn. |
| CoinTask people row: "the 'working' things is not necessary" (`1797893766-8efb`) | No state word in the people row: the blue dot means working, a dimmed name means away; the word is in the tooltip. | |
| DesignChoose: "we can use an open source thing ... if we benefit from it, otherwise we can just build it" (no design change) | Now a rule in implementation-plan.md. React Flow proposed for the design canvas, after a trial. | Comments, choosing, versions and the design book are ours to build. |
| Morning: "better ui please" | "While you were away": four figures, the night as a line with a dot per event, six timed events with costs, spend bar, Now and Next. | Taste call; thread left open. |

## 4b. One way for agents (built 2026-12-22; first drawn as a proposal, 2026-12-22, version `1797935144-e9a1`)

Owner, looking at the canvas: "I want to have one way for agents, we have so many tabs its confusing, please lets fix it, designs on how it will be". Then, on the first version: "remember we can have mutliple tasks going on simulationly on different worktrees, managed by same lead" and "switching to see what is going on should be not be redrawing or opening other windows, all is here".

Counted in the code: 18 kinds of editor tab and 6 right-hand windows show agents or their work; one task has six views, each its own tab.

Proposed model, on the canvas page "One way for agents" (12 screens, `s_one.py`): **pick on the right, see it in the middle.**

- **One window, "Agents"**: a list (what needs the owner first, then the one Lead with its tasks under it, the owner's own chats, finished ones folded) and, under it, the conversation of the picked row. Replaces Agents, Lead, Task, Team, Design comments, Game comments.
- **One tab** in the main area that changes with what is picked. Nothing picked, or the Lead: Work, with Board, All Live, Plan, Design, Browser as views. A task: Live, Result, Changes, History as views. Proof, links, candidate, compare, step and the Game tab fold into those four.
- **All Live** shows every task at work at the same time, one tile each: the code being written, the app being tested, the figures being measured, or the question for the owner. Each names its worktree.
- **Looking never moves anything.** Picking a task changes only the middle and the conversation. The window, the branch in the title bar, the run control, the owner's files and the list stay, with the same sizes. The agents' tab and the session control have one fixed width for that reason, and the step line is the last row of the tab instead of an island of its own.
- **Edit There** is the one way into a task's worktree to work in it by hand. It switches as today; the existing worktree switching is kept for that.
- **One voice (owner, 22 December, canvas version `1797936978-8d1e`, screen OneVoice).** Verbatim: "I don't want to know it is a tester or builder did I don't know what, I want one voice the lead speaking to me or asking me questions, and speaking like a human with the blocker or thing"; "we use the ui in our factory agent chats, just make it better with what we have". So: only the Lead writes to the owner, as "I", in plain words (what happened, what it does now, what it needs). No people row, no @ mentions, no receipts, no initials in rows, tiles or the step line, no candidate letters or check numbers in the talk. It is OpenIDEA's own agent chat (reply without a frame, own messages in a bubble, the question form joined to the message box, a working row that says what is being done). What the team writes to each other stays in History, folded. This replaces the people row and the shared task conversation on the earlier Task* screens.
- **The list folds** to the picked row and what needs the owner (OneOwn, OneSmall). **The title bar's session control** is hidden while Agents is open and holds the same list when it is closed (OneWide).
- **How it is built:** a *place* in the editor core (one tab many kinds share) fed by `AgentSource`s (`src/workbench/contributions/{place,agents}.ts`). The owner asked for the code on 22 December, with builds held back until it is written.
- **Starting anything** is the message box with a choice of who gets it: the Lead, or Claude on its own (in the owner's files, or in a worktree). Replaces New Agent Task. (Changed 22 December: no single person on a task can be written to; only the Lead speaks to the owner.)
- **Automations, usage, limits, skills, factory settings** open from the More button of Agents, in the same one tab.
- Kept as they are: the title bar's session control, the step line, the status bar.

If accepted it changes the settled model in `BRIEF.md` section 2 (three places to talk) and the older screens would be redrawn to it. Not decided by the owner yet; nothing of it is built. For the build: each task needs a read-only view of its files, diff and running app from its own worktree without that worktree becoming the window's place, and the last few views stay mounted so that going back is instant. Today `task/open.ts` switches the place instead. Not drawn: the More menu's pages, Swarm inside the list, the list with 30 or more tasks, comments pinned on a design in the one conversation.

### Decided by the owner after the proposal, 22 December, and built

- **One voice.** Only the Lead speaks to the owner or asks, in the first person and in everyday words, blocker first. No Builder, Tester or Designer names anywhere in the conversation, the board or the task page. The Team page (from More) still names members, and Settings name roles.
- **The chat of the IDE is used** for the factory's conversations; there is no second message design.
- **The task page was remade**: how far it is, how it stands in a sentence, the thing itself, what will work when it is done, a few facts; then Live, Play (games), Changes, History. "Back" is `‹ Board` in the same row.
- **Where work lands by pull request** the way has a step "In review", the ticket is a fact, and the pull request stands beside the facts. "Which ticket is it for?" is answered with one press when the record names it, else by writing the key.

## 5. What is still open in the product, outside this round

Unchanged from the planning documents: the Quipu engine does not exist in this form yet; the command line shown on Cli is proposed; hard limits exist only on Linux; the Game tab runs on macOS only. The screens say so where they touch these.

## 6. How a goal ends, and how a project starts (2026-12-22 evening)

- **Proof belongs to the product.** The Builder commits the tests, another agent confirms them and uses the product (the owner's choice over "a Tester writes them" and "no tests").
- **A defect against a line of the goal blocks closing**; the person can leave it as it is. Extras never block (the owner's choice).
- **One folder for a new project.** The drawings made it at acceptance. That needed a second, hidden folder and two window switches, and it failed in use. An empty folder is made at once instead.

