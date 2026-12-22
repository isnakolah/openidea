# Software Factory: interaction and recovery notes

**DESIGN · 22 December 2026.** These notes say how the screens on the canvas behave between the pictures: where focus goes, what the keyboard does, and what happens when something is slow, lost or interrupted. They describe a design. Nothing here is built.

Screens are named as on the canvas page "Software factory". Sources are in [canvas-source/v2](canvas-source/v2/). The requirement rows are in [design-requirements.md](design-requirements.md); the mapping to screens is in [design-inventory.md](design-inventory.md).

## 1. The shortest path

Board → workspace → agent → evidence → back, with the keyboard:

| Step | Pointer | Keyboard | Where focus lands |
| --- | --- | --- | --- |
| Open the board | Work tab | ⌘1 (first pinned tab) | The card that was selected last, or the first card in Needs you |
| Move between cards | Click | Arrow keys; ⌥←/→ jumps a column | The card (2 px accent outline) |
| Enter a card | Click the card | Return | The task's main area: the editor or the result, wherever it was left in that worktree |
| Read the conversation | Click in the panel | ⌥⌘T (Task) | The newest message; the message box is one Tab away |
| Follow someone | Click them in the people bar | ⌃⌥F, then ←/→ to change person | Stays where it was. Follow never takes focus |
| Open proof | Click the attachment | Return on the attachment | The result tab, at the failing moment |
| Ask on the side | Type and send | ⌘L focuses the message box, Return sends | The message box keeps focus after sending |
| Go back | "Back to Work" or the Work tab | ⌘[ | The board, same scroll, same selected card |

A card click is one action. There is no intermediate sheet, no "open in" choice and no chat list.

⌃⌥F (Follow) and ⌘[ (Navigate Back) exist today. The other shortcuts in this table are proposals for the keymap owner.

## 2. A task is a place

Clicking a card reuses the checkout switch the IDE already has for agent sessions.

- **What changes:** the project widget shows the "worktree" tag, the branch widget shows the task's branch, and the task's place in the title bar is selected. The main area shows what that worktree last showed.
- **What is kept on both sides:** open tabs, unsaved edits, terminals, runs, the browser, scroll positions, the selection on the board, and any draft in a message box. Each worktree keeps its own.
- **What each column opens:**
  - Planned → the brief. No worktree exists yet, so the window stays on the current branch.
  - Building → the Builder's worktree with the editor and the live conversation.
  - Testing → the exact candidate under test, read-only for the candidate, with a link to the Builder's worktree.
  - Needs you → the question, with its evidence in the main area and the decision in the request dock.
  - Done → the accepted version and its history. If the worktree was reclaimed, one button recreates it.
- **Arrival note.** One line under the tab row says where the user is and offers Back. It goes away when the user starts working there.
- **Slow switch.** The status bar says "Switching to {target}…" (existing wording). The board stays interactive until the switch completes; a second click on another card replaces the first.
- **Unavailable workspace** (TaskUnavailable). The window does not switch into a broken place. It shows the last copy this client received, labelled with its time, keeps the conversation readable, disables sending with the reason, and offers Reconnect and Back. It never offers a local copy.

## 3. Three places to talk

All three live in the right tool window, so the conversation and the thing it is about are always side by side.

| Place | Opens from | Who hears a message | What the message box says |
| --- | --- | --- | --- |
| Lead | Right stripe "Lead"; shown by default on Work and Plan | The Lead | To **Lead** |
| Task | Right stripe "Task"; shown by default inside a task | Everyone on the task reads it. Only people named with @ are asked to act | To **Everyone on #42** |
| Follow | A person in the task's people bar | That person | To **Builder 1** on #42 |

- Drafts are kept per place and per task. Switching person, task or tab never discards one.
- A question to one person that is beyond the task (TaskScope) is passed on to the Lead. The delivery line says "Passed on" and why.
- Asking never pauses work. An answer given during a run is marked "Answered on the side" (the existing `/btw` behaviour).

## 4. How a request travels

A handoff is a message with a mention. The delivery line under the message is the whole interface: there is no assignment form and no inbox.

| State | Meaning | What the owner can do |
| --- | --- | --- |
| Queued | The receiver is in the middle of a step. It will pick this up at the next safe point | Nothing needed. Hover shows what they are finishing |
| Picked up | The receiver has started on it | Follow them |
| Answered | A reply exists; the line links to it | Open the reply |
| Blocked | The receiver cannot act; the reason is on the line | Open the reason. The Lead is already told |
| Passed on | Sent to someone better placed (usually the Lead) | — |
| For information | A mention that asks for nothing | — |
| Not delivered | Delivery failed; retried; then the Lead reassigns | — |

Rules shown on Handoffs:

- `@Builder-1` reaches one person. `@Tester` reaches one eligible person; the line says who took it and why the others did not.
- A message to two people shows two delivery lines.
- A busy worker finishes the current step first. The request is never dropped and never interrupts a write.
- If a message is edited after it was picked up, the receiver is told and the earlier wording stays in history.
- A replacement inherits open requests. It does not inherit access grants.
- A mention inside quoted or imported text asks nobody.
- A handoff never moves the user. If the user is elsewhere it offers "Follow {person}" once (TaskHandoff) and then stays in the conversation.

## 5. Permission inside the task

- A worker that needs more than its standing access asks the Lead in the task conversation (TaskGrant). The request is a small record under the message: what, why, until when.
- The Lead approves, narrows, declines with an alternative, revokes, or sends it to the owner (GrantDenied, OwnerException).
- The waiting operation resumes by itself when the grant arrives. The record then shows what was used and when the grant ended.
- The owner has no buttons on a routine grant. They can read it, and they can revoke an active grant from the ledger (GrantLedger).
- The Lead cannot approve its own request, cannot pass a check, and cannot allow anything outside the delegation (Delegation).
- If the Lead does not answer (LeadOffline), requests wait in order. Nothing is approved in its place. Work that needs no decision continues. The owner is told once and can restart the Lead.

## 6. Decisions

- **The Lead decides everything inside its delegation** (owner, 22 December: "the lead handles as much decisions as needed"; and a proposal "never counts"). The Lead acts, records what it did and why, and leaves an Undo. Only three things reach the owner: a protected action (payment rules, publishing, secrets), raising a limit the owner set (spend, disk, review date), and a result that only a person can judge (does dragging feel right).
- What the Lead decides appears as a record under its message (what, why, what would have sent it to the owner) with Undo. It is never a question, and it never counts towards the three (TaskScope, Routing, TeamView, Briefing, PlanTalk).
- One at a time, in the existing request dock above the message box. Return takes the main action; Esc declines; 1–9 pick an option.
- The evidence is in the main area, never in a modal.
- Standing choices on a result: Keep, Ask for changes, Stop. On a protected action: allow for this task only, ask for changes, decline.
- At three waiting decisions no new work starts. Work in progress continues (Decisions3).
- A decision carries a revision. Answering an old revision, from the IDE or the command line, is refused with a plain message and shows the current one (Cli).

## 7. Things that happen while the user is busy

| Situation | Behaviour | Screen |
| --- | --- | --- |
| New messages arrive while typing | The thread does not scroll and the draft is untouched. A "2 new messages" button appears above the message box; Esc, then ↓ reaches it | TaskTyping |
| A handoff happens while the user edits a file | A quiet offer to follow. The caret does not move, the file is not reloaded, the unsaved edit is kept and is not part of the candidate | TaskHandoff |
| A handoff happens while following someone else | The people bar marks the new person as working; the step line offers "Follow next" | Handoffs |
| A reply arrives after the user navigated away | The task's place in the title bar is marked unread; the reply is waiting at the same message | TaskTyping |
| The user types in a file an agent is editing | Existing behaviour: "{file} is yours", the agent works around it until the user gives it back | TaskHandoff |
| The user edits files by hand | Grouped after they stop: one line on the task, or a draft "Unassigned edits" off any task | ManualEdits |

## 8. When things go wrong

| Failure | What the user sees | Recovery | Screen |
| --- | --- | --- | --- |
| Connection to the server is lost | The last copy, labelled with its time. Actions disabled with the reason. Drafts kept | "Lost the connection to atlas. Click to reconnect." Then "Caught up on N events" | Reconnect |
| The workspace cannot be opened | The last copy and the readable conversation | Reconnect, or Back | TaskUnavailable |
| A run is interrupted | Finished checks keep their results. The rest are "not run", never passed | The run resumes from the first unfinished check; the last working version stays available | TaskInterrupted |
| A runner is missing on the host | Checks show "Not run: no runner". The card stays in Testing | Run them on this Mac, or install the runner | MissingRunner |
| A provider fails or a limit is reached | Effort is raised before the model is changed; the approved fallback takes over | One request to the owner only if it costs more | Routing |
| The Lead is not answering | Requests wait in order; nothing new starts | Wait, or restart the Lead on the fallback | LeadOffline |
| Activation stops half-way | Nothing is half-written | Retry | Activation |
| A source changes remotely against local work | The Lead decides within its delegation and records why | The record links both sides | Sources |
| A limit is reached | New starts are held, with the reason on the board | Clean up, or one request to raise the limit | Resources, Board |
| A reclaimed workspace is needed again | "Recreate the workspace", with any gap said plainly | One button; retry for missing dependencies | Restore, TaskDone |
| A skill update misbehaves | Runs keep the version they started with | Roll back in one action | SkillUpdate |

## 9. Small windows, themes and languages

- **900 × 600.** Stripes drop their labels. The stage marker keeps its name and drops its dots. On Work the Lead panel is closed by default and opens over the board. Inside a task the conversation keeps 320 px and the result keeps the rest. Nothing is hidden that has no other way to reach it.
- **Dark.** Same tokens; every state keeps its word or icon beside the colour.
- **Long labels** (BoardLong). Tabs and column names grow. Stripe labels end with an ellipsis and keep the full text in the tooltip and the accessible name. Card titles wrap to three lines at most.
- Every icon-only button has an accessible name and a tooltip. Focus is a 2 px accent outline.

## 10. What is reused and what is new

Reused as it is: the checkout switch, the session control and the three recent-session buttons in the title bar with their hover card (a task is a session; see the screen SessionCard), the agent panel and its message box, the request dock, Follow and its step line, Comments and pins, tool activity folding, the Settings dialog, the remote connection wording, the Welcome window.

New, and therefore needing a maintainer decision before any build: listed in [design-decisions.md](design-decisions.md).
