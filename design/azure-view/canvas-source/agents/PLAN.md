# Agents, followed: what exists

41 boards, all drawn, in the order of the canvas page (`FOLLOW_ROWS` in `../layout.py`). The design is `DESIGN.md`, its cost `TOKENS.md`, the parts `FOLLOWKIT.md`, the story `../FACTS.md`; flags are in the designers' reports in `reports/`.

## The parts

| Board | Size | Holds |
| --- | --- | --- |
| `FollowParts` | 1440 × 1880 | every part once, "the product's" or "new", in its states |

## A day followed, from start to end

| Board | Size | Holds |
| --- | --- | --- |
| `FollowMode` | 1440 × 976 | the switch: off, on, on while he looks around, and who is followed |
| `FollowCard` | 1440 × 800 | the factory board: who works, on what, at which place; quiet, a question, an offer |
| `FollowOffer` | 1440 × 1616 | the offer's life in seven frames: arrives, behind an error, three join, put right first, dismissed, found again, Show Me |
| `FollowAzure` | 1440 × 900 | the Lead on the 3.1% failures over seven Azure pages: his three positions |
| `FollowAcross` | 1440 × 1896 | one Follow through Logs, a file, a key, ordersdb, a request, the terminal and the page, then the look back |

## Each place: Azure

| Board | Size | Holds |
| --- | --- | --- |
| `FollowMap` | 1440 × 1164 | three agents on the system map; the Lead followed from node to node |
| `FollowApp` | 1440 × 1270 | one read, three things on one page: the span on the chart, the revision, the replica. The charts keep his range |
| `FollowLogs` | 1440 × 1010 | a query and 50 of 2,140 lines, with the strip of what was not read |
| `FollowConfig` | 1440 × 1220 | one value, its history, a key in three environments, a secret by name and dates only; a Builder followed |
| `FollowRuns` | 1440 × 1050 | two runs, their stage and two lines of the log; Next Step goes on to the dead letters |
| `FollowBus` | 1440 × 930 | two dead letters without their bodies |

## Each place: database and API requests

| Board | Size | Holds |
| --- | --- | --- |
| `FollowDatabase` | 1440 × 900 | the Lead's query on a tab of its own, 41 of 41 rows lit |
| `FollowRequest` | 1440 × 900 | one request, nonprod's 500 beside dev's 200, the field the Lead names |
| `FollowRequests` | 1440 × 900 | every request of the agents, by agent and task |

## Each place: browser and terminal

| Board | Size | Holds |
| --- | --- | --- |
| `FollowBrowser` | 1440 × 900 | the Tester's 16 steps in the page |
| `FollowBrowserTake` | 1440 × 900 | he takes the page and gives it back; the Tester goes on without it |
| `FollowTerminal` | 1440 × 900 | a failing test, 40 of 1,212 lines read |
| `FollowTerminalWork` | 1440 × 900 | his tabs, the Builder's, a run; a script stopped halfway |

## Asking and stopping

| Board | Size | Holds |
| --- | --- | --- |
| `FollowAsk` | 1440 × 1700 | a change from question to answer, and Not Now with a reason |
| `FollowSchema` | 1440 × 900 | a change to rows: asks in dev, a migration in nonprod, no question on his machine. An example |
| `FollowAskMany` | 1440 × 900 | six changes wait, one in prod, one out of date. 29 Dec |
| `FollowSidePath` | 1440 × 1236 | three commands that went around the tools |
| `FollowBusy` | 1440 × 980 | what reaches him of 1,726 reads. 29 Dec |

## Looking back, and the record

| Board | Size | Holds |
| --- | --- | --- |
| `FollowGap` | 1440 × 900 | what the Lead wrote, as it comes and with its sources named, and what nobody looked at |
| `FollowThen` | 1440 × 900 | a place as it was beside now, with what changed |
| `FollowTrail` | 1440 × 960 | a trail of 400 steps in named stretches |
| `FollowRecord` | 1440 × 1000 | what the agents did, by task, agent or day |
| `FollowCost` | 1440 × 900 | the tokens of ORD-812 by agent and place; a call as the agent got it, beside what the IDE keeps |
| `FollowDay` | 1440 × 1060 | one day of the agents |

## The rest of the IDE

| Board | Size | Holds |
| --- | --- | --- |
| `FollowLead` | 1440 × 960 | the Lead's window: it answers by pointing |
| `FollowTask` | 1440 × 1354 | the task's page, from `PrTask` |
| `FollowReview` | 1440 × 960 | the review window, from `PrWindow`: what was read, and the gap above Approve |
| `FollowSettings` | 1440 × 724 | the settings of all this |

## States

| Board | Size | Holds |
| --- | --- | --- |
| `FollowStates` | 1440 × 1200 | opening, nobody works, limit, no access, gone, too old, offline, no tool, a hole, nothing found |

## Explorations, all "what if"

| Board | Size | Holds |
| --- | --- | --- |
| `FollowMapIdea` | 1440 × 900 | the map shaded by reads |
| `FollowDataIdea` | 1440 × 900 | a question pinned to a row |
| `FollowWebIdea` | 1440 × 900 | a walk as a film |
| `FollowSplitIdea` | 1440 × 900 | following beside his own work |
| `FollowGapIdea` | 1440 × 900 | the same trouble read twice |
| `FollowWatchIdea` | 1440 × 760 | a watch left on a thing |

## Rebuilding

`FollowTask` is built from `PrTask` and `FollowReview` from `PrWindow` and `PrDesk`: when those change, these two follow. `FollowMode` takes two frames of `FollowAcross`. `FollowAcross` holds its own small copies of the place boards: a change on one of them is made there too. The sweep of the older Azure boards belongs to the lead of the Azure pages.
