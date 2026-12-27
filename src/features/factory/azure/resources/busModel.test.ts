import { describe, expect, it } from "vitest";
import type { AzBusFlow } from "@/platform/ipc";
import { flowText, groupFlows, unreadableNamespaces } from "./busModel";

const flow = (over: Partial<AzBusFlow>): AzBusFlow => ({
  namespace: "sbns-x-d",
  entity: "orders",
  subscription: null,
  operation: "send",
  name: "ServiceBusSender.Send",
  role: "api",
  count: 1,
  failed: 0,
  avgMs: 5,
  p95Ms: 9,
  lastAt: "2026-12-01T10:00:00Z",
  sampleOperationId: "op",
  failedOperationId: null,
  ...over,
});

describe("groupFlows", () => {
  it("groups by namespace and entity, failing groups first, then the busiest", () => {
    const groups = groupFlows([
      flow({ entity: "orders", count: 100 }),
      flow({
        entity: "Orders",
        subscription: "billing",
        operation: "process",
        count: 40,
        lastAt: "2026-12-01T11:00:00Z",
      }),
      flow({ entity: "audit", count: 3, failed: 1 }),
      flow({ entity: "quiet", count: 500 }),
    ]);
    expect(groups.map((g) => g.entity)).toEqual(["audit", "quiet", "orders"]);
    const orders = groups[2]!;
    expect(orders.count).toBe(140);
    expect(orders.lastAt).toBe("2026-12-01T11:00:00Z");
    expect(orders.flows.map((f) => f.count)).toEqual([100, 40]);
  });
});

describe("unreadableNamespaces", () => {
  it("names the namespaces the sign-in did not list", () => {
    const flows = [flow({ namespace: "sbns-a" }), flow({ namespace: "SBNS-B" }), flow({ namespace: "" })];
    expect(unreadableNamespaces(flows, ["sbns-b"])).toEqual(["sbns-a"]);
    expect(unreadableNamespaces(flows, null)).toEqual(["SBNS-B", "sbns-a"]);
  });
});

it("flowText covers what a filter looks for", () => {
  expect(flowText(flow({ subscription: "billing" }))).toContain("billing");
});
