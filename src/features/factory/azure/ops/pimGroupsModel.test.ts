import { describe, expect, it } from "vitest";
import type { AzPimGroup, AzPimGroupActive, AzureEnvironment } from "@/platform/ipc";
import {
  activateBody,
  activeGroupOf,
  activeGroupOrder,
  azLogin,
  canDeactivate,
  deactivateBody,
  groupDefaultHours,
  groupHourChoices,
  groupsByEnv,
  nowRfc3339,
} from "./pimGroupsModel";

const ME = "a0000000-0000-4000-8000-000000000007";
const GROUP = "a0000000-0000-4000-8000-000000000008";

const env = (name: string, prod = false): AzureEnvironment => ({
  name,
  label: null,
  resourceGroups: [`rg-${name}`],
  subscription: null,
  prod,
});

const group = (name: string, environment: string | null, prod = false, accessId = "member"): AzPimGroup => ({
  id: `${name}_${accessId}`,
  groupId: `${name}-id`,
  groupName: name,
  accessId,
  environment,
  prod,
  memberType: "direct",
  eligibleUntil: null,
});

const active = (name: string, extra: Partial<AzPimGroupActive> = {}): AzPimGroupActive => ({
  id: `${name}-active`,
  groupId: `${name}-id`,
  groupName: name,
  accessId: "member",
  environment: null,
  prod: false,
  startAt: null,
  endAt: null,
  assignmentType: "activated",
  memberType: "direct",
  ...extra,
});

describe("request bodies", () => {
  it("are the host's, field for field", () => {
    const request = { principalId: ME, groupId: GROUP, accessId: "member", justification: " ORD-1 · Read config " };
    expect(JSON.parse(activateBody(request, 2, "2026-12-27T08:00:00Z"))).toEqual({
      accessId: "member",
      principalId: ME,
      groupId: GROUP,
      action: "selfActivate",
      scheduleInfo: { startDateTime: "2026-12-27T08:00:00Z", expiration: { type: "afterDuration", duration: "PT2H" } },
      justification: "ORD-1 · Read config",
    });
    expect(Object.keys(JSON.parse(activateBody(request, 1, "x")))).toEqual([
      "accessId",
      "principalId",
      "groupId",
      "action",
      "scheduleInfo",
      "justification",
    ]);
    expect(() => activateBody(request, 0, "x")).toThrow();
    expect(JSON.parse(deactivateBody({ ...request, accessId: "owner", justification: "" }))).toEqual({
      accessId: "owner",
      principalId: ME,
      groupId: GROUP,
      action: "selfDeactivate",
    });
    expect(JSON.parse(deactivateBody(request)).justification).toBe("ORD-1 · Read config");
  });

  it("start now, to the second", () => {
    expect(nowRfc3339(Date.UTC(2026, 11, 27, 8, 0, 5, 750))).toBe("2026-12-27T08:00:05Z");
  });
});

describe("hours", () => {
  it("offer 1 to 8, with the settings' own", () => {
    expect(groupHourChoices(2)).toEqual([1, 2, 4, 8]);
    expect(groupHourChoices(3)).toEqual([1, 2, 3, 4, 8]);
    expect(groupHourChoices(12)).toEqual([1, 2, 4, 8]);
    expect(groupDefaultHours(4)).toBe(4);
    expect(groupDefaultHours(12)).toBe(8);
    expect(groupDefaultHours(undefined)).toBe(2);
  });
});

describe("groupsByEnv", () => {
  it("puts prod first, then the environments in order, then the groups no environment claims", () => {
    const envs = [env("dev"), env("nonprod"), env("prod", true)];
    const blocks = groupsByEnv(
      [
        group("SG_APP_orders_nonprod_Owners", "nonprod"),
        group("SG_Platform_Readers", null),
        group("SG_APP_orders_prod_Owners", "prod", true),
        group("SG_Shared_prod_Readers", null, true),
        group("SG_APP_orders_nonprod_Contributors", "nonprod"),
      ],
      envs,
    );
    expect(blocks.map((b) => b.env?.name ?? null)).toEqual(["prod", "nonprod", null]);
    expect(blocks[1]!.groups.map((g) => g.groupName)).toEqual([
      "SG_APP_orders_nonprod_Contributors",
      "SG_APP_orders_nonprod_Owners",
    ]);
    expect(blocks[2]!.groups.map((g) => g.groupName)).toEqual(["SG_Shared_prod_Readers", "SG_Platform_Readers"]);
  });
});

describe("active memberships", () => {
  const NOW = Date.UTC(2026, 11, 27, 8);
  const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();

  it("match the eligible group and access, end first first, and only activations end early", () => {
    const later = active("b", { endAt: at(120) });
    const sooner = active("c", { endAt: at(30) });
    const always = active("a", { assignmentType: "assigned" });
    expect(activeGroupOrder([always, later, sooner]).map((a) => a.groupName)).toEqual(["c", "b", "a"]);
    expect(activeGroupOf(group("b", null), [later])).toBe(later);
    expect(activeGroupOf(group("b", null, false, "owner"), [later])).toBeUndefined();
    expect(canDeactivate(later)).toBe(true);
    expect(canDeactivate(always)).toBe(false);
  });
});

describe("azLogin", () => {
  it("signs in to the settings' tenant", () => {
    expect(azLogin("contoso.onmicrosoft.com").args).toEqual(["login", "--tenant", "contoso.onmicrosoft.com"]);
    expect(azLogin(null).display).toBe("az login");
  });
});
