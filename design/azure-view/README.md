# Azure view

The Azure view inside the factory board: a project's whole system as it runs in Azure, and what an engineer does with it, without
leaving OpenIDEA. Round 1 drew it and most of that was built; round 2 reworks every screen and adds the missing ones.

**The canvas** has two pages:

- **Live in the board**: the Azure view, the screens below.
- **Popups**: the rework of every popup in the IDE. It has its own brief, [`canvas-source/popups/BRIEF.md`](canvas-source/popups/BRIEF.md).

What was built from round 1, and what was decided on the way, is in
[`src/features/factory/azure/README.md`](../../src/features/factory/azure/README.md).

## The story every screen tells

It is one morning in one system, Orders. The time is 10:58 on 26 December.

1. ORD-812 is merged, and at 10:41 the api's new revision `r-0f3a2` goes live in nonprod. Since then 3.1% of its requests fail, 212 so far.
2. The cause is one empty key, `Certificates:Issuer`, which run #51941 emptied at 10:37 from PR 8837. Dev and prod keep theirs.
3. Two messages are dead-lettered, 4 alerts from 3 rules fire, and 4 things wait for the user.
4. The Lead holds the api's promotion to prod. Putting the key back fixes nonprod now, but the next config run empties it again until the file is fixed.
5. The user can change nonprod until 12:40, through PIM, and dev at any time. Prod needs a role and an approval.

All facts, times and numbers are in [`canvas-source/FACTS.md`](canvas-source/FACTS.md). Names of apps, resources, groups and tickets are sample data.

## The screens

Each is `project/<Name>.dc.html`, in the rows of the canvas. `Main` is the entry screen.

| Screen | What it shows |
| --- | --- |
| **The system, live** | |
| `Main`, `MainVolume` | The factory board with the live Azure band; the same with many tickets live |
| `Azure`, `AzurePast` | System: the whole system on a map; the same at 10:36, with a suspect's menu open |
| `Environments` | Every environment, the gates between them, and drift from the repo |
| `Journey` | One request followed through Azure |
| `Activity` | Who changed what, and when |
| **Run and react** | |
| `Pipeline` | Pipelines and their runs, native in the IDE |
| `Alerts` | What fires, and the rules behind it |
| `Incident` | What happened, what was tried, what is next |
| `Logs` | Ask the logs, in words or KQL |
| `Delivery` | A ticket's way to prod: runs, gates, quality, where it runs |
| **Each resource, one page** | |
| `Resources` | Everything the system has |
| `App` | A Container App: revisions, traffic, replicas, log |
| `Postgres` | The database server: slow queries, migrations |
| `ServiceBus` | Topics, queues, dead letters |
| `Config` | Configuration keys across environments, and secrets by name |
| `Registry` | Images, findings, clean-up |
| `Redis` | The cache, healthy and quiet |
| `Storage` | Containers, growth, and a rule that never ran |
| `Network` | What reaches what, and why not |
| **Access, cost, settings** | |
| `Access` | PIM roles, groups, and who can do what |
| `Cost` | Spend, forecast, what to save |
| `Settings` | `azure.toml` as a form and a file, and first run |
| `Local` | Your machine and nonprod |
| `Upcoming` | What will hurt in the coming 30 days |
| **Part of the IDE** | |
| `Ask` | Ask the Lead about anything live; the catalogue of context actions |
| `Compare` | Compare anything with anything |
| `Editor` | Azure in the editor |
| `Everywhere` | Azure in search, the status bar and notifications |
| `Tools` | Azure in the tool windows |
| **Every state** | |
| `States` | Failed reads, paused, the past |
| `StatesEmpty` | Empty, first run, reading, a lot |
| `Narrow` | The view in a small window |
| **Explorations** | |
| `AzureIdea` | The system as lanes of time |
| **Islands Light** | |
| `AzureLight`, `ResourcesLight`, `AppLight`, `ConfigLight`, `PipelineLight`, `IncidentLight`, `EditorLight`, `EverywhereLight` | Those screens in the light theme. Every other screen has it too, as its `theme` tweak |
| **The parts** | |
| `Map` | The system map, imported by `Azure`, `Main`, `Ask` and `Narrow` |
| `Signals` | The kit's parts, in both themes |

`project/canvas.json` says where they sit. `layout.py` writes it.

## Working on it

The canvas is updated from these files, so change them here first. Read the documents in `canvas-source/` in this order:

1. [`BRIEF.md`](canvas-source/BRIEF.md): the direction, and the hard rules of the format.
2. [`PLAN.md`](canvas-source/PLAN.md): what each screen is for.
3. [`FACTS.md`](canvas-source/FACTS.md): the story, settled. A screen that says otherwise is wrong.
4. [`KIT.md`](canvas-source/KIT.md): the style, the parts and the script blocks to paste.
5. [`INTEGRATION.md`](canvas-source/INTEGRATION.md): what OpenIDEA has, and the menu of each kind of thing.
6. [`REVIEW.md`](canvas-source/REVIEW.md): what changed and why, and what nobody has seen rendered yet.
7. [`NEEDS.md`](canvas-source/NEEDS.md): what the app must gain to build it.

After a change, from the repo root:

```sh
node design/azure-view/canvas-source/check.mjs           # the screens' source; see canvas-source/README.md
python3 design/azure-view/canvas-source/wrappers.py      # the Light boards, MainVolume and AzurePast follow the screen they show
python3 design/azure-view/canvas-source/layout.py        # canvas.json: sizes, titles, rows
```

The screens need the Design canvas runtime (`support.js`) to be interactive. Opened directly in a browser they show their layout, with
placeholders such as `{{name}}` left in.
