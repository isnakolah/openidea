import { describe, expect, it } from "vitest";
import type { AzResourceGroup, AzureConfig } from "@/platform/ipc";
import {
  configOf,
  configProblems,
  discoveredDraft,
  draftOf,
  emptyDraft,
  moveEnv,
  newEnvId,
  registryList,
  removeEnv,
  sameConfig,
  suggestEnvs,
  tomlPreview,
  tomlString,
} from "./settingsModel";

const SUB = "00000000-1111-2222-3333-444444444444";

const group = (name: string, suggestedEnv: string | null): AzResourceGroup => ({
  name,
  location: "eastus",
  resources: 3,
  suggestedEnv,
});

const config: AzureConfig = {
  version: 1,
  subscription: SUB,
  tenant: "contoso.onmicrosoft.com",
  environments: [
    { name: "dev", label: null, resourceGroups: ["rg-shop-dev"], subscription: null, prod: false },
    {
      name: "prod",
      label: "Production",
      resourceGroups: ["rg-shop-prod", "rg-shop-data-prod"],
      subscription: null,
      prod: true,
    },
  ],
  registries: ["acrshop"],
  pim: { defaultHours: 2, reason: "{ticket} · {action}" },
  refreshSeconds: 30,
};

describe("the draft", () => {
  it("reads a saved config and gives it back unchanged", () => {
    const draft = draftOf(config);
    expect(draft.envs.map((e) => e.name)).toEqual(["dev", "prod"]);
    expect(draft.owners["rg-shop-data-prod"]).toBe(draft.envs[1]!.id);
    expect(configOf(draft, ["rg-shop-dev", "rg-shop-prod", "rg-shop-data-prod"])).toEqual(config);
    expect(sameConfig(config, configOf(draft))).toBe(true);
  });

  it("suggests environments in promotion order, with prod marked", () => {
    const groups = [
      group("rg-shop-prod", "prod"),
      group("rg-shop-dev", "dev"),
      group("rg-shop-uat", "uat"),
      group("rg-net", null),
    ];
    const draft = suggestEnvs(emptyDraft(SUB, null), groups);
    expect(draft.envs.map((e) => [e.name, e.prod])).toEqual([
      ["dev", false],
      ["uat", false],
      ["prod", true],
    ]);
    const made = configOf(
      draft,
      groups.map((g) => g.name),
    );
    expect(made.environments.map((e) => e.resourceGroups)).toEqual([
      ["rg-shop-dev"],
      ["rg-shop-uat"],
      ["rg-shop-prod"],
    ]);
  });

  it("moves and removes environments", () => {
    const draft = draftOf(config);
    expect(moveEnv(draft.envs, 1, -1).map((e) => e.name)).toEqual(["prod", "dev"]);
    expect(moveEnv(draft.envs, 0, -1).map((e) => e.name)).toEqual(["dev", "prod"]);
    const left = removeEnv(draft, draft.envs[0]!.id);
    expect(left.envs.map((e) => e.name)).toEqual(["prod"]);
    expect(left.owners["rg-shop-dev"]).toBeUndefined();
    expect(newEnvId(draft.envs)).toBe("env-2");
    expect(registryList(" acr1, acr2;acr3 ")).toEqual(["acr1", "acr2", "acr3"]);
  });
});

describe("checks", () => {
  it("passes a good config", () => {
    expect(configProblems(config)).toEqual([]);
  });

  it("says what the host would refuse", () => {
    const bad: AzureConfig = {
      ...config,
      subscription: "",
      environments: [
        { name: "dev", label: null, resourceGroups: [], subscription: null, prod: false },
        { name: "dev", label: null, resourceGroups: ["rg a"], subscription: null, prod: false },
        { name: "", label: null, resourceGroups: ["rg"], subscription: null, prod: false },
      ],
      registries: ["acr-shop"],
      pim: { defaultHours: 30, reason: "" },
      refreshSeconds: 5,
    };
    expect(configProblems(bad)).toEqual([
      "Choose a subscription.",
      "Give dev at least one resource group.",
      "There are two environments named dev.",
      "rg a is not a resource group name.",
      "Every environment needs a name.",
      "acr-shop is not a registry name: letters and digits only.",
      "A role is activated for 1 to 24 hours.",
      "Refresh every 10 seconds or more.",
    ]);
    expect(configProblems({ ...config, environments: [] })).toEqual(["Add at least one environment."]);
  });
});

describe("the TOML preview", () => {
  it("writes the file as the host does", () => {
    const text = tomlPreview(config);
    expect(text.startsWith("# The Azure view of OpenIDEA reads this file")).toBe(true);
    expect(text).toContain(
      [
        `version = 1`,
        `subscription = "${SUB}"`,
        `tenant = "contoso.onmicrosoft.com"`,
        `refresh_seconds = 30`,
        `registries = ["acrshop"]`,
        ``,
        `[[environment]]`,
        `name = "dev"`,
        `resource_groups = ["rg-shop-dev"]`,
        `prod = false`,
        ``,
        `[[environment]]`,
        `name = "prod"`,
        `label = "Production"`,
        `resource_groups = ["rg-shop-prod", "rg-shop-data-prod"]`,
        `prod = true`,
        ``,
        `[pim]`,
        `default_hours = 2`,
        `reason = "{ticket} · {action}"`,
        ``,
      ].join("\n"),
    );
  });

  it("leaves out what is not set, and escapes strings", () => {
    const text = tomlPreview({ ...config, tenant: null, registries: [] });
    expect(text).not.toContain("tenant =");
    expect(text).not.toContain("registries =");
    expect(tomlString('a "b" \\ c\n')).toBe('"a \\"b\\" \\\\ c\\n"');
    expect(tomlString("\u0001")).toBe('"\\u0001"');
  });
});

describe("environments in subscriptions of their own", () => {
  const OTHER = "99999999-1111-2222-3333-444444444444";
  const spread: AzureConfig = {
    ...config,
    environments: [
      { name: "dev", label: null, resourceGroups: ["rg-alerting", "rg-shop-dev"], subscription: null, prod: false },
      { name: "prod", label: null, resourceGroups: ["rg-alerting", "rg-shop-prod"], subscription: OTHER, prod: true },
    ],
  };

  it("keeps their groups as found and writes them back unchanged", () => {
    const draft = draftOf(spread);
    expect(draft.envs[1]!.otherGroups).toEqual(["rg-alerting", "rg-shop-prod"]);
    expect(draft.owners).toEqual({ "rg-alerting": "env-0", "rg-shop-dev": "env-0" });
    expect(configOf(draft)).toEqual(spread);
  });

  it("lets one group name come back in each subscription", () => {
    expect(configProblems(spread)).toEqual([]);
    const twice: AzureConfig = {
      ...spread,
      environments: spread.environments.map((e) => ({ ...e, subscription: null })),
    };
    expect(configProblems(twice)).toEqual(["rg-alerting belongs to both dev and prod."]);
  });

  it("takes what Find Environments found, keeping the PIM and refresh settings", () => {
    const before = { ...draftOf(config), hours: 4, refreshSeconds: 60 };
    const next = discoveredDraft(before, spread);
    expect(next.envs.map((e) => e.name)).toEqual(["dev", "prod"]);
    expect(next.hours).toBe(4);
    expect(next.refreshSeconds).toBe(60);
  });
});
