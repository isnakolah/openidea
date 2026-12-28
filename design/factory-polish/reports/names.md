# Sample names: the real ones replaced

The old names are not written here: they are the real names, see the director. Nothing was run.
Scope: the whole worktree except `design/` (but with `design/software-factory/`) and `.openidea/`.

## First pass (41 lines in 10 files)

| New name | Places | Files |
| --- | --- | --- |
| `ordersdb` | 13 | `crates/ide-azure/src/local.rs` 2, `crates/ide-azure/src/pgstats.rs` 2, and in `src/features/factory/azure/`: `band/graph.test.ts` 4, `band/graph.ts` 1 (comment), `local/local.test.ts` 2, `pages/traceLayout.test.ts` 2 |
| `X-CustomerId` | 9 | `crates/ide-azure/src/local.rs` 2, `src/features/factory/azure/local/local.test.ts` 6, `local/replay.ts` 1 (comment) |
| `API errors`, `API silent`, `alert-api-errors-*` (the spaced and kebab spellings of `api_errors`, `api_silent`) | 19 | `src/features/factory/azure/ops/ops.test.ts` 7, `pages/waiting.test.ts` 12 |
| `migrate_database` | 1 | `crates/ide-agent/src/swarm.rs` (an example of a valid member name) |

No product behaviour changed: only tests and two comments.

Not found outside the design folders, so nothing to change: the names that become `sbt-customers`,
`sbts-billing`, `shared-tls-data`, `order_history`, `order_id`, `deploy-role-assignments`,
`orders_pipeline_silent`, `order_failures`, `localhost:5080`.

## Second pass: pipeline and job names

| New name | Places | Files |
| --- | --- | --- |
| `build-deploy-bff` | 12 | in `src/features/factory/azure/`: `plans.test.ts` 7, `waits.test.ts` 2, `pages/waiting.test.ts` 2, `delivery.test.ts` 1 |
| `build-deploy-api` | 3 | `src/features/factory/azure/delivery.test.ts` |
| `deploy-configuration` | 10 | `src/features/factory/azure/incident/model.test.ts` |
| `Validate Pull Request` | 2 | `crates/ide-azure-devops/tests/fixtures/policy_evaluations.json` 1 (its emoji changed too), `crates/ide-azure-devops/tests/parse.rs` 1 |

Not found outside the design folders: the names that become `build-deploy-fe`, `check-release`,
`database-migrations`, `validate-pull-request-web`, `undo-migration`, `review-schema-change`,
`bus-dead-letters`. The EF Core menu and docs texts, the Service Bus dead letter command and the plugin
catalog are the product's own words and stay. No expected order or size had to change: the incident
history sorts by time, and the texts are built from the same names the tests give.

## Third pass

| New name | Places | Files |
| --- | --- | --- |
| `approve-release` | 1 | `src/features/factory/azure/pages/waiting.test.ts` |
| `scheduled-build` | 1 | the same |

The gateway and web pipelines now have the names the designs use; the second pass table gives the final
form. The approval at the gate still finds its environment from its pipeline, so no expectation changed.

Not found: the names that become `deploy-orders`, `apply-alerts`, `apply-dashboards`, `apply-postgres`,
`apply-redis`, `CacheServiceCollectionExtensions`.

`design/software-factory/` (365 files) was searched for the old names of all three passes: none is in it
in this worktree, so nothing there was changed.

## Left on purpose

- (Ruled by the director: stays.) The tenant id column and type of the generic Todo sample: `src/ui/sqlTokens.test.ts`,
  `src/platform/serverLog.test.ts`, `src/editor/lsp/semantic/csharp/sourceDocs.test.ts`,
  `src/features/settings/pages/editor/ColorSchemeBody.tsx`. It has the same name as the replaced
  header without its `X-`, but belongs to a different sample.
- `scope_ids` in `crates/ide-azure/src/alerting.rs`: the product's own variable for alert scopes.
- Apple's organization identifier (`generators/apple-*.toml`, new project dialog, Swift docs).
- A third-party plugin's description in `docs/snippets/plugin-catalog.jsx`, and the words
  "Deploy service" in a skill test in `crates/ide-agent/src/skills.rs`.

## Expected order and size

None had to change. Read by hand: the rule rows in `waiting.test.ts` and the alert groups in
`ops.test.ts` keep their order under the new names; the AppHost resources in `local.rs` and
`local.test.ts` are in source order; no test measures a width from these names.

## Raised as unsure

The director checked these. The pipeline names were real and are replaced above. The address, ports,
vault name, run numbers, topic, subscription and message label are made up and stay. The certificates
theme as a whole and the resource naming scheme were not ruled on by name.

- `src/features/factory/azure/band/graph.test.ts`: the private IP address and port at line 200, the
  local port at line 198, the key vault name at line 201. They look copied from telemetry.
- The certificates theme of the Azure samples (routes, topic, table, settings and message label) in
  `crates/ide-azure/src/{local,pgstats,busdata,incident,model}.rs` and the Azure tests: it may tell
  the real system's domain. The samples elsewhere are about orders.
- `crates/ide-azure/src/busdata.rs`: the topic and subscription names in the flow tests. The words are
  made up, the prefixes follow a naming scheme.
- Azure resource names built as type, orders, environment, region: the scheme may be the real one.
- Pipeline names in `waits.test.ts`, `delivery.test.ts`, `plans.test.ts`, `pages/waiting.test.ts` and
  `incident/model.test.ts`, and the run numbers in `delivery.test.ts` and `incident/model.test.ts`.
- `crates/ide-azure/src/local.rs` lines 689 and 696: two launch profile ports, probably template ones.

## For the builder, first

1. `cargo test -p ide-azure`, `cargo test -p ide-azure-devops --test parse`, then `cargo test -p ide-agent swarm`
2. `pnpm vitest run src/features/factory/azure`
3. `cargo fmt --all --check` and `pnpm format:check` (some lines changed length)

The old names are still in git history; this change does not remove them there.
