# Upstream merge: design decisions

Branch `chore/sync-upstream-main` merges `l0ng-ai/openidea` main (1c74e0112) into `dogfood`.
Wherever both sides changed the same behaviour, ours was kept. The cases below are the ones
that needed a decision. Each case has an interim resolution that compiles and passes the
tests, and each is marked in the code with `MERGE-DESIGN(<id>)`. Remove the marker when you
settle the case.

| Id  | Topic                                                     | Interim                                                                  | Recommended                      |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------- |
| A1  | Swarm members in the Agents panel                         | Members are nested under their coordinator, with no swarm icon or status | Give the session row a swarm cue |
| A3  | Archive button on row hover (upstream #9088)              | Left out                                                                 | Keep it out                      |
| P1  | Phone task list grouping                                  | Status groups only                                                       | Keep it                          |
| O1  | Upstream `storeOrganize.ts` (pins, groups, reordering)    | Removed                                                                  | Keep it removed                  |
| G2  | Background-work icon on rows (upstream #8934)             | Status bar only; one test assertion dropped                              | Give the session row a cue       |
| R1  | Groups for our MCP tools in Settings                      | Existing groups plus Terminal, Sessions and Browser                      | Keep it                          |
| R2  | Swarm agents on another machine versus our workbench mode | Remote agents get no workbench and no command routing                    | Keep it, and skip the adopt step |
| C1  | Model comparisons in the Agents panel (upstream #8925)    | A comparison row per status group; attempts nested and named by model    | Keep it                          |

A1 and G2 both need the same thing: a small slot in the session row that the Agents panel and
the Sessions popup share. Doing it once settles both.

---

## A1: Swarm members in the Agents panel

- **Where:** `src/features/agents/AgentsView.tsx:237`
- **Today (ours):** The panel lists sessions in the Sessions groups: Needs you, Running, Ready, Worktree removed, Not imported, Archived. Each row is a `SessionRowBody`, which knows nothing about swarms.
- **Upstream (27b393d46, #8954, Swarm mode):** members are listed under their coordinator. The coordinator row shows a swarm icon and the swarm's combined status ("A member needs input", "Stopped").
- **Clash:** upstream built this into the row renderer that ours replaced. `SessionRow` has no place for it.
- **Interim:** members are nested under their coordinator, named by their seat and expanded, but not indented. There is no swarm icon or combined status.
- **Options:**
  1. **Recommended.** Add an optional `swarm?: { coordinator: boolean; status?: … }` to `SessionRow`, show the icon and combined status in `SessionRowBody`, and indent members. This keeps one row design for the panel and the Sessions popup.
  2. Keep members flat in the groups, and show the swarm only inside the session.
  3. Leave it as it is.

## A3: Archive button on row hover (upstream #9088)

- **Where:** `src/features/agents/Agents.module.css`, `e2e/agentTaskStatusAlignment.spec.ts`, `src/features/agents/AgentsView.test.tsx`
- **Today (ours):** rows have no hover buttons. Archive and Resume are in the context menu and on keys.
- **Upstream (6de453246):** shows an Archive button in the timestamp slot on hover.
- **Interim:** left out, together with its CSS, e2e check and unit test.
- **Options:**
  1. **Recommended.** Keep it out. Sessions rows are driven by the menu and the keyboard.
  2. Add a hover Archive button to `SessionRowBody` for the panel and the popup, and port the tests.

## P1: Phone task list grouping

- **Where:** `src/features/agents/AgentsPhone.tsx:125`
- **Today (ours):** no pins or custom groups anywhere (see O1).
- **Upstream (47b41bc7a, #5359, phone clients):** the new phone list shows Pinned, then custom groups, then status groups.
- **Interim:** the phone list shows status groups only. Search works as upstream's does (`taskSearch.ts` is restored for it).
- **Options:**
  1. **Recommended.** Keep it.
  2. Use the same Sessions groups as the desktop panel (Needs you, Running, …), so phone and desktop match exactly.

## O1: Upstream `storeOrganize.ts`

- **Where:** `src/features/agents/store.ts:58`
- **Today (ours):** pins, custom groups and drag reordering were removed. `organize.ts` keeps only load, parse, prune and save, so work items can still read groups saved by older versions.
- **Upstream (388bc3935, #9184):** split `store.ts` into `storePersistence.ts`, `storeState.ts` and `storeOrganize.ts`. The last one holds exactly the actions we removed.
- **Interim:** `storeOrganize.ts` is not included. The other two modules are adopted, with our changes carried into them.
- **Options:**
  1. **Recommended.** Keep it removed. Future upstream edits to that file will show up as delete/modify conflicts, which you resolve by keeping it deleted.
  2. Re-add it and the helpers it needs, unused. Future diffs get smaller, but the code is dead and knip flags it.
  3. Move our load, prune and save glue into a small `storeOrganize.ts`. The file name then matches upstream's, but its contents differ completely.

## G2: Background-work icon on rows (upstream #8934)

- **Where:** `src/features/agents/AgentsView.tsx:491`, `src/features/agents/recovery.test.tsx:244`
- **Today (ours):** rows have no per-row status icon.
- **Upstream (7ab339a34):** a ready task with background work shows a "Running in the background" icon, and the status bar shows "N in background".
- **Interim:** the model helpers and the status bar part are kept. The row icon is not shown, and its single test assertion is replaced by the marker.
- **Options:**
  1. **Recommended.** Add an optional trailing cue to `SessionRow`/`SessionRowBody`, showing `backgroundTaskIcon` with the label and tooltip "Running in the background". It shows in the panel and the Sessions popup, and the assertion comes back.
  2. Show it in the status bar only.

## R1: Groups for our MCP tools in Settings › Exposed IDE Tools

- **Where:** `crates/ide-host/src/mcp/mod.rs:59`
- **Today (ours):** we added file_ops, terminal, branches, commit, push, comments, rename_session, workflow and browser tools to what used to be a flat list.
- **Upstream (a13405620, #8935):** tools are grouped in Settings, and each one can be turned off.
- **Interim:**
  - Files gets file_ops; Editors gets comments; Version Control gets branches, commit and push.
  - The new groups are Terminal, Sessions (rename_session and workflow) and Browser. Those names were already translated.
  - Our hidden tools stay hidden in the settings list too.
- **Options:**
  1. **Recommended.** Keep it.
  2. Put all our tools in a single "Agent Workbench" group. That needs new text keys and mixes unrelated tools.
  3. Leave the workflow tools out of the settings list.

## R2: Swarm agents on another machine versus our workbench mode

- **Where:** `crates/ide-agent/src/lib.rs:7212`
- **Today (ours):**
  - Claude sessions get an early session key, so their commands go to the Run window.
  - Claude sessions work through the IDE's own MCP server (the workbench profile).
- **Upstream (27b393d46):** a swarm member can run on another machine over SSH, where the IDE's sessions-only MCP server can't be reached.
- **Interim:** an agent on another machine gets no session key, no command routing and no workbench profile while it runs there. Swarm members always start with native tools.
- **Options:**
  1. **Recommended.** Keep it, and also skip the adopt step for remote tasks, so their saved profile stays unchanged.
  2. Forward the sessions-only MCP server over the swarm's SSH forward, so remote Claude members also work through the IDE. This is a larger feature.
  3. Don't allow a workbench task to move to another machine.

## C1: Model comparisons in the Agents panel (upstream #8925)

- Files: src/features/agents/AgentsView.tsx:86 (Node type, `groupChildren`, `ComparisonRow`), src/features/agents/Agents.module.css (`.detail` added back for the row's status text)
- Today (ours): the panel lists Sessions groups (Needs you, Running, Ready, Worktree removed, Not imported, Archived) of `SessionRow`s drawn by `SessionRowBody`. No pins, custom groups or per-row hover buttons (O1, A3).
- Upstream (40446dab3, #8925, parallel attempts / Compare Models): inside each section, the attempts of one batch (2+) are gathered into a "comparison" row (scale icon, title, "N running / needs input / Judging / Review ready", an Open Model Comparison hover button); attempts nest under it labelled by model, the judge last. Task rows of a batch also show the batch label and a scale hover button. Clicking the comparison row previews `ParallelComparisonEditor`; Enter opens it; its menu is `taskMenu(members)` (which now starts with Open Model Comparison).
- Clash: upstream built this on its old `Node` (pinned/custom/group/project/task) and on hover `rowButton`s, both of which ours replaced.
- Interim resolution: comparison is a third `Node` kind in our tree. `groupChildren` gathers a group's rows sharing a `batch.id` (2+) under one comparison node keyed by `comparisonRowKey(sg:<group>, batch)`; members are our `SessionRowBody` rows retitled to the attempt's model ("Judge · …" for the judge). Comparison rows are expanded by default and collapsible; click previews the comparison, Enter/double-click opens it, context menu is `taskMenu(members)`, selected comparison keys reach `focusedTaskListSelection` so `agents.openComparison` works from the list. No hover buttons (A3), no batch label / scale button on plain task rows (Open Model Comparison is in their menu). Members in different groups (one running, one ready) stay apart; a lone member shows as a plain row.
- Options:
  1. **Recommended.** Keep it as is. One row design; comparison reachable by click, Enter and menu.
  2. Keep a batch together regardless of status: place the comparison in the group of its most urgent member (Needs you > Running > Ready). Needs a pass over `sessionGroups` in `sessionsModel.ts`, and the Sessions popup would want the same.
  3. Add the attempt's model as a second-line cue in `SessionRowBody` (shared with the Sessions popup), instead of retitling member rows.

---

## Done during the merge (no decision needed)

- **A2:** upstream's `closeInline` was the same function as our `showTaskList`. The phone view now uses `showTaskList`.
- **Restricted Mode test:** our `vcs_same_repository` was missing from the VCS sweep, so the test failed already on `dogfood`. It is now swept and passes.
- **Plugin frame host test:** it was already failing on upstream main, because `FRAME_TAG` became a constant reference and the test still read it as a string. The test is fixed.
- **Locale catalogs:** 128 entries that neither side uses any more were removed.
- **Moved code:** every change of ours to `workbench/contributions.ts`, the agents `store.ts` and the editor context menus now lives in upstream's new modules. The step 2 commit message has the mapping.

### Second sync (117 upstream commits, through #9420)

- **Shared projects (upstream #9299)** are the base; our in-place checkout switching sits on it. A window switching checkout leaves the shared project; when it was the last window, the checkout is parked (open, no views) and comes back as it was. Terminals have upstream's per-window viewers and our output taps.
- **Code Vision:** upstream's Inheritors hint (#9219) replaces our "N implementations" hint and its setting `editor.inlay.codeVisionImplementations`.
- **Revision panes:** upstream's navigation (#9386) and our semantic colours both stay; our editor hook is renamed `revisionDocumentExtensions`.
- **Worktrees:** upstream's `CreateWorktreeOptions` takes our ticket folder and branch as `named`.
- **Composer:** ours is kept; it already says Steer for agents that take a message mid-turn, so upstream's two Queue tooltip keys were dropped.
