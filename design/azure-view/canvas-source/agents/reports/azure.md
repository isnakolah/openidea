# Report: the Azure pages

## Boards

| Board | Size | Holds | Tweaks, flags |
| --- | --- | --- | --- |
| `FollowMap` | 1440 × 1164 | System at 10:49. Quiet first: the Lead on Postgres, its face on App Configuration on its way out, a Builder (ORD-821) on Postgres too, the Tester on fe. Followed: the Lead's node is lit | `position`; `pos` `quiet` `follow`, `sel` 8 to 11, `held`, `away` |
| `FollowApp` | 1440 × 1270 | The api at 10:45, one step on one page: 10:41 to 10:45 on the 5xx chart, then the row of `r-0f3a2`, then replica `m7d2q` | `position`; `pos`, `sel` `span` `rev` `rep`, `held`, `away` |
| `FollowLogs` | 1440 × 1010 | Logs at 10:47: 50 of 2,140 lines lit, scrolled to `Source`, "as at 10:47", "Shared with the Builder". Step 5: the query and its one row | `position`; `pos`, `sel` 5 or 6, `held`, `away` |
| `FollowConfig` | 1440 × 1220 | App Configuration at 10:48: one value in one environment, its history, a key in all three, a secret's name and dates | `position`, `lit`; `pos`, `sel` 8, 9, `b2`, `b3`, `held`, `away` |
| `FollowRuns` | 1440 × 1050 | Pipelines at 10:49: the Nonprod stage of #51941 and 2 of the 7 lines of its log, then the Nonprod stage of #51938 | `position`; `pos`, `sel` `cfg` `api`, `held`, `away` |
| `FollowBus` | 1440 × 930 | Service Bus at 10:51: two dead letters, names and errors. The body is given to no agent | `position`; `pos`, `held`, `away` |
| `FollowMapIdea` | 1440 × 900 | Exploration: the map shaded by the number of reads for ORD-812, what nobody looked at, and the order of the 14 steps | `step` 1 to 14, `asked` |

Checked with the checkers in the default state and in the states above, and with a text dump of what is lit in each. Nobody has seen a render.

`FollowBus` is one more than the plan: Pipelines and Service Bus are two pages, and two whole pages do not fit one board. It has its name in the `fw_azure` row of `layout.py`.

## The product's, and new

- **The product's**: each board is the real page (`Azure`, `App`, `Logs`, `Config`, `Pipeline`, `ServiceBus`) with its own template and script. The map is the component `Map`, untouched.
- **New, from the kit**: the quiet mark, Follow, the held frame, the light with its flag, the step line, the status bar with its card, "as at" and "Shared with".
- **New here**: the four ideas below; "No value given" on the secret and "Not given to agents" on the body.
- **Changed on the page**: the page's clock stands at the minute of the step. The Lead's line says what it reads. The yellow message about the terminal is a card in the status bar. "Follow a request" is now "Trace a Request", because Follow means an agent. Log lines and commands are in colour and do not wrap.

## Ideas of mine

- **The way it came** (`FollowMap`, followed): the light's path from the node before is drawn along the map's own line.
- **A bar in parts** (`FollowApp`, `FollowRuns`): a step that reads several things on one page has one piece of the reading bar for each.
- **What it did not read** (`FollowLogs`): all 2,140 lines as a strip, with the 50 that were read lit at the end.
- **Attention** (`FollowMapIdea`): shade by reads, the unread parts plain with Let the Lead Look, and every step under the place it read.

## Where the kit or the design did not fit

- **Pipelines, Activity, files and dev are not on the map.** Step 10 lights the two rows of the Pipelines table under it. On the exploration they are only in the lists.
- **Four minutes on a chart of 105** are too narrow to see. While he follows, the charts of `FollowApp` show 10:25 to 10:45. That moves something in his view, against the rule; it goes back when he stops.
- **Hold is not a filled button**: each page has its own filled button already.
- **Stop Following and the step count lead to `FollowAzure`**, where the look back is drawn. I did not draw it seven times.
- **A flag sits above its target** and covers a little of the row before it.
- **The node's menu button** and the face share the corner of a node on hover.
- **`Map` still says "Follow a request"** in a tooltip. Not mine to edit.
- `Pipeline` gives 10:42 as the time prod was held; the facts say 10:52. My board uses 10:52.

## Facts added

- At 10:49 the Tester looks at fe, and a Builder on ORD-821 reads ordersdb.
- On `FollowConfig` that Builder reads `Certificates:RotationDays` in three environments and the name and dates of `ordersdb-connection`.
- `m7d2q` fails like `x2k4p`, so it is the revision and not one replica.
- The log lines have a shape: level, event, category, revision, route, source, status, duration. The newest 50 span about 9 seconds.
- The exploration counts 13 reads: step 4 was stopped and read nothing; step 1 counts for the api and for the bff's alert.

## Open questions

1. May a chart change its window while he follows, or should the light be a thin line on the whole day?
2. Can he follow a Builder from an Azure page, as `FollowConfig` shows, or only the Lead?
3. Does attention count reads, as drawn, or time?
