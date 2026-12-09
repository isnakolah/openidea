// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { clientCallsIn, clientOperation, resolveHops, sameOperation, findUseCase, type HopLookup } from "./hops";
import { minimalApiRoutes, type CSharpSource } from "./minimalApi";
import { launchSettingsPorts, projectOfPath, runStartsProject, projectRef } from "./projects";

/** Snippets of CertMngr (IntegrationCertmngr/source/backend), its BFF and API kept as laid out there. */
const ROOT = fileURLToPath(new URL("./__fixtures__/certmngr/", import.meta.url)).replace(/\/$/, "");

function walk(dir = ROOT): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const all = walk();
const csprojs = all.filter((p) => p.endsWith(".csproj"));
const sources: CSharpSource[] = all
  .filter((p) => p.endsWith(".cs"))
  .map((path) => ({ path, rel: relative(ROOT, path), text: readFileSync(path, "utf8") }));
const routeSources = sources.filter((s) => /\.\s*Map[A-Z]\w*\s*\(|\bconst\s+string\b/.test(s.text));

const BFF = join(ROOT, "bff/Ra.CertificationManager.Web/Endpoints/V1/BffScopeEndpoints.cs");
const API = join(ROOT, "api/Ra.CertificationManager.Api/Endpoints/V1/RestfulScopeEndpoints.cs");
const BFF_USE_CASE = join(ROOT, "bff/Ra.CertificationManager.Web.Business/UseCases/CreateScopeUseCase.cs");
const API_USE_CASE = join(ROOT, "api/Ra.CertificationManager.Api.Business/UseCases/CreateOrganizationScopeUseCase.cs");

const lineOf = (path: string, needle: string) =>
  readFileSync(path, "utf8")
    .split("\n")
    .findIndex((l) => l.includes(needle));

function lookup(routes = minimalApiRoutes(routeSources), ports: Record<string, number[]> = {}): HopLookup {
  return {
    routes,
    projectOf: async (path) => projectOfPath(path, csprojs),
    implementations: async (iface) => sources.filter((s) => s.text.includes(iface)),
    clientMethods: async (method) => sources.filter((s) => s.text.includes(method)),
    portsOf: async (project) => ports[project.name] ?? [],
  };
}

describe("CertMngr's routes", () => {
  const routes = minimalApiRoutes(routeSources);

  it("follows route groups passed to plain helper methods, in the right project", () => {
    const post = routes.filter((r) => r.methods.includes("POST") && r.path === BFF);
    expect(post.map((r) => r.template)).toContain("/api/v{version:apiVersion}/scopes");
    const create = routes.find((r) => r.name === "CreateOrganizationScopeV1")!;
    expect(create.template).toBe("/api/v{version:apiVersion}/organizations/{organizationId}/scopes");
    expect(create.line).toBe(21);
    // Both projects declare MapV1ScopeEndpoints and MapPostEndpoints: no route crosses over.
    expect(routes.some((r) => r.path === API && r.template.includes("/scopes/{scopeId}/farms"))).toBe(false);
    expect(routes.filter((r) => r.path === BFF).every((r) => !r.template.includes("organizations"))).toBe(true);
  });

  it("reads the policy, response type and use case of each route", () => {
    const bffPost = routes.find((r) => r.name === "CreateScopeV1")!;
    expect(bffPost.line).toBe(180);
    expect(bffPost).toMatchObject({
      authorization: "AuthPolicy.CertificationScope.Write",
      responseType: "UpsertScopeViewModel",
      useCaseType: "ICreateScopeUseCase",
    });
    const farms = routes.find((r) => r.name === "GetScopeFarmsV1")!;
    expect(farms).toMatchObject({
      template: "/api/v{version:apiVersion}/scopes/{scopeId}/farms",
      responseType: "GetScopeFarmsViewModel",
      useCaseType: "IGetScopeFarmsUseCase",
      authorization: "AuthPolicy.CertificationScope.Read",
    });
  });
});

describe("hop helpers", () => {
  it("finds a use case, its client call and the client's operation", () => {
    const text = readFileSync(BFF_USE_CASE, "utf8");
    expect(findUseCase(text, "ICreateScopeUseCase")).toEqual({
      className: "CreateScopeUseCase",
      line: lineOf(BFF_USE_CASE, "ExecuteAsync("),
      symbol: "CreateScopeUseCase.ExecuteAsync",
    });
    expect(clientCallsIn(text)).toEqual([
      {
        client: "ICertificationManagerApiAsUserClient",
        method: "CreateOrganizationScopeV1Async",
        line: lineOf(BFF_USE_CASE, "_apiClient.CreateOrganizationScopeV1Async"),
      },
    ]);
    const client = sources.find((s) => s.path.endsWith("AsUserApiClient.g.cs"))!;
    expect(clientOperation(client.text, "CreateOrganizationScopeV1Async")).toEqual({
      method: "POST",
      path: "/api/v1/organizations/{organizationId}/scopes",
    });
    expect(sameOperation("CreateOrganizationScopeV1Async", "CreateOrganizationScopeV1")).toBe("exact");
    expect(sameOperation("CreateOrganizationScopeV2Async", "CreateOrganizationScopeV1")).toBe("unversioned");
    expect(sameOperation("CreateScopeV1Async", "CreateOrganizationScopeV1")).toBeNull();
  });

  it("reads launch profile ports and which run configuration starts a project", () => {
    expect(
      launchSettingsPorts(
        '﻿{"profiles":{"Bff":{"applicationUrl":"https://localhost:5501;http://localhost:5500"},"Docker":{"applicationUrl":"http://example.com:80"}}}',
      ),
    ).toEqual([5500, 5501]);
    expect(
      launchSettingsPorts(
        readFileSync(join(ROOT, "bff/Ra.CertificationManager.Web/Properties/launchSettings.json"), "utf8"),
      ),
    ).toEqual([]);
    const web = projectRef(join(ROOT, "bff/Ra.CertificationManager.Web/Ra.CertificationManager.Web.csproj"));
    expect(projectOfPath(BFF, csprojs)).toEqual(web);
    expect(runStartsProject({ name: "BFF", cwd: web.dir, args: [] }, web)).toBe(true);
    expect(
      runStartsProject({ name: "BFF", cwd: ROOT, args: ["run", "--project", "bff/Ra.CertificationManager.Web"] }, web),
    ).toBe(true);
    expect(
      runStartsProject({ name: "API", cwd: ROOT, args: ["run", "--project", "api/Ra.CertificationManager.Api"] }, web),
    ).toBe(false);
  });
});

describe("the hops of a request", () => {
  it("goes from the BFF route through its use case and client to the API route", async () => {
    const hops = await resolveHops(lookup(), "POST", "http://localhost:5173/api/v1/scopes");
    expect(hops).toHaveLength(2);
    expect(hops[0]).toMatchObject({
      label: "BFF",
      project: "Ra.CertificationManager.Web",
      method: "POST",
      template: "/api/v{version:apiVersion}/scopes",
      route: { path: BFF, line: 180, symbol: "CreateScopeV1" },
      useCase: { path: BFF_USE_CASE, symbol: "CreateScopeUseCase.ExecuteAsync" },
      calls: { path: BFF_USE_CASE, symbol: "ICertificationManagerApiAsUserClient.CreateOrganizationScopeV1Async" },
      authorization: "AuthPolicy.CertificationScope.Write",
    });
    expect(hops[1]).toMatchObject({
      label: "API",
      project: "Ra.CertificationManager.Api",
      template: "/api/v{version:apiVersion}/organizations/{organizationId}/scopes",
      route: { path: API, line: 21, symbol: "CreateOrganizationScopeV1" },
      useCase: {
        path: API_USE_CASE,
        line: lineOf(API_USE_CASE, "ExecuteAsync("),
        symbol: "CreateOrganizationScopeUseCase.ExecuteAsync",
      },
      authorization: "AuthPolicy.CertificationScope.Write",
      responseType: "CreateScopeResponse",
    });
    expect(hops[1]!.calls).toBeUndefined();
  });

  it("falls back to the generated client's method and path when the API route has no name", async () => {
    const routes = minimalApiRoutes(routeSources).map((r) =>
      r.name === "CreateOrganizationScopeV1" ? { ...r, name: null } : r,
    );
    const hops = await resolveHops(lookup(routes), "POST", "http://localhost:5173/api/v1/scopes");
    expect(hops[1]?.route).toMatchObject({ path: API, line: 21 });
  });

  it("prefers the project that serves the request's port", async () => {
    const routes = minimalApiRoutes(routeSources);
    // An API route with the BFF's path: only the port tells them apart.
    const twin = {
      ...routes.find((r) => r.name === "CreateOrganizationScopeV1")!,
      template: "/api/v{version:apiVersion}/scopes",
    };
    const ports = { "Ra.CertificationManager.Api": [5600], "Ra.CertificationManager.Web": [5500] };
    const toApi = await resolveHops(lookup([twin, ...routes], ports), "POST", "http://localhost:5600/api/v1/scopes");
    expect(toApi[0]?.project).toBe("Ra.CertificationManager.Api");
    const toBff = await resolveHops(lookup([twin, ...routes], ports), "POST", "http://localhost:5500/api/v1/scopes");
    expect(toBff[0]?.project).toBe("Ra.CertificationManager.Web");
  });

  it("names the farms list's response type", async () => {
    const hops = await resolveHops(
      lookup(),
      "GET",
      "https://localhost:5500/api/v1/scopes/9b0d30f8/farms?page=1&pageSize=1",
    );
    expect(hops[0]).toMatchObject({ responseType: "GetScopeFarmsViewModel", route: { symbol: "GetScopeFarmsV1" } });
  });

  it("finds nothing for a request no route serves", async () => {
    expect(await resolveHops(lookup(), "GET", "http://localhost:5173/nothing")).toEqual([]);
  });
});
