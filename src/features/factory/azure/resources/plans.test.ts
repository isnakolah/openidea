import { describe, expect, it } from "vitest";
import {
  containerConsole,
  containerLogsFollow,
  isPurgeFilter,
  PG_SETTING,
  pgQueryStoreOn,
  pgQueryTextOn,
  pgSendToWorkspace,
  purgeSteps,
} from "./plans";

const app = { app: "ca-orders-np-eus-api", resourceGroup: "rg-orders-np", subscription: "sub-1" };

describe("container app plans", () => {
  it("opens a console in a picked replica", () => {
    const p = containerConsole(app, {
      revision: "ca-orders-np-eus-api--r1",
      replica: "ca-orders-np-eus-api--r1-abc",
    });
    expect(p.args).toEqual([
      "containerapp",
      "exec",
      "--name",
      "ca-orders-np-eus-api",
      "--resource-group",
      "rg-orders-np",
      "--revision",
      "ca-orders-np-eus-api--r1",
      "--replica",
      "ca-orders-np-eus-api--r1-abc",
      "--command",
      "sh",
      "--subscription",
      "sub-1",
    ]);
    expect(p.summary).toBe("Open a console in ca-orders-np-eus-api--r1-abc");
    expect(p.undo).toBeUndefined();
  });

  it("lets Azure pick the replica when none is given", () => {
    const p = containerConsole({ app: "ca-x", resourceGroup: "rg" });
    expect(p.display).toBe("az containerapp exec --name ca-x --resource-group rg --command sh");
    expect(() => containerConsole(app, {}, "sh; rm -rf /")).toThrow();
  });

  it("follows the logs, console or system", () => {
    expect(containerLogsFollow(app).args).toContain("--follow");
    const system = containerLogsFollow(app, { system: true, revision: "r1" }, 1000);
    expect(system.args).toEqual(expect.arrayContaining(["--type", "system", "--revision", "r1", "--tail", "300"]));
    expect(system.summary).toBe("Follow the system logs of ca-orders-np-eus-api in the terminal");
  });
});

describe("registry cleanup", () => {
  it("builds the dry run and the purge with the same filter", () => {
    const steps = purgeSteps({ registry: "acrshop", repository: "shop-api", ago: "30d", keep: 10, untagged: true });
    expect(steps.dryRun.args[5]).toBe("acr purge --filter 'shop-api:.*' --ago 30d --keep 10 --untagged --dry-run");
    expect(steps.purge.args[5]).toBe("acr purge --filter 'shop-api:.*' --ago 30d --keep 10 --untagged");
    expect(() => purgeSteps({ registry: "acrshop", repository: "shop api", ago: "30d" })).toThrow();
  });

  it("checks repository filters", () => {
    expect(isPurgeFilter("orders-api")).toBe(true);
    expect(isPurgeFilter("orders-.*")).toBe(true);
    expect(isPurgeFilter("a b")).toBe(false);
    expect(isPurgeFilter("a'b")).toBe(false);
  });
});

describe("postgres plans", () => {
  const server = { name: "psql-orders-np", resourceGroup: "rg-db", subscription: null };

  it("turns on Query Store and can take it back", () => {
    const p = pgQueryStoreOn(server);
    expect(p.display).toBe(
      "az postgres flexible-server parameter set --resource-group rg-db --server-name psql-orders-np --name pg_qs.query_capture_mode --value top",
    );
    expect(p.undo).toContain("--value none");
    expect(pgQueryTextOn(server).undo).toContain("pg_qs.emit_query_text --value off");
  });

  it("sends Query Store to a workspace in resource-specific tables", () => {
    const id = "/subscriptions/s/resourceGroups/rg-db/providers/Microsoft.DBforPostgreSQL/flexibleServers/psql";
    const ws = "/subscriptions/s/resourceGroups/rg/providers/Microsoft.OperationalInsights/workspaces/law";
    const p = pgSendToWorkspace(id, "psql", ws, "law");
    expect(p.args.slice(0, 5)).toEqual(["monitor", "diagnostic-settings", "create", "--name", PG_SETTING]);
    expect(p.args).toEqual(
      expect.arrayContaining(["--resource", id, "--workspace", ws, "--export-to-resource-specific", "true"]),
    );
    const logs = JSON.parse(p.args.at(-1)!) as { category: string; enabled: boolean }[];
    expect(logs.map((l) => l.category)).toContain("PostgreSQLFlexQueryStoreRuntime");
    expect(p.display).toContain(`--logs '[{"category":`);
    expect(p.undo).toBe(`az monitor diagnostic-settings delete --name ${PG_SETTING} --resource ${id}`);
    expect(p.summary).toBe("Send Query Store and the server logs of psql to law");
  });
});
