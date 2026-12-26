import { describe, expect, it, vi } from "vitest";
import type { AdoApproval, AzFiredAlert, AzRole, AzStatus, AzureConfig } from "@/platform/ipc";
import { azureWaits, endingSoon, type AzureWaitsOf } from "./waits";

const world = vi.hoisted(() => ({ openAzure: vi.fn(async () => {}), showRun: vi.fn(async () => {}) }));
vi.mock("./open", () => ({ openAzure: world.openAzure, showRun: world.showRun }));

const NOW = Date.parse("2026-12-26T10:50:00Z");
const minutes = (n: number) => new Date(NOW + n * 60_000).toISOString();

const config: AzureConfig = {
  version: 1,
  subscription: "sub",
  tenant: null,
  environments: [
    { name: "dev", label: null, resourceGroups: ["rg-dev"], subscription: null, prod: false },
    { name: "nonprod", label: "Nonprod", resourceGroups: ["rg-np"], subscription: null, prod: false },
  ],
  registries: [],
  pim: { defaultHours: 2, reason: "{ticket} · {action}" },
  refreshSeconds: 30,
};

const signedIn: AzStatus = {
  kind: "signedIn",
  account: { user: "me@example.com", tenantId: "t", subscriptionId: "sub", subscriptionName: "Sub" },
  subscriptions: [],
};

const approval = (over: Partial<AdoApproval> = {}): AdoApproval => ({
  id: "a1",
  status: "pending",
  pipelineName: "build-deploy-code-bff",
  runId: 51904,
  stageName: "Deploy_prod",
  createdOn: minutes(-150),
  instructions: "Check nonprod first.",
  minRequiredApprovers: 1,
  approvers: [],
  ...over,
});

const alert = (id: string, over: Partial<AzFiredAlert> = {}): AzFiredAlert => ({
  id: `/subscriptions/sub/alerts/${id}`,
  name: `HTTP 5xx ${id}`,
  severity: "Sev1",
  state: "new",
  condition: "fired",
  startedAt: minutes(-6),
  target: "ca-api",
  targetType: "containerApps",
  environment: "nonprod",
  description: null,
  ...over,
});

const role = (id: string, endAt: string | null): AzRole => ({
  id,
  scope: "/subscriptions/sub/resourceGroups/rg-np",
  scopeName: "rg-np",
  roleDefinitionId: "contributor",
  roleName: "Contributor",
  principalId: "me",
  eligibilityScheduleId: "e1",
  startAt: minutes(-110),
  endAt,
  memberType: "Direct",
});

const state = (over: Partial<AzureWaitsOf> = {}): AzureWaitsOf => ({
  config,
  status: signedIn,
  alerts: { value: { fired: [], rules: [] } },
  pim: { value: { eligible: [], active: [] } },
  approvals: { value: [] },
  ...over,
});

describe("what Azure has waiting", () => {
  it("is nothing without the project's Azure settings or a sign-in", () => {
    const busy = { approvals: { value: [approval()] } };
    expect(azureWaits(state({ ...busy, config: null }), NOW)).toEqual([]);
    expect(azureWaits(state({ ...busy, status: { kind: "notSignedIn", message: "" } }), NOW)).toEqual([]);
    expect(azureWaits(state(busy), NOW)).toHaveLength(1);
  });

  it("has each approval that waits, which can be put off and opens its run", () => {
    const waits = azureWaits(
      state({ approvals: { value: [approval(), approval({ id: "a2", status: "approved" })] } }),
      NOW,
    );
    expect(waits).toMatchObject([
      {
        key: "azure:approval:a1",
        task: null,
        title: "Azure DevOps",
        question: "build-deploy-code-bff waits for approval to deploy Deploy_prod",
        why: "Check nonprod first.",
        blocking: false,
        decision: null,
        need: { kind: "question", blocking: false },
      },
    ]);
    waits[0]!.need!.run(document.body);
    expect(world.showRun).toHaveBeenCalledWith(51904);
  });

  it("has each alert that fires and nobody closed, by the environment's label", () => {
    const fired = [
      alert("1"),
      alert("2", { state: "closed" }),
      alert("3", { condition: "resolved" }),
      alert("4", { environment: null }),
    ];
    const waits = azureWaits(state({ alerts: { value: { fired, rules: [] } } }), NOW);
    expect(waits.map((w) => w.question)).toEqual(["HTTP 5xx 1 fires in Nonprod", "HTTP 5xx 4 fires"]);
    waits[0]!.need!.run(document.body);
    expect(world.openAzure).toHaveBeenLastCalledWith({ tab: "alerts" });
  });

  it("says many alerts as one, put off until another one fires", () => {
    const four = ["1", "2", "3", "4"].map((id) => alert(id));
    const [one] = azureWaits(state({ alerts: { value: { fired: four, rules: [] } } }), NOW);
    expect(one!.question).toBe("4 alerts fire");
    const [same] = azureWaits(state({ alerts: { value: { fired: [...four].reverse(), rules: [] } } }), NOW);
    expect(same!.key).toBe(one!.key);
    const [more] = azureWaits(state({ alerts: { value: { fired: [...four, alert("5")], rules: [] } } }), NOW);
    expect(more!.key).not.toBe(one!.key);
  });

  it("has access that ends within a quarter of an hour, the soonest first", () => {
    const active = [
      role("late", minutes(40)),
      role("soon", minutes(10)),
      role("sooner", minutes(3)),
      role("gone", minutes(-1)),
      role("always", null),
    ];
    expect(endingSoon({ eligible: [], active }, NOW).map((r) => r.id)).toEqual(["sooner", "soon"]);
    const waits = azureWaits(state({ pim: { value: { eligible: [], active } } }), NOW);
    expect(waits.map((w) => w.key)).toEqual([`azure:pim:sooner:${minutes(3)}`, `azure:pim:soon:${minutes(10)}`]);
    expect(waits[0]!.question).toMatch(/^Your Contributor on rg-np ends at \d\d:\d\d$/);
  });
});
