# How the software factory works

**Agreed product behaviour · 21 December 2026 · Design required.** This describes the intended experience. See the [implementation plan](implementation-plan.md) for engineering phases and the [design brief](design-requirements.md) for missing screens.

The project owner sets the direction, talks to the team, tries the result and makes decisions. The Lead owns planning and coordinates changes. Each team member owns an assignment and can ask a colleague for help directly in the task.

## Where work runs

Choose a local or [server-hosted factory](headless-factory.md). In the proposed [Quipu architecture](quipu-factory.md), the CLI and IDE connect to the same tasks, threads and workers. Closing the IDE leaves server work running. Reconnect to the task's actual host and workspace. A disconnected client shows the last known state and when it was read.

## Starting a factory

Choose **New Factory Project** on Welcome or **Enable Factory** in an open project. Factory mode is opt-in per project.

**New project.** Start with one sentence. The Lead asks up to three focused questions, explains any defaults chosen for skipped answers and drafts one page. Include the outcome, first working result, in/later/out, the riskiest assumption to test, milestones, checks, decisions reserved for the person, resource limits and team. Prepare the project template and its first cards.

**Existing project.** The Lead organises a read-only investigation. Inspect project files, tests, Git history, branches, linked worktrees, dirty changes, OpenIDEA comments and available project conversations. Include connected GitHub issues and pull requests, Jira tickets and Azure DevOps pull requests and linked work items within the selected project. Reconstruct decisions, active assignments, unfinished requests, outcomes and dependencies. Link exact sources, including the relevant part of a conversation spanning several tasks.

Show **one activation review** with the proposed plan, board, files, permissions, team, models, limits and unresolved matches. Show unavailable sources and let the person correct one match without restarting. A discussion is evidence of an idea. A merged change is evidence of delivery. Only recorded checks support a verification claim. Clearly label imported outcomes with unknown verification. Keep speculative work in the review until accepted.

The team prepares the setup in a preview. Use local discovery first and require existing authorised allowance for any model-assisted preparation. Approval activates the project and authorises the plan within its limits. The IDE writes the files and links existing work without overwriting local changes. No implementation starts before approval. Refresh connected sources read-only while active, keep source links and surface disagreements to the Lead. Repeating setup or refresh must preserve corrections and avoid duplicates.

## The board is home

**Planned → Building → Testing → Needs you → Done.** Routine work can go directly from successful Testing through integration to Done. Use blocked and set-aside markers with reasons. The Lead orders Planned, marks the next eligible card and explains what holds a free slot. The team moves work through recorded actions. Dependencies and ownership determine eligibility.

| Click a card in | Open |
| --- | --- |
| Planned | Brief, dependencies, designs, checks and planning exchanges. Defer workspace creation until assignment. |
| Building | Current Builder's worktree, editor, live conversation and activity. |
| Testing | Exact candidate under test, active Tester and current result. Link to the Builder's workspace separately. |
| Needs you | The pending question with its recommendation, proof, affected work and relevant revision. |
| Done | Accepted version, outcome and history. Offer to recreate a cleaned workspace on demand. |

Reuse normal checkout switching. Back returns to the previous task or board position with focus, draft and unsaved edits preserved. A handoff updates the card and offers Follow next. It never moves the user away from an edit. An unavailable workspace opens its recorded context with recovery options. Only an identified, writable assignment can receive edits.

Show priority separately from size (Small green, Medium amber, Large red, always with text). Include owner, check marks, active run progress, time in stage, blockers and returns. Show actual cost on the board once built and tested. Detailed usage lives on the opened task and in Limits. Never turn unknown cost into zero.

## Three places to talk

1. **Plan** holds one ongoing conversation with the Lead, who also performs the PM function. Explore options without stopping the team. Link the exact exchange to each resulting task or decision. The Lead can explain dependencies, tradeoffs, cost, architecture and progress across tasks.
2. **Task** holds one shared conversation across rounds, roles, replacements and worktrees. Requirements, user questions, mentions, handoffs, decisions and evidence are part of this record.
3. **Follow** shows one selected agent's live, available transcript, tools, edits and results alongside the work. Switch via the task's participants. The composer names its recipient and task. A direct question and its reply are anchored in the shared conversation and accessible from that agent's activity. Keep low-level streams collapsed there.

Ask anyone a question while work continues. A user request to change the work reaches the Lead with the original wording and context. The Lead handles reversible changes inside the agreement, proposes scope changes and asks for reserved decisions. A speculative question never changes a brief. Show where each request went.

## A handoff is a message on the task

The Lead and members use the same thread. Tag the person who should act. The IDE attaches the current round, revision, relevant checks and evidence automatically. The recipient picks up the work there. Acknowledgement and progress can update the original message in place.

> **Lead** — @Builder-1 Please implement the approved mobile checkout on this card. The narrow design is attached.
>
> **Builder 1** — @Tester-1 The candidate is ready. Check payment recovery and the narrow layout.
>
> **Tester 1** — Picked up. Five of six passed. @Builder-1 The footer hides Pay at 375 px. Here is the failing run.
>
> **Builder 1** — @Designer Can you confirm the intended spacing?
>
> **Designer** — The action stays below the order summary. Here is the annotated view.
>
> **Builder 1** — @Tester-1 Fixed in the next candidate. Please replay the failing check.
>
> **Tester 1** — Six of six passed on this revision. Recording and measurements attached.

An individual tag targets that member. A role tag such as @Tester picks one eligible member. For multiple recipients, make the requested contribution clear for each. A group update is informational. Imported text, quoted mentions and historical replays never dispatch work.

Show queued, picked up, blocked or answered on the exchange. Busy agents pick up at a safe boundary. A replacement inherits outstanding requests with their original authors and context. Revalidate stale instructions before acting. Retry delivery without duplicating work. A request for help leaves the current owner responsible unless an explicit transfer succeeds. Team activity, notifications and summaries point back to the same message.

## Who owns what

| Role | Responsibility and handoff |
| --- | --- |
| Lead | Owns plan, backlog, assignment, prioritisation and decisions within the approved plan. Explains options and routes changes. Delegates implementation. |
| Builder | Owns implementation, self-checks, changes and a reproducible candidate. Requests independent verification. |
| Tester | Independently exercises that candidate, records what passed, failed or went unchecked and returns defects with evidence. |
| Designer | Supplies interaction and visual decisions within scope, annotated designs and visual review. |
| Architect | Owns technical tradeoffs, interfaces, dependency analysis and migration proposals. |
| Reviewer | Independently identifies risks, findings and corrections and links them to the affected work. |

Start with Lead, Builder and Tester. Assign multiple workers when justified and approved. Reuse specialist definitions covering responsibility, permitted tools, expected outputs, model preferences and completion criteria. The Lead can propose a new reusable role for approval. A role grants only its declared capabilities. A contributor cannot verify their own implementation by changing hats.

Routine requests and returns go directly between teammates. Escalate ambiguity, conflicting assignments and repeated failures to the Lead. After two failed attempts at the same problem, stop repeating the approach. The Lead can replace the worker once within approved capacity. If still stuck, pause that task and ask one question with attempts, evidence, alternatives and a recommendation. Other eligible work continues.

### Delegating new work

The owner can authorise the Lead to approve new child tasks under a named goal within agreed areas, constraints, time and total budget. Record approval on the task and start eligible work without another owner prompt. Escalate changes to scope, acceptance checks, spend, permissions and protected areas. A Lead cannot certify their own team's output in place of independent proof. See the [permission matrix](research/9-quipu-integration.md).

The Lead can attach an approved [project or personal skill](skills-management.md) to a request. The recipient gets the current approved version regardless of branch. Each run keeps the version it used. Repository skills follow the same rule. A skill supplies guidance and cannot enlarge the recipient's permissions.

A worker who needs extra access asks the Lead on the task. The Lead monitors progress and grants, narrows or declines requests inside the owner's delegation. The host enforces each grant and records its use and expiry. Leave routine decisions with the team. See the [full request flow and worked example](factory-autonomy.md).

## Capture work without paperwork

| Event | Record the IDE creates |
| --- | --- |
| Adjustment to the same active outcome | A task comment, with a new round when the requested result changes. |
| Failed check | A return on the same task with the failing run and affected candidate. |
| Independently deliverable work or unrelated discovery | A new linked task pointing to the originating exchange. |
| Change to a delivered feature | A follow-up linked to the accepted version. Mark regressions explicitly. |
| Duplicate request | A comment on the existing task with the source link. |
| Scope, architecture or acceptance change | A proposal and decision linked to every affected task, with the earlier agreement retained. |
| Manual editor or terminal edits | One grouped activity on the task owning that workspace. Unassigned edits become a draft task, with a way to correct attribution. |
| Retrospective action | A proposed check, rule or linked cleanup task with the evidence that motivated it. |

Use parent/child, blocks/depends on, related, duplicate, discovered during and regression of links. Link both directions. A change is traceable from the original request through its assignment, diff, checks and accepted version. Users can correct a link without losing its history.

## Decisions, proof and iteration

The Lead can decide reversible details within the approved plan. Ask the person for taste and feel, scope and requirement changes, new roles, higher cost or extra capacity, and unresolved failures. Spending commitments, publishing, signing, permanent deletion and external messages stay with the person. Enforce these at the tools. Distinguish use of an approved allowance from making a new spending commitment.

The goal is 3 to 7 lines in the person's words. A defect a user would see against a line keeps the goal open until it is fixed or the person waives it; extras never block and are only listed. The engine has the whole product tried once every line is built, then gives the person a copy to try; the person's word closes the goal (owner's decision, 2026-12-22).

Route a failure by its cause. Only a fault of the product goes back to the Builder and counts as an attempt. A weak proof goes back without counting. A fault of the computer is tried again by a Tester without waking the Lead.

Show one decision at a time in order of work blocked. Keep, request changes or stop. At three pending decisions finish active work and suspend new starts. Preserve pause, take-over and hand-back controls independently of conversation and Follow.

Lock checks on approval. A task has 2 to 4, each something a user can see or do. The Builder commits a test for each in the product's own suite. An independent Tester confirms that each test would fail if its check did not hold, runs the suite, then uses the product as a person would; only that Tester can pass checks, using host-recorded evidence (owner's decision, 2026-12-22). Attach checks to the exact candidate, test conditions and requirement revision. A changed requirement needs approval and fresh proof. Verify the integrated result before advancing the product. Each landing creates one recoverable version. Restore an earlier version with a new history entry and explain dependencies and irreversible effects first.

Every round keeps the request, changes, checks, evidence, elapsed time and cost. Use existing Comments on files and documents, and pins with a still, version, location and moment on running results. Reply at the original spot. Offer Before / After, side by side and promotion to a future check. Close addressed threads on acceptance. For a small change replay affected checks with an independent Tester, expanding to the full suite if impact is unclear. Measure request-to-usable-result time every round.

## Models and limits

Route on the factory host using configured providers. Prefer Fable for the Lead where available. Select workers by role, tools, complexity, context, limits and observed results. Keep a successful session. Classify environment failures separately. Consider effort changes before switching models. Ask the Lead for exceptions to an assignment. Ask the owner before exceeding the approved cost, scope or capacity. Explain the reason, expected benefit, incremental use and alternatives. See [routing research](research/7-team-coordination-and-routing.md).

Reserve CPU, memory, disk, worker slots and expected usage before dispatch. Show enforcement versus estimates, uncertainty, waits and reclamation. The approved ceiling bounds concurrency. Keep resources for interaction, including asking the Lead about paused work. Record usage throughout and stop new starts when availability is uncertain.

## Remember, learn and reclaim

The Lead's rolling update shows **Now, Since, Next, Watch, Needs you**. Default Since to the last visit, offer the last hour and Earlier. Link counts to recorded events, distinguish estimates and explain decisions made while the user was away. The overnight recap uses the same record.

Retain available transcripts, direct questions, handoffs, tools, diffs, decisions, revisions, tests, evidence, costs and outcomes locally. Search by task, person, version, time or text. Mark unavailable history and redact secrets. Give workers relevant summaries and links to the full record.

At milestones or on demand, review what went well, where time and money went, what caused rework, which defects escaped and how model choices performed. Propose a few evidence-backed actions for approval. Track their effect at the next review.

Archive and verify the history and recovery references before reclaiming clean, unshared factory worktrees and rebuildable caches. Protect unsaved, active, dirty, unique and shared work. Record what was freed, retained and why. One click recreates a workspace from its version. Report missing dependencies honestly and keep the recorded evidence available.

## Software kinds and current evidence

Every kind supplies a running surface, drive tools, proof, comment targets and vocabulary. Document how it builds, inspects, runs, verifies and releases. Domain words stay inside that kind. The Game adapter uses Godot, the web adapter uses Browser, and service checks use HTTP flows.

Game stages remain Idea → Plan → Prototype → First level → Production → Playtest → Polish → Release → Live. Gate production on the first finished level. Every stage ends with keep, change or stop. Put the stage marker at the right end of the factory tab row. The game Tester needs player input and engine diagnostics, time control, snapshots, replay, measurements and clips. Separate assisted diagnostics from a player completing a level unaided. Only the person judges fun.

The [original code studies](codebase/1-game-tab-today.md) describe a Mac Game tab proof with explicit Run and a blank interval during restart. Automatic rebuild, seamless swaps and full engine control remain planned. The [agent study](codebase/2-agents-sessions-costs.md) and [comments study](codebase/3-comments-layout-storage.md) describe foundations for the factory. See [README](README.md) for the design history and research.

The earlier studies inform [work limits and stopping a failing station](research/1-physical-factories.md), [flow and verification](research/2-software-factories.md), [the first playable and production gate](research/3-game-studios.md), [delegation and independent testing](research/4-directing-claude.md) and [oversight after time away](research/5-oversight-interfaces.md).
