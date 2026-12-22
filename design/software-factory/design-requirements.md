# Factory design requirements

**DESIGN REQUIRED · 21 December 2026.** Every row below needs a new design or a reviewed revision. A named canvas screen is a starting point. A row may be covered by several states of one screen.

Use the [operating model](operating-model.md) for behaviour and the [implementation plan](implementation-plan.md) for dependencies. The [agent prompt](design-agent-prompt.md) gives the designer the assignment.

## What the user should be able to do

From Work, find what needs attention, enter a card's current worktree in one action, see the result and ask the person doing the work. Follow a handoff from the actual message. Come back tomorrow, find the same exchange and understand what changed, who verified it and which version contains it.

Keep Work, Plan and the result tab stable across project kinds. Keep the stage marker at the right end of that row. Use the existing agent panel, editor, Comments, Follow, tool windows and decision controls. Let the person read a conversation and inspect the thing it describes together. A chat list must never be a required step.

## Design inventory

| Area | Starting point | States and interactions to demonstrate |
| --- | --- | --- |
| New factory | FirstLaunch, Idea, Plan | Welcome entry, one sentence, up to three questions, defaults, first outcome, bounds, costs and one activation review. |
| Existing project | New | Enable from open project, discovery progress, source scope, unavailable account, dirty worktrees, partial histories, cancel and resume. |
| Reconstruction | New | Show where a proposed card came from, distinguish delivered from verified, merge duplicates, split a mixed conversation, correct attribution and resolve one uncertain match. |
| Activation | Plan | Review proposed files, changes, team, models, limits, inferred backlog and open questions together. Show pending edits during review, safe retry and first populated board. |
| Source refresh | New | GitHub, Jira and Azure DevOps read-only links, last refresh, remote change conflicting with local work and recovery after reconnect. |
| Factory host | New | Choose local or server, show continuing work after disconnect, stale state, pause, reconnect and opening the remote worktree. Compare the same decision in CLI and IDE. |
| Lead delegation | Activation and Help | Preview an approved goal and limits. Show automatic child approval, an exception, the recorded reason, grant expiry and revoke. Distinguish test proof and merge permission. |
| Agent permission request | Task thread and Lead briefing | Show one worker requesting an extra file, a scoped grant, automatic resumption, recorded use and expiry. Include narrowing, denial, revocation, offline Lead and owner escalation. Surface active grants on inspection. Keep the owner out of routine approvals. |
| Quipu project | Existing project | Detect linked work, preserve Issue identity, show read-only access, pending Writer receipt and delayed evidence. No automatic migration. |
| Skills | Agent settings and task handoff | Show personal and project sources, repository discovery, collisions, approved updates across worktrees, rollback and unsupported provider. Inspect the version used on a prior run. |
| Work | Work, WebWork | Same five columns, empty board, busy board, ordered backlog, size, priority, owner, checks, elapsed time, returns, dependencies, capacity limits and held starts. |
| Task workspace | WorkCard | Click each column's card. Show workspace arrival, active agent, candidate identity, result, editor, branch, evidence, Back and unavailable workspace. |
| Shared conversation | New | Lead and members tag individuals and roles, reply to an exchange, attach a failing clip or diff, create linked work and inspect history after a message changes. |
| Live agent activity | Existing OpenIDEA Follow | Select one participant, watch tools and transcript, ask alongside ongoing work, switch participant, preserve drafts and return to the shared exchange. |
| Handoffs | Work, Help | Show queued, picked up, blocked and answered in place. Show multiple recipients, a busy worker, stale instructions, replacement, a failed retry and a contextual Follow next action. |
| Lead and briefing | Lead, Back | Plan conversation, project-wide question, task link, Now / Since / Next / Watch / Needs you, Earlier, evidence and a proposed change with affected tasks. |
| Team and specialists | Work | Several Builders and Testers, Designer, Architect, Reviewer, availability, responsibilities, role proposal, required tools and ownership transfer. |
| Routing | New | Current model and effort on inspection, reason for selection, failed provider, effort or model escalation, extra capacity, approve and decline. |
| Decisions | Main, Help | One decision at a time, blocking impact, recommendation, evidence, revised check, Keep / Ask for changes / Stop, three pending decisions and protected actions. |
| Linked work | WorkCard | Adjustment on current card, independently deliverable follow-up, regression, dependency, duplicate, planning exchange, grouped manual edits and unassigned draft. |
| Iteration | Reject, Round, Undo | Pin on paused result, multiple comments, reply at the same location, request-to-result time, Before / After, comparison, promote a check and restore a version. |
| Verification | Testing, FailedBuild | Tester on exact candidate while Builder moves on, independent proof, assisted diagnostic run, untested conditions, failing moment, staged verification and last working result. |
| Resources | Limits | CPU, memory, disk and usage, estimates, reservations, waits, per-task costs, approval before expansion and recorded peaks. |
| Project memory | New | Search by text, task, agent, time or version. Open the precise exchange, transcript, diff and run, including partial history and replaced members. |
| Retrospective | New | Evidence of delays, retries, escaped defects and model outcomes. Approve a linked improvement or decline. Compare its later result. |
| Archive and recovery | Limits, Undo | Cleanup receipt, recoverable bytes, protected dirty or shared copies, unavailable dependencies, restore workspace, interrupted run and resumed delivery. |
| Project kinds | Kinds, Game and Web screens | Same interaction on a game and a web app. Show where a service uses request/response evidence. Preserve domain language inside the result tab. |

## The interaction to prototype first

Use **Table for Two**, task **#42 — Finish mobile checkout**. Keep names, candidate revisions, check counts and times consistent across the sequence. These are illustrative values.

1. The Lead tags @Builder-1 on #42. The Builder picks it up. Click the card in Building to enter its worktree and see its live activity.
2. The Builder attaches candidate A and tags @Tester. Two Testers exist. Only Tester 1 picks it up. The card moves to Testing. Offer to follow without moving the user's cursor.
3. Reopen #42 from Work. Land on candidate A with Tester 1. Five of six checks pass. The footer covers Pay at 375 px. Open the failed check and its screenshot. Ask the Tester why it failed while the run continues.
4. Tester 1 tags @Builder-1 with evidence. Show queued while busy, then picked up. Builder 1 tags @Designer. A narrow layout arrives in the thread. Keep ownership clear.
5. Ask the Builder about redesigning the entire checkout. The Lead explains impact and proposes a linked task. Leave the proposal pending while the original correction proceeds.
6. Candidate B passes six checks. Show independent integration evidence, then Done and actual cost. Open the history from the initial message. Show what changed between candidates.
7. After cleanup, search for “footer”, open the same exchange, inspect its proof and reconstruct the accepted workspace. In a retro, propose adding a 375 px regression check for future changes.

Repeat the essential flow on **Coin Run**. Change the score per coin, send back a seeded failure, accept the correction, request a further adjustment and restore the earlier score. Show how game-specific proof fits the same interaction.

## Design acceptance

- Demonstrate the shortest path from board to workspace to agent to evidence and back. Show where focus lands and how to do it by keyboard.
- Use Islands Light and Dark and a 900 × 600 window. Include long translated labels, visible focus, text alongside colour, tooltips and accessible names. Reuse OpenIDEA spacing and tokens.
- Show what happens when new activity arrives during typing, a handoff occurs while viewing a different agent, and a reply arrives after navigation.
- Keep detailed transcripts available without flooding the shared thread. No duplicate handoff form, parallel inbox or mandatory approval for ordinary work.
- Mark each inventory row with its resulting screen or prototype link and verification status. Identify which states were visually inspected and which were checked only structurally.
- Protect the existing private canvas and any intervening work. Compare the live revision before publishing an edit. Work on a recoverable copy. Keep all outputs private.
