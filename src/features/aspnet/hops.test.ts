// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { clientCallsIn, clientOperation, resolveHops, sameOperation, findUseCase, type HopLookup } from "./hops";
import { minimalApiRoutes, type CSharpSource } from "./minimalApi";
import { launchSettingsPorts, projectOfPath, runStartsProject, projectRef } from "./projects";

/** Snippets of a shop's backend: its BFF and API, laid out as in a real solution. */
const ROOT = fileURLToPath(new URL("./__fixtures__/orders/", import.meta.url)).replace(/\/$/, "");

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

const BFF = join(ROOT, "bff/Acme.Orders.Web/Endpoints/V1/BffOrderEndpoints.cs");
const API = join(ROOT, "api/Acme.Orders.Api/Endpoints/V1/RestfulOrderEndpoints.cs");
const BFF_USE_CASE = join(ROOT, "bff/Acme.Orders.Web.Business/UseCases/CreateOrderUseCase.cs");
const API_USE_CASE = join(ROOT, "api/Acme.Orders.Api.Business/UseCases/CreateShopOrderUseCase.cs");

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

describe("a BFF's and an API's routes", () => {
  const routes = minimalApiRoutes(routeSources);

  it("follows route groups passed to plain helper methods, in the right project", () => {
    const post = routes.filter((r) => r.methods.includes("POST") && r.path === BFF);
    expect(post.map((r) => r.template)).toContain("/api/v{version:apiVersion}/orders");
    const create = routes.find((r) => r.name === "CreateShopOrderV1")!;
    expect(create.template).toBe("/api/v{version:apiVersion}/shops/{shopId}/orders");
    expect(create.line).toBe(21);
    // Both projects declare MapV1OrderEndpoints and MapPostEndpoints: no route crosses over.
    expect(routes.some((r) => r.path === API && r.template.includes("/orders/{orderId}/dishes"))).toBe(false);
    expect(routes.filter((r) => r.path === BFF).every((r) => !r.template.includes("shops"))).toBe(true);
  });

  it("reads the policy, response type and use case of each route", () => {
    const bffPost = routes.find((r) => r.name === "CreateOrderV1")!;
    expect(bffPost.line).toBe(180);
    expect(bffPost).toMatchObject({
      authorization: "AuthPolicy.Orders.Write",
      responseType: "UpsertOrderViewModel",
      useCaseType: "ICreateOrderUseCase",
    });
    const dishes = routes.find((r) => r.name === "GetOrderDishesV1")!;
    expect(dishes).toMatchObject({
      template: "/api/v{version:apiVersion}/orders/{orderId}/dishes",
      responseType: "GetOrderDishesViewModel",
      useCaseType: "IGetOrderDishesUseCase",
      authorization: "AuthPolicy.Orders.Read",
    });
  });
});

describe("hop helpers", () => {
  it("finds a use case, its client call and the client's operation", () => {
    const text = readFileSync(BFF_USE_CASE, "utf8");
    expect(findUseCase(text, "ICreateOrderUseCase")).toEqual({
      className: "CreateOrderUseCase",
      line: lineOf(BFF_USE_CASE, "ExecuteAsync("),
      symbol: "CreateOrderUseCase.ExecuteAsync",
    });
    expect(clientCallsIn(text)).toEqual([
      {
        client: "IOrdersApiAsUserClient",
        method: "CreateShopOrderV1Async",
        line: lineOf(BFF_USE_CASE, "_apiClient.CreateShopOrderV1Async"),
      },
    ]);
    const client = sources.find((s) => s.path.endsWith("AsUserApiClient.g.cs"))!;
    expect(clientOperation(client.text, "CreateShopOrderV1Async")).toEqual({
      method: "POST",
      path: "/api/v1/shops/{shopId}/orders",
    });
    expect(sameOperation("CreateShopOrderV1Async", "CreateShopOrderV1")).toBe("exact");
    expect(sameOperation("CreateShopOrderV2Async", "CreateShopOrderV1")).toBe("unversioned");
    expect(sameOperation("CreateOrderV1Async", "CreateShopOrderV1")).toBeNull();
  });

  it("reads launch profile ports and which run configuration starts a project", () => {
    expect(
      launchSettingsPorts(
        '﻿{"profiles":{"Bff":{"applicationUrl":"https://localhost:5501;http://localhost:5500"},"Docker":{"applicationUrl":"http://example.com:80"}}}',
      ),
    ).toEqual([5500, 5501]);
    expect(
      launchSettingsPorts(readFileSync(join(ROOT, "bff/Acme.Orders.Web/Properties/launchSettings.json"), "utf8")),
    ).toEqual([]);
    const web = projectRef(join(ROOT, "bff/Acme.Orders.Web/Acme.Orders.Web.csproj"));
    expect(projectOfPath(BFF, csprojs)).toEqual(web);
    expect(runStartsProject({ name: "BFF", cwd: web.dir, args: [] }, web)).toBe(true);
    expect(runStartsProject({ name: "BFF", cwd: ROOT, args: ["run", "--project", "bff/Acme.Orders.Web"] }, web)).toBe(
      true,
    );
    expect(runStartsProject({ name: "API", cwd: ROOT, args: ["run", "--project", "api/Acme.Orders.Api"] }, web)).toBe(
      false,
    );
  });
});

describe("the hops of a request", () => {
  it("goes from the BFF route through its use case and client to the API route", async () => {
    const hops = await resolveHops(lookup(), "POST", "http://localhost:5173/api/v1/orders");
    expect(hops).toHaveLength(2);
    expect(hops[0]).toMatchObject({
      label: "BFF",
      project: "Acme.Orders.Web",
      method: "POST",
      template: "/api/v{version:apiVersion}/orders",
      route: { path: BFF, line: 180, symbol: "CreateOrderV1" },
      useCase: { path: BFF_USE_CASE, symbol: "CreateOrderUseCase.ExecuteAsync" },
      calls: { path: BFF_USE_CASE, symbol: "IOrdersApiAsUserClient.CreateShopOrderV1Async" },
      authorization: "AuthPolicy.Orders.Write",
    });
    expect(hops[1]).toMatchObject({
      label: "API",
      project: "Acme.Orders.Api",
      template: "/api/v{version:apiVersion}/shops/{shopId}/orders",
      route: { path: API, line: 21, symbol: "CreateShopOrderV1" },
      useCase: {
        path: API_USE_CASE,
        line: lineOf(API_USE_CASE, "ExecuteAsync("),
        symbol: "CreateShopOrderUseCase.ExecuteAsync",
      },
      authorization: "AuthPolicy.Orders.Write",
      responseType: "CreateOrderResponse",
    });
    expect(hops[1]!.calls).toBeUndefined();
  });

  it("falls back to the generated client's method and path when the API route has no name", async () => {
    const routes = minimalApiRoutes(routeSources).map((r) =>
      r.name === "CreateShopOrderV1" ? { ...r, name: null } : r,
    );
    const hops = await resolveHops(lookup(routes), "POST", "http://localhost:5173/api/v1/orders");
    expect(hops[1]?.route).toMatchObject({ path: API, line: 21 });
  });

  it("prefers the project that serves the request's port", async () => {
    const routes = minimalApiRoutes(routeSources);
    // An API route with the BFF's path: only the port tells them apart.
    const twin = {
      ...routes.find((r) => r.name === "CreateShopOrderV1")!,
      template: "/api/v{version:apiVersion}/orders",
    };
    const ports = { "Acme.Orders.Api": [5600], "Acme.Orders.Web": [5500] };
    const toApi = await resolveHops(lookup([twin, ...routes], ports), "POST", "http://localhost:5600/api/v1/orders");
    expect(toApi[0]?.project).toBe("Acme.Orders.Api");
    const toBff = await resolveHops(lookup([twin, ...routes], ports), "POST", "http://localhost:5500/api/v1/orders");
    expect(toBff[0]?.project).toBe("Acme.Orders.Web");
  });

  it("names the dishes list's response type", async () => {
    const hops = await resolveHops(
      lookup(),
      "GET",
      "https://localhost:5500/api/v1/orders/9b0d30f8/dishes?page=1&pageSize=1",
    );
    expect(hops[0]).toMatchObject({ responseType: "GetOrderDishesViewModel", route: { symbol: "GetOrderDishesV1" } });
  });

  it("finds nothing for a request no route serves", async () => {
    expect(await resolveHops(lookup(), "GET", "http://localhost:5173/nothing")).toEqual([]);
  });
});
