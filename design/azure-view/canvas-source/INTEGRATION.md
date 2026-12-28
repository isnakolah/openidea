# Azure in OpenIDEA: the integration map

- Paths start at the repo root. `F/` is short for `src/features/`, `AZ/` for `src/features/factory/azure/`, `WB/` for `src/workbench/contributions/`.
- **°** after a name means **proposed**: it is not in the code. No mark means it exists today.
- The Azure view has **no context menu today**. Its changes are buttons on pages. In Part 3, a label without ° is a change or a way out that exists as a button; its place in a menu is new.
- Labels are written exactly as they must appear.

## Part 1: What OpenIDEA has
### 1.1 The Work tab and its views
| Name on screen | What it is | Defined in |
| --- | --- | --- |
| Work | The factory's one editor tab (`factory.board`, ⌘1). Its first row holds the views; the shown view puts its own controls in that row | `F/factory/board/activate.ts:97`, `board/Board.tsx` |
| Board, Standup, Design, Browser, Factory, Azure | The views, in this order. "Factory" has the id `health` | `F/factory/board/workViews.ts:14` |
| How a view is added | `registerWorkView({ id, dot?, tone?, count?, tip?, render })`. `dot` is an amber dot with a tooltip (`tone: "info"` makes it blue); `count` is a number on the tab | `workViews.ts:27`, `:48` |
| Card; Card's Azure chip | Status, name, chips. Arrow keys move between cards, Enter opens, Shift+F10 or the menu key opens its menu. **Chip:** mark and furthest environment ("nonprod"). A press shows the change in the band | `board/Card.tsx`, `board/Board.tsx:377`; `AZ/AzureChip.tsx`, used in `Card.tsx:446` |
| Live in Azure (the band); Done column, closed | A panel under the board for one card: stages, then the tabs Map, Requests, What it changed, Test it here, Config and secrets, and "Right now" at the side. **Done column:** counts of its releases that fail or wait | `AZ/LiveBand.tsx:211`; `AZ/band/DoneRailNews.tsx` |
| Task page | Overview, then the tabs Changes, Checks, Flows, Delivery, Usage. A tab has a small count and turns red when something failed | `F/factory/task/taskViews.ts:8` |
| Delivery | Where it runs (stages), Gates, Runs for this ticket. Only for a merged change | `AZ/DeliveryPage.tsx`, `AZ/deliveryView.ts` |
| Ticket page | The Jira ticket; opened with `factory.ticket.open` | `F/factory/task/TicketPage.tsx`, `task/activate.ts:167` |
| What waits | One row each over the Lead's message box; can be put off when it does not block. Azure adds approvals, fired alerts and roles ending within 15 minutes | `board/waits.ts:121`, `board/Dock.tsx`, `AZ/waits.ts` |
### 1.2 The Lead and the agents
| Fact | Defined in |
| --- | --- |
| The Lead talks in the **Agents** tool window (id `agents`, docked **right**, 400 wide, never under 280), on the row named **Lead** | `F/agents/index.ts:357`, `F/factory/place/source.tsx:107` |
| `askLeadAbout({ label, text, task?, what? })` opens that window, puts `label` as a quote over the message box and the caret in it. The next message carries `text`. **Nothing is sent until the user presses send** | `F/factory/board/leadAsk.ts` |
| `LeadNote`: one message of the Lead on a page (face, "Lead", time, "about …", text, its proposed buttons, then "Ask the Lead about this") | `AZ/parts/LeadNote.tsx` |
| "Write to the Lead" is `factory.message`, ⌘L (not while an editor or an ordinary session has focus) | `board/activate.ts:322` |
| The card's menu says "Ask the Lead About ORD-812" with ⌘L beside it | `board/menu.ts:184` |
### 1.3 Tool windows
Registered with `registerToolWindow` (`WB/registry.ts:192`). Each gets the action `toolwindow.<id>` (`src/workbench/toolwindows/actions.ts:220`). Header 40 px, title, then content tabs, then actions and "⋮". Stripe button: icon over an 11 px label.

| Title | Id | Side | macOS | Defined in |
| --- | --- | --- | --- | --- |
| Project | `project` | left | ⌘1 (Work takes it in a factory project) | `F/project-tree/index.ts:399` |
| Commit (tabs Commit, Shelf, Stash) | `commit` | left | ⌘0 | `F/vcs/index.ts:197` |
| Azure DevOps Pull Requests | `azureDevOpsPullRequests` | left | | `F/azure-devops/index.ts:146` |
| Pull Requests; GitHub Issues; GitHub Actions (bottom) | `pullRequests`; `githubIssues`; `githubActions` | left | | `F/github/index.ts:398`, `:431` |
| Structure; Bookmarks; Find (bottom) | `structure`; `bookmarks`; `find` | left | ⌘7; ⌘2; ⌘3 | `F/search/index.ts:248`, `:275` |
| Git (tabs Log, Console, Worktrees…) | `git` | bottom | ⌘9 | `F/vcs/vcsToolWindow.ts` |
| Terminal | `terminal` | bottom | ⌥F12 | `F/terminal/index.ts:230` |
| Run; Debug | `run`; `debug` | bottom | ⌘4; ⌘5 | `F/run/index.ts:845`, `F/debugger/index.ts:118` |
| Problems; Find Usages | `problems`; `usages` | bottom | ⌘6; ⌥F7 opens it | `F/code-insight/index.ts:116`, `:127` |
| Services (Docker, run configurations, Database, HTTP Client) | `services` | bottom | ⌘8 | `F/services/index.ts:89` |
| Build; API Runs; Database Output | `build`; `api-runs`; `databaseOutput` | bottom | | `F/build/index.ts:103`, `F/http-client/api/activate.ts:191`, `F/database/index.ts:97` |
| Network; Console (of the built-in browser) | `browserNetwork`; `browserConsole` | bottom | | `F/browser/index.ts:422` |
| Agents | `agents` | right | | `F/agents/index.ts:357` |
| Database; Endpoints | `database`; `endpoints` | right | | `F/database/index.ts:194`, `F/http-client/index.ts:184` |
| Notifications | `notifications` | right | | `src/workbench/activate.ts:197` |
| Documentation; Hierarchy; Comments | `documentation`; `hierarchy`; `comments` | right | | `src/editor/lsp/index.ts:269` and others |

The browser is **not** a tool window: it is editor tabs plus Work's Browser view. There is **no Azure tool window**, and the designs should not need one.
### 1.4 The editor
| Surface | Look and behaviour | Hook |
| --- | --- | --- |
| Gutter marks | An icon beside the line number: run ▶, change bars, coverage. Hand cursor, a click acts or opens a small menu | `gutterLaneMarkers` `src/editor/api.ts:584`; to copy: `F/run/terraformGutter.ts`, `F/coverage/gutter.ts` |
| Hover card | One card, fixed order: header, problems, signature, documentation, meta, actions, footer. Empty parts are left out | `src/editor/lsp/HoverCard.tsx`; a feature adds Markdown with `CONTRIBUTED_HOVER` `api.ts:695` |
| Config-like hover to copy | `{{name}}` in a request file: its value and where it comes from | `F/http-client/api/source/hover.ts` |
| Lens (Code Vision) | A small grey line **above** a declaration ("3 usages"); each part can be clicked and have an icon | `codeLenses` `api.ts:1017`, type `CodeLens` `:995` |
| Inlay hints; Inline blame | Small grey text inside the line. **Blame:** grey text at the end of the caret's line | `src/editor/lsp/inlay.ts`; `F/vcs/inlineBlame.ts` |
| Show Context Actions (⌥↩) | List popup at the caret with a bulb; fixes first | `intentionProviders` `api.ts:800`, `quickFixProviders` `:785` |
| Problem marks; Banner | Squiggle, stripe mark, a line in the hover card. **Banner:** one row above the text: icon, sentence, links at the right | `problemProviders` `api.ts:747`; `registerEditorBanner` `WB/editor.ts:1042` |
| Diff; Own editor kinds | Side by side or unified, in an editor tab, with comment threads. **Own kinds:** a tab that is not text (the Work tab, a pull request) | `WB/diffViewer.ts:145`; PR diffs `F/azure-devops/pr/diff.tsx`; `registerEditorKind` `WB/registry.ts:196` |
| Go to / usages from a feature | A feature can add Find Usages results and Related Symbol targets | `src/editor/refactorProviders.ts:33`, `src/editor/relatedProviders.ts:29` |
### 1.5 Search, actions, keys
| Surface | Facts | Defined in |
| --- | --- | --- |
| Search Everywhere (⇧⇧) | Tabs All, Classes, Files, Symbols, Endpoints, Actions, Text, then added categories (the factory adds **History**). Tab and arrow keys; a footer line about the selected row | `F/search/everywhere/model.ts:41` |
| A result row | 16 px icon, name with the matched letters in accent, grey location beside it or at the right. An action row has its shortcut after the name and its category at the right | `F/search/everywhere/SearchEverywhere.tsx:1020-1260` |
| Adding a tab | `registerSearchCategory`: a row carries only a title and a description today, and added tabs are **not** mixed into All | `WB/shellServices.ts:592`; to copy: `F/factory/manage/activate.ts:94` |
| Find Action (⇧⌘A) | Search Everywhere on its Actions tab. Every registered, not hidden action is there | `F/search/index.ts:401` |
| Actions | Id is dotted and stable: `area.thing.verb` (`vcs.log.copyRevision`). Title Case; "…" when it asks for more; a toggle shows a switch. `hidden` for actions that need an argument | `src/platform/actions.ts:28` |
| Default keys | One file per keymap; the default is IntelliJ macOS | `src/platform/keymaps/intellij-macos.ts` |
| Context keys | `factoryOpen`, `projectOpen`, `editorFocus`, `terminalFocus`, `toolWindowFocus`, `treeFocus`, `azureDevOpsRemote`, `activeToolWindow`… used in `when` | `src/platform/context.ts` |
### 1.6 Menus, popups, notices, dialogs
| Surface | Facts | Defined in |
| --- | --- | --- |
| Context menu | `showContextMenu(at, items, { title? })`. 24 px rows, icon column at the left, label, shortcut flush right in the key font, "›" for a submenu, 1 px line between groups, 10 px corners, popup shadow. Headers are 11 px grey; a title is 600 weight and stays | `src/ui/Menu.tsx:47`, `:1020`, `Menu.module.css` |
| In a menu | Type to filter; arrows move, → opens a submenu, ↩ runs, Esc closes and gives the focus back. A disabled row is grey; with a reason it can be reached and says why in a tooltip. Things that do not apply are left out, not greyed | `Menu.tsx:211`, `:345` |
| Naming | Title Case. "…" when the row opens a dialog or asks first ("Rename…"). Submenus are "New", "Go To", "Open In", "Refactor" | `F/project-tree/contextMenu.ts`, `src/editor/core/contextMenus.ts` |
| By keyboard | Shift+F10 or the menu key, handled by each view. `edit.showContextMenu` ("Show Context Menu") does it at the focus; it has no default key because Shift+F10 is Run in other keymaps | `src/editor/core/actions.ts:2502` |
| Groups others can add to | `editor`, `projectView`, `editorTab`, `changes`, `gitLogChanges`, `problems`, `searchResults`, `editorGutter`, `openIn`, `copyPath`… | `registerMenuGroup` `WB/menus.ts:93`, `:200` |
| Status bar | 32 px (24 compact). Left: place or breadcrumbs, messages. Right, factory: **Needs You** ("2 need you"), **Team**, **Factory limits**; then branch, line and column, encoding… Right-click hides or shows items | `registerStatusItem` `WB/registry.ts:193`, `F/factory/board/activate.ts:133` |
| Balloons; Notification groups | At most 3, bottom right. Level icon, title, body, action links, then "Don't Show Again". Warnings and errors stay until closed. **Groups:** System Messages, Language Servers, Version Control, Run and Debug, External Tools, Terminal… No Azure group yet | `src/workbench/Notifications.tsx:21`, `WB/shellServices.ts:38`; `src/workbench/notificationStore.ts:41` |
| Notifications window | The log of all of them, by time | `src/workbench/activate.ts:197` |
| Dialog; Popup, tooltip | A window look without dimming; buttons at the right, Cancel then the default. **Popup:** 8 to 10 px corners. Tooltip after 600 ms, 6 px corners, can carry a shortcut; shows a clipped text in full by itself | `src/ui/Dialog.tsx:351`; one field: `promptInput` `src/workbench/inputDialogs.tsx:158`; `src/ui/Popup.tsx`, `src/ui/Tooltip.tsx` |
| **Azure's confirm** | Title = what it does. "This changes prod." when so (then Cancel has the focus). The exact command with a copy icon. "To take it back:" with the undo command. Buttons **Cancel**, **Run in Terminal** | `AZ/parts/Confirm.tsx` |
| The same for a request `az` cannot make | Method, address, body; buttons **Cancel**, **Send Request**; an error stays in the dialog | `Confirm.tsx` (`askFirstToSend`) |
### 1.7 Services one feature uses of another
| Need | Call |
| --- | --- |
| Open a file at a line; show a tool window | `editorService().openFile(path, …)` (`WB/editor.ts:780`); `toolWindowService().show(id)` (`WB/shellServices.ts:16`) |
| Notify | `notifications().notify({ level, title, body, actions, key, group })` (`WB/shellServices.ts:38`) |
| Run a command in a terminal tab | action `terminal.runCommand` with `{ program, args, name, cwd, keepOpen }` (`F/terminal/index.ts:410`). In a folder: `terminal.openAt` |
| A query console; a new request | `maybeDatabaseService()?.openConsole(id)`, `openConsoleWith(id, sql)`: filled in, not run (`WB/services.ts:182`); `http.newRequest` with `{ text }` (`F/http-client/index.ts:364`) |
| A commit; a pull request in its own tab | `vcs.showCommit` (`F/vcs/actions.tsx:1416`); `azureDevOps.pullRequest.open` (`F/azure-devops/pr/actions.ts:46`) |
| A task; a ticket | `factory.task.open`; `factory.ticket.open` (`F/factory/task/activate.ts:116`, `:167`) |
| Links in console text; take over a web link | `setConsoleLinks` (`WB/shellServices.ts:428`); `registerUrlHandler({ hosts, open })` (`src/platform/openUrl.ts:43`), used by plugins only. Other links open in the **IDE's** browser first |
### 1.8 Run, data, HTTP, project
| Surface | Facts | Defined in |
| --- | --- | --- |
| Run toolbar | In the title bar at the right: configuration chooser, Run ⌃R, Debug ⌃D, Stop ⌘F2 | `F/run/RunWidget.tsx`, `ConfigChooser.tsx` |
| Run/Debug Configurations | Dialog with fields, environment variables, `.env` files, before-launch tasks | `F/run/EditConfigsDialog.tsx:516`, `ConfigForm.tsx` |
| Attach, traces | "Attach to Process…" `debug.attachToProcess`; "Analyze Stack Trace or Thread Dump…" turns frames into links | `F/debugger/actions.ts:1382`, `F/run/stackTrace.tsx:253` |
| Data sources | Tree in Database. "New Data Source…" `db.newDataSource`. A source has a colour and a Read-only box. No Entra sign-in | `F/database/index.ts:501`, `SourceDialog.tsx` |
| Endpoints; HTTP environments | The project's routes, requests and flows, with "Search endpoints and flows". **Environments:** `http-client.env.json` and `http-client.private.env.json`; a chooser over the request with "No Environment" | `F/http-client/endpointsWindow/EndpointsView.tsx`; `F/http-client/editor.tsx:288` |
| Project tree; Languages | Rows can have a colour, grey suffix, badge, icon, tooltip, dimming; can pass up to folders. **Languages:** Terraform and YAML are known. **Bicep has no language file** | `setFileDecorations` `WB/fileDecorations.ts:25`, `:78`; `languages/` |
### 1.9 Shortcuts a menu carries (macOS default keymap)
| Action | Key and id | Action | Key and id |
| --- | --- | --- | --- |
| Open the row | ↩, the view | Context menu | ⇧F10 or the menu key, each view |
| Jump to Source | F4 or ⌘↓, `view.jumpToSource` | Show Context Actions | ⌥↩, `code.showIntentions` |
| Copy | ⌘C, the view (`project.copy` in the tree) | Quick Documentation (hover card) | F1, `code.quickDocumentation` |
| Copy Reference | ⌥⇧⌘C, `editor.copyReference`, `db.copyReference` | Copy Path/Reference… | ⇧⌘C, `editor.copyPathReference` |
| Find Usages | ⌥F7, `find.usages` | Compare With… | ⌘D, `project.compareWith` |
| Refresh | ⌘R, `db.refresh`, `vcs.log.refresh`, `azureDevOps.pullRequests.refresh` | Open in Terminal | no key, `terminal.openAt` |
| Rename… | ⇧F6, `refactor.rename` | Delete… | ⌫ or ⌘⌫, `project.delete` |
| Search Everywhere | ⇧⇧, `navigate.searchEverywhere` | Find Action | ⇧⌘A, `navigate.findAction` |
| Recent Files | ⌘E, `navigate.recentFiles` | Back, Forward | ⌘[, ⌘], `navigate.back`, `navigate.forward` |
| Write to the Lead | ⌘L, `factory.message` | | |

## Part 2: What the Azure view already wires
### 2.1 Registered actions
Only these four are in Find Action today (category "Software Factory", `when: factoryOpen`, `AZ/activate.ts`): `factory.azure.open` "Show Azure"; `factory.azure.settings` "Azure Settings"; `factory.azure.pause` "Pause Reading Azure" (toggle); `factory.azure.refresh` "Read Azure Again".
### 2.2 Changes
All go through `askFirst`, run in a terminal tab as the user, and never on their own. In `AZ/plans.ts` down to `acrPurge`; then `AZ/ops/plans.ts` (`silence`, `unsilence`, `copyRule`), `AZ/resources/plans.ts` (`container…`, `pg…`) and `AZ/band/plans.ts` (the last two).

| Builder | Command shape | Undo shown |
| --- | --- | --- |
| `azLogin` | `az login --tenant` | no |
| `trafficSet` | `az containerapp ingress traffic set --revision-weight a=90 b=10` | yes: the split before |
| `configSet` | `az appconfig kv set` (a secret-looking value shows as dots) | yes: old value, or delete when new; none for a secret |
| `revisionRestart`; `configRestore` | `az containerapp revision restart`; `az appconfig kv restore --datetime` | no |
| `alertAcknowledge`, `alertClose` | `az rest --method post …/changestate` | yes: back to New |
| `pimActivate`, `pimExtend`, `pimDeactivate`; `approve`, `reject` | `az rest --method put …/roleAssignmentScheduleRequests`; `… patch …/pipelines/approvals` | no |
| `runPipeline` | `az rest --method post …/pipelines/<id>/runs` (a branch, or a commit) | no |
| `cancelRun`; `retryStage` | `az rest --method patch …/builds/<id>`; `…/stages/<stage>` (failed jobs, or all) | no |
| `acrPurge` | `az acr run --cmd "acr purge …"`; a dry run always first | no |
| `silence`; `unsilence`; `copyRule` | `az monitor alert-processing-rule create`; `… delete`; `az rest --method put …` (the rule, for another environment) | yes: delete it; no; yes: delete it |
| `containerConsole`; `containerLogsFollow` | `az containerapp exec --command sh`; `az containerapp logs show --follow` | not needed |
| `pgQueryStoreOn`, `pgQueryTextOn`; `pgSendToWorkspace` | `az postgres flexible-server parameter set`; `az monitor diagnostic-settings create` | yes; yes: delete it |
| `queryAlertPlan`; `metricAlertPlan` | `az monitor scheduled-query create` (5xx share, p95); `az monitor metrics alert create` (average duration) | yes: delete it |

Not `az`: **Replay…** a dead letter (its own dialog, `AZ/resources/bus.tsx`); **PIM group** activate and deactivate (`askFirstToSend`, `AZ/ops/PimGroups.tsx`); **Connect VPN** (starts at once, macOS only, `AZ/parts/Problem.tsx`); incidents and saved queries (files in `.openidea/`); flows on an environment (`AZ/band/BandSections.tsx`, never on prod).
### 2.3 Pages
Tabs today: System, Environments, Pipelines, Alerts, Access, Cost, and Azure Settings behind the gear (`AZ/store.ts:34`). Resources° and Logs° are new this round.

| Route | Page |
| --- | --- |
| `page: "app"` | Container App: live logs, revisions and traffic, metrics, replicas, scale, variables, failed requests |
| `page: "config"` | Config and secrets: keys across environments, one key's history, Key Vault names |
| `page: "bus"`; `"postgres"` | Service Bus: topics, queues, dead letters, traffic; PostgreSQL: metrics, slow queries, server log, databases |
| `page: "registry"`; `"redis"`; `"storage"` | Repositories, tags, findings, clean up; facts and metrics (Storage lists names only) |
| `page: "trace"`; `"incident"`; `"local"` | One request across the apps; an incident, or the list; your machine beside an environment, with a request to replay |
| none | Key Vault opens Config, a Container Apps environment opens its apps. Application Insights, Log Analytics and "Other" have no page (`AZ/pages/resourceRoutes.ts`) |
### 2.4 Ways out to the rest of the IDE today
| From | To |
| --- | --- |
| `InLink` (`AZ/parts/InLink.tsx`) | Any route above, or anything given as `onOpen`. Tooltip says where it leads |
| `openAzure(route)`, `showRun(id)` (`AZ/open.ts`) | Into the view from the board, a task, a wait |
| PostgreSQL: "Open in the Database Tool Window", "Open Console" | A query console, only when a data source with the same host exists (`AZ/pages/PostgresPage.tsx:253`) |
| Your machine and the band: "Open in HTTP Client"; "Copy as curl", "Send with curl…" | HTTP Client request; clipboard; terminal (`AZ/local/LocalPage.tsx:635`) |
| Trace: "Replay on My Machine"; App: "Open a Console…", "Follow in Terminal…" | Your machine page (`AZ/pages/TracePage.tsx:146`); a terminal tab |
| Azure Settings; an incident's write-up | The file in the editor |
| **Missing** | Source line, infra file, pipeline YAML, commit, pull request tab, ticket from a run. All ° below |
### 2.5 The six states (`AZ/parts/Mark.tsx`)
Worst first. Kinds are those of `StatusMark` (`src/ui/StatusMark.tsx`).

| Word (kind) | When | Word (kind) | When |
| --- | --- | --- | --- |
| Failing (`failed`) | 1% or more of requests failed; a failed revision or run | Deploying (`progress`) | provisioning, or a run in progress |
| Waits for you (`needsYou`) | an approval or gate | Healthy (`done`) | under 0.2% failed and p95 under 1 s; no requests |
| To watch (`stuck`) | 0.2% failed, or p95 from 1 s; degraded; partly succeeded | Not yet (`todo`) | stopped, not deployed, not known |
### 2.6 Failed reads (`AZ/parts/Problem.tsx`, `problemKind.ts`)
| Kind | Title | Way out |
| --- | --- | --- |
| `network` | Only reachable from the company network | Connect VPN (or "VPN connected"), Try Again, Details |
| `role` | Your sign-in has no role for this | Activate in PIM…, Try Again, Details |
| `signIn` | The Azure sign-in has ended | Sign In to Azure…, Try Again, Details |
| `busy`; `other` | Azure asks to wait a moment; Could not be read | Try Again, Details; Azure's words, Try Again |
### 2.7 What is read (`crates/ide-azure/src/`, `crates/ide-azure-devops/src/`)
| Area | Modules | What there is to draw |
| --- | --- | --- |
| Setup, inventory | `config`, `discover`, `auth`, `vpn`, `resources` | environments, subscriptions, account, VPN connections; groups, resources, kind, overview |
| Container Apps | `apps`, `applogs`, `loganalytics` | revisions (weight, image, health), replicas (containers, restarts), scale, ingress, variable **names**, console and system logs |
| Requests | `monitor`, `insights`, `queries` | metrics, failures (count, last, sample trace, exception), trace steps, any KQL, saved queries. **No stack frame, file or line yet** |
| Postgres; Service Bus | `postgres`, `pgstats`; `servicebus`, `busdata` | databases, slow queries, server log; topics, queues, counts, dead letters (bodies on request), traffic |
| Registry | `registry`, `acr` | repositories, tags, digests, Defender findings, SBOM and signatures |
| Redis, Storage | `datastores` | facts and metrics; names of containers, queues, tables, shares. No Redis keys, no blobs |
| Config | `appconfig`, `keyvault` | keys, labels, history, feature flags; secrets as name, enabled, expires, updated |
| Alerts; incidents | `alerts`, `alerting`; `incident` | fired alerts, rules, one rule in full, silences; incident files |
| Access; activity | `pim`, `pimgroups`, `access`; `activity` | roles, groups, managed identities, role assignments, access changes; who changed what |
| Cost; your machine | `cost`, `spend`, `idle`; `local` | by day, resource, service, budgets, forecast, movers, idle things; what runs locally |
| Azure DevOps | `pipelines`, `run_detail`, `endpoints`, `api`, `git` | runs, stages, jobs, steps, logs, attempts, approvals, service connections; pull requests, threads, votes, checks |
| **Not read** | none | network resources, certificates, Service Health, blobs, locks and tags, database migrations |

## Part 3: Context actions
### 3.1 The one menu shape
```
 api                              title: the thing's own name, verbatim
 Open                         ↩
 Open In                      ›   IDE windows, named as in 1.3
 ─────────────
 Go To                        ›   source, infra file, pipeline, commit, pull request, ticket, related
 ─────────────
 Copy Name                   ⌘C
 Copy Resource ID          ⌥⇧⌘C
 Copy az Command
 Copy Link
 ─────────────
 Restart Revision…                the changes; what can hurt most comes last
 ─────────────
 Pin to Band
 Alert Me When…
 Add to Incident
 ─────────────
 Ask the Lead                ⌘L
```

- Groups keep this order. An empty group disappears with its line. A submenu with one entry becomes a plain row ("Go to Commit").
- What a missing role blocks stays, greyed, with the reason ("Needs Contributor on nonprod. Activate it in PIM").
- Double-click and ↩ do Open. ⇧F10 and right-click give the same menu. After Esc the focus is back on the row. A change in prod has the same label; the confirm says "This changes prod."
- More than one row selected: only Copy Name, the changes that work on many (Silence…, Acknowledge…, Replay…) and Ask the Lead.
- "Ask the Lead" quotes the thing. The quote's label is "`<name>` in `<environment>`".
- Never offered: deleting a resource group, server, database, vault, namespace or storage account.

**Secrets.** Names, versions and dates only. No Copy Value, no Copy az Command that prints a value, no value in a confirm or a quote. The same for connection strings, access keys, app secrets and settings that look secret. Dead-letter bodies never go to the Lead.
### 3.2 The labels
Except for ids that begin with another feature's name, every id here is ° and hidden from Find Action (it needs an argument). **UI** = the label or its behaviour is a page button today.

| Label | Id | Key | Status |
| --- | --- | --- | --- |
| Open | `factory.azure.openThing` | ↩ | UI (`InLink`) |
| Open In › Database; Query Console | `factory.azure.openInDatabase`; `factory.azure.openInConsole` | | UI, when a data source matches |
| Open In › HTTP Client; Terminal | `factory.azure.openInHttpClient`; `factory.azure.followInTerminal` | | UI "Open in HTTP Client"; "Follow in Terminal…" |
| Open In › Logs; Browser | `factory.azure.openInLogs`; `factory.azure.openInBrowser` | | ° (Logs page is new; the app's own address in the IDE's browser) |
| Go To › Source | `view.jumpToSource` | F4 | exists for files; ° from Azure |
| Go To › Infra File; Pipeline YAML | `factory.azure.goToInfra`; `factory.azure.goToYaml` | | ° |
| Go To › Commit; Pull Request; Ticket | `vcs.showCommit`; `azureDevOps.pullRequest.open`; `factory.task.open` | | exist; ° from Azure |
| Go To › *related, by name* | `factory.azure.openThing` | | UI (`InLink`) |
| Find Usages | `find.usages` | ⌥F7 | exists for code; ° for keys and names |
| Compare With… | `factory.azure.compareWith` | ⌘D | ° |
| Copy Name; Copy Resource ID | `factory.azure.copyName`; `factory.azure.copyResourceId` | ⌘C; ⌥⇧⌘C | ° (the card menu has Copy Name) |
| Copy az Command; Copy Link | `factory.azure.copyCommand`; `factory.azure.copyLink` | | ° the command that **shows** it; OpenIDEA has no link format yet |
| Copy Digest, Copy Operation Id, Copy as curl | `factory.azure.copyDigest`… | | UI |
| Pin to Band / Unpin from Band | `factory.azure.pin` | | ° |
| Alert Me When… | `factory.azure.alertMeWhen` | | ° one-time and only for this user; no Azure rule |
| Make an Alert…; Start an Incident | `factory.azure.alert.make`; `factory.azure.incident.start` |  | UI ("Make an alert…"), a real rule; UI; writes a local file, so no "…" |
| Add to Incident | `factory.azure.incident.add` | | ° only while an incident is open |
| Read Again | `factory.azure.refresh` | ⌘R ° | registered as "Read Azure Again" |
| Ask the Lead | `factory.azure.askLead` | ⌘L | UI "Ask the Lead about this" |
| Let the Lead Fix It | `factory.azure.letLeadFix` | | ° a message to the Lead that quotes the thing; the Lead puts a Builder on it. Never addressed to a Builder. Mirrors the product's "Let the Builder Do It" |

Today's page buttons that differ take the menu's label: "Retry" becomes Retry Stage…, "Run Again" and "Cancel Run" gain "…", "Make an alert…" becomes Make an Alert….
### 3.3 Menus per kind
Each row is one menu, read left to right. **Copy** lists only what comes besides Copy Name, Copy Link: **ID** = Copy Resource ID, **az** = Copy az Command. **Watch**: P = Pin to Band°, W = Alert Me When…°, I = Add to Incident°. **★** = also an icon button on the row. Ask the Lead ends every menu. The id of a change is `factory.azure.<kind>.<verb>`°, for example `factory.azure.revision.restart`.

| Kind | Open; Open In | Go To | Copy | Do | Watch | ★ |
| --- | --- | --- | --- | --- | --- | --- |
| **Places** | | | | | | |
| Subscription | Resources° filtered to it | its environments; Access; Cost | ID, az | none | none | Open |
| Resource group | Resources° filtered to it | Infra File°; Environment; Access; Cost | ID, az | Lock…°, Edit Tags…° | none | Open |
| Environment | Environments page; Logs° | Infra File°; the run that last deployed; Config and secrets | az | Run Its Flows… (not on prod), Compare With…°, Compare with My Machine, Run with This Configuration…° | P W I | Compare, Pin |
| Any resource (no page of its own) | its row in Resources°; Logs° | Infra File°; Environment; Activity°; Access; Cost | ID, az | Lock…°, Edit Tags…° | P W I | Pin |
| **Compute and what it says** | | | | | | |
| Container App | App page; Logs°, Terminal, Browser° | Infra File°; Image; Commit; last run; Config and secrets; Identity | ID, az | Open a Console…, Move Traffic…, Restart Revision…, Change Scale…°, Make an Alert…, Stop App…° | P W I | Open In Logs, Open a Console… |
| Revision | App page at it; Logs° | Image; Commit; Pull Request; Ticket; run | az | Compare With…° (another revision), Move Traffic…, Restart Revision…, Deactivate Revision…° | P W I | Move Traffic…, Restart Revision… |
| Replica | App page at it; Logs°, Terminal | its revision; App | az | Open a Console…, Restart Revision… (Azure cannot restart one replica) | I | Open a Console… |
| Container, log stream | Logs°; Terminal | its replica; App | az | Open a Console…, Pause / Resume (the stream) | P | Pause, Open In Terminal |
| Log line | its request, or the line in Logs° | **Source**°; Request; Replica | Copy Line° | Filter by This°, Show Around This Time°, Analyze Stack Trace…° (when it is one) | W I | Go to Source |
| Request, trace | Follow page; HTTP Client, Logs° | **Source**°; App and revision; Commit; Ticket | Copy Operation Id, Copy as curl | Replay on My Machine, Debug on My Machine…°, Send Again from HTTP Client…°, Compare With…° (last good one) | P I | Follow, Replay on My Machine |
| Exception | newest trace with it; Logs° | **Source**°; the change that brought it°; App | Copy Stack Trace° | Set Exception Breakpoint°, New Factory Task…, Make an Alert… | P W I | Go to Source, Follow |
| **Data** | | | | | | |
| Postgres server | PostgreSQL page; Database, Query Console, Logs° | Infra File°; apps that use it; Private endpoint° | ID, az | Add as Data Source…°, Turn On Query Store…, Send Query Store…, Send Query Text…, Restart Server…° | P W I | Open In Database |
| Database | Database at it; Query Console | its server; migrations°; apps that use it | az | Add as Data Source…° | P | Query Console |
| Slow query | its details; Query Console (filled in, not run) | **Source**° (the code that sends it) | Copy SQL° | Explain in Query Console…°, Make an Alert…° | W I | Query Console |
| Migration° | its file (`20261226_AddRotation.cs`) | Source; Commit; Pull Request; Ticket; run that applied it | none | Compare With…° (another environment) | I | Go to Source |
| Service Bus namespace | Service Bus page | Infra File°; apps that use it | ID, az | none | P W I | Open |
| Topic, queue | Service Bus page at it | Source that sends; Source that reads°; Infra File° | ID, az | Replay All Dead Letters…°, Make an Alert…°, Disable…° | P W I | Open |
| Subscription of a topic | Service Bus page at it | its topic; Source that reads° | ID, az | Replay All Dead Letters…°, Disable…° | P W I | Open |
| Dead letter | its detail | **Source** of the handler°; its trace; the queue | Copy Message Id° | Show Bodies, Replay…, Discard…° | I | Replay… |
| Redis cache | Redis page | Infra File°; apps that use it; Source° | ID, az | Make an Alert…°, Restart Cache…° | P W I | Open |
| Storage account | Storage page | Infra File°; apps that use it; Access | ID, az | Make an Alert…° | P W I | Open |
| Blob container | Storage page at it | Source°; Infra File° | ID, az | none | P | Open |
| Blob° | preview in an editor tab° | its container; who wrote it (Activity°) | Copy Path° | Save to Project…°, Change Access Tier…°, Delete Blob…° | none | Open, Save |
| **Images** | | | | | | |
| Registry | Registry page | Infra File°; apps that pull from it | ID, az | Clean Up… | P | Open |
| Repository | Registry page at it | its Dockerfile°; Pipeline YAML; apps that run it | az | Clean Up… (this one) | none | Open |
| Image, tag | its detail (layers, SBOM, signatures, findings) | Commit; run that built it; where it runs | Copy Digest, Copy Image Reference°, az | Compare With…°, Deploy to…°, Delete Image…° | P | Copy Digest |
| Vulnerability finding | its detail | the package in the project file°; Image; where it runs | Copy CVE Id° | New Factory Task… (to update the package), Hide Until…° | W | New Factory Task… |
| **Configuration and secrets** | | | | | | |
| App Configuration store | Config and secrets | Infra File°; apps that read it | ID, az | none | P | Open |
| Key | Config and secrets at it | **Source**° (Find Usages); the run or person that changed it; Key Vault secret behind it | Copy Value° (never when it looks secret), az (the same) | Set…, Restore…, Compare With…° (another environment) | P W I | Find Usages, Set… |
| Feature flag | Config and secrets at it | Source° (Find Usages); who changed it | az | Turn On…° / Turn Off…°, Restore… | P W I | Turn On… / Turn Off… |
| Key Vault | Config and secrets, its names | Infra File°; Access; apps that read it | ID, az | none | P W | Open |
| Secret | its versions and dates | Source° (Find Usages); keys that point to it; Access | **Copy Name only** (and ID without version) | Set Expiry…°, Disable Version…° | W (before it expires) I | Find Usages |
| Certificate° | its versions and dates | the address that uses it; Infra File° | ID, Copy Thumbprint° | Renew…° | W (before it expires) I | none |
| **Alerts** | | | | | | |
| Alert rule | the rule at the side | Infra File° (`infra/alerts/main.tf`); its target; its firings | ID, az | Silence…, Make Like This for Another Environment…, Turn Off Rule…° | P | Silence… |
| Firing alert | its group on Alerts | its rule; its target; Request; Infra File° | ID, az | Start an Incident, Acknowledge…, Silence…, Close… | P I | Acknowledge…, Silence… |
| Silence | the silence | the rules it holds; who made it | ID, az | Extend…°, Remove the Silence… | none | Remove the Silence… |
| Incident | incident page | alert; App; Ticket; write-up file | Copy Summary° | Add Hold, Resolve…, Reopen, New Factory Task… | P | Open |
| Activity-log entry | its detail with the diff° | its resource; the run that did it; Infra File° | Copy Correlation Id° | Undo This Change…° (when an undo is known) | I | Open |
| Service Health event° | its detail | the resources it touches | Copy Tracking Id° | none | W I | Open |
| **Pipelines and code** | | | | | | |
| Pipeline | Pipelines at it | **Pipeline YAML**°; last run; its environments | az | Run Pipeline…, Turn Off Pipeline…° | P W | Run Pipeline… |
| Run | Pipelines at it; Terminal (follow)° | Pipeline YAML°; Commit; Pull Request; Ticket | Copy Run Number°, az | Run Again…, Retry Stage… (the failed one), Cancel Run… | P W I | Run Again… or Cancel Run… |
| Stage | the stage in its run | Pipeline YAML at the stage°; Environment | none | Retry Stage… (failed), Run Stage Again… (passed) | W | Retry Stage… |
| Job, step | its log | Pipeline YAML at the step°; Source (from a build error)°; Test° | Copy Log° | Retry Stage… | none | Open |
| Approval | the run, at the gate | Pull Request; Ticket; Commit; what changes since the last release° | none | Approve…, Reject… | none | Approve…, Reject… |
| Pull request | its tab | Commit; Ticket; the runs it started; where it runs (Delivery) | Copy Number° | Check Out | P W | Open |
| Ticket (card) | the task's page | Pull Request; Delivery; where it runs | none | the card's own menu stays as it is (`board/menu.ts`); add **Show in Azure**° after Open Pull Request | P (shows the band today) | none |
| **Access, network, cost** | | | | | | |
| PIM role | Access at it | its scope; what it allows° | az | Activate…, Extend…, Deactivate… | W (before it ends) | Activate… or Extend… |
| PIM group | Access at it | the roles it gives; Infra File° | none | Activate…, Deactivate… | W (before it ends) | Activate… |
| Managed identity | Access at it | the apps that run as it; its roles; Infra File° | Copy Client Id°, ID, az | none | none | Open |
| Role assignment | its row | who; scope; Infra File° (`assignments/main.tf`) | ID, az | Remove Assignment…° | none | none |
| Service connection | its row | the pipelines that use it; its identity | none | none | W | none |
| VNet, subnet° | Network° | Infra File°; what is in it | ID, az | none | P | Open |
| Private endpoint° | Network° | the resource behind it; its subnet; Infra File° | ID, az, Copy Address° | Test from My Machine° | I | Test from My Machine |
| VPN connection | Network° | what needs it° | none | Connect VPN, Disconnect VPN° | W° (when it drops) | Connect VPN |
| Cost line | Cost at it | its resource; what changed it°; Infra File° | Copy Amount° | the change that saves money (Change Scale…°, Clean Up…) | W | Open |
| Budget | Cost at it | its scope; Infra File° | ID, az | Edit Budget…° | W | none |

**What Copy az Command gives** (it shows the thing, changes nothing): resource `az resource show --ids`, group `az group show`, subscription `az account show`; app `az containerapp show`, `… revision show`, `… replica show`, `… logs show --follow`; Postgres `az postgres flexible-server show`, `… db show`; Service Bus `az servicebus namespace show`, `… queue show`, `… topic show`, `… topic subscription show`; registry `az acr show`, `az acr repository show --repository` or `--image`; `az redis show`; `az storage account show`, `az storage container show --auth-mode login`; `az appconfig show`, `… kv show --auth-mode login`, `… feature show`; `az keyvault show`; rule `az monitor scheduled-query show` or `… metrics alert show`; silence `… alert-processing-rule show`; budget `az consumption budget show`; `az identity show`, `az role assignment list --scope`; `az network vnet show`, `… private-endpoint show`; pipeline and run `az rest --method get --url https://dev.azure.com/…`. **A secret has none**: `az keyvault secret show` prints the value.
### 3.4 Empty space and headings
| Where | Menu |
| --- | --- |
| A page's empty space | Read Again ⌘R, Pause Reading Azure, Azure Settings |
| A section heading | Expand All, Collapse All, Show Healthy° / Hide Healthy°, Copy as Table° |
| An environment's column heading (Config) | the environment's menu |
| A point on a chart | Show Logs from Here°, Compare with Now°, Make an Alert…, Add to Incident°, Ask the Lead |

## Part 4: Where Azure shows in the rest of the IDE
Every row not marked "today" is °. "Copy" names the component whose look to follow.
### 4.1 Editor
| Place | What to draw | Copy |
| --- | --- | --- |
| Gutter, a line that throws | A Failing mark on `CertificateExpiryMapper.cs:41`. Click: the newest trace. Right-click: the exception's menu | `F/coverage/gutter.ts` |
| Hover on that line | Problems part: "212 failed in nonprod since 10:41 · api r-0f3a2". Actions: Follow the Request, Replay on My Machine, Ask the Lead. Footer: last seen 10:57, not in prod | `HoverCard.tsx` |
| The code differs from what runs | The mark goes hollow; the card says "r-0f3a2 runs an older version of this file" and offers Show the Running Version (a diff). When only the method is known, the mark sits on its first line | diff viewer |
| Hover on a config key | One row per environment: dev, nonprod **empty**, prod. "nonprod emptied at 10:37 by run #51941". A secret shows name, version, expiry, never a value. Actions: Open in Config, Find Usages | `F/http-client/api/source/hover.ts` |
| Find Usages, both ways | From a key in Azure: the code that reads it, in Find Usages. From code: a group "Azure" with the environments that set it | `registerUsageProvider` |
| Problem mark on a key | Missing or empty in an environment this branch deploys to: warning squiggle and a line in Problems | `problemProviders` |
| Lens above a route or handler | "3.1% failed · p95 1.9 s in nonprod". Off by default, one setting | `CodeLens` |
| Lens on infra | Above a resource block in `infra/containerapps/api.tf`: mark, "Live in nonprod, prod · 1 difference". A click compares. In pipeline YAML, above a stage: last run and its state | `F/run/terraformGutter.ts`, `CodeLens` |
| Bicep | Has no language file: plain text and the lens only. Prefer Terraform in the screens (the sample project uses it) | none |
| `.openidea/azure.toml` | Lens on each `[[environment]]`: state, resource count. Banner when a group is not found, with Find Environments | `registerEditorBanner` |
| Context Actions (⌥↩) | On a key: Show Values in Azure, Set in an Environment…, Make It a Key Vault Reference…. On a failing line: Follow the Last Failure, Set Exception Breakpoint. In infra: Compare with Live, Update File from Live…. In YAML: Run Pipeline… | `intentionProviders` |
| Selected SQL or KQL | Run in Logs (KQL); SQL goes to a query console as today | editor menu group `editor` |
### 4.2 Project tree and the tab
| Place | What to draw |
| --- | --- |
| Infra files | Grey suffix "nonprod, prod" and a badge with the number of differences; tooltip "2 resources differ from nonprod" |
| Pipeline YAML | Grey suffix "#51918 failed"; the state's colour on the suffix only, so VCS colours stay |
| Menu on such a file (healthy files get no suffix, folders none) | Open In › Azure, which opens what it declares (`openIn` group) |
### 4.3 Search Everywhere and Find Action
| Item | Facts |
| --- | --- |
| Tab | **Azure**, after the built-in tabs. A row holds only title and description today, so the state mark and the environment chip are ° |
| Row | 16 px icon of the kind, name in mono with the match in accent, grey "Container App · nonprod", at the right the state mark with its word. The footer says the key fact: "r-0f3a2 since 10:41 · 3.1% failed" |
| Finds | resources, revisions, runs by number (`51941`), alerts, keys and secret names, trace ids (paste `4bf92f35…`), roles, saved KQL queries |
| Keys; empty query | ↩ Open, ⇧F10 the thing's menu; shows the last things opened in Azure, then what fails now |
| Search button of the Azure tabs row | opens it here with the Azure tab chosen |

Find Action titles, category "Software Factory", ids `factory.azure.*`:

| Today | Proposed |
| --- | --- |
| Show Azure, Azure Settings, Pause Reading Azure (toggle), Read Azure Again | Show Azure Resources, Show Azure Logs, Show Azure Alerts, Show Azure Pipelines, Show Azure Access, Show Azure Cost, Show What Waits in Azure, Run Pipeline…, Activate Role in PIM…, Open Container Console…, Follow a Request…, Find Config Key in Azure…, Start an Incident, Connect VPN, Sign In to Azure…, Compare Environments… |
### 4.4 Status bar
| State | Item (right side, beside Needs You) |
| --- | --- |
| All well | cloud icon and "nonprod"; no colour |
| Failing; waits | Failing mark, "nonprod failing"; "4 wait in Azure". **Needs You counts only board questions today, not Azure**, so the item must carry its own number |
| Role active | "Contributor until 12:40"; amber in its last 15 minutes |
| Paused, signed out, no VPN | "Azure paused"; "Sign in to Azure"; "VPN off" (only when a read needs it) |

Popup on click (350 wide): one row per environment (mark, name, failed share, last deploy), what waits with its action icon, active roles with the time left, then Show Azure, Pause Reading Azure, Azure Settings. Copy `BarButton` and `F/factory/board/Status.tsx`. Look: `design/top-and-bottom-bars/project/Popups.dc.html`.
### 4.5 Notifications
Today Azure raises only the answer to a dead-letter replay (`AZ/resources/bus.tsx:243`). Proposed: a group **Azure** in Settings › Notifications.

| Raised by | Level | Title, body | Actions |
| --- | --- | --- | --- |
| Your release failed | error, stays | "`<ticket>` failed in `<environment>`" · the stage and the first error line | Open the Run, Ask the Lead |
| Your change went live and failures rose | error, stays | "Failures rose after ORD-812" · "3.1% on api since 10:41" | Follow a Request, Move Traffic… |
| Your change is live and quiet for 15 min | info, `tone: ok` | "ORD-812 runs in nonprod" | Open Delivery |
| An approval waits | warning, stays | "build-deploy-bff waits for your approval to deploy to prod" | Review…, Later |
| A role ends within 15 minutes | warning | "Contributor on nonprod ends at 12:40" | Extend… |
| An alert fired | warning; Sev0 and Sev1 error | the rule's name · environment | Open, Silence…, Start an Incident |
| Alert Me When… came true | info | the condition, in the words it was set with | Open |
| A change you ran ended | info or error | the plan's summary | Show Terminal, Undo… (when there is one) |

One balloon per cause: four alerts of one release are one balloon (`key`). What is already on screen raises none. A balloon never runs a change by itself: "…" opens the confirm.
### 4.6 Terminal, Database, HTTP Client, Run and Debug
| What | Status |
| --- | --- |
| **Terminal** | |
| Every confirmed change opens a tab named **Azure** that stays open; so does Follow in Terminal… | today |
| Name the tab by what it does: "Restart api r-0f3a2"; state dot when it ended | ° |
| Open a Console… runs `az containerapp exec`; the tab says app and environment, prod in the danger colour | today; tab look ° |
| Resource names, trace ids and run numbers in any console are links; ⇧F10 on one gives the thing's menu | ° (`setConsoleLinks`) |
| After a change: the page shows "Running in Terminal", then reads again | reads again today; the words ° |
| **Database tool window** | |
| Open Console on a server whose host matches a data source | today |
| Add as Data Source…: the New Data Source dialog, filled in: host, database, user, **Read-only on**, sign-in "Microsoft Entra (Azure CLI)" | ° (the dialog and the Read-only box exist; this sign-in does not) |
| The source carries its environment: colour, "nonprod" after the name, a lock for read-only | colour today; rest ° |
| Behind the network rule: the source says it and offers Connect VPN | ° |
| Its menu: Open In › Azure. A slow query opens in a console, filled in and not run | ° (`registerDatabaseSourceMenuProvider`, `openConsoleWith` exist) |
| **Endpoints and HTTP Client** | |
| A failed request rebuilt as a request, without sign-in headers, cookies and keys | today, for your machine |
| Send it to an environment again: choose the environment, a method other than GET asks first, never prod without the warning | ° |
| Azure environments offered as HTTP environments: address from the app's ingress, written to `http-client.env.json` | ° |
| A route in Endpoints shows calls, failed share and p95 per environment; its menu has Show Failed Requests | ° |
| Test it here: the task's flows against dev or nonprod with the HTTP environment of the same name | today, in the band |
| **Run and Debug** | |
| Compare with My Machine; Replay on My Machine | today |
| Run with This Configuration…: a run configuration that takes the environment's settings. The dialog lists names, what comes from Key Vault ("read at start, not saved") and what stays local | ° |
| Debug on My Machine…: starts the app in the debugger with a breakpoint where it threw, then sends the request. Steps show in Debug | ° |
| The run toolbar shows the borrowed environment on the configuration: "Api · nonprod settings" | ° |
| Attaching to a container in Azure | not offered; the console and the replay replace it |
### 4.7 Git, pull requests, Commit
| Place | What to draw | Status |
| --- | --- | --- |
| Pull request tab, Checks | policies and statuses | today (`F/azure-devops/pr/PrTab.tsx:285`) |
| Pull request tab, after the merge; Pull requests list | A section "Where it runs": dev, nonprod, prod with marks; opens Delivery. **In the list:** mark and furthest environment, as the card's chip | ° |
| Git › Log | A cell with the furthest environment of each commit on main; labels "nonprod" and "prod" at the commit each runs | ° (`registerGitLogChecks` holds **one** cell, which GitHub uses) |
| Inline blame, hover card's commit row | "Live in nonprod since 10:41" | ° |
| Commit window | One line above the buttons, never blocking: "`Certificates:Issuer` is empty in nonprod", "20261226_AddRotation is already applied in nonprod". Link: Show | ° (`registerCommitNotice` `WB/vcs.ts:74`; copy `F/http-client/api/ui/CommitNotice.tsx`) |
| Links to dev.azure.com and portal.azure.com in tickets, chat, terminal | Open the thing in OpenIDEA | ° (`registerUrlHandler`) |
### 4.8 The board
| Place | Today | Proposed |
| --- | --- | --- |
| Card chip | mark, environment; toggles the band | its own menu: Open Delivery, Show in Azure, Copy Link, Ask the Lead |
| Band | stages, five tabs, "Right now" | pins (Pin to Band) as a row of small live facts; several live cards as tabs |
| Delivery | stages, gates, runs | what the release did to failures, latency and cost; suspects of a red stage |
| Standup | nothing from Azure | "Live": what reached nonprod and prod since yesterday, what fails, what waits |
| New Factory Task… | exists (`board/activate.ts:187`) | filled in from an exception, finding or incident, with the thing linked |
### 4.9 The Lead
| It is handed | It never gets |
| --- | --- |
| Name, kind, environment, state; the numbers on the row; the time window; the trace's steps; the log's last lines; the linked commit, pull request and ticket | secret values, tokens, connection strings, message bodies, authorization headers |

| It may propose, as buttons that open the confirm | It may not |
| --- | --- |
| Move Traffic…, Restart Revision…, Set…, Restore…, Retry Stage…, Run Again…, Silence…, Start an Incident, New Factory Task…, Replay on My Machine | run a change, approve or reject, activate a role, anything on prod without the user |

One line under the page's headline, with one action. The long form is in the Agents window. Copy `AZ/parts/LeadNote.tsx`.
### 4.10 Designs that show each surface
Open these in `design/` for the look.

| Surface | Folder and screens |
| --- | --- |
| Hover card | `symbol-hover-card-scenarios` (`MasterErrors`, `MasterBlame`, `MasterMulti`, `MasterThemes`); options in `symbol-hover-card` (`Lens`, `Peek`) |
| Title bar, status bar, their popups | `top-and-bottom-bars` (`Main`, `Light`, `Popups`, `StatesBottom`) |
| Run toolbar; Context menu | `run-toolbar` (`Main`, `Light`, `States`); `browser-and-reading` (`ContextMenu`, `ContextMenuVariants`) |
| Endpoints, requests, Commit's line, debug a step | `api-testing` (`Main`, `Send`, `RequestTab`, `EndpointsLight`, `Changes`, `DebugStep`); SQL (`Sql`, `SqlEverywhere`) |
| Browser tabs; notifications | `browser-tabs` (`Main`, `MainDark`, `TabStrip`); `recent-sessions` (`NotifyRules`, `NotifyStatus`) |
| Tool windows: Terminal, Database, Commit, Find, Tests | `follow-and-handover` (`PageTerminal`, `PageDatabase`, `PageCommit`, `PageFind`, `PageTests`) |
| The Lead's window: messages, questions, reports | `chat-request-dock` (`Main`, `Dark`, `Reports`), `top-and-bottom-bars` (`Lead`) |
| Board, task page, ticket | `work-board` (only `canvas.json` is committed; its README says how to build the screens) |
| No design of | Search Everywhere, lens, gutter marks, balloons on their own, Database tree: follow 1.4 to 1.6 |
