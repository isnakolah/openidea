# Agents, followed: what the product has today

Read from the main checkout, branch `dogfood`, 27 December 2026. Nothing was run. Every `path:line` was checked to exist.
Aims are those of `BRIEF.md`. Part 12 says what was only inferred.

Paths are short:

| Short | Stands for |
| --- | --- |
| `AG/` | `src/features/agents/` |
| `AF/` | `src/features/agents/follow/` |
| `F/` | `src/features/factory/` |
| `FF/` | `src/features/factory/follow/` |
| `AZ/` | `src/features/factory/azure/` |
| `WB/` | `src/workbench/` |
| `KM/` | `src/platform/keymaps/` |
| `EN` | `src/platform/locales/text/en.json` |
| `H/` | `crates/ide-host/src/` |
| `MCP/` | `crates/ide-host/src/mcp/` |
| `IA/` | `crates/ide-agent/src/` |
| `IM/` | `crates/ide-mcp/src/` |
| `FE/` | `crates/ide-factory/src/` |
| `D/` | `design/` in the worktree `openidea-azure-designs` |

**Five facts to know first**

1. There are **two Follows**. One belongs to an agent session of this window (`AF/`), the other to the team (`FF/`). They share a name, an icon and one shortcut, and differ in parts, words, pace and memory.
2. **Members of the team, the Lead included, may not run a SQL query, send an API request or use the IDE's terminal** (`H/factory/permit.rs:309`). They are sent to their own shell. "One path" turns this round.
3. **No agent can read Azure.** There is no tool, no surface and no kind of step for it.
4. **The Lead's notes on the Azure pages are not written by the Lead.** The page makes the sentences from what it has read (part 4b).
5. A call can name **a file and one line**, nothing else. A row, a key, a revision or a log line has no name an agent, a highlight and a click could share.

## 1. Follow today

### 1a. The two Follows side by side

| | Session Follow (`AF/`) | Team Follow (`FF/`) |
| --- | --- | --- |
| Whom | One session of this window. Sessions of the team are left out: `AF/model.ts:154`, `AF/model.ts:163` | Everyone, the Lead, or a task: `H/factory/steps/model.rs:342` |
| Where it shows | In the real places: the file, the Run window, the browser tab. A frame around the panel: `AF/showStep.ts:55` | In its own tab with a rail, a stage and a foot: `FF/kind.ts:5`, `FF/FollowTab.tsx`, `FF/Rail.tsx`, `FF/Stage.tsx`, `FF/Foot.tsx` |
| Line under the work | `AF/StepLine.tsx:29` | `FF/FollowLine.tsx:40` |
| What a step is | Made in the window from the conversation: `AF/steps.ts:127` | Made and kept by the host: `H/factory/steps/model.rs:147` |
| Kinds | 12 places: `AF/steps.ts:10` | 12 kinds: `H/factory/steps/model.rs:58`. None for database, API request, terminal or Azure |
| Reads | Not steps: `AF/steps.ts:66`. A read only tints lines of the file already in front | Are steps, joined ("Read 4 files"): `H/factory/steps/model.rs:164` |
| Pace | At reading speed, by hand, or live: `AF/followStore.ts:31`, `AF/StepLine.tsx:57` | Live. A step stands 1.8 s, then it goes to the newest: `FF/pace.ts:4` |
| Memory | Snapshots of files in memory, 60 steps or 1 MB: `AF/snapshots.ts:19` | On disk per task: 2,000 steps, 40 MB of bodies. The Lead: 500 steps and 7 days: `H/factory/steps/store.rs:28`, `H/factory/steps/store.rs:37`, `H/factory/steps/store.rs:43` |
| Go to a time | No | Yes: `FF/store.ts:412` |
| Take over | "Take the Lead": the agent pauses at its next change: `AG/lead.ts:61`, `AG/pause.ts:37` | "Take Over the Page", "Take Over the Run", hold a member: `FF/Stage.tsx:117`, `FF/key.ts:48`. The Lead and the Committer can't be held: `FF/key.ts:45` |

`WB/contributions/follow.ts:7` is the seam between them (`Follower`): the shortcut goes to the team's Follow when that takes it, else to the session's.

### 1b. The parts of Session Follow

| Part | What it does | Where |
| --- | --- | --- |
| Step | First call, turn, place, title, why, calls, path, running. The title is the first sentence the agent said, the rest is the why | `AF/steps.ts:24`, `AF/steps.ts:113` |
| Joined calls | Neighbouring calls in find, database, API and browser are one step | `AF/steps.ts:96` |
| Reading time | 4 to 45 s: 280 ms a word, 750 ms a line | `AF/steps.ts:193` |
| Pacer | "The agent never moves the page": next, back, skip to now, go to a call | `AF/pacer.ts:1`, `AF/pacer.ts:28`, `AF/pacer.ts:60`, `AF/pacer.ts:72`, `AF/pacer.ts:80` |
| Holding | Typing, scrolling or a click holds the step. Typing in a file makes it "yours" | `AF/controller.ts:477`, `AF/controller.ts:493` |
| Spotlight | The step's lines lit in the live file; added and removed lines | `AF/editor.ts:123`, `AF/editor.ts:160`, `AF/editor.ts:150` |
| Agent's caret | A caret with a flag that has the agent's name | `AF/editor.ts:223` |
| Read band | 2 s on lines being read. Batched each 1.5 s, at most 4.5 s late | `AF/controller.ts:72`, `AF/followStore.ts:205`, `AF/readBatch.ts:6` |
| Written lines | Fresh 2 s, then unseen, seen after 1 s in view | `AF/ranges.ts:9`, `AF/ranges.ts:11`, `AF/ranges.ts:206` |
| File at a step | A tab "… at this step", before and after, when the file has moved on | `AF/showStep.ts:97` |
| Step page | A copy of a result: hits, or SQL and its rows | `AF/StepPage.tsx:17`, `AF/StepPage.tsx:67`, `AF/StepPage.tsx:126` |
| Count and list | "3 of 12"; opens the steps with their place | `AF/StepLine.tsx:122` |
| Quiet opening | Never takes the caret while the person types | `AF/showStep.ts:78` |

### 1c. What Follow shows per place, and how exact it is

| Place | Session Follow | Team Follow | How exact |
| --- | --- | --- | --- |
| Code | The file with the step's lines lit, or the file as it was: `AF/showStep.ts:97` | A picture of the lines or the diff; "Open the File" at the line: `FF/stepIn.ts:91` | **Lines, exact for edits** (found by their text: `AF/ranges.ts:89`). For a read: first line, and the range from the title: `AF/model.ts:38` |
| Page (Markdown, HTML) | The preview: `AF/showStep.ts:132`, `src/features/web/index.ts:187` | As a file | Whole page |
| Find | A Step page with the hits; the Find window is not used: `AF/found.ts:33` | Counted into a read, with its output | Each hit: file, line, text |
| Database | A Step page with the SQL and rows; **the Database window is not used**: `AF/found.ts:50`, `AF/StepPage.tsx:67` | Nothing of its own | The rows returned. Not lit in a table |
| Build | The Build window at that build: `src/features/build/index.ts:127` | Its output; "Open the Build Window": `FF/stepIn.ts:110` | One build |
| Run, tests | The run by command and time: `src/features/run/index.ts:1470` | Output, exit, tests; "Open the Checks": `FF/stepIn.ts:108` | One run |
| Terminal | Only shows the window: `AF/showStep.ts:27` | As a run | **The window** |
| API requests | Claude's Requests, by session and time: `src/features/http-client/api/activate.ts:235` | Nothing: refused for members | One request |
| Browser | The agent's tab as it is now: `src/features/browser/index.ts:597` | Address; a picture only from the Tester: `H/factory/steps/words.rs:500` | **The tab**, not the element, although the call names one |
| Debug | Only shows the window: `AF/showStep.ts:27` | Nothing of its own | The window |
| Commit | Only shows the window; the hand-over fills it (part 5) | The commits: `FF/stepIn.ts:113` | The window |
| Push | Nothing; the dialog is already open: `AF/showStep.ts:132` | Nothing of its own | None |
| **Azure** | Does not exist | Does not exist | None |

## 2. The agents' tools today

### 2a. What holds for all of them

| Fact | Where |
| --- | --- |
| One table of all tools: name, kind, path argument, line argument, title, surface | `IM/descriptors.rs:89`, `IM/descriptors.rs:125` |
| A target is a path and a line, nothing else | `IA/native/claude/tools.rs:115`, `IA/native/claude/tools.rs:119` |
| The path and line are kept only for read, edit, search, delete and move. Run Tests names a file and line, and they are dropped | `IA/native/claude/tools.rs:131` |
| Surfaces: no Azure | `IM/descriptors.rs:37` |
| The window learns of a call from its entry in the conversation: `locations`, `focus`, `surface`, output, times | `IA/model.rs:1094`, `IA/model.rs:1100`, `IA/model.rs:1119`, `IA/model.rs:1124`; set in `IA/timeline.rs:147`, `IA/timeline.rs:349` |
| Requests from host to window (confirm, open a file, browser, API, commit, push, stage a call) | `crates/ide-core/src/event.rs:61` |
| Each call is recorded: name, start, duration, wait for a yes, ok, size. **No arguments, no target, no count of what was read** | `MCP/mod.rs:615`, `IA/model.rs:1017` |
| No budget and no limit per minute was found for any tool. Limits are per call | `MCP/database.rs:12`, `MCP/terminal.rs:23` |
| No shared reads: a call reads anew and has no "as of". Only the Azure client keeps a read (15 s, 12 at a time) | `crates/ide-azure/src/client.rs:27`, `crates/ide-azure/src/client.rs:31` |

### 2b. Per place

"Target" says whether the result names something a highlight could use.

| Place | Tools | Asks for, gives back | Target | Left out on purpose |
| --- | --- | --- | --- | --- |
| Files, editor | `read_file`, `open_file_in_editor`, `replace_in_file`, `apply_patch`, `create_new_file` and others: `IM/descriptors.rs:127` to `IM/descriptors.rs:147` | Path and lines; text or a diff | **Yes**: path, line, text of the edit | |
| Search, insight | `search_text`, `find_references`, `get_symbol_info`, `check_files`: `IM/descriptors.rs:149` to `IM/descriptors.rs:160` | Words or a place; hits | **Yes**: file, line, text | |
| Build, run, tests | `build_project`, `run_command`, `run_tests`, `read_run_output`: `IM/descriptors.rs:162` to `IM/descriptors.rs:187` | Configuration or command; output, exit, problems | Partly: the run. Problems have file and line. No range of the output | |
| Terminal | `terminal_run`, `terminal_read`: `MCP/terminal.rs:37`, `MCP/terminal.rs:467` | Command; the last 20,000 characters, exit: `MCP/terminal.rs:30`, `MCP/terminal.rs:435`. Waits 60 s, at most 120: `MCP/terminal.rs:23` | Partly: the tab. Not which lines | Earlier output |
| Database | `list_database_connections`, `list_database_schemas`, `list_schema_objects`, `get_database_object_description`, `execute_sql_query`: `IM/descriptors.rs:209` to `IM/descriptors.rs:213` | One reading statement; columns, rows, "has more", time: `MCP/database.rs:482`, `MCP/database.rs:572`. 100 rows, at most 1,000, 30 s: `MCP/database.rs:12` | Partly: source, object, statement, rows by position. No row key | Address, host, user. **No tool writes** |
| API requests | `list_endpoints`, `get_request_details`, `send_request`, `run_flow`, `plan_flows`, `propose_flow`: `MCP/api.rs:13`, `MCP/api.rs:74` | Method, path, body, profile; status, time, body, id | **Yes**: the id of the request | Tokens, passwords, cookies, SQL values: `MCP/api.rs:63` |
| HTTP files | `http_list_requests`, `http_run_request`: `MCP/http.rs:32`, `MCP/http.rs:126` | File and index; answer up to 8,192 characters: `MCP/http.rs:9` | Partly: file and index | Request headers and body; addresses are masked: `MCP/http.rs:94` |
| Browser | 13 tools: `MCP/browser.rs:13` | Address, element, text; the page as text with a ref per element: `MCP/browser.rs:82` | **Yes**: the ref (`e12`) and the tab | Password fields are refused: `MCP/browser.rs:123` |
| Debugger | 13 tools: `IM/descriptors.rs:215` to `IM/descriptors.rs:227` | Session, frame, expression; values | Partly: file and line of a stop | |
| Git | `git_status`, `git_diff`, `prepare_commit`, `prepare_push`: `IM/descriptors.rs:189` to `IM/descriptors.rs:197` | Files, message; what the person did with it | Partly: files | No tool commits or pushes: `MCP/commit.rs:1`, `MCP/push.rs:1` |
| Jira | `jira_read_issue`, `jira_search`: `IM/descriptors.rs:141` | Key or JQL | Partly: the key. Surface "none" | |
| **Azure** | None | | | |

### 2c. Who may use what

| Who | What |
| --- | --- |
| A session of the owner, working through the IDE | Everything. The IDE's own confirm is **skipped**: the session's permission mode has judged the call: `MCP/tool.rs:141`. Browser and API tools never ask there: `IA/native/claude/mod.rs:2022` |
| A member of the team, the Lead included | IDE tools that read or search, and all of the browser and the game. The rest is refused (part 3): `H/factory/permit.rs:309`. So it may list tables and endpoints and read a terminal, but not query, send or run |
| A member in another repository than the factory's | The IDE's tools are switched off: `H/factory/runner.rs:2063` |
| Another agent program over MCP | Asked each time, in a dialog: `MCP/tool.rs:169` |

## 3. Side paths today

| Side path | Who | What happens | What the agent is told | What the person sees |
| --- | --- | --- | --- | --- |
| `curl`, `wget`, `http` at the project's **own local API** | A session, through the IDE's run and terminal tools: `MCP/run/agent_tools.rs:260`, `MCP/run/exec.rs:429`, `MCP/terminal.rs:373` | One request alone is **sent from the Endpoints window instead**: `MCP/api.rs:261` | "Not run as a command: sent from the Endpoints window, where the user follows it. Use send_request next time.": `src/features/http-client/api/tools.ts:446` | A row in Claude's Requests: the command, "Sent from Endpoints": `src/features/http-client/api/ui/AgentEditor.tsx:153` |
| Several requests in one command | The same | Refused | "Not run: requests to this project's API are sent with send_request, so the user can follow them …" (the same function) | The same row, "Not run" |
| A **script** that calls the API by itself | The same | The server's log is watched every 400 ms; the command is stopped: `src/features/http-client/api/upkeep.ts:372` | "Your command was stopped: it sent {METHOD} {path} to the project's API, where the user can't follow it. Send its requests with send_request instead, one by one, then go on.": `src/features/http-client/api/upkeep.ts:406` | "Stopped", and the number of requests seen |
| `curl` in the agent's own shell | A session with the shims on its path | Goes through the IDE; for `curl` and its like only local addresses. If the IDE does not answer, the real program runs: `IM/agent_exec.rs:40`, `IM/agent_exec.rs:46` | As above | As above |
| `az`, `kubectl`, `aws`, `gcloud`, `helm`, `terraform`, `ssh` | A member: `H/factory/permit.rs:122` | Refused, reads too | "{program} acts outside the project. If the task needs it, ask with board_access …": `H/factory/permit.rs:547`, `H/factory/permit.rs:483`. **It names no tool to use instead** | Nothing, unless the member then asks for access |
| The same | A session | **Runs**, after the session's own permission prompt. No shim | | The prompt, then a command in the trail |
| `psql`, `mysql`, `sqlcmd`, `mongosh`, `redis-cli`, `func`, `azd` | Anyone | **Not on the list**: runs as an unknown program: `H/factory/permit.rs:648` | | A command in the trail |
| `gh`, `glab` | A member | Reads run; the rest "acts on the repository's website": `H/factory/permit.rs:574` | The access text | Nothing |
| `curl` elsewhere | A member | Sending is refused ("It sends data to another computer"), **a plain read from any address runs**: `H/factory/permit.rs:607` | The access text | Nothing |
| Web Fetch, Web Search | A member | Allowed: `H/factory/permit.rs:296` | | A step |
| IDE tools that run or change | A member | Refused | "{tool} works in the person's own checkout. Use your own file and shell tools in {worktree}.": `H/factory/permit.rs:322`. **It sends the agent to the side path** | Nothing |
| `git commit`, `git push` | A session, in the project's repository | Refused by a git hook | "… Call prepare_commit with the message and the files; the user commits in the Commit window.": `MCP/run/git_guard.rs:110`, `MCP/run/git_guard.rs:120` | Nothing |
| Secrets: `.azure`, `.kube`, `.config/gh` | A member | Hidden from its processes: `H/factory/confine.rs:84`. The network is not closed | A read error | Nothing |

The hook that sees each call before it runs: for members it asks the factory about **every** call and refuses when nobody answers (`IM/agent_hook.rs:62`, `IM/agent_hook.rs:93`); for sessions it looks only at subagents and IDE tools, **not at Bash** (`IM/agent_hook.rs:29`, `IM/agent_hook.rs:145`).

What was caught is kept in memory only, the last 30, and cleared with the project: `src/features/http-client/api/agentRequests.ts:20`, `src/features/http-client/api/agentRequests.ts:94`, `src/features/http-client/api/agentRequests.ts:124`. A refusal by `permit` was not seen to be written down anywhere.

## 4. Azure for agents

### 4a. Reads that exist, as the tools an agent would need

All are commands of the window today (`H/ops/`). "Route" is where the page opens (`AZ/store.ts:78`).

| Page | Read | Command | Natural target | Can the page open on it today |
| --- | --- | --- | --- | --- |
| System | Every environment, app and resource | `H/ops/azure.rs:97` | Environment, resource id | The page only |
| System | Any log question (Kusto) | `H/ops/azure.rs:130`; saved ones `H/ops/azure_band.rs:12` | Statement, time window, rows | No |
| System | What changed | `H/ops/azure.rs:184` | Event id and time | No |
| App | Revisions, replicas, scaling, names of variables | `H/ops/azure.rs:107` | App, **revision** | App |
| App | Metrics | `H/ops/azure.rs:114` | Metric and **span of time** | App |
| App | Failures, grouped | `H/ops/azure.rs:154` | Problem, operation id | App |
| App | Log lines | `H/ops/azure_resources.rs:26` | **Lines by time, revision and replica**, of how many | App |
| Request | One trace | `H/ops/azure.rs:165` | Operation id, **step** | **The request** |
| Alerts | Fired alerts; a rule; silences | `H/ops/azure.rs:177`, `H/ops/azure_ops.rs:35`, `H/ops/azure_ops.rs:27` | Alert or rule id | The page only |
| Config | Keys across environments, secret-looking values masked; history | `H/ops/azure.rs:192`, `H/ops/azure.rs:199` | **Key, label, environment**, version | Environment |
| Config | Names and dates of secrets, never a value | `H/ops/azure.rs:213` | Name | Environment |
| Service Bus | Queues and topics; traffic | `H/ops/azure.rs:220`, `H/ops/azure_resources.rs:75` | Entity | Namespace |
| Service Bus | Dead letters | `H/ops/azure_resources.rs:48` | Sequence number | Namespace. **`bodies` must stay off for agents** |
| Postgres | Server, metrics; slow queries, logs | `H/ops/azure.rs:227`, `H/ops/azure_resources.rs:87` | Query id | Server |
| Registry | Repositories, tags, scans, signatures | `H/ops/azure_resources.rs:100`, `H/ops/azure_resources.rs:112`, `H/ops/azure_resources.rs:125`, `H/ops/azure_resources.rs:132` | Image and tag | Registry |
| Redis, Storage | Facts and metrics | `H/ops/azure_resources.rs:146`, `H/ops/azure_resources.rs:154` | Resource, metric | Resource |
| Pipelines | Runs, stages, a log by page, attempts, approvals | `H/ops/azure_devops.rs:341`, `H/ops/azure_devops.rs:355`, `H/ops/azure_ops.rs:100`, `H/ops/azure_ops.rs:116`, `H/ops/azure_devops.rs:380` | Run, stage, **log line** | Run |
| Access | Roles, identities, audit; PIM | `H/ops/azure_ops.rs:43`, `H/ops/azure_ops.rs:50`, `H/ops/azure_ops.rs:58`, `H/ops/azure.rs:241`, `H/ops/azure_pim.rs:24` | Role and scope, group | The page only |
| Cost | Cost, a report, idle things | `H/ops/azure.rs:248`, `H/ops/azure_ops.rs:79`, `H/ops/azure_ops.rs:93` | Resource, day | The page only |
| Incident | Incidents, changes of config | `H/ops/azure_incident.rs:41`, `H/ops/azure_incident.rs:64` | Incident id | **The incident** |
| Your machine | Local setup, a probe | `H/ops/azure_incident.rs:77`, `H/ops/azure_incident.rs:84` | Setting name | Environment, request |

Writes in the same files, which no read tool may reach: `H/ops/azure.rs:59`, `H/ops/azure.rs:90`, `H/ops/azure_band.rs:19`, `H/ops/azure_incident.rs:27`, `H/ops/azure_incident.rs:93`, `H/ops/azure_pim.rs:31`, `H/ops/azure_pim.rs:46`, `H/ops/azure_resources.rs:62`.

### 4b. The Lead on the Azure pages

| Fact | Where |
| --- | --- |
| `LeadNote` has the Lead's face and name, a time, "about …", the text, buttons, "Ask the Lead about this" | `AZ/parts/LeadNote.tsx:26` |
| It is used twice, and **both texts are put together by the page from what was read**. No agent wrote them and none was asked | `AZ/pages/SystemPage.tsx:266`, `AZ/DeliveryPage.tsx:259` |
| Its time is when the page was read | `AZ/pages/SystemPage.tsx:268` |
| "Ask the Lead about this" puts a quote over the message box. Nothing is sent before the person sends | `F/board/leadAsk.ts:15` |
| Every page has such a button and adds what is on it, as text | `AZ/pages/AppPage.tsx:154`, `AZ/pages/TracePage.tsx:127`, `AZ/pages/ConfigPage.tsx:409`, `AZ/ops/PagedLog.tsx:129` |
| No "Let the Lead Fix It" exists. The nearest is "Fix with Claude" in the news line, through `agents.enqueue`, to a **session** and not the Lead | `WB/StatusNews.tsx:171`, `AG/askBox/index.ts:41` |
| The rule in writing: secrets and message bodies never go to the Lead | `AZ/README.md:38`, `AZ/README.md:162` |

So a read with sources (aim 7) has nothing to stand on yet. The page's own sentences do have sources: it knows which app and alert each came from.

## 5. Changes that ask

| Change | Where it asks | Words | Exact command | On the thing |
| --- | --- | --- | --- | --- |
| A session's tool call | The dock over the message box: `AG/requests/PermissionRequest.tsx:20` | "{agent} is paused until you answer": `AG/requests/PermissionRequest.tsx:60`; Allow Once and others | Yes, plain text, **not coloured**: `AG/requests/PermissionRequest.tsx:66` | No |
| A new site in the browser | The dock, else over the tab: `src/features/browser/agentTools.ts:265` | "Open {site} in the browser?", "Allow once", "Always allow {site} in this project", "Don't allow, tell Claude why…" | The site and a reason | No |
| Another program over MCP | A dialog: `src/features/mcp/ConfirmDialog.tsx:7` | "{client} wants to run {subject}", Allow, **Deny is the default** | In the detail | No |
| A member needs access | A decision over the Lead's message box: `FE/engine/decide.rs:570` | "May I {action} {target}?", "It reaches you because …", "Allow for #{n} Only", "Decline" | The target as asked, matched exactly | No |
| A result; a pull request | The same place, and on the task: `FE/engine/decide.rs:269`, `FE/engine/decide.rs:392` | "… is ready. Keep it?", Keep, Ask for Changes, Stop; "… Open its pull request?" | What will happen, and proof | On the task |
| Commit | **The Commit window, filled in**: `MCP/commit.rs:20`, `src/features/vcs/agentCommit.ts:1` | Commit, Decline | The commit itself | **Yes** |
| Push | **The Push dialog, filled in**: `MCP/push.rs:45`, `src/features/vcs/agentPush.ts:24` | Push, or close | The push itself | **Yes** |
| A push with something like a secret | A question: `src/features/vcs/pushHold.ts:48` | "{file}, line {n} on the branch of {name} holds what looks like a secret." | The place | No |
| Azure, by the person | A dialog: `AZ/parts/Confirm.tsx:41`, `AZ/parts/Confirm.tsx:81` | The plan as title; "This changes prod."; "It runs in a terminal tab, as you, with this command:"; "To take it back:"; Cancel, Run in Terminal | **Yes**, and the way back: `AZ/plans.ts:10`. Not coloured | No |
| PIM for Groups | The same dialog for a request: `AZ/parts/Confirm.tsx:50`, `AZ/ops/PimGroups.tsx:125` | "Activate membership of {name} for {n} h"; "OpenIDEA sends this request as you, without a terminal:"; Send Request | **Yes**: method, address, body | No |
| A pipeline approval | **On the row**, then the dialog: `AZ/parts/Approval.tsx:31` | "Asked at …", "Can approve: …", Approve…, Reject… (needs a note) | In the dialog | **Half** |
| SQL that empties or drops, by the person | **A banner at the statement** in the console: `src/features/database/executionMarks.ts:338` | "Unsafe query: 'Drop' statement deletes the table with all its data": `src/features/database/sql/unsafe.ts:258` | The statement itself, coloured | **Yes** |
| SQL that writes, by an agent | Does not exist: only reading statements are taken: `MCP/database.rs:482` | | | |

What limits aim 10:

- **One Azure question at a time.** A second one answers the first with No: `AZ/parts/Confirm.tsx:44`. Six waiting changes would lose five.
- The Azure confirm does not say **who asks**, nor **as whom** by name, nor **until when** the access lasts. The end of a role is known: `crates/ide-azure/src/pim.rs:14`, `AZ/waits.ts:59`.
- "This changes prod." warns. Nothing checks for an active role first: `AZ/parts/Confirm.tsx:101`. Azure itself refuses, and then `AZ/parts/Problem.tsx:61` offers "Activate in PIM…".
- An agent has no way to propose an `AzPlan`; the plans are built in the window.

## 6. The record today

| What | Holds | Kept | Where |
| --- | --- | --- | --- |
| Conversation of a session | Each call with its input, output, times | With the session | `IA/model.rs:1094` |
| Steps of a task and of the Lead | Who, what, place, own words, result, body, some pictures; secrets masked | On disk, 1a | `H/factory/steps/model.rs:147`, `H/factory/steps/words.rs:153` |
| Activity of a task | Talk, Jira, pull request, decisions, history. **Not** calls | With the factory | `F/task/Activity.tsx:1` |
| Usage of a task | Every call on a timeline: tool, time, wait, failed. **Not** what it touched | With the factory | `F/task/UsageTrace.tsx:1`, `FE/model.rs:1867` |
| Usage of a session, and of all | Tools, skills, memory, a waterfall of turns; what is unused or slow | Computed | `AG/SessionUsageInspector.tsx:1`, `AG/WorkspaceObservabilityEditor.tsx:1` |
| What the Lead decided itself | What, why, before, after, undone | With the factory | `FE/model.rs:1476`, `FE/engine/decide.rs:894` |
| Access given | Who, action, target, why, until, answered by, used | With the factory | `FE/model.rs:1399`, `F/manage/AccessPage.tsx:1` |
| Claude's Requests | Requests and caught commands | **Memory only, 30** | `src/features/http-client/api/agentRequests.ts:20` |
| Azure's own activity | What Azure logged; by the signed-in person | In Azure | `H/ops/azure.rs:184` |
| News | Last 200 notifications | Memory | `WB/notificationStore.ts:242` |

**Missing for "what did the agents do today, and where":**

1. One list. Sessions and the team are recorded apart, by task and never by day.
2. The thing that was read, beyond file and line.
3. Stopped side paths, kept.
4. Who a change ran as. An `az` command in the terminal runs as the person, and nothing links it to who proposed it.
5. A state of the place at that minute. A step keeps text and at times a picture; Azure pages can go back only for the system map: `AZ/band/rewind.ts`.
6. The Lead's list ends after 7 days or 500 steps. At thirty reads a minute that is **under twenty minutes** if each read is a step of its own.

## 7. Presence today

| Mark | Where |
| --- | --- |
| Faces: flag leads, hammer builds, point on a line commits, flask tests, eye reviews. Designer, Architect and Specialist have no colour | `src/ui/RoleFace.tsx:9`, `src/ui/RoleFace.tsx:29` |
| Role colours (dark): Lead `#b3ae60`, Builder `#2aa395`, Tester `--success`, Reviewer `#c77dbb` | `src/styles/tokens.css:193` to `src/styles/tokens.css:196` |
| Colour of a session's agent: Claude `#d97757`, others `#dfe1e5` | `src/styles/tokens.css:189`, `AF/model.ts:181` |
| File in the Project view and on its tab: "{agent} is editing", "Changed by {agent}". **Edits only, sessions only** | `AF/controller.ts:99`, `AF/controller.ts:121` |
| Gutter: "Changed by {agent}" | `AF/editor.ts:292` |
| The store any feature can put a colour, badge or tooltip for a **path** in | `WB/contributions/fileDecorations.ts:78` |
| Agents window, on the right, 400 wide. The Lead has a row | `AG/index.ts:357`, `F/place/source.tsx:100` |
| Session: spinner while busy, then a dot when something waits | `AG/TaskStatusMark.tsx:10` |
| Board card: face of who has it, what it does now, Follow on hover | `F/board/Card.tsx:232`, `F/board/Card.tsx:289`, `F/board/Card.tsx:158` |
| Browser: a pointer in Claude's colour; Take Over, Hand Back | `src/features/browser/store.ts:515`, `src/features/browser/index.ts:498`, `src/features/browser/index.ts:635` |
| Everyone: the newest step of each member with work | `H/factory/steps/model.rs:359` |

Nothing marks **a read**, a tool window's stripe, a row, a cell or a chart, nor two agents on one thing. The Tester's colour is the colour of success, so a Tester's mark on a healthy row can't be told from the state.

## 8. News and offers today

| Fact | Where |
| --- | --- |
| One line in the status bar, one item at a time, where the file's path is | `WB/StatusNews.tsx:1` |
| An item: level, title, body, actions; one is shown, Undo first | `WB/contributions/shellServices.ts:38`, `WB/StatusNews.tsx:327` |
| A **place** can only be a problem in a file: path, line, message | `WB/contributions/shellServices.ts:28` |
| Clicking the words opens the file, else the Notifications window | `WB/StatusNews.tsx:204` |
| Order: errors, warnings, then newest. "2 of 5" steps through | `WB/newsModel.ts:32` |
| Info leaves after 8 s, with Undo after 12 s; a warning or error stays. Time stops under the pointer and in an inactive window | `WB/notificationStore.ts:230`, `WB/notificationStore.ts:235`, `WB/StatusNews.tsx:90` |
| The same `key` takes the place of the earlier one | `WB/contributions/shellServices.ts:54` |
| "Don't Show Again" by key or title; groups in Settings | `WB/notificationStore.ts:74`, `WB/notificationStore.ts:42` |
| The only limits: 20 problems of one notification, 200 kept. **No limit per hour, no list of what was offered** | `WB/newsModel.ts:11`, `WB/notificationStore.ts:242` |
| Features and plugins raise news. The factory tells each thing once, also across restarts | `F/board/notify.ts:31` |
| **No tool lets an agent raise news.** The Lead reaches the person by a message or a decision | `IM/descriptors.rs:125` |

An offer is of level info and would leave after 8 seconds. It needs a longer life or a place to be found again.

## 9. Related designs

The two `design/` folders are the same for all of these; `azure-view` is newer in the worktree and only there has `canvas-source`.

| Design | Decides about following |
| --- | --- |
| `D/follow-and-handover/project/` (`Main`, `Surfaces`, `Handover`, `Switch`, `Reading`, `Page*`) | Every place can be followed. Looking around stops nothing; touching a thing makes that thing yours; leading stops the agent. One step, hand back with a note. Database, Find, Terminal and API have a page each, in the real window's look |
| `D/claude-live-session/project/Boundary.dc.html` | "Nothing changes or runs outside the IDE." The agent keeps its own tools for reading; what edits or runs is an IDE tool |
| `D/agent-workbench/other-screens/` (`Trace`, `MissionControl`) | A run as lanes of time per agent, a selected span, a step's detail. **Not on the canvas**, not built as drawn |
| `D/chat-request-dock/project/` | Questions queue over the message box: "1 of 4 answered", next waiting, change an answer |
| `D/recent-sessions/project/NotifyRules.dc.html` | News: speak, mention, show, keep, drop. Nothing over the code, never the focus. "Worth knowing, no hurry": the bell only |
| `D/software-factory/design-interaction-notes.md:78`, `D/software-factory/design-interaction-notes.md:104` | A handoff offers "Follow {person}" once, then stays in the conversation. The caret never moves |
| `D/azure-view/canvas-source/INTEGRATION.md:440` to `D/azure-view/canvas-source/INTEGRATION.md:447` | What the Lead may be given and may propose. "It may not run a change, approve or reject, activate a role." One line under the headline |
| `D/azure-view/canvas-source/KIT.md:611` | The time control: each fact has a minute, a page compares |
| `D/azure-view/canvas-source/popups/STANDARD.md`, parts 3.4 and 3.8 (still being edited, so no lines) | Code in confirms is coloured. No Ask line in confirms or news |
| The same, part 3.10 | News: a card of 24 by 480 in the bar, one action, worst first; a new one goes **behind** the front page; information goes after 8 s. An offer behind two warnings may leave unseen |
| The same, part 3.12 | A minimized thread: one line, 24 high |
| `D/azure-view/canvas-source/review/DESIGN.md:78` | In the review of a plain session the box speaks to that session's agent; else to the Lead |
| `D/azure-view/canvas-source/FACTS.md` | The story and its names |

**Contradictions to settle**

| # | Between | About |
| --- | --- | --- |
| 1 | `claude-live-session` and the brief | There the agent's own reads are free and "no window moves". The brief sends reads through the IDE too |
| 2 | `follow-and-handover` and the code | Drawn: the Database, Find and API windows. Built: a Step page with a copy |
| 3 | `follow-and-handover` and the brief | There one initial leads or follows. The brief has a Lead with workers who can't be addressed. Team Follow's `M` writes to the followed member today: `FF/FollowTab.tsx:102`, `FF/stepIn.ts:25` |
| 4 | `NotifyRules` and the brief | "No hurry" goes to the bell only. An offer goes in the line |
| 5 | `chat-request-dock` and the brief | Questions over the message box, or on the thing. Both need one count |
| 6 | `INTEGRATION.md` and the code | "One message of the Lead": today the page writes it |
| 7 | `STANDARD.md` and the code | Commands coloured; the confirm and the prompt show plain text |
| 8 | "Follow a request" on Azure's trace page and Follow | One word for two things: `D/azure-view/canvas-source/KIT.md:885` |

## 10. Words, ids and keys to reuse

| Words | Id | macOS | Windows | Where |
| --- | --- | --- | --- | --- |
| Follow | `agents.toggleFollow` | ⌃⌥F | Alt+Shift+F11 | `AF/index.ts:65`, `KM/intellij-macos.ts:595`, `KM/intellij-windows.ts:603` |
| Take or Hand Back the Lead | `agents.togglePause` | ⌃⌥P | Alt+Shift+F2 | `AG/lead.ts:61`, `KM/intellij-macos.ts:596`, `KM/intellij-windows.ts:604` |
| Previous Step | `agents.followPreviousChange` | ⌃⌥[ | none | `AF/index.ts:109`, `KM/intellij-macos.ts:598` |
| Next Step | `agents.followNextChange` | ⌃⌥] | none | `AF/index.ts:119`, `KM/intellij-macos.ts:599` |
| One Agent Step | `agents.stepAgent` | | | `AG/lead.ts:83` |
| Follow (team; a task, the Lead) | `factory.follow.open` | as Follow | as Follow | `FF/activate.ts:34` |
| Follow Everyone | `factory.follow.everyone` | | | `FF/activate.ts:53` |
| Stop Following | `factory.follow.stop` | | | `FF/activate.ts:63` |
| Catch Up | `factory.follow.catchUp` | End, in the tab | End | `FF/activate.ts:71` |
| Write to the Lead | `factory.message` | ⌘L | Ctrl+L | `F/board/activate.ts:322`, `KM/intellij-macos.ts:580` |
| Ask about the selection | `agents.askAboutSelection` | ⌥⌘I | none | `KM/intellij-macos.ts:571`, `KM/intellij-windows.ts:608` |
| Claude's Requests | `http.agentRequests` | | | `src/features/http-client/api/activate.ts:243` |
| Edit There | `factory.task.worktree` | | | `F/task/activate.ts:154`, `F/task/menu.ts:78` |

In the Follow tab: Esc back, 0 everyone, 1 to 9 a member, ← → steps, End now, M write, Space hold (`FF/FollowTab.tsx:102`).

Words without an action of their own (`EN`):

| Words | Line |
| --- | --- |
| Hand Back, Give It Back, Go Back, Continue, Hold, Skip to Now | `EN:13111` to `EN:13118` |
| Take the Lead, Hide the Steps | `EN:13123`, `EN:13124` |
| Take Over; Take Over the Page: …; Take Over the Run: … | `EN:10146`, `EN:17030`, `EN:17031` |
| Hand It Back | `EN:17099` |
| Take a Look, Close the Look, Open Follow | `EN:17087` to `EN:17089` |
| Back to My Work; … and keep following | `EN:17036`, `EN:17035` |
| Back to Your Files | `EN:13323` |
| Ask the Lead about this | `EN:926` |
| Activate in PIM…; Run in Terminal | `EN:18642`, `EN:8605` |
| Allow, Allow Once, Allow for This Session, Deny | `EN:686`, `EN:687`, `EN:693`, `EN:2952` |

**"Show in Conversation" does not exist** in the text catalog. "Hand Back", "Hand It Back" and "Give It Back" are three phrases for one act; "Take the Lead" and "Take Over" are two. "The Lead" is also a person of the team: "Take the Lead" reads badly beside the Lead.

## 11. Gaps and openings

### Gaps

| # | Aim | The code can't | Who must gain it |
| --- | --- | --- | --- |
| 1 | 1, 5 | Name a target other than a file and a line. Needs one form for all: place, thing, part, "of how many", read at | Backend, IDE |
| 2 | 1 | Let the team use the one path: `permit.rs` refuses SQL, requests and the terminal for members | Engine |
| 3 | 1 | Read Azure as an agent: no tool, surface, place or kind of step | Backend, agent |
| 4 | 1, 12 | Share a read between person and agents with one "as of"; keep a budget | Backend |
| 5 | 2 | Stop `az` and database clients for sessions; catch database clients for members; name the tool to use instead | Backend, engine |
| 6 | 2, 11 | Keep what was stopped, and show the person a refusal at all | Backend, IDE |
| 7 | 3 | Mark a read, a stripe, a row, a cell, a chart; stack several agents | IDE |
| 8 | 4 | Let the Lead raise an offer with a place; limit how often; keep offers to find again | Agent, IDE |
| 9 | 5 | One Follow: two sets of parts, words and paces | IDE |
| 10 | 5 | Open a place **at** a target: the Azure routes know the page, not the revision, key, log line or time (`AZ/store.ts:53`) | IDE |
| 11 | 5 | Follow reads in a session: they are not steps | IDE |
| 12 | 6 | Show a place as it was: only files (memory), pictures from the Tester and the system map have a past | Backend, IDE |
| 13 | 6, 11 | Join trails by agent and by day | Backend |
| 14 | 7 | Tie a sentence of the Lead to a step. A message has no sources | Agent, engine |
| 15 | 8 | Say what nobody looked at. It needs the list of what there is and the list of targets read | Engine |
| 16 | 9 | Let the Lead point. Pointing at the Lead exists as a text quote, without a target | IDE, agent |
| 17 | 10 | Take a proposed change from an agent; queue several; say who, as whom, until when; require the person's PIM for prod | Engine, IDE, backend |
| 18 | 10 | Write to a database at an agent's request: no tool | Backend |
| 19 | 12 | Keep the Lead's trail through a long investigation: 500 steps | Backend |
| 20 | 13 | Light part of a terminal's output, a table's rows in the Database window, an element in the page | IDE |

### Openings

| # | What the design can lean on | Where |
| --- | --- | --- |
| 1 | A trail on disk with ids that are never reused, masked secrets, and going to a time | `H/factory/steps/store.rs:28`, `FF/store.ts:412` |
| 2 | The redirect that **answers**: the command isn't run, the request is, and the agent gets its result. The pattern for `az` and `psql` | `MCP/api.rs:261` |
| 3 | A caught row with its state | `src/features/http-client/api/ui/AgentEditor.tsx:153` |
| 4 | One table of tools with a surface each: an Azure surface and a target start there | `IM/descriptors.rs:89` |
| 5 | Every Azure read exists, is masked, shares its request for 15 s | `crates/ide-azure/src/client.rs:27` |
| 6 | Changes are pure plans: exact command, summary, way back | `AZ/plans.ts:10` |
| 7 | The gate sees every call of every member before it runs | `IM/agent_hook.rs:62`, `H/factory/permit.rs:219` |
| 8 | Hand-overs that stand on the thing: Commit, Push, the SQL banner | `src/features/vcs/agentCommit.ts:1`, `src/features/database/executionMarks.ts:338` |
| 9 | The spotlight, the read band and reading time are built and tested in code | `AF/editor.ts:123`, `AF/followStore.ts:205` |
| 10 | The seam for followers and the frame around a panel | `WB/contributions/follow.ts:7`, `AF/showStep.ts:55` |
| 11 | "Take a Look": see the agent's place without leaving one's own | `FF/FollowLine.tsx:91` |
| 12 | News with an action, one per key, told once | `F/board/notify.ts:31` |
| 13 | A store for marks on paths, ready to be widened | `WB/contributions/fileDecorations.ts:78` |
| 14 | The browser: refs per element, an agent's pointer, take over and hand back | `MCP/browser.rs:82`, `src/features/browser/store.ts:515` |
| 15 | Azure waits in the row over the Lead's message box; they can be put off | `AZ/waits.ts:29` |

### Questions only the owner or a maintainer can settle

1. Members work in their own worktree. Which database, API and terminal does "the IDE's tool" mean for a Builder there?
2. Do agents' own file reads (`Read`, `Grep`) go through the IDE too, or is recording them enough, as it is now?
3. Is a plain web read (`curl` of a public page, Web Fetch) a side path?

## 12. Not verified

- Nothing was built or run. How things look and feel is read from code and texts.
- That members have the IDE's tools: inferred from `H/factory/permit.rs:309` and `H/factory/runner.rs:2063`. Not seen in a live session.
- "No budget" and "a refusal is written nowhere": searched for and not found. Not proof.
- How `az` behaves for a member that was granted it: its sign-in folder is hidden, so it probably has no sign-in. Not tried.
- That a session's `az` runs after its prompt: from the hook and the list of shims, not tried.
- "Under twenty minutes" in part 6 counts each read as a step; the host joins neighbours, so it may be longer.
- The Lead was taken to be a member like the others in `permit`. Its exceptions there are for a pause.
- PIM for Groups is itself not tried end to end, says `AZ/README.md:125`.
- Agents other than Claude Code: the shims, hooks and `focus` were read for Claude only.
- Of the tool modules, API, HTTP, database, browser, terminal, commit and push were read; the others only in the table of descriptors.
- The designs were read as text without layout, and `work-board`, `browser-tabs` and `api-testing` were not opened.
- Remote development: whether steps, marks and stopped side paths reach the window the same way.
