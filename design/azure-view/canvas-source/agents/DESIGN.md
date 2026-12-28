# Agents, followed: the design

Revision 3, 28 Dec 2026: Follow is a mode you switch on, and it costs an agent nothing.

Read `BRIEF.md` first; it governs. Blocks to paste are in `FOLLOWKIT.md`, facts in `../FACTS.md` ("The Lead's investigation, step by step"), what the product has today in `CONTEXT.md`, what it all costs in `TOKENS.md`.
Anchors: `FollowMode` (the switch), `FollowParts` (every part), `FollowAzure` (his three positions), `FollowRecord` (what the agents did), `FollowCost` (what it cost).

## 1. The rule

1. An agent reaches Azure, a database, the browser, an API and the terminal only through the IDE's own tools. Files stay free.
2. Every tool call has a **target**: the place, the thing, the part of it, how many of how many, and when. The IDE works it out from the call and its answer and keeps it; the agent never writes or receives it. What is lit is the target, never more.
3. Agents read freely, except a secret's value and a dead letter's body. Those are never given, to any agent.
4. A command that goes around the tools does not run. The agent is told which tool to use, and he can see that it happened.
5. While he works, agents are quiet: a small face where one reads. His view never moves by itself.
6. When the Lead finds something that matters, one card in the status bar offers to take him there. He decides each time.
7. Follow is a mode, off until he switches it on, and on until he switches it off. While on, the real place opens, framed, with the exact thing lit, at a pace he can read. The pace is his view's: no agent waits for it, pays for it, or is told of it.
8. Afterwards the trail is there: each step in order, each place as it was at that minute.
9. An answer lists the steps it came after, for free. Which step shows which sentence is asked for, with Name the Sources; then a sentence with no source says so. What nobody looked at is always said: the IDE works it out.
10. Every change outside his own machine asks him on the thing it changes, with the exact command. Prod also needs his own PIM activation. He talks to the Lead and to nobody else.

## 2. The switch, and his three positions

**Where.** First in the status bar, before the path, in every window: the product's Follow icon, and a narrow arrow for Who to Follow. It is there for three reasons: the status bar is on every page, tool window and editor; its left end never moves, whatever the news card does; and the step line opens right above it, so the switch and what it does are in one corner. The product already takes status items on the left (`registerStatusItem`, `align: "left"`).
**Off** (the default, also after a restart): the icon alone. **On**: the icon pressed, in the followed one's colour, with its face; the frame and the step line are there as soon as there is a step. Nothing to show: it stays on and quiet.
**Who.** The Lead, unless he picks another in Who to Follow (the product's list: the Lead, the tasks at work, Everyone). The follow icon on a worker's tab, row or card picks that worker and switches the mode on. When that worker is done, it goes back to the Lead.
**Off again.** The same switch, ⌃⌥F, or Stop Following in the step line: one action. The page he is on stays; nothing opens. The steps are one click away, under the count.
**Not the mode.** Show Me, a step in a list and a row of the record are single clicks: they take him to one thing and leave the switch as it is.


| | Follow is off | Follow is on | Looking back |
| --- | --- | --- | --- |
| Starts | always | the switch, ⌃⌥F, or the follow icon on a worker | Show Me, List the Steps, a step under an answer, a row of the record |
| The view | his; nothing moves | goes to the agent's place, one step at a time | stays; he turns the steps |
| On the page | the quiet mark on the tab and the thing | the frame, the lit thing with its flag | the lit thing, the time control at that minute |
| Under the islands | nothing | the step line | the steps (`Foot`) |
| At the right | nothing | nothing | the read, what nobody looked at, the steps, the message box: one column of 320 in the place of the Lead's window |
| Ends | | the switch: he stays where he is | Close (Esc): his own place comes back |

If he clicks, types or scrolls while following, he has left the pace, not the Follow: the line says "You are looking around", keeps his place and offers Go Back. That is how the product does it now.
Following opens the place; it never changes what he sees in it. A range an agent read is marked on the chart as he has it, and "Show 10:25 to 10:45" is his to press.
While he has the page in the browser, the Tester goes on with the checks that need no page.

## 3. The parts

Widths and heights in px. "Product" parts keep their size, words and states; only the additions are ours.

| Part | Size | Words | States |
| --- | --- | --- | --- |
| Switch | 24 high in the status bar: icon 24, face 18, arrow 16 | tooltips "Follow (⌃⌥F)", "Who to Follow" | off, on in the colour and with the face of who is followed, the list open |
| Quiet mark | face 14, overlap 3, at the end of the name; 11 px count | tooltip "The Lead reads this" | one, two, three, three and "+1"; gone 10 s after the read; never clickable, so it never takes a click from the thing |
| Lit thing | the thing's own box; wash 14%, edge 3 at the start of lines and rows, 1 px ring round a cell, a span, an element; flag 14 high at the end | flag: "Lead", "Builder" | lit, moved on (gone at once), many lines (all lit, one flag) |
| Offer | the news card: 480 × 24 in the bar of 32 | title is the finding, then where and since when; Show Me | waiting, behind another card, several joined ("3 findings", Show), dismissed (in Notifications) |
| Step line | 32 high, radius 10 | "Step 8 of 9", the thing, what it is, "1 step ahead", Hold | following, held (Continue), he looks around (Go Back), behind (Skip to Now), he works here (Give It Back) |
| Follow line | 32 high | the face, "Reads …", evidence, time, "3 new" | live, needs him, still; for when he works elsewhere |
| Frame | 2 px over the island's edge | none | the role's colour; his own accent when he works there |
| Trail | rows of 26; column of 320 beside a real place, 264 in the Follow tab | the thing, the time | seen, new (dot), current, stopped, failed |
| Steps | 36 high, tick 12 wide, at most 40 | "Step 8 of 15", "as at 10:48" | behind, current, stopped, failed; Replay plays a step every 1.8 s |
| Sources of an answer | a button of 24 under the answer; after it, 16 × 16 at each sentence's end | "Name the Sources", with "about 340 tokens"; then the step's number | not named (the steps are listed), named: plain, pressed, "no source" |
| Gap | rows of 26 | "Nobody looked at", the thing | open (Let the Lead Look), "The Lead looks", then it joins the steps |
| Change that asks | the width of the thing's column, padding 10 12, under the row | Restore Certificates:Issuer?; Does, As, Stands, Undo; Not Now, the verb | waiting, one of several, prod without PIM (Activate in PIM…), the thing changed since, answered (one line, then gone) |
| Stopped command | 28 high | the command, "Not run" or "Stopped, 1 request seen", what it read instead | not run, stopped halfway |
| Record row | 30; 52 with a command | Read 31 times; Restored …; Not run | read, change, refused, stopped, files changed |
| Message box | 40 high | Write to the Lead about this step | empty, sent |
| How a read was answered | chips of 18 | "as at 10:47", "Shared with the Builder", "50 of 2,140" | fresh, shared, partial, limit reached |

**Several at once.** One thing: faces side by side in the order Lead, Builder, Tester, Reviewer. While he follows, only the one he follows is lit; the others keep the quiet mark. Everyone followed: the one that moved last is lit.
**A place that is not open** shows the face on its tool window button or tab, and nowhere else.
**Pace.** 30 reads a minute is not 30 steps. Calls to the same place within 4 s are one step ("Read 6 keys"); own files read in a row are one step ("Read 4 files"). So a trail counts **steps** and the record counts **reads**; every number says which it is.

## 4. The offer

- The Lead offers with the tool it has: `board_note` with `to_person`. One line in its prompt says when; no new tool. The IDE finds the step the note names and gives the card its Show Me; without a match the card has only its words.
- Only the Lead offers, and only for: the cause of something that fails; something that got worse since he last looked; an answer to what he asked. Never for a start, progress or an end: those stay as they are.
- A change that waits for him is not an offer. It uses the request dock and the thing.
- One card at a time. At most 4 an hour; what comes after waits and joins as one card. Four and the number behind them are ours to tune.
- It does not leave by itself. Dismiss puts it in Notifications, where Show Me stays.
- It follows the notification settings, with a row of its own: "Findings of the Lead": In the status bar, Only in Notifications, Off.

## 5. The tools, per place

One shape for all. **Takes** a thing and a question. **Gives back** short facts, `n of m`, and `more` when there is more: what the agent needs to go on, and nothing else. The IDE keeps `target`, `read at`, who, how long and what was shared or masked with the call, and does not send them. A second agent asking the same within 30 s gets the first answer. Every task has a budget of 600 reads an hour; at the limit the agent waits and he sees it, with Allow 600 More. Reads done again to keep a pinned question true count too, on a line of their own.

**Loaded on first use.** An agent starts with one line for each place (at most 90 characters: "Azure: search azure_ for logs, metrics, config, queues, pipeline runs. az does not run.") and the names of its tools. It gets a tool's description and schema when it searches for it, once per conversation. The product has this: Claude Code's tool search is on, and the IDE already marks which tools skip it (`core`, sent as `anthropic/alwaysLoad`). The change is to take that mark off the places. A stopped command names the tool to search for. An agent that has no tool search gets the lines and the tools of the places its task names; which agents those are is open (`TOKENS.md`).

| Place | Limit, all its tools | Up front |
| --- | --- | --- |
| Azure | 5,000 characters | no |
| Database | 7,500 | no |
| API requests | 10,700 | no |
| Browser | 9,500 | no |
| Terminal | 2,400 | yes |

A test holds each limit, as the design book does for its own tools. New tools go without `projectPath`. No description says that the user follows or sees something. The counts are in `TOKENS.md`: about 8,100 tokens less for every agent before its first word.

The target, as the IDE keeps it: `place / environment / thing / part`, then `n of m`, `read at`. Example: `config / nonprod / Certificates:Issuer / value`, 1 of 1, 10:48:12. ° = new.

### Azure

| Tool | Takes | Gives back | Lights |
| --- | --- | --- | --- |
| `azure_overview`° | environment | each part's state and since when | the node or the environment's row |
| `azure_read_alerts`° | environment, firing or a rule | rule, value, limit, since | the alert's row |
| `azure_read_app`° | app, revision, metric, from, to | the figures, the first bad minute | the span on the chart, the revision's row |
| `azure_query_logs`° | KQL, window; 100 rows, at most 1,000 | rows, count, cost in GB | the query and the rows |
| `azure_read_logs`° | app, revision, level, text, window; 50 lines | the lines, of how many | those lines |
| `azure_read_request`° | operation id | the hops with times and results | the hop |
| `azure_read_changes`° | environment, window | what changed, by which run and pull request | the entries |
| `azure_read_config`° | key or prefix, environments, history or not | value, or "a secret: name and dates only" | the cell; the history's rows |
| `azure_read_runs`° | pipeline or run, stage | state, stages, the log's lines that matter | the run, the stage, the log lines |
| `azure_read_queue`° | subscription | counts, message names, errors; never a body | the entity, the messages |
| `azure_read_server`° | server | slow queries, migrations, load | the query's or migration's row |
| `azure_read_resource`° | registry, Redis, storage, network, access or cost | that page's facts | the page's row or chart |
| `azure_propose_change`° | the change's name and its values | "asked", then his answer and the result | the thing it changes |

### Database

| Tool | Takes | Gives back | Lights |
| --- | --- | --- | --- |
| `list_database_connections`, `list_database_schemas`, `list_schema_objects`, `get_database_object_description` | connection, name | names, columns, keys | the row in the tree |
| `execute_sql_query` | connection, one read-only statement; 100 rows, at most 1,000, 30 s | rows, count, time; personal data masked | the statement and its rows, in the Database window |
| `propose_sql_change`° | statement, why, how many rows it will touch | his answer, then the count | the rows, before they change |

### Browser

| Tool | Takes | Gives back | Lights |
| --- | --- | --- | --- |
| the 13 browser tools | tab, element (`e12`) | the page's outline, or what the click did | that element, with the agent's pointer |
| `WebFetch`, `WebSearch` of the agent | address, words | text | nothing: a row in the record (ruling 4) |

### API requests

| Tool | Takes | Gives back | Lights |
| --- | --- | --- | --- |
| `list_endpoints`, `get_request_details` | filter, endpoint | methods, paths, bodies | the endpoint's row |
| `send_request`, `http_run_request` | environment, method, path, body | status, time, body; secrets masked | the request's row, then the field of the answer it names |
| `run_flow`, `plan_flows`, `propose_flow` | flow | each step's result | the step |

In prod every request asks first; in dev and nonprod every method but GET does. The local API takes any method without asking, and the record has it.

### Terminal

| Tool | Takes | Gives back | Lights |
| --- | --- | --- | --- |
| `terminal_run` | command, tab | its output, the exit code | the command and its output |
| `terminal_read` | tab, from line | lines, of how many | those lines |
| `run_command`, `run_tests`, `build_project`, `read_run_output` | configuration, filter | result, failures first | the failed test, the first error |

### Code

Files stay free: the agent's own reads need no tool. They join as one step, and the record counts them. `read_file`, `search_text`, `find_references`, `get_symbol_info`, `replace_in_file`, `apply_patch`, `create_new_file`, `open_file_in_editor` light the lines, as now.

### For every place

No tools. What three tools did in revision 2 is done like this:

| Need | How | Costs an agent |
| --- | --- | --- |
| "Where?" | The Lead answers in words. The IDE matches the thing it names to a step and puts Show Me under the answer | nothing |
| The offer | `board_note`, which the Lead has | the note, and one prompt line of about 120 characters |
| The sources of an answer | the steps since his question, listed by the IDE | nothing |
| Which step shows which sentence | **Name the Sources**, on his click, for one answer. The IDE sends the numbered steps, the Lead answers with numbers | one turn: about 340 tokens, and the conversation from the cache |

## 6. A side path, stopped

| What the agent tried | What it is told | What he sees |
| --- | --- | --- |
| `az`, `azd`, `kubectl` that reads | "Not run. Read these lines with azure_read_logs." The tool named is the one for that command | the command, Not run, Show Logs |
| `az` that changes | "Not run. Propose it with azure_propose_change." | the command, Not run; then the change on the thing |
| `psql`, `sqlcmd`, `mysql`, `redis-cli`, `mongosh` | "Not run. Ask ordersdb with execute_sql_query." | the command, Not run, Show the Query |
| `curl`, `wget`, `http` at an API of the project | the product's sentence, unchanged | the command, Not run, Show the Request |
| a script that calls one of these inside | the product's: "Your command was stopped: it sent GET … Send its requests with send_request instead, one by one, then go on." | the script, "Stopped, 1 request seen" |
| something with no tool | "Not run. The IDE has no tool for this. Tell the Lead what you need to know." | the command, Not run; the Lead decides, and he sees it in the record |
| a page or package on the web | nothing: it runs | a read in the record |

A stop is not an alarm: no news, no sound. It is a step in the trail, a row in the record, and a line in the terminal it came from. The same agent stopped three times for the same thing in one task: the Lead is told, not he.
Settings lists the stopped commands. One that is not ticked runs, and is recorded.
His own terminal is his. Nothing he types is stopped or recorded.

## 7. A change that asks

| Where | Asks | Needs |
| --- | --- | --- |
| His machine: local API, local container | no; it is recorded, with the files the agent changed | |
| dev, nonprod | yes | his own access |
| prod | yes | his role, activated in PIM |

1. It opens under the row it changes, on the page it is on. If he is elsewhere it waits in the request dock, and the tab carries the mark Waits for you. One question, two places, one count: answered in one, gone from the other.
2. Rows, in the order of the product's confirm: Does, Now, Costs, As, Stands, Watch, Undo; only those that apply. **Stands** is new: how long the question is good for ("until the key changes").
3. It never runs out by a clock. It goes out of date when the thing changes, and says so.
4. In prod the button is Activate in PIM… until his role is active; then the verb. No agent can activate it, and an active role never lets a change skip the question. One activation serves every change made while it lasts.
5. Several wait: "1 of 3" in the head, oldest first. There is no Accept All.
6. Not Now asks for a reason in one line, which he may leave empty. The Lead gets both.
7. Once it runs, his terminal tab shows the command, as now, and the record keeps the command, who asked, as whom, when, the result.

## 8. The record

"What the agents did" is a page in the Factory. By a task, an agent or a day; Everything, Reads, Changes, Stopped. Reads of one purpose are one row with a count and unfold into their steps. Changes and stopped commands are never folded. A row's detail says what it was for, how long it took, what was shared, and opens the place.
It is reached from a task's Activity, from the trail, and by name with ⇧⇧. Keep 30 days (a setting): the steps, the targets, the commands, and **what the tool returned for every step**, because the look back shows it as it was. It is masked before it is stored, exactly as he would have seen it; a secret's value and a message's body are never in it. Pictures of a walk stay as long. When the days are over a task's trail keeps its steps and counts, without the copies.

**What it cost** (`FollowCost`) is the task's Usage view, which exists, with one part added: By place. Tokens per agent are what the agents report, turn by turn. Tokens per tool are the product's own estimate from the size of the answer, and a place is the sum of its tools, so both say "about". A number the product does not have is left out, never 0. Picking a place shows a call twice: what the agent got, and what the IDE keeps with it.

- "Changed" is worked out when the trail is opened, for the steps in view, and says when it was checked. A database or a request is asked again only when he presses.
- The Lead names a stretch of steps in a long trail; he can rename it.
- What an agent changed on his machine is a row like the files it changed. It is not counted under Changes, which are the ones that asked.
- Attention (`FollowMapIdea`) counts reads, not time.

## 9. Actions

Existing ids and keys stay. ° = new.

| Action | Id | Key |
| --- | --- | --- |
| Follow (the switch) | `agents.toggleFollow` | ⌃⌥F · Alt+Shift+F11 |
| Who to Follow° | `factory.follow.who` | none; ⇧⇧ |
| Follow Everyone; Open Follow; Stop Following; Catch Up | `factory.follow.everyone`, `.open`, `.stop`, `.catchUp` | End for Catch Up |
| Previous Step, Next Step | `agents.followPreviousChange`, `agents.followNextChange` | ⌃⌥[ and ⌃⌥]; ← → in the trail |
| Take Over (today "Take the Lead") | `agents.togglePause` | ⌃⌥P · Alt+Shift+F2 |
| Write to the Lead | `factory.message` | ⌘L · Ctrl+L |
| Ask about this | `agents.askAboutSelection` | ⌥⌘I |
| Show Me° (the front offer) | `factory.follow.showFinding` | none; ⇧⇧ |
| Show What the Agents Did° | `factory.record.open` | none; ⇧⇧ |
| Replay° | `factory.follow.replay` | Space in the trail |
| Name the Sources° | `factory.follow.nameSources` | none |
| Let the Lead Look° | `factory.follow.look` | none |
| Answer the Next Change° | `factory.changes.next` | none; ⇧⇧ |
| Trace a Request (was "Follow a request") | the page's own | |

## 10. What the product must change, in order of need

| # | What | Who |
| --- | --- | --- |
| 1 | **Every agent gets the one path.** The Lead and members are refused the IDE's SQL, request and terminal tools today and told to use their own shell. Turn that round: the tools allowed, the shell stopped | engine |
| 2 | One form of target for every tool call (place, environment, thing, part, n of m, read at), worked out and kept by the IDE, not sent to the agent. Today a target is a path and a line, and the call's arguments are not recorded | backend |
| 3 | The Azure tools of part 5, on the reads the pages already have. No secret values, no bodies, whoever asks | backend, agent |
| 4 | `az`, `azd` and the database clients on the list of stopped commands, each naming its tool; the stop kept on disk with its task | engine, backend |
| 5 | Shared reads (30 s, with their time) and the budget per task | backend |
| 6 | Azure pages, the Database window, the terminal and the browser open **at** a target and light it | IDE |
| 7 | Azure, SQL, requests and terminal as steps of both Follows, in the real place | IDE |
| 8 | The quiet mark on tabs, tool window buttons, rows, cells, lines, charts | IDE |
| 9 | A queue of proposed changes: who asks, as whom, how long it stands, prod needs PIM; shown on the thing and in the dock | engine, IDE, backend |
| 10 | The offer: a prompt line for `board_note`, its limit, the step it names, a news card that waits for an answer, its settings row | agent, IDE |
| 11 | The steps of an answer under it; Name the Sources as one turn on his click; what nobody looked at, worked out from the parts of the environment and the steps | engine, IDE |
| 12 | The record: calls joined by task, agent and day, 30 days, with what each returned, masked. The Lead's own trail holds 500 steps today, under 20 minutes at 30 reads a minute; it needs 10,000 | backend, IDE |
| 13 | The Lead's face in the step line; the read band in the role's colour; commands coloured in the permission prompt and the confirm | IDE |
| 14 | Follow's message box and its M key write to the Lead | IDE |
| 15 | **Follow off by default.** It is on today (`followStore.ts:104`). The switch as a status item; Stop Following is the same switch; the Lead by default; both Follows behind the one switch | IDE |
| 16 | **What agents write only for his view, out**: the prompt that orders a caption before each step (`ide-agent/src/native/claude/mod.rs:2657`), the browser tools' `step` and `element`, and "the user follows it" in tool descriptions. The title of the call takes the caption's place, as it already does when there is none (`steps.ts:166`) | agent |
| 17 | **Tools held back**: `core` off the places (Azure, database, API, browser) and off the Game tools outside a game project; one line per place; a test for each limit | agent, backend |
| 18 | Tokens by place in the Usage view: the sum of the tools it already counts | IDE |

15 to 17 need none of the others and save the most: they can go first.

## 11. For the owner

**Open questions**

1. A Builder works in its own worktree. Which database, API and terminal does it get: the ones you have open, or its own? The boards use what the product gives today.
2. May an agent send a GET to nonprod by itself? The boards say yes: it is a read. In prod it asks.
3. How often is an offer welcome? Four an hour and 600 reads an hour are guesses, and settings.

**Rulings you may want to overrule**

1. Both Follows stay as they are; this round adds to them.
2. Live shows the real place in its own window; looking back shows it as it was at that minute.
3. Reading files needs no tool of the IDE. They are counted, not walked through one by one.
4. A plain read of a web page is not a side path. It is recorded.
5. Only the Lead is addressed. Follow may start on any agent, from Who works or from an Azure page; writing still goes to the Lead.
6. The offer obeys the notification settings and has its own row there. One at a time.
7. A change asks in two places, on the thing and in the dock, with one count.
8. On your own machine (local API, local container) an agent changes data without asking, and it is recorded. In dev and nonprod a change asks. In prod it asks and needs your role.
9. One activation of your prod role serves every change made while it lasts; each change still asks.
10. A hold the IDE puts on its own next step, like the one at 10:52, needs no asking. Releasing it is yours.
11. The look back keeps what the tools returned for every step, masked before it is stored. Pictures of a walk stay with it. All of it goes when the days in Settings are over (30).
12. Reads done again for a question you pinned count against the 600 an hour, on a line of their own.
13. While you have the page, the Tester goes on with checks that need no page.
14. A gap never holds back Approve. It is an open point above the button.
15. Have It Read Twice is offered on a sentence without a source and on a gap, not on every answer.
16. A command that is not ticked in Settings runs and is recorded. Only ticked ones are stopped.
17. "Follow" means following an agent. The page "Follow a request" becomes **Trace a Request**; "Take the Lead" becomes **Take Over**.
18. Every agent gets the one path. It stands first in part 10.
19. Commands are coloured in the confirm and the permission prompt as well.
20. Follow is a mode, off until you switch it on, with one switch in one place. It stays on until you switch it off.
21. Following costs an agent nothing, and an agent is not told that you follow. One thing you see today goes with it: the agent's own short "why" before each step in a plain session. The line shows what the call does instead.
22. No agent waits for your view. The one wait of today stays: a quarter of a second before an edit, while you follow.
23. The record and the quiet marks are always kept, also with Follow off. They cost no tokens.
24. The one path stays. A place's tools load when an agent first needs that place, and each place has a limit.
25. Sources are the steps listed under an answer. Which step shows which sentence is asked for, per answer, and says what it costs.
26. Tokens are shown per task, agent and place. Per place they are an estimate and say so.

**Choices of this design you may want to overrule**

- The switch is first in the status bar. The other place considered was the title bar, which is far from the step line.
- Follow is off again after a restart, so the IDE never moves your view on its first minute.
- Switching off leaves you where you are. In revision 2 the steps opened by themselves.
- When a worker you follow is done, Follow goes back to the Lead.
- While you follow in a real place you get the step line, not the team's Follow line. It is the one with Hold and the step buttons.
- The read band in code takes the agent's role colour in place of blue, so that two agents can be told apart.
- Show Me goes to the look back, not into Follow: the Lead has already moved on.
- A quiet mark cannot be clicked.
- There is no Accept All for changes.
- The Lead names a stretch of steps in a long trail; you can rename it.
