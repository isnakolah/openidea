# Azure view

Work › Azure: the project's system as it runs in Azure, inside the factory. A frontend feature of
the factory; it never imports another feature.

## Structure

- `activate.ts` — registers the `azure` work view (its dot says what fails or waits), the
  `factory.azure.*` actions and the Confirm overlay; starts the store. Called from `../index.ts`.
- `api.ts` — `azure.*` and `ado.*`: typed reads over `commands` (`@/platform/ipc`), unwrapped with
  `call`, so each rejects with an `IpcError`. `cancelRead`, `readError`.
- `store.ts` — zustand `useAzure`: account status, `.openidea/azure.toml`, the readings
  (`overview`, `alerts`, `pim`, `approvals`, each a `Reading<T>`), Pause, the route and the picked
  environment. Selectors (`phaseOf`, `currentEnv`, `firing`, `waitingApprovals`, `azureNews`) and
  navigation (`go`, `back`, `tabOfRoute`).
- `plans.ts` — pure builders of every change, as `{ program: "az", args, display, summary, undo? }`.
- `AzureView.tsx` — the tab row (tabs, live clock, Pause, gear) and the page of the route; before
  that, what is missing: the Azure CLI, a sign-in, or the settings (first run).
- `parts/` — shared pieces: `Mark` (state → StatusMark and word, plus the state rules), `EnvSwitch`,
  `Sparkline`, `Kpi`, `LeadNote`, `Confirm` (`askFirst`), `InLink`.
- `pages/` — one page per tab and per resource route.

## Data flow

1. On project open the store reads the config. With one, it reads `az` status, then alerts, PIM and
   approvals every 120 s (for the dot and the waits). Without one, `az` is not called until the
   view is looked at.
2. The overview is read every `refreshSeconds` while somebody wants it (`useWantOverview("view")`
   in the view, `"band"` on the board) and the window is visible, unless paused. One read at a
   time; answers for another project are dropped.
3. A refused read (`permissionDenied`) reads the status again, so the view can ask to sign in.
4. Editing `.openidea/azure.toml` by hand reads it again.

## Rules

- Looking is free. Every change goes through `askFirst(plan)`: the dialog shows the exact command,
  and on yes it runs in a terminal tab (`terminal.runCommand`). The host has no write commands.
- Secret values are never read, shown, copied or sent to an agent. A plan with a secret value
  shows dots in `display` and has no `undo` that would show one.
- Clicks open parts of OpenIDEA (`InLink`, `go`), never the system browser.
- One agent voice: the Lead (`LeadNote`, `askLeadAbout`).
- States are the six of `parts/Mark.tsx`, in the IDE's status marks: Healthy, Failing, Waits for
  you, To watch, Deploying, Not yet.
- Text through `tx`, in both `en.json` and `zh.json`; CSS Modules and tokens only.

## Notes from coordinators

Built on battery with a single build at the end, so a few checks were skipped on purpose. Do them
first when you pick this up.

### Skipped checks (do these before a PR)

- `pnpm gen:bindings`. The `azure_*` and `ado_runs` / `ado_run_timeline` / `ado_run_log` /
  `ado_approvals` entries in `src/bindings.ts` and `src-tauri/tests/commands.snap` were written by
  hand in the generator's format. Regenerate and commit any difference.
- `cargo clippy --workspace --all-targets -- -D warnings` and `cargo nextest run --workspace`.
  Only `cargo test -p ide-azure` (52 pass) and `cargo test -p ide-azure-devops` (55 pass) ran;
  `ide-host`'s new code was compiled only by the dogfood build.
- `pnpm lint`, `pnpm knip`, `pnpm test` (whole suite), `pnpm e2e`, and the Islands Light pass.
  The typecheck and the vitest files under `factory/azure`, `factory/board`, the catalog and the
  i18n tests did run.
- Nothing was checked against live Azure yet. Runtime guesses to verify:
  - Container Apps `runningStatus` (api 2024-03-01);
  - the App Configuration Accept header;
  - the App Insights `success` column type;
  - the Cost Management column names;
  - the tenant parameter of the ACR token exchange;
  - the Azure DevOps log as JSON vs plain text;
  - `state=pending` on approvals.

### Decisions to know

- The settings live in `.openidea/azure.toml`, not in `workflow.toml` as the design says. The
  Workflow loader refuses unknown keys, so an `[azure]` section would break builds that share the
  project (the installed release app).
- The backend only reads. Every change is an `az` command built in `plans.ts`, shown in
  `askFirst` and run in a terminal tab.
- Delivery on cards and the task page comes from the main branch's last 50 runs, matched by PR id
  or merge commit. A stage maps to an environment by name (exact first, then the longest
  contained name), so "nonprod" is never read as "prod".
- Azure waits show approvals, fired alerts and PIM roles ending within 15 min. They don't block:
  the approvers can't yet be matched to the signed-in `az` user.

### Not built yet (designed on the canvas: https://claude.ai/artifact/3qFR7XGTcHPAWTpTYUJDfj)

- **Incident mode** (Incident.dc.html): the strip, the one-clock timeline, actions with owners,
  holds, the write-up. "Start an incident" on Alerts is missing too.
- **Your machine vs nonprod** (Local.dc.html): the Aspire comparison and replaying a request
  locally. "Compare with my machine" on Environments is missing too.
- **The band's tabs** (Map, Requests, What it changed, Test it here, Config), and the Done-rail
  counts and Details rows from Main.dc.html.
- **System page:** the rewind and time scrub with the animated map (the map is a grid of
  resources by environment), "Your day", "Make an alert…" and the KQL panel. The Lead's note is
  put together from live readings; the Lead is not asked.
- **Container Apps:** the live log stream on the App page, and console/exec into a replica.
- **Service Bus:** peeking at dead letters and replaying them (needs the AMQP data plane or a
  pipeline).
- **Postgres:** Query Store and slow queries.
- **Registry:** cleanup (`acr purge`), image scans and SBOMs, and paging past 50 repositories
  and 20 tags.
- **Alerts:** silencing through alert processing rules, and a rule's detail pane.
- **Access:** identities, service connections and the access audit. PIM covers subscription
  scopes only.
- **Cost:** budgets, idle resources and "what moved". The forecast is a straight line from
  complete days.
- **Approvals:** reject with a typed note (reject sends no comment); pipeline logs have no paging
  (the last 20,000 lines); retried stages' earlier attempts are not read.
- **Clouds and resources:** public cloud DNS only; one Application Insights per environment; no
  pages for Redis or Storage.
