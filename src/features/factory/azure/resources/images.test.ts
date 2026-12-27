import { describe, expect, it } from "vitest";
import type { AzEnvOverview, AzRevision } from "@/platform/ipc";
import { byApp, byRepository, compact, filterImages, imagesInUse, registriesInUse } from "./images";

const rev = (name: string, image: string, createdTime: string, over: Partial<AzRevision> = {}): AzRevision => ({
  name,
  active: true,
  trafficWeight: 100,
  image,
  createdTime,
  healthState: "Healthy",
  provisioningState: "Provisioned",
  runningState: "Running",
  replicas: 1,
  ...over,
});

const env = (name: string, apps: { name: string; revisions: AzRevision[] }[]): AzEnvOverview => ({
  name,
  label: name,
  prod: name === "prod",
  resourceGroups: [],
  resources: [],
  apps: apps.map((a) => ({
    id: `/subscriptions/s/resourceGroups/rg/providers/Microsoft.App/containerApps/${a.name}`,
    name: a.name,
    role: a.name.split("-").at(-1)!,
    latestRevision: a.revisions[0]?.name ?? "",
    runningStatus: "Running",
    fqdn: null,
    revisions: a.revisions,
  })),
  health: null,
  errors: [],
});

const API = "acrshareddeus.azurecr.io/orders-api@sha256:aaa";
const BFF = "acrshareddeus.azurecr.io/orders-bff:2026.12.19.1";

const envs = [
  env("dev", [
    { name: "ca-orders-d-eus-api", revisions: [rev("api--r2", API, "2026-12-26T10:00:00Z")] },
    { name: "ca-orders-d-eus-bff", revisions: [rev("bff--r1", BFF, "2026-12-19T10:00:00Z")] },
  ]),
  env("prod", [
    {
      name: "ca-orders-p-eus-api",
      revisions: [
        rev("api--r9", API, "2026-12-27T08:00:00Z"),
        rev("api--r8", "mcr.microsoft.com/dotnet/aspnet:8.0", "2026-12-01T00:00:00Z", { active: false }),
      ],
    },
  ]),
];

describe("images in use, from revisions", () => {
  it("lists each image once with where it runs and since when", () => {
    const images = imagesInUse(envs);
    expect(images.map((i) => i.repository)).toEqual(["orders-api", "orders-bff"]);
    const api = images[0]!;
    expect(api.digest).toBe("sha256:aaa");
    expect(api.runs.map((r) => `${r.env}/${r.app}`)).toEqual([
      "dev/ca-orders-d-eus-api",
      "prod/ca-orders-p-eus-api",
    ]);
    expect(api.since).toBe("2026-12-26T10:00:00Z");
    expect(images[1]!.tag).toBe("2026.12.19.1");
  });

  it("keeps to one registry, by name or login server", () => {
    expect(imagesInUse(envs, "acrshareddeus")).toHaveLength(2);
    expect(imagesInUse(envs, "acrshareddeus.azurecr.io")).toHaveLength(2);
    expect(imagesInUse(envs, "acrother")).toHaveLength(0);
    expect(registriesInUse(envs)).toEqual(["acrshareddeus"]);
  });

  it("filters by every word and groups by repository or app", () => {
    const images = imagesInUse(envs);
    expect(filterImages(images, "bff")).toHaveLength(1);
    expect(filterImages(images, "prod api")).toHaveLength(1);
    expect(filterImages(images, "")).toHaveLength(2);
    expect(byRepository(images).map((g) => g.label)).toEqual(["orders-api", "orders-bff"]);
    const apps = byApp(images, ["dev", "prod"]);
    expect(apps.map((g) => g.label)).toEqual([
      "dev · ca-orders-d-eus-api",
      "dev · ca-orders-d-eus-bff",
      "prod · ca-orders-p-eus-api",
    ]);
    expect(apps[2]!.images[0]!.repository).toBe("orders-api");
  });

  it("writes numbers compactly", () => {
    expect(compact(950)).toBe("950");
    expect(compact(1234)).toBe("1.2k");
    expect(compact(56_000)).toBe("56k");
    expect(compact(3_400_000)).toBe("3.4M");
  });
});
