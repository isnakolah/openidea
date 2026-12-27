import { describe, expect, it } from "vitest";
import type { AdoApproval, AdoRun, AzFiredAlert, AzRole } from "@/platform/ipc";
import type { Delivery, DeliveryState, EnvDelivery } from "../delivery";
import { dayState, yourDay, type DayChange } from "./yourDay";

const NOW = new Date(2026, 11, 27, 14, 0).getTime();
const at = (h: number, m = 0) => new Date(2026, 11, 27, h, m).toISOString();
const label = (env: string) => env.toUpperCase();

const run = (id: number): AdoRun => ({ id, definitionName: "orders-deploy" }) as AdoRun;

const envOf = (name: string, state: DeliveryState, when: string | null, runId: number | null = null): EnvDelivery => ({
  name,
  label: name,
  prod: name === "prod",
  state,
  at: when,
  run: runId === null ? null : run(runId),
  stage: null,
  gates: [],
  issues: state === "failing" ? ["Deploy failed: image not found"] : [],
});

const change = (task: number, envs: EnvDelivery[], runIds: number[] = []): DayChange => ({
  task,
  name: `ORD-${task}`,
  pr: 8000 + task,
  delivery: {
    pr: 8000 + task,
    runs: runIds.map((id) => ({ run: run(id), stages: [], records: [], unread: false })),
    envs,
  } satisfies Delivery,
});

const approval = (id: string, runId: number | null): AdoApproval => ({
  id,
  status: "pending",
  pipelineName: "orders-deploy",
  runId,
  stageName: "Deploy test",
  createdOn: at(13, 30),
  instructions: null,
  minRequiredApprovers: 1,
  approvers: [],
});

const alert = (id: string, environment: string | null): AzFiredAlert =>
  ({
    id,
    name: `alert ${id}`,
    severity: "Sev2",
    state: "new",
    condition: "fired",
    startedAt: at(13),
    environment,
  }) as AzFiredAlert;

const role = (id: string, endAt: string): AzRole =>
  ({ id, roleName: "Contributor", scopeName: "rg-orders", scope: "/x", endAt }) as AzRole;

const input = (extra: Partial<Parameters<typeof yourDay>[0]> = {}) => ({
  now: NOW,
  firing: [],
  approvals: [],
  roles: [],
  changes: [],
  label,
  ...extra,
});

describe("yourDay", () => {
  it("says nothing on a day with nothing in it", () => {
    expect(yourDay(input())).toEqual([]);
  });

  it("links an approval to the change whose run it holds", () => {
    const [waiting] = yourDay(
      input({ approvals: [approval("a", 41)], changes: [change(812, [envOf("dev", "healthy", at(9))], [41])] }),
    ).filter((g) => g.id === "waiting");
    expect(waiting!.items[0]).toMatchObject({ key: "approval a", state: "waits", run: 41, route: null });
    expect(waiting!.items[0]!.detail).toContain("ORD-812");
    expect(waiting!.items[0]!.title).toContain("Deploy test");
  });

  it("puts failing changes and alerts where a change runs first, other alerts counted", () => {
    const groups = yourDay(
      input({
        approvals: [approval("a", null)],
        firing: [alert("1", "test"), alert("2", "prod"), alert("3", null)],
        changes: [
          change(812, [
            envOf("dev", "healthy", at(9)),
            envOf("test", "failing", at(10), 42),
            envOf("prod", "notYet", null),
          ]),
        ],
      }),
    );
    const waiting = groups.find((g) => g.id === "waiting")!;
    expect(waiting.items.map((i) => i.key)).toEqual(["failing 812 test", "alert 1", "approval a", "alerts elsewhere"]);
    expect(waiting.items.at(-1)!.title).toContain("2");
    expect(waiting.items[0]).toMatchObject({ run: 42, route: null });
    expect(dayState(groups)).toBe("failing");
  });

  it("lists PIM roles ending within 4 hours, the nearest as waits", () => {
    const groups = yourDay(
      input({
        roles: [role("soon", at(14, 20)), role("later", at(16)), role("tomorrow", at(23)), role("gone", at(13))],
      }),
    );
    const ending = groups.find((g) => g.id === "ending")!;
    expect(ending.items.map((i) => [i.key, i.state])).toEqual([
      ["role soon", "waits"],
      ["role later", "watch"],
    ]);
  });

  it("shows where the person's changes got to since midnight", () => {
    const groups = yourDay(
      input({
        changes: [
          change(812, [envOf("dev", "healthy", at(9), 40), envOf("test", "waits", at(11), 41)]),
          change(799, [envOf("dev", "healthy", new Date(2026, 11, 26, 18).toISOString())]),
        ],
      }),
    );
    const today = groups.find((g) => g.id === "today")!;
    expect(today.items.map((i) => i.key)).toEqual(["today 812 test", "today 812 dev"]);
    expect(today.items[0]!.title).toContain("TEST");
    expect(today.items[1]!.run).toBe(40);
  });
});
