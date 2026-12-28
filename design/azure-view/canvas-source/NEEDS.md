# What the app needs for these designs

Everything OpenIDEA must gain before the round 2 screens can be built. It replaces the round 1 board `Needs`.

- **From:** the designers' reports, `INTEGRATION.md`, `FACTS.md`, the old board, and `src/features/factory/azure/README.md`.
- **Today** says what exists, by name where the sources name it. "Nothing" means that no source and no command found covers it.
- **Size** is an estimate by the author of this file, not a plan: small (a screen part or one more read), medium (a new
  read with its page, or a hook into another feature), large (a new subsystem, or a protocol nobody has tried).
- `AZ/` is `src/features/factory/azure/`, `F/` is `src/features/`.

## 1. Read from Azure

| Need | Screens | Today | Size |
| --- | --- | --- | --- |
| **The past**: state, counts and lists as they were at a minute, for every page | all Azure pages | System has a rewind (`AZ/band/rewind.ts`: requests, dependencies and marks over 24 h). Other pages show only now | large |
| Changes from every source on one clock, with the diff of each | `Activity`, `Azure`, `Compare` | `azure_activity`, `azure_config_history`, `azure_incident_config_changes`, runs. Merged only in an incident (`AZ/incident/model.ts`) | medium |
| Suspects: the changes just before a failure, ranked and tested (before, in the stack, not in dev) | `Azure`, `Main`, `Activity`, `Alerts`, `Delivery`, `Compare` | Nothing | large |
| File and line of an exception, from its stack trace | `Editor`, `Journey`, `Logs`, `App` | Failures and traces (`azure_failures`, `azure_trace`), without a stack frame | medium |
| The last good trace of the same request | `Journey` | Traces one at a time. Finding the earlier good one: not named in the sources | small |
| The whole inventory with state, last change and month's cost per resource | `Resources` | `azure_overview`, `azure_cost_report`, `ide_azure::resources`; no page | medium |
| Heartbeats: 24 hours of state per thing, and the worst per kind | `Resources`, `Alerts` | Metrics per resource, no stored state | medium |
| Drift: live state against the infra files | `Environments`, `Editor`, `Resources`, `App`, `Cost` | Nothing reads the infra files | large |
| Compare any two sides: image, keys, flags, secret versions, scale, network, roles, migrations | `Compare` | Keys across environments (`azure_config_keys`); this machine against one (`AZ/local/diff.ts`) | large |
| What a release did: failures, latency and cost before and after a revision | `Delivery`, `Tools`, `Cost` | Metrics and revisions, not joined | medium |
| Network: virtual networks, subnets and free addresses, private endpoints, DNS zones, ingress addresses | `Network` | Nothing (`INTEGRATION.md`, 2.7) | large |
| A reachability test from this machine: name, route, port, role | `Network`, `States` | `azure_local_probe` tests local addresses only | medium |
| The same answer for an app or the pipelines, worked out from the rules and labelled so | `Network` | Nothing | large |
| Certificates and their expiry | `Upcoming`, `Access`, `Network`, `Config` | Nothing | small |
| Expiry of app registration secrets (the pipelines' client secret) | `Upcoming`, `Access` | Service connections (`ado_service_connections`), without dates | small |
| Azure Service Health | `States`, `Upcoming` | Nothing | small |
| Log growth and the day a workspace reaches its cap | `Upcoming`, `Environments` | Nothing | small |
| Migrations applied per environment | `Postgres`, `Compare`, `Delivery`, `Tools` | Nothing | medium |
| Postgres connections by client; a query's plan before and after | `Postgres` | Slow queries and server log (`azure_postgres_insights`) | medium |
| Redis: keys by prefix, slow commands. Needs a connection to the cache itself | `Redis` | Facts and metrics (`azure_redis`) | large |
| Redis: failover and patch times | `Redis` | Nothing | small |
| Storage: blobs by prefix, size and age. Needs the blob inventory turned on | `Storage` | Names and account metrics (`azure_storage`) | medium |
| Storage: lifecycle rules, whether they ran, a dry run of one | `Storage` | Nothing | medium |
| Role assignments on one resource, and "what can this identity do" | `Access`, `Storage`, `Config` | `azure_access_roles`, `azure_identities` | small |
| Messages still retrying, with the delivery count and when they die | `ServiceBus` | Counts and dead letters (`azure_service_bus`, `azure_bus_dead_letters`) | medium |
| Would a replay pass today | `ServiceBus` | Nothing; it follows from knowing the cause | medium |
| Findings with every image that has them, and where those run | `Registry` | `azure_registry_scans` (Defender), revisions. The screens say Trivy; pipeline scans are not read | medium |
| An alert rule's history, replayed with another limit | `Alerts`, `Logs` | One rule and its firings (`azure_alert_rule`); any query (`azure_query`) | medium |
| Log lines grouped by shape, new kinds first | `Logs` | `azure_app_logs`, `azure_query`; no grouping | medium |
| What went wrong and set nothing off | `Alerts` | Nothing | medium |
| Cost per 1,000 requests; what each saving would save | `Cost` | `azure_cost_report`, `azure_idle`; no prices are read | medium |
| A key that looks renamed (same value, same run) | `Config` | `azure_config_history`; no guess | small |

## 2. Read from Azure DevOps

| Need | Screens | Today | Size |
| --- | --- | --- | --- |
| Tests, coverage and artifacts of a run | `Pipeline`, `Delivery` | Runs, stages, logs, attempts, approvals. No test results | medium |
| Scan results from the pipeline (Trivy) | `Pipeline`, `Registry` | Nothing | medium |
| A stage judged after it lands, by how the app then behaves | `Pipeline`, `Delivery` | Runs and metrics, not joined | medium |
| Runs that shared the same minutes, on one clock | `Pipeline` | Run timelines (`ado_run_timeline`) | small |
| Commit to revision to environment ("is it live?") | `Editor`, `Everywhere`, `Delivery` | Delivery matches the last 50 runs of main by pull request or merge commit | medium |
| Change windows and freezes | `Upcoming`, `Delivery` | Nothing | small |
| Pull requests of any repository | `Delivery`, `Activity` | The tab keys on the first remote (`F/azure-devops/pr/actions.ts:19`) | small |

## 3. Changes the app makes

Each asks first, shows its command and runs in a terminal tab, as `AZ/parts/Confirm.tsx` does today.

| Need | Screens | Today | Size |
| --- | --- | --- | --- |
| The confirm says who is on it now, as whom it runs, and what to watch | all | Command, prod warning, undo | small |
| Fields in the confirm: branch, hours, reason, note, how long, one value; a list with a greyed part | `Pipeline`, `Alerts`, `Access`, `Config`, `Upcoming` | Separate dialogs; approvals take a note | medium |
| Changes greyed when the role is missing, with Activate in PIM… | all | A failed read offers it; changes do not | medium |
| **One menu on every live thing**, by right-click and Shift+F10 | all | No context menu in the Azure view; `showContextMenu` exists (`src/ui/Menu.tsx`) | large |
| Copy Name, Resource ID, az Command; Copy Link needs a link format | all | Three copies exist as buttons | small |
| Move Traffic… by dragging, with what it will do | `App` | `trafficSet`, with undo | small |
| Replay… through the project's own pipeline | `ServiceBus`, `Incident` | The app replays by itself (`azure_bus_replay`) | small |
| Replace… of a secret in several vaults, and of a client secret by federated sign-in | `Config`, `Upcoming`, `Access` | Nothing | medium |
| Storage rule: Fix the Rule… (a stopgap) | `Storage` | Nothing | small |
| Change Scale…, Raise Cap…, Edit Budget…, Turn On… / Turn Off… a flag, Turn Off Pipeline…, Remove Assignment…, Restart Cache… | `App`, `Upcoming`, `Cost`, `Compare`, `Access`, `Redis` | None of these builders is in `AZ/plans.ts` | medium |
| Drift closed either way: change Azure, or the file | `Environments`, `Editor` | Nothing | medium |
| Pause a pipeline as an incident's hold | `Incident` | Holds are factory waits only | small |
| Resolving keeps the holds; each has its own release | `Incident` | Resolving releases them all | small |
| Runbook steps that check themselves | `Incident` | Actions with owners | medium |
| Disconnect VPN; reads again on every page after connecting | `Network`, `States`, `Settings` | Connecting only (`azure_vpn_connect`), macOS only | small |
| Runs started with `az pipelines run` | `Pipeline`, `Azure`, `Ask` | `az rest`, so that no `az` extension is needed. See the questions | small |
| **Swap in my machine**: a switch the app being run reads, and a dev tunnel | `Local` | Nothing; an idea, and it needs changes in the project itself | large |
| Test each difference by replaying a request with one undone | `Compare` | One replay (`azure_replay_request`) | large |
| Run or debug with an environment's configuration | `Local`, `Tools`, `Journey` | Replay on My Machine | large |

## 4. IDE surfaces

### The view itself

| Need | Screens | Today | Size |
| --- | --- | --- | --- |
| Two more tabs, Resources and Logs; tabs that do not fit under More | all, `Narrow` | Six tabs and the gear (`AZ/store.ts`) | medium |
| Time as one control of the view: play, pause, drag, Back to Now | all Azure pages | The live clock and Pause; the rewind on System | large (see section 1) |
| Pages: Activity, Upcoming, Network, Compare, and fuller Redis and Storage | those | Redis and Storage show facts and metrics | large together |
| "Since you last looked", and Catch Me Up | `Azure`, `Resources` | Nothing keeps the time of the last look | small |
| A read that fails keeps its last answer, with its time | `States` | Way out and Details (`AZ/parts/Problem.tsx`) | medium |
| The band: several live tickets, pins, a filter; the chip's own menu | `Main` | One card at a time (`AZ/LiveBand.tsx`) | medium |
| Lands next: cards that reach a failing environment next | `Main` | Nothing | small |

### Editor

| Need | Screens | Today | Size |
| --- | --- | --- | --- |
| A Failing mark on the line that throws, with a hover card | `Editor` | Gutter lanes and hover contributions (`src/editor/api.ts`) | medium |
| A key's values per environment on hover; Find Usages from code to Azure and back | `Editor`, `Config` | The hooks (`CONTRIBUTED_HOVER`, `registerUsageProvider`); finding keys in code is missing | medium |
| A problem mark on a key that is empty where this branch deploys | `Editor` | `problemProviders` | medium |
| Is it live?: lens and blame text per commit | `Editor` | Lens and inline blame, without environments | medium |
| As it runs in dev, nonprod or prod: the file at the running revision | `Editor` | The diff viewer | medium |
| Lens over infra blocks and pipeline stages | `Editor` | Lens; Terraform and YAML are known, Bicep is not | large (needs drift) |
| Context actions on keys, failing lines and infra blocks | `Editor` | `intentionProviders` | medium |

### Search, status bar, notifications

| Need | Screens | Today | Size |
| --- | --- | --- | --- |
| An Azure tab in Search Everywhere, over one index of Azure things | `Everywhere` | Added tabs carry a title and a description only | medium |
| State mark, environment chip and a menu on a result row | `Everywhere` | Nothing | small |
| Sixteen more actions in Find Action | `Everywhere` | Four (`AZ/activate.ts`) | small |
| A status bar item with its popup, and a pinned number | `Everywhere` | `registerStatusItem`. Needs You does not count Azure | medium |
| A notification group Azure, one balloon per cause, and "Coming today" | `Everywhere` | Balloons and groups; Azure raises only the answer to a replay | medium |
| Alert Me When…: one-time, for this user, no Azure rule | menus | Nothing | medium |

### Tool windows

| Need | Screens | Today | Size |
| --- | --- | --- | --- |
| Terminal: the tab named by what it does, its end state, and a watch on the number it should fix | `Tools` | Every change opens a tab named Azure | medium |
| Database: Entra sign-in, the environment on the source, Add as Data Source… | `Tools`, `Postgres` | Tree, console and Read-only box; user and password only | large |
| Database: columns with personal data masked | `Tools` | Not named in the sources | medium |
| HTTP Client: send to an environment, Send to All, addresses from the ingress | `Tools`, `Journey` | A failed request rebuilt for this machine | medium |
| Debug: start with a breakpoint where it threw, then send the request; try another value for one run | `Tools`, `Journey` | The debugger; replay without it | large |
| Commit: a notice for an empty key or an applied migration | `Tools` | The slot (`registerCommitNotice`) | small, once the reads exist |
| Pull request: Where it runs, after the merge | `Tools` | Checks and policies | small |
| Links from a run to its YAML, commit, pull request and ticket | `Pipeline`, `Delivery` | The target actions exist; the links are missing (`INTEGRATION.md`, 2.4) | small |
| Links to the Azure and Azure DevOps portals open here | none drawn | `registerUrlHandler`, used by plugins only | small |

## 5. Settings

| Need | Screens | Today | Size |
| --- | --- | --- | --- |
| `[service_bus] replay_pipeline = "bus-dead-letters"` in `.openidea/azure.toml`. **The only proposed key**; empty means the app replays by itself | `Settings`, `ServiceBus` | The loader refuses unknown keys (`crates/ide-azure/src/config.rs`), so an older build would refuse the file | small |
| The form and the file side by side, linked line by line | `Settings` | The form; the file opens in the editor | medium |
| VPN connection, notices and quiet hours kept on this machine | `Settings` | Nothing for notices and quiet hours | small |
| What this sign-in can read, per environment | `Settings` | Each failed read says so on its page | medium |
| First run in three steps, one button at a time | `Settings`, `StatesEmpty` | First run asks for the CLI, the sign-in or the settings; Find Environments (`azure_discover`) | small |

## 6. The Lead

| Need | Screens | Today | Size |
| --- | --- | --- | --- |
| One line under the headline with a read and one action, on every page | all Azure pages | `AZ/parts/LeadNote.tsx`, one message | medium |
| A composer on the thing itself; two things quoted; parts struck out before sending | `Ask` | `askLeadAbout` opens the window with one quote; nothing goes out until the user sends it | medium |
| The answer kept on the thing, with its evidence as links | `Ask` | Answers live in the window | medium |
| Proposals as buttons that open the confirm | all | `LeadNote` holds buttons | small |
| Let the Lead Fix It with the trace, the file and the repro | `Azure`, `Local`, `Storage`, `Upcoming`, `Pipeline` | `agents.enqueue`; not wired from Azure as far as the sources say | medium |
| Its window closed at first, then remembered | all | It is a docked tool window | small |
| A guard on what it is handed: settings yes; secrets, Key Vault reference values and message bodies never | all | Secret values are never read; bodies never go to the Lead | small |

## 7. Round 1's list, and what became of it

- **Built since**, by the feature's README and the commands found: sign-in through the Azure CLI, metrics, traces, logs, activity,
  Container Apps, App Configuration, Key Vault names, Service Bus, Postgres, registry, alerts, PIM, cost; runs, logs and approvals;
  the Azure work view, the Delivery tab and the chip on cards. Settings went to `.openidea/azure.toml`, not `workflow.toml`.
- **Still open, and listed above:** Service Health, tests and artifacts, Entra sign-in for the Database, pull requests of any
  repository, portal links.
- **Still open, drawn by nobody:** an `@azure` context source for agents (`registerAgentContextSource`), an Azure tree in
  Services (`registerServiceProvider`), a trace id kept on requests sent to more than localhost.
- **Its rules still hold:** clicks stay in OpenIDEA, looking is free and changing asks, secret values never shown, state never by colour alone, one agent voice.

## 8. Questions left for the build

**Commands and requests nobody ran**

1. What does `az appconfig kv restore` print? The output in `Tools` is a sample.
2. Does that restore work with Contributor once the store's access keys are off? With Entra only it needs App Configuration
   Data Owner (`reports/res2.md`).
3. `az pipelines run` needs the Azure DevOps extension; the build chose `az rest` to avoid it. Which one?
4. The `devtunnel` commands on `Local` and `action=discard` on `Ask` are samples. The approval ids on `Pipeline` are placeholders.

**Numbers that are samples**

5. Prices: an alert rule at about $1.50 a month is from memory; the savings on `Cost` (such as the smaller Redis) come from the story's own figures.
6. What the slow query would do in prod is scaled up from nonprod. The app must call it an estimate.

**Behaviour to settle**

7. How far back can each page follow the time, and what does it cost in log queries? Some things have no history: size, keys in Redis, reachability.
8. `Compare` cannot test roles, scale or network by replaying, and shows "–" there. Is that enough?
9. Does changing prod need more than asking, such as a second person? Open since round 1.
10. How often to refresh, given that log queries cost more than metrics? Open since round 1.
11. PIM for Groups has not been tried end to end: does a tenant let that client ask for the scopes?
12. VPN on Windows and Linux: connecting is macOS only today.
13. Restructured navigation (two new tabs) needs a maintainer's decision under the contributor guide.
