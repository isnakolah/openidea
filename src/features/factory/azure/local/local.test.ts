import { describe, expect, it } from "vitest";
import type { AzAppDetail, AzAppSummary, AzConfigCompare, AzLocalSetup } from "@/platform/ipc";
import { envToCompare, groupRows, localVsRemote, normKey, settingsEnvironments, type RemoteSide } from "./diff";
import { isSecretHeader, rebuildRequest, roleOfApp, toCurl, toHttpFile } from "./replay";

describe("replaying a request here", () => {
  const request = {
    method: "get",
    url: "https://ca-orders-np-eus-bff.example/api/v1/certificates?expiringWithin=30&code=***&access_token=abc",
    dimensions: [
      { key: "X-OrganizationId", value: "org-1" },
      { key: "Authorization", value: "Bearer abc" },
      { key: "X-Api-Key", value: "k" },
      { key: "X-Session-Token", value: "t" },
      { key: "X-Forwarded-Auth", value: "Basic dXNlcjpwYXNz" },
      { key: "Cookie", value: "a=b" },
      { key: "RequestPath", value: "/api" },
    ],
  };

  it("keeps method, path and query, and leaves out every header that carries a credential", () => {
    const local = rebuildRequest(request, "http://localhost:5090/");
    expect(local.method).toBe("GET");
    expect(local.url).toBe("http://localhost:5090/api/v1/certificates?expiringWithin=30");
    expect(local.headers).toEqual([{ name: "X-OrganizationId", value: "org-1" }]);
    expect(local.left).toEqual(["code", "access_token", "X-Api-Key", "X-Session-Token", "X-Forwarded-Auth"]);
  });

  it("knows the headers that must not be sent again", () => {
    for (const name of ["Authorization", "cookie", "X-API-KEY", "Ocp-Apim-Subscription-Key", "X-Client-Secret"])
      expect(isSecretHeader(name), name).toBe(true);
    expect(isSecretHeader("X-Anything", "Bearer x")).toBe(true);
    expect(isSecretHeader("X-OrganizationId", "org-1")).toBe(false);
  });

  it("rebuilds a bare path", () => {
    expect(rebuildRequest({ method: "POST", url: "api/x?y=1", dimensions: [] }, "http://localhost:5080").url).toBe(
      "http://localhost:5080/api/x",
    );
  });

  it("writes it for the HTTP Client and for curl", () => {
    const local = rebuildRequest(request, "http://localhost:5090");
    expect(toHttpFile(local, "Replay of 4bf92f35")).toBe(
      "### Replay of 4bf92f35\nGET http://localhost:5090/api/v1/certificates?expiringWithin=30\nX-OrganizationId: org-1\n",
    );
    const curl = toCurl(local);
    expect(curl.args).toEqual([
      "-sS",
      "-i",
      "-X",
      "GET",
      "-H",
      "X-OrganizationId: org-1",
      "http://localhost:5090/api/v1/certificates?expiringWithin=30",
    ]);
    expect(curl.display).toBe(
      "curl -sS -i -X GET -H 'X-OrganizationId: org-1' 'http://localhost:5090/api/v1/certificates?expiringWithin=30'",
    );
    expect(roleOfApp("ca-orders-np-eus-bff")).toBe("bff");
  });
});

const setup: AzLocalSetup = {
  truncated: false,
  aspire: {
    project: "Orders.AppHost",
    resources: [
      { name: "postgres", kind: "postgres", detail: null },
      { name: "certdb", kind: "database", detail: null },
      { name: "servicebus", kind: "serviceBus", detail: null },
      { name: "api", kind: "project", detail: null },
      { name: "mail", kind: "container", detail: "mailhog/mailhog" },
    ],
    environment: [{ resource: "api", key: "Certificates__Issuer" }],
  },
  projects: [
    {
      name: "Orders.AppHost",
      path: "Orders.AppHost/Orders.AppHost.csproj",
      role: "apphost",
      web: false,
      aspireHost: true,
      profiles: [],
      settings: [],
    },
    {
      name: "Orders.Api",
      path: "Orders.Api/Orders.Api.csproj",
      role: "api",
      web: true,
      aspireHost: false,
      profiles: [
        {
          name: "http",
          urls: ["http://localhost:5080"],
          environment: [
            { key: "ASPNETCORE_ENVIRONMENT", value: "Development", masked: false, source: "launchSettings.json" },
          ],
        },
      ],
      settings: [
        { key: "Features:Rotation", value: "true", masked: false, source: "appsettings.json" },
        { key: "Paging:Size", value: "50", masked: false, source: "appsettings.json" },
        { key: "Paging:Size", value: "10", masked: false, source: "appsettings.Development.json" },
        { key: "Db:Password", value: null, masked: true, source: "appsettings.Development.json" },
        { key: "Logging:LogLevel:Default", value: "Information", masked: false, source: "appsettings.json" },
      ],
    },
  ],
};

const app = (name: string): AzAppSummary => ({
  id: name,
  name,
  role: roleOfApp(name),
  latestRevision: `${name}--r1`,
  runningStatus: "Running",
  fqdn: null,
  revisions: [],
});

const config: AzConfigCompare = {
  envs: ["nonprod"],
  keys: [
    ["Certificates:Issuer", "nonprod", ""],
    ["Paging:Size", null, "50"],
    ["Paging:Size", "dev", "5"],
    ["Features:Rotation", "nonprod", "true"],
    ["Only:There", null, "x"],
  ].map(([key, label, value]) => ({
    key: key!,
    label: label ?? null,
    cells: [
      {
        env: "nonprod",
        present: true,
        value: value ?? null,
        masked: false,
        keyVaultRef: null,
        contentType: null,
        lastModified: null,
        locked: false,
      },
    ],
  })),
};

const remote: RemoteSide = {
  envLabel: "Nonprod",
  env: "nonprod",
  apps: [app("ca-orders-np-eus-api"), app("ca-orders-np-eus-bff")],
  details: {
    "ca-orders-np-eus-api": {
      ingress: { external: false, fqdn: "x", targetPort: 8080, transport: "auto" },
      env: [
        { container: "api", name: "Db__Password", source: { kind: "secret", name: "db-password" } },
        { container: "api", name: "ASPNETCORE_ENVIRONMENT", source: { kind: "value" } },
      ],
    } as unknown as AzAppDetail,
  },
  config,
  resources: [
    { id: "1", name: "psql-orders-np-eus", kind: "postgres", type: "", location: "", resourceGroup: "" },
    { id: "2", name: "kv-orders-np-eus", kind: "keyVault", type: "", location: "", resourceGroup: "" },
    { id: "3", name: "ca-env", kind: "containerAppEnvironment", type: "", location: "", resourceGroup: "" },
  ],
};

describe("your machine vs nonprod", () => {
  const rows = localVsRemote(setup, remote, { role: "api", environment: "Development", profile: null });
  const row = (key: string) => rows.find((r) => r.key === key)!;

  it("lines up the apps by role", () => {
    expect(row("app:api")).toMatchObject({ state: "same", here: "Orders.Api · http://localhost:5080" });
    expect(row("app:api").there).toContain("internal, port 8080");
    expect(row("app:bff").state).toBe("onlyThere");
  });

  it("lines up the resources by kind", () => {
    expect(row("resource:postgres")).toMatchObject({ state: "same", here: "postgres, certdb" });
    expect(row("resource:serviceBus").state).toBe("onlyHere");
    expect(row("resource:keyVault").state).toBe("onlyThere");
    expect(row("resource:container").here).toBe("mail (mailhog/mailhog)");
    expect(rows.some((r) => r.key === "resource:containerAppEnvironment")).toBe(false);
  });

  it("compares settings where both values are shown, and never a secret", () => {
    expect(normKey("Certificates__Issuer")).toBe("certificates:issuer");
    // Set by the AppHost here, empty in nonprod: that is what explains a failure.
    expect(row("setting:certificates:issuer")).toMatchObject({ state: "different", group: "Certificates" });
    // appsettings.Development.json wins over appsettings.json; the label-less key over another label's.
    expect(row("setting:paging:size")).toMatchObject({ state: "different" });
    expect(row("setting:paging:size").here).toContain("10");
    expect(row("setting:features:rotation").state).toBe("same");
    expect(row("setting:db:password").state).toBe("unknown");
    expect(row("setting:db:password").here).not.toContain("hunter");
    expect(row("setting:aspnetcore_environment").state).toBe("unknown");
    expect(row("setting:only:there").state).toBe("onlyThere");
    expect(row("setting:logging:loglevel:default").state).toBe("onlyHere");
  });

  it("shows only the differences by default, grouped, the worst first", () => {
    const view = groupRows(rows, "", false);
    expect(view.groups.map((g) => g.section)).toEqual([
      "apps",
      "resources",
      ...view.groups.filter((g) => g.section === "settings").map(() => "settings"),
    ]);
    const settings = view.groups.filter((g) => g.section === "settings");
    expect(settings[0]!.counts.different).toBeGreaterThan(0);
    expect(view.hidden).toBeGreaterThan(0);
    expect(view.groups.flatMap((g) => g.rows).every((r) => r.state !== "same" && r.state !== "unknown")).toBe(true);
    const filtered = groupRows(rows, "paging", true);
    expect(filtered.groups.flatMap((g) => g.rows).map((r) => r.what)).toEqual(["Paging:Size"]);
    expect(groupRows(rows, "", true).hidden).toBe(0);
  });

  it("knows the environments a project has settings for", () => {
    expect(settingsEnvironments(setup.projects[1])).toEqual(["Development"]);
  });
});

describe("envToCompare", () => {
  it("prefers an environment named nonprod, else the last one before prod", () => {
    const env = (name: string, prod = false) => ({ name, prod });
    expect(envToCompare([env("dev"), env("non-prod"), env("prod", true)])).toBe("non-prod");
    expect(envToCompare([env("dev"), env("test"), env("prod", true)])).toBe("test");
    expect(envToCompare([env("prod", true)])).toBe("prod");
    expect(envToCompare([])).toBeNull();
  });
});
