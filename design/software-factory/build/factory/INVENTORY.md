# Inventory: 96 artboards against the app

Read in the code on 23 December 2026 (branch `dogfood`, uncommitted changes included). Nothing was built or run, so "done" means: the code does it, not: it was seen working. Line numbers move while the tree is being integrated.

`F/` = `src/features/factory/`, `H/` = `crates/ide-host/src/factory/`, `E/` = `crates/ide-factory/src/`. The last column names the packages that close the difference. Every element of the first five groups has its own row, with its exact difference, in the appendices; the Commit and Motion groups have theirs here.

Pictures are under `scratch/shots2/`.

## One page for a task and its ticket

| Artboard | Shows | Done | Partial (what is missing) | Missing | Packages |
|---|---|---|---|---|---|
| **Task**<br>`all/all-Task.png` | In review: what it is for and where it stands, the ticket folded, the criteria with their proof, the activity newest first | views with counts F/task/TaskHeader.tsx:116-131; folding of long text F/shared/MessageText.tsx:445; Move to Review with Undo F/task/Properties.tsx:227-242; Started F/task/Properties.tsx | header (key is `#id` F/task/TaskHeader.tsx:113, no Details button, menu labels F/task/menu.ts:119,182); goal paragraph F/task/Overview.tsx (no 72ch); ticket block F/task/JiraText.tsx:45,66 (no summary, no two lines, no "Changed"); criteria F/task/CheckList.tsx:141-171 (heading, counts, time, failed open); comment rows are framed cards F/shared/CommentCard.tsx:287 (state in words, five actions); chat box floats F/shared/WriteBox.tsx:120; Details F/task/Properties.tsx:205 (277 px, rows only when filled, no marks); "added by the Lead" derivable F/task/ticketModel.ts:90 | overview lines written by the Lead (no field in E/state.rs:267 TaskRecord); its two buttons; tabs All / Comments / Team / History (one menu today F/task/Activity.tsx:298-326); newest first (F/task/stream.ts sorts oldest first); days; history rows; attachment row; last 4 of History in Details; hourglass and expand icons (src/ui/icons.tsx) | 02, 18, 19, 20, 21, 22, scene 42 |
| **TaskReword**<br>`all/all-TaskReword.png` | The overview reworded on request, and the Lead asked about it, where it stands | pattern to copy: the standup's words, E/engine/standup.rs, E/standup.rs:68 | menu, dialog and send key parts exist (src/ui/Menu, useSendKey) | menu Shorter / Plainer Words / More Detail, form, log of 4, Undo, first wording back, action and tool behind it | 02, 05, 19, scene 42 |
| **TaskChat**<br>`all/all-TaskChat.png` | The chat of the task is docked under the page. Point at a comment and press its speech bubble: the comment is attached, and the box says where your words go | destinations and draft per page F/task/activityState.ts | box and menu button "Where" F/shared/WriteBox.tsx:120; hints are whole sentences; slot `over` exists | docked at the bottom; pills; attached comment with Esc; hint of two words with the sentence in the tooltip | 23, scene 42 |
| **TaskChatWriting**<br>`all/all-TaskChatWriting.png` | Sent: your words sit right above the box, and the Lead is writing | the state is known: `Message.deliveries[]` queued, pickedUp, answered | - | your words above the box, "Lead is writing" with dots; a question about a comment inside a task (`askLead` writes only to the project talk) | 02, 23, scene 42 |
| **TaskChatAnswer**<br>`all/all-TaskChatAnswer.png` | The answer is back, right above the box: what will be done, what it touches, and a reply drafted for you to post. Closed, both become rows in Activity | drafted answers to comments E/engine/comments.rs | Post / Change / Discard F/shared/CommentThread.tsx | answer above the box, chips, "Post in CRT-733", "Edit First", Close into Activity | 02, 23, scene 42 |
| **TaskChatJira**<br>`all/all-TaskChatJira.png` | A reply in Jira goes under the comment it answers at once, and the notice has Undo. Islands Light | notice with Undo as a part (src/workbench/StatusNews.tsx:319-335); delete in Jira ide_jira::comment::delete | reply is a draft the Lead checks first (E/engine/comments.rs); the ticket page posts at once without Undo F/task/TicketBox.tsx:141 | post at once from a task, with Undo; light theme line colour (`--border-content`) | 02, 22, 23, scene 42 |
| **TaskTicket**<br>`all/all-TaskTicket.png` | The expand button on the ticket opens it in place, in reading type | wiki to Markdown crates/ide-jira/src/wiki.rs | two renderers today: F/shared/MessageText.tsx:445 and `dangerouslySetInnerHTML` in F/task/TicketPage.tsx; 13/18 not 13/20; headings without level and code without language F/shared/message-blocks.ts:20,323; file chip without size | the ticket opened in place in reading type; colours in code; sticky first column; names for logins | 17, 18, scene 42 |
| **TaskTable**<br>`all/all-TaskTable.png` | A table expanded: as wide as the window, its columns dragged to size | dialog part src/ui/Dialog.tsx | table F/shared/MessageText.module.css `.written .table`; column drag exists only inside src/features/database/Grid.tsx:996 | column edges, keyboard widths, Expand the Table, dialog with Reset Widths and Copy, table without a head | 17, scene 42 |
| **TaskComment**<br>`all/all-TaskComment.png` | Comments only, turned to oldest first, a long Jira comment opened: headings, a table and steps keep one rhythm | Show All with "and a table, 3 steps" F/shared/MessageText.tsx:445; file and line chip F/shared/FileLabel.tsx | comment look and actions F/shared/CommentCard.tsx:66,287 | tab Comments; order button; one rhythm for heading, table and steps; state icons | 17, 21, 22, scene 42 |
| **TaskHistory**<br>`all/all-TaskHistory.png` | History: everything that was done to it, by whom and when | sources: `moves`, `candidates`, `pullRequest`, `landing`, `decisions` in TaskDetail; jira_activity crates/ide-host/src/ops/jira.rs:87 | "Only Changes" filter F/task/Activity.tsx:298-326; only `status` and `event` rows F/task/stream.ts | history rows from all sources; Jira's part (not read by the factory, priority ignored in crates/ide-jira/src/activity.rs); time of the worktree (E/model.rs:1029 has none) | 02, 20, 21, scene 42 |
| **TaskHistoryJira**<br>`all/all-TaskHistoryJira.png` | History narrowed to what happened in Jira: one filter button holds who did it and the kind of event | - | - | filter button with "Kind of event" and "By whom", count, tooltip "Showing 4 of 11: Jira" (`StreamFilter` F/task/stream.ts:22 is one word) | 02, 21, scene 42 |
| **TaskLight**<br>`all/all-TaskLight.png` | Islands Light, the whole ticket read | every colour is a token | as Task; line `--border` is #e9eaee in light, design #dddfe4 (src/styles/tokens.css:724) | `--border-content` | 18, scene 42 |
| **TaskNarrow**<br>`narrow/TaskNarrow.png` | A window of 900 px with the Lead open: the header keeps what fits, the rest is in its menu. Press the round i for Details | container queries exist F/task/TaskHeader.module.css | at 860 the views wrap to a second row | views go into More at 640, 540, 440; Details button; title and More always stay | 18, scene 42 |
| **TaskNarrowDetails**<br>`narrow/TaskNarrowDetails.png` | Details opened over the page from the header button; Esc closes it | - | at 640 the aside stands under the page F/task/Overview.module.css | Details over the page, shadow, Esc, focus back | 18, 20, scene 42 |
| **TicketNew**<br>`all/all-TicketNew.png` | A Jira ticket not started: the same page, a conversation of yours found on it by itself, Hand to Team | Hand to Team F/task/ticket.ts:35; found conversation and branch F/shared/ticketWork.ts | a page of its own F/task/TicketPage.tsx (985 lines), banner in a box, header F/task/TicketPage.tsx:468-479, Details 304 px :317; criteria note | one page for both (F/task/TaskPage.tsx:198-241 splits them); overview sentence with button; Details button in this header (missing on the canvas too, is added) | 18, 19, 20, scene 42 |
| **TicketFollowed**<br>`all/all-TicketFollowed.png` | A ticket someone else works on: their branch, commits and pull request link by themselves, and each can be taken off | Stop Following with Undo F/task/ticket.ts:83; found work F/task/TicketPage.tsx:919 | taking work off (`undoChange`) | putting it back (no action); notice with Undo | 02, 18, 19, 20, scene 42 |
| **TaskBuilding**<br>`all/all-TaskBuilding.png` | Building: the branch is there, the rest is not | "Agreed" words F/task/Overview.tsx:20-35 | Details rows show only what exists | stage lines; rows with "None yet", "Not run yet", "Not open yet" | 18, 19, scene 42 |
| **TaskFailed**<br>`all/all-TaskFailed.png` | Testing: a check failed and it was sent back | who did what F/task/standing.ts:113 | failed criterion shows only its last deed F/task/CheckList.tsx | failed row open at first; "1 of 3 pass, 1 failed"; "Open the Flow" in the overview; chip "step 4 failed" | 18, 19, scene 42 |
| **TaskDone**<br>`all/all-TaskDone.png` | Done: merged, and the ticket moved in Jira, Islands Light | Jira follows the merge (E/engine/mirror.rs) | "What works now" F/task/CheckList.tsx:141 | "Merged" row with version; "Nobody, it is done"; done lines in the overview | 18, 19, 20, scene 42 |

## Factory and Health

| Artboard | Shows | Done | Partial (what is missing) | Missing | Packages |
|---|---|---|---|---|---|
| **Factory**<br>`all/all-Factory.png` | Factory opens on Health: the last 7 days, what the Lead suggests in a line or two each, the rules one line each, and a box to talk to it | numbers and suggestions exist F/manage/Health.tsx, F/manage/healthNumbers.ts; Remove with Undo | Health is its own view F/manage/activate.ts:139 and Factory an editor tab F/manage/state.ts:61; tiles have gaps F/manage/Health.module.css:151; "This week" label; suggestions always open; rules without text F/manage/Health.tsx | one view with 8 sections and a list of them; joined strip; rows of two lines; box under Health; count at the tab | 24, 25, 29, scene 43 |
| **FactoryOpen**<br>`all/all-FactoryOpen.png` | One suggestion opened: the words a yes puts in place, and the evidence from the record | cause, evidence, bars by day F/manage/Health.tsx `causeOf`, `Evidence` | evidence cut, task not a link; words as a `+` line; "More Answers" menu | one open at a time, whole row a button, chat button, block with green edge, "From the record" with Show All | 25, scene 43 |
| **FactoryLight**<br>`all/all-FactoryLight.png` | The same in Islands Light | tokens | as Factory | `--border-content` | 25, scene 43 |
| **FactoryApplied**<br>`all/all-FactoryApplied.png` | After Add the Check: it moves to In effect, every count follows, and Undo takes it back | accepting and Undo E/engine/learn.rs | words of the notice F/manage/Health.tsx:501 | row travels to In effect; every count follows at once in one view | 03, 25, scene 43 |
| **FactoryBoard**<br>`all/all-FactoryBoard.png` | From the Board: the Factory tab says how many suggestions wait | `healthWaiting` in the snapshot | 6 px dot F/board/WorkBar.tsx:141, F/manage/healthNumbers.ts:213; the last tab is the first to overflow F/board/WorkBar.tsx:37-73 | count chip, tooltip "Health: 3 suggestions", never in More Pages; `#53` → CRT-key on cards F/board/Card.tsx:216-229; counters that shorten F/board/Tools.tsx:132-145 | 24, 30, scene 42 |
| **FactoryRules**<br>`all/all-FactoryRules.png` | Rules, one line each: the name, then how the sentence starts. Grouped by what they are about | Remove This Rule with Undo | `KeptIn` path at the top; `ruleTitle` is the whole text of a lesson | short name, groups, one line with the start of the text, menu, true "every agent reads it" (H/prompts.rs gives rules only to some roles) | 03, 26, scene 43 |
| **FactoryRulesLight**<br>`all/all-FactoryRulesLight.png` | The same in Islands Light, one rule opened in place to be read whole | who and when `decidedBy` | before and since as a block; tasks told only for lessons | rule opened in place, "3 tasks have run under it", links with their host | 26, scene 43 |
| **FactoryManyRules**<br>`all/all-FactoryManyRules.png` | Many rules: the same list, with a field to find one by name or word | `SearchField` in src/ui | - | "Find a rule" above 8 rules, empty answer | 26, scene 43 |
| **FactoryAsk**<br>`all/all-FactoryAsk.png` | Ask the Lead About It: the rule is quoted in the box | the Lead window's box and quotes F/place/context.ts, F/place/About.tsx | asking always opens the Lead window F/board/leadAsk.ts | own box under Health with the quote; "from Health" and "Show in Health" in the Lead window (no origin on the message) | 26, 31, scene 43 |
| **FactoryProposal**<br>`all/all-FactoryProposal.png` | The Lead answered: the new wording beside the old, first in the list, and nothing changes before a yes | - | - | proposals (nothing in the engine): new wording beside the old, changed words marked, Use the New Wording / Keep the Old, New rule: Add the Rule / Not Now, Undo | 03, 05, 26, scene 43 |
| **FactoryProposalLight**<br>`all/all-FactoryProposalLight.png` | The same in Islands Light with the Lead window hidden: the last answer stays above the box | - | "held back" state F/place/Conversation.tsx | last answer above the box; as FactoryProposal | 26, scene 43 |
| **FactoryReword**<br>`all/all-FactoryReword.png` | Change the Wording: the rule opens in place | - | - | Change the Wording in place, saved as an action, counts from zero, Undo | 03, 26, scene 43 |
| **FactoryLimits**<br>`all/all-FactoryLimits.png` | Limits and use: one table that tells what the IDE takes from what the project being built takes, and the record grouped | rows of the plan F/manage/limits.ts:323; finished tasks F/manage/Usage.tsx:118; waiting reasons F/manage/limits.ts:401 | cards with bars F/manage/Usage.tsx; record ungrouped :327; flat "what uses it" | one table; IDE and project apart (E/usage.rs splits by place only); legend; grouped record | 04, 27, scene 43 |
| **FactoryLimitsNarrow**<br>`narrow/FactoryLimitsNarrow.png` | Limits in a window of 900 px: sections become icons, the table gives up columns, nothing is cut | - | steps only at 980 and 720 F/manage/manage.module.css:882,889 | icon rail at 700; columns leave at 700, 640, 520, 400 | 24, 27, scene 43 |
| **FactoryLimitsEdit**<br>`all/all-FactoryLimitsEdit.png` | Edit: the Limit column becomes fields, in the same table | `draftOf`, `readLimits`, `consequences` F/manage/limits.ts | dialog F/manage/EditDialog.tsx | fields in the Limit column, Cancel Esc, Save, focus back, notice with Undo | 27, scene 43 |
| **FactoryLimitsLight**<br>`all/all-FactoryLimitsLight.png` | The same in Islands Light | tokens | as FactoryLimits | as FactoryLimits | 27, scene 43 |
| **FactoryFull**<br>`all/all-FactoryFull.png` | Memory is at its limit: Limits and Use carries an amber count in every section, and the table says what waits | queue and its words F/manage/limits.ts; ring F/manage/SpendStatus.tsx | count of limit decisions, not of a full limit F/manage/ManageTab.tsx | amber count at the section, row note, notice "Memory is at its limit" | 04, 24, 27, scene 43 |
| **FactoryTeam**<br>`all/all-FactoryTeam.png` | Team and delegation: who works, on what model, and what the Lead may decide. One Edit button | decided lately with Undo F/manage/Delegation.tsx:114 | two sections with a dialog each F/manage/Delegation.tsx:320 | one page with one Edit; "Works on" | 28, scene 43 |
| **FactoryTeamEdit**<br>`all/all-FactoryTeamEdit.png` | Edit: the same page, the values become dropdowns and fields, Save or Cancel on top | checks of the fields F/manage/team.ts, F/manage/EditDialog.tsx:220,334 | dialog | fields in place; Save sends what changed; notice with Undo | 28, scene 43 |
| **FactoryAccess**<br>`all/all-FactoryAccess.png` | Access given: what is open now first, each with Revoke | list and order `inLedgerOrder`, Revoke | columns; Until apart | active first with a count; standing permissions as rows; Undo of Revoke (no action gives it back) | 04, 28, scene 43 |

## Title bar: where, Build, Run

| Artboard | Shows | Done | Partial (what is missing) | Missing | Packages |
|---|---|---|---|---|---|
| **RunBoard**<br>`all/all-RunBoard.png` | On the board: Build and Run work in the project itself, so the place is only an icon. It changed after its last build. Three more run elsewhere | bar 40, groups 28 (src/styles/tokens.css:415,426,484); slot src/features/run/RunWidget.tsx:180-192; Run, Debug, Stop :236-318 | Build stands inside the Run group src/features/build/BuildTitleItem.tsx; `+N` RunningItem.tsx names no place; branch src/features/vcs/index.ts:162 | place button; Build's own group, arrow, mark and state; faces in the mark; no jump to an agent's run (today src/features/run/index.ts:784 jumps) | 31, 36, 37, 39, scene 37 |
| **RunTask**<br>`all/all-RunTask.png` | On the tab of CRT-733: the same buttons work in its worktree. It is built, and the Tester runs the API there | - | worktree of a tab F/place/context.ts:71 | Run and Build in the worktree of the tab (F1-F9 in the appendix: a run has no root, crates/ide-run/src/lib.rs:286); branch of the tab src/features/vcs/activeRepository.ts:16 | 12, 36, 37, 39, scene 37 |
| **RunTaskLight**<br>`all/all-RunTaskLight.png` | The same in Islands Light | tokens | as RunTask | as RunTask | 36, 37, scene 37 |
| **RunPlaces**<br>`all/all-RunPlaces.png` | Where: it follows the tab, or stays at one place. What is wrong or runs in a place is said beside it | `Menu` keyboard | - | menu Follow the Tab / Keep one place; state per place; tasks nobody is on (only opened details are known) | 13, 31, 36, scene 37 |
| **RunNarrow**<br>`wide/RunNarrow-1100.png` | A window of 1000 px: everything still fits. Narrower than this, the branch is cut first, then the port and the count go, and the buttons stay | sharing of room src/workbench/toolbarLabelWidth.ts | slot leaves at 900 src/features/run/RunControl.module.css:156 | branch is cut first (today the opposite is asserted, e2e/mainToolbarLayout.spec.ts:86); 860 rules for place and Build | 36, 37, scene 37 |
| **RunOpen**<br>`all/all-RunOpen.png` | The API runs in two worktrees and in the project itself, each on its own port; below, what CRT-733 can start, its own API flow and checks included | row actions, Edit Configurations src/features/run/ConfigChooser.tsx | Running list ProcessRow.tsx (no place, no face); search words :510; 400-500 px | one configuration in several places (src/workbench/flutterDevices.ts:124 compares only the id and stops the other); "Start in"; "Only in CRT-733"; Stop All of Yours | 12, 38, scene 37 |
| **RunOpenLight**<br>`all/all-RunOpenLight.png` | From the board, in Islands Light: the same list, and a start goes to the project itself | tokens | as RunOpen | as RunOpen | 38, scene 37 |
| **RunTaken**<br>`all/all-RunTaken.png` | Taken over: the Tester's run is yours now, its console is open, and you can hand it back | console stop and hide src/features/run/RunView.tsx:267 | header of an agent's run :282 | owner of a run, Take Over, Hand Back, the rule that stops agents from touching it | 12, 38, scene 37 |
| **RunWaits**<br>`all/all-RunWaits.png` | Memory is at its limit: your start waits in line and goes by itself, or now if you say so | why agents' starts wait F/manage/limits.ts:401 | popup row F/manage/LimitsPopup.tsx:318 | own starts ask the limit (`run_start` never does); hourglass, Waits, Start Now, Do Not Start | 04, 12, 27, 37, 38, scene 37 |
| **BuildRunning**<br>`all/all-BuildRunning.png` | Run was pressed and the code had changed: Build shows how far it is, Run starts after it | Run is locked while it builds RunWidget.tsx:200-213 | share known only for the IDE's Java build and Maven modules, and dropped at src/features/build/store.ts:501 | line over the Build group, "Stop Build", Build Before Every Run as one switch | 13, 37, 39, scene 37 |
| **BuildFailed**<br>`all/all-BuildFailed.png` | The Builder's build of #49 failed: the hammer carries a red mark in the title bar, and the Build window has the errors | error tree and log src/features/build/BuildView.tsx | header without time, place, person; one build per window src/features/build/store.ts | red mark, menu with errors, Build Again in the place, state per folder (crates/ide-host/src/mcp/run/build.rs:59 builds the window's project) | 13, 39, scene 37 |
| **BuildFailedLight**<br>`all/all-BuildFailedLight.png` | The same in Islands Light | tokens | as BuildFailed | as BuildFailed | 39, scene 37 |

## Notices

| Artboard | Shows | Done | Partial (what is missing) | Missing | Packages |
|---|---|---|---|---|---|
| **Notice**<br>`all/all-Notice.png` | Something you did: one line with Undo. It unrolls from its icon in a fifth of a second and nothing beside it moves. Set a card aside to see one come in | Undo with focus back src/workbench/StatusNews.tsx:319-335; clock stops on hover :77-99; `role` :264 | at the right of the bar src/workbench/StatusBar.module.css:48-59; tint and stripe StatusNews.module.css:3-36; slides up 6 px :37-42; 10 s src/workbench/notificationStore.ts:206 | in place of the path; unrolls from its icon; 8 and 12 s; tone `ok` | 16, scene 42 |
| **NoticeWarn**<br>`all/all-NoticeWarn.png` | Something to act on: the icon carries the tone, the words stay in the bar's own ink, the action is one click. It stays until handled; 1 of 3 steps through the others | 1 of 3 :336-346, wheel :276-283 | ✕ hides all :357-364 | action as text (asserted absent in StatusNews.test.tsx:158); stays until handled (5 minutes today, notificationStore.ts:212); a sender for "Memory is at its limit" | 16, scene 42 |
| **NoticeError**<br>`all/all-NoticeError.png` | A failure on the tab of #49: what, where, and Fix with Claude | Fix with Claude :151, place label :304-309 | as an icon button; place inside the big button | place as its own link; stays until handled | 16, scene 42 |
| **NoticeLight**<br>`all/all-NoticeLight.png` | The same in Islands Light | tokens | as NoticeWarn | as NoticeWarn | 16, scene 42 |
| **NoticeNarrow**<br>`wide/NoticeNarrow-1100.png` | A window of 1000 px: the sentence gives way, the place and the buttons keep their size, and the whole text is in the tooltip | text gives way e2e/statusNews.spec.ts | the place shrinks too | place and buttons keep their size, whole text in the tooltip | 16, scene 42 |

## Make a project a factory

| Artboard | Shows | Done | Partial (what is missing) | Missing | Packages |
|---|---|---|---|---|---|
| **SetupFind**<br>`all/all-SetupFind.png` | A project without a factory has no Work tab. Shift twice, type factory, Enter: the command opens it | no Work tab without a factory F/board/tabs.ts; category at the right | action `factory.setup.enable` F/setup/activate.ts:65-79: other title and icon, starts reading at once | title with the project's name; opens the start page and starts nothing. The note inside the row is not built (footer keeps it) | 32, scene 43 |
| **SetupSettings**<br>`all/all-SetupSettings.png` | The same button in Settings, Software Factory | page exists F/manage/settingsPages.tsx:91 | empty state "This project has no factory" :24-50 | project row with Make It a Factory, two sentences, close and open Work | 32, scene 43 |
| **SetupStart**<br>`all/all-SetupStart.png` | The Work tab opens on one button. Press Make It a Factory: the whole flow plays from here. Not Now closes the tab again | - | "Set Up a Software Factory…" F/board/Board.tsx:65-90 | start page, what is known before reading (no command), Not Now, tab that stays | 07, 32, scene 43 |
| **SetupReading**<br>`all/all-SetupReading.png` | Reading: work that already exists comes onto the board as it is found, and the facts fill in above it. Press Stop, then Go On | reading saves, stops and goes on H/discovery.rs; `setup.found` grows | progress words F/setup/Reading.tsx:38-44; `DoneRail counted` F/board/Lane.tsx:197 | header with progress on Work; facts; cards in their columns (`FoundTask` has none); trying main; the Lead's lines | 06, 07, 32, 33, scene 43 |
| **SetupReady**<br>`all/all-SetupReady.png` | The plan: three solid cards are the team's, dashed ones stay with their owners. Click any fact or card to correct it, then Start | start blocks on nothing; files it adds F/setup/Review.tsx:375; dashed style F/board/card.module.css:30 | Review step F/setup/Review.tsx:362; merge and accept edits | plan on the board; Start on 3 Tasks; order; whose a card is; reasons; menus Finished work and Limits; Forget What Was Found; Lead before the start | 06, 07, 32, 33, scene 43 |
| **SetupReadyLight**<br>`all/all-SetupReadyLight.png` | The same in Islands Light | tokens | as SetupReady | as SetupReady | 32, 33, scene 43 |
| **SetupCard**<br>`all/all-SetupCard.png` | A card says where it came from. A wrong match is taken off with its cross, and Hand to Team makes it the team's | `Popup` with focus and Esc src/ui/Popup.tsx | evidence texts F/setup/Findings.tsx | popover of a card, "Not part of this", Hand to Team before the start, popovers of the facts | 06, 33, scene 43 |
| **SetupStarted**<br>`all/all-SetupStarted.png` | Started: the same board, now running. What was found and the way back stay in one line | tag Next, "writing its checks", status "1 task" | notice row F/board/Notes.tsx:48-63 | strip with What Was Found, Undo the Start, Dismiss (an accepted review is hidden, H/discovery.rs:87); goes on from your branch | 08, 32, scene 43 |
| **SetupUndoLight**<br>`all/all-SetupUndoLight.png` | Undo the Start, in Islands Light: what goes and what stays. Press it to be back at the plan | model for the dialog F/manage/TurnOff.tsx | - | undo of a start, in the host too; Removed / Stays | 08, 32, scene 43 |
| **SetupNoGit**<br>`all/all-SetupNoGit.png` | Not in Git: the same button does that first, and says what goes in | title bar says No Git Repository; reading works without Git | file list with boxes src/features/github/share/shareProject.tsx:100-205 | repository and first commit from here, ignore list, count | 07, 32, scene 43 |
| **SetupRemote**<br>`all/all-SetupRemote.png` | On a server over SSH where no agent is installed: the button installs it there and goes on | `agentCliInstall` works on the host | words F/setup/HostChoice.tsx | install and go on; Another Agent…; crumbs of the server | 07, 32, scene 43 |
| **SetupTool**<br>`all/all-SetupTool.png` | A tool is missing: Build and Tests say so, and Install runs it where you can watch | `ide_sdk::dotnet::status`; run in a terminal F/setup/MissingRunner.tsx:106-125 | other tools only by exit 126/127 | amber fact, popover with Install | 07, 33, scene 43 |
| **SetupFailing**<br>`all/all-SetupFailing.png` | Tests already fail on main: repairing them goes first, or Leave Them | no task is blamed H/landing.rs `known_suite` | counts only (`checks::counts`) | "2 of 311 fail", list, Repair first, Leave Them; names only where the output has them | 07, 33, scene 43 |
| **SetupNothing**<br>`all/all-SetupNothing.png` | No open work was found: the Lead asks the one question left. Pick an answer or write your own, and Start appears | `SetupQuestion` type | question in Review with an answer already set | one question that waits, free answer that makes a card | 06, 32, 33, scene 43 |
| **SetupNarrow**<br>`wide/SetupNarrow-1100.png` | A window of 1000 px with the Lead hidden: the button is above the board, so nothing is lost | board scrolls, Done sticks F/board/board.module.css | - | facts fold, Ask the Lead button | 32, scene 43 |

## The Committer

| Artboard | Shows | Done | Partial (what is missing) | Missing | Packages |
|---|---|---|---|---|---|
| **CommitTask**<br>`commit/CommitTask.png` | A task just handed over: 2 commits, 5 files left out. Click "2 commits" or the Left out chip to see them | the diff of a task F/task/ChangesPage.tsx | one commit of everything at the hand-over, H/tools.rs:1163 → H/git.rs:89 `commit_all` (`add -A`, `--no-verify`) | Committer as a role (E/model.rs:45 has none), 2 commits with messages, 5 left out, row Commits in Details, history line | 09, 10, 11, 20, 34, scene 42 |
| **CommitLeft**<br>`commit/CommitLeft.png` | Changes: what is in each commit, and what is not. The line above the diff says why, with Include, Move to Its Own Task and Discard | diff viewer src/features/vcs/DiffEditor.tsx | file list in the order of the diff F/task/changesDiff.tsx | groups, reasons, bar with Include / Leave Out / Move to Its Own Task / Discard, Undo | 09, 11, 34, scene 42 |
| **CommitLeftLight**<br>`commit/CommitLeftLight.png` | The same in Islands Light, on a key that was found: it never goes in, and it is not shown | agents may not read secret files by name E/policy.rs:22-24,476 | names and scrubbing for setup only E/setup/evidence.rs:229-317 | scan of content at a commit, masking before any agent or page, Not a Secret | 09, 34, scene 42 |
| **CommitWork**<br>`commit/CommitWork.png` | While it sorts: an hourglass on Commits, and the task is with the Committer | - | - | state "sorting", hourglass, task is with the Committer | 05, 10, 34, scene 42 |
| **CommitClean**<br>`commit/CommitClean.png` | Nothing left out, in Islands Light: one row and one line of history, no message | - | a clean hand-over is one commit today | one row and one line of history, no message | 34, scene 42 |
| **CommitAsk**<br>`commit/CommitAsk.png` | A file that could go either way. It stays out until you answer, so nothing waits | questions on a card and in the Lead window F/shared/NeedsBadge.tsx, F/board/Dock.tsx | "not blocking" exists | the either-way question and its three answers; file stays out meanwhile; reminder before the pull request | 11, 30, 31, scene 42 |
| **CommitSecret**<br>`commit/CommitSecret.png` | A key inside a file the task needs: held back, with the way out as the first answer | - | - | held back, "Move It to .env.local" / "Not a Secret"; Builder is told by file and line only | 09, 10, 11, 34, scene 42 |
| **CommitTeam**<br>`commit/CommitTeam.png` | A member of the team like the others, with the rules it keeps to. Press Edit | team table data F/manage/Delegation.tsx | - | row Committer, section What the Committer keeps to | 11, 28, scene 42 |
| **CommitRules**<br>`commit/CommitRules.png` | The rules are changed where they stand. The message shows an example of each style | - | - | rules in the delegation and their fields, example of each message style | 28, scene 42 |
| **CommitHealth**<br>`commit/CommitHealth.png` | Left out again and again: Health offers one line in .gitignore | suggestions as a mechanism E/health.rs | - | suggestion "Left out of every commit" → .gitignore | 03, 25, scene 42 |
| **CommitOwn**<br>`commit/CommitOwn.png` | The Commit window with your changes. Press Sort and Commit | Commit window src/features/vcs/CommitView.tsx | agent writes one message src/features/vcs/agentCommit.ts | Sort and Commit… | 10, 35, scene 42 |
| **CommitOwnPlan**<br>`commit/CommitOwnPlan.png` | Two commits are proposed, in Islands Light. Edit a message, move a file, then one press. Nothing is pushed | commit with hooks and cancel crates/ide-vcs/src/lib.rs:2022; undo of a commit :2162 | - | plan with several commits, moving files between them, Create 2 Commits, Undo | 10, 35, scene 42 |

## Motion

| Artboard | Shows | Done | Partial (what is missing) | Missing | Packages |
|---|---|---|---|---|---|
| **MotionSheet**<br>`motion/MotionSheet.png` | The motion sheet: press Play on a row to see it again, or A Quarter Speed first to see how it moves | `--dur-fast`, `--dur`, `--dur-slow`, `--ease` src/styles/tokens.css:506-554; `reducedMotion()` src/platform/motion.ts:6 | five own @keyframes: F/board/card.module.css:53, F/board/board.module.css:283, F/board/BrowserView.module.css:110, F/shared/Message.module.css:715, F/task/Activity.module.css:152 | travel, making room, reading in, leaving, counting, drawn marks, trace; three new times and `--ease-leave`; sentences in DESIGN.md | 14, scene none (14: `e2e/motion.spec.ts`) |
| **MotionSheetLight**<br>`motion/MotionSheetLight.png` | The same in Islands Light | tokens | as MotionSheet | as MotionSheet | 14, scene none (14: `e2e/motion.spec.ts`) |
| **MotionAsk**<br>`motion/page-ask-1.png` | Ask the Lead. Press the arrow in its box: your words go up into the conversation, it writes, and the answer lands | - | pulse "beat" while someone writes | words go from the box into the talk, three dots, answer read in | 31, scene 42 |
| **MotionChat**<br>`motion/page-chat-1.png` | Ask on a task. Press the arrow in the box at the bottom, wait for the answer, then press Close: both go up into Activity | - | - | same over the docked box; closed, both go up into Activity | 23, scene 42 |
| **MotionAttach**<br>`motion/page-attach.png` | Point at the comment of Ida Holm and press its speech bubble: the comment comes down to the box | - | - | comment comes down to the box | 22, 23, scene 42 |
| **MotionStory**<br>`motion/page-story-1.png` | Work that flows in. Press Add It in Waits for you: the fourth criterion comes in, then the Builder, the Tester and the merge, one after the other | live updates of the page (events) | `at-work` pulse | rows arrive with room and tint, marks are drawn, words change | 21, scene 42 |
| **MotionBoard**<br>`motion/page-board-1.png` | A card that travels. Press Add It in Waits for you and watch CRT-733 go through the columns | cards arrive with a fade F/board/card.module.css:53 | - | a card travels between columns, others make room, counts | 30, scene 42 |
| **MotionHand**<br>`motion/page-hand.png` | Press Hand to Team on CRT-820: the dashed ticket becomes a card of the team where it stands | - | the task page is opened instead of staying on the board F/task/ticket.ts:35 | ticket becomes a card where it stands; notice | 30, scene 42 |
| **MotionHealth**<br>`motion/page-health.png` | Health. Press Add the Check: the suggestion goes to what is in effect, and every count follows | - | - | suggestion travels to In effect | 25, scene 43 |
| **MotionHealthAsk**<br>`motion/page-health-ask-1.png` | Health in Islands Light. Press the arrow in the box: the Lead answers with a new suggestion | - | - | as MotionAsk, new proposal arrives first in the list | 26, scene 43 |
| **MotionTicket**<br>`motion/page-ticket.png` | Opening in place. Press the expand button of the ticket, then a criterion | - | - | ticket and criterion open by height | 18, scene 42 |
| **MotionRun**<br>`motion/page-run.png` | Press the hammer, or open the run list with the arrow beside the name | menus have their own fade in src/ui | sweep of a running build RunControl.module.css | build line, drawn check, rows of the run list | 37, 39, scene 37 |
| **MotionLead**<br>`motion/page-lead-1.png` | Press Hide on the Lead window, then Agents on the right to have it back. Islands Light | Hide and Agents work | window appears at once | comes 220, leaves 140, board does not move; button unlit while hidden | 31, scene 42 |

96 artboards.

---

# Appendix A. One task page


Design: `scratch/wb2/src/{one,task,ticket,comments,css}.mjs`, `scratch/wb2/logic/{one,task,comments,data}.js`. App: working tree of the repository as read (uncommitted changes included). Nothing was built, tested or run; every "will break" below is read from the assertion, not observed.

Short paths: `task/` = `src/features/factory/task/`, `shared/` = `src/features/factory/shared/`, `board/` = `src/features/factory/board/`, `fac/` = `crates/ide-factory/src/`, `host/` = `crates/ide-host/src/`.
Status: **done** / **partial** / **missing**.

Contents: 0 verdict · 1 which page serves what · 2 elements by area (A–J) · 3 artboards → areas · 4 answers to the special questions · 5 must keep a home · 6 seams · 7 backend needs · 8 files touched · 9 tests · 10 cannot be built / traps · 11 open questions

---

### 0. Verdict

Today there are **two** pages: the task page (`task/Overview.tsx`) and the ticket page (`task/TicketPage.tsx`, 985 lines) with two renderers of the same Jira text, two comment models, two write boxes and two asides. The design is one page with: overview → ticket card → criteria → activity → docked chat, and one aside. Nothing of the page is `done` as a whole; the parts that carry over almost unchanged are the header buttons, the message folding ("Show All" + "and a table, 3 steps"), the comment record in the engine, and the "who did what" lines of checks.

New from zero: overview text (backend too), ticket card, one document renderer with a real table + table dialog, History (needs Jira changelog), docked chat with live exchange, post-at-once with Undo, Details as an overlay, `hourglass` and `expand` icons.

---

### 1. One page for both

| Today | Where |
|---|---|
| `openTask(id, view?)` → tab `factory.task:<id>` (`TASK_KIND`) | `task/open.ts:78`, `task/places.ts:6,86-89` |
| Task page, by card: mirror card → `<TicketPage>`; review card → `<ReviewPage>`; else `<Overview>` | `task/TaskPage.tsx:198-241` (218-225, 227) |
| `openTicket(key)`: **mirror** card → `openTask(card.id)`; else separate tab `factory.ticket:<KEY>` (`TICKET_KIND`) | `task/ticket.ts:13` and following |
| `cardOfTicket` finds only mirror cards, so a ticket the team works on opens a **second page** beside its task | `shared/ticketSummary.ts:23`; the right helper exists: `taskOfTicket` `:17` |
| `TICKET_KIND` editor kind is restorable | `task/activate.ts:100-106` |
| The Lead's box reads the ticket tab as `{place:"ticket:KEY", task:null, ticket:key}` | `place/context.ts:122-126` |

**Call sites of the ticket page** (all through action `factory.ticket.open` `task/activate.ts:166-173`, unless noted): `board/Card.tsx:224`, `board/Standup.tsx:411`, `board/menu.ts:115`, `shared/MessageText.tsx:96`, `shared/comments.ts:207`, `shared/needs.ts:112`, `task/JiraText.tsx:51`, `task/Properties.tsx:220`, `task/review.ts:67` (used by `ReviewPage:63`, `ReviewAside:98`), `sample/ticket.ts:380`; direct `openTicket`: `TicketPage.tsx:617, 927`. `factory.ticket.handOver`: `board/menu.ts:216`, `sample/ticket.ts:431`.

**Call sites of the task page** (`factory.task.open` / `openTask`): `board/{BrowserView:540, Team:221+295, notify:108, Standup:402, Plan:362, Board:304, SetAside:47, menu:91, Dock:130+187}`, `shared/{Message.tsx:392, ui.tsx:210 (TaskRef)}`, `task/{doing:26, activate:122+322, reviewActions:36, open:203, LinksPage:36, TicketPage:566}`, `manage/{search:100, Edits:125+199, Versions:63, Memory:205, Sources:151}`, `place/WorktreeBar:50`, `src/features/agents/store.ts:1927`.

**Not this page:** `jira.ticket.open` / kind `jira.ticket` is the separate Jira feature's editor (workflow-cards `links.tsx:82`, agents `SessionDetails:510`, azure-devops `PrTab:102`). Leave it.

**What must happen**
- Keep the id `factory.ticket.open {key}` (11 call sites and 8 tests rely on it). Resolve: `taskOfTicket` → `openTask(id)`; else mirror card → `openTask(card.id)`; else the ticket tab.
- `TICKET_KIND` stays registered: a saved `factory.ticket:<KEY>` tab must still restore. On mount, when a card or task for the key exists, it must **replace itself** by the `factory.task:<id>` tab (no two tabs of one thing). Same when a card appears while it is open.
- Links to the ticket *from inside its own page* (`JiraText:51`, `Properties:220`) would now open the page they stand on. In the design those keys open **Jira** (tip "A Jira issue, linked automatically. Opens CRT-733 in Jira").
- Hand to Team already keeps the card id and clears `mirror` (`handOver` `task/ticket.ts`), so the tab survives; only the content swaps.
- A ticket with **no card** (opened from a link, not on the board) has no numeric id. Everything stateful is keyed by it: `useActivity.tasks`, `seenAt`, `boxPlace`, drafts, `act({type:"post"|"comment…", task})`. That page can show and post to Jira (`ticketComment`), nothing else.

---

### 2. Elements

#### A. Header (`taskHead`, `ticketHead`)

| Element | Status | Today → differs |
|---|---|---|
| 40px bar, back 28px "Back to the Board ⌘[" | partial | `task/TaskHeader.tsx:98-108`; title in a view is "Back to #52" (`:103`), design "Back to the task" sits on the pressed view |
| Stage chip h22 | partial | StatusChip + "Stuck" `TaskHeader.tsx`; design adds tip "Status" / "<stage>, waits for your answer" and one word set Planned/Building/Testing/In review/Done/Needs you/Stuck |
| Ref: Jira key as link with ticket icon (opens Jira), else `#52` mono 12 | missing | shows `#id` always `TaskHeader.tsx:113`; the key is only in Properties. Needs the shared `ref` helper, see E-ref below |
| h1 13/600 ellipsis | partial | same style; must keep a **min-width** (trap 10.2) |
| Views Changes 3 · Checks 3/3 · Flows 6/6 · Usage 412k, h26 r6, pressed | done | `TaskHeader.tsx:116-131`, counts `task/taskViews.ts:10-17`; arrow keys along the views stay. Tip "Open Changes"/"Back to the task" missing |
| Worktree chip h24, branch icon, mono 12 | partial | `TaskHeader.tsx:31-70` has a **menu** (Copy Branch Name, Copy Worktree Path, Back to Your Files); design is a chip with the tip "This tab works in the task's worktree, …, on fix/…. Files, changes, runs and the terminal you open here are the task's." Keep the menu, add the tip. Hidden when planned/done |
| `#th-side` info button "Details" (≤640 and only on the overview), aria-pressed | missing | belongs in TaskHeader; icon `info` exists |
| More 28px "More About This Task" | partial | `place/TaskTools.tsx` → `task/menu.ts:104 taskMenu`. Label "Ask the Lead About #52" `:119` → by ref; "Copy Name" `:182` → by ref; missing entries: the views as checked items, "Open CRT-733 in Jira", "Read Again from Jira" |
| Narrow: ≤760 tree hidden; ≤640 Details shown, views from the 4th hidden; ≤540 from the 3rd; ≤440 all hidden (they stay in More) | partial | today ≤860 the views **wrap to a second row**, ≤460 tree text hidden (`TaskHeader.module.css`) |
| Ticket header: chip with ticket icon (info) + Jira status, h1 = Jira summary, key **after** the title, "read 1 min ago"/"as read at 14:40", "Open in Jira" ghost, More "More About This Ticket" (Open in Jira, Copy Key, Copy Name, Read Again from Jira) | partial | `TicketPage.tsx` header + `:468-479`. Age words: `task/ticketModel.ts:28 ago`; `dossier.readMs/offline` exist |

**Ref by key everywhere.** ~80 places write `#${id}`; there is no helper (`board/waits.ts:28`, `board/BrowserView.tsx:66`, `board/model.ts:112`, `board/Card.tsx:217` each do their own). For this page: `task/activate.ts:62` (tab title), `task/TaskHeader.tsx:103,113`, `task/menu.ts:119,182`, `task/doing.ts:21`, `task/open.ts:65,145`, `task/TaskPage.tsx:211`, `task/banner.tsx:25`, `task/LinksPage.tsx:125,225,278`, `task/usageActions.ts:49`, `task/checksActions.ts:92`, `task/flowActions.ts:82`, `task/CoveragePane.tsx:265`, `shared/MessageText.tsx:68`, `shared/Message.tsx:355,393,549`, `shared/needs.ts:61,142`, `shared/decide.ts:56`. Base to reuse: `ticketOf(card)` `shared/ticketSummary.ts:5`. **`linkTo` `shared/mentions.ts:17` (`#42/message-a1`) and the `#n` the Lead reads are data, not text: do not change them.**

#### B. Overview

| Element | Status | Notes |
|---|---|---|
| Goal paragraph, strong, 13/20, 72ch, right margin 60 | partial | `task/Overview.tsx` renders `detail.goal \|\| card.title`; no reading width of its own, `.main > article` max 760 (design 780) |
| Lead-written lines with ok/fail/bell/ring icon | **missing** | no field anywhere (§4.2). A computed fallback can be built from `card.line`, `checks`, `pullRequest`, `candidates`, waiting decision |
| Last line with "Answer" → filter All, newest first, scroll to the question; "Open the Flow" on a failed flow | missing | `setActivity` + scroll; `openTaskSubView(task,"flows",{step})` `task/taskViews.ts:63` |
| Two 24px icon buttons: chat "Ask the Lead about this, or say how it should read" (aria-pressed), more "Reword it, and more" | missing | icons `toolwindow-comments`/`comment-reply`, `more-horizontal` |
| Menu "Overview": head "Ask the Lead to reword it", Shorter / Plainer Words / More Detail (checked), Say How It Should Read…, Put the Lead's First Wording Back (only when reworded), Copy | missing | `ui/Menu` supports heading/checked |
| Ask form h32, chips, send 24; Esc closes, Enter sends | missing | new component; send key: trap 10.9 |
| Talk log under it, last 4, "is writing…", "Earlier, in Activity", Undo | missing | lines derive from messages about the overview (§4.4) |
| Stage texts (planned/building/failed/review/done, fallback) | missing | design copy in `design/work-board/canvas-source/logic/one.js`; planned/hold wording exists as `Agreed` `Overview.tsx:20-35` |
| Ticket not started: "Yours in Jira, not started. The team leaves it alone until you hand it over." + **Hand to Team** primary | partial | `TicketPage.tsx` Banner: heading "Yours in Jira, not started/in progress" + "Its 4 criteria become the task's checks." → one sentence, no box; `handOver` exists |
| Followed: "Ida Holm works on it. You follow it, and the team does not touch it." + **Stop Following** | partial | Banner "Ida Holm works on it. You follow it"; `stopFollowing` with Undo exists |

#### C. Ticket card

| Element | Status | Notes |
|---|---|---|
| Bordered r8 card under the overview: ticket icon, key (opens Jira), summary 600, "● Changed 5 min ago" in link colour | partial | `task/JiraText.tsx` region "Jira ticket" `:45`; key → `factory.ticket.open` `:51`; no summary, no "changed" |
| Expand/collapse icon 24px "Read the Whole Ticket" / "Fold the Ticket", aria-expanded | partial | text toggle "Read"/"Less" `JiraText.tsx:66` |
| Closed: first paragraph, 2 lines, whole row clickable | missing | today closed = header only |
| Open: whole description in the document renderer | partial | `WrittenText`/`MessageText` there; `TicketPage` uses `useMarkupHtml` + `dangerouslySetInnerHTML`. Two renderers → one |
| "Changed …" | partial | data: `issue.updated`, `card` `CardUpdate{source,kind,who,text,atMs}` (newest one only, cleared by `markSeen`). "Changed since you last looked" needs its own seen-mark |
| Ticket pages: open by default, no task above | partial | today it is the page itself |

#### D. Document renderer (ticket, comments, messages)

Base: `shared/message-blocks.ts` (`blocksOf` `:323`, `spansOf` `:139`, `Block` `:20`) + `shared/MessageText.tsx` (`WrittenText` `:445`, `MessageText` `:384`).

| Element | Status | Differs |
|---|---|---|
| 13/20, 72ch, `text-wrap: pretty`; 8 between blocks, 16 before / 4 after a heading | partial | `MessageText.module.css`: line-height 18, `.blocks` max 640 |
| h3 13/600 | partial | `Block` heading has no **level** |
| Lists, right-aligned marker | partial | gap/marker width differ |
| Quote with 2px edge + "by" line | partial | quote exists; no author; panels arrive as quote with bold title |
| Code 12/18 mono on code-bg **with token colours** | partial | `code{text}` drops the fence's language; `highlightInto` exists in `@/editor/lsp/markdown` (used by `src/features/plugins/views/ContentMarkdown.tsx:3`) |
| File chips h24 icon + name + **size**, "Attached in Jira. Opens here" | partial | `FileChip`: no size; opens in the browser, tip "Open it where it is attached" |
| Inline: bold, @mention, `#n`, KEY, `code` | partial | keys link only when known → `factory.ticket.open`; mention shows the Jira **login** (`[~user]` → `@user`) |
| Table: r6 frame, 12/18, sticky first column, number columns right, long text min 168, hover row | partial | `.written .table`: 12/16, nowrap, no sticky, no alignment by content |
| Column grips: 7px `role=separator`, `Width of <h>`, "Drag to resize. Arrow keys work too", ±16, min 56 | missing | new; no shared helper in `src/ui` (`Splitter` is for panels). Own drags exist in `src/features/database/Grid.tsx:996` (`lockDragCursor("col-resize")`) and the VCS log; features may not import each other |
| "Expand the Table" 22px in the sticky last header cell | missing | icon `expand` missing |
| Table dialog: caption, "4 rows", Reset Widths, Copy (tab-separated), Close, Esc; widths kept apart from inline | missing | `src/ui/Dialog.tsx` (portal, focus trap, focus return). DESIGN.md:293 says dialogs **never dim** the workbench; design has a 32 % backdrop → follow DESIGN.md |
| Empty header row (wiki tables without `\|\|` header) | missing | wiki.rs writes an empty GFM header row; must render as no header, dialog/grips need another label |

#### E. Acceptance criteria

| Element | Status | Notes |
|---|---|---|
| h2 "Acceptance criteria" / Done: "What works now"; "3 of 3 pass" / "1 of 3 pass, 1 failed" / "0 of 3 pass" | partial | `task/CheckList.tsx:141-171`, region "Checks"; "When this is done"/"What works now"/"Checks"; "2 of 3, 1 failed" |
| Row: icon 16, sentence ellipsis, faces, time | partial | faces `standing.ts:108 facesOf`; no time column (data `TaskCheck.atMs`) |
| Failed row **open** by default; opened rows list each agent's deed, tips "Opens Changes"/"Opens the flow" | partial | `didFor` `standing.ts:113` gives the lines; failed shows only the last deed below |
| "added by the Lead" + tip | missing | no origin on `TaskCheck`; derive: not matched by `criteriaOf(issue, task)` `ticketModel.ts:90` (matches same words only → a reworded criterion is wrongly "added") or add a field |
| Ticket: "They become the task's checks"; followed: no note | partial | `TicketPage.tsx:652-658` other notes ("checked by #52") |

#### F. Activity

| Element | Status | Notes |
|---|---|---|
| Pills All / Comments n / Team n / History n (hidden at 0) | missing | today one Menu "Show in the Activity" `Activity.tsx:298-326`: Everything / Only What Is for You / Only Jira and Pull Requests / Only the Team / Only Changes |
| Filter icon with count: "By whom" (counts), on History "Kind of event" (Status, Jira, Pull request, Code, Decisions), "Show Everything"; tip "Showing 4 of 11: Jira" | missing | `StreamFilter` `stream.ts:22` must become `{tab, who:Set, kinds:Set}` |
| Order toggle "Newest First ↓"/"Oldest First ↑", default **newest first** | missing | `rowsOf` sorts oldest first `stream.ts` end; owner asked for newest first. Side effects: trap 10.1 |
| Day separators | missing | `day()`, `daysAgo` in `shared/format.ts` (`daysAgo` is private) |
| History rows (26px, 12/18, icon 14, who 11, time 34 right) | missing | only `status` and `event` rows exist; derivation §4.3 |
| Message row flat: face 20, who 600, time, state **icon**, hover actions, 2px left edge | partial | `Message.tsx` rows have face + name; comments are framed **cards** with header and footer bars `CommentCard.tsx:287` |
| State icons: blue dot New / bell Waits for you / tick Answered, Read by the Lead, Resolved | partial | words + `CommentMark = "new"\|"bell"\|"work"\|"check"` `CommentCard.tsx:66` |
| One chat action "Reply or Ask About It" + more "More About This Comment" (Copy Text, Open in Jira / on the Pull Request / Copy Link) | partial | five separate actions (Reply, Send to the Team, Ask the Lead, Resolve/Reopen, More) + `MessageMenu`; rest needs a home (§5) |
| File:line chip | done | `shared/FileLabel.tsx`; tip differs |
| Source label "Jira"/"Pull request 8768" | partial | header of the card |
| "re" line | done under another name | `Answered` quote line in `Message.tsx`, only when not directly under its question |
| Body with "Show All"/"Show Less" + "and a table, 3 steps" | **done** | `WrittenText` `MessageText.tsx:445` |
| Result chips "+26 −1", "step 4 failed" | partial | `ProofChip`/`Made`/`Checked` render whole blocks `Brought.tsx:185,312` |
| Nested replies face 16, 1px edge | partial | replies in the card |
| Drafted reply frame | partial | `CommentThread` Pending/Decide: Post in Jira, Post and Resolve, Change, Discard |
| Ask row "@You …" + answer buttons; then "✓ You answered Add It" | partial | `Question` row in `Activity.tsx` + shared decision card (options, impact, proof, stale alert); design shows only two buttons |
| "Nothing of this kind yet." | partial | filter-empty text exists in other words |
| New-since mark | done, not on design | `Activity.tsx:536`, keep |

#### G. Docked chat

| Element | Status | Notes |
|---|---|---|
| Docked to the column's bottom, border-top, 780 wide, 8/24/12 | partial | `ActivityBox` + `WriteBox` float (r10 card, max 712, no dock line) |
| Destination **pills** Team / Jira / PR (only what exists; none with one) | partial | menu button `Where` `WriteBox.tsx:120`; logic done: `destinationsOf`, `Destination` `activityState.ts` |
| Hint in 3 words + tooltip: "To the Lead"/"To the Builder"/"As you"/"To Ida Holm" | partial | "No @ goes to the Lead", "Posts in Jira as you, after the team has checked it" |
| Placeholders | partial | "Leave a comment, or @ someone on the team" → "Write to the team about CRT-733, or @ someone"; "Comment on KEY in Jira" → "Comment in CRT-733"; "Comment on pull request N" → "Comment on the pull request" |
| Attachment row above (reply icon, who, text, × "Remove Esc"), Esc drops it, preselects the destination | missing | slot exists: `WriteBoxProps.over`; state belongs in `TaskActivityState` |
| Live exchange over the box: your line, "Lead is writing…", answer, chips, drafted reply with "Post in CRT-733" + "Edit First", "Posted in CRT-733 as you"; close "Close. It becomes a row in Activity" | missing | data exists (§4.4) |
| Jira/PR comment goes out **at once**, notice "Posted in Jira as you." + Undo | missing for tasks | today `commentWrite`/`commentReply` = draft, the Lead checks, the person posts. Ticket page posts at once without Undo (`TicketBox.tsx`) |
| Send 24 accent; Enter / Shift+Enter / Esc | partial | `useSendKey` honours the user's setting: keep |
| Mention list, attach files, Improve With Claude | app only | keep (§5) |

#### H. Details (aside)

| Element | Status | Notes |
|---|---|---|
| `<aside aria-label="Details">` 280px, own scroll, rows 26, label 82 | partial | task: aria-label **"Properties"** 277px `Properties.tsx:205`; ticket: "Details" 304px `TicketPage.tsx:317` |
| Status, Now with ("You, to answer" / "Nobody yet" / "Nobody, it is done") | partial | `Properties.tsx` |
| "Where the work is": Branch, Changes, Checks, Flows, Pull request, Build, Merged, each with a mark (tick/fail/**hourglass**/ring) and always present ("Not created yet", "None yet", "Not run yet", "Not open yet") | partial | rows exist **only when there is something**; no Merged row; no marks |
| "1 of 2 approvals, 1 comment" | partial | "open, 1 comment"; no required count (§7) |
| "Waits for your answer" / "Waits for 1 approval" / "Into main, version 8" | missing | derivable: waiting decision, approvals, `landing.version`, `pullRequest.target` |
| Ticket without task: sentence + rows Conversation/Branch/Commits/Pull request, hover × "Take the branch off CRT-806" + notice + Undo | partial | rows: `Linked` in `TicketPage.tsx:919` + `shared/ticketWork.ts`; take off = `undoChange{change}`; **putting back does not exist** |
| "In Jira": Status, Type, Priority, Assignee, Reporter, Sprint | partial | only on the ticket page `TicketPage.tsx:795` |
| "→ Move to Review" + tip "The pull request is open. Only you move a ticket in Jira" | done | `Properties.tsx:227-242`, `jira.ts nextStatus`, `moveTicketTo` with Undo |
| "Linked": Epic, Relates to, Blocks, Is blocked by, status ring, key, title | partial | ticket page only; relation words `ticketModel.ts:143` |
| "History" last 4 at 11/16 + "Show All 11" | missing | from F's derivation |
| Started "Today, 14:05"; Spent "$2.91, 461k tokens" → Usage | done / partial | `Properties.tsx`; capitalised day |
| Narrow ≤640: hidden, opens over the page from the right (min(300px,100%), shadow), Esc closes, focus back to `#th-side` | missing | today ≤640 the aside stands **under** the page and the whole page is one scroller (`Overview.module.css`) |

#### I. Colours, metrics, icons

| Design | App |
|---|---|
| line dark `#33353b`, light `#dddfe4` | **no single token**: `--border` light `#e9eaee`, `--border-strong`/`--border-popup` light `#d1d3d9`. Needs a value change or a new token + `pnpm gen:theme-docs`; owner asked for stronger borders |
| edge, edge-pop | `--border-strong`, `--border-popup` |
| accent-soft `#3871e129` | none; `color-mix(in srgb, var(--accent) 16%, transparent)` |
| code-bg | app `--code-wash` (fg 7 %) |
| row-hover | `--bg-hover` |
| radii 4/6/8/10, 11/12/13px | tokens exist |
| `hourglass`, two-arrow `expand` | **not in `src/ui/icons.tsx`**; nearest `fullscreen` `:438`, `maximize` `:437`. All others exist (`bell`, `info`, `filter`, `comment-reply`, `comment-add`, `git-merge`, `github-pr-merged`, `ticket`, `external-link`, `undo`, `step-pending`…) |

#### J. Keyboard and focus

| Behaviour | Status |
|---|---|
| Esc order: menu → attachment → ask form → Details overlay → view → page | partial: `TaskPage.tsx` `Frame` 130-168, `KEEPS_ESCAPE` `:67`; new layers must join it |
| Focus back after menu/dialog/overlay | done by `ui/Menu`/`ui/Dialog`; new for the overlay and × in the attachment row |
| ⌘[ back, arrow keys along the views | done |
| Focus survives a reload of the detail (`useKeyboardKept` `TaskPage.tsx:96`) | done; the new page must keep its `data-` hooks |
| Role `log` for trouble; live region for "is writing…"/answer | partial |

---

### 3. Artboards → areas

| Artboard | What it adds | Mostly |
|---|---|---|
| Task, TaskLight | review stage, all areas; light theme | A–I partial |
| TaskReword | menu, form, talk log, Undo | B missing |
| TaskChat, ChatWriting, ChatAnswer, ChatJira | box states, live exchange, Jira reply posted | G missing |
| TaskTicket | ticket card open, document | C/D partial |
| TaskTable | dialog, grips | D missing |
| TaskComment | long comment open, hover actions, state icons | F partial |
| TaskHistory, TaskHistoryJira | history tab, filter by kind | F missing |
| TaskNarrow, TaskNarrowDetails | ≤640 rules, overlay | A/H missing. The two PNGs in `shots2/all` were shot at 1440 and show nothing narrow; use `shots2/narrow/*.png` |
| TicketNew, TicketFollowed | ticket header, one sentence + button, found work, doc open | A/B/H partial |
| TaskBuilding, TaskFailed, TaskDone | stage texts, placeholders, failed row open, "What works now", Merged row | B/E/H |

---

### 4. Special questions

#### 4.1 How the ticket body reaches the UI
Jira Server/DC REST v2. **Wiki markup → GFM Markdown in Rust** (`crates/ide-jira/src/wiki.rs::wiki_to_markdown`), not ADF, not HTML. `JiraIssue{description, descriptionWiki, descriptionLossy, whatAndWhy, acceptance[], questions[], sections[{heading,level,markdown}], …}`; comments `JiraComment.markdown`.

Conversion today: headings → `#…`; nested lists; `{code:lang}` → fenced with lang; `{noformat}` → fence `noformat`; `{quote}`/`bq.` → `>`; `{panel:title=…}` → quote with bold title; info/note/warning/tip → quote starting **Info** etc.; tables → GFM; `[~user]` → `@login`; images → `![](file)`; `[^file]` stays as text; `[label|^file]` → link `(^file)`.
Lossy: colours dropped; `|` in a cell not escaped; multi-line cells unsupported; header cells inside a row flattened; table without header → empty header row; `{expand}`, `{toc}`, `{anchor}`, `\\` line breaks pass through as text.

Rendered today three ways: `WrittenText` (task page's Jira text, comments), `useMarkupHtml` + `dangerouslySetInnerHTML` (ticket page), plain `MessageText` (messages).
**One renderer needs:** heading level, code language + highlighter, quote author / panel tone, table component, file chip fed by `JiraAttachment{filename,size,url,mimeType}`, login → display name map (the dossier has assignee, reporter, comment authors), empty header rows, line breaks. `shaped()`/caption heuristics (`message-blocks.ts:384`) reshape an agent's prose; the ticket must be rendered **without** them.

#### 4.2 Overview text
Nothing named `overview` or `summary` exists on `TaskCard`, `TaskDetail` or `TaskRecord` (`fac/state.rs:267`). Nearest: `goal`, `card.line` (computed), `findings`, `TaskRecord.news`.
**Pattern to copy: the standup.** `Words{title,detail,ask,stand,at_ms}` (`fac/standup.rs:68`): `stand` is a fingerprint of the task's state, so stale words are dropped by themselves; `Asked{message,task,section,question}` ties a wish to its Lead message; `engine/standup.rs::{ask,write,answered}`; actions `StandupAsk/StandupWrite`; tool `board_standup` (`host/factory/tools.rs:414,965`); brief `prompts.rs:194,653`; permission rows `policy.rs:207,272,348`.
Shape needed on `TaskRecord` with `#[serde(default)]`: lines `{mark: ok|bad|you|none, text, action?}`, the Lead's first wording, tone, `stand`, `at_ms`, asked messages. Rewording = person's request → Lead → write; Undo and "Put the Lead's First Wording Back" are local swaps of stored text, no Lead turn.
Cost: one Lead turn per stage change unless the computed fallback is accepted between turns. Without a Lead, planned, or stale: fallback only.
`agents.askAside` (`shared/improve.ts`) could reword locally, but the owner asked for the Lead.

#### 4.3 History lines
| Line | Source now | Gap |
|---|---|---|
| X created the ticket | `issue.created`, `issue.reporter` | none |
| Priority A → B, by X | Jira changelog | `kind_of` in `ide-jira/src/activity.rs` ignores priority |
| Assigned to X, by Y; Jira status A → B; sprint; description/criteria edited | `jira_activity(base_url,key,limit)` (`host/ops/jira.rs:87`) | not called by the factory; capped `MAX_ACTIVITY = 20`; not in `JiraDossier` |
| "from here" | `LeadChange.ticket: TicketStep{key,from,to}` | the person's own move does reach the factory (`host/ops/jira.rs:203` → `host/factory/mirror.rs:92 moved`), but `MovedTicket{key,status,state,category}` updates the card only: no `from`, no history line |
| Linked by itself: the plan names KEY | `LeadChange` "Linked KEY…" | the reason is host English → `hostSentences.ts` |
| Status A → B | `detail.moves: TaskMove{state,atMs}` | states only, no "who"; "from" = previous row |
| Worktree created on `branch` | `workspace{state,path,branch,note,running}` | **no created time** (`fac/model.rs:1029`) |
| Sent back to the Builder, once | `candidates[].state = returned`, `rounds` | time = the round's `askedMs` |
| Pull request opened | `pullRequest.openedMs` | none |
| merged into main | `landing{version,commit,branch,atMs}`, `pullRequest.mergeCommit` | who merged unknown |
| You answered **X** | `decisions[].answer/answeredMs` | none |
| Status In review → Done, version 8 | `moves` + `landing.version` | none |
| Attachments/links added | changelog | not read |

Derive on the frontend (`stream.ts` is already the place that merges sources) from detail + one Jira history list.

#### 4.4 Question and answer in the chat
- `act({type:"post", task, text, replyTo, proof, pin})` → `receipt.message` = id of the person's message. Without `@` it is delivered to the Lead.
- `Message.deliveries[]`: `state` queued → pickedUp → answered/blocked/passedOn/notDelivered, `answer` = **id of the answering message**; that message has `replyTo` = the question. So "Lead is writing…" = queued/pickedUp, the answer = `deliveries[].answer`.
- **No streamed text**: the answer appears whole.
- `replyTo` must be a message of the same task ("An answer belongs in the conversation of its question"). A question about a **comment**, a **history row** or the **overview** cannot use it. `Message.about: TalkAbout{label,task,ticket,file,quote:TalkQuote{label,text,task}}` exists, but only `askLead` fills it, and `askLead` writes to the *project* talk (`task: null`), so the exchange would not show on this page. `post` needs an optional `about` (§7).
- A drafted answer to a comment: `TaskComment.draft{by,text,checked,postingMs,failed}` + `requests[]` (ids of the Lead messages about it).
- The live block is view state (which question is open above the box), not data.

#### 4.5 Posting a comment and replying under one
| | Jira | Azure DevOps |
|---|---|---|
| New | `ide_jira::comment::post → JiraComment` (task path) / `jira_add_comment → ()` (ticket path) | `thread_create`, no file/line |
| Reply | **no threads in Jira Server: a plain new comment on the ticket**; it is nested only in the factory's own record | real reply `thread_reply` |
| Delete / edit | `comment::delete/edit` exist, reachable by `commentDelete/commentEdit` for a card | same |

Flow for a card: `commentReply`/`commentWrite` store a **draft and wake the Lead to check it** (`fac/engine/comments.rs` `draft` → `ask_lead`), then `commentPost` sends. `postOnPullRequest` (`shared/comments.ts:97`) already does write + post at once and returns `receipt.made`.
Undo = delete outside: Jira may have mailed watchers already, and it needs delete rights.

---

### 5. Must keep a home (on today's page, not on the design)

| Thing | Where today | Suggested home |
|---|---|---|
| Trouble strip and "said" (offline, silent, set aside, conflict) with buttons | `Trouble.tsx:52,113` | strip above the overview; "said" → the overview's last line, not a row at the end |
| "Jira can't be read right now." Try Again / Sign In to Jira; "no longer yours in Jira" | `TicketPage.tsx` | same strip |
| Question: impact, options > 2, proof, stale revision, free answer | decision card (shared) | the ask row opens the same card |
| Draft lifecycle: Checked, failed, Change, Discard, Post and Resolve | `CommentThread.tsx` | drafted reply frame + its more menu |
| Resolve/Reopen, thread status, Like, Edit, Delete, Send to the Team, Blocking / Mentions you | `CommentCard`, `comments.ts` | "More About This Comment"; blocking as icon + tip |
| Message menu: Edit, Make This a Linked Task, Add as Criterion, Copy Link; earlier wording; delivery line; access record; Lead record with Undo | `Message.tsx` | same more menu; delivery problems (blocked/not delivered) must stay **visible** |
| Brought evidence: inline diff, expected/actual, WorkFold | `Brought.tsx` | chips open Changes/Checks; expected/actual under the failed criterion |
| Try It Yourself, See What Changed, Open Pull Request, Play the Recording, Watch It Live | `menu.ts:38,104`, `Activity.tsx` Outcome | More menu; Done overview line action |
| "Not part of it", "Only you can judge", planned hold line | `Overview.tsx:20-35` | under the goal / overview lines |
| "What it found" | `Overview.tsx:76-81` | section after criteria |
| Suite line "Tried again with everything else" | `CheckList.tsx` | last criterion row |
| NeedsYou block (all waits, incl. the Lead's drafted ticket comment) | `Properties.tsx:206`, `needs.ts` | overview's last line covers one; more than one needs a count |
| Needs first / Linked work page, order/priority/size, Set It Aside, Reopen | `Properties`, `menu.ts` | "Linked" group; More menu |
| What it touches, Pages, Attachments, Updated, free Jira status menu | `TicketPage.tsx:689,795,881,952,967` | Details groups |
| Lead Drafts It / Use the Lead's Draft / Put My Words Back | `TicketBox.tsx` | docked chat: ask the Lead, drafted frame |
| Files, @ list, Improve With Claude, unread mark, "Show N earlier" | `WriteBox`, `ActivityBox`, `Activity` | in the box as icons; list foot |
| Worktree menu | `TaskHeader.tsx:31-70` | keep on the chip |

---

### 6. Seams (current signatures)

```ts
// task/activityState.ts
export type Destination = "team" | "jira" | "pullRequest";
interface TaskActivityState { filter: StreamFilter; whole: boolean; to: Destination; own: string | null }
setActivity(task: number, change: Partial<TaskActivityState>); writeInBox(task, words); focusBox(task): boolean;
rewrite(task, to, words); showEnd(task); sourceOf(c: TaskComment): Destination; destinationsOf(detail): Destination[];
seenAt(project, task): number | null; markSeen(project, task, ms);
// task/stream.ts
export type StreamRow = { id: string; atMs: number } & ({type:"status";state;note?}|{type:"message";message}|{type:"event";message}|{type:"question";decision}|{type:"cleanup";freedBytes}|{type:"comment";comment});
export type StreamFilter = "all" | "you" | "comments" | "team" | "changes";
rowsOf(detail: TaskDetail, all: readonly Decision[]): StreamRow[]; matches(row, filter); foldedOf(rows); isWaiting(row); isUnread(row, seenMs); questionsOf(detail, all); closes(detail, m)
// task/ticketModel.ts
jiraTime(iso): number|null; ago(ms, now): string; columnOf(status): TaskState; descriptionOf(dossier): string;
criteriaOf(issue, task|null): { list: Criterion[]; matched: number }; looseFiles(dossier); relationOf(relation): string; commentCards(dossier, tools): CommentCardView[]
// task/ticket.ts
TICKET_KIND = "factory.ticket"; interface TicketTab { key: string }; ticketTitle(key, title?); openTicket(key); handOver(task); moveTicketTo(key, to); stopFollowing(key, task); signInToJira()
// task/jira.ts
readTicket(key): Promise<JiraIssue|null>; useTicket(key|null); useKnownTicket(key); nextStatus(issue, pr, configured): string|null; linkedByTeam(detail): LeadChange|undefined
// task/open.ts, places.ts, taskViews.ts
openTask(id: number, view?: string); showTab(tab: TaskTab, focus?); goBack(toFiles?); showMessage(message: string, of?: number|null); editThere(task, there?)
type TaskView = "place"|"live"|"links"|"proof"|TaskSubView; openTaskSubView(task, view|null, at?: TaskSubViewAt)
// task/standing.ts
stageOf(detail); troubleOf(detail, factory): Trouble|null; isStuck(trouble); didFor(check, detail, factory): Did[]; facesOf(did); worksOf(detail)
// shared
WrittenText({ text, onFile?: (name) => void }); blocksOf(text): Block[]; spansOf(text): Span[]
ticketOf(card): string|null; taskOfTicket(factory, key): TaskCard|null; cardOfTicket(factory, key): TaskCard|null
workOn(factory, key): readonly TicketWork[]; openWork(work); nameOfWork(work); aboutWork(work)
sendReply(task, comment, text); postDraft(task, comment, resolve); postOnPullRequest(task, text): Promise<boolean>; setThread(…); saveEdit(…); viewOf(detail, c, members, open, reading): CommentCardView
RoleFace({ role, size = 18, title? }); PersonFace({ name, size = 18, source? }); FileLabel({ path, line?, onOpen?, title? })
WriteBoxProps { fieldRef; text; placeholder; hint; area; added; onAdd; addOff?; improving; improves; sending; canSend; onSend; over?; tools? }
```
```rust
// ide-host/src/ops/jira.rs
jira_activity(host, window, base_url: Option<String>, key: String, limit: Option<u32>) -> IdeResult<Vec<JiraActivity>>
jira_dossier(host, window, base_url, key) -> IdeResult<JiraDossier>
jira_add_comment(host, window, base_url, key, markdown: String) -> IdeResult<()>
// ide-jira
pub struct JiraActivity { kind, author: Option<String>, at: String, from, to, text: Option<String>, url: String }
comment::post(client, key, wiki, cancel) -> IdeResult<JiraComment>; comment::delete(client, key, id, cancel)
// ide-factory
struct Words { title, detail: Option<String>, ask: Option<StandupQuestion>, stand: String, at_ms: f64 }
struct TicketStep { key, from, to }  struct Landing { version, commit, branch, at_ms, candidate, rechecked, … }  struct Workspace { state, path, branch, note, running }
```
Actions: `post`, `askLead`, `commentReply/Write/Post/Discard/Thread/Like/Edit/Delete/Send`, `undoChange`, `handToTeam`, `setAside`, `takeBack`.
Browser tests run on the sample client (`src/features/factory/sample/{client,ticket,comments,activity,task42,task-*}.ts`): every new command, action or field needs an answer there.

---

### 7. Backend needs

| # | Datum | What knows it already | Change |
|---|---|---|---|
| 1 | Overview lines, first wording, tone, freshness | the Lead; standup pattern | field on `TaskRecord` + `TaskDetail`, person actions (ask/reword, undo, first wording back), Lead tool action, `policy.rs`, prompt, `stand` check; bindings |
| 2 | Message **about** a comment, history row or the overview, kept in the task's talk | `TalkAbout` | optional `about` on `post` |
| 3 | Post at once (new or reply) without waking the Lead to check | `begin_post`, `posted`, `carry_out` | one action or a flag on `commentReply/commentWrite`; returns the outside id |
| 4 | Undo of a posted comment on a ticket **without a card** | `comment::post` returns it | `jira_add_comment` returns the comment + a delete command |
| 5 | Full Jira history with priority and created; more than 20 | changelog is fetched with `expand=changelog` | extend `kind_of`, raise the cap, or put it in the dossier |
| 6 | Worktree created time | the engine makes it (`WorkspaceState`) | `created_ms` on `Workspace`, `#[serde(default)]` |
| 7 | Required approvals | `AdoPolicyCheck.approvals` (`ide-azure-devops/src/model.rs:785`), `is_required` `:712`; read in `host/factory/review.rs` | `required: Option<u32>` on `PullRequest` |
| 8 | Build as a state, not words | `checks_line` `host/factory/review.rs:217` ("build running") | a state beside the string |
| 9 | Put taken-off work back | `dropped_ms` (`engine/worked.rs:488-502`) | reverse action; `view.rs:395` already hides dropped ones |
| 10 | Criterion's origin (ticket / Lead) | known when the plan is written | field on `TaskCheck`, or accept word matching |
| 11 | Who moved a ticket "from here" | `TicketStep` for the Lead only | `mirror::moved` (`host/factory/mirror.rs:92-104`) is the place: add `from` and record it on the task |
| 12 | Display names for `@login` | Jira user objects in the dossier | map on the frontend; unknown logins stay as they are |

All persisted additions need `#[serde(default)]` (state written by the previous version), `pnpm gen:bindings`, and new host sentences in `shared/hostWords.ts` / `hostSentences.ts`.

---

### 8. Files touched

| File (lines) | What lands there |
|---|---|
| `task/TicketPage.tsx` (985) + css (530) | dissolved into the one page; keep strip, Touches, Pages, Attachments, Jira facts |
| `task/Overview.tsx` (98) + css (66) | the page's order, overview, scroll container |
| `task/TaskPage.tsx` (265) | mirror and ticket without card use the same page; Escape layers |
| `task/TaskHeader.tsx` (139) + css (132) | ref, Details button, narrow rules, ticket header |
| `task/Properties.tsx` (345) + css (163) | Details: placeholders, marks, In Jira, Linked, History, overlay |
| `task/Activity.tsx` (554) + css (249) | tabs, filter, order, days, history rows, ask row |
| `task/stream.ts` (149), `activityState.ts` (114) | history rows, new filter, order, attachment, live question |
| `task/ActivityBox.tsx` (377), `shared/WriteBox.tsx` (303, css 180) | docked chat, pills |
| `task/TicketBox.tsx` (230) | folded into the chat |
| `task/JiraText.tsx` (96) + css (101) | ticket card |
| `task/CheckList.tsx` (171) + css (130) | criteria |
| `task/ticket.ts` (108), `ticketModel.ts` (256), `jira.ts` (65), `activate.ts` (358), `menu.ts` (219), `open.ts` (210) | routing, ref, menu entries |
| `shared/CommentCard.tsx` (315, css 260), `CommentThread.tsx` (393, css 163), `comments.ts` (455) | flat rows, icons, post at once + Undo |
| `shared/Message.tsx` (968, css 725) | flat message row, one action pair |
| `shared/MessageText.tsx` (470, css 338), `message-blocks.ts` (518) | document renderer |
| `shared/hostWords.ts` (328), `hostSentences.ts` (563) | new host lines |
| `src/ui/icons.tsx`, `src/styles/tokens.css` | hourglass, expand; line colour |
| `src/platform/locales/text/{en,zh}.json` | every new string |
| `src/features/factory/sample/*`, `client.ts`, `place/context.ts` | samples, page context |
| New: overview, document table + dialog, history derivation, ref helper | under `task/` and `shared/` |
| Rust: `fac/{model.rs 3191, state.rs, policy.rs, engine.rs, engine/{comments,talk,ticket,view,worked}.rs}`, `host/{factory/{tools,prompts,comments,review}.rs, ops/{factory 521,jira 376}.rs}`, `ide-jira/{activity 171, wiki 927, comment 49}.rs`, `src/bindings.ts` | §7 |
| `docs/en,zh/guide/software-factory/board.mdx` (en:72 "goal, checks, activity and properties") | words |

**Fought over by several behaviours:** `Activity.tsx`, `stream.ts`, `CommentCard/CommentThread/comments.ts`, `Message.tsx`, `MessageText/message-blocks`, `Properties.tsx`, `model.rs`, `tools.rs`, `en.json`/`zh.json`, `activate.ts`, `sample/*`.
**Shared beyond this page (restyling leaks):** `CommentThread`/`WriteBox`/`CheckList`/`WrittenText` are used by `changesDiff`, `ChangesThread`, `ReviewBox`, `ReviewThreads`, `ReviewPage`, `ReviewFindings`; `MessageText` and `Message` also by the Lead window.

---

### 9. Tests that will break

**`e2e/factory-task.spec.ts`**: 14 complementary "Properties"; 15 region "Checks"; 29-37 "Worktree" row; 41-47 region "Jira ticket", buttons "Less"/"Read", open by default; 53-55 "0 of 4"; 61-82 rows collapsed, failed text; 111-139 `[data-source] > header`; 143-152 needs in Properties; 159-169 tab `/#52 Refuse orders/`; 197-218 order Stuck/merge question in view; 235-251 "Back to #52"; 267-283 narrow: `#52` in view, properties under the page.
**`e2e/factory-ticket.spec.ts`**: nearly all: 14, 19-23, 34-40 (banner), 46-50 (region "Comments"), 56-60 + 120-129 (Lead Drafts It), 66-99 (Status button), 105-113, 135-137 (tab names), 142-144, 151, 165-176, 180-191 (details below), 197-207, 211-238.
**`e2e/factory-activity.spec.ts`**: 20-23 helpers; 45-53 opens at what waits, "Show 12 earlier"; 69-72; 82-134 inline reply, draft, post; 138-152 Resolve/Reopen; 156-184 "Where this comment goes", confirm before posting; 201-210 filter; 245-253 hint and own message at the end; 257-301.
**Other e2e**: `agentsPlace.spec.ts:34`; `factory-lead.spec.ts:140,179`; `factory-changes.spec.ts:156` (placeholder). `factory-review.spec.ts:91` asserts ReviewPage's own "Properties": must keep passing.
**vitest**
- `task/pages.test.tsx` 186, 191-221, 224-240, 243-254, 269-297 (absent rows: design wants placeholders), 300-337 (role log), 351-425, 510-549.
- `task/TicketPage.test.tsx`: nearly all. `task/JiraText.test.tsx` 20, 34, 38, 45-48.
- `task/Activity.test.tsx` 98-148, 185-308, 326-400, 436-448. `task/stream.test.ts` 13, 39, 55-124 (order, filters, folding).
- `shared/CommentCard.test.tsx` 38-114. `ticketModel.test.ts` 84-109, 123-160.
- **Survive if `factory.ticket.open {key}` keeps its id**: `comments.test.ts:11`, `needs.test.tsx:153`, `ReviewPage.test.tsx:80`, `Board.test.tsx:318`, `Standup.test.tsx:101`, `board/menu.test.ts:24,32`, `place/context.test.ts:101`, `open.test.ts` 92-116, 203-217, `activate.test.ts` 34-38. Those asserting `#n` in names change with the ref helper.
- Always: `src/platform/locales/textCatalog.test.ts`, `src/platform/webkitCompatibility.test.ts`.
**Rust**: the command-name list in `host/ops/jira.rs` tests, `ide-jira/src/activity.rs` tests (kinds, cap), `fac/engine/comments/tests.rs`, policy tests that enumerate actions.

---

### 10. Cannot be built as designed, and traps

1. **Newest first turns the list over.** `showEnd`, opening at what waits, `foldedOf` ("Show N earlier" folds the *start*), `TroubleSaid` as the last row, `useStay`, unread marks and `rank()` (what caused a move stands before the move) all assume oldest first. Replies inside a thread stay oldest first.
2. **Narrow header:** in the design's own narrow picture the title is squeezed to nothing and More is pushed out of view. Give h1 a min-width and let the views go first; More and Details never leave.
3. **Ticket header has no Details button**, so at ≤640 the aside of a ticket cannot be reached. Add it.
4. **A reply "under" a Jira comment is a separate comment in Jira.** Only our page nests it. The tooltip "Replies to Ida Holm in CRT-733 as you" promises more; the text should name the person.
5. **Undo of a posted comment** deletes it outside: mails are gone, needs delete rights. Today's own delete says it can't be brought back.
6. **Posting at once skips the Lead's check** the owner had before. A decision already implied by the design, but a behaviour change.
7. **"Lead is writing…" has no text to stream.**
8. **`askLead` goes to the project talk**; using it for the chat makes the exchange vanish from the page.
9. **Enter sends** in the design; the app has a setting for the send key (`useSendKey`). Keep the setting.
10. **A ticket without a card** has no id: no team pill, no unread, no draft store by task.
11. **Ticket tabs saved by the previous version** must open, then forward.
12. **`reveal.ts` needs `[data-activity-box]`**, `Frame` needs `data-factory-task`/`data-view`, `useKeyboardKept` needs stable ids: keep the attributes.
13. **Removing the NeedsYou block** leaves one place for answers on this page: the question row, which newest-first can push down. The overview's "Answer" must work with several waits.
14. **Dialog backdrop** contradicts DESIGN.md:293 (never dims).
15. **Table heuristics**: numbers right / long text min 168 must be judged per column over all rows; an empty header must not become a button named "".
16. **`text-wrap: pretty` and container queries** must be checked in WebKit (the app's webview), not only Chrome.
17. **Overlay Details covers the docked chat** at ≤640: a half-written text must survive and focus must return.
18. **Closed ticket card** shows a half-cut third line in the picture: clamp to 2.
19. **Mirror cards**: `engine/comments.rs` skips the Lead for them (`ask_lead` gives none) and `send` refuses ("This ticket is yours. Hand it to the team first."), so "To the Lead" on a not-started ticket needs a decision.
20. **Two integrations in one tree**: untracked and modified factory files (hostWords, hostSentences, ticketWork, on_word.rs, worked.rs…) are another agent's uncommitted work. Line numbers here move as it lands.

---

### 11. Open questions

1. Title after the key: the team's name for the task (built) or the Jira summary (ticket card shows it anyway)?
2. May the Lead be woken at every stage change to write the overview (cost), or only when asked, with the computed text in between?
3. Post at once in Jira/PR without the Lead's check: for every comment, or keep "check first" as an entry in the box?
4. Can the person write to the Lead about a ticket that is theirs and not handed over?
5. "added by the Lead": accept word matching, or add the field?
6. Line colour: change `--border` for the whole app or add a token for this page? The owner asked for stronger borders.


---

# Appendix B. Factory and Health


Read-only comparison, 23 Dec 2026, working tree of the repository (branch `dogfood`, uncommitted changes included). Nothing was run.

Paths: `F/` = `src/features/factory/`, `M/` = `F/manage/`, `B/` = `F/board/`, `P/` = `F/place/`, `E/` = `crates/ide-factory/src/`, `H/` = `crates/ide-host/src/factory/`.
Status: **done** / **partial** / **missing**.

Which pictures count
- `shots2/all/all-<Name>.png` for all but one. `all-FactoryLimitsNarrow.png` was rendered at 1440 px and shows the wide page: use `shots2/narrow/FactoryLimitsNarrow.png` (900 px).
- `shots2/factory/walk/*.png` is from an EARLIER round (11:37): two-line Health block at the top of the section list, "Open Health" in the Lead window, tab count 2, `#52` in place of ticket keys, a floating toast. Use it only for the bodies of edits, versions, skills and sources, which have no artboard. The canvas source (13:24) wins.
- `shots2/wide/<Name>-1100.png` and `-900.png` are current.

### 0. The structural change

| Today | Design |
|---|---|
| Health is a view of the Work tab: `registerWorkView({ id: "health", … })` `M/activate.ts:139` | One view "Factory", last in the row, holds Health and the seven other sections |
| Factory is an editor tab of its own: kind `factory.manage` (`M/state.ts:61`, registered `M/activate.ts:131`) with `ManageTab` | No separate tab |
| Retrospective is a section id that jumps to the Plan tab (`M/activate.ts:179`) | No section. Its times, models and "found late" are "Looking back" in Health; its proposals join "The Lead suggests" |
| Limits, team and delegation are edited in dialogs (`M/EditDialog.tsx`) | Edited in place, with Save and Cancel in the head |
| No message box on the page; no rule can be reworded | A talk box under Health; rewording in place; proposals that come from a message |

### 1. Artboard by artboard

#### 1.1 View row and section list (all 20 artboards)

| Element | Status | Where, and the exact difference |
|---|---|---|
| Order Board, Standup, Design, Browser, Factory | partial | `B/workViews.ts:13-19`: last is `["health", "Health"]`. Title must be "Factory" |
| Never overflows, never shrinks | missing | `useOverflow` `B/WorkBar.tsx:37-73` drops the LAST tabs first, so this one goes first. It needs a pinned tab beside the current one |
| Count chip: min-width 16, h 16, pad 0 4, r4, 11/16, `--fg-strong` on `--info` 22 %, tabular, only when > 0 | missing | `B/WorkBar.tsx:141` draws a 6 px dot. `WorkViewEntry` has `dot` and `tone`, no count |
| Tooltip "Health: 3 suggestions" / "Health: 1 suggestion"; without any: "Health, limits, team and versions" | partial | `healthDot` `M/healthNumbers.ts:213` gives "The Lead has suggestions" or null |
| Accessible name "Factory. Health: 3 suggestions" / "Factory" | partial | The name is the title plus an `<i role="img" aria-label>` |
| A click reopens the section it was left at, the first time Health | missing | `useSection` starts at "usage" and is not kept; `B/view.ts:36` keeps only `view` and `doneOpen` |
| Anything named Health always lands on Health | partial | Goes to the view (`openWorkView("health")`); must also set the section |
| Search the History stays in the view row (designer's note, not drawn) | partial | In the tab's own header `M/ManageTab.tsx:101`. The view row has a slot for a view's controls: `slot` of `WorkBar`, class `.own` |
| Section list 212 px, pad 8 6, right border; rows 28 h, pad 0 8, r5, gap 8, icon 16 | partial | `M/ManageTab.tsx:115`, `M/manage.module.css`: other sizes |
| Order Health, Limits and use, Team and delegation, Access given, Your edits, Versions, Skills, Sources | partial | `M/state.ts:58` `["usage","team","edits","versions","retro","access","skills","sources"]`: no health, retro too many, access in another place |
| Icons pulse, gauge, people, lock, edit, commit, bulb, layers | partial | `src/ui/icons.tsx` has people 453, lock 472, edit 487, commit 712, bulb 499, layers 412. No pulse, no gauge (`toolwindow-profiler` 617 is what `P/source.tsx:112` uses for limits) |
| One tab stop; ArrowUp, ArrowDown, Home, End move and open | missing | Plain buttons, each a tab stop |
| Counts: health = open suggestions; limits = 1, amber, only when processor, memory or disk is at its limit; edits = unassigned | partial | `waiting()` in `M/ManageTab.tsx`: edits right; usage counts limit DECISIONS; access counts active grants (design: no count) |
| Tooltips: "3 suggestions wait, 7 rules in effect", "Memory at 73%, $25.50 spent today", "Memory is at its limit, 2 starts wait", "1 edit of yours the team has not taken up yet" | missing | Parts exist: `tightest`, `ringText`, `spendNow` in `M/limits.ts`. The number of rules in effect is only in `Health`, not in the snapshot |
| Empty states "Reading the factory…", "This project has no factory" + button | done | `M/ManageTab.tsx:81-92`. The Work tab has its own no-factory state, so check which one shows |
| Notes: read by another tool; "{host} is out of reach. This is a copy for reading." | done | `M/ManageTab.tsx:105-112`; must move with it |

#### 1.2 Page frame

| Element | Status | Difference |
|---|---|---|
| Page max 1040, left aligned, pad 8 16 16, gap 8, container inline-size | partial | `M/Health.module.css:11` `.page` and `M/manage.module.css` have their own widths |
| Head: h1 13/600, fact 12 muted with ellipsis, actions right, min-h 28 | missing as one part | Health has `.top`; the others `<Section title note action>` (`M/parts.tsx:6`) |
| Tables: head 24 h, rows 25 to 30 h, gap 12, pad 0 6, hover | partial | `.table` in `M/manage.module.css`, taller rows |
| Tiers on the page: 700, 640, 520, 400 | partial | Only 980 and 720 (`M/manage.module.css:882, 889`) |
| Section list becomes a 44 px icon rail at view width 700 or less; name in the tooltip; count becomes a 6 px dot top 3 right 3 | missing | |

#### 1.3 Factory, FactoryLight, FactoryOpen, FactoryBoard, FactoryApplied

| Element | Status | Where, and the difference |
|---|---|---|
| h1 "Health" | done | `M/Health.tsx` HealthPage |
| Period button "Last 7 days" | partial | `RangeMenu`, `RANGES`. Today's "This week, 17 to 23 December" already is the last seven days (`SPANS.thisWeek`, days 7, end 1): same data, other label; the dates go to the tooltip |
| Menu "Show Health of": Last 7 days, Today, separator, "Look-backs", one item per look-back ("Tasks #33 to #41, yesterday") | partial | Has This Week, Last Week, Last Two Weeks, Last Four Weeks. Today and the look-backs are missing; the last three are not drawn |
| Five tiles joined in one strip, r8, borders between, pad 6 10 7 | partial | `.tiles` has gaps and separate boxes |
| Bars 4 wide, gap 2, max 18, peak in full hue, others 45 % | partial | Same data and `TALLEST = 18`; check width and mix |
| Done "7 tasks" / "5 at first try" | partial | Note says "5 went through first time" (`M/healthNumbers.ts` tilesOf) |
| Sent back "6 times" / "4 for a missed edge" | partial | "6 of 14" / "4 for the same reason". `sentBack` counts TASKS, so "times" would be a wrong unit. The name of the reason is not sent |
| Restarts "2" / "in a long test run" | partial | Note "both in one task". What it was doing is not sent |
| Wait for a Tester "38 min" / "at worst 61" | partial | Note "on average, 61 at worst" |
| Asked you "11 times" / "5 for one thing" | partial | Note "5 for the same permission" |
| "The Lead suggests", fact "Each changes one thing, and can be taken back" | partial | "Each one changes one thing, and can be taken back", plus a count after the heading that the design does not have |
| One bordered list, all rows folded, one open at a time | missing | `Suggestion` in `M/Health.tsx` is always open, with an evidence panel at the right |
| Folded row: min-h 46; badge 22 r6; title 600; count muted; task chips; second line = the exact words; yes button (secondary); chat; more; chevron | partial | `Head`, `LOOKS`, `frequency`, `TaskRef`, `YES` exist. Missing: fold, chat button, chevron. The yes button is primary today; the design makes it primary only when opened |
| Whole row is one button with `aria-expanded` | missing | |
| Opened: cause 13/20 max 72ch | done (text) | `causeOf` |
| Words block with green left edge and label "Adds a check to every new task" / "Changes a permission" / "Changes the team" | partial | `changeOf` draws a `+` line. New labels |
| "From the record: 4 of 12 tasks", Show All / Show Less over 3 | partial | `noteOf`, `Evidence`; all lines are shown |
| Evidence lines: icon 12, task link, whole text with code | partial | Text is cut with a tooltip; the task is plain `#n`, not a link |
| Bars by day (max 400; over 30 min in full colour) | done | `Evidence` with `e.ms`, `LONG_WAIT` |
| Yes / no labels | done | `YES`; "Keep Asking" / "Not Now" |
| More menu: Ask the Lead About It ⌘L, separator, the "no" | partial | The menu is "More Answers" with "Don't Suggest It" (not again for a month). See 5 |
| ⌘L on a row asks the Lead | missing | Check the key against `src/platform/keymaps/` |
| Toasts ("The check is in every new task.") with Undo | partial | `AGREED`: "New tasks get this check from now on" and so on |
| "Put off. It stays at the end of the list." with Undo | missing | Put off says nothing today (`M/Health.test.tsx:166` asserts that) |
| Put-off rows stay at the end of the same list, muted, Bring Back | partial | A block of its own "Put off" |
| Empty: "Nothing to suggest right now. The Lead writes here when something keeps happening." | partial | Longer sentence today |
| "Fixed by itself": rows as above, "Stop Doing That" only when it can be undone; opened: cause, tech code, note | partial | `Repair`, `repairWords`, `repeated`; always open. The rule for the button is the same (`lesson !== null`) |
| Toast "Stopped. The Lead will ask next time." | partial | "Stopped" / "Nobody is told this any more." The design's sentence is not true: nothing asks; the lesson is only not told |
| Lead window row, one link with a bulb "3 suggestions wait in Health" | partial | `B/HealthLine.tsx`: icon `code-link`, a sentence with a full stop, then a link "Open Health" |
| Context chip "Health" in the Lead window's box | missing | `P/context.ts:75` `WORK` leaves health out on purpose; tested `P/context.test.ts:97` |

#### 1.4 FactoryRules, FactoryRulesLight, FactoryManyRules, FactoryReword

| Element | Status | Difference |
|---|---|---|
| Heading "In effect", fact "What every agent reads when it starts a task" | partial | "In effect, and what it changed". The fact is not true today: see 5 |
| `learned.md` link at the right with a tooltip | partial | `KeptIn` in `M/Health.tsx` shows the whole path at the top of the page |
| Search "Find a rule", only over 8 rules; no hit: "No rule says that. Ask the Lead below, it can make one." | missing | `SearchField` in `src/ui` |
| Groups over 4 rules: "How the team works", "How it reports to you", "What it must not touch", with counts | missing | No group in `Rule`, `HealthRule` or `Lesson` |
| Row: name, start of the text, date; chat and more on hover or focus (space kept) | partial | `Rule` shows title, metric, before/since and Remove. No text and no short name: `ruleTitle` is the proposal, or for a lesson its WHOLE text |
| Opened: whole text; "You decided it yesterday at 16:20. 3 tasks have run under it." | partial | `decidedBy` gives who and when. Tasks told: `Lesson.given`, for a lesson sent as `since.of`; not sent for the other kinds |
| Before/since numbers in one line | partial | `compared`, `measured`, `metricOf` exist, as a block |
| Show Less; More menu: Ask the Lead About It, Change the Wording…, Copy Text, Remove This Rule | partial | Only a Remove button |
| "Removed. It no longer applies to new tasks." with Undo | done | `removedOf`, `putBack` |
| Links in a rule show the host and an external icon, address in the tooltip | missing | `LinkedText` `F/shared/ui.tsx:242` |
| Reword in place: textarea, Save ⌘↵, Cancel Esc, "Applies from the next task. The Lead is told.", disabled when empty or the same, focus back on More | missing | No command changes the text of a rule |
| After it: "You changed the wording just now", counts from zero | missing | See 3 |

#### 1.5 FactoryAsk, FactoryProposal, FactoryProposalLight

| Element | Status | Difference |
|---|---|---|
| Talk box under Health only: context "Health", placeholder, send 24, Enter sends, Shift+Enter breaks, quote chip, Esc or Backspace in an empty box drops the quote | missing | The parts are in the Lead window: `P/context.ts` `useBox`, `aboutOf`; `P/About.tsx`; sending = `act({ type: "askLead", text, about, proof })` |
| Chat button and ⌘L put the thing in THIS box | partial | `askLeadAbout` (`B/leadAsk.ts`) always opens the Lead window (`openBox`) |
| Last exchange over the box: "You: …", the answer, "Lead is reading it", "Open the Conversation" | missing | Data is in `factory.leadTalk` (`about`, `replyTo`, `deliveries`), but no message says it came from Health |
| "Not delivered yet. It is sent when the Lead answers again." | partial | Same state as `isHeldBack` in `P/Conversation.tsx`, other words |
| In the Lead window: "You 15:12, from Health", "About “…”: …", the answer with **Show in Health** | missing | The quote is shown over a message (`about.quote`); no origin, no button |
| Proposal rows first: chat badge, "New wording: …" / "New rule: …", "From your message, 15:12" | missing | No such thing in the engine |
| Opened: "You wrote: “…”", **Now** and **New wording** side by side with changed words marked | missing | No word diff in this area. `diffWords` in `src/features/vcs/cm.ts:378` is an editor extension, not a function on text. `@codemirror/merge`, already a dependency, exports a text diff (`presentableDiff`) |
| Use the New Wording / Keep the Old; Add the Rule / Not Now; their toasts with Undo | missing | |
| A newer proposal for the same rule takes the place of the older | missing | |

#### 1.6 "Looking back" (end of Health)

| Element | Status | Difference |
|---|---|---|
| Fact "7 finished tasks, made today at 10:15" | partial | `Retro.done`, `Retro.toMs`; page `M/Retro.tsx` in the Plan tab |
| **Look Back Now**, tooltip "It is also made after every ten finished tasks and when the goal is met" | partial | `retroMake` (`M/Retro.tsx:215`). The tooltip is true: `look_back` in `E/engine/goal.rs`, constant `LOOK_BACK` |
| Notice "The Lead looked back at 7 finished tasks. It found nothing new to suggest." | missing | |
| Time rows: Building, Testing, Waiting for a Tester, Waiting for you, Building again | partial | `Retro.time[].what` are English host strings: "Building", "Testing", "Waiting to be tried out", "Fixing returns", "Waiting for you" (`E/retro.rs` make), and rows of zero are left out |
| Table Size, Model, Tasks, Sent back, Cost | partial | `RetroModel.work` is a string "Large tasks". `costUsd` is null as soon as ONE task is unknown, so "$19.05+" cannot be shown |
| "Found too late: slow photos on #40, fixed by CRT-741" | partial | `Retro.foundLate[]` is a ready English sentence |
| Not drawn: what came back, limits hit, access asked, costs per task, earlier retrospectives | app has more | `M/Retro.tsx` |

#### 1.7 FactoryLimits, FactoryLimitsLight, FactoryLimitsNarrow, FactoryFull

| Element | Status | Difference |
|---|---|---|
| Fact "New starts wait at a limit. Nothing that runs is stopped." | partial | Said elsewhere, other words |
| One table: name, bar, In use, IDE, project, Reserved, Peak today, Limit | partial | `Meters` in `M/Usage.tsx` are cards with tall bars; `meterRows` `M/limits.ts:149` has use, reserve, peak and limit |
| IDE and project columns, two-tone bar | missing | `Usage.parts[]` splits by PLACE, not by what runs. See 3 |
| Rows Builders, Testers | partial | `placesOf` `M/limits.ts:225`; shown as `Places` |
| Rows Plan 5 hours, Plan week with "resets 16:10" | done (data) | `planRows` `M/limits.ts:323`; in the popup, not on the page |
| Row Spend "since 17 December" | partial | `Limits.spendUsd` is a limit "in all"; first day = first entry of `usage.days` with spend |
| Notes "2 starts wait", "#53 waits for one", "the next one waits" | partial | `usage.queue`, `queueText`, `reasonOf` |
| Reserved hatched, peak mark 1.5 × 12, legend 11 px with tooltips | partial | Bars have reserved and peak; no legend |
| "What uses it": OpenIDEA / project with sums, worktrees indented under the project | partial | `Held` and the popup's table are flat lists |
| "Finished tasks" Task, Version, Cost | done | `M/Usage.tsx:118`, titled "Cost of finished tasks" |
| "By day" Today first, 7 days, Spend, Cores, Memory | partial | Has Peak disk too, headings "Peak cores", "Peak memory" |
| "Record", repeated lines grouped and expandable | partial | Ungrouped, `M/Usage.tsx:327` |
| "Where the cleaned-up things went": receipts | app has more | `receipts`, not drawn |
| At the limit: amber row, count 1 at the section, ring full with a dot | partial | `toneOf` 100, `ringText`; the section count is missing |
| Decisions about a limit on this page | app has more | `M/Usage.tsx`; the design leaves them to "Waits for you" |
| Narrow: 700 drops Reserved and Peak; 640 one column; 520 drops IDE and project; 400 drops bar and legend | missing | |

#### 1.8 FactoryLimitsEdit

| Element | Status | Difference |
|---|---|---|
| Edit turns the Limit column into fields (52 × 22, right aligned, unit after) and Builders/Testers into menus 1 to 5 | missing on the page | Reading and rules exist: `draftOf`, `readLimits`, `consequences`. The popup edits one value in its place |
| Error: red edge, tooltip "Type a number, or leave it empty for no limit" | partial | Texts in `readLimits`, also "{host} has 16 cores. Type 16 or less": keep |
| Cancel Esc, Save ↵, focus back on Edit | missing | |
| "The limits are changed. Nothing that runs is stopped." with Undo | missing | No notice and no undo for the person's own `setLimits`; undo = send the old `Limits` |
| Review date | partial | In `LimitsForm` today; the design has it in Team and delegation |

#### 1.9 Limits popup (status bar)

| Element | Status | Difference |
|---|---|---|
| Popup 404 px, rows, plan, spend, queue | done | `M/LimitsPopup.tsx` |
| "editor, servers, agents" | partial | `whatOf` `M/LimitsPopup.tsx:344`: "editor, servers, index". Change only together with the measuring (3) |
| Change… opens the Limits section in edit mode | partial | `M/LimitsPopup.tsx:579` `editNow("limits")` = dialog |
| By Day and Task opens the Limits section | done, new target | `M/LimitsPopup.tsx:529` `openSection("usage", "days")` |
| Clean Up… opens the section and the dialog | partial | Opens the dialog over the popup; Escape goes back to the popup (tested) |

#### 1.10 FactoryTeam, FactoryTeamEdit

| Element | Status | Difference |
|---|---|---|
| One page, one Edit | partial | `TeamView` `M/Delegation.tsx:320` has two sections, each with "Change…" |
| Table Role, At once, Model, Effort, If it is not available, Works on | partial | No "Works on" (from `members[].task`); "Waits" when there is no fallback |
| Effort menu Low, Medium, High, Max | partial | `EFFORTS` `M/team.ts:29` also has xhigh: keep, or a team set to it loses its value |
| Model menu | partial | Free text with suggestions (`modelsOf`); a closed menu would lose other models |
| Lead and Reviewer fixed at 1 | partial | `readTeam` keeps one Lead only; a Reviewer count of 0 to 20 is allowed today and used as it is (`wanted`, `E/engine/team.rs:52`) |
| Goal, May change, Protected, Review date with "then nothing new starts until you renew it" | partial | `DelegationView`. `protected` is only shown in `EditDialog` (`:334`), which also refuses a "may change" that overlaps it (`:220`); `setDelegation` takes it |
| "The Lead decides alone", "Comes to you" | partial | `M/Delegation.tsx:81-98`, other lines. "Let Builders edit flows/**" comes from Health |
| "What it decided lately" with Undo, then "Undone" | done | Titled "Recent uses" `:114`; `undoChange` |
| Link Access Given | partial | Opens a dialog (`showPopup("access")`) |
| "Saved. Work that runs finishes on the model it started with." with Undo | missing | Undo = the old team, delegation and limits: three actions |
| By request, always ask, landing and branch, "adds tasks", "adds specialists", lands by itself | app has more | In `DelegationForm`; not drawn. See 5 |
| "Passing its checks is not permission to merge." | app has more | `M/Delegation.tsx:106` |

#### 1.11 FactoryAccess

| Element | Status | Difference |
|---|---|---|
| Fact "1 active now, on top of what each role always has" | missing | |
| Columns Task, What, Given, Used for, state; active first | partial | `AccessView` has Until as its own column; order done (`inLedgerOrder`) |
| "14:18, until this run ends", "13:05 to 13:40" | partial | `worded(g.until)`, "Ended {stamp}" |
| Revoke; "Taken back. The Tester is told." with Undo | partial | `revokeAccess`. NO action gives it back |
| Standing permission as a row "All", "now, until you revoke it", "From Health, for Builders" | missing | Is a `HealthRule` with `about.type === "asked"`; not in `grants`, so the page must read Health too |
| "What the Lead May Decide" goes to the team section | partial | Opens a dialog |

#### 1.12 Sections without an artboard

| Section | Status | Difference |
|---|---|---|
| Your edits | partial | `M/Edits.tsx`. Card question, Attach, Make It a Task, Leave It exist. Design: 4 buttons in a row without explanations, "Another Task…" as a button (today a select), "On a task" as a table. App has more: diffs, "Give It Back", "Left as drafts" (localStorage `openidea.factory.editsLeft`) |
| Versions | partial | `M/Versions.tsx`. Design: table Version, Task, Pull request, When, Current / Restore…. App has more: workspace panel with Recreate (opened by `factory.manage.versions {task}`), restart report, earlier cleanups, "needed by", "brings back". Dialog 400 px with one sentence; app 560 px with files and a box to tick when something cannot be undone |
| Skills | partial | `M/Skills.tsx`. Design: Skill, What for, Used by (faces), Last 7 days, Turn Off. App has a mode Auto / Slash only / Off, roles, same-name conflicts, updates to read, versions, roll back, search |
| Sources | partial | `M/Sources.tsx`. Design: table, Read All Now, one refresh per row. App has sign-in, "Changed there" with Drop, permission notes |

### 2. Seams

#### Rust types (exact)
`E/health.rs:75-210`
```rust
#[serde(rename_all = "camelCase", default)]
pub struct Kept { pub incidents: Vec<Incident>, pub noted: u32, pub rules: Vec<Rule>, pub removed: Vec<Rule>,
    #[serde(deserialize_with = "readable")] pub answers: Vec<Answer>, pub told: Vec<Pattern>, pub seen: u64 }
pub struct Pattern { pub kind: HealthKind, pub subject: String }
#[serde(tag = "type", …)] pub enum Fix {
    Check { text: String, paths: Vec<String> }, Rule { text: String, paths: Vec<String> },
    Member { role: Role, count: u32 }, Access { role: Role, action: String, target: String },
    Skill { skill: String, name: String } }
pub struct Rule { pub id: String, pub pattern: Pattern, pub fix: Fix, #[serde(default)] pub about: Option<HealthAbout>,
    pub lesson: Option<String>, pub title: String, pub at_ms: f64, pub tasks: Vec<u32>, pub before: HealthMeasure }
pub struct Answer { pub pattern: Pattern, pub refused: bool, pub at_ms: f64, pub proposal: String, pub suggestion: HealthSuggestion }
```
`E/model.rs`: `Lesson` 1855, `Retro`/`RetroProposal` 2024-2054, `HealthSuggestion` 2129, `HealthMeasure` 2153, `HealthSource` 2162, `HealthRule` 2166, `Health` 2238, `Limits` 1337, `Usage` 1371, `UsagePart` 1417, `TalkAbout` 663, `TalkQuote` 675, `Delegation` 1634, `RoleSetup` 1665, `Grant` 1063, `Skill` 2262, `Version` 1707, `Source` 1911.
```rust
struct Lesson { id: String, text: String, why: String, paths: Vec<String>, task: Option<u32>, by: String, at_ms: f64,
    given: Vec<u32>, came_back: Vec<u32>, retired: bool }
struct HealthRule { id: String, source: HealthSource /* Change | Proposal | Lesson */, about: Option<HealthAbout>, title: String,
    by: String, at_ms: f64, tasks: Vec<u32>, before: HealthMeasure, since: HealthMeasure }
struct TalkAbout { label: String, task: Option<u32>, ticket: Option<String>, file: Option<String>, quote: Option<TalkQuote> }
```

"In effect" is three stores in one list (`rules` `E/health.rs:1036`)

| source | Kept in | Text agents get | Taken back by | Put back by |
|---|---|---|---|---|
| Change | `book.health.rules` | check, lesson, team count, permission or skill | `undoChange` | `putBack` |
| Proposal | `retros[].proposals` with `approved == true`; the setting is in its id (`<retro>/testers.3`) | check, or a line in the Builder's `responsibility` | `answerProposal approve: false` | `putBack` |
| Lesson | `book.lessons`, not retired, not by "Factory" | the lesson | `forgetLesson` | `putBack` |

#### Actions (all through `act(FactoryAction)`)
`askLead {text, about, proof}`, `answerSuggestion {suggestion, answer: accept|refuse|putOff|bringBack}`, `answerProposal {proposal, approve}`, `putBack {rule}`, `remember {text, why, paths, task}`, `forgetLesson {lesson}`, `undoChange {change}`, `setLimits {limits}`, `setTeam {team}`, `setDelegation {delegation}`, `revokeAccess {grant}`, `cleanUp`, `setSkill {skill, enabled, byNameOnly, roles}`, `restoreVersion {version}`, `assignEdit {edit, task}`.
Reads: `factoryClient().health(edges)`, `.retros()`, `.retroMake(fromMs | null)`, `.cleanupPreview()`, `.restorePreview()`, `.refreshSources(id | null)`, `.skills()`.
Who may: `E/policy.rs`. The Lead may `Remember`, `ForgetLesson`, `AnswerProposal`, `SetSkill`; only the person may `AnswerSuggestion`, `PutBack`, `SetLimits`, `SetTeam`, `SetDelegation`, `UndoChange`. `check_person` lets the person `Remember` as well: then `by = "You"`.
Lead's tool list: `LEAD_ACTIONS` `H/tools.rs:36`, described `:457`; duties `H/prompts.rs:155`; what it reads `record()` `H/tools.rs:1796` (last 15 lessons, open proposals of the last look-back).

#### How a rule reaches an agent today
- `learn::give` when work begins: the lessons that apply (`relevant`), at most `TOLD` = 3 plus every agreed one. `prompts.rs:300` lists them for that task as "Earlier work here taught".
- `learned.md` is written for people (`E/files.rs:610`, `E/health.rs:1229`). Its own text says "Each agent is told what applies to its task when it starts."
- `learn.rs:37` holds a `TODO(human)` about how lessons are ranked. ROUND2 says to leave it.

#### Frontend
```ts
// M/state.ts
export const SECTIONS = ["usage","team","edits","versions","retro","access","skills","sources"] as const;
export const MANAGE_TAB = "factory.manage";
export const sectionOf = (data: unknown): SectionId
export const useSection = create<{ section: SectionId; part: "days" | null }>
export async function openSection(section: SectionId, part: "days" | null = null): Promise<void>
export const useManage // { popup: "limits"|"delegation"|"access"|"memory"|null, edit, restore, cleaning, query, overlays }
export function editNow(what: "limits" | "team" | "delegation"): void
// B/workViews.ts
export type WorkView = "board" | "standup" | "design" | "browser" | "health";
export interface WorkViewEntry { id: Exclude<WorkView,"board">; dot?: (f: FactorySnapshot) => string | null; tone?: "warning"|"info"; render: () => ReactNode }
export async function openWorkView(view: WorkView): Promise<void>
// B/leadAsk.ts
export function askLeadAbout({ label, text, task = null, what }: Quoted): void
// P/context.ts
export const useBox = create<{ quote: TalkQuote|null; asked: "comment"|"step"|"design"|null; task: number|null; dropped: string|null }>
export function aboutOf(page: Page | null, quote: TalkQuote | null): TalkAbout | null
export function openBox(words = "")
// M/Health.tsx: HealthView, once(), say() (notice with Undo), focus on a heading when a row goes
```

#### Every place that opens Health or a section (all must keep working)

| Call | file:line |
|---|---|
| `openWorkView("health")` | `B/HealthLine.tsx:14`, `M/activate.ts:190` |
| `factory.health.open` | registered `M/activate.ts:185`; `M/Retro.tsx:186`, `F/sample/health.ts:299` |
| `factory.manage.${section}` | registered `M/activate.ts:169`; `P/source.tsx:104` (`open()`): usage 112, versions 113, skills 114, access 115, edits 116, sources 117, memory 118, team 119 ("Factory Settings") |
| `factory.manage.open {section}` | `M/activate.ts:161` (Search Everywhere) |
| `factory.manage.versions {task}` | `M/Memory.tsx:194`; sample `F/sample/scenes/manage.ts:99` |
| `factory.manage.restore {version}` | `F/game/Versions.tsx:12` |
| `factory.manage.retro` | `M/Health.tsx:593`; sample `scenes/manage.ts:111`. Goes to `factory.plan.retro` (`B/activate.ts:253`), pane in `B/Plan.tsx:204` |
| `factory.manage.memory` | `M/Health.tsx:596`; `P/source.tsx:118`; sample `scenes/manage.ts:91` |
| `factory.manage.delegation`, `.ledger` | dialogs, `M/activate.ts:203, 209`; samples `scenes/manage.ts:74, 78` |
| `factory.manage.edit` (forms before there is a factory) | `F/setup/Review.tsx:57` |
| `openSection(…)` | `M/LimitsPopup.tsx:529`, `M/ManageTab.tsx:123`, `M/search.ts:102`, `M/activate.ts:165, 180` |
| `factory.limits.open` | `B/Update.tsx:131`, `B/Team.tsx:485`, `F/task/UsagePage.tsx:492`, `M/SpendStatus.tsx:36`; asserted `F/task/UsagePage.test.tsx:150` |
| `editNow(…)` | `M/LimitsPopup.tsx:579`, `M/Usage.tsx:296`, `M/Delegation.tsx:294, 333, 366`, `M/settingsPages.tsx:49` |
| `MANAGE_TAB` as a page of the Lead's row | `P/source.tsx:21, 34` (`OTHER_PAGES`) |

Kept by an earlier version, must still open
- `localStorage["openidea.factory.board.<project>"].view === "health"` (`B/view.ts:39` drops ids it does not know and falls back to the board).
- Restored editor tabs of kind `factory.manage` with `data.section`, "retro" included (`restorable: true`).
- Shortcuts bound to the action ids above, "retro" included.

### 3. Backend needs

| The design shows | Sent today? | Who knows it |
|---|---|---|
| Short name of a rule | no; `title` is a sentence or the whole lesson | Nobody. The Lead must give one; old rules need a fallback |
| Group work / report / hands | no | `Fix::Access` could be "hands"; the rest nobody |
| The exact text of a rule | only for lessons (= title) | `Fix::{Check,Rule}.text`; `ledger.checks`; the `responsibility` line of a look-back proposal |
| Who decided and who suggested | partly (`by`: "You" for every Change) | `Rule` always comes from a suggestion; for a lesson `by` is who wrote it |
| "3 tasks have run under it" | only for lessons, as `since.of` | `Lesson.given`; for checks, tasks that carry the check id; for the rest, tasks started since |
| Earlier wordings, "You changed the wording just now", counts from zero | no | New data on lesson and rule. `Message.earlier` is the pattern in this code base |
| Change the wording directly | no command | `learn::keep` cannot do it: it finds a lesson by equal text and otherwise makes a new one |
| Proposals "new rule" and "new wording" with the person's message | no | New record, new Lead tool, new answers. Message ids exist |
| `healthWaiting` counts these proposals too | no | `E/engine/view.rs:386` counts `health::open` only |
| Numbers of rules in effect (tooltip of the section) | only through `health()` | `health::rules(state, now).len()` |
| The reason in "4 for a missed edge", "in a long test run", "5 for one thing" | counts only | `failures()`, `incidents().what`, `asked_person()` in `E/health.rs` |
| A message came from Health | no | `TalkAbout` has no place, and `label` is a TRANSLATED word: do not compare it |
| Look-back as numbers: size, model, cost "at least", what was found late | English strings, cost null | `models()`, `found_late()`, `cost_of().at_least` in `E/retro.rs` |
| Look-back proposals among the suggestions | separate type | `RetroProposal {id,title,why,from,approved,effect}` has no evidence, no `about`, no put off. `look_back` sends them to the LEAD, who may carry them out without the person |
| IDE and project apart | by place only | See below |
| Undo of Revoke | no | `revoke` ends the grant; nothing opens it again |
| Pull request of a version | not in `Version` | Card of `Version.task` (its pull request). Check restored and very old versions |
| "Brought: 2 changes" | done | `Source.changes` |
| Skill use in the last 7 days | done | `Skill.uses[].atMs` holds "the latest sessions": may be cut, so the number can be too low |

#### Can the host tell the IDE from the project?
`H/resources.rs` `owners()` gives every process to `Ide` or to a folder:

| Process | Today |
|---|---|
| OpenIDEA itself, its web views, the project's language servers | `ide` |
| An agent's session and everything it starts | its worktree (the Lead: `main`) |
| Builds, tests, runs | the folder they work in |
| Disk | `ide` = the factory's own data folder; a worktree = its folder |

So `place === "ide"` against the rest is ready, for processor, memory and disk. But the design counts AGENTS as IDE. The agents' process ids are known (`running.agent_pids()` → `roots`), so the agent process itself can be told apart from what it starts. Not certain from the ids alone: helpers an agent starts for itself (MCP servers, shells) look like the project's work. `UsagePart` would need the agents' share as its own numbers; the totals and `E/limits.rs` `refresh` (reserved memory uses `place != Worktree`) must not change with it.
Rounding: `cpuCores` and `memoryGb` are rounded per part, so IDE + project can miss the total by 0.1.

#### What must still load
- `Rule`, `Lesson`, `Retro`, `TalkAbout`, `Usage` are in the saved record. Every new field needs `#[serde(default)]`; `Lesson` and `RetroModel` have no struct-level default.
- `Rule.pattern` is required. A dictated rule has none: keep it as a `Lesson`, or make it optional. An older app cannot read a record without it.
- `answers` has a tolerant reader (`readable`), `rules` and `removed` do not: one unreadable rule and the record does not open.
- Tests to extend: `E/health/tests.rs:372` (record without health).

### 4. Files touched

| File (lines) | What lands there |
|---|---|
| `B/workViews.ts` (67), `B/view.ts` (86) | view id and title, old "health", section kept per project |
| `B/WorkBar.tsx` (166), `B/work.module.css` (186) | count chip, pinned tab, tooltip. **Contested**: run and setup packages use the same row |
| `B/HealthLine.tsx` (20), `B/lead.module.css` (499) | one link with a bulb. **Contested**: Lead window |
| `P/Conversation.tsx` (298), `P/context.ts` (194), `P/About.tsx` (31) | Health as a page, "from Health", Show in Health. **Contested**: chat dock of the task page |
| `B/leadAsk.ts` (18) | ask in the page's own box |
| `M/state.ts` (80), `M/activate.ts` (239), `M/ManageTab.tsx` (138) | sections, old tab kind, actions. **Contested by every part of this area** |
| `M/Health.tsx` (609), `M/Health.module.css` (588) | nearly all new: rows, rules, reword, proposals, looking back, talk box. Split it before several people work on it |
| `M/healthNumbers.ts` (215), `M/healthWords.ts` (344) | periods, tile notes, texts |
| `M/Retro.tsx` (289), `B/Plan.tsx` (575), `B/activate.ts` (332) | Retrospective leaves the Plan tab, or stays there as well (decision) |
| `M/Usage.tsx` (418), `M/limits.ts` (414), `M/limits.module.css` (503), `M/LimitsPopup.tsx` (613) | table, edit in place, tiers, IDE and project |
| `M/Delegation.tsx` (375), `M/team.ts` (79), `M/EditDialog.tsx` (360) | one page, edit in place. `EditDialog` stays for setup and Settings |
| `M/Edits.tsx` (329), `M/Versions.tsx` (310), `M/Skills.tsx` (418), `M/Sources.tsx` (265) | tables |
| `M/manage.module.css` (948), `M/parts.tsx` (158) | page head, table, tiers. **Contested** |
| `P/source.tsx` (menu 107-120, `OTHER_PAGES` 34) | targets, "Health" in the menu |
| `src/ui/icons.tsx` (1734) | pulse, gauge |
| `F/sample/{health 307, manage 639, limits 102, lead 84, client 588}.ts`, `F/sample/scenes/manage.ts` (130) | sample data and scenes for the new states |
| `src/platform/locales/text/en.json` (13534), `zh.json` (20201); `F/shared/hostSentences.ts` (563) | every new string in both. **Contested by everybody** |
| `E/health.rs` (1296), `E/engine/heal.rs` (269), `E/engine/learn.rs` (176), `E/model.rs` (3191), `E/engine/view.rs` (468), `E/policy.rs` (828), `E/retro.rs` (1227), `E/engine.rs` (1117) | rules, wording, proposals, look-back as values |
| `H/tools.rs` (2127), `H/prompts.rs` (827), `H/resources.rs` (1576) | Lead tool and duty, measuring |
| `src/bindings.ts` | generated |
| `docs/en` and `docs/zh` `guide/software-factory/{index,limits,recovery}.mdx` | `index.mdx:27` "see Retrospective", `:29-31` Health and Show the Tasks, `limits.mdx:12` Change… |

### 5. Tests that will break

| file:line | Asserts |
|---|---|
| `B/WorkBar.test.tsx:58, 72-79, 83-88, 94, 105` | view id and title "health"/"Health"; Browser and Health overflow first; five tabs |
| `B/Board.test.tsx:334, 340, 342` | a view "health" with a dot named "3 suggestions" |
| `B/Lead.test.tsx:162-189` | "3 suggestions wait in Health. Open Health", button "Open Health", view "health" |
| `P/context.test.ts:97` | Health is no page for the Lead |
| `M/Health.test.tsx:83-103` | tile texts |
| `M/Health.test.tsx:122` | "The Lead has suggestions" |
| `M/Health.test.tsx:138-151` | evidence visible at once, `check: …` line, notice texts |
| `M/Health.test.tsx:160-166` | region "Put off", no notice on Not Now |
| `M/Health.test.tsx:176-182` | "Don't Suggest It" |
| `M/Health.test.tsx:189` | Show the Tasks |
| `M/Health.test.tsx:202, 218` | headings that take the focus |
| `M/Health.test.tsx:256-257` | "Last two weeks" |
| `M/limits.test.tsx:290` | "OpenIDEA\neditor, servers, index" |
| `M/limits.test.tsx:300, 307-308` | section "usage" part "days"; Change… opens the dialog with Review date |
| `M/manage.test.tsx:123-139` | limits form as a dialog (stays true for setup and Settings) |
| `M/manage.test.tsx:426-478` | own edits: diff, Left as drafts |
| `M/manage.test.tsx:484-522` | skills: conflicts, update, roles, roll back |
| `M/manage.test.tsx:533-551` | answer a proposal in the Retrospective; earlier ones left to Health |
| `M/manage.test.tsx:556-557` | unknown section gives "usage"; "retro" is a section |
| `e2e/factory-health.spec.ts:13-14, 17-28` | regions and `article` rows with today's names |
| `e2e/factory-health.spec.ts:30-39` | Show the Tasks |
| `e2e/factory-health.spec.ts:41-57` | "In effect, and what it changed" focused; "Nobody is told this any more." |
| `e2e/factory-health.spec.ts:59-69` | region "Put off" |
| `e2e/factory-health.spec.ts:71-80` | "This week" and "Last Four Weeks" |
| `e2e/factory-health.spec.ts:82-91` | finds the scroller two parents over `header` |
| `e2e/factory-board.spec.ts:178-191` | at 700 px Health is hidden and under More Pages |
| `e2e/factory-lead.spec.ts:38-39` | "3 suggestions wait in Health. Open Health"; no context chip on the board |
| `e2e/factory-limits.spec.ts:150-154` | "editor, servers, index" |
| `e2e/factory-limits.spec.ts:157-168` | Change… then "Builders at once" and Save in a dialog |
| `e2e/factory-limits.spec.ts:170-178` | "By day" in view, group "By Day and Task" focused |
| `e2e/factory-limits.spec.ts:117-128` | "Clean up finished work?", "Clean Up 2.3 GB Now" |
| `e2e/factory.spec.ts:11` | scenes Usage, Retro, Delegation, GrantLedger, ManualEdits, Restore, SkillsView open without errors |
| Rust `E/engine/tests.rs:2245` | one look-back at the tenth task |
| Rust `E/engine/tests.rs:2307, 2326` | "One suggestion waits in Health."; learned.md contains the check |
| Rust `H/tools.rs:2016-2017` | the Lead's `remember` writes at once |

### 6. Cannot be built as designed, and decisions

1. **"What every agent reads when it starts a task" is not true.** Only the Builder of a task is told, and only what applies to it (3 lessons plus the agreed ones). Either the engine tells every agent all rules, or the sentence changes. The same for "Every agent reads it from the next task."
2. **Rules like "Answer me in two sentences" have no reader.** They are for the Lead, and nothing puts lessons into the Lead's instructions; it only sees the last 15 in `board_read`.
3. **IDE with agents**: see 3. Ready today is "IDE without agents".
4. **"5 for one thing", "a missed edge"**: the reason is a sentence somebody wrote in a failed check. It does not fit in a tile and is not translated.
5. **Undo of Revoke, "Stopped. The Lead will ask next time."**: nothing behind them.
6. **"Read every minute or so"**: sources are read every 15 minutes, Jira tickets every 3, pull requests every 2 (`H/runner.rs:48-58`). The app's sentence is right for the sources.
7. **The Task column of Access is 34 px**: "CRT-733" is cut in the picture. It needs about 64 px.
8. **The project column is 44 px and its head is the project's name**: "orders" fits, most names do not. Ellipsis and tooltip, or "Project".
9. **`--line` of the canvas is not `--border`.** Canvas #33353b / #dddfe4 (the owner asked for stronger borders); app `--border` #26282c / #e9eaee. Dark equals `--border-popup`; light has no border token of that value. A token decision for all packages.

What the design leaves out and the app has. Somebody must say: keep, move or drop
- Don't Suggest It (not again for a month), Show the Tasks.
- Last week, two weeks, four weeks.
- Delegation: by request, always ask, landing and branch, lands by itself, Lead may add tasks and specialists, "Passing its checks is not permission to merge."
- Skills: modes, roles, conflicts, updates, roll back. Without the conflict question no agent uses either skill.
- Versions: workspace and Recreate (history search opens it), what a restore cannot undo.
- Sources: sign in, changes and Drop.
- Your edits: diff, Give It Back, Left as drafts.
- Retrospective: what came back, limits hit, access asked, earlier ones.

Questions of the designer that are still open: does the Plan tab keep its Retrospective; two message boxes at once (page and Lead window) are meant; are rules about reporting for all agents.

### 7. Traps

| Trap | Why |
|---|---|
| Renaming the view id without a map | Everybody who left the Work tab on Health lands on the board |
| Removing the kind `factory.manage` | Restored tabs of that kind find no editor |
| Removing `EditDialog` or `editNow` | Setup's review and Settings use them; Settings may be a window without the overlays (`useManage.overlays`) |
| "Today" as a new entry of `SPANS` | `edgesOf` splits whole days into 7 parts: with `days: 1` the borders repeat and the host refuses ("The parts of the time must follow each other") |
| Adding a look-back period by days | Its borders are times (`fromMs`, `toMs`); the host takes 2 to 32 rising borders |
| Changing a wording through `forgetLesson` + `remember` | New id, `Rule.lesson` points to the old one, so `in_effect` is false and the rule leaves the list; the suggestion comes back |
| Changing only `Lesson.text` | `Rule.fix.text`, `Rule.title`, `ledger.checks[].text` and `TaskCheck`s of planned tasks hold copies; tasks with locked checks must stay as they are |
| Long rules | `learn::keep` cuts at 400 characters and puts everything on one line; `retro::short` cuts at 160 |
| Many rules | `KEPT` = 60 lessons: retired ones go first, then those of "Factory", then the OLDEST, a rule of the person's included |
| Counts from zero after a new wording | Emptying `Lesson.given` also changes what running tasks were told: `told()` reads the same list |
| The Lead's `remember` | Writes at once. A rule the person dictates needs a proposal in its place, and the prompt (`H/prompts.rs:155`) must say so, or both appear |
| Text sent from Health goes through `orders::carry_out` | `ask_lead` (`E/engine/talk.rs`) carries out plain orders before anybody reads them. "Those are done" typed under Health closes tasks |
| Sending the page box through `useBox` | It is ONE store with the Lead window's box: a quote put in one shows in the other |
| Host sentences | `F/shared/hostSentences.ts:272-273` and zh translate "… wait in Health." by exact text. Old messages keep the old words |
| Health line in the Lead window | Two places draw it: among the lines and, when there is none, after them (`P/Conversation.tsx:156, 236`) |
| `useOverflow` measures children | A count that appears changes the width; the observer is set again only when ids or the current tab change |
| Saving team and delegation with one button | Up to three actions (`setTeam`, `setDelegation`, `setLimits` for the review date). The second can be refused after the first was saved |
| Builders and Testers have TWO counts | `team[].count` and `limits.builders` / `limits.testers`; the engine takes the higher one (`wanted`, `E/engine/team.rs:52`). Lowering it only in Limits, or only in Team, changes nothing. The design edits it in both places |
| Saving limits | `readLimits` keeps values the person did not touch, also over the machine's size. Do not check them all again |
| Esc | Closes the edit, the reword box, the quote, a menu, the popup: only the innermost |
| Words | Commands in Title Case ("Look Back Now"), headings and sections in sentence case. New strings in en and zh; "In use", "Since", "Done" have second meanings: `factory.*` keys |
| Task names | Ticket key when linked, else `#n`, through the one shared helper, not `TaskRef` with `#` written by hand |
| Light theme | `--warning` is #a56906 and `--bg-counter` #8b8e94 there: use tokens for the two-tone bar (`--bg-counter`, `--info`, `--bg-progress-track`) |


---

# Appendix C. Title bar


Read from the working tree on `dogfood` (HEAD eb287d65c plus uncommitted changes), 23 Dec 2026. Nothing was built, run or tested; what follows is from reading. Where a claim needs a live check it says **unverified**.

Design: `design/work-board/canvas-source/src/run.mjs` (markup), `design/work-board/canvas-source/logic/run.js` (behaviour), `design/work-board/canvas-source/boards-run.mjs` (states). App paths are relative to the repository.

Token names, design → app: `--ok`→`--success`, `--bad`→`--danger`, `--warn`→`--warning`, `--sec`→`--fg-secondary`, `--muted`→`--fg-muted`, `--faint`→`--fg-faint`, `--link`→`--link`, `--bar-group`→`--bg-bar-group`, `--edge` (group divider)→`--bar-group-divider`, `--tb-hover`→`--bg-toolbar-hover`, `--tb-sel`→`--bg-toolbar-selected`. All exist in both themes; light boards differ from dark ones only by tokens.

### 0. Facts that decide the shape of the work

| # | Fact | Where |
|---|---|---|
| F1 | A task's worktree is **not** an opened project. It is a folder at `<project>.worktrees/<name>`. Only Edit There opens it as a checkout, in its own window of the frame. | `crates/ide-host/src/project.rs:3840` `agent_worktrees_dir`; `src/features/factory/task/open.ts`; `src/workbench/switchCheckout.ts` |
| F2 | Run configurations are resolved from the **window's** project and rewritten by text: paths of the root become paths of the worktree. Nothing detects configurations inside a worktree. | TS `browserModel.ts:187 inWorktree` (cwd, args, env, params; **not** `command`); Rust `mcp/run/exec.rs:134 into_worktree` (cwd, command, args; **not** env, params) |
| F3 | A run is owned by the window's root. `RunInfo` has no root, folder, port, start time or owner. | `crates/ide-run/src/lib.rs:286`; `process.rs:162 project_root` |
| F4 | A person's run in a worktree gets id `factory:<task>:<configId>`; an agent's run in a worktree **keeps the plain config id**. | `browserModel.ts:195`; `exec.rs:224 start_config`, `configs.rs` (id never changed) |
| F5 | "Same instance" is only `a.id === b.id` (plus the Flutter device). So one configuration cannot run in two places when an agent started it: `startRunIn` finds the other one in `others`, asks (`confirmRerun`) and **stops it**. RunOpen shows exactly that case (the API in CRT-733, #43 and `main`). | `src/workbench/flutterDevices.ts:124`; `store.ts:1389-1402`; `run.mcpStart` passes `prepared: true`, which skips before-launch tasks but not this check |
| F6 | The port slot comes from the window's root, not from the run's folder: a run started here for a worktree gets slot 0, the same ports as the project. | `ops/run.rs:559-560`; `checkout_ports.rs:26` |
| F7 | No port rule exists for .NET (`ASPNETCORE_URLS`) or Vite (`--port`; Vite ignores `PORT`). The design's 5000+n / 5173+n are both of these. A taken port is replaced by a random free one, so "plus that number" is never certain. | `checkout_ports.rs:62-105`, `:109 port` |
| F8 | One build at a time per window, for the window's project only. State is lost on project change; no end time, place or owner. | `src/features/build/store.ts` `useBuildRun`; `ops/build.rs:2152` |
| F9 | `build_project` (the agents' MCP tool) builds `call.window()`'s project, **not** the caller's worktree. A member's own build is a shell command. | `mcp/run/build.rs:59` |
| F10 | The branch is **already** in the title bar (`vcs.branch`). The status bar one is `defaultVisible: false`. The designer's question 5 is mostly moot. | `src/features/vcs/index.ts:162`; `branchesPopupState.ts:12` |
| F11 | `held.ts` is about read-only folders, not Take Over / Hand Back. A take-over exists for the **product** only (`holdMember` pauses the whole member). | `place/held.ts`; `board/browserRun.ts hold`; `engine/team.rs:534` |

How an agent starts a run today:

1. MCP `execute_run_configuration` → `configs.rs` → `McpUiRequest::RunConfiguration{config, agent}` → `src/features/mcp/requests.ts:227` → action `run.mcpStart` → `startRun`. Compound is refused.
2. MCP `run_command` → `run.agentStart` (agent tab).
3. A shell command (`npm run dev`, `dotnet run`, `cargo test`, …) → PATH shims (`agents.routeCommands`, default on, Unix only) → `agent_exec`: the matching configuration (path 1), else an agent tab named after the command.
4. Not routed (setting off, Windows, Workbench tool profile, unknown program such as `python app.py`): a plain child process. **No run record; the UI does not see it.** Only `serving.rs` finds its port and `resources.rs` its memory.

With a ready window, 1–3 become sessions of that window's run store, so the UI sees them. Without a window, `run_start` runs in the host and no window is told (there is no RunStarted event). Whether the factory's sandbox (`confine.rs`) lets a member's shim reach the app is **unverified**.

### 1. Per artboard

#### Every board: the bar itself

| Element | State | Delta |
|---|---|---|
| Bar height 40, tint groups 28 high, radius 8, divider 1×14 | done | `tokens.css:415,426,484`; `ToolbarGroup.module.css` |
| Gap 6 between items | partial | `--toolbar-item-gap: 10px` (`tokens.css`), IDEA's own value; an e2e width depends on it (`mainToolbarLayout.spec.ts:97-99`) |
| Project and branch as two flat buttons, h 28, radius 6, padding `0 6px 0 8px` | partial | Today both sit in one tinted `ToolbarGroup aria-label="Checkout"` with dividers (`TitleBar.tsx`, `CHECKOUT`) together with `vcs.mergeRebase` |
| Branch = branch of the **tab's worktree** (`fix/CRT-733-…` on the task) | missing | `useActiveRepository` (`vcs/activeRepository.ts:16`) only knows the window's VCS roots; a task tab or a file in `<project>.worktrees` falls back to the project's branch. Belongs in `BranchWidget` + the tab-place service (Seams) |
| Branch menu header "In orders.worktrees/CRT-733", items Update Project… ⌘T, Commit… ⌘K, Push… ⇧⌘K | partial | The app's branches popup has far more and must stay. What its actions work on when the label shows a worktree's branch is not said |
| Order: `+N`, place, Build, Run, Search | partial | Today: choosers (CMake, Android, Flutter, iOS, device), `+N`, Run group with Build inside, Search, gear |
| Gear not drawn | trap | It is the only way to IDE and Project Settings in the bar; treat as omitted from the picture, not removed |
| Toolbar role "Build and run" around the four | missing | `TitleBar.tsx` right side |

#### RunBoard (1), RunTask, RunTaskLight (2, 3)

| Element | State | Delta |
|---|---|---|
| `+3` with a 6px dot, 12px, `--fg-secondary`, padding `0 8px` | partial | `RunningItem.tsx`. Dot is always green in the design, today the newest process's colour. Tooltip today "Also running: a, b"; design adds the place: "Also running: Orders API in CRT-733, …". Design leaves out waiting ones. Click today opens the chooser with the search focused; design focuses the first row |
| Place button: folder 14 + `CRT-733` mono 12 + chevron 12; for the project itself only icon + chevron | missing | New title item. Icons `folder`, `pin` exist |
| Tooltips "Build and run in orders itself, on main, as the tab" / "Build and run in CRT-733 Refuse orders after closing, as the tab" / "…, kept" | missing | New texts |
| Follow rule: review tab → PR, task tab with a worktree → task, file or console in a worktree → that task, else the project | partial | `place/context.ts:71 pageOf` returns `{task, file}` for board, task, ticket and file tabs; `worktreeOf` finds the tree. Missing: PR → review worktree, terminal/console tabs, tasks without a worktree → project, and a way for `run`/`build`/`vcs` to read it (features may not import each other) |
| Kept place, falling back to following when its worktree is gone | missing | New per-project state (localStorage beside `openidea.run.selected:<root>`) |
| Hammer in **its own group** with a 16px arrow | partial | `BuildTitleItem.tsx` sits in the Run group (`group: "run"`, `build/index.ts`), has no arrow, and gives its room to the slot |
| 10px mark at right 1 / bottom 2: green tick, red cross, nothing | missing | See F8 and "Up to date" below |
| Hammer tooltip "Build in CRT-733  ⌘F9" | partial | Today "Build Project" or "Build '<module>'" (`BuildTitleItem.tsx:29`) |
| Hammer shown always | partial | Today hidden unless CMake, a build target, or Maven/Gradle with a compiled kind (`BuildTitleItem.tsx:10,20`): npm, Python, plain .NET show none. Keep a rule: nothing to build → no group |
| Arrow tooltip = state sentence | missing | "Up to date, built at 14:49 by the Builder", "2 errors, built at 15:04 by the Builder", "Being built by the Builder, 57%", "Not built. Shop.cs changed after the last build", "Not built. Nobody has built it here yet", "Not built. The last build was stopped", "… just now by you" |
| Run group keeps one width; name max 240, 40px gap when there is no slot | partial | `--run-control-width: 300px` **includes** Build. Taking Build out frees 28px; the slot stops taking Build's place |
| Mark 16px: agent's role face, green 7px dot with 3px ring (you), hourglass (waits), 8px ring (idle) | partial | `RunMark.tsx`: ring, spinner, dot (pulsing in the agent's colour). `RoleFace` lives in `factory/shared/RoleFace.tsx` (not importable from `run`); a member is not known to a run; no hourglass icon exists (`clock` does) |
| Slot `:5002`, 46px, mono 12, `--link` | done | `RunWidget.tsx:180-192`; tooltip today "Open localhost:3001 in a new tab", design "Open localhost:5002 in the Browser" |
| Run / Rerun, Debug (pressed), Stop, 28px each | done | `RunWidget.tsx:236-318`. Titles today "Run 'name'", design "Run Orders API in CRT-733  ⌃R" |
| Stop tooltip "Stop Orders API in CRT-733, the Tester is told  ⌘F2" | partial | Today "Stop 'name'", shortcut shown only with ≤1 process |
| Config tooltip "Orders API in CRT-733, started by the Tester 12 min ago  ⌃⌥R" | partial | Today "<name> server, running in <checkout> on <host>. Click to switch run configuration · Started by Claude Code · <title>" |
| Never jumps to what an agent starts | partial | Today it does: `top.ts followRuns`, `putOnTop`, `topTurn` flash; registered at `run/index.ts:784`. **Owner decision Q1** |
| Click opens the Browser view for CRT-733 | partial | Today always `browser.openUrl` in a new tab; the factory's Work › Browser view is `factory.browser.open` |

#### RunPlaces (4)

| Element | State | Delta |
|---|---|---|
| Menu 372px, rows 26, radius 10 | missing | Use `Menu`/`Popup` from `src/ui`; `MenuItem` has `checked`, no right-hand coloured state and no second (mono) column |
| "Follow the Tab" ✓ … "now CRT-733"; rule; "Keep one place"; `orders`; tasks with a worktree; the PR under review last | missing | Sort: stage descending, then number descending. Data: `factory.cards`, `details[].workspace`, `members[].worktree` through `worktreesOf` |
| Right side: "2 errors" red / "building" / "1 running" / nothing | missing | Runs per place: derivable once F4 is fixed; build per place: no data |
| Row tooltip "orders.worktrees/CRT-733, on fix/CRT-733-…" | missing | `TaskWorkspace.path/branch` have it |
| `details` holds only tasks that were opened | trap | `useFactory.details` is filled by `loadTask`; `TaskCard` has no worktree path. `members[]` covers only tasks someone is on. A task in Review with nobody on it is missing from the list until loaded |
| Focus on the checked row; arrows; Esc returns to the button | — | `Menu` does this already |

#### RunNarrow (5)

| Element | State | Delta |
|---|---|---|
| 1000px: everything fits | partial | Depends on the real project and branch names; `workbench/toolbarLabelWidth.ts` already shares the room |
| Branch is cut **first** | trap | Today the opposite is asserted: long labels shrink before a short branch (`mainToolbarLayout.spec.ts:86`) |
| ≤860px: no slot, no `+N`, no gap, name max 84, branch max 96, place menu right-aligned | partial | Today ≤900px hides the slot (`RunControl.module.css:156`); ≤560 and ≤480 rules in `TitleBar.module.css:329,361`, `ToolbarGroup.module.css:55`. The place and Build groups need rules for ≤480 too (400px is asserted without overlap) |

#### RunOpen, RunOpenLight (6, 7)

| Element | State | Delta |
|---|---|---|
| Dialog 456px, right-aligned with the group, max-height `100vh - 80px` | partial | `ConfigChooser.tsx`: 400–500px, `bottom-end` on `[data-run-control]` |
| Search 34px, "Search configurations and runs" | partial | Today "Search configurations" (`ConfigChooser.tsx:510-511`) |
| Header "Running" / "Running and waiting" + "Stop All of Yours" (only with >1 of yours) | partial | Today "Running · N" + "Stop All", which also stops the agents' |
| Row 28px: face 16, ref mono 12 (54 wide), name, bug, note, time 44 wide | partial | `ProcessRow.tsx`: mark, name, bug, "started by X", counts, uptime, port. No ref. "14 of 61" today is "14 / 61 · n failed": keep the failed count. "now" today is "just started" |
| Name 600 for the one shown here; other places' ref in `--fg-secondary` | missing | `ProcessRow.tsx` |
| Stop and ⋯ always visible, 24px, Stop red on hover | partial | Today Rerun, Stop and ⋯ (`chooserActions`); design moves Rerun into ⋯ |
| Click = show the console | partial | Today a click puts the process on top (`putOnTop`, asserted) or shows the log when it has no configuration |
| Order: this place, then waiting | partial | Today oldest first |
| ⋯: Open in Browser, Show Console, Rerun, Debug ✓, —, Take Over / Hand Back to the Tester, Go to CRT-733, —, Stop | partial | `processMenu` today: "After launch, open the URL in" (3 choices), "Launch profile · restarts the app", "Site data", "Show Log", Edit…, Pin. **The design drops these without saying so; keep them.** New: Take Over, Hand Back, Go to |
| "Start in CRT-733" / "Start in orders" with rows 26px, kind icon, check on the chosen one | partial | Today groups Pinned, Recent, All Configurations and kinds. The design has one flat list of 4; a real project has dozens |
| Row actions Run, Debug, ⋯ on hover or focus | done | `ConfigChooser.tsx` |
| Row ⋯: Run, Debug, Edit… F4 | partial | Today also Coverage/Profile, Pin, Delete; keep |
| "Only in CRT-733": API flows ("API flow, 6 steps"), "Acceptance checks, 3 criteria"; for a PR "Read the menu, API flow, 3 steps" | missing | Data: `TaskDetail` (flows, checks); runners: `factory/flow_runs.rs`, `factory/checks.rs`. Must come in through a contribution |
| "Nothing has this name" | partial | Today the generic empty state |
| "Edit Configurations…" with the shortcut | done | Action `run.editConfigs` |
| Arrows, Up from the first row to the search, Enter runs the first row's action, → opens ⋯, Esc back to the button | partial | Enter, → and Esc exist. The app also has 1–9, Shift = the other executor, ⌥/⌘+Enter, F4, Delete, collapsing groups; the footer hint names them and is asserted |

#### RunTaken (8)

| Element | State | Delta |
|---|---|---|
| Take Over in the console header and in ⋯: "It becomes yours: no agent restarts or stops it"; Hand Back: "The Tester may restart and stop it again" | missing | No run has an owner that changes. An agent can stop any run it started (`stop_run`, `agent_exec_stop`) or start the same configuration again (F5 stops yours) |
| Console header: ref, name, face, "Yours. The Tester started it 12 min ago" | partial | `RunView.tsx:282 AgentRunHeader` (agent runs only), tabs from `sessionItems:664` |
| Toast "It is yours now. The Tester leaves it alone." with Undo | missing | Needs a backend rule before it may be said |
| Red Stop, Hide in the window header | done | `RunView.tsx:267`, tool window header |
| Console 212px high | trap | The user's own dock size must win |

#### RunWaits (9)

| Element | State | Delta |
|---|---|---|
| Your start waits: hourglass, "Waits" in `--warning`, Run and Debug locked, Stop = "Do Not Start Orders API" | missing | `run_start` never asks the gate. **Owner decision Q2** |
| "Memory is at its limit, 4 of 4 GB" + "Limits" | partial | `manage/limits.ts:401 reasonOf` has "Memory is at its limit."; the numbers are in `usage.memoryGb.used/limit`; action `factory.limits.open` |
| "Start Now", tooltip "Go past the limit this once" | missing | `Line` has no way past the line; `Room` has none either |
| Popup counts your start: "3 starts wait and go on by themselves: Orders API in orders first, …" | partial | `LimitsPopup.tsx:318 Waiting`, `queueText`: names kinds ("a dev server"), not a configuration. `WaitingStart.what` can carry the name |
| Toasts "Orders API will not start.", "… started past the memory limit." | missing | |

#### BuildRunning (10)

| Element | State | Delta |
|---|---|---|
| Run with changed code builds first | partial | JVM kinds build through jdtls or the IDE's Java build (`followLaunchBuild`), .NET through a `dotnetBuild` before-launch task, others through their tool. No general "only when changed" |
| 2px bar across the Build group, 57% | partial | `BuildEvent.progress.fraction` is known for the IDE's Java build (`jbuild/mod.rs:1941,2000`) and for a Maven build with several modules (`compile/mod.rs:999 progress_of`). `startBuild` drops it (`build/store.ts:501`); Gradle, Cargo, .NET, npm and Go have none → indeterminate bar, no "%" |
| Hammer dimmed, menu says "Stop Build" | partial | Disabled while `build.running`; Stop is `build.stop` |
| Run sweeps, Run/Debug locked, Stop red = "Stop the build" | done | `styles.progress`, `locked`, `stopAll` (`RunWidget.tsx:200-213`); tooltip text differs |
| Tooltip "…, starts when it is built" | partial | Today "· Building…" |
| "Build Before Every Run", one switch | missing | Today per configuration: `beforeLaunch`, `buildPolicy`. **Owner decision Q3** |

#### BuildFailed, BuildFailedLight (11, 12)

| Element | State | Delta |
|---|---|---|
| Red cross on the hammer for **#49's** worktree, built by the Builder | missing | The host never hears of a member's shell build as a build. Its result is known only if routed (`agent_exec`: an exit code in an agent tab, no parsed errors) |
| Menu: errors with `File.cs:31` on the right, then Build / Rebuild / — / Build Before Every Run / Open Build Window | missing | `MenuItem` items have a label and a shortcut; the location needs that right-hand slot |
| Build window: "Failed at 15:04. The Builder has these errors too", "Build Again", list 26px, log below | partial | `BuildView.tsx`: tree by file with a detail pane beside the console; header has "Rebuild Last", Stop, Show Warnings and the tabs Build Output / Sync. No end time, place or person. Keep the tree |
| "Build Again" builds in #49 | missing | `build_run` takes no worktree |
| "The Builder has these errors too" | trap | Nothing proves it |

#### Place, keyboard and shortcuts, all boards

Existing ids and default macOS keys (`src/platform/keymaps/intellij-macos.ts:367-392`) equal the design's; none may change: `run.run` ⌃R, `run.debug` ⌃D, `run.stop` ⌘F2, `run.chooseConfig` ⌃⌥R, `run.chooseDebugConfig` ⌃⌥D, `run.editConfigs` ⌃⌥⇧R, `build.buildProject` ⌘F9, `build.rebuildProject` (none), F4 in the chooser. Six other keymaps bind the same ids. Also keep: `run.runContext`, `run.debugContext`, `run.stopProcess`, `run.rerun`, `run.rerunFailed`, `run.debugConfig`, `run.runConfig`, `run.runAndOpen`, `run.startInBackground`, `run.withExecutor`, `run.setOpensIn`, `run.switchLaunchProfile`, `run.agentStart`, `run.mcpStart`, `run.followStep`, `run.stopAgentCommand`, `run.pluginStart/Stop/Upsert`, `build.buildModule`, `build.compileFile` ⇧⌘F9, `build.buildArtifacts`, `build.stop`, `build.showSync`, `build.followStep`.

⌘F2 with several processes opens a list of all of them (`run/index.ts:583 stopAction`, asserted); the design always stops the shown one.

### 2. Seams

```ts
// src/workbench/contributions/registry.ts:100
interface TitleItemContribution { id; align: "left"|"right"; priority: number; component: ComponentType; title?; icon?; group?: string }
// build/index.ts:  registerTitleItem({ id: "build.project", …, align: "right", priority: -1, group: "run" })
// run/index.ts:776: registerTitleItem({ id: "run.widget", …, align: "right", priority: 0 })

// src/features/run/processes.ts
interface RunProcess { key; name; configId: string|null; status: "starting"|"running"|"paused"|"stopping"; debug: boolean;
  startedAt: number|null; session?: RunSession; url: string|null; answered: boolean; startedBy: string|null; agent: string|null;
  color: string; rerun: (() => void)|null; stop: () => void }
function runProcesses(sessions, debug, apps, building, attached = new Set()): RunProcess[]
// src/features/run/top.ts
function shownConfigId(topId, selectedId, configs, live, failed = new Set()): string | null
function putOnTop(configId: string, flash = false): void;   function followRuns(): () => void
// src/features/run/store.ts:1317
function startRun(config: RunConfig, reuse?: string, baseConfig?: RunConfig, options: StartRunOptions = {}): Promise<RunSession|null>
// src/workbench/flutterDevices.ts:124
function sameRunInstance(a: RunConfig, b: RunConfig): boolean   // only id + Flutter device
// actions: run.runConfig arg: id | { config, temporary?, select?, onExit? };  run.mcpStart arg: { config, agent: McpRunAgent|null }

// src/features/factory/board/browserModel.ts:187
function inWorktree(config: RunConfig, task: number, root: string, worktree: string): RunConfig   // id "factory:<task>:<id>"
// src/features/factory/place/context.ts
const worktreesOf = ({members}, details: Iterable<TaskDetail>) => { root, branch, task }[]
const worktreeOf = (path: string, factory, details) => { root, branch, task } | undefined
function pageOf(input: EditorInput|null, factory, details?, root?, {view, words, tx}?): Page | null
function useActiveInput(): EditorInput | null
// src/workbench/backgroundWork.ts
function useBackgroundWork(root: string|undefined): readonly BackgroundCheckout[]   // {root, branch, unsaved, runs: string[], debugSessions: string[], busyTerminals}
// src/features/build/store.ts
useBuildRun: BuildState { request, kind, file, cmake, …, title, system, status: "running"|"success"|"failed"|"cancelled"|null, message, durationMs, messages, lines, files, selected, … }
// src/workbench/contributions/runDebug.ts:554
interface BuildCompletedEvent { kind: "compileFile"|BuildKind; file: string|null; system: string; userInitiated: boolean }  // successes only
// src/features/factory/shared/RoleFace.tsx:28
function RoleFace({ role: Role|"person", size = 18, title }: RoleFaceProps)
```

`src/workbench/contributions/place.ts` is **not** this: it is `EditorPlace`, tabs that many kinds share. Name the new service differently.

```rust
// ops/run.rs:449
pub async fn run_start(host: &Host, window: &str, config: RunConfig, on_output: Channel<OutputChunk>, request: Option<RequestId>) -> IdeResult<RunInfo>
pub fn run_running(host: &Host, window: &str) -> IdeResult<Vec<RunInfo>>          // :1206, exact root only
pub async fn run_attach(host, window, id: RunId, on_output) -> IdeResult<RunAttach> // { info, config, buffered }
// ide-run/src/lib.rs:286
pub struct RunInfo { id: RunId, config_id: String, name: String, pid: Option<u32>, running: bool, pty: bool }
// ops/build.rs:2152
pub async fn build_run(host, window, kind: BuildKind, file: Option<PathBuf>, cmake: Option<String>, request, clear: Vec<PathBuf>, on_event: Channel<BuildEvent>) -> IdeResult<BuildResult>
// ide-build/src/compile/up_to_date.rs:63 — Maven only, single project
pub fn menu_up_to_date(cache, root, model, file, cancel) -> bool;  pub fn record_menu_build(cache, root, model, file, cancel)
// checkout_ports.rs
pub(crate) fn slot(&self, root: &Path) -> u16;   pub(crate) fn apply(config: &mut RunConfig, root: &Path, slot: u16)
// mcp/run/exec.rs
pub(crate) fn caller_worktree(call: &Call) -> Option<PathBuf>;  pub(crate) fn into_worktree(config: &mut RunConfig, root: &Path, worktree: &Path);  pub(crate) fn stopping(id: RunId)
// factory/gate.rs
pub async fn room(running: &Running, start: Start, wanted: impl Fn(&State) -> bool + Send + Sync, cancel: &CancellationToken) -> IdeResult<Option<Room>>
// ide-factory/src/line.rs
pub struct Start { kind: StartKind, task: Option<u32>, member: Option<String>, what: Option<String> }   // Task|Session|Check|Build|Server|Landing
// McpRunAgent { task_id, title, provider, branch };  Member { name, label, short, role, task, session: Option<String> /* AgentTask::id */, worktree, branch, … }
```

- **Who runs it:** `McpRunAgent.task_id` is `AgentTask::id`; `Member.session` is documented as the same id. Joining them gives role and task. By reading only, **unverified** live. A replaced member's old session no longer matches: store role, name and task when the run starts.
- **CSS:** `.control`, `.slot`, `.others`, `.grouped`, `.flash`, `.progress`, `.stopAll` in `RunControl.module.css`; data attributes used by tests: `data-run-control`, `data-run-chooser`, `data-run-slot`, `data-run-others`, `data-run-phase`, `data-title-item`.

### 3. Backend needs

| Datum in the design | Sent today | Who knows it |
|---|---|---|
| Place of a run | no (`config.cwd` only) | The caller: `caller_worktree(call)`, `inWorktree`'s `worktree`; `ProcessManager.project_root` stays the window's root |
| Start time | no; a reattached session gets `Date.now()` (`store.ts:456`), so "12 min" restarts from 0 | `ProcessManager` at spawn |
| Port of a run | UI only, parsed from output or declared (`webApp.ts`) | `serving.rs addresses()` per task folder (needs `lsof`, so nothing on Windows); `TaskWorkspace.running` |
| Owner: person or member, role, task | provider name + agent task id | `Member.session`, `McpCallerSession.factory` |
| Runs of other checkouts' windows | names only (`BackgroundCheckout.runs`), local desktop only | `processes.running_in(root)` per parked root |
| A run started or stopped elsewhere | only `RunExited`, and `CheckoutActivity::RunExited` for a parked checkout | no start event exists |
| Take over / hand back of **one run** | nothing | New: an owner on the run record that `stop_run`, `agent_exec_stop`, `run.mcpStart` and routed starts respect |
| "The Tester is told" | routed runs only: `agent_exec_status` answers `stoppedByUser` when the agent asks | `exec.rs:59 stopping`; for `execute_run_configuration` runs nothing tells the agent |
| Build state per place | nothing | New record per root: result, end time, who, errors |
| A member's build result | nothing | The routed run's exit code; the gate knows only that a build started (`gate.rs starts`) |
| Build percent | in `BuildEvent.progress.fraction` where the tool gives one | dropped at `build/store.ts:501` |
| "X changed after the last build" | `FsChanged` for the window's project root | See below |
| Your start waits; Start Now; Do Not Start | nothing | `gate::room` + a new "go now" on `Line`; cancel = the `request` token |
| Flows and checks of a place as startable items | in `TaskDetail` | `flow_runs.rs`, `checks.rs` |

**"Up to date", honestly.** Usable signals:

- Maven, single project: `menu_up_to_date` compares fingerprints of inputs and outputs. The only real answer today, and only for the root it is given.
- Others: last successful Build in this place, and no `FsChanged` created/modified/removed under it since. `FsChanged` leaves out ignored folders (`target`, `node_modules`), which is right. It covers only the window's root; `<project>.worktrees/*` lies beside it and is **not watched** (I found no watch for it; `project.rs:1083-1123` only notices worktrees being added or removed).
- For a worktree: compare the newest modification time or `git status` + HEAD with the build's end when the menu opens or the place changes, off the UI thread.
- After an IDE restart the state is unknown unless stored. Then say "Not built. Nobody has built it here yet" only if there is no record; it would be false for a build made in a terminal.
- `dotnet format`, publish, EF, T4, clean, restore and Recompile File use the same store and must not count as "built".

**The gate.** `Room` is given back when dropped, so for a server it must live as long as the process. It exists only for a running factory (`Running`); without one, `run_start` must stay exactly as it is. A person's start would join **behind** every agent's (first come, first served). An unattended place is dropped after 3 minutes.

### 4. Files touched

| File | Lines | What lands there | Contested |
|---|---|---|---|
| `src/features/run/RunWidget.tsx` | 350 | Build out of the group, marks, waits, tooltips with place, no jump | **yes** |
| `src/features/run/ConfigChooser.tsx` | 731 | Running/waiting group, "Start in", "Only in", search text | **yes** |
| `src/features/run/ProcessRow.tsx` | 219 | Ref column, face, Take Over, Go to, order | yes |
| `src/features/run/processes.ts` | 171 | Place and member on `RunProcess`; Build leaves the list | yes |
| `src/features/run/top.ts` | 140 | Not following agents' starts; shown = configuration **and** place | yes |
| `src/features/run/store.ts` | 2774 | Place on a session, instance identity by place, waiting status, selection per place | **yes** |
| `src/features/run/index.ts` | 1849 | Actions act on the place; `run.mcpStart` | yes |
| `src/features/run/{RunningItem,RunMark}.tsx`, `RunControl.module.css` | 38, 29, 278 | Count text, marks, widths, ≤860px | |
| `src/features/run/RunView.tsx` | 992 | Header line, Take Over / Hand Back | |
| `src/features/run/beforeLaunch.ts` | 247 | One build switch, before-launch in a worktree | |
| `src/workbench/flutterDevices.ts` | 250 | `sameRunInstance` by place | |
| `src/features/build/BuildTitleItem.tsx`, `Build.module.css` | 54, 200 | Own group, arrow, marks, bar, menu | |
| `src/features/build/store.ts` | 726 | State per place, end time, owner, fraction | **yes** |
| `src/features/build/{BuildView.tsx,index.ts,followedBuild.ts}` | 448, 315, 68 | Sentence, Build Again, title item registration | |
| `src/workbench/TitleBar.tsx`, `TitleBar.module.css` | 539, 370 | Checkout group, order, narrow rules | yes |
| `src/workbench/mainToolbar.ts` | 227 | `build.project` as an entry again; new place entry in saved layouts | |
| `src/workbench/contributions/` new file + `contributions.ts` | 27 | Service "where the tab works": `{root, ref, title, branch, task}` and the list of places | |
| `src/workbench/contributions/registry.ts` | 255 | Only if `group` is no longer used | |
| `src/workbench/backgroundWork.ts` | 34 | Runs with port, time, owner | |
| `src/features/factory/place/context.ts` | 194 | Publishes the place; PR and console tabs | |
| `src/features/factory/board/{browserRun,browserModel,waits}.ts` | 89, 204, 155 | `inWorktree` moves to shared code; one `ref` helper (private `refOf` in `waits.ts:27` gives `#50` / `PR 8790`, no ticket key) | |
| `src/features/factory/shared/RoleFace.tsx` | 78 | Move to `src/ui` or hand over through the service | |
| `src/features/factory/manage/{LimitsPopup.tsx,limits.ts}` | 613, 414 | Your start in the text, Start Now | |
| `src/features/vcs/{BranchWidget.tsx,activeRepository.ts}` | 1425, 73 | Branch of the tab's worktree | |
| `src/ui/icons.tsx` | 1734 | hourglass, tick and cross at 10px | |
| `crates/ide-run/src/{lib,process}.rs` | 506, 2455 | `RunInfo`: root, started, owner | yes |
| `crates/ide-host/src/ops/run.rs` | 1835 | Place argument, slot by place, gate | **yes** |
| `crates/ide-host/src/ops/build.rs` | 3916 | Place argument, record of the last build | yes |
| `crates/ide-host/src/checkout_ports.rs` | 208 | .NET and Vite rules, slot by run folder | |
| `crates/ide-host/src/mcp/run/{configs,exec,build}.rs` | 1168, 621, 225 | Owner, place, a taken-over run is not the agent's; `build_project` in the caller's worktree | yes |
| `crates/ide-host/src/factory/{gate,serving}.rs` | 342, 98 | Person's start, Start Now | |
| `crates/ide-factory/src/line.rs` | 389 | Go past the line | |
| `crates/ide-core/src/event.rs`, `src/bindings.ts` | 1172, generated | Run started / changed event | |
| `src/platform/locales/text/{en,zh}.json` | 13534, 20201 | About 50 new texts, both files | yes |
| `docs/{en,zh}/guide/run.mdx`, `build-tools.mdx`, `software-factory/*.mdx` | 230, … | The widget is described at `run.mdx:12` | |

### 5. Tests that will break

| Where | Asserts today |
|---|---|
| `RunWidget.test.tsx:123` | `+1`, name "Also running: <name>" (:133) |
| `RunWidget.test.tsx:138` | Exactly 3 buttons besides chooser and slot in group "Run"; "Paused" slot; Resume |
| `RunWidget.test.tsx:173` | "… · Started by Claude Code · Check the cache" and a pulsing dot |
| `RunWidget.test.tsx:222` | A build is one of the processes: "Also running: Build", "Stop 'Build'" |
| `RunWidget.test.tsx:243` | "Running · 2", "Stop All" stops all |
| `RunWidget.test.tsx:335` | The Stop shortcut lists every process |
| `RunWidget.test.tsx:561` | Row order, texts and the exact row menu |
| `RunWidget.test.tsx:610, 638, 656` | "Open localhost:3001 in a new tab", "… server, running in … Click to switch run configuration" |
| `RunWidget.test.tsx:676, 692, 711, 728` | What starts comes to the top, flashes, and gives the selection back |
| `chooserRunning.test.tsx:57, 70, 88` | Order; Rerun and Stop on the row; Enter puts a process on top (`topId`, :96) |
| `chooserPinned.test.tsx:167, 280, 283` | Label "Search configurations"; the other tests there guard Pinned, Recent and All |
| `build.test.tsx:554, 593, 617` | Hammer: CMake target, module of the selection, "Build Project" |
| `mainToolbar.test.ts:20-86` | Default order and saved layouts with `build.project`, `run.widget` |
| `TitleBar.test.tsx:59` | Every widget is listed in Customize Main Toolbar |
| `textCatalog.test.ts` | Each new or changed text in en and zh, no stale ones |
| `e2e/runControl.spec.ts:85-109` | Last three buttons never move in 5 states × 2 names |
| `e2e/runControl.spec.ts:119-120` | Width 288 ± 8. The token says 300: check that it passes before changing anything |
| `e2e/runControl.spec.ts:133, 134, 140-144` | A start elsewhere takes over the control; exact "Also running: …" |
| `e2e/runControl.spec.ts:150-163` | "Running · 3", "Open localhost:57293", dialog's right edge = the group's |
| `e2e/runConfigChooser.spec.ts:49-55, 65-75` | Width 340–500, search label, footer hint text, focus in the search |
| `e2e/mainToolbarLayout.spec.ts:86-155` | Labels shrink before a short branch at 868px; no overlap at 400px |
| `e2e/toolbarHover.spec.ts:16-34` | Buttons "Run", "Run Current File", "Debug Current File", "IDE and Project Settings" |
| `e2e/compactMode.spec.ts:5-17` | First button of `[data-run-control]` is 24px, 20px in compact |

Must stay green: `agentRuns.test.ts`, `webApp.test.ts`, `runTabReuse.test.ts`, `stopStatus.test.ts`, `autoRerun.test.ts`, `beforeLaunch*.test.ts`, `serviceSessions.test.ts`, `targets.test.ts`, `remote.test.tsx`, `flutterDevicesRun.test.ts`, `toolbarLabelWidth.test.tsx`, `place/{context,held,place}.test.ts`, `e2e/run.spec.ts`, `e2e/debug.spec.ts`, `e2e/factory-browser.spec.ts`; Rust tests in `checkout_ports.rs`, `gate.rs`, `line.rs`, `exec.rs`, `configs.rs`, `up_to_date.rs`. `mobilePickers.spec.ts` uses "Checkout" for a branch action, not the group.

### 6. What must not regress (every project uses this)

1. **No factory:** no place button, no faces, no waiting, no "Only in"; the same widget as now. The factory store is empty or `null`.
2. Nothing to build (npm, Python, shell): no Build group. .NET today: no hammer either.
3. States the design never draws: Paused + Resume + "Show Execution Point", "Exit N" / "Failed" → log, second Stop = Kill process, starting and stopping, debug-only (Remote JVM), `cmakeDebugUnavailable`.
4. "Current File", "Select Configuration", temporary configurations and "Save '…' Configuration".
5. `allowParallel`: Run starts another instance; the row offers both.
6. Compound: one Run/Stop for all children, starting debuggers included.
7. A debugger attached to a run counts once; `RunSession`s without a configuration still have a row.
8. Test runs: "14 / 61 · n failed", Rerun Failed Tests, watch mode, Rerun Automatically, executors (Coverage, Profile).
9. Pinned, Recent, All Configurations, groups, filters, 1–9, Shift, F4, Delete.
10. CMake profile, Android variant, Flutter device, iOS simulator and device choosers before the group; Flutter's instance per device in `sameRunInstance`.
11. Run targets (SSH, WSL, container, plugin) with their label; a worktree path means nothing there.
12. Remote windows: `run_list` instead of `run_running`; no background work; the worktrees are on the host.
13. Web and phone: chooser variant, no own windows per checkout.
14. Reattach after switching checkouts; runs of checkouts that have their own window.
15. .NET launch profiles, "After launch, open the URL in", Site data; .NET hot reload.
16. Commit checks stay hidden; plugin runs, Docker Compose, Tomcat.
17. Multi-project workspaces: `build_run` builds every member project.
18. Customize Main Toolbar: saved `left/center/right/hidden` with `run.widget`, `build.project`. `build.project` is no toolbar entry today (it has a `group`), so an old layout may name it as hidden or in another place.
19. Light edit, compact mode, high contrast, ≤560 and ≤480px.

### 7. Cannot be built as designed

1. **"5000 + n / 5173 + n" for a .NET API and Vite** (F6, F7). Show the port the run really has.
2. **The same configuration in three places at once** (F4, F5), until a run's identity includes its place.
3. **A percent for every build.** Only the IDE's Java build and Maven with several modules give one.
4. **"Built by the Builder at 14:49", "2 errors" for a worktree.** No data. The least that works: record routed builds (exit code, time, member) and the person's own builds; without parsed errors say "Failed", not a number.
5. **"The Builder has these errors too."** Can't be known.
6. **"The Tester leaves it alone" / "is told".** Only after the backend refuses the agent's stop and restart, and tells it for all three start paths. `holdMember` is the wrong tool: it stops all of the member's work.
7. **Undo of a Stop** can only start the process again: new pid, lost state, perhaps another port, and the owner must be put back.
8. **JVM configurations in a worktree.** Main class and classpath are resolved by jdtls for the window's project: rewriting paths may run the project's classes, not the task's. Offer these only where they can be right.
9. **Before-launch tasks in a worktree** are dropped today for agents (`before_launch.clear()`, `exec.rs:233`, `configs.rs:942`). A person's `inWorktree` run keeps them, and `build.*` tasks then build the **window's** project. Silent wrong build.

### 8. Traps

- Moving `build.project` out of the Run group changes the group's width, which three e2e specs measure.
- Making Stop act on the shown place while ⌘F2 lists all processes gives two meanings for one key; pick one.
- Follow-the-tab changes what ⌃R does when the person only clicks another tab. The place must be readable at ≤860px too (its label stays there).
- A run in place A stays in the list when the tab moves to B; Run then says "Run", not "Rerun".
- `processes.ts` treats a build as a process: remove it from `+N` and the list but keep it stoppable with ⌘F2.
- `TaskWorkspace.running` names one address per task, not per run.
- A cleaned-up worktree ends its place: `resources.rs` refuses to remove one with a program in it, so a taken-over run keeps the worktree on disk.
- Members' and person's runs of one configuration share its console tab when finished (`reusableTab`).
- Selection is one id in `openidea.run.selected:<root>`; "a task's own item picked per place" needs a second record and must survive an old value.
- Two text styles today: "Run '<name>'" with quotes in the app, none in the design. Changing them touches many tests and translations for little.

### 9. Decisions for the owner

The designer's five, with what the code adds. `CLAUDE.md` asks for a maintainer's decision for changed default behaviour. The proposal is approved for building, but I found no recorded answer to these.

1. Run stays on your place when an agent starts something. Also when **you** start something elsewhere (gutter, test)? The design only speaks of agents; staying put there would leave Stop on another process than the one just started.
2. Your own starts wait at a limit, with Start Now. Agents' starts would be ahead of yours unless you go first.
3. Build Before Every Run as one switch. It would override per-configuration `beforeLaunch` / `buildPolicy`, which may be shared in `run.toml`.
4. Stop an agent's run without a question. Fine for routed runs; the others need the telling first.
5. The branch: already in the title bar (F10). The real questions are whether it may show the tab's worktree branch while Git actions work on the window's checkout, and whether the tinted Checkout group goes.
6. New: do Pinned, Recent and All Configurations stay in the dropdown? The design shows a flat list. I would keep them inside "Start in …".
7. New: which hammer rule for .NET, Cargo, Go and TypeScript, which `build_run` can build but which show no hammer today?


---

# Appendix D. Setup


Read from the working tree on branch `dogfood` (uncommitted changes included). Nothing was built, run or edited. Another agent is changing that tree, so line numbers can move by a few lines.
Pictures: `shots2/all/all-Setup*.png`. Canvas: `design/work-board/canvas-source/src/setup.mjs`, `design/work-board/canvas-source/logic/setup.js`.
Paths are relative to the repository. `F/` = `src/features/factory/`, `C/` = `crates/`, `H/` = `crates/ide-host/src/factory/`.

**In one line:** the backend already reads, saves, stops, resumes and re-applies corrections; almost every screen is new, and seven backend parts do not exist (found cards with a column and branch, an "own work" card that is not a Jira ticket, trying main, a Lead before the start, Git for an existing project, agent install inside setup, a true undo).

**What the design replaces:** the separate tab `factory.setup` ("Factory setup") with three steps `read` > `check` > `review` (`F/setup/SetupTab.tsx`, `Reading.tsx`, `Findings.tsx`, `Review.tsx`). The design has no steps and no own tab: everything stands on the Work tab.

---

### A. Artboards

#### 1. SetupFind (Search Everywhere)

| Element | State | Where, and the difference |
|---|---|---|
| No Work tab in a project without a factory | done | `F/board/tabs.ts` `keepTabs()`; asserted by `tabs.test.ts:55` |
| No status-bar team item before it is begun | done | `F/board/Status.tsx` `FactoryActivity`; `F/setup/SetupStatus.tsx:14` returns null without a setup |
| Action "Make orders a Factory" | partial | `F/setup/activate.ts:65-79` id `factory.setup.enable`. Title is "Enable Software Factory…"; must carry the project's name. Use `retitleAction(id, title)` (`src/platform/actions.ts:151`) with `tx\`Make ${name} a Factory\`` on every project change and locale change |
| Its icon `board-columns` | partial | now `hot-reload` |
| Its note "A team of agents works on this project" beside the title | missing | `SearchEverywhere.tsx` case "action" (~1027) draws title, shortcut, category only. `description` shows only in the footer (`describe()` ~912). A note in the row changes every action's row: either add it for all or accept the footer |
| Right side "Software Factory" | done | category is drawn right |
| Query "factory" lists "New Factory Project…" | done | `activate.ts:55-64`; icon is `hot-reload`, design has plus |
| Order: "Make … a Factory" above "New Factory Project…" | unverified | `matchActions` (`everywhere/model.ts:399`) scores by title match; the design's order must be asserted in a test |
| Settings hit "Software Factory", right "Settings" | done | `settingsPages.tsx:91-98` id `factory` is searchable; `matchSettings` `model.ts:453` |
| Files hit `OrderFactory.cs` | done | existing |
| "Nothing found" | done (own wording of Search Everywhere) | keep the IDE's |
| Enter: Work tab opens on the start page, focus on the begin button | missing | the action now opens the `factory.setup` tab **and starts reading at once** (`activate.ts:75-79`). Must open `BOARD`, start nothing, and focus the button |
| Popup measures (640 wide, tabs 36, input 40, rows 28) | trap | the canvas draws a mock. The app's Search Everywhere is 44 px header, 600 px max height, filters, preview, footer. Do **not** restyle it |

#### 2. SetupSettings

| Element | State | Where, and the difference |
|---|---|---|
| Page "Software Factory" in Settings | done | `F/manage/settingsPages.tsx:91` |
| Row: folder icon, project name (600), "Not a factory", primary "Make It a Factory" (h28, px16) | missing | `page()` (`settingsPages.tsx:24-50`) shows `EmptyState` "This project has no factory" / "Open a project with a factory to change its settings." for `null` on all five pages |
| Text "A team of agents reads the project and shows you a plan on the Work tab. Nothing changes before you start." | missing | same place |
| Text "Also in Search Everywhere: press Shift twice and type factory." at the bottom | missing | same place; take the shortcut from the keymap, not a literal |
| Button closes Settings and opens Work on the start page | missing | close helper of the settings dialog: `useSettingsDialog` (`src/features/settings`); features may not import each other, so go through an action |
| The four other pages (Delegation, Limits, Sources, Skills) without a factory | not designed | keep `EmptyState`; its body should point to the first page |
| A factory that was turned off (kept record) | not designed | the page must not offer "Make It a Factory" then: `activate` refuses while a record is kept (`C/ide-factory/src/factory.rs` `activate_at`). Offer Turn On |
| Page list hidden at 620 px and less | trap | belongs to the Settings dialog, not to this area |

#### 3. SetupStart

| Element | State | Where, and the difference |
|---|---|---|
| Work tab without a factory, showing the start page | missing | `BoardEditor` (`F/board/Board.tsx:65-90`) `null` branch says "This project has no software factory." + "Set Up a Software Factory…". The page goes there |
| Tab stays open while there is no factory | missing | `closeAll()` / `keepTabs()` (`tabs.ts:51-78`) close it. A restored tab is also closed |
| Column 440 px, spacer `0 1 200px`, h1 13/600 "Make orders a factory" | missing | |
| Text "A team of agents reads the project and shows you a plan. Reading changes nothing, and nobody starts before you say so." | missing | now `SetupTab.tsx` has "Enable Factory" / "Read This Project" |
| Primary "Make It a Factory ⌘↵" (h28, px16) and ghost "Not Now" | missing | Mod+Enter exists only on the review step (`SetupTab.tsx`) |
| "Not Now" closes the tab and goes back to the file | missing | `factory.setup.later` is another thing: it closes the setup tab and notifies "The review is saved" |
| List "C# and TypeScript, 5 branches with open work" | missing | needs a fast look before reading (stack: `discovery/files.rs` `facts()`; branches: none). New command |
| List "Jira and Azure DevOps, signed in" | missing | only known today when a source is read (`SourceState::NotSignedIn`) |
| List "Claude Code, signed in" | missing | `AgentProvider.installed` exists; **signed in is not knowable** without starting the agent (section E) |
| No Lead panel | trap | `openFor` (`tabs.ts:48`) shows the Agents window when the window is 1100 px or wider; do not reuse it for the start page |

#### 4. SetupReading

| Element | State | Where, and the difference |
|---|---|---|
| Header 40 px: blue dot, "Reading orders", status line, "Stop" | missing | `Reading.tsx:173` has a page titled "Enable Factory" with a list of sources |
| Status texts per step ("Branches and worktrees", "Jira tickets, 14 of 31", "Finished work, 412 commits", …) | partial | `readingLine()` `Reading.tsx:38-44`: "Reading the history · {title}, {place}". Data is there: `Source.title/read/total` |
| "Building a copy of main", "Running the tests in the copy" | missing | nothing builds or tests during setup |
| Stop, tooltip "What was read is kept" | partial | `cancelReading()` `store.ts:121`; host keeps it (`discovery.rs`, test `stopping_keeps_what_was_read`). UI text differs: "You can cancel at any time. What was read is kept, and Enable Factory continues from there." |
| 2 px progress bar, `role=progressbar` | missing | derive from sources done and `read/total` |
| Facts grid, 3 groups of 3 rows (26 px, name 82 px, meta 12 px) | missing | nothing like it. Data per fact in section C |
| Shimmer while a fact is not known | missing | |
| `aria-label` "Build: dotnet build, not tried yet" | missing | |
| Arrow keys between facts; Down from the last row goes to the first card | missing | card keys: `MOVES` in `Board.tsx` |
| Cards arrive while it is read | partial | the host saves and tells after each source (`open.end` > `told()`), so `setup.found` **does grow**. The UI shows only the last 6 as "Found so far" (`Reading.tsx:193`) |
| Cards in their true columns | missing | `FoundTask` has no column |
| Ghosts: fill to 2 in each column, none in Testing | partial | `Lane` has `ghosts`; `GHOSTS` (`Board.tsx:92`) has Testing 2, Review 1. Ghost height 112 px is the same |
| No "+" in the column head, no Hand to Team while reading | missing | follows from own props: omit `headerAction`, `onHand` |
| Done strip without a count until commits are read, then 21 > 38 | partial | `DoneRail counted` exists (`Lane.tsx:189`); it takes `TaskCard[]` only for its length |
| Lead window: "Lead", "only reads until you start", text and typing line | missing | `LeadPanel`, `LeadTitle`, `factorySource.home/rows/owns` all return nothing without a factory (`place/source.tsx:130-147`) |
| Composer placeholder "Ask about the plan, or change it" | missing | `WorkTalk` needs a `FactorySnapshot` |
| Status bar "Reading orders" | partial | `SetupStatus.tsx`: other text, icon `hot-reload` |
| Stopped: "Stopped", "What was read is kept.", primary "Go On", "…" | partial | store has `stopped`; `goes_on` continues Waiting/Failed sources. `stopped` lives in memory only: after a restart it reads as not started |
| Pause button of the Lead: stops while reading, else toast "Nobody works yet, so there is nothing to pause." | missing | `LeadHeader` (`Lead.tsx:41`) returns null |

#### 5. SetupReady and SetupReadyLight

| Element | State | Where, and the difference |
|---|---|---|
| "Ready to start", "Nothing is changed yet. Starting adds one folder, .openidea/factory." | missing | `Review.tsx`. True today: `preview()` lists only files under `AGREEMENT` |
| Primary "Start on 3 Tasks ⌘↵", singular form | partial | `start()` `Review.tsx:362` + `acceptSetup()`; other text |
| "Hand a card to the team to start." when no team card | missing | `blockers()` `store.ts:155` has other rules (corrections, goal) |
| "…": Read Again | partial | `startSetup` again re-reads only commits, worktrees, docs, checks and notes, and only when older than 60 s (`discovery.rs:220`). Finished sessions, GitHub, Jira and Azure DevOps are **not** read again |
| "…": Show the Files It Adds… | done, move it | `FilesDialog` `Review.tsx:375` ("Files the factory will write"), not exported |
| "…": Forget What Was Found | missing | no command deletes `setup.json` |
| Team cards solid and first, tags First / Second / Third | missing | `CardTag` knows Next, Following and the size |
| Check ring "0/3", tip "3 checks are drafted" | partial | `CheckRing` in `Card.tsx`. The number exists (`FoundTask.checks`) but checks come only from ticket boxes; the design wants the Lead's drafted ones |
| One-line reason on each team card | missing | needs the understanding agent; `Understood` has names and merges, no reason and no order |
| Own and foreign cards dashed | partial | `.mirror` style (`card.module.css:30`) fits; shown for `mirror` or `review` only |
| Refs: branch name, "Conversation", "PR 8790" | partial | `Refs` (`Card.tsx:216`): Jira key and `PR n` done; branch name and conversation missing |
| Lines "Your branch, 6 commits, the last one 9 days ago", "You and Claude on Friday, 3 files not committed", "Your pull request, 2 comments to answer" | missing | data partly in `Evidence` (section C), never on `FoundTask` |
| Jira status line, tag "Following", "Noor Bakr asks for your review" + Review | done for a running board | `Ticket`, `CardTag`, `review` card; setup's evidence has no assignee and no review requests |
| "Hand to Team" on own cards; toast "<title> is in the plan. Your branch stays as it is." + Undo | partial | button exists for `mirror.kind==="assigned"`; `factory.ticket.handOver` needs a running factory |
| Card menu: Show Where It Came From ↵, Hand to Team / Leave It Alone, Do First, Same as Another Card…, Take Off the Board | partial | `F/board/menu.ts` has other entries. Setup's edits cover: Accept (off the board), Propose/Merge (same as), Attach. No order edit, no "whose" edit |
| Toast "<title> is off the board. Nothing else changed." + Undo | missing | `SetupEdit::Accept{accepted:false}` carries it |
| Lead's summary and "I would start with …" with links to cards | missing | `understand` gives what/users/now/risks as fields, never as a talk |
| Changing the plan by writing to the Lead | missing | needs a Lead before the start |
| "Finished work" menu (3 entries), "Limits" menu (3 presets, Set Each Limit…) | missing as menus | the values exist: `SetDelegation`, `SetLimits`; editing opens `factory.manage.edit` (`Review.tsx`) |
| Status bar "Plan ready, not started" | partial | "Factory not started · review saved" |
| Light theme | n/a | all colours are tokens; nothing special |

#### 6. SetupCard and the fact popovers

| Element | State | Where, and the difference |
|---|---|---|
| Popover 392 px, radius 10, title 600, right of the card +4 px, clamped | missing | build on `src/ui/Popup.tsx` (anchor, focus, Esc). Check its radius and border tokens instead of literals |
| Rows of evidence with icon, meta and × "Not part of this" | missing | closest: evidence side of `Findings.tsx` (sources, commits, files). Reuse its row texts |
| × removes a source from a card | partial | `Propose{kind:Split}` (`Findings.tsx` "split into pieces") moves it to another card; there is no "not part of this" that lets the Lead sort it |
| Buttons Hand to Team / Leave It Alone / Review, Take Off the Board | missing | |
| Build / Tests popover: command input, "Try It", result rows | missing | `checks::suite`, `checks::run`, `counts` are there (section C) |
| Run popover: configurations, "Edit Configurations…" | missing | `commands.runConfigs()`; action `run.editConfigs` (`src/features/run/index.ts:807`) |
| Only you: paths with ×, input, Add | partial | `Delegation.protected` and `always_ask`; editor in `F/manage/EditDialog.tsx`, `Delegation.tsx` |
| Follows: CLAUDE.md with line count, docs, skills, Add a File… | missing | documents are read as plain docs; `.agents`/`.claude` are excluded; no line count |
| Tickets: counts, Read Again, Add a Folder or File…, connect a tracker | partial | sources list in `Reading.tsx`, `AddSource`, `refreshSources` (running only) |
| Left alone: folders with uncommitted files, old branches | partial | `Setup.untouched: CleanupLine[]` (`Review.tsx` shows it). "3 branches older than 60 days" missing |
| Focus stays inside; Esc closes and goes back to the card or fact | done by `Popup` | verify return to the exact card button |

#### 7. SetupStarted

| Element | State | Where, and the difference |
|---|---|---|
| The same tab goes on as the running board | partial | now: setup tab closes, `factory.board.open` + `factory.lead.open` (`factory.setup.started`) |
| Strip 34 px "Started just now. Your files and branches are as they were." | partial | `Notes.tsx:48-63`: "{n} files were added in .openidea/factory/. Nothing else in the project changed.", until dismissed or restarted |
| "What Was Found ⌄" opens the facts again | missing | `setup.json` stays on disk, but `Open::setup()` (`H/discovery.rs:87`) hides an accepted review, so `factory_setup` returns `None` after the start |
| "Undo the Start…", Dismiss | missing | |
| Strip stays for the first day / until the first task is finished | missing | needs a kept flag; `started` is in memory only |
| Tag "Next" on the second card, "The Lead is writing its checks" | done | `CardTag`, `line` |
| Testing empty: "Work comes here when a Builder hands it over." | missing | no empty text for Testing (`Board.tsx:420-440`) |
| Lead: "You started the team.", placeholder "Message the Lead" | partial | `activated()` posts "Taken over from the project's history: …" on each task |
| Status "1 task" | done | `FactoryActivity` |
| View "Factory" in the bar | other area | the app says "Health" (`workViews.ts`) |

#### 8. SetupUndoLight

| Element | State | Where, and the difference |
|---|---|---|
| Dialog 440 px, "Undo the start?", rows Removed / Stays, Cancel has the focus | missing | `Dialog` primitive; `TurnOff.tsx` is the model for the code |
| Removes the folder, the team's copies and what it wrote | missing | see C.7 |
| Back at the plan, toast "The factory is gone. orders is as it was." | missing | needs `accepted_ms = None` on the kept review |

#### 9. SetupNoGit

| Element | State | Where, and the difference |
|---|---|---|
| Title bar "No Git Repository" | done | existing branch widget |
| "Create a Repository and Continue ⌘↵" | missing | reading already works without Git and says "The project is not in Git yet" (`discovery.rs`). Nothing creates one for an existing project |
| "Not in Git", "The first commit takes 214 files, without bin, obj and .env." | missing | count + ignore list: no generator of a `.gitignore` anywhere in `C/ide-vcs` |
| "Choose Files…" | reuse | `ConfirmDialog` in `src/features/github/share/shareProject.tsx:100-205` lists files with checkboxes and a message. It belongs to another feature: move it to a shared place or offer it as an action |
| Later: "The repository is made. Starting adds one folder, .openidea/factory." | missing | |

#### 10. SetupRemote

| Element | State | Where, and the difference |
|---|---|---|
| Crumbs "shop-server › orders" | partial | `FactoryCrumbs` (`Status.tsx`) shows the project only and needs a factory |
| "Install Claude Code and Continue" | missing here | the command exists: `agentCliInstall(provider, approvedCommand, request)`; runs on the project's host, so it works over SSH |
| "Another Agent…" | missing here | `AgentList.tsx` in the agents feature |
| "On shop-server over SSH", "The team lives there and goes on while this computer sleeps." | partial | texts in `HostChoice.tsx`; `HostChoice` itself is not in the design any more |

#### 11. SetupTool

| Element | State | Where, and the difference |
|---|---|---|
| Build: amber ".NET 9 is missing"; Tests "can't run yet" | missing | `ide_sdk::dotnet::status(root)` gives sdks, `--version` fit and `global.json`. Only .NET has this; other tools are seen as exit 126/127 (`checks::could_not_run`) |
| Popover with the command that installs it, Install / Not Now | reuse | `InstallDialog` and `commandIn` (`MissingRunner.tsx:106-125`), run by `terminal.runLines`. No code knows `dotnet-install --channel 9.0` |
| Start stays possible | done | nothing blocks on checks |

#### 12. SetupFailing

| Element | State | Where, and the difference |
|---|---|---|
| Tests: amber "2 of 311 fail" | missing | `checks::counts()` gives passed and total |
| Rows with test name and reason | missing | no parser names the failing tests, only counts. Coverage/flow parsers do not help |
| First card "Repair 2 failing tests" | missing | a found card without evidence of its own; needs a new origin |
| "no task is blamed for them" | done | `landing.rs` `known_suite` / `worse` compare with main before (section C) |
| "Try Again" / "Leave Them" | missing | |

#### 13. SetupNothing

| Element | State | Where, and the difference |
|---|---|---|
| "One question left", no Start until it is answered | missing | `plan_of` fills the goal from the first open card; an empty goal blocks (`blockers`) |
| Amber question card "What should come first?" with two answers | partial | `SetupQuestion{question, options, answer, note}` exists, shown in `Review.tsx` as a choice, always with an answer |
| Free text "Say what should come first" makes card #1 | missing | no edit adds a card (`SetupEdit` has none) |

#### 14. SetupNarrow

| Element | State | Where, and the difference |
|---|---|---|
| Ghost button "Ask the Lead" when the Lead window is closed | missing | `toolWindowService().show(AGENTS_WINDOW, true)` |
| Grid folds to fewer columns | missing | CSS of the new grid, `auto-fit` |
| Board scrolls sideways, Done strip sticks | done | `board.module.css` `.lanes`, `.rail`. Column min is 180 px in the app, 240 px in the canvas: keep the app's |

---

### B. Seams (current, copied)

#### TypeScript
```ts
// F/setup/store.ts
export type SetupStep = "read" | "check" | "review";
interface SetupState { setup: Setup|null|undefined; step: SetupStep; shown: string|null; busy: boolean;
  error: string|null; moved: boolean; stopped: boolean; before: Pick<Setup,"limits"|"team"|"delegation">|null }
loadSetup(): Promise<Setup|null>; startSetup(start: SetupStart): Promise<Setup|null>;
editSetup(edit: SetupEdit): Promise<boolean>; cancelReading(): Promise<void>; acceptSetup(): Promise<boolean>;
blockers(setup: Setup): string[]; planned(setup): FoundTask[]; delivered(setup): FoundTask[]; startSetupStore(): () => void
// F/client.ts
setupStart(start: SetupStart): Promise<Setup>; setup(): Promise<Setup|null>; setupEdit(revision: number, edit: SetupEdit): Promise<Setup>;
setupCancel(): Promise<void>; activate(revision: number): Promise<void>; hosts(): Promise<FactoryHost[]>;
turnOff(): Promise<void>; kept(): Promise<boolean>; turnOn(fresh: boolean): Promise<void>
// F/board/tabs.ts
export const BOARD = "factory.board"; openTab(kind: string, focus = true); openFor(hasOpened: Set<string>, project: string);
closeAll(): Promise<void>; keepTabs(): () => void
// F/board/Lane.tsx  (usable without a factory, as Coming() in Board.tsx does)
export interface LaneProps { project; lane: LaneModel; title; count: number|null; note?; empty?; ghosts?; now; selected: number|null;
  tabbable: number|null; stale; unsized; still; holders: ReadonlyMap<number,Holder|null>; asks; stuck; arrived; headerAction?; footer?;
  onOpen; onSelect; onMenu; onGrab?; onHand?; onDrop? }
export function DoneRail({ cards, title, counted, onOpen, onBack })
// src/platform/actions.ts:151
export function retitleAction(id: string, title: string | undefined)
// agents, install on the project's host
agentCliInstall(provider: string, approvedCommand: string, request: RequestId): AgentCliInstallResult   // Installed | NodeRequired | Error{code}
agentLoginSpawn(id: string, cols: number, rows: number, onEvent: Channel<AgentLoginEvent>): TerminalInfo
```

#### Rust
```rust
// C/ide-factory/src/model.rs
struct SetupStart { idea: Option<String>, kind: Option<String>, sources: Option<Vec<String>>, host: Option<String> } // host is never read
enum SetupEdit { Correct{correction,apply:Option<bool>}, Answer{question,option:u32}, Accept{task,accepted}, EditTask{task,title,size,priority},
  SetLimits{limits}, SetTeam{team}, SetDelegation{delegation}, SetPlan{plan}, SetKind{kind}, Skip{source}, Unsure{correction},
  Propose{kind,tasks,note}, AddSource{path} }
struct Setup { id, revision, idea, reading, sources: Vec<Source>, found: Vec<FoundTask>, corrections: Vec<Correction>, questions: Vec<SetupQuestion>,
  kind, host, plan: Plan, delegation: Delegation, team: Vec<RoleSetup>, limits: Limits, files: Vec<SetupFile>, skills: Vec<Skill>,
  untouched: Vec<CleanupLine>, external: ExternalMode, error: Option<String> }
struct FoundTask { id: String, title, size, priority, state: FoundState /*ToDo|Started|Delivered|Verified*/, origin: String, who: String,
  sources: Vec<ExternalRef>, commits: Vec<String>, checks: Vec<String>, partial: bool, accepted: bool }
struct Source { id, title, detail, state: SourceState /*Waiting|Reading|Done|Skipped|NotSignedIn|Failed*/, read: u32, total: Option<u32>, last_ms, changes }
struct Delegation { goal, may_change, by_request, protected, always_ask, auto_land: bool, branch, lead_may_add_tasks, lead_may_add_specialists, landing: LandingMode }
enum LandingMode { Merge /*default*/, PullRequest { target: Option<String> } }
struct Limits { spend_usd, cpu_cores, memory_gb, disk_gb, builders: u32, testers: u32, review_ms }
struct Mirror { kind: MirrorKind /*Assigned|Following*/, key, status, category, issue_type, assignee, updated, pull_requests, comments, gone }
struct Workspace { state, path: Option<IpcPath>, branch: Option<String>, note, running }          // on TaskRecord, not on TaskCard
// C/ide-factory/src/setup.rs
struct Review { setup, evidence, edits, understood, machine, accepted_ms: Option<f64> }            // <data>/setup.json, whole file, 0600
Review::{new, load, save, conclude(&Rules), edit(revision, edit, &Rules), acceptable(revision), source(id)}
// H/discovery.rs
Discovery::{start(host, window, &paths, SetupStart), edit(&paths, revision, edit), cancel(&paths), current(&paths), accept(host, window, &paths, revision)}
// C/ide-factory
engine::begin(title, &Setup, now) -> State;  start::taken_over(id, &FoundTask, now) -> TaskRecord;  engine::activated(c, &Setup)
engine::mirror::sync(c, Vec<MirroredTicket>);  mirror::hand_to_team(c, id);  FactoryAction::{HandToTeam{task}, StartReview{pull_request}, SetAside, TakeBack, CleanUp}
// H helpers to reuse
git::detached(root, path, commit); git::drop_checkout(root, path); git::identity(root); git::commit_all(dir, message)
checks::suite(dir) -> Option<String>; checks::install(dir) -> Option<&str>; checks::run(dir, line, sandbox, limit, cancel) -> Ran
checks::counts(output) -> Option<(u32,u32)>; checks::could_not_run(&Ran); confine::check(&Places, dir)
landing: struct Suite { commit, command, passed, counts } in <data>/suites.json (private: suites, known_suite, remember_suite, worse)
mirror::read(host, root, prs, cancel)      // the running board's reader; needs only host and root
versions::set_aside(root, stamp)
```
Commands (`C/ide-host/src/ops/factory.rs`): `factory_setup_start` (trusted), `factory_setup` (always), `factory_setup_edit` (trusted), `factory_setup_cancel` (always), `factory_activate(revision)` (trusted), `factory_hosts`, `factory_turn_off`, `factory_kept`, `factory_turn_on(fresh)`.
Event: only `IdeEvent::FactoryChanged { revision: 0, tasks: [] }`; the UI then reads the whole `Setup` again. `progress()` is in memory only.

---

### C. Backend needs

#### C.1 How reading works today
- Order, strictly one after the other: commits, worktrees, docs, checks, notes, (added), sessions, github, jira, azure, agent.
- Saved and told after every source. Corrections are kept as a list of edits and applied again after each source, so they survive reading.
- No time limit on trackers. Only the agent has one (180 s).
- Accept refuses while reading (`acceptable`). The design also starts only when it is ready: fine.

#### C.2 To correct while it is read
- `Review::at(revision)` refuses every edit whose revision is not the newest, and each finished source raises it. A person's click will often fail with `OutOfSync`, and `store.ts:86-99` then shows the newer review and drops the click.
- Needed: accept edits that name their target by id at any revision while the target exists. Keep the strict revision for `accept`.
- `editSetup` also ignores a second edit while one is on its way (`busy`): quick clicks are lost.

#### C.3 What a found card needs
Add to `FoundTask` (or a new struct): column, whose (`team | person | other`), reason line, order, branch, worktree path, uncommitted file count, commit count and last date, session id, pull request (id, author, review asked, open threads), Jira status/category/assignee.

| Data | Today |
|---|---|
| Branch, uncommitted files | `WorktreeFact { branch, dirty }`, used in `cards.rs`, dropped in `card()` |
| Last commit date, count on a branch | `CommitFact` dates; "ahead of main" is not computed |
| Session: agent, dates, title | `SessionFact` |
| Assignee | not in `TicketFact`; the running reader has it (`Mirror.assignee`) |
| Pull requests of others, review asked | `H/reviewing.rs:40-45` (running board, Azure DevOps only) |
| Comments to answer on own pull request | running board only |

Assigned tickets: setup reads Jira by the project keys that commits and conversations name (`discovery/trackers.rs`); the board reads `assignee = currentUser()` and followed ones, and only when `.openidea/workflow.toml` has `[jira]` (`H/mirror.rs`). The two show different tickets. Use the board's reader in setup too.

#### C.4 Whose a card is after the start
- **Today every accepted open card becomes the team's**: `begin()` puts each into Planned (`start.rs:25-29`). The design: only team cards; own cards stay the person's.
- Column is always Planned or Done; branch, worktree, pull request and `card.ticket` are not set. `external` is set, and for Jira it counts as owned (`mirror.rs:23`), so the same ticket does not appear twice.
- What can carry an own card:

| Kind | Mechanism | Fits? |
|---|---|---|
| Jira ticket | `Mirror` Assigned / Following | yes, as it is |
| Colleague's pull request | review card, `StartReview{pull_request}` | yes, Azure DevOps only |
| Branch only, conversation only, own pull request without a ticket | none | **no**. `Mirror.key` is a Jira key; `sync` marks each mirror whose key is not in the search as `gone`; `unchanged`, `ticket()`, `hand_to_team` ("Jira ticket …" as goal), `Refs`, `Ticket` and `files.rs` all assume Jira |

- Smallest way: new `MirrorKind`s (`Branch`, `Conversation`, `PullRequest`) and skip them in `sync`, `unchanged` and `ticket()`; or a separate field `own: Option<OwnWork>`. A separate field touches less Jira code.
- Work on an existing ticket is linked already for running boards (`engine/worked.rs`, `H/worked.rs`: conversations, branches, commits, pull requests by key). Its reading can feed C.3.

#### C.5 "Goes on from your 6 commits, in its own copy"
- A Builder's worktree starts on `review::base_ref` = the factory's branch, or `origin/main` in pull-request mode (`runner.rs:1334-1370`).
- If `workspace.branch` names an existing branch, the worktree checks out **that branch itself**, or is refused/reused when it is checked out elsewhere. That breaks "Your branch stays as it is".
- Needed: a start commit on the record, and a new branch from it. Uncommitted files (3 files of the conversation) are not in any commit: decide whether they are copied.

#### C.6 Trying main
- Copy: `git::detached(root, <worktrees>/setup-main, commit)`; remove with `drop_checkout`. `mod.rs` `trial()/try_candidate()` is the closest existing use.
- Packages: `checks::install` + `Repo::clone_dependencies` (see `landing.rs` `packages()`).
- Tests: `checks::suite` + `checks::run` in the sandbox of `confine::check`, 20 min limit.
- Result: write it with `remember_suite`; then the first landing finds main's result by commit and command and blames nobody. `start_over` already moves `suites.json` away. `Suite` is private to `landing.rs`.
- **Two detectors disagree**: setup uses `discovery/files.rs facts()` (`ProjectFacts.tests`), landing uses `checks::suite`. `facts()` knows a `.csproj` at the root (`files.rs:216`), `suite` knows a `.sln`/`.slnx` at the root. Neither looks into `src/`. Use one.
- Build command: nobody detects one. No failing-test names: only counts.
- A command corrected by the person has nowhere to live: landing always calls `suite()`. It needs a field in the agreement (`files.rs` CONFIG) that landing, the Tester's tool (`tools.rs:1218, 1285`) and setup read.
- Trust: running the project's build before Start runs its code. `factory_setup_start` requires trust already.
- Cost: time and disk before the person agreed to anything. The owner's notes recommend yes.

#### C.7 Undo the start
Turn Off keeps everything (record, files, worktrees, versions). Start Over sets the record aside under `replaced/<ms>/` and renames branches `factory/*`. Neither removes anything. A true undo has to:

| Remove | Where | Exists? |
|---|---|---|
| Stop members, close sessions | `Running::shut`; `reseat` + `archive` in `mod.rs start_over` | yes |
| Record, proof, runs, `suites.json`, `landing-*`, `sources.json`, `project.json` | `<data>/` | moving aside exists, deleting does not |
| `.openidea/factory/` | `files.rs set_by` moves aside | no removal. Only remove files the factory wrote; keep what the person changed |
| Worktrees and branches of tasks | `versions::set_aside` covers `factory/*` only | **branches named after a ticket (`fix/CRT-…`) are missed** |
| Refs of versions and candidates | `set_aside` renames | no removal |
| `.git/openidea-factory-<key>.json` | `Owner::give_up` | yes |
| Boot service | `sync_boot` | yes |
| `accepted_ms` back to `None` | `setup.json` | no |

Not undoable: a pushed branch, an opened pull request, a comment in Jira, a version merged into main. So offer it only until the first of these or the first finished task, and say which happened.
In `Merge` mode the agreement folder is committed with each version (`landing.rs with_own_files`): after one landing, Undo would have to change main.

#### C.8 Finished work
| Design | Setting | Default today |
|---|---|---|
| Pull request to main | `LandingMode::PullRequest { target: None }` | set only when origin or workflow is Azure DevOps (`discovery/files.rs by_pull_request`) |
| Merged into main | `Merge` + `auto_land: true` | every other project |
| You decide each time | `auto_land: false` (`goal.rs asks_first`) | only through the setup question "land" |

- **Pull requests are opened in Azure DevOps only**: `review.rs ado()` fails with "The project's origin is not an Azure DevOps repository: pull requests are opened there". For GitHub, GitLab, and projects without a remote the entry must be off with that reason, or be built.
- With `PullRequest`, `auto_land` still decides whether the person is asked before the pull request is opened. Say which of the two the menu sets.

#### C.9 Limits
Default depends on the machine (`default_limits`): about 24 GB and more gives 3 Builders, 2 Testers; 16 GB gives 2 and 1. $40 always. So the designed default "3 Builders, 2 Testers, $40" is not always the checked entry; a fourth, current entry is needed.

#### C.10 Agent and Git
- Install: `agent_cli_install` (npm into a folder of the IDE) works on this computer and over SSH, because it runs on the project's host. Needs Node there, else `NodeRequired`. The caller must pass the exact `cliInstallCommand` the provider reports.
- Sign in: `agent_login_spawn` runs in a terminal of the IDE; over SSH a browser sign-in needs the code flow.
- Only `claude` can do the understanding (`ask_agent`); without it that source is skipped and Start stays possible. `default_team()` names Claude models.
- Git: `ide_vcs::init` and `begin_at()` exist, for new projects only; it makes an **empty** first commit and leaves the person's files uncommitted. Worktrees made from it would be empty. For an existing project: init, ignore list, `git add` of the chosen files, commit with `git::identity`.
- "Without bin, obj and .env": `is_secret_file` (`evidence.rs`) knows secrets; build folders need a list per stack.

#### C.11 The Lead before the start
No agent holds a conversation during setup. The design needs one that only reads, answers, and proposes edits as `SetupEdit`s. Two honest steps:
1. Lines written by the program from `Understood` (what, users, order, reason) and events of reading. No composer.
2. A read-only session with tools that make `SetupEdit`s; its talk is kept in `setup.json` and handed to the factory's Lead at the start.

---

### D. Files touched

| File | Lines | What changes | Contended |
|---|---|---|---|
| `F/board/Board.tsx` | 585 | start page and plan in `BoardEditor`, Testing's empty text, ghosts | **yes**: board area |
| `F/board/Card.tsx` | 426 | refs, tags, own card, setup menu | **yes**: board, ticket areas |
| `F/board/card.module.css` | 346 | tags, own card | yes |
| `F/board/tabs.ts` | 78 | Work without a factory | **yes** |
| `F/board/activate.ts` | 332 | `when` of `factory.board.open`, context `factorySetup` | yes |
| `F/board/Status.tsx` | 156 | crumbs with the server, setup texts | yes |
| `F/board/Lead.tsx`, `F/place/source.tsx`, `place/context.ts`, `place/Conversation.tsx` | 180, 180, 194, 298 | Lead without a factory | **yes**: Lead area |
| `F/board/Notes.tsx` | 172 | the strip after the start | yes |
| `F/setup/SetupTab, Reading, Findings, Review, HostChoice` | 108, 287, 548, 485, 220 | replaced; keep `FilesDialog`, evidence rows, `limitRows` | no |
| `F/setup/activate.ts`, `store.ts`, `SetupStatus.tsx`, `tabFollows.ts` | 163, 193, 21, 57 | title, open `BOARD`, no steps, texts | no |
| `F/setup/setup.module.css` | 978 | mostly dead afterwards; `pnpm knip` does not see unused CSS | no |
| `F/manage/settingsPages.tsx` | 132 | first page without a factory | yes: settings area |
| `F/sample/setup.ts`, `sample/scenes/setup.ts` | 361, 274 | scenes for the 15 artboards | no |
| `F/client.ts`, `src/bindings.ts` | 145, generated | new commands | yes |
| `src/platform/locales/text/en.json`, `zh.json` | – | about 90 new texts, old ones out | **yes**: everyone |
| `C/ide-factory/src/model.rs` | 3191 | `FoundTask`, `Setup`, `SetupEdit`, own-work card | **yes** |
| `C/ide-factory/src/setup.rs`, `setup/cards.rs`, `setup/evidence.rs` | 1025, 938, 438 | C.2, C.3 | no |
| `C/ide-factory/src/engine/start.rs`, `engine/mirror.rs` | 198, 201 | C.4 | mirror: yes |
| `C/ide-factory/src/factory.rs`, `files.rs` | 955, 906 | undo, commands in CONFIG | yes |
| `H/discovery.rs`, `discovery/files.rs`, `discovery/trackers.rs` | 1302, 571, 345 | C.1, C.3, C.6 | no |
| `H/landing.rs`, `H/runner.rs`, `H/mod.rs` | 750, 2559, 765 | share `Suite`; start commit; undo | runner: **yes** |
| `C/ide-host/src/ops/factory.rs` | 521 | new commands + `domain!` | yes |
| `docs/{en,zh}/guide/software-factory/start.mdx` | – | names "Set Up a Software Factory…" (en:8, zh:8) | no |

The same button "Set Up a Software Factory…" stands in four more places that run `factory.setup.enable`: `Plan.tsx:37`, `Lead.tsx:127`, `design/DesignEditor.tsx:65` ("Set Up a Factory…"), `manage/ManageTab.tsx:90` ("Enable Factory"). `Inspecting.tsx:129` names it in a text.

---

### E. Tests that will break or need new expectations

| Test | What it asserts |
|---|---|
| `F/board/tabs.test.ts:55` | no tab for a project without a factory (stays true until begun) |
| `F/board/tabs.test.ts:101` | the tab is taken away when the factory is gone: conflicts with Undo, which goes back to the plan in the same tab |
| `F/setup/tabFollows.test.ts:25,34,44,55` | the `factory.setup` tab follows to another window |
| `F/setup/setup.test.tsx:60` | an edit after a conflict is not repeated |
| `F/setup/setup.test.tsx:87` | accept waits for required answers |
| `F/setup/setup.test.tsx:98-104` | `setup` is `null` after the start: "What Was Found" needs it |
| `F/setup/setup.test.tsx:107` | `started` is null when an existing file changed |
| `F/setup/setup.test.tsx:205,215,233` | steps, the keyboard answer, `limitRows` |
| `F/board/TurnedOff.test.tsx:40` | Start Over runs `factory.setup.enable`: that action will no longer start reading |
| `F/board/Lead.test.tsx:63-77` | no Lead text and no status without a factory |
| `F/board/Board.test.tsx:294,305` | ghosts while Jira is read; first-day text |
| `F/board/Status.test.tsx:19-33` | counts (only if own cards count) |
| `e2e/factory.spec.ts:9,24-26` | scenes `Welcome NewFactory Enable Rebuild Activation HostChoice QuipuLinked` open without page errors |
| `e2e/factory-board.spec.ts:123` | first day and first reading of Jira |
| `C/ide-factory/src/setup/tests.rs:194` | an older revision is refused and changes nothing |
| `C/ide-factory/src/setup/tests.rs:432` | Azure DevOps suggests landing by pull request |
| `C/ide-factory/src/factory/tests.rs:141,153,396,578,611` | what `activate` takes over and refuses |
| `C/ide-factory/src/engine/tests/on_word.rs:352` | tasks begun before the start |
| `H/discovery/tests.rs:216,230,282,297` | stopping keeps; no Git says so; first commit of a new project; the person's files stay theirs |
| `C/ide-host/tests/integration/factory.rs:255-690` | the whole life through `activate` |
| `src/platform/locales/textCatalog.test.ts` | every new text in en and zh, none left over |

No test names "Enable Software Factory…" or "Set Up a Software Factory…". There is no e2e spec for setup beyond opening the scenes.

---

### F. Cannot be built as designed

| Design | Why | Suggestion |
|---|---|---|
| "Claude Code, signed in" on the start page | sign-in shows only when the agent runs | say "Claude Code is installed"; report a failed sign-in where reading asks the agent |
| "Pull request to main" outside Azure DevOps | no other provider is implemented for the factory | entry off, with the reason |
| Names and reasons of failing tests for every stack | only counts are parsed | names for .NET and Jest/Vitest first; else "2 of 311 fail" and the log |
| ".NET 9 is missing" with a ready command, for any tool | only .NET reports its SDK, and no installer is known | show the tool's own error and the command field empty |
| Undo that leaves nothing, at any time | pushes, pull requests, Jira comments and merged versions stay | offer it until the first of them |
| "The folder … removed" when the person edited a file in it | their work would be lost | keep that file and name it |
| Drafted checks and reasons without an agent | they come only from `ask_agent` (`claude` only) | without it: checks from ticket boxes, reason = `origin` |

### G. Traps

1. **Card ids.** `Lane`, `Card`, `data-card`, drag, selection and `useFactory.selected` use numbers; found cards have string ids (`branch:…`, `doc:…`) and there is no `#n` before the start. Map them to negative numbers in the UI, or number them in the host.
2. **`Card` takes a `TaskCard`** with about 35 fields. Build one adapter `found > TaskCard` instead of a second card component; the text must be ready for a card without a number (`Refs` writes `#${card.id}`).
3. **`factory.setup.enable` starts reading at once.** The design asks first on the start page. `TurnedOff` (Start Over) relies on the present behaviour.
4. **A kept record blocks the start.** With `factoryKept`, Work shows `TurnedOff`; Find, Settings and the start page must respect it.
5. **`factoryChanged` with revision 0** is used for setup and for the factory. `store.ts:180` reloads the setup only when one is open.
6. `SetupStart.host` is sent by `HostChoice` and never read by the host.
7. **`setup.json` is written whole** after every source and edit. With large histories and more frequent progress this gets slow; keep progress in memory.
8. The accepted review is refused for every later edit (`accepted_ms`), so "What Was Found" after the start is read-only, or its edits must go to the factory's own settings.
9. SetupNarrow is titled 1000 px, but the picture is 1440 px with the Lead closed. Check 1000 px by hand.
10. "nothing is changed before you start" stops being true once a copy of main is built: a worktree appears in `git worktree list`, and in no-Git projects a repository is made. Word it: "Your files are not changed."
11. The canvas says "Merge Into main"; the setting is the branch in `Delegation.branch`, which is not always `main`.
12. `New Factory Project` (a sentence, `idea`) uses the same `Setup`, store and `Review.tsx`. Removing the review step breaks it unless it gets the new page too. It is not in these artboards.
13. The Quipu case (`external: inspect`) skips all sources and can never start. The start page needs a text for it.
14. Tab restore: `BOARD` is `restorable` and `keepAlive`; after a restart in the middle of setup the tab must come back on the plan.

### H. Open questions for the owner

1. Which agent talks before the start: written lines (C.11 step 1) or a real read-only Lead (step 2)?
2. May the project be built and tested before Start? (The notes recommend yes.)
3. Does a handed-over branch with uncommitted files take those files along?
4. GitHub projects: is landing by pull request to be built now, or is the entry off there?
5. Should `New Factory Project` move to the same page, or keep today's review?


---

# Appendix E. Notices, names, borders, board, Lead window


Paths without a root are under `src/`; `F/` = `src/features/factory/`. Canvas paths are under `wb2/`. Read from the working tree, nothing was run.
Line numbers move: another agent is integrating the tree.

---

### A. Notices in the status bar

App: `workbench/StatusNews.tsx` (394), `StatusNews.module.css` (181), `newsModel.ts` (162), `notificationStore.ts` (416), registered in `workbench/activate.ts:113` as `workbench.news` (left, priority -100). Canvas: `src/shell.mjs:176-202`, `logic/core.js:132-139, 205-223`.

#### A1. The model, field by field

| Canvas | Today | State | Exact difference |
|---|---|---|---|
| The notice takes the place of the breadcrumbs, at the LEFT of the bar | Stands beside the project's items, pushed right: `StatusBar.module.css:48-59` (`flex-grow: 1; justify-content: flex-end; min-width: 212px`) | partial | While a notice shows, hide `editor.breadcrumbs` (`editor/core/index.ts:141`), `factory.crumbs` (`F/board/activate.ts:108`), and put the notice first. When it leaves, crumbs fade in, 140 ms opacity. |
| Box h22, padding `0 2px 0 7px`, margin-left -6, radius 6, gap 6, island background, inset 1px line, words in `--fg` | h24, `max-width: min(700px, 60vw)`, tinted `--bg-feedback-*`, 3px left stripe, heading in the tone's colour (`StatusNews.module.css:3-36`) | partial | No tint, no stripe, no coloured heading. The 14px icon alone carries the tone. Tokens: `--bg-island`, the new line token (C), `--fg-strong`, `--fg-secondary`. |
| Bar h28 | `--h-statusbar` 32, compact 24, touch 36 (`tokens.css:456, 1913, 1955`) | done | Keep the token; h22 fits 24, 32 and 36. |
| Tone: `ok` check, `info`, `warn`, `bad` | `toneOf` (`StatusNews.tsx:39-45`): `error`, `warning`, `info`, `fixing`, `fixed` | partial | `ok` is missing. Canvas rule: `tone \|\| (undo ? 'ok' : 'info')`. `error`=bad, `warning`=warn. `fixing`/`fixed` stay (the canvas words describe them: "The notice shows it working, then Fixed."). |
| Head bold 600, then text in `--sec` | heading + message (`:300-303`), joined by " · " only in the tooltip | partial | Tooltip is `head: text`. Without a head the text itself is in `--fg`. Head min-width 40, text min-width 24, both ellipsis. |
| Place: mono 12 link, title "Open {place}", its own button | Chip with file icon inside the one big button (`:304-309`), label `File.cs:42` from `placeLabel` | partial | Own `<button>`, no icon, no chip. Same `openNews` for a problem. |
| Click on the words | not a button on the canvas | conflict | Today the whole text opens the Notifications window (`:289-298`). Keep it (else the full text and body cannot be reached). |
| "Undo", 18px text button in link colour | `:319-335`, with focus return | done | restyle only |
| One action as text ("Open Limits", "Answer") | Not shown inline; only in Notifications. `StatusNews.test.tsx:158` asserts that "Show" is NOT there | missing | First action without `undo`, when there is no undo. It closes the notice, then runs, as `Balloon` does (`Notifications.tsx:104-110`). |
| "Fix with Claude" as text | Icon button `agent-claude` (`:347-356`), calls `fixWithClaude` (`:151`) | partial | Text instead of icon. |
| "1 of 3", muted, tooltip "Show the next one. All of them are in Notifications" | `:336-346`, same text, tooltip "Next Notification", aria "1 of 3. Show the next" | partial | Tooltip text; link colour to muted. |
| ✕ "Dismiss" clears this one notice | ✕ "Hide until something new" hides ALL and leaves a count button (`:357-364`, `hideNews`, count at `:242-255`) | partial | `dismissBalloon(item.id)` for this one. `hideNews`, `hiddenAfter`, `isHidden` and the count button lose their user; the action `workbench.news.hide` (`newsCommand`, `:371`) needs a decision (keep as "hide all" or drop). |
| 8 s, with undo 12 s, warn and bad stay until handled | `BALLOON_TIMEOUT = { info: 10000, warning: 10000, error: null }` (`notificationStore.ts:206`) | partial | See A2. |
| Hover or focus stops the clock | `useFadeTimers` `:77-99`, also while the window is inactive | done | |
| Unroll: 220 ms `cubic-bezier(.2,0,0,1)`, opacity 0 to 1 and `clip-path: inset(0 100% 0 0 round 6px)` to `inset(0 0 0 0 round 6px)`; none under reduced motion | `arrive`: 6px slide up over `--dur` 140 ms (`StatusNews.module.css:37-42`) | partial | Replace the keyframes. Key the element by item id, else "next" does not replay it (decide: the canvas only animates on arrival). `clip-path` cuts the focus ring only during the run. |
| `role="status"`; failures | `alert` for errors, `status` otherwise (`:264`) | done | Keep `alert`. |
| Wheel steps through | `:276-283` | done | Not on the canvas; keep. |
| Narrow: "the sentence gives way, the place and the buttons keep their size, and the whole text is in the tooltip" | text gives way, place shrinks too, buttons stay; `e2e/statusNews.spec.ts` | partial | Follow the board's title, not its CSS: the canvas CSS gives the place `flex: 0 2 auto`, so it would shrink first. |

#### A2. Lifetimes: what "until handled" hits today

- `notify()` sets `sticky = n.sticky ?? BALLOON_TIMEOUT[level] === null` (`:277`), and `balloonTimeout` (`:215`) then gives **5 minutes** when the notice is logged. So even an error leaves after 5 minutes today. "Until handled" needs that rule changed too, not only `warning: null`.
- The table is IDE-wide: warnings from every feature (git, build, LSP) would stop fading. Settings › Notifications has a per-group display ("sticky", "balloon", "none"); it must keep winning.
- The 12 s for undo: `n.actions?.some((a) => a.undo) ? 12000 : 8000`, inside `balloonTimeout`, whose `Pick<>` then needs `actions`.
- `Workbench.test.tsx` uses `BALLOON_TIMEOUT` and `STICKY_BALLOON_TIMEOUT` by name (`:154-191`); `notificationStore.test.ts:56` has a literal 10_000.

#### A3. "n of m"

`newsItems()` already gives one list sorted error, warning, info, then newest; `stepKey` wraps. The canvas `others` = the same list. An undo notice is brought to the front by `frontNews` (`notificationStore.ts:303`) and shows as "2 of 3" today; the canvas shows such a notice alone. Keep today's counter.

#### A4. Every notice the factory sends

`U` = Undo today. "Tone" is what the canvas rule gives.

| Where | Level now | Actions | Text now | Tone / change |
|---|---|---|---|---|
| `F/board/menu.ts:188` putAside | info | U | "#{task} is set aside" | ok; canvas "{ref} is set aside." with a full stop |
| `F/task/doing.ts:19` setAside | info | U | same key | ok; same text |
| `F/board/menu.ts:83` | info | - | "The question changed in the meantime. Read it again." | info |
| `F/task/TicketPage.tsx:375` | info | - | same | info |
| `F/board/Dock.tsx:251`, `F/shared/NeedsBadge.tsx:162` | info | - | "This question was already settled, so your answer changed nothing." | info |
| `F/board/notify.ts:62` moved in Jira | info | U | "Moved {key} to {to}", "Moved {n} tickets to {to}", "Moved {n} tickets in Jira" + keys in the body | ok |
| `F/board/notify.ts:93` a question | info, `icon: "warning"`, sticky | Answer | `#${d.task} {question}` | name (B); shows amber icon but sorts as info. `level: "warning"` gives the canvas tone and "stays" |
| `F/board/notify.ts:122` Lead away | warning | Show | "The Lead is not answering" | warn; "Show" becomes visible inline |
| `F/board/standupView.ts:286` | info | - | "The Lead is updating {scope} from the record." | info |
| `F/board/standupView.ts:424` | info | - | "The standup is copied as text." / "...as Markdown." | info |
| `F/design/addFiles.ts:15` / `:31` | warning / error | - | "The design book takes pages (HTML) and pictures" / "The files could not be picked" | warn would now stay: make it info |
| `F/design/CanvasView.tsx:162` | info | U | "Removed {title}" | ok |
| `F/design/WorkDesign.tsx:225` `say` | info, key `factory.design.step` | - | step sentences, two with `#{id}` (`:245, 246, 323`) | info |
| `F/shared/comments.ts:47` `said` | info | U optional | what was done to a comment | ok / info |
| `F/shared/decide.ts:35` | error | - | "Your answer was not recorded" | bad |
| `F/shared/WriteBox.tsx:60` | warning | - | "No agent can improve it now" + body | warn; an "Open Agents" action would fit |
| `F/setup/activate.ts:123` / `:153` | info | - / Open the Review | "The review is saved" / "The factory review is ready" | info |
| `F/task/usageActions.ts:26` / `:47` | info | - / U | "The trace is copied in OpenTelemetry format" / "Off for #{task}: {servers}", "On again for #{task}: {servers}" | info / ok |
| `F/task/checksActions.ts:48` / `:92` | info / warning | - | "The Tester runs them again in the task’s worktree" / "The files of #{task} could not be opened here" | info / warn |
| `F/task/ticket.ts:50` / `:83` | info | U if it can go back / U | "Moved {key} to {status}", "{key} already has the status {status}" / "You no longer follow {key}." | ok |
| `F/task/TicketBox.tsx:141` | info | - | "Posted in Jira as you." | info |
| `F/task/open.ts:63` / `:145` | error / warning | - | "Can't open #{id}" / "The files of #{task} could not be opened here" | bad / warn |
| `F/place/source.tsx:82` | error | - | "Can't open #{task}" | bad |
| `F/manage/Health.tsx:501` `say` | info | U | from the caller | ok |
| `F/store.ts:126` `refused(title, e)` | error | - | all refusals; 24 callers (`store.ts:114,138`, `browserRun.ts:60`, `Notes.tsx:123`, `WriteBox.tsx:53,71,95`, `flowActions.ts:94,137,153,163,237`, `standupView.ts:422`, `updates.ts:18`, `Inspecting.tsx:25`, `ReviewBox.tsx:21`, `WhenQuitting.tsx:11`, `usageActions.ts:34`, `ActivityBox.tsx:149,263`, `ticket.ts:58,67,75`, `Conversation.tsx:205`) | bad; body = `IdeError` text, may hold `#N` (B4) |

Canvas notices with no sender today:

| Canvas text | State |
|---|---|
| "{ref}: {answer}. The Lead has it." + Undo (answer on a card) | missing. An answer cannot be taken back by a factory action I found; without one, send no Undo |
| "Memory is at its limit" / "2 starts wait until something stops." / Open Limits | missing as a notice. `F/manage/SpendStatus.tsx` and `LimitsPopup.tsx` show the state. Needs a sender in `F/board/notify.ts` (edge: queue goes from empty to not empty), key `factory.limit`, `expire` when the queue is empty |
| "{key} is handed to the team." + Undo | missing. `handOver` (`F/task/ticket.ts:35`) opens the task instead and has no way back; `F/board/menu.ts` likewise |
| "#51 is back in Planned.", "{ref} is first in Planned.", "Copied “{title}”.", "Read. Nothing new." | missing. `Board.tsx:325` says the order only to screen readers ("#{id} is number {n} of {m} in Planned") |
| "Ida Holm commented on CRT-733." | missing. Shown as the blue line on the card only. One per card per minute would be noise: ask |

Backend notices: the host has no notices of its own in the status bar. `crates/ide-host/src/factory/notify.rs` `show(title, text)` is the system notification when no window is open; `tools.rs:1038 tell()` writes a chat message, not a notice.

---

### B. Names: the Jira key everywhere

#### B1. The one helper

`ticketOf(card)` in `F/shared/ticketSummary.ts:5` already answers "mirror key, linked ticket, or a Jira `external.label`". Build on it; do not write a second rule. New file `F/shared/names.ts` (every place that shows a name is in the factory feature; other features receive finished strings through contributions, so no platform service is needed):

```ts
type Named = Pick<TaskCard, "id" | "ticket" | "external" | "mirror" | "review">;
type Known = Pick<FactorySnapshot, "cards" | "setAside">;

/** "PR 8768", "CRT-733" or "#53". */
export function nameOf(card: Named): string;            // review → tx`PR ${n}`; ticketOf(card) ?? `#${id}`
/** For code that has only the number. Unknown → `#id`. */
export function taskName(id: number, factory?: Known | null): string;   // default: useFactory.getState().factory
export function useTaskName(id: number): string;
/** "CRT-733 Refuse orders after closing". */
export function taskTitle(card: Named & Pick<TaskCard, "title">): string;
/** Plain text for tooltips, aria-labels, notices: `#53` of a known task becomes its name. */
export function withNames(text: string, factory?: Known | null): string;
```

`withNames` leaves alone: unknown numbers, `` `code` ``, `#42/message-a1` (`shared/mentions.ts:17 linkTo`), Markdown headings, other trackers' `#1044`.

#### B2. How prose is resolved

The record and the agents keep `#N`. The page resolves it when it draws. Nothing is rewritten in the store.

| Prose goes through | Change |
|---|---|
| `F/shared/ui.tsx:202` `TaskRef({ id, title })` draws `#{id}` | draw `useTaskName(id)`. Looks only in `cards` today (`:203`); add `setAside`. Fixes `Links` (`:255`), `LinkedText`, `MessageText.tsx:188`, `design/Thread.tsx:29` at once |
| `F/shared/ui.tsx:257` `Links.known` | also `setAside`; also turn ticket keys into links (today only `MessageText` does, `TicketKey` `:85-104`) |
| `F/shared/MessageText.tsx:85` `TicketKey` runs `factory.ticket.open` | canvas `rich()`: opens the task when the team has one for that key, else the ticket. Use `taskOfTicket` |
| `F/shared/MessageText.tsx:68` "a message on #{task}" | name |
| `F/shared/message-blocks.ts:169` `plainOf` writes `#${s.text}` (copy as text, `oneLine`) | `taskName` |
| Host sentences: `shared/hostSentences.ts`, `hostWords.ts` `worded()` | Keep `#{id}` in the rules and their 30 catalog keys: they match the English record. Run `withNames(worded(text))` after. Never inside `worded`, which caches by text |
| `F/shared/decide.ts:56` regex `^Allow for #(\d+) Only$` | keep the regex; build the label with the name |

Plain-text users of host sentences that need `withNames` after `worded`/`inOneVoice`: `board/Card.tsx:395` and the card's line, `board/notify.ts:97-98`, `board/waits.ts:63-64,94`, `shared/NeedsBadge.tsx:99,181`, `board/sessions.ts:24`, `place/rows.ts:92`, `place/talk.ts:59`, `place/AllLive.tsx:41-42`, `board/SetAside.tsx:53`, `board/Resume.tsx`, `shared/Message.tsx:355` and others there, `manage/LimitsPopup.tsx:79-80`, `task/TicketPage.tsx:557`, `board/menu.ts:68`, `board/Board.tsx` held line. `CodeText` (`ui.tsx:225`) can do it for its callers.

#### B3. Every place that builds a name in TypeScript

"Card" = the card is at hand; "id" = use `taskName(id)`. Text keys change from `#{task}` / `#{id}` / `#{n}` to `{task}` and must be renamed in all 10 files of `platform/locales/text/`.

**Status bar, tabs, rows, palette**

| Where | Now | Key | Data |
|---|---|---|---|
| `task/activate.ts:62` tab title | `` `#${task} ${title}` `` | - | card. Result "CRT-733 Refuse orders after closing"; the mirror branch (`:60`) and the PR branch (`:61`) fold into `taskTitle` |
| `task/TaskHeader.tsx:113` | `#{card.id}` in `.id` | - | card, see B5 |
| `task/TaskHeader.tsx:103` | "Back to #{id}" | 9615 | card |
| `place/rows.ts:92,106,116,126` | `#id title` | - | card |
| `place/source.tsx:84` / `:151` | "Can't open #{task}" / `#id title` | text key | id / card |
| `place/AllLive.tsx:36` | `#id title` | - | card |
| `board/sessions.ts:50` agent row title | `#id title` | - | card |
| `board/browserModel.ts:196` run name `#52 dev` | `` `#${task} ${config.name}` `` | - | id. The id of the run is separate (`OF_TASK…`), so the name is free to change |
| `setup/activate.ts:47` tab "Runner for #{n}" | tx | 8370 | id |
| `manage/activate.ts:89` Search Everywhere | `#task taskTitle` | - | id |
| `manage/search.ts:110` | words starting `#` are not marked | - | also skip keys? leave |
| `board/Status.tsx:33` crumbs | folder of the worktree | - | done: the folder is the ticket's (`review.rs:38 names`), else `factory-{id}`. Canvas shows `task-53`; not worth a change |

**Board**

| Where | Now | Data |
|---|---|---|
| `board/Card.tsx:216-229` | ref + a second ticket chip | card; see D |
| `board/Card.tsx:230` | external chip unless `#id` | card; hide when `nameOf` already is that label |
| `board/Board.tsx:314` drag title / `:325` "#{id} is number {n} of {m} in Planned" | card / id |
| `board/menu.ts:94` "Ask the Lead About #{id}" (229 group), `:101` Copy Name, `:180` set aside (9619) | card |
| `board/SetAside.tsx:51` | card |
| `board/waits.ts:28` `refOf` (PR or `#id`) | card; delete, use `nameOf` |
| `board/Dock.tsx:124` `#${blocks[0]}` | id |
| `board/Quit.tsx:95`, `board/Notes.tsx:87` "#{id} is held: it could not go on safely." | id |
| `board/Update.tsx:46` `names()` | id |
| `board/Inspecting.tsx:95,98` | another tool's board: `external.label` rules; keep |
| `board/Team.tsx:218,297` "Open #{task}", `:277`, `:454` "What happened on #{task}" (10871) | id |
| `board/Plan.tsx:68,122,252,345` (inside `LinkedText`, solved by `TaskRef`), `:364`, `:393` "Move #{id} Up", `:400` "Move #{id} Down", `:406` "Edit #{id}", `:521` "#{id} changed while you were writing. …" | card |
| `board/BrowserView.tsx:61,66,367,457,467,529` ("Start the Result of #52", "worktree of #52") | id |
| `board/Standup.tsx:391,405,424,558`; `board/standupView.ts:186` "After {list}", `:269`, `:315` "What is still open on {task}?", `:378` copied text | id; the standup item carries its own ticket |
| `board/model.ts:112` search text, `:245` type-ahead | keep `#id` findable AND add the name; type-ahead also by key |
| `board/notify.ts:97` | id |

`standupView.ts:378` copies `- #52 [CRT-733](url) **…**`. With the name it would read "CRT-733 [CRT-733]": drop the first when there is a link.

**Lead window**

| Where | Now | Data |
|---|---|---|
| `place/context.ts:64` | mirror key or `#id`; **ignores `card.ticket`** | card |
| `place/context.ts:70-73` "Changes/Checks/Flows/Usage of #{id}" (1623, 1711, 9411, 9410) | id. The label is also sent to the Lead (`TalkAbout.label`); it still gets "task #52" from `about.task` (`prompts.rs:445`) |
| `place/Conversation.tsx:100` `message.text.includes("#52")` | must also look for the name, else the reference is written twice |
| `place/Conversation.tsx:113` "Your note is on #{task}, for the {role}" (10942), `:194` "Ask the Lead about #{task}, or any task" | id |
| `shared/Message.tsx:276,355,393,549,948` ("through the Lead, from #52", "links it to #{task}" 9990) | id / card |
| `shared/needs.ts:61` "Open it in #{task}" (13086), `:142` "Blocks #{task} until you answer" | id |

**Task pages, design, Health, limits, setup**

| Where | Now |
|---|---|
| `task/menu.ts:119` "Ask the Lead About #{task}", `:182` Copy Name | card |
| `task/doing.ts:21`, `task/open.ts:65,145`, `task/flowActions.ts:82`, `task/checksActions.ts:92`, `task/usageActions.ts:49`, `task/TaskPage.tsx:211` | id, notices (A4) |
| `task/banner.tsx:25` "These are the files of #{id}." (12919) | id |
| `task/LinksPage.tsx:49,96,125,225,278,286,289` ("what #{id} builds on", "what came out of #{id}" 11000) | card / id |
| `task/TicketPage.tsx:293` "Pull request comments are in #{id}" (13093), `:555` "The team works on it as #{id}" (13102), `:566` "Open #{id}", `:652` "checked by #{id}" (1107), `:654` (1108) | see trap 2 |
| `task/CoveragePane.tsx:265` | id |
| `place/WorktreeBar.tsx:50,61,62` ("Back to #{task}", "the worktree of #{task}…" 12400-12401) | id |
| `design/WorkDesign.tsx:107,245,246,323`, `design/HistoryView.tsx:29` (`includes("#id")`, as above), `design/SideList.tsx:183` | id |
| `design/WorkStage.tsx:279` "From #{task} and {ticket}" / "From #{task}" | one sentence "From {task}", else "From CRT-733 and CRT-733" |
| `manage/limits.ts:383-394` queue sentences (11636, 12011-12017, 13140) | id; "CRT-733 Title and the tests of CRT-741" |
| `manage/LimitsPopup.tsx:361`, `manage/Usage.tsx:138,177` (22), `manage/Versions.tsx:35` (10925) `:135`, `manage/Health.tsx:176`, `manage/healthWords.ts:158`, `manage/Memory.tsx:50,101,203,280`, `manage/Edits.tsx:101,210` (979) `:223,247` (10945), `manage/Sources.tsx:130,152,162` ("Drop #{id} Instead") | id / card |
| `setup/MissingRunner.tsx:218` | card |

`shared/mentions.ts` (INLINE, `linkTo`), `task/ticketModel.ts:44`, `design/frameDocument.ts:18` are not names: leave.

#### B4. Sentences built in Rust

No change needed for display: they stay `#N` and the page resolves them. They reach the page through messages, decisions, holds, `card.line`, changes, Health, limits, memory, retro and as `IdeError` (through `refused`, so `refused` must call `withNames`).

Builders: `ide-factory`: `briefing.rs:33,186,206`; `health.rs:461,697`; `limits.rs:643-650,842,1360,1371`; `memory.rs:208-252`; `retro.rs:625,825,851`; `standup.rs:596,651,707`; `usage.rs:230-300`; `design.rs:92,497,517`; `policy.rs:129,131,575,601,613`; `engine/{access:36,47; comments:159-487; decide:438-601,963; goal:236-434; learn:103; mirror:169-199; on_word:84-297; orders:86; review:212-358; reviewing:135; standup:33-216; start:137; talk:291,370,960}`; `engine/work.rs` (about 60 sites, 17-3207). `ide-host/factory`: `landing.rs:69-138`, `resources.rs:779-881,1226`, `versions.rs:229,422-552`, `reviewing.rs:229,261`, `runner.rs:1160-1326`, `mod.rs:319`, `coverage.rs:41`, `comments.rs:73`.

Written outside the app, where the page cannot help (decide):
- merge commit `{title} (#{task})`, `landing.rs:103`
- pull request text "Built and tested by the {title} software factory (task #{id}…)", `engine/review.rs:282`
- commit trailer `Factory-Task: #{task} by {member}`, `tools.rs:1163`: machine-read, keep
- agent session title `#{task} {title}`, `runner.rs:1296`: shown in the agent list

#### B5. Task header and card

- **Header** (canvas `src/task.mjs:14-17`): `[status chip] [ticket icon 14 info + key, mono 12, link] [h1 13/600]`. Tooltip "A Jira issue, linked automatically. Opens CRT-733 in Jira". Without a key: plain mono 12 muted `#53`. `hasKey` is always false: no second key. Today: plain `#52`. The `ticket` icon exists with the identical path. Click: canvas opens the browser; the app has `factory.ticket.open` (own ticket page) and "Open {key} in Jira" in the menu. Follow the canvas: `openExternalUrl(ticket.url)`, disabled without a url.
- **Card**: the key replaces `#n`, the chip goes. The ref is plain text, not a link. Tooltip: "CRT-733 in Jira, linked automatically" / "A task of the team, not in Jira" / "A Jira issue the team does not have".
- The title after the key is the task's own title on the canvas, not the Jira summary (ROUND2.md leaves this open).

---

### C. Borders

| Token (`styles/tokens.css`) | Dark | Light | High contrast | `data-color-theme` (Solarized) |
|---|---|---|---|---|
| `--border` :102, :724, :1113, :1510 | #26282c | #e9eaee | #45474d | `--palette-border` |
| `--border-popup` :103, :725, :1114, :1519 | #33353b | #d1d3d9 | #55585f | `--palette-border` |
| `--border-strong` :104, :726, :1115, :1521 | #40434a | #d1d3d9 | #6f737a | `--palette-muted` |
| **canvas line** | **#33353b** | **#dddfe4** | - | - |
| canvas edge | #40434a | #d1d3d9 | - | - |

- Edge = `--border-strong` in both themes already (90 uses in factory CSS). Nothing to do.
- No token has light #dddfe4. `--border-popup` matches only in dark.
- `--border` cannot change: 972 uses across the IDE.
- **Proposal: a new token `--border-content`**, next to `--border`:
  - `:root` / dark `#33353b`; light `#dddfe4`; high contrast `#55585f`
  - `:root[data-color-theme]`: `color-mix(in srgb, var(--palette-border) 70%, var(--palette-muted))` (my value, look at it in both Solarized themes)
  - `:root[data-plugin-theme]` (`tokens.css:1779`, the block for derived tokens): `var(--border)`. Without it an imported theme keeps our grey line. An importer that sets `--border` then stays consistent
  - optionally `"--border-content": ["Borders.color"]` in `features/plugins/intellijTheme.ts:42`; not needed with the line above
- Then `pnpm gen:theme-docs` rewrites `plugins/themes.md` (`scripts/theme/theme.test.ts` fails otherwise). `docs/en|zh/plugins/guides/themes.mdx` need no line. `DESIGN.md` should name the new token.

#### Factory rules to switch from `--border` (135 uses in 36 files)

- **board/BrowserView**: 18 `.bar`; 145, 309 `.beside`; 169 `.steps li`
- **board/board**: 35 `.space`; 110 `.lane`; 223 `.rail`
- **board/card**: 9 `.card`
- **board/lead**: 54 `.plan`; 98 `.planFacts`; 248 `.facts > li`; 330 `.events`
- **board/plan**: 58 `.scroll`; 106 `.met`; 197 `.rows`; 201 `.rows > li`; 277 `.change`; 286 `.apart`
- **board/quit** 48 `.notes`; **board/resume** 76 `.tasks td`; **board/team** 208 `.events > li`; **board/work** 15 `.bar`
- **board/standup**: 208 `.rule`; 223 `.item + .item`; 421 `.dock`
- **design/Book** 138 `.detail`; **design/Design** 30 `.bar`, 83 `.list`, 208 `.narrow .group + .group`; **design/Versions** 17 header, 66 footer
- **design/WorkDesign**: 59, 636 `.list`; 137 `.head`; 410 `.change`; 511 `.notes li`
- **manage/Health**: 151 `.tiles > div`; 249 `.rows`; 254 `.rows > li + li`; 412, 425, 518 `.evidence`
- **manage/manage**: 26, 898 `.columns > nav`; 250 `.rows > li + li`; 292 `.box`; 327 `.table td`; 549 `.filters`; 570 `.hits`; 649 `.preview > header`; 673 `.memoryFoot`; 871 `.record > li + li`; 919 `.exchange > button`
- **place/place** 89, 129 `.tile` header, footer; **place/worktreeBar** 8 `.bar`
- **setup/setup**: 71 `.foot`; 138 `.section > header`; 174 `.rows > li + li`; 272 `.found`; 280 `.list`; 567 `.limit`; 598 `.table td`; 766 `.assume + .assume`; 847 `.box`; 875 `.band`
- **shared/CommentCard**: 6 `.card`; 24 `.header`; 193 `.footer`
- **shared/Message**: 124 `.event::before/::after`; 290 `.thumb`; 660 `.saySoft`
- **shared/MessageText**: 118 `hr`; 219 `.table td`; 307 `.written pre`; **shared/WriteBox** 160 `.chips > li`
- **task/Brought**: 82 `.diff, .run`; 155 `.code`; 250 `.fact`; **task/JiraText**: 5, 69, 84
- **task/Flows**: 21 `.toolbar`; 54 `.notice`; 78, 527 `.side`; 209 `.covered`; 330 `.checks li`; 385 `.code`
- **task/Properties**: 10, 161 `.properties`; 24 `dl + dl`; **task/TaskHeader**: 9 `.header`; 88 `.tree`
- **task/ReviewPage**: 53 `.head`; 98 `.tree`; 154 `.ticket`; 199 `.problem`; 235 `.box`; 251 `.finding + .finding`; 362 `.own`; 377 `.send, .done`; 475, 480, 683 `.aside`
- **task/TicketPage**: 43 `.head`; 128, 149 `.aside`; 198 `.banner`; 256 `pre`; 272 `th, td`; 292 `.rows > li`; 340 `.nothing`
- **task/UsagePage**: 128 `.tile`; 183 `.box`; 492 `.turns`; 641 `tbody tr`; 647, 652 `.trace`
- **task/changes**: 15 `.about`; 135 `.card[data-source="pullRequest"]`; 148 `.head`; **task/checkList**: 34, 38 `.list`; **task/task**: 321 `.fileBody`; 471 `.linkLog li`
- **task/checks**: 30 `.toolbar`; 106 `.list`; 358 `.code`; 418 `.proof`; 451 `.columns`; 500 `.unmeasured`; 570 `.list, .table`
- **sample/kindsTwo**: 63, 95 (fixture page, leave or switch)

A plain replace of `var(--border)` by `var(--border-content)` under `F/**/*.css` does all of it. `var(--border-…)` names are not matched because of the closing bracket. Lines that `src/ui` primitives draw on these pages (inputs, buttons, tables) keep the IDE's tokens.

---

### D. Work tab's board, header and the Lead window

#### D1. View bar

| Canvas | App | State | Difference |
|---|---|---|---|
| Views Board, Standup, Design, Browser, Factory | `board/WorkBar.tsx:86-111`; last view is "Health" (`workViews.ts:17`) | partial | The canvas calls it "Factory". Rename the title only, keep the id `health` |
| Design: amber dot, tooltip "One design waits for your choice" | `design/activate.ts:69` `dot: waiting` | done | |
| Factory: count chip, min-width 16, h16, radius 4, tint 22%, 11px | a 6px info dot (`manage/activate.ts:139`, `work.module.css:64`) | missing | Work views only know `dot?: (factory) => string \| null` and `tone` (`workViews.ts:28-31`). Add `count?: (factory) => number`. Data: `factory.healthWaiting` |
| - | "More Pages" ⋯ and overflow of the tabs (`:99-122, 141-158`) | done | Not on the canvas; keep: Plan, All Live and Team are reached only here |
| ≤760px of the bar: sync label goes, icon stays | `@container work (max-width: 820px)` (`work.module.css:151`) | partial | Threshold only |
| ≤660px: counters show the number, `aria-label` has the words | never shorten; ≤640px the tools wrap to a second line (`:162-176`) | missing | `Tools.tsx:132-145` `only(...)`: add `<span class=long>` and `<span class=short>`, always set `aria-label={text}`. Then drop the wrap, or keep it for the open search field |
| "1 needs you" / "{n} need you", "1 update" / "{n} updates", both tooltips | same (`Tools.tsx:176-187`) | done | |
| Search 180px, Search Cards ⌘F, Filter Cards | `:149-213` | done | |
| Filter menu: All Cards, Being Worked On, From Jira, Mine in Jira, Show Done | those plus Needs a Look, Only Updates, Size, Priority, Clear Filter (`:35-91`) | done | More than the canvas; keep |

#### D2. Sync

| Canvas | App `board/Sync.tsx` | State |
|---|---|---|
| "Reading Jira", "Jira not reachable", "1 min ago" | same, and "just now" under a minute (`:20-29`) | done |
| Tooltip "Jira and Azure DevOps are read every minute. A card that changed gets a blue line until you open it." | "When Jira and Azure DevOps were last read" (`:30`) | partial, text |
| Not reachable: "Jira does not answer. Cards show what was read 12 minutes ago." | the raw `problem` (`:30`) | partial: sentence first, `problem` after it; time from `outside.lastMs` |
| Menu "Jira: 5 tickets, read 1 min ago", "Azure DevOps: 4 pull requests, read 1 min ago" | "{title}, read at {time}" (`:32-35`) | partial: no counts. Count on the page: cards with `ticketOf(card)`; cards with `pullRequest`, `review` or `mirror.pullRequests` |
| Read Now, Mark Everything as Seen | same | done |
| Notice "Read. Nothing new." after Read Now | none | missing (A4) |

#### D3. Columns

| Canvas | App | State |
|---|---|---|
| min-width 240 | `--lane-min: 180px`, 240 only with Done open (`board.module.css:92, 101`) | partial: 240 makes the board scroll sideways earlier with the Lead window open (4 × 240 + 40) |
| Head 34px, count, "in the Lead's order", + "New Task", "Collapse Done" | `:124`, `Board.tsx:411-458` | done (also "held", "nothing new starts") |
| "Nothing planned. Ask the Lead for something. It turns your sentence into cards with checks." | `Board.tsx:437` | done |
| "No card matches." + Show All Cards | `:422-429`, also "Only finished cards match." + Show Done | done |
| "Set aside 2", archive icon 14 | `SetAside.tsx:26-27` | done |
| Done rail 40px, chevron, count, blue dot, vertical "Done" | `board.module.css:211-245`, `DoneRail` | done; the dot's words differ: app "Something was finished since you last looked", as `aria-description` only (`Lane.tsx:222`); canvas tooltip "A pull request was merged, and its card moved to Done by itself". Keep the app's words, they are true for every finish |
| Column line | `--border` | C |

#### D4. Card (`board/Card.tsx`, `card.module.css`)

| Canvas | App | State |
|---|---|---|
| First row: name only, tooltip | `:216-229` name + link chip | partial (B5) |
| Priority tooltip "High priority in Jira. Raised from Medium 6 min ago by Noor Bakr" | "High priority" (`:241-251`) | partial. "in Jira" when the card has a ticket. "Raised from…" needs the backend |
| Pull request tooltip "Pull request 8768 in Azure DevOps: open, waits for review. Worktree CRT-733" | `pullRequestLine(pr, tx)` (`:256`) | partial: today "PR 8768 · 1 approval · 2 open comments · {checks}" (`shared/pullRequest.ts:6-17`). Say the state in words and name the worktree |
| Branch mark "In worktree X. No pull request yet" | "Built on {branch}, in its own worktree" / "Built in its own worktree" (`:206-210`) | partial, text |
| Pull request number is a mark, not a control | button that opens the browser (`:309-329`) | keep today's |
| Comments: a BUTTON that opens the comments; "2 comments to answer" amber, "2 comments", "2 in Jira" | `<span role="img">`, "1 open comment" / "{n} open comments" / "{n} comments in Jira" (`:283-293`) | partial: make it a button, `tabIndex={-1}` like its neighbours. Amber follows `asks` today, not "comments to answer" |
| Border line, hover edge | `--border`, hover `--border-strong` (`card.module.css:9, 16`) | C |
| Mirror dashed edge | `:31-32` | done |
| Focus outline offset -1 | `1px` (`:46`) | partial |
| Needs-you badge: bell 12 | `NeedsBadge variant="card"`, `Card.tsx:134-138` | done |
| Update line blue with age; "Merged, moved here by itself" | `:367-383` | done |
| Mirror foot: age of the last change when there is no update line | none | missing; `mirror.updated` (ISO) is there |
| "Following", "Hand to Team", role face, check ring | `:389`, `:149-159`, `:172`, `:408` | done |

#### D5. Card menu (`board/menu.ts:87-175`)

| Canvas | App | State |
|---|---|---|
| Open ↵; answers + "Answer on Its Page" | `:63-79, 88-92` | done |
| "Ask the Lead About {ref}" ⌘L | no shortcut shown (`:93-98`) | partial: show the binding of `factory.message` (⌘L, `keymaps/intellij-macos.ts:562`; `bindingsFor`) |
| Open Pull Request; Open {key} in Jira | "Open Pull Request", "Open {ticket}" (own page), "Open in Jira" (`:108-120`) | partial: with the key as the name, "Open CRT-733" reads like "Open". Offer "Open {key} in Jira" only |
| Do First, Move Up ⌥↑, Move Down ⌥↓; Links to Other Tasks…; Copy Name; Set Aside | there, plus Priority and Size | done |
| Menu pulled inside the window | `ui/Popup.tsx:251-265` flip + shift + max-height | done |

#### D6. Ask popover (`shared/NeedsBadge.tsx:180-260`)

| Canvas | App | State |
|---|---|---|
| w300, padding 8 10 10 12 | `NeedsBadge.module.css:52-57` | done |
| Bell 14, name as link, title, "waits 4 min", ✕ | `:193-203` | done; name via `TaskRef` |
| Question 600, why, first answer primary | `:210-245` | done; also "The Lead suggests:", "The question changed…", offline note: keep |
| Focus back to the card | `focusCard(card, anchor)` `:169` | done |

#### D7. Lead window

| Canvas (`side`, `src/shell.mjs`) | App | State |
|---|---|---|
| w380, header 40: dot, "Lead", "the whole board" + tooltip, pause, hide | `board/Lead.tsx:21-53` | done |
| Plan row 30px | `:58-88` | done |
| Context line: eye 12 + 11px muted | `place/About.tsx:15` | done; name via `context.ts:64` |
| `isGo`: one link, bulb 14, text "3 suggestions wait in Health", tooltip "Open Health", padding-left 24, min-height 20 | `board/HealthLine.tsx`: `code-link` icon, "{count} suggestions wait in Health." and a second button "Open Health" | partial: one `<button>`, no full stop, no second button. Keys "One suggestion waits in Health." and "{count} suggestions wait in Health." lose the stop. Used at `place/Conversation.tsx:156, 236` |
| "Waits for you": "3 blocking" amber, "1 not blocking" link colour, open row tinted, shut rows 28px | `board/Dock.tsx:56-107` | done |
| Soft (ghost) answers | "Later", "Other…", "{n} put off" are there; how a soft option looks is the option's own | partial, look at it |
| "Message the Lead" / "Ask the Lead about {ref}, or any task" | `place/Conversation.tsx:194` | done but for the name |

#### D8. Icons

App names from `ui/icons.tsx`. Status glyphs (dashed ring, filling, amber) are CSS in both (`shared/StatusChip.tsx:13`): done.

| Canvas | App | |
|---|---|---|
| ticket, archive, people, phone, flow | `ticket` (same path), `archive`, `people`, `mobile`, `api-flow` | there |
| bell, eye, branch, search, filter, refresh, gear, pin, lock, copy, trash, edit, undo | same name or `settings`, `clock`=history | there |
| link | `code-link` | there |
| spark | `optimize-prompt` (other proportions) | there |
| ring (dashed, r 4.5) | `step-pending` (dashed, r 5) | there |
| warn, fail, info (outlines) | `warning`, `error`, `info` are **filled and coloured** | differs: a notice or a row drawn "in the tone's colour" gets the solid JetBrains icon. Keep the app's |
| bulb (outline) | `bulb` is JetBrains' **yellow** bulb; `skills` is an outline bulb | use `skills`, or add |
| **hourglass** | missing; the app says "waits" with `clock` | add |
| gauge | missing (`toolwindow-profiler` is near) | add if the Usage page needs it |
| expand | missing (`fullscreen` is four corners) | add for the ticket card |
| layers | `layers`, slightly other path | there |

To add under `ui/openidea/general/` with `stroke="#6C707E"`, `fill="none"`, round caps and joins:

- `hourglass`: `M4 2.5H12M4 13.5H12M5 2.5V5C5 6.5 6.6 7.2 8 8C9.4 7.2 11 6.5 11 5V2.5M5 13.5V11C5 9.5 6.6 8.8 8 8C9.4 8.8 11 9.5 11 11V13.5`
- `expand`: `M9.5 2.5H13.5V6.5M13.5 2.5L9 7M6.5 13.5H2.5V9.5M2.5 13.5L7 9`
- `gauge`: `M3.4 12.5C2.2 11.4 1.5 9.8 1.5 8C1.5 4.4 4.4 1.5 8 1.5C11.6 1.5 14.5 4.4 14.5 8C14.5 9.8 13.8 11.4 12.6 12.5H3.4Z`, `M8 8.5L10.75 5.25`, dot at 8, 8.75 r 1
- `bulb` outline (name it `idea`): `M5.75 10.5C4.4 9.75 3.5 8.4 3.5 6.5C3.5 4 5.5 2 8 2C10.5 2 12.5 4 12.5 6.5C12.5 8.4 11.6 9.75 10.25 10.5V12H5.75V10.5ZM6.5 14H9.5`

Where the canvas draws the hourglass (none of it on the board): the overview's "now" row (`one.mjs:39`, info), a reviewer who has not voted (`review.mjs:83`), waiting in the run window (`run.mjs:84, 96`, amber), limits "waits" (`usage.mjs:125`, amber). App places that use `clock` for the same: `shared/Message.tsx:56, 203, 421`, `manage/LimitsPopup.tsx:328`, `place/AllLive.tsx:35`, `task/review.ts:40`, `setup/Reading.tsx:69`, `manage/healthWords.ts:21`. `clock` stays where a time is meant (`Properties.tsx:309`, `Lead.tsx:168`).

---

### 1. Seams

```ts
// workbench/contributions/shellServices.ts:38
notify(n: { level: "info"|"warning"|"error"; icon?; title: string; body?: ReactNode;
  actions?: Array<{ label: string; run: () => void; undo?: boolean }>; sticky?; key?; verbatim?; group?;
  userInitiated?; silent?; system?; balloon?; problems?: NewsProblem[]; suppressGroupAction? }): void;
expire?(key: string): void;
// workbench/notificationStore.ts
export const BALLOON_TIMEOUT: Record<NotificationLevel, number | null>;            // :206
export const STICKY_BALLOON_TIMEOUT = 5 * 60 * 1000;                               // :212
export function balloonTimeout(n: Pick<IdeNotification, "level"|"sticky"|"logged">): number | null; // :215
// workbench/newsModel.ts
showNews(key: string | null); frontNews(key: string); hideNews(newestId: number);
stepKey(items, current, delta): string | null; currentItem(items, { current, back, lastIndex }): NewsItem | null;
// workbench/StatusNews.tsx
newsCommand(command: "next"|"previous"|"open"|"fix"|"hide"): boolean;              // :371
// factory
ticketOf(card: Pick<TaskCard, "ticket"|"external"|"mirror">): string | null;       // shared/ticketSummary.ts:5
taskOfTicket(factory, key): TaskCard | null;  cardOfTicket(factory, key): TaskCard | null;
ticketTitle(key: string, title?: string): string;                                  // task/ticket.ts:20
TaskRef({ id, title }: { id: number; title?: string });                            // shared/ui.tsx:202
refused(title: string, e: unknown); act(action: FactoryAction): Promise<FactoryReceipt | null>; // store.ts:126, 130
registerWorkView({ id, dot?: (f) => string | null, tone?: "warning"|"info", render }); // board/workViews.ts:28
```
```rust
fn named(state: &State, text: &str) -> Vec<u32>            // ide-host/factory/prompts.rs:460, reads only `#N`
fn read_first(state: &State, m: &Message) -> String        // prompts.rs:475
pub fn names(root: &Path, ticket: &Ticket) -> IdeResult<(String, String)>   // review.rs:38: branch, folder
```

Data for a name: `TaskCard { id, ticket?, mirror?: { key }, external: { provider, label }, review?: { pullRequest } }` in `factory.cards` and `factory.setAside`. Rust: `TaskRecord.ticket: Option<Ticket>`.

### 2. Backend needs

1. **The Lead must understand a key the person writes.** The app now calls the task "CRT-733", so people write that. `prompts.rs:460 named()` finds only `#N`, and the board text the agents read (`tools.rs:1712`: `- #{} {}…`) does not print a task's ticket. Without both the Lead has to guess. Add the key to that line, and let `named()` match `ticket.key`.
2. Priority "Raised from Medium 6 min ago by Noor Bakr": neither `TaskCard` nor `Mirror` holds the earlier value, its time or its author, and `CardUpdateKind` is only `comment | edited | moved | merged`.
3. "Comments to answer": `Mirror.comments` and `PullRequest.threads` are totals.
4. Undo of an answer and of Hand to Team. `undoChange` takes back only recorded changes (`engine/decide.rs:930-990`), and `hand_to_team` (`engine/mirror.rs:165`) records none; I found nothing that takes back an answer. Until there is, those notices have no Undo.
5. Counts in the sync menu: can be counted on the page; no change.
6. Names, borders, notices, animation: none.

### 3. Files touched

| File (lines) | What lands |
|---|---|
| `workbench/StatusNews.tsx` (394), `.module.css` (181, **contested**) | A1, animation |
| `workbench/StatusBar.module.css` (291, **contested**), `StatusBar.tsx` (602) | place at the left, crumbs give way |
| `workbench/notificationStore.ts` (416), `newsModel.ts` (162) | lifetimes, `ok` tone, dismiss one |
| `F/shared/names.ts` (new), `ticketSummary.ts` (24) | B1 |
| `F/shared/ui.tsx` (304, **contested**), `MessageText.tsx` (470, **contested**), `message-blocks.ts` (518, **contested**) | B2 |
| about 45 more files of B3; **contested**: `board/{Card,Board,BrowserView,Dock,Notes,SetAside,Team,Resume}.tsx`, `board/{menu,notify,model,sessions}.ts`, `place/{rows,context,source,Conversation,WorktreeBar,AllLive,talk}`, `task/{activate,doing,open,menu,ticket,usageActions}.ts`, `task/TicketPage.tsx`, `shared/{Message,NeedsBadge}.tsx`, `shared/{decide,hostSentences,hostWords}.ts`, `manage/{Health,LimitsPopup,Usage,Versions,Sources}.tsx` | names |
| `platform/locales/text/*.json` (10 files) | about 45 renamed keys, about 15 new |
| `styles/tokens.css` (2060), `plugins/themes.md`, `DESIGN.md`, 36 factory CSS files (**contested**: `lead`, `worktreeBar`, `place`, `TicketPage`, `changes`, `task`) | C |
| `F/board/{WorkBar.tsx 166, Tools.tsx 213, Sync.tsx 71, HealthLine.tsx 20, Card.tsx 426, workViews.ts}`, `work/board/card/lead.module.css` | D |
| `ui/icons.tsx` (1734), `ui/openidea/general/*.svg` | D8 |
| `crates/ide-host/src/factory/{prompts,tools}.rs` (**contested**) | backend need 1 |

"Contested" = has uncommitted changes of another agent now.

### 4. Tests that will break

In the sample, #47 is CRT-719, #45 is CRT-741 and #52 is CRT-733 (`F/sample/board.ts:184, 216, 244`). #48, #49, #50, #53 have no key and keep `#n`.

**Notices, vitest**
- `workbench/StatusNews.test.tsx`: `:63-73` hides until something new, count comes back; `:158` "Show" is not offered; `:58, 176, 202, 207` use `BALLOON_TIMEOUT.info` (8 s moves with it, 12 s for undo does not: `:176, 202`)
- `workbench/Workbench.test.tsx:154-191`; `workbench/notificationStore.test.ts:56` (10_000); `StatusBar.test.tsx` (order of the left items)

**Notices, e2e**: `statusNews.spec.ts:4-20` ("Hide until something new", places); `notificationBalloonLayout.spec.ts:43`; `fixtures.ts:337` finds a notice by `[data-status-news]`: keep the attribute

**Names, vitest**
- `board/Board.test.tsx:317` clicks the chip "CRT-733" on a card (chip goes)
- `board/BrowserView.test.tsx:100, 114` "Start the Result of #52"
- `board/Standup.test.tsx:91` "After #52"; `:397` "- #52 [CRT-733](…"; `:101` ticket chip
- `place/WorktreeBar.test.tsx:41-45` "the worktree of #52", "Back to #52"
- `place/context.test.ts:66, 91` "#52 Refuse orders", "Changes of #52" (only if its card has a ticket)
- `design/work.test.tsx:169` "From #52 and CRT-733"
- `task/TicketPage.test.tsx:60, 65, 67, 69` "The team works on it as #57/#52", "checked by #52", "Pull request comments are in #52"
- `shared/needs.test.tsx:124` "Open it in #52"; `shared/Message.test.tsx:232` "through the Lead, from #52"; `board/waits.test.ts:47` `ref: "#52"`; `board/browserModel.test.ts:95` "#52 dev"; `manage/limits.test.tsx:281` "#45": break only where their cards carry a ticket
- `board/Lead.test.tsx:171-185` Health line
- Stay green if `withNames` runs outside `worded`: `shared/hostWords.test.ts` (17), `shared/decide.test.ts`, `shared/mentions.test.ts:29`, `message-blocks.test.ts` (but `plainOf`)

**Names, e2e**: `factory-lead.spec.ts:38` (Health), `:95, 96, 125, 165, 177, 178, 214, 221`; `factory-browser.spec.ts:133, 138, 142` (`/^#52/`); `factory-flows.spec.ts:86`; `factory-task.spec.ts:166` (tab `/#52 Refuse orders/`), `:249, 262, 273`; `factory-standup.spec.ts:33`; `factory-limits.spec.ts:87, 145`; `factory-usage.spec.ts:146` (`/^Off for #52/`); `factory-activity.spec.ts:78`

**General**: `platform/locales/textCatalog.test.ts`, `i18n.test.ts` (renamed keys in every locale), `scripts/theme/theme.test.ts` (token reference), `styles/customProperties.test.ts` (the token must be declared), `styles/spacingScale.test.ts`

### 5. Cannot be built as designed, and traps

1. **Two cards can have one key.** Nothing stops two tasks from being linked to one ticket (`ticketSummary.test.ts` covers it), and one ticket can have a done task and a new one. Both would be "CRT-733". Suggested: when `taskOfTicket` is not this card, write "CRT-733 #57".
2. **The ticket's own page.** "The team works on it as CRT-733" on the page of CRT-733 says nothing. These four sentences need other words ("The team works on it", "checked by the team's task", "Pull request comments are in the task").
3. **Two tabs with one key**: task tab "CRT-733 Refuse orders after closing", ticket tab "CRT-733 Late orders are accepted after closing". Only the icon tells them apart (`people` / `ticket`, `task/activate.ts:86, 104`).
4. `place/Conversation.tsx:100` and `design/HistoryView.tsx:29` test `text.includes("#52")` to avoid a double reference; the record keeps `#52`, so the test must run on the raw text, not on the shown one.
5. `hostSentences.ts` keys must not be renamed with the others: they are patterns for the English record.
6. A `#1044` of another tracker looks like a task number. `withNames` and `Links` change only known task ids; a GitHub project whose issue number equals a task id would be misread (true today for links).
7. Errors fade after 5 minutes today (A2). "Until handled" is an IDE-wide change of default behaviour, which CLAUDE.md sends to a maintainer.
8. A click on the notice's words opens Notifications today. The canvas has no such click; without it a long body cannot be read.
9. all-NoticeNarrow.png is drawn at 1440 px, not at the 1000 px it declares: it proves nothing about narrow windows. Follow the board's title.
10. `#{task}` with the hash inside the key means a missed rename shows "#CRT-733". Search for `#CRT` in the e2e output.
11. The canvas itself still says "Ask the Lead About #50", "Allow for #50 Only": #50 has no key. The rule is the key everywhere.
12. `--lane-min: 240` with the 380 px Lead window needs about 1400 px before the board scrolls sideways.

### Open questions

- Title after the key: the team's own (canvas) or the Jira summary?
- `workbench.news.hide` and its shortcut: hide all, or drop?
- Do merge commits and pull request texts (B4) get the key too?
- Click on the key in the header: Jira in the browser (canvas) or the app's ticket page?
- Which new notices of A4 are wanted? I would build "limit reached" and leave out "Copied…" and "commented on…".

