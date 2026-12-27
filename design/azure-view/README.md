# Azure view

The Azure view inside the factory board: the whole system with its map and a rewind you drag along an
activity graph, environments, pipelines with run actions, alerts, access and PIM, cost, config and
secrets, the resource pages (app, Postgres, registry, Service Bus), incident mode, your machine against an
environment, and asking the Lead. Canvas: https://claude.ai/artifact/3qFR7XGTcHPAWTpTYUJDfj

- `project/*.dc.html`: one screen each. `Main.dc.html` is the entry screen; `Azure.dc.html` is the System page.
  `Map.dc.html` is the map component the System page imports.
- `project/canvas.json`: where the screens sit on the canvas.

The screens need the Design canvas runtime (`support.js`) to be interactive. Opened directly in a browser
they show their layout, with placeholders such as `{{name}}` left in.

What was built from it, and what was decided on the way, is in
[`src/features/factory/azure/README.md`](../../src/features/factory/azure/README.md).

Names of apps, resources, subscriptions, groups and tickets in the screens are sample data.
