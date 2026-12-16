import { describe, expect, it } from "vitest";
import type { EndpointEntry } from "@/workbench/contributions";
import { byPath, endpointRow, filterEndpoints, groupBy, navigationTarget, relativeTo } from "./model";

function entry(overrides: Partial<EndpointEntry> = {}): EndpointEntry {
  return {
    method: "GET",
    url: "/photos/{id}",
    controller: "PhotosController",
    methodName: "show",
    path: "/project/src/photos.rs",
    rel: "src/photos.rs",
    line: 0,
    col: 4,
    ...overrides,
  };
}

describe("Endpoints tool window model", () => {
  it("maps the shared endpoint entry into display data", () => {
    const row = endpointRow(entry({ framework: "FastAPI" }), 0, null);
    expect(row).toMatchObject({
      method: "GET",
      path: "/photos/{id}",
      target: "PhotosController.show",
      targetClass: "PhotosController",
      framework: "FastAPI",
      type: "HTTP",
      file: "/project/src/photos.rs",
      line: 0,
      col: 4,
    });
  });

  it("uses the shared 0-based declaration coordinates unchanged", () => {
    expect(navigationTarget(endpointRow(entry({ line: 0, col: 0 }), 0, null))).toEqual({
      path: "/project/src/photos.rs",
      line: 0,
      col: 0,
    });
  });

  it("lists a resource's own routes before the ones below it", () => {
    const rows = ["POST /todos/{id}/reopen", "DELETE /todos/{id}", "POST /todos", "GET /todos/{id}", "GET /todos"].map(
      (r, i) => endpointRow(entry({ method: r.split(" ")[0]!, url: r.split(" ")[1]! }), i, null),
    );
    expect(byPath(rows).map((r) => `${r.method} ${r.path}`)).toEqual([
      "GET /todos",
      "POST /todos",
      "GET /todos/{id}",
      "DELETE /todos/{id}",
      "POST /todos/{id}/reopen",
    ]);
  });

  it("defaults built-in endpoints to Spring and plugin endpoints to Plugin", () => {
    expect(endpointRow(entry(), 0, null).framework).toBe("Spring");
    expect(endpointRow(entry({ pluginId: "demo" }), 0, null).framework).toBe("Plugin");
  });

  it("matches every whitespace-separated search word", () => {
    const rows = [
      endpointRow(entry(), 0, null),
      endpointRow(entry({ method: "POST", url: "/users", controller: "UsersController" }), 1, null),
    ];
    expect(filterEndpoints(rows, "photos get")).toEqual([rows[0]]);
    expect(filterEndpoints(rows, "photos show")).toEqual([rows[0]]);
    expect(filterEndpoints(rows, "")).toEqual(rows);
  });

  it("groups in first-use order and makes project-relative paths", () => {
    const rows = [endpointRow(entry(), 0, null), endpointRow(entry({ path: "/project/other.rs" }), 1, null)];
    expect(groupBy(rows, (e) => e.type).map((g) => [g.key, g.endpoints.length])).toEqual([["HTTP", 2]]);
    expect(relativeTo("/project", "/project/src/photos.rs")).toBe("src/photos.rs");
    expect(relativeTo("/project/", "/project/src/photos.rs")).toBe("src/photos.rs");
    expect(relativeTo("C:\\project", "C:\\project\\src\\photos.rs")).toBe("src\\photos.rs");
    expect(relativeTo("/project", "/elsewhere/photos.rs")).toBe("/elsewhere/photos.rs");
  });
});
