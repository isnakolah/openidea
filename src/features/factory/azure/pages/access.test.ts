import { describe, expect, it } from "vitest";
import type { AzRole, AzureConfig } from "@/platform/ipc";
import { activeOf, activeOrder, hourChoices, roleKind, scopeIsProd, shareLeft, withEligibility } from "./access";

const NOW = Date.UTC(2026, 11, 26, 10, 58);
const iso = (minutesFromNow: number) => new Date(NOW + minutesFromNow * 60_000).toISOString();

const role = (id: string, extra: Partial<AzRole> = {}): AzRole => ({
  id,
  scope: "/subscriptions/0000/resourceGroups/rg-orders-nonprod",
  scopeName: "rg-orders-nonprod",
  roleDefinitionId: "/providers/Microsoft.Authorization/roleDefinitions/contributor",
  roleName: "Contributor",
  principalId: "me",
  eligibilityScheduleId: null,
  startAt: null,
  endAt: null,
  memberType: "Direct",
  ...extra,
});

const config = {
  version: 1,
  subscription: "0000",
  tenant: null,
  environments: [
    { name: "nonprod", label: null, resourceGroups: ["rg-orders-nonprod"], subscription: null, prod: false },
    { name: "prod", label: null, resourceGroups: ["rg-orders-prod"], subscription: "1111", prod: true },
  ],
  registries: [],
  pim: { defaultHours: 2, reason: "{ticket} · {action}" },
  refreshSeconds: 30,
} as AzureConfig;

describe("roleKind", () => {
  it("tells an activation, a group's role, an inherited one and one for good apart", () => {
    expect(roleKind(role("a", { endAt: iso(60) }))).toBe("pim");
    expect(roleKind(role("b", { eligibilityScheduleId: "e" }))).toBe("pim");
    expect(roleKind(role("c", { memberType: "Group" }))).toBe("group");
    expect(roleKind(role("d", { memberType: "Inherited" }))).toBe("inherited");
    expect(roleKind(role("e"))).toBe("permanent");
  });
});

describe("eligible and active", () => {
  const eligible = role("eligible", { eligibilityScheduleId: "sched-1" });

  it("finds the activation of an eligible role, case aside", () => {
    const active = role("active", { scope: eligible.scope.toUpperCase(), endAt: iso(30) });
    expect(activeOf(eligible, [role("other", { roleDefinitionId: "reader" }), active])?.id).toBe("active");
    expect(activeOf(eligible, [])).toBeUndefined();
  });

  it("gives an activation the eligibility it was made from", () => {
    expect(withEligibility(role("active", { endAt: iso(30) }), [eligible]).eligibilityScheduleId).toBe("sched-1");
    const own = role("own", { eligibilityScheduleId: "mine" });
    expect(withEligibility(own, [eligible])).toBe(own);
  });

  it("puts the roles that end first first, the ones for good last", () => {
    const roles = [role("forever"), role("later", { endAt: iso(90) }), role("soon", { endAt: iso(5) })];
    expect(activeOrder(roles).map((r) => r.id)).toEqual(["soon", "later", "forever"]);
  });
});

describe("scopeIsProd", () => {
  it("knows a prod resource group and what is inside it", () => {
    expect(scopeIsProd("/subscriptions/0000/resourceGroups/rg-orders-prod", config)).toBe(true);
    expect(scopeIsProd("/subscriptions/0000/resourceGroups/RG-ORDERS-PROD/providers/x/y", config)).toBe(true);
    expect(scopeIsProd("/subscriptions/1111", config)).toBe(true);
  });

  it("does not take a longer name or another group for prod", () => {
    expect(scopeIsProd("/subscriptions/0000/resourceGroups/rg-orders-prod-old", config)).toBe(false);
    expect(scopeIsProd("/subscriptions/0000/resourceGroups/rg-orders-nonprod", config)).toBe(false);
    expect(scopeIsProd("/subscriptions/0000", config)).toBe(false);
    expect(scopeIsProd("/subscriptions/1111", null)).toBe(false);
  });
});

describe("shareLeft", () => {
  it("is the part of the activation still to come", () => {
    expect(shareLeft({ startAt: iso(-90), endAt: iso(30) }, NOW)).toBeCloseTo(0.25);
    expect(shareLeft({ startAt: iso(-90), endAt: iso(-1) }, NOW)).toBe(0);
    expect(shareLeft({ startAt: null, endAt: iso(30) }, NOW)).toBe(1);
    expect(shareLeft({ startAt: iso(-10), endAt: null }, NOW)).toBeNull();
  });
});

it("offers the usual hours and the settings' own", () => {
  expect(hourChoices(2)).toEqual([1, 2, 4, 8]);
  expect(hourChoices(3)).toEqual([1, 2, 3, 4, 8]);
  expect(hourChoices(null)).toEqual([1, 2, 4, 8]);
});
