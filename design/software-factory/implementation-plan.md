# Build plan for the software factory and OpenIDEA

Revised 2026-12-21. The six phases below govern delivery. The 19 numbered milestones retain their original IDs for traceability and detailed engineering estimates. New requirements live in their phase descriptions and apply to the corresponding backlog items.

**Design required.** Use the [design requirements](design-requirements.md) and [design-agent prompt](design-agent-prompt.md) before implementing visible interactions. Existing canvas screens cover part of the experience.

- Designs: https://claude.ai/artifact/5Zie65rum9CHNFYAyL82yE (private)
- How the work is meant to run: [operating-model.md](operating-model.md)
- The board, its files and its rules: [board-study.md](board-study.md)
- What exists in OpenIDEA today: [codebase/1-game-tab-today.md](codebase/1-game-tab-today.md),
  [codebase/2-agents-sessions-costs.md](codebase/2-agents-sessions-costs.md),
  [codebase/3-comments-layout-storage.md](codebase/3-comments-layout-storage.md)

Nothing in this plan has been built. No code was changed to write it. Sizes are rough: **S** up to a week,
**M** one to two weeks, **L** three to four weeks, for one person directing agents. They are guesses.

---

## 1. What "done" means

The plan is finished when all of these are true, and each is shown by a recorded run, not by a claim:

1. **From an idea to a private release.** A person who has never made a game opens OpenIDEA, types an idea, answers
   at most three questions, approves a one-page plan, and from then on only plays, comments and decides. The
   sample game reaches a private release branch on Steam without the person editing code.
2. **Alive after launch.** A reported problem becomes a card, is fixed, checked, approved and shipped as an
   update through the same board.
3. **The team is visible.** At any moment the Work tab shows who is doing what, what was handed to whom, and what
   waits for the person. Following it needs no chat reading.
4. **Nothing reaches the product unchecked.** Every card in the product was passed by a checker that did not
   build it, with proof the IDE recorded, and was approved by the person where the plan says so.
5. **Everything can be undone.** Any version can be played again and gone back to.
6. **It respects limits.** Reserve capacity before dispatch, enforce hard ceilings where supported, identify estimates, pause on uncertain availability and reclaim verified resources.
7. **Five actions stay with the person.** New spending commitments, publishing, signing, permanent deletion
   and external messaging require the person's action in every mode.
8. **Not only games.** A second kind of software (a web app) goes from idea to a running, checked version
   through the same board, team, decision bar and limits, with only its own tab and checker plugged in.
9. **Iteration is fast.** Most of the work is changing things that already exist. A small change asked for by
   comment is playable again in minutes, with before and after one click apart, and the time from "asked" to
   "playable" is measured and shown for every round.
10. **The checker can do anything a tester could.** The Playtester has full access to the running game through
    the engine: read and set anything, control time, jump to any moment, inject any input, record and measure.
11. **It is part of OpenIDEA.** Docs, both languages, shortcuts for every keymap, end-to-end tests, and the
   maintainers' agreement on every layout change.
12. **An existing project can become a factory.** Review one proposed setup with traceable imports and correct uncertain matches. Refresh without duplication.
13. **Work survives people and worktrees.** Open a card, follow an agent, ask another a question and inspect the exchange after a worker replacement, restart and cleanup.
14. **Every change has a task.** Reconstruct the request, manual and agent edits, decisions, exact tested revision and outcome. A retro links an approved improvement to the next result.

---

## 2. What the plan stands on

### What exists today (read in the code, not run)

- **A live Game tab in the separate `openidea-game-view` proof, on a Mac only.** Godot runs hidden and its picture is shown inside the tab through a native
  view (`src-tauri/src/game_macos.rs`). Keyboard and mouse reach the game.
- **Agent tools for the game:** `game_run`, `game_stop`, `game_press`, `game_screenshot`, `game_output`
  (`crates/ide-host/src/mcp/game.rs`).
- **A team of agents ("Swarm"):** a coordinator and up to 8 members, each in its own worktree, with a shared
  message board, wake-ups, tracked work items, stop and resume (`crates/ide-agent/src/swarm.rs`).
- **Landing and undo for agent work:** Merge Back, the Changes tab, per-turn rollback
  (`crates/ide-agent/src/merge.rs`, `worktree.rs`).
- **Cards with an Approve button:** Plan, Decision, Checks, Findings, and a stage stepper
  (`src/features/workflow-cards`).
- **Comments on documents and code,** sent to Claude and answered in the thread (`src/features/comments`).
- **A Browser tab, an HTTP client and a test runner with agent tools** (`browser_*`, `send_request`, `run_flow`,
  `run_tests`): the raw material for other kinds of software.
- **Notifications, Dock flash, phone pairing** for "an agent needs you".
- **Cost shown per session.**
- Existing session switching in `sessionEnvironmentSwitch.ts`, Follow in the current working tree, Swarm mentions and per-member model selection, project-scoped session discovery and import in `ide-agent`. Side questions currently live only in the open window. Archive them explicitly.
- Connected source operations in `ide-host` cover GitHub, Jira and Azure DevOps. Verify each read capability against the configured account before relying on it.

### What does not exist (each is a piece of this plan)

- Rebuilding on its own after a change. Today a rebuild happens only when Run is pressed or an agent calls
  `game_run`, and the picture goes blank between versions. (The original brief said "about 2 seconds after a
  change"; the code does not do that. The canvas has been corrected.)
- Any way to repeat a play exactly, record a clip, or measure smoothness.
- A checker role, or any rule that stops a builder's work landing unchecked.
- A durable factory contract, shared task thread, cross-session assignments and decision history.
- One place where decisions wait for the person.
- Versions the person can go back to.
- Project totals for money; budgets; limits on computer or disk; cleaning.
- Rules an agent cannot switch off. Swarm members use Claude's own tools and run in Bypass mode
  (`swarm.rs:1721`, `crates/ide-core/src/settings.rs:722-729`).
- A game picture on Windows or Linux.
- Starting a game project from nothing; exporting a game; anything to do with Steam.
- Docs and end-to-end tests for the Game tab.

### Checked on this Mac while writing the plan

Godot 4.8 (`/Applications/Godot_mono.app`) has the options the proof system needs: `--fixed-fps` (steps time by
a fixed amount instead of the clock), `--write-movie` (writes a video, forcing fixed steps), `--quit-after`,
`--headless`, `--time-scale`, `--import`, `--export-release`. They were listed with `--help`; none was exercised.

---

## 3. The shape of the thing

**Architecture proposal for the trial.** Start with [Quipu factory mode](quipu-factory.md) as a separately runnable Go service, a CLI and an OpenIDEA client. The layers below describe responsibilities. OpenIDEA tools augment the standalone runner. Treat earlier IDE-only placement and local delivery assumptions in the backlog as historical where the service boundary differs. Do not migrate existing projects during the trial.

### Three layers

```
 Kinds        Game (Godot, C#)      Web app            Service / API        ...
              tab, drive tools,     Browser tab,       HTTP flows,
              prover, comment       browser tools,     flow prover
              surface, words        visit prover
 -----------------------------------------------------------------------------------
 Factory      plan · board and cards · team roles · checker gate · decisions ·
              versions · limits and locks · recap            (knows nothing about games)
 -----------------------------------------------------------------------------------
 OpenIDEA     Swarm · worktrees and Merge Back · workflow cards · comments ·
 today        agent tools · notifications · Game tab proof · Browser · tests
```

The rule that keeps it general: **nothing in the factory layer may mention games.** A kind supplies five things:
a tab where the result runs, tools to drive it, a prover (how a check is tested and what proof looks like), a
place to pin comments on the running thing, and its own words and stage names. Games are the first kind, built
fully. A thin web-app kind is added early (milestone 6) to keep the seam honest, and finished later.

### Where code goes (suggested; the maintainers decide)

| Part | Backend | Frontend |
|---|---|---|
| Factory core: cards, moves, events, leases, versions, limits | Quipu service with Rust client adapter and commands in `crates/ide-host/src/ops/factory.rs` | `src/features/factory/` (Work tab, card panel, Team panel, decision bar, the line, stage marker, limits) |
| Board tools for agents | on the Swarm's private tool server, `crates/ide-agent/src/swarm_mcp.rs` | tool rendering via `crates/ide-mcp/src/descriptors.rs` and `src/features/agents/session/trailModel.ts` |
| Team roles | `crates/ide-agent/src/swarm.rs` (roster, prompts, wake rules) | agents expose roster and Follow through contributions and actions |
| Permission enforcement | Quipu service and final Writer, isolated runner, plus OpenIDEA tool checks in `crates/ide-host/src/mcp/mod.rs` and `crates/ide-mcp/src/agent_hook.rs` | Show the service's decision and reason |
| Game kind | `crates/ide-game`, `crates/ide-host/src/mcp/game.rs`, `src-tauri/src/game*.rs` | `src/features/game/` |
| Web kind | `crates/ide-browser` and the existing `browser_*` tools | `src/features/browser/` |
| New project from an idea | `crates/ide-scaffold` | `src/features/welcome/` |

### Project state and team responsibilities

For standalone projects use the [board design](board-study.md) for storage and recovery. Version the approved agreement under `.openidea/factory/`. The service owns a local SQLite database per project, across worktrees. Keep proof and runnable bundles in an independent artifact store. Commit events, current state and pending message deliveries transactionally. Validate the acting session, assignment and expected revision. Preserve evidence outside the session lifecycle. For existing Quipu projects follow the [Writer boundary](research/9-quipu-integration.md). Keep the remote Issue graph authoritative and skip competing contracts, leases and integration branches.

A factory task survives multiple agent sessions, versions and rounds. Link by explicit task ID before applying legacy issue or branch grouping. The task conversation owns collaboration. Swarm handles execution and wake-ups. Work, Team, Follow, decisions, usage and retros read the same record. Keep one source for each message and link from other views.

Expose host operations through the repository's command and event conventions. Add stable actions for starting, enabling and opening a factory task, following a participant and returning to the board. Features communicate via registered services and actions. Preserve existing non-factory behaviour and make activation opt-in.

The Lead owns planning and backlog decisions. Builders, independent Testers and specialists own their assignments. The host enforces scheduling, proof and integration. Use the [operating model](operating-model.md) for delegation and escalation.

### Two principles the user set on 2026-12-21

**Most of the work is iteration, so the factory must be very good at it.** A card is not built once; it goes
round. What this means in the build:

- **Rounds are first-class.** A card has rounds. Each round records what was asked (the comments), what changed,
  what was re-checked, and how long it took from asking to playable.
- **A quick lane.** A small change (one card, inside its `may_touch`, no new check failing) uses one Builder and an independent Tester. Of the existing checks, only the checks the change can affect are replayed. Keep the integration gate and return the result to the person. The Lead says before starting whether a request is a quick change or a new card. Anything larger goes
  on the board.
- **Before and after, always.** Any version or round can be flipped against the one before it in the result
  tab, or shown side by side.
- **Comments close the loop.** Each comment is answered on the same spot with the result; keeping the round
  closes the threads; a comment can become a check so the same thing is never asked twice.
- **The loop is timed.** "Asked to playable" is the factory's main speed number, shown per round and tracked
  over the project. If it grows, that is the first thing to fix.
- **Nothing is lost between rounds.** Every round is kept; going back to round 1 is one click.

**The checker has full access to the game engine.** Pressing keys and looking at pictures is not enough. The
Playtester reads and drives the game from inside, with the same reach the game's own code has. See milestone 7.

### The life of a card

Planned → Building → Testing → Needs you when required → Done. The host verifies the staged result before Done. A failed check or change request returns work to Building. Record blockers and set-asides as reasons. At three outstanding decisions stop new starts. Reserve capacity before assigning work.

## 4. Six delivery phases

Each phase ends in a recorded demonstration with candidate identity, evidence, elapsed time, resource use and limitations. Earlier phases establish the minimum working behaviour of later backlog items. Extend those paths in place. Start with Coin Run and use a small web fixture early to check the shared design.

### Phase 1 — Foundation

Use the [autonomy policy](factory-autonomy.md) and [runtime plan](quipu-runtime.md). Bundle the Go service for macOS and Linux, with a Rust adapter. Keep the Linux service independently deployable. In phase 1 establish the permission and memory baselines. In phase 3 attach from a Mac to Linux and prove reconnect. Verify desktop bundles on both platforms. These targets concern Quipu, independently of game export targets.

First run the [headless service trial](headless-factory.md) on a display-free Linux host with CLI clients and a minimal fixture. Reuse Quipu's lifecycle tests. Prove one writer, scoped Lead approval, denied privilege escalation, isolation, restart recovery and a separate Tester. Add IDE attachment in phase 3 and parallel dispatch in phase 4.

Use backlog 0–3 and the minimum pieces of 5, 6, 9 and 13. Agree the maintainer decisions first. Establish IDs, dependency checks, leases, the conversation and delivery transaction, resource accounting, permissions, independent verification and a recoverable version. Seed an approved contract for the trial. Prove that a native worker can commit only within its permitted scope, and a Tester runs the assigned candidate. Block unattended operation until enforcement is demonstrated.

**Exit proof.** Lead tags Builder, Builder tags Tester, Tester returns a seeded failure, Builder corrects it, Tester verifies the staged result. Reject self-approval and check edits. Restart during pickup and integration without duplicate work. Recover the accepted version and thread from an archived test copy. Run one web check through the same interfaces.

### Phase 2 — Factory activation

Include host choice, owner delegation and [repository skill discovery](skills-management.md) in the setup preview. Detect existing Quipu governance before generating files. In that mode preview external work read-only and keep private task history on the host. Verify no accidental migration or tracked skill changes.

Use 10 with 1, 4 and 9. Add Welcome and open-project entry points. For an existing project inspect Git, dirty work, linked worktrees, project docs, comments, available local agent conversations and connected trackers. Use existing session readers for Claude Code, Codex, Copilot and Jcode and compatible ACP history when available. Discover per linked root. Reuse already imported sessions and mark missing or partial history. Preview matches without creating duplicate active sessions or waking workers.

Prepare contracts, checks, roles, configuration, first board and resource defaults. Review uncertain associations and proposed file changes once. Apply via staged writes with a resumable setup record. Never overwrite changed files during review. Refresh scoped GitHub issues/PRs, Jira tickets and Azure DevOps PRs/linked work items read-only on activation, reconnect and periodically while active. Preserve source attribution, last successful refresh and user corrections.

**Exit proof.** Start from an empty folder and a dirty repository. Include a discussion spanning two tasks, duplicate tracker references, an unavailable provider and an old mention. Cancel preview, resume interrupted activation and repeat refresh. Verify no lost edits, duplicate cards, outbound tracker writes or dispatched historical requests.

### Phase 3 — Task workspace

Attach to the service by stable project and task IDs. Match CLI history, reconnect after missed events and reject a stale decision. Confirm a disconnected laptop never starts a second scheduler.

Use 1, 2, 4, 5 and 12. Make Work the factory entry point. Resolve card → current assignment → workspace and candidate using existing checkout navigation. Preserve unsaved changes. Prevent automatic pulls from moving a tested revision. Keep the Plan conversation, shared task thread and one live agent transcript connected. Persist direct questions, drafts and replies with task and recipient identity. Expose acknowledgement, queued requests, replacements, evidence, Back and Follow next. Observe manual file changes and reconcile Git into grouped task comments or an unassigned draft.

**Exit proof.** Navigate between two running worktrees and back. Inspect a failed check on an older candidate while its Builder continues. Ask the Tester directly, route a change via the Lead, restart and find the exchange. Check that a terminal edit and a manual edit are each captured once.

### Phase 4 — Autonomous team

Run an unattended task with a Builder requesting temporary file access. The Lead monitors task events and can approve once, narrow, deny, revoke or escalate. Prove a repeated request has one effective result and access expires at handoff. Preserve the request, evidence and response on the task. Test the same action via CLI, IDE and native agent tools.

Resolve centrally managed skill IDs for every provider and record the actual content digest per run. Test two worktrees, provider shadowing, updates, revocation and rollback. Compare the [skill trials](research/8-skill-selection.md) before enabling defaults. Keep linked delivery actions disabled until the [Writer tests](research/9-quipu-integration.md) pass.

Use 2, 3, 9 and 13. Support parallel Builders and Testers plus Designer, Architect and Reviewer definitions. Require approval for additional capacity and proposed new roles. Implement individual and role mentions, atomic claiming, direct returns, visible queues, replacement and retry limits. Test known Swarm model-switch and helper paths against the same factory policy.

Route locally across configured models. Apply the [routing policy](research/7-team-coordination-and-routing.md) at assignment and safe turn boundaries. Keep a successful session. Prefer Fable for Lead if available. Reserve compute, disk and usage. Hold escalations until approved and record actual outcomes.

**Exit proof.** Two Testers compete for one role request. Deliver exactly once, replace a busy recipient and reject a stale reply. Simulate unavailable models, unknown usage, a blocked capacity request and declined upgrade. Unrelated work must continue within limits.

### Phase 5 — Iteration and learning

Use 5, 7–9, 11 and 12. Connect pinned feedback to rounds, before/after comparisons and future checks. Archive searchable history and support recovery before enabling automatic reclamation. Generate rolling summaries and milestone or on-demand retrospectives with evidence and proposed checks, rules and cleanup tasks. Measure the effect of accepted changes in the next review.

**Exit proof.** Run ten small changes. From one accepted version find the source request, all handoffs, the exact proof and cost. Verify clean worktree reclamation, protected dirty and shared copies, restoration and unavailable-dependency reporting. Trace an accepted retro action into its follow-up.

### Phase 6 — Expansion

Complete 6–8 and 13–18. Exercise longer runs, additional kinds, platform support, release and maintenance. Deliver accessibility, localisation, testing and docs with each phase, then verify across platforms. Keep release actions in the person's hands.

**Exit proof.** Demonstrate the same factory on Coin Run and Table for Two, a service flow, a longer production run and the separate private-release and maintenance trials described below.

## Engineering backlog — original milestone IDs

These estimates refer to the original slices. Phase exit proofs govern readiness. Milestones can span phases. Use the factory to develop itself only after isolation and integration are verified and repository policy permits it.

### 0. Ground rules and loose ends — S

**Goal.** Agree the things that cannot be decided in code, and close the proof's open ends.

- Open `needs-decision` issues with the maintainers: a Work tab and the tab order; a decision bar under custom tabs; `.openidea/factory/` in repositories; cards replacing Swarm's tracked
  work items; rules for Swarm members.
- Finish what the proof left open: the `whenBuildFails` choice (marked `TODO(human)` in `src/features/game/`);
  the Godot finder ignoring the person's Godot setting; a docs page; a first end-to-end test that runs the Coin
  Run fixture.
- Decide the branch policy: recommended, the factory lands on its own branch (`factory/main`) and the person
  merges when they like, so their own uncommitted work is never in the way.

**You can.** Nothing new yet.
**Proof.** Issues answered; the end-to-end test runs Coin Run and passes.
**Risk.** A "no" on the Work tab changes the layout of everything after it. Ask first.

### Requirement for every milestone: work always resumes (owner, 22 December)

Every step is saved before it starts and when it ends. After any crash (agent, tool, app, host) the factory restarts itself and
each task goes on from its last saved step, with no window open. At most one step is redone. Anything with an outside effect
(payment, message, release) is looked up before it is repeated; if the answer is unclear the task goes to Needs you. After three
failed restarts the task is held and the rest go on. **Proof:** stop the host by force in the middle of building, testing and
integrating; every task finishes, nothing finished is lost, and no outside effect happens twice. Design: the Resume screen.

### Rule for every milestone: use open source where it helps (owner, 22 December)

Before building a part, look for an established open-source one. Use it when it saves real work, its licence fits OpenIDEA (Apache-2.0),
and it does not force its own look or data format on us. Otherwise build it. Write the choice down either way.

First case, the design canvas (looked up 22 December, not tried in code):
- **React Flow** (`@xyflow/react`, MIT, React 18+): proposed for the canvas. Pan, zoom, selecting, dragging, and each frame is ordinary HTML,
  so the real screens can sit on it. Trial first: 50 live frames, smooth zoom, pins that stay in place, clicks inside a frame.
- **Yjs** (MIT): only if several people or agents must edit the same frame at once. "One hand per frame" means not needed at first.
- **Excalidraw** (MIT): good for quick hand sketches, wrong for live screens. Possible later addition.
- **tldraw**: not open source. Its licence forbids production use without a separate licence from tldraw (read 22 December). **Penpot** (MPL-2.0): a whole separate app, too much to embed.
- **Ours to build**: comments and pins, choosing A or B, the design book, versions, and how agents edit frames.

### 1. The board and durable task record — S

**Goal.** Versioned contracts, SQLite state, transitions, one writer, revisions, leases and the first read-only board.

- Add the factory crate, task and round identity, relationships, locked checks, operations and replay tests.
- Start with `board_read`, `board_take`, `board_note`, `board_pickup` and `board_built`. Derive roles from the roster.
- Register Work through `registerEditorKind`. Show priority, size, owner, check marks, elapsed time, return reason, capacity and progress. Show actual cost after build and testing. Opening a card enters the current workspace in phase 3.
- Refuse a candidate branch touching `.openidea/factory/**`.

**You can.** Open Work and watch cards move while two builders work on the Coin Run fixture.
**Proof.** No merge conflict on a board file; a move in well under a second; a builder told to loosen a check
fails to change what is read; a fresh session in the same folder resumes its card.
**Risk.** The format is hard to change once it is in repositories. Put a version number in `factory.toml`.

### 2. The team, by role — M

**Goal.** Lead, builders and a checker as real roles with real limits, and a Team panel that makes the work feel
like a team.

- Roster roles in Swarm; prompts per role; the remaining board tools (`board_propose`, `board_assign`,
  `board_ask`, `board_stuck`).
- Limits per column and the pull rule (Needs you full: start nothing new).
- Leases with expiry; the stuck rule (two tries, a fresh builder once, then one question).
- The hook that runs before each tool call, extended to Swarm members, denying writes outside `may_touch` and
  under `.openidea/factory/`.
- Team shows each member's current task and activity. Each handoff links to the original tagged exchange
  in the shared task thread with its reason, pickup state and evidence.
- Card panel: goal, may touch, checks with a lock, history, proof, cost.

**You can.** Follow the whole team on one screen; open any card and see its history.
**Proof.** A recorded hour of two builders on three cards: no builder touches another's area; a killed builder
is replaced once and the card continues; with three decisions waiting, no new card starts.
**Risk.** Members are forced to Claude's own tools today because Workbench sessions cannot commit. The hook must
not break committing. Try this on day one of the milestone.

### 3. Nothing lands unchecked — L

**Goal.** Independent Tester verification with host-recorded evidence, including a merged-candidate check.

- Checks are written at plan time and locked. `board_result` is accepted only from the checker.
- The checker runs the builder's branch, not the main checkout: a check worktree with its own hidden window (as
  `crates/ide-host/src/mcp/shown.rs` does for Workbench sessions) or a headless run.
- Game prover, first version: run the build, drive it with scripted input, capture screenshots and output,
  decide pass or fail per check, list what was not checked.
- The host stores proof by content digest and indexes it by task, round, candidate and run. Agents cannot write there.
- A failed run goes back to the builder with the failing moment attached.
- Landing: the IDE merges into a staging copy, the checker does a short run on the merged result, then the
  branch moves forward. (Quipu's history is full of "never merge what wasn't tested as merged".)

**You can.** See "12 of 12 runs", open the proof, and know a builder did not mark its own work done.
**Proof.** A card with a deliberate bug is sent back with the failing screenshot; a builder calling
`board_result` is refused; a failed check blocks landing. A revised requirement requires user approval and fresh proof.
**Risk.** The largest in the plan: a first-version prover that is too weak passes bad work, and one that is too
strict stops everything. Start with three check types only: reaches a place, something happens when, takes about
this long.

### 4. One decision at a time — M

**Goal.** The decision bar and the list behind it.

- A decision record (question, recommendation, proof links, options, which cards wait on it), raised with
  `board_ask`, stored as a file when answered.
- The bar, shown under the result tab and under the Work tab, built from the existing Decision card component.
  Primary answer on the right. Count "1 of 3".
- Keep, Ask for changes, Stop; each answer is sent to the lead and written to `decisions/`.
- "Needs you" in the status bar, as a notification, and on the paired phone.

**You can.** Answer everything the factory needs from one bar, without opening a chat.
**Proof.** Three decisions raised by different sessions arrive as one ordered list; answering one unblocks
exactly the cards that waited on it.
**Risk.** There is no general "bar under a custom tab" today. The Game and Work tabs draw the bar themselves from
one shared component; a general slot is a maintainers' decision.

### 5. Versions you can go back to — M

**Goal.** Every landed card is a version that stays playable.

- Landing writes the merge, the card's Outcome and a `versions.jsonl` line in one commit, and tags it.
- Keep verified version manifests and recent runnable copies. Recreate older workspaces on demand and show missing dependencies.
- "The line" under the Game tab: versions on the left, cards being made on the right.
- Go back: a new version that restores the selected product snapshot (history is never rewritten), after showing what else
  depends on it.

**You can.** Click version 11 and play it; go back to it; go forward again.
**Proof.** Go back two versions and forward again; the product is byte-for-byte what it was.
**Risk.** Disk. Apply phase 1 limits and verify recovery before reclaiming a runnable copy.

### 6. A second kind, thin — S

**Goal.** Prove the factory layer is general before more is built on it.

- Write down the kind seam as an interface: tab, drive tools, prover, comment surface, words.
- Web-app kind, smallest form: the existing Browser tab as the result tab; a prover that visits a page with the
  existing `browser_*` tools at two window sizes and checks what is on it.
- Run the sample "Table for Two" for three cards.

**You can.** Open a web project and see the same Work tab, Team panel, decision bar and line.
**Proof.** The three cards land with no change to the factory crate, and a search of the factory layer finds no
word about games.
**Risk.** Skipping this. Every later milestone would quietly assume a game.

### 7. A game that can be proven, with full engine access — L

**Goal.** Give the Playtester the whole engine, and make play repeatable, recordable and measurable. Game kind
only.

- **Full access to the running game.** The game already runs with Godot's remote debugger attached
  (`--remote-debug`), and that channel carries the live scene tree and object inspector that Godot's own editor
  uses. Expose it to the checker as tools, plus a helper inside the game for what the debugger cannot do:
  - `game_tree`: every object in the running game, as a tree.
  - `game_inspect` / `game_set`: read or change any property of any object (position, state, health, a timer).
  - `game_call` / `game_eval`: call a method, or run a short piece of C# inside the running game.
  - `game_time`: pause, step one frame, change speed, run at fixed steps.
  - `game_input`: any input as the engine sees it: named actions, keys, mouse, controller sticks and buttons.
    (Today `game_press` sends keys only.)
  - `game_snapshot` / `game_restore`: save a moment and return to it, so one hard spot can be tried 200 times
    without replaying the whole level.
  - `game_camera`: look from any camera, or a free one, for a picture the player would not get.
  - `game_wait`: wait until something is true in the game ("the keeper is on the top step"), not for a number
    of seconds.
  - `game_test`: run the project's automated tests without a window, several at once.
  - The existing debugger tools, for stopping on an error and reading the stack.
  Which of these the remote debugger gives directly and which need the helper is the first task; the message
  names must be checked against Godot 4.8's source, not assumed.
- **Who gets it.** The Playtester gets all of it. Builders get the same tools on their own copy, to test before
  handing over. Only the IDE records proof.

- Rebuild on its own: watch the C# files, rebuild after a short pause, and swap versions without a blank
  picture (hold the last frame as a still, which `GameEditor.tsx` already does for popups, until the new game
  draws its first frame).
- Repeatable play: run with `--fixed-fps`, a fixed random seed, and recorded input that can be replayed.
- A small helper inside every generated game (a C# node, suggested name "Probe") for what the debugger channel
  cannot do: run a snippet, save and restore a moment, wait for a condition, replay input. It is left out of
  release builds.
- Clips: record a run to video with `--write-movie` in a hidden run, so recording never disturbs what the person
  is playing.
- Measurements: keep the performance messages Godot already sends to the debugger (they are dropped today) and
  expose frame time and smoothness through a `game_measure` tool.
- Also new: `game_replay`, `game_record`, `game_measure`.
- Runs out of sight and several at once (`--headless` or a hidden window), within the project's CPU and memory
  limits, so twelve runs take the time of four.

**You can.** Edit nothing and watch the game change; watch a clip of any check run; see "smooth on this Mac: yes".
**Proof.** The same recorded input run twenty times ends in the same place twenty times; a clip exists for every
check run; a deliberate slowdown is caught by the measurement.
**Risk.** Exact repeatability in a physics game is hard. Aim for "same result", not "same every frame", and say
in the proof which it was.

### 8. The Playtester, properly — M

**Goal.** A checker that plays start to finish like a player, many times.

- Plays using the Probe and what it sees in screenshots; N runs per card (the number is in the plan).
- Check types grow to cover the sample game: reach, state, order, time, smoothness, "cannot be skipped".
- Every result names what was not checked (a controller, sound, feel).
- Testing shows the run count live. Label diagnostic runs that set state separately from unaided player runs.

**You can.** Trust "12 of 12", and read what is left for your own judgement.
**Proof.** Ten seeded bugs across the sample game; count how many the Playtester catches and publish the number.
**Risk.** Reserve run capacity first. Report incomplete suites when a limit prevents the requested count.

### 9. Limits, cleaning and locks — M

**Goal.** The project uses only what it was given, cleans itself, and cannot do the five locked things.

- **Money.** A project ledger built from each session's reported cost; a budget for the project and for each
  card; a forecast; stop and ask before going over.
- **This computer: CPU, memory, storage.** Three numbers per project, set in the plan (the user asked for this
  in a canvas comment on 2026-12-21: "how much ram/storage/cpu this project can use when doing its things").
  - CPU: a number of cores. Builds are told to keep to it (`dotnet build` takes a core count), builds queue
    instead of running all at once, builders run at lower priority, and one builder pauses while the person is
    playing so the game stays smooth.
  - Memory is budgeted in GB. The factory host measures the project's processes (agents, builds, running
    games) and queues a builder or build until there is room. Concurrency respects the approved worker
    allowance and available resources. See the [runtime measurements](quipu-runtime.md).
  - Storage: a number of GB, described next.
- **A record, kept all the time** (also asked for in a comment: "it always tracks and keeps a record of
  things"). Use is sampled while the project works and written to the machine-local `usage` log: peaks per day,
  every wait for CPU or memory, every clean-up and what it freed, every time a limit was reached. The Limits
  panel shows the latest lines; a full record view shows the history per day, per builder and per card.
- **Storage.** Count worktrees, output, versions, evidence and rollback data. After integration or at 80% utilisation, verify the archive and protected recovery reference, then reclaim only eligible clean, idle factory copies and regenerable caches. Preserve unique work, transcripts, proof, versions and user branches. Compress older artifacts losslessly. Record bytes and skips. Pause if space is insufficient.

- **Locks.** A fixed list (spend money, publish, sign, delete a version or project data, message people)
  enforced where every tool call passes (`Registry::call_from`) and in the before-tool hook for members using
  their own tools, always asking in the window (`confirm_always`). There is no setting to turn it off.
- Status bar: "CPU 5 of 8 · Memory 13 of 16 GB · Storage 18 of 40 GB" and "Spent $38 of $120"; a Limits panel
  with Change limits, Clean up now and See the full record.

**You can.** Set example ceilings of $120, 8 cores, 16 GB of memory and 40 GB of storage. Inspect which
limits are enforced, which are estimates and what each assignment used.
**Proof.** Fill the space limit on purpose: the cleaner runs, nothing playable is lost, and work pauses with one
question if it is still full. Ask an agent in Bypass mode to delete a version and to publish: both are stopped.
**Risk.** Cost is what each provider reports per session; if a session dies before reporting, the ledger is short. Show
the ledger as "at least".

### 10. From an idea to a plan — M

**Goal.** The first five minutes.

- Welcome screen with one field: "What do you want to make?"
- At most three multiple-choice questions (the `NumberedChoices` component exists), then a one-page plan: the
  idea in one line, what the first playable has, the cards, the checks, what the person will be asked, the
  limits.
- Approve plan writes `plan.md`, the cards and `checks.lock`.
- A new Godot C# project made from a template that already contains the Probe and a first scene.
- The stage marker at the right end of the factory's own tab row (nine dots and "Production · stage 5 of 9",
  opening the full list). It is not in the title bar: the user pointed out it would collide with what OpenIDEA
  already puts there. Every stage ends with keep, change or stop; the gate after First level.
- Prototype stage: one builder, throwaway code, one question ("is this fun enough to build?").

**You can.** Start from an empty folder and be playing a prototype without touching code.
**Proof.** A cold run by someone who has not seen the product: time from launch to first playable, and how many
times they had to ask what to do.
**Risk.** The plan page is where trust is won or lost. Test the wording with real people before building more.

### 11. Pointing at the running thing, and fast rounds — M

**Goal.** Comment on the game the way you comment on a document, and get the change back in minutes.

- Rounds on a card: what was asked, what changed, what was re-checked, how long it took.
- The quick lane: only the checks a change can affect are replayed. (Which checks a change can affect is
  decided from the files it touched and what each check observes; when unsure, replay them all.)
- Before / After and Side by side in the result tab, for any round or version.
- Each comment answered on its own spot; keeping the round closes the threads.
- "Asked to playable" shown on the round and kept in the record.

- A new comment target: a point or area on a running screen, with the version, the moment and a picture
  attached. (Today every thread needs a file path.)
- Comment mode pauses the game; pins stay on the picture; drafts go to the Lead as one task exchange.
- "Also check this on every future version" turns a comment into a proposed check, which the lead adds with the
  person's yes.
- The same works on the Browser tab for a web app.

**You can.** Click the lighthouse door, say "make this bigger", and be playing the change in minutes.
**Proof.** Two pins come back as round 2 with both answered on the picture; ten small changes in a row, with
the time from asked to playable recorded for each; the median is published.
**Risk.** The game picture sits above the web page on a Mac, so anything drawn over it is hidden. Comment mode
must use the paused still, as popups already do.

### 12. Back after time away — S

**Goal.** Eight hours later, know what happened in ten seconds.

- A recap built from the event log since the person was last here: what went into the product (as pictures you
  can play), decisions waiting in the order they block work, what was set aside and why, money and space used.
- The Lead shows Now, Since, Next, Watch and Needs you from the same record. Earlier opens previous updates.
- Notify the person when a decision waits. Treat replies from a connected paired phone as a later extension.

**You can.** Leave a running host unattended and catch up on one screen.
**Proof.** After a real overnight run, the recap matches the event log line for line.
**Risk.** The phone has no push today; it shows requests only while connected. Push is its own piece and may wait.

### 13. Production at full size — L

**Goal.** Four builders for days, on the full sample game.

- Dependencies between cards (`after`), shared areas owned by one card at a time, and a landing queue.
- Conflicts in product code: the card goes back to its builder to bring up to date; never resolved by the lead
  alone.
- The lead re-plans as cards land (splits, reorders), always inside the approved plan; anything outside it is a
  decision.
- Run it: the sample game "Lantern Tide" to five islands.

**You can.** Leave it running for a day and come back to a prioritised decision queue capped at three.
**Proof.** The full run recorded: cards landed, sent back, decisions asked, money, time, space, and how many
times the person had to step in outside a decision. Publish the numbers, good or bad.
**Risk.** This is where everything unproven shows up at once. Budget for a second pass.

### 14. Playtest with people, and polish — M

**Goal.** Other people play it before it ships.

- Export a playtest build for Mac and Windows (`--export-release`), behind the publish lock: the IDE prepares,
  the person sends.
- Feedback comes back as a file or pasted text; the lead groups it and proposes cards.
- Polish checks: a performance budget on a named low-end machine profile, options and accessibility basics,
  crash output captured.

**You can.** Hand a build to five friends and turn what they say into cards.
**Proof.** One round with real testers, start to finish.
**Risk.** Windows. Most Steam players are on Windows; a Mac-only factory cannot check a Windows build by itself.
See the open decisions.

### 15. Release — L

**Goal.** A build on Steam, with every irreversible step in the person's hands.

- Export presets and templates set up by the IDE; release builds for the chosen platforms.
- Signing and notarising (Mac) and signing (Windows): the IDE prepares each step; the person supplies accounts,
  certificates and the click.
- Steam: a depot upload to a private branch first, a store-page checklist, then the person presses publish in
  Steam themselves.
- A Release tab with a checklist where every line is either "checked, with proof" or "yours".

**You can.** Go from "Polish is done" to "live on a private branch" in one sitting.
**Proof.** A real upload of the sample game to a private Steam branch.
**Risk.** Accounts, fees and review times are outside anyone's control. The person pays Steam's fee and any
developer programme fees; an agent never does.

### 16. After launch — M

**Goal.** The factory keeps the game alive.

- Problems come in (crash output, reviews or messages the person pastes or exports) and become cards.
- A fix is a normal card: built, checked, approved, shipped as an update to a test branch, then promoted by the
  person.
- Going back on the store is the person's click, prepared by the IDE.
- A drafted changelog. Messages to players are drafted, never sent.

**You can.** Ship a fix the same day.
**Proof.** One real update through the board.
**Risk.** Reading reviews or mail automatically touches other people's services. Start with "the person brings
the feedback in".

### 17. Other kinds of software, properly — L

**Goal.** Finish the web-app kind and add one more, so "software factory" is true.

- Web app: record a visit as a clip, checks for what is on the page, how fast it opens, and two window sizes;
  comments pinned on the page; a preview deployment behind the publish lock.
- Service or API: request flows as checks, using the existing flow tools.
- A page in the docs: "adding a kind".

**You can.** Start "a booking site for my restaurant" and get the same experience as a game.
**Proof.** "Table for Two" from idea to a deployed preview through the board.
**Risk.** Each kind's prover is real work. Do not promise a kind until its prover catches seeded bugs.

### 18. Everywhere, and finished — L

**Goal.** Make it a finished part of OpenIDEA.

- A game picture on Windows and Linux (today it relies on a Mac-only private system feature). This may mean a
  different way of showing the picture; it needs its own investigation.
- Docs in both languages; every string in both catalogues; shortcuts in every keymap; keyboard and screen-reader
  passes on the Work tab, the decision bar and the card panel.
- End-to-end tests for the whole path with a tiny fixture.
- Upgrading card files between format versions.

**You can.** Install it and use it without anyone explaining it.
**Proof.** The repository's own verify and pull-request steps pass; a new person completes the cold run from
milestone 10 on each platform.
**Risk.** The Mac-only picture is a private system feature and could break with a system update at any time.

---

## 5. Dependencies and parallel work

Design exploration and read-only code studies can start together. Gate layout and default changes on maintainer decisions. Establish durable identity, permissions and verification in phase 1 before writing live board state or starting unattended work. Activation and task navigation share those interfaces. Start parallel agents only after leases, idempotent delivery, reservations and escalation checks work.

Exercise Game and Browser against the same task contract early. Adapt existing code in its own feature and integrate through services. Keep release, extra adapters and platform packaging outside the initial user trial. Run the [board trial](board-study.md) before expanding beyond the fixture.

## 6. Decisions that are not mine to make

### For the maintainers (each needs a `needs-decision` issue)

1. A Work tab, and that it comes first in the tab bar.
2. A decision bar under custom tabs (and whether that becomes a general slot).
3. `.openidea/factory/` committed in repositories.
4. Board cards replacing Swarm's tracked work items.
5. Rules that apply to Swarm members even in Bypass mode, with no switch.
6. Whether the factory lands on its own branch.

(The stage marker no longer needs a decision about the title bar: it moved into the factory's own tab row.)

### Confirmed direction and remaining project choices

Work is the factory home. Use versioned contracts, local operational history and a common board for games and web apps. Require independent verification. Use the Plan conversation for the Lead. Apply the [operating model](operating-model.md) to routing, handoffs, cleanup and approvals.

At activation choose available models, an initial worker allowance and CPU, memory, disk and usage limits. The canvas values are illustrations. At release choose platforms and a real Windows verification host if shipping on Windows. External messaging stays user-controlled.

## 7. Risks, most serious first

1. **The prover.** If the Playtester cannot really tell a working island from a broken one, nothing else
   matters. Milestones 3, 7 and 8 exist for this, and milestone 8's seeded-bug count is the honest measure.
2. **Rules that agents can step around.** Until milestone 2's hook and milestone 3's landing gate exist, every
   promise is only a prompt.
3. **The Mac-only picture.** A private system feature carries the whole live view.
4. **Cost and disk at four builders.** This Mac has about 90 GB free, and one build folder has already reached
   49 GB in the original study. Reserve space in phase 1 before adding workers.
5. **Too many trackers.** Without the maintainers' agreement the board is a fourth system.
6. **Slow rounds.** If a small change takes an hour to come back, people stop iterating and the product gets
   worse. The quick lane and the "asked to playable" number exist to catch this early.
7. **Scope.** Keep all six phase proofs. Defer additional release targets before sacrificing iteration, retention or verification.
8. **Things outside our control.** Steam, signing, accounts, review times and provider availability.
9. **False history.** Imported descriptions can contain unexecuted plans. Preserve provenance and require fresh proof where necessary.
10. **Invisible cost.** Role mentions can start several agents in Swarm. Resolve a role to one eligible recipient before waking a worker and apply approval checks to every path.

## 8. First engineering trial

Start with the maintainer questions and a Coin Run baseline. Exercise native restrictions and candidate isolation before relying on either. Then build the minimum task transaction and replay the [first board trial](board-study.md). Use one task to change the score per coin to ten points. Deliberately return an incorrect score, correct it and verify the staged result. Ask for twenty points in a follow-up, compare both versions and restore the first. Record measured latency, failed attempts, cost, waits, recovery and any manual intervention.

Track median and individual request-to-usable times, first-pass acceptance, rework, escaped defects, cost per accepted task, waiting time and user interruptions. Report sample size, fixture, machine, missing data and unverified platforms.

## 9. How this plan maps to the canvas

| Screen on the canvas | Milestone |
|---|---|
| Work: the board and the team; a card, opened; the same board for a web app | 1, 2 |
| Main screen (Stage), dark, small window: decision bar, the line | 4, 5 |
| Lead: rolling update and planning discussion | Phases 2–3, 12 |
| Limits: CPU, memory, storage, money, and the record | 9 |
| One factory, any software; a web app plugs in | 6, 17 |
| 1 Idea, 2 Plan, 3 Prototype, 4 First finished island; First launch | 10 |
| 5 Production; A builder asks for help | 2, 13 |
| 6 Playtest, 7 Fixing | 3, 8, 14 |
| Rejecting work (comments on the running game); A change comes back: round 2 | 11 |
| The Playtester at work | 7, 8 |
| Undoing | 5 |
| A failed build | 0, 7 |
| Back after eight hours | 12 |
| 8 Polish | 14 |
| 9 Release | 15 |
| 10 After launch | 16 |

The table maps existing concepts only. **Design required** for the expanded experience, including agent replacement, queued mentions and the cleaner's report. The [design inventory](design-requirements.md) governs coverage. The [design handoff](design-agent-prompt.md) is the next assignment.
