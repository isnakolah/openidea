# Upstream merge: design decisions

Branch `sync/upstream-2026-12-31` merges `l0ng-ai/openidea` main (9c416704d1, 668 commits since 99fed33709) into
`dogfood`. Cases from earlier syncs that are still open stay listed.
Wherever both sides changed the same behaviour, ours was kept. The cases below are the ones
that needed a decision. Each case has an interim resolution that compiles and passes the
tests, and each is marked in the code with `MERGE-DESIGN(<id>)`. Remove the marker when you
settle the case.

## Open

- **M11-A1 Chat tabs in the Agents window:** upstream (#15378) keeps every open conversation as a tab in its Agents tool window, draggable to and from the editor. It is built on upstream's `sessionLocation` and its own tool window, which we removed, so it is left out (our window shows one conversation under the list); `e2e/agentsDock.spec.ts` keeps our tests. Should open conversations become tabs, in a design of ours?
- **M11-A2 Files-to-review count:** upstream's status-bar item "N files to review" (#15384) is registered; it shows only while Review Edits in the editor has pending files and leads to the next one. Our "the top acts, the bottom tells" moved agent status out of the bottom bar. Keep it there, move it, or drop it?
- **M11-A3 Keep / Rollback per file in Changes:** upstream's Rollback… and Keep on each file header of a local task's combined diff, a Kept check in the tree, and folding of kept files (#15187) are wired into our Changes tab. Its warning when a rollback would discard another task's edits also guards the Shelf. Keep the per-file buttons?
- **M11-W1 New project on an SSH host:** upstream's "Create in:" choice (#14681: this computer, WSL, each SSH configuration) is ported into our `TemplatePane` as a row above Name, in the New Project window only. Keep it there, or move creating on a host under our Remote › SSH kind?

---

## Settled (2026-12-30)

- **M10-A1:** no Hide Edits. Upstream's "Hide Until the Next Message" stays out with its activity strip; `hiddenEdits.ts` and its test are removed.
- **M10-A2:** the Dock badge keeps upstream's waiting rule (`waitingTasks`); the Agents stripe keeps ours (`useAttentionCount`). The two numbers may differ.
- **M10-R1:** an elevated run starts in the project's own folder, also for a worktree task (upstream's `run_start_elevated`, without `place`).
- **M10-N1:** the template list stays this machine's for a WSL location; only the template form reloads for the distribution.
- **M10-N2:** while the location is on a WSL share, all of New Project's creation commands go to the distribution (upstream's routing).
- **M10-A3:** an event's own sound plays while the IDE has focus too (upstream); no OS notification while focused (ours).

## Settled (2026-12-25)

- **M9-R1:** an agent's context usage never shows an error: nothing when nothing is kept, otherwise the last kept details when a request fails.
- **M9-R2:** Optimize Prompt in plan mode also works for a Claude agent started without tools (plan is read-only there), not only next to Accept Edits.
- **M9-A1:** upstream's Sort By (Created / Updated) stays on the phone's task list only; the desktop Sessions list keeps its recency order. Upstream's desktop e2e spec `agentTaskListSort.spec.ts` is removed.

## Settled (2026-12-24)

- **M8-E1:** a clicked link goes to a consented plugin URL handler (only where the caller allows it), then the IDE's browser, then the default browser. Sign-in and OAuth pages (CLI sign-in, an agent's URL elicitation, the OpenIDEA account) always open in the default browser.
- **M8-E2:** our hover card stays; typo problems get upstream's typo icon, and the Python import statement shows in its documentation.
- **M8-R1:** a hook or `ask` rule that wants a call confirmed is asked, even for the IDE's edit and browser tools in Accept Edits.
- **M8-A5:** upstream's "Updated … ago" heartbeat also shows inside LiveStep.
- **Kept as merged:** M8-A1 (run summary without +/− or current step, with upstream's start time), M8-A2 (only uncommitted files and recorded edits are selectable in Changes), M8-A3 (our question buttons, with upstream's multi-line Other field), M8-A4 (no agents status-bar item; upstream's Send to Agent button is in), M8-F1 (file nesting on by default with the .NET rules), FE1 (C# leaves `}` to Roslyn's on-type formatting), FE2 (our endpoints gutter icon).

## Settled (2026-12-21)

- **Hand cursor (upstream #10860):** adopted. Our controls use the default arrow; the hand stays on
  links and clickable gutter icons. Ours on the allowlist: the session stream's live file link, the
  flow path link and the self-review gutter.
- **FE3:** SQL colours are ours: our `sql.*` ids and colours apply everywhere SQL shows, SQL in C#
  strings included. Upstream's SQL page adds only the ids we lack (alias, operator, …); its tests for
  Rider's injected-fragment colours were removed.
- **AG1:** on the phone, requests are answered in upstream's phone panel (#11699); the desktop keeps
  our `RequestDock`. The phone screens were upstream's design.
- **RB1:** upstream's tab hibernation (#10593) stays, except for a project with other checkouts open
  in the frame (`checkouts::others`), which is never hibernated.

## Settled (2026-12-17)

- **Q1:** our header meter stays. Opening its details reads the agent's usage limits again when the last report is stale (older than five minutes, or a window has reset), at most once per 30 seconds; the limit card goes once its window has reset. Upstream's composer meter, limit banner and Session Info limit rows stay out.
- **AD1:** our shelf stays; its changed-files list already had per-file Accept (worktree tasks) and Rollback, with upstream's actions and confirmations. Upstream's activity strip stays out.
- **DR1:** untitled drafts stay with the checkout they were made in: a window switching checkout parks them with the old one, and they come back when it is shown again (checked in the app). The open returns upstream's `carried_untitled` map.

## Settled (2026-12-16)

- **U1:** our header pill, meter and trace button open upstream's usage tab; the pill has no pressed state. Process rows also have upstream's count buttons (MCP, skills, memory, failed).
- **H1:** plugin hover documentation sits inside the hover card's documentation, below the entry's own.
- **A1, G2:** the session row has optional swarm and background cues, shared by the Agents panel and the Sessions popup; swarm members are indented under their coordinator.
- **DA1:** upstream's folded "Plan n/m" row, with our plan step bars in place of the todo icon.
- **UI1:** an agent's Markdown document opens in Read; the rule lives in the Markdown modes module.
- **R2:** a swarm member on another machine reaches the IDE's sessions-only MCP server through the swarm's SSH reverse forward (remote loopback only), with every IDE tool listed; edits and runs through those tools land in the local worktree. Remote members get no workbench profile or command routing, and keep their saved profile. If the forward fails, the member starts without the IDE's tools and the task shows one warning.
- **Kept as merged:** A3 (no hover Archive button), C1 (comparison rows), P1 (phone status groups), O1 (`storeOrganize.ts` stays deleted; resolve upstream edits to it by keeping it deleted), R1 (MCP tool groups).

## Done during the merge (no decision needed)

### Eleventh sync (668 upstream commits, through 9c416704d1)

- **Build:** upstream's Maven-beside-Gradle build, Maven offline mode and Maven goals before/after Build sit on our build orders; a worktree build clears nothing the window reported, and the goals and the workspace Maven build run only for the project's own folder.
- **Java launch and debug:** our worktree scope runs first; otherwise upstream's linked-workspace model. Upstream's `add_vm_options` rename and Unmute Breakpoints on Session Finish (a checkout switch still leaves sessions running).
- **Run:** upstream's one Stop per run also covers our runs without a tab here; Show Running List, Recent Tests, output filters, Show as JSON and same-named-configuration suffixes, with our places and meaning colours.
- **Agents:** `storeOrganize.ts` and `mcp/BackgroundStatus.tsx` stay deleted; upstream's composer resize, touch code-block buttons, Quote Selection on touch, screen-reader fix of the network-retry card and `store.ts` fixes are in; its file-summary strip stays out (AD1). A finished-turn popup is no longer closed by a status update while it is prepared, and the Agents window's not-imported scan always covers this project.
- **Remote and Welcome:** our `connectHandoff.ts` (no Connect window) with upstream's `~/.ssh/config` hosts; `ProjectsPage.tsx` stays deleted, upstream's Welcome changes moved to `ProjectPopup` and `projectMenu.tsx`.
- **Workbench:** upstream's two-way tool-window resize with our minimum widths; notification overflow drops only while a balloon stack shows, so the status-bar news queue keeps its items.
- **Editor:** `KEPT_VIEWS` stays 3 (ours, for memory); upstream's tests use the constant. Upstream's `LogPane` left the `@/ui` barrel; importers use `@/ui/LogPane`.
- **Styles:** selector lists that mixed `:has()` with other selectors are split into separate rules (upstream's `hasSelector` test).
- **Catalogs and capture:** stale entries removed, "New Group" added; eleven files with new popups listed in `capture/left-out.json`.

### Tenth sync (612 upstream commits, through 99fed33709; and dogfood's commits since 3adce6769a)

- **Text catalogs:** merged by a three-way JSON merge (ours wins where both changed). Upstream's new Italian catalog loses the 73 entries for UI we replaced; duplicate shapes `{changes} changes` and `{ordinary}, {conflicting}` dropped for ours.
- **Evals:** upstream removed the Java eval suite (`pnpm eval`, `evals/tsconfig.json`); `eval:flows` and its docs stay.
- **Build:** our `BuildOrder` carries upstream's reported-files tracking; `clear: None` keeps earlier diagnostics. A worktree build clears only the paths it was given.
- **Runs and debugging:** upstream's elevated Run and Debug sits beside our places and owners (`Entry` of an elevated run has them too); upstream's shared hot-swap targets carry our worktree place.
- **Agents:** upstream's `SubagentChip` (model, elapsed, Info, focus) draws our working-subagents rule (chips stay until the next message); background command output and the review store are in; Codex's Ask lock (#14445) reaches our mode menu.
- **New Project and Clone:** `cloneWindow.tsx` stays deleted; upstream's open-after-clone and GitHub-account fixes live in our Clone form. Upstream's WSL Browse is ported to our Connect form; upstream's Maven Parent picker and WSL share creation are in `TemplatePane`.
- **Version control:** upstream's lazy popups and moved modules carry our worktree and place additions (`BranchesPopup`, `BranchWidget`, `vcs/index.ts`); cherry-pick abort now asks first (upstream).
- **Semantic colours:** our lines-on-screen-first loading with upstream's slicing and decorate cache; an empty answer during a queued settle pass no longer recolours the whole file, and a language coloured by ranges no longer does a whole-file pass after each edit.
- **Output links:** our .NET `at … in <path>:line N` frames move into upstream's shared `platform/outputLinks.ts`; Python Console links stay one anchor under our output colours.
- **Endpoints window:** our Status filter, flows (`picked`) and the API Setup / Sign-In Profiles menu items move into upstream's `viewState.ts`.
- **Capture:** seven files with new upstream popups are listed in `capture/left-out.json` for later recipes.

### Ninth sync (240 upstream commits, through #13725; and dogfood's 148 commits since c9fdbe349)

- **New Project:** upstream's one-generator preset (.NET's Add New Project to a solution) lives in our `TemplatePane`; the dialog shows that form alone. Clone and Connect stay forms of New Project, not windows.
- **`.http` completion:** stays with `api/source/complete.ts`; upstream's live-template request context is kept, its separate method/script completion is not wired in.
- **HTTP execution:** our `trust_local` runs through upstream's streaming/history path (`execute_with_sink`); upstream's gRPC module is in. `e2e/httpEnvSource.spec.ts` keeps our `http_run` stubs.
- **Agents:** upstream's hidden agents show in our Sessions popup (`useVisibleProviders`); `NewTaskTitleItem.tsx` and `storeOrganize.ts` are gone, `taskListOptions.ts` keeps only the sort setting. Commit messages take upstream's agent-or-provider split, with our "Closes #n" line.
- **Agent session:** Claude Code's own worktrees show in our header (plain branch with Copy Branch Name, Worktree chip; "Not merged" only for ours). ChangesTab keeps our lead-row Ctrl+C and folder grouping, with upstream's worktree repository rows, read-only rows out of rollback, and inline review comments.
- **Agent context:** upstream's cached context with request tickets replaces our `{id}.context.json` side file (an old one is still deleted with its task).
- **Claude tools:** upstream's per-session working folder (`call_fields_in`, EnterWorktree/ExitWorktree); our IDE tools resolve paths against the project root.
- **Trust:** a worktree is trusted with its main project; otherwise upstream's nearest restricted folder or trusted location wins.
- **Git log repository:** upstream's canonical-path match and deeper-external-repository rule, with our worktree and factory-repository fallbacks.
- **What's New:** upstream's "block background requests" doesn't hide a dogfood build's built-in notes.
- **Links:** `openidea://open?…` goes through upstream's handler; our task, work and file links keep ours.
- **Smaller:** Menu hover uses `reachable` with upstream's keyboard rest; the toolbar label width is measured after the first paint, with our fit steps; the Windows frameless title bar gets upstream's hairline next to our `onFrame`; C#/Razor get upstream's source-generator args with our GC heap setting.

### Eighth sync (760 upstream commits, through #13403)

- **Lazy feature loading (upstream):** features activate after the first frame; ours are in upstream's staged list (`features/index.ts`, `features/phone.ts`) and its settings pages.
- **Read-only documents:** upstream's `fileReadOnly` is the file's own flag; ours adds held folders on top (`ownReadOnly`), so text typed before a folder was held still saves.
- **Diff viewer:** upstream's toolbar redesign (#12343), per-side find bars and gutter arrows; our rendered-Markdown diff turns the text-only controls off while it shows.
- **HTTP client:** upstream's cookie jar, `@timeout` and per-environment certificate check, with our `trust_local` and `@needs`/`@as`/`@flow` tags.
- **MCP trust:** upstream's multi-project `Call` (`call.require_trust()`); our worktree redirect and git guard stay in the run tools.
- **Token counts:** our `AgentTokens.total` (Factory usage) kept beside upstream's normalisation.
- **Links:** terminal and run links keep our `.NET :line N` suffix inside upstream's new patterns.
- **Test failure comparison:** upstream's stricter xUnit `Expected:`/`Actual:` pairing replaces ours, which paired lines that weren't next to each other.
- **Text catalog:** our "Signed in as {profile}" (HTTP client) uses upstream's "Signed in as {email}" entry; the catalog keys by shape.
- **Ctrl+C in the Changes tree:** copies the clicked row when it can't be selected (a commit's file, a folder), since only working files are selectable (M8-A2).
- **Lints:** the Rust 1.100 clippy lints upstream turned on are fixed in the Factory crates.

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

### Seventh sync (145 upstream commits, through #10955)

- **Session width (#10955):** upstream replaced the session's container queries with `data-narrow-<px>` attributes set from JavaScript. Our narrow-session rules (worktree chip as icon, project name hidden) moved to those attributes; 340px was added to `SESSION_WIDTH_BREAKPOINTS` for the project name.
- **Long sessions (#10921):** upstream's memoized `StreamRow` is the base; our live step (`LiveStep`) and Open Trace / count buttons pass through it. Upstream's plan progress on process rows (`planSteps`) is not taken (DA1 shows the plan in its own row).
- **Process rows:** the fold body is built only when open (upstream); our duration summary, count buttons and Open Trace stay.
- **Plan goal:** the plan's explanation shows in the folded Plan row's summary and above our steps.
- **Subagent cards:** our Task / Result switch stays; upstream's two folds are not taken.
- **Close guard:** upstream's release of this window's dirty buffers on Don't Save (shared projects) is added to our background-checkout flow.
- **Semantic tokens:** upstream's delta requests for full documents; our range requests stay.
- **Agents:** upstream's idle release setting (`agents.idleReleaseMinutes`) and Copy Session ID are taken; our side questions (`/btw`) stay.
- **Run widget:** ours; upstream's stop-menu fix (#10718) is in the Stop Process menu, with its test.
- **Locale catalogs:** merged per key; keys upstream removed and no code uses were dropped.

### Eighth sync (610 upstream commits, through #11916)

- **Agents:** our composer, shelf and Agents view are kept. Not taken: the activity strip's roll
  back / accept all (#11611, AD1), the composer meter (Q1), the inline question card, and groups
  (#11529, O1). Taken inside our design: mid-conversation Swarm (#11340), the Claude Code status line
  as the composer footer (#11890, off by default), attachments (#11644/#11646/#11651), typed model IDs
  (#11548), custom agent icons (#11551) and the taskbar flash (#10929). Steered messages wait in our
  queue. `NewTaskTitleItem.tsx` stays deleted; its icon change moved to our toolbar session widget.
  Attention notifications keep our rule: none while the IDE has focus.
- **Run output:** upstream's run-output handling (#11536) is the base; our per-window output end is
  a `WindowEnd` inside it, so reattach and mute behave as before.
- **Roslyn:** our new-file flow (check first, reload in bulk) with upstream's Unity rule (#11319)
  through `owning_projects`; upstream's Unity test was rewritten for our flow.
- **Window tabs:** dormant tabs and hibernation (#10592/#10593) with our checkouts (RB1).
- **Consoles:** upstream's log-level filter, fold-from-the-end, ANSI colour precedence, Compare with
  Clipboard and the paused-console fix (#11196) beside our ready-line mark, ask header and colours.
- **Run widget:** ours, as in the sixth sync; upstream's in-widget Stop button is left out.
- **Close guard:** upstream's "settle only this window's documents" (`ownDocumentsOnly`) is added to
  our close and leave paths.
- **Endpoints:** our flows tree with upstream's Expand / Collapse All; upstream's scratch Submit is not
  taken.
- **C# colours (fixes the sixth sync):** an imported scheme that sets its own colours no longer gets
  Rider's C# defaults where the scheme's colour applies (`withCustom`).
- **`nav.rs`:** removed; upstream moved `cucumber_sources` to `ide-host::ops::bdd`.
- **Locale catalogs:** merged per key; text no source uses was removed, and "Switch to {checkout}"
  folded into "Switch to {name}".
