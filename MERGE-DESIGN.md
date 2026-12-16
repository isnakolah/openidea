# Upstream merge: design decisions

Branch `sync/upstream-2026-12-16` merges `l0ng-ai/openidea` main (bc901c3b0, through #10690) into
`dogfood`. Cases from earlier syncs that are still open stay listed.
Wherever both sides changed the same behaviour, ours was kept. The cases below are the ones
that needed a decision. Each case has an interim resolution that compiles and passes the
tests, and each is marked in the code with `MERGE-DESIGN(<id>)`. Remove the marker when you
settle the case.

| Id  | Topic                                                     | Interim                                                    | Recommended                      |
| --- | --------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------- |
| R2  | Swarm agents on another machine versus our workbench mode | Remote agents get no workbench and no command routing      | Keep it, and skip the adopt step |
| DR1 | Untitled drafts when a window switches checkout           | Drafts stay with the parked checkout and come back with it | Keep it; check in the app        |

---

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

## Settled (2026-12-16)

- **U1:** our header pill, meter and trace button open upstream's usage tab; the pill has no pressed state. Process rows also have upstream's count buttons (MCP, skills, memory, failed).
- **H1:** plugin hover documentation sits inside the hover card's documentation, below the entry's own.
- **A1, G2:** the session row has optional swarm and background cues, shared by the Agents panel and the Sessions popup; swarm members are indented under their coordinator.
- **DA1:** upstream's folded "Plan n/m" row, with our plan step bars in place of the todo icon.
- **UI1:** an agent's Markdown document opens in Read; the rule lives in the Markdown modes module.
- **Kept as merged:** A3 (no hover Archive button), C1 (comparison rows), P1 (phone status groups), O1 (`storeOrganize.ts` stays deleted; resolve upstream edits to it by keeping it deleted), R1 (MCP tool groups).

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
