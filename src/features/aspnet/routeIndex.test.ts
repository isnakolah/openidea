import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectInfo } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { provideRunOutput } from "@/workbench/contributions";
import {
  handlerFor,
  hopLogsFor,
  hopsRunning,
  registerAspNetRequestLinker,
  rememberHopProject,
  serverLogFor,
} from "./routeIndex";
import { projectRef } from "./projects";

const ROOT = join(process.cwd(), "fixtures/aspnet-minimal-api");

function files(dir = ROOT): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "bin" || name === "obj" ? [] : files(path);
    return name.endsWith(".cs") ? [path] : [];
  });
}

const ROUTE_FILES = /\.\s*Map[A-Z]\w*\s*\(|\bconst\s+string\b/;

vi.mock("@/platform/textSearch", () => ({
  streamSearch: vi.fn(async (_request: unknown, _query: unknown, onFile: (f: { path: string }) => void) => {
    for (const path of files()) if (ROUTE_FILES.test(readFileSync(path, "utf8"))) onFile({ path });
    return null;
  }),
}));

vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  const ok = <T>(data: T) => Promise.resolve({ status: "ok" as const, data });
  return {
    ...real,
    isTauri: () => true,
    commands: {
      ...real.commands,
      fsReadText: (path: string) => ok(readFileSync(path, "utf8")),
      lspWorkspaceSymbols: () => ok([]),
      findFilesNamed: (name: string) => ok(files().filter((p) => p.endsWith(`/${name}`))),
    },
  };
});

let dispose: () => void;
beforeEach(() => {
  useProject.setState({ project: { root: ROOT, name: "todos", trusted: true } as ProjectInfo });
  dispose = registerAspNetRequestLinker();
});
afterEach(() => {
  dispose();
  provideRunOutput(undefined);
  useProject.setState({ project: null });
});

const lineOf = (rel: string, needle: string) =>
  readFileSync(join(ROOT, rel), "utf8")
    .split("\n")
    .findIndex((l) => l.includes(needle));

describe("Handled by", () => {
  it("links a request to its command's HandleAsync and to the endpoint that maps it", async () => {
    const link = await handlerFor({
      method: "POST",
      url: "https://localhost:7187/api/v1/todos/3/complete",
      status: 200,
      traceId: null,
    });
    const handlerRel = "Features/Todos/Commands/CompleteTodoCommand.cs";
    const endpointRel = "Features/Todos/TodoEndpoints.cs";
    expect(link).toEqual({
      kind: "handler",
      label: "CompleteTodoCommand",
      handler: {
        path: join(ROOT, handlerRel),
        line: lineOf(handlerRel, "HandleAsync(CompleteTodoCommand"),
        symbol: "CompleteTodoCommand.HandleAsync",
      },
      endpoint: { path: join(ROOT, endpointRel), line: lineOf(endpointRel, "todos.MapPost(Routes.Todos.Complete") },
      hops: [
        {
          label: "TodoEndpoints",
          project: null,
          method: "POST",
          template: "/api/v1/todos/{id:int}/complete",
          route: {
            path: join(ROOT, endpointRel),
            line: lineOf(endpointRel, "todos.MapPost(Routes.Todos.Complete"),
            symbol: "CompleteTodoCommand",
          },
          useCase: {
            path: join(ROOT, handlerRel),
            line: lineOf(handlerRel, "HandleAsync(CompleteTodoCommand"),
            symbol: "CompleteTodoCommand.HandleAsync",
          },
          authorization: null,
          responseType: null,
        },
      ],
    });
  });

  it("greys out library requests and leaves other sites alone", async () => {
    const swagger = await handlerFor({
      method: "GET",
      url: "https://localhost:7187/swagger/v1/swagger.json",
      status: 200,
      traceId: null,
    });
    expect(swagger).toEqual({ kind: "library", label: "Swashbuckle · library" });
    expect(
      await handlerFor({ method: "GET", url: "https://example.com/api/v1/todos", status: 200, traceId: null }),
    ).toBeNull();
    expect(
      await handlerFor({ method: "GET", url: "http://localhost:5187/nothing/here", status: 404, traceId: null }),
    ).toBeNull();
  });

  it("falls back to the endpoint when no handler type is found", async () => {
    const link = await handlerFor({ method: "GET", url: "http://localhost:5187/health", status: 200, traceId: null });
    expect(link).toMatchObject({ kind: "handler", label: "Health", handler: { path: join(ROOT, "Program.cs") } });
  });
});

describe("Server log", () => {
  const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
  const lines = [
    "info: Microsoft.Hosting.Lifetime[14] Now listening on: http://localhost:5187",
    `info: Todos.Api.Features.Todos.Commands.CreateTodoCommandHandler[0] => SpanId:00f067aa0ba902b7, TraceId:${traceId}, ParentId:0000000000000000 => Created todo 1`,
    "info: other => TraceId:0af7651916cd43dd8448eb211c80319c => Created todo 2",
  ];

  it("returns the request's lines, matched by its trace id", async () => {
    provideRunOutput({
      subscribe: () => () => {},
      linesMatching: (matches, limit = 200) => lines.filter(matches).slice(0, limit),
    });
    expect(await serverLogFor(traceId)).toEqual([lines[1]]);
    expect(await serverLogFor("11111111111111111111111111111111")).toEqual([]);
  });

  it("is unavailable when the app's log carries no trace ids", async () => {
    provideRunOutput({ subscribe: () => () => {}, linesMatching: (matches) => [lines[0]!].filter(matches) });
    expect(await serverLogFor(traceId)).toBeNull();
    provideRunOutput(undefined);
    expect(await serverLogFor(traceId)).toBeNull();
  });
});

describe("Hop logs", () => {
  const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
  const bff = projectRef("/src/bff/Ra.CertificationManager.Web/Ra.CertificationManager.Web.csproj");
  const api = projectRef("/src/api/Ra.CertificationManager.Api/Ra.CertificationManager.Api.csproj");
  const hop = (label: string, project: string) => ({
    label,
    project,
    method: "POST",
    template: "/",
    route: { path: "/x.cs", line: 0, symbol: "x" },
  });
  const sessions = {
    bff: [
      "info: Microsoft.AspNetCore.Hosting.Diagnostics[1]",
      `      => SpanId:aa, TraceId:${traceId}, ParentId:00`,
      "      Request starting HTTP/1.1 POST http://localhost:5500/api/v1/scopes",
    ],
    api: [`fail: Ra.CertificationManager.Api[0] => TraceId:${traceId} => boom`],
    other: ["Now listening on: http://localhost:5173"],
  };

  it("gives each hop the lines of the run console that runs its project", async () => {
    rememberHopProject(bff);
    rememberHopProject(api);
    const lines = (name: keyof typeof sessions, matches: (l: string) => boolean) => sessions[name].filter(matches);
    provideRunOutput({
      subscribe: () => () => {},
      sessionLinesMatching: (matches) => [
        { configId: "api", name: "API", cwd: api.dir, args: [], lines: lines("api", matches) },
        {
          configId: "bff",
          name: "BFF",
          cwd: "/src",
          args: ["run", "--project", "bff/Ra.CertificationManager.Web"],
          lines: lines("bff", matches),
        },
        { configId: "vite", name: "npm run dev", cwd: "/src/frontend", args: [], lines: lines("other", matches) },
      ],
    });
    const logs = await hopLogsFor(traceId, [hop("BFF", bff.name), hop("API", api.name), hop("Other", "Gone")]);
    expect(logs).toEqual([
      { label: "BFF", project: bff.name, lines: [sessions.bff[1]] },
      { label: "API", project: api.name, lines: sessions.api },
      { label: "Other", project: "Gone", lines: null },
    ]);
    // A console that never prints trace ids can't be searched.
    const none = await hopLogsFor("11111111111111111111111111111111", [hop("BFF", bff.name)]);
    expect(none).toEqual([{ label: "BFF", project: bff.name, lines: [] }]);
  });

  it("says which hops a live Run session serves", () => {
    rememberHopProject(bff);
    rememberHopProject(api);
    provideRunOutput({
      subscribe: () => () => {},
      sessionLinesMatching: () => [
        { configId: "api", name: "API", cwd: api.dir, args: [], lines: [], running: false },
        { configId: "bff", name: "BFF", cwd: bff.dir, args: [], lines: [], running: true },
      ],
    });
    expect(hopsRunning([hop("BFF", bff.name), hop("API", api.name), hop("Other", "Gone")])).toEqual([
      true,
      false,
      false,
    ]);
  });
});
