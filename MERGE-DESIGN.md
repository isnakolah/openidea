# Upstream merge: design decisions

Branch `sync/upstream-2026-12-16` merges `l0ng-ai/openidea` main (bc901c3b0, through #10690) into
`dogfood`. Cases from earlier syncs that are still open stay listed.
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
| DA1 | Plan entry in the session stream (upstream folded row)    | Upstream's folded "Plan n/m" row with our step markers inside            | Keep it                          |
| DR1 | Untitled drafts when a window switches checkout           | Drafts stay with the parked checkout and come back with it               | Keep it; check in the app        |
| UI1 | First view of an agent's Markdown vs Default view mode    | An agent's document opens in Read whatever the setting says              | Keep it; move the rule to modes  |
| U1  | Session usage: inline inspector vs usage tab (upstream)   | Our header pill, meter and trace button open upstream's usage tab        | Keep it; check the pill's label  |
| H1  | Plugin hover documentation (#10339) vs our hover card     | Plugin sections are appended below the card                              | Give the card a plugin slot      |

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

## Agents design cases (third sync)

## DA1: Plan entries in the conversation

- Files: src/features/agents/session/toolEntries.tsx:745 (`PlanEntry`), src/features/agents/session/messages.tsx:216, src/features/agents/session/planEntry.test.tsx:41
- Today (ours): 904aed19a shows a plan as `PlanSteps` (ring for steps to come, current one marked, check when done, joined by a line). In the conversation a plan entry is always expanded under a "Plan" title; the composer's plan strip has a progress ring and the same steps.
- Upstream (43d822319, #9597): a plan update joins the surrounding process run (`conversationRows.ts`), shown as a collapsed "Plan n/m · current step" fold row (`PlanEntry`) whose body is `PlanList` (check / step-active / step-pending icons). The open state follows the plan between standalone and grouped rows (`foldId plan:<index>`).
- Clash: two designs of the same plan view; the run grouping needs a fold row inside `ProcessRun`, which our always-expanded block doesn't fit.
- Interim resolution: upstream's `PlanEntry` fold row everywhere (standalone and inside runs), body is our `PlanSteps`; `PlanList` and its CSS (`planList`, `planItem`, `planStep*`, `planDone`, `planCurrent`) dropped; the composer drawer keeps ours. Our `.plan`/`.planTitle` CSS removed as unused. Upstream's icon test replaced by one that checks PlanSteps' marks. The `step-active`/`step-pending` icons upstream added stay registered but unused.
- Options:
  1. **Recommended.** Keep it: upstream's placement fixes split process runs, and the steps look like ours everywhere.
  2. Same, but put our `PlanProgress` ring in the fold row in place of the todo icon, so the row matches the composer strip.
  3. Show a standalone plan expanded (ours) and only fold it inside a run; the plan then jumps from open to closed when a tool call follows.

## DR1: Untitled drafts when a window switches checkout (parking)

- Files: crates/ide-host/src/warm.rs (`leave_for_open`, `unpark_project`), crates/ide-host/src/project.rs (open_project_with_untitled: join path and the late "source keeps its documents" spot)
- Today (ours): on a checkout switch the window's untitled drafts were copied at the start of the open (`carried` = current project's untitled buffers) into the next project, and the parked checkout kept its own copy too. Parking happened before the new project was built.
- Upstream: #9749 (498925d98) — drafts _move_ only with a project's last view (`close_project_for_switch` fills `carried`), the destination gives a colliding key the next free `Untitled-N` instead of overwriting, and the open returns `carried_untitled` (old key → new key) so the frontend renames tabs; a missing entry means "the source project kept the draft". The source project is now closed only after the destination's fallible setup succeeded.
- Clash: with upstream's rename-on-collision, our copy-on-switch would make a new `Untitled-2/3/...` each time a window switches back to a parked checkout (the parked one still holds the same key).
- Interim resolution: `Host::leave_for_open` parks on a switch (drafts stay with the parked checkout, not carried; the frontend drops those tabs and they come back when the checkout is unparked) and otherwise calls upstream's `close_project_for_switch`. It runs at upstream's late spot (after destination setup), in the join path, and in `unpark_project`, which now returns `OpenedProject` with the `carried_untitled` map.
- Options:
  1. (Recommended) Keep the interim: drafts belong to the checkout they were made in, consistent with upstream's "move, don't copy". Check in the app that the parked checkout's draft tabs reopen after switching back (frontend per-checkout tab memory).
  2. Move drafts with the window on a switch too: before parking, take the untitled buffers out of the parked project (close them there) and carry them. Drafts follow the window like before, without duplicates.
  3. Old copy behaviour with an "overwrite if same key" restore in `Documents` (a new API next to `restore_untitled_buffer`).

---

## UI1: First view of a Markdown document an agent wrote vs the Default view mode setting

- Files: src/features/viewers/markdown/MarkdownEditor.tsx:203 (mode, pin effect)
- Today (ours): 60d5f880d — a Markdown file an agent wrote (AGENT_FILE_DECORATIONS) opens in Read (Preview Only); the user's own files open in the layout chosen last. Done through an `initial` argument to `pin` in layoutModes.ts.
- Upstream: b8ffbd330 (#9868, TipTap Live Preview) adds the `markdown.defaultViewMode` setting ("remember" or a fixed mode: editor / split / live / preview) and moves pinning into modes.ts (`pinMarkdownMode(tabId, path)`, `releaseMarkdownMode`, `resolveMarkdownMode`), which no longer uses `layoutModes.pin`.
- Clash: two rules for a tab's first view. With a fixed default (e.g. Editor Only), should an agent's document still open in Read?
- Interim resolution: ours wins. While the tab has no entry, an agent's document shows Preview Only; the pin effect writes "preview" for that tab before `pinMarkdownMode`, so `resolveMarkdownMode` treats it as an explicit choice (it is dropped on close by `releaseMarkdownMode` when the default is fixed). Our `pin(tabId, initial?)` stays in layoutModes.ts (now generic), though Markdown no longer calls it.
- Options:
  1. **Recommended.** Keep it: Read is the point of an agent's document, and the user can still switch. Move the agent rule into modes.ts (`pinMarkdownMode(tabId, path, initial?)`) so MarkdownEditor doesn't write the store itself, and drop the unused `initial` from layoutModes.ts (knip may flag nothing, but it is dead).
  2. The setting wins when it is fixed; agent documents open in Read only under "remember".
  3. Add "Agent documents open in Read" as its own option next to Default view mode on the Markdown settings page.

## U1: Session usage: our inline inspector controls vs upstream's usage tab

- **Where:** `src/features/agents/SessionEditor.tsx` (`onToggleUsage`, `onOpenUsageFacet`, `onInspectTurn`), `src/features/agents/session/ProcessRows.tsx`
- **Today (ours):** the session header has a "Session Usage" pill (`aria-pressed`) that toggled the Session Usage & Trace Inspector beside the conversation; the status meter opened it on a facet; a process row's trace button opened it on that turn. Our process rows say duration, MCP servers and skills in one muted line, with "n failed".
- **Upstream (2853fab44, "open turn traces in a dedicated session usage tab"):** the inspector becomes its own editor tab (`agent-usage:<task>`); the header shows an icon button, process rows get per-facet stat buttons (MCP, skills, memory, failed) that open the tab, and replies get "View Trace". The inline grid and `toggleInspector` are gone.
- **Clash:** the panel our pill toggled no longer exists; upstream's process-row stats replace our row layout.
- **Interim:** our header, pill, meter and process rows are kept. They now open upstream's usage tab (`openSessionUsage`): the pill opens it on the session, the meter on a facet, the trace button on the turn. The pill no longer shows as pressed. Upstream's tab, `agents.showUsage` and View Trace are taken.
- **Options:**
  1. **Recommended.** Keep it, and drop the pill's pressed state (it opens a tab now, like the Changes tab).
  2. Take upstream's process-row stat buttons as well.
  3. Bring the inline inspector back (revert upstream's change to the observability files).

## H1: Plugin hover documentation (upstream #10339) and our hover card

- **Where:** `src/editor/lsp/hover.ts` (`MERGE-DESIGN(H1)`), `src/editor/lsp/theme.ts`
- **Today (ours):** the hover is our card (`mountHoverCard`): documentation, problems, usages, history and quick-fix slots.
- **Upstream (#10339):** plugins append Markdown documentation to a hover asynchronously (`appendHoverDocumentation`), as sections after upstream's plain documentation view.
- **Clash:** our card has no slot for appended sections, and it clips its own overflow (`overflow: hidden`, max 520px).
- **Interim:** the sections are appended after the card in the hover popup, with upstream's style (top border, own scroll, max 11rem). Not checked in the app; a long card may push them out of view.
- **Options:**
  1. **Recommended.** Give `HoverCard` a slot for plugin documentation under its documentation tab.
  2. Keep them below the card, and let the popup scroll as a whole.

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

### Third sync (416 upstream commits, through #10080)

- **Task organization sync (#9947):** pins, groups and ordering stay out (O1); the read-state sync between desktop and phone is kept.
- **External sessions:** a session in use that its agent can't fork (`forkable: false`) is imported instead of forked. Upstream's history-popup paging is not taken (we replaced that popup).
- **Settings pages:** Azure DevOps and Jira now register through `deferredSettingsPages`, like GitHub, so the phone and the Settings window get them without starting those features.
- **Checkout parking** works with upstream's close-after-open and draft moving (#9749) through `Host::leave_for_open` (DR1).

### Fourth sync (87 upstream commits, through #10213)

- **Markdown view:** upstream's Live Preview (#9868) is a fourth entry of our single view menu, hidden for MDX; upstream's Default view mode setting applies, except for an agent's document (UI1). Upstream's tests that clicked separate layout buttons now use the menu.
- **Session stream:** upstream's per-chunk performance work (#10050) is the base; our live step, turn summary and Trail view sit on it. The usage inspector opens from the header meter, since our composer has none.
- **Prompt rewrites (#10006):** our Sessions list leaves quiet tasks out, like upstream's task list.
- **Build problems:** upstream's general `build_problems` replaces our Xcode-only field.
- **Tool calls:** IDE tool calls also carry upstream's attribution. Our `surface` field is a thin box so `AgentEvent::Entry` stays within clippy's size bound.

### Fifth sync (92 upstream commits, through #10364)

- **Rule from now on:** our designs and flows are canon. Upstream supplements them; a replacement is taken only when it is a major improvement, and only after asking.
- **Close guard (fixes the fourth sync):** a background checkout's runs are again left out of the leave prompt when another window keeps the project. Upstream's lazy "is it shared" check stays: it now also counts the background checkouts' runs. A test covers both.
- **Question context (was FE1):** upstream's Markdown (#10256), with its inline code as our branch and path chips.
- **Edit cards:** upstream's per-file card (#10353) with our outside-commit mark; the card was upstream's design before.
- **Diffs:** upstream's preview budget counts lines; our old/new texts stay on every diff for Follow.
- **Subversion (#9636):** our two Git-only callers of `read_changes` use the new working-copy form.

### Sixth sync (173 upstream commits, through #10690)

- **Run widget:** our fixed-width control is kept. Upstream's Flutter device target (#10632) is taken; its count of a process with an attached debugger once (#10390) moved into our process list (`runProcesses`), with upstream's test adapted.
- **Line inlays and review (#10520):** upstream moved `lineInlays`, `reviewGutter` and the review components to `src/workbench/review/`; our per-owner inlays (`defineLineInlays`) moved with them. `inlineReview` and `ReviewInlays.effects` take an owner, so GitHub review mode keeps its own inlays beside comments.
- **Markdown:** upstream's draft editor (#10551) works beside our view menu and Read view. Our fix for a clipped revealed heading moved into upstream's `previewGeometry.ts` (#10313).
- **Edit cards:** upstream's `EditCards` (#10428, closed by default, remembered folds) with our outside-commit mark.
- **Conversation rows:** upstream's command-written diff previews (#10428) with our hidden workflow calls.
- **Turn rail:** upstream's outline popover (#10280) replaces the windowed rail, which was upstream's design before.
- **Commit message:** upstream's file-name completion (#10563) in our message-feedback layout.
- **New Task settings per project (#10544):** upstream's tests for pins and groups are left out (O1).
- **Tab titles:** upstream's per-view title (`editorTabViewTitle`) before our `tabName`.
- **language= comments (#10414):** upstream's tests expect our SQL keyword tag (`sqlKeyword`) for SQL; JPQL keeps `t.keyword`.
- **`organizationSync.ts`:** stays deleted; nothing imports it.
- **`src/bindings.ts`:** merged by hand; regenerate it with `pnpm gen:bindings` after the first build.
