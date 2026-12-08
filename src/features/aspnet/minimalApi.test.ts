// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  evaluate,
  Constants,
  handlerLine,
  libraryFor,
  matchTemplate,
  minimalApiRoutes,
  routeFor,
  type CSharpSource,
} from "./minimalApi";

const FIXTURE = fileURLToPath(new URL("../../../fixtures/aspnet-minimal-api/", import.meta.url));

function sources(dir = FIXTURE): CSharpSource[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "bin" || name === "obj" ? [] : sources(path);
    return name.endsWith(".cs") ? [{ path, rel: relative(FIXTURE, path), text: readFileSync(path, "utf8") }] : [];
  });
}

const lineOf = (rel: string, needle: string) =>
  readFileSync(join(FIXTURE, rel), "utf8")
    .split("\n")
    .findIndex((l) => l.includes(needle));

describe("the minimal-API route index of the fixture", () => {
  const routes = minimalApiRoutes(sources());
  const summary = routes.map((r) => `${r.methods.join(",")} ${r.template} ${r.name ?? "-"}`).sort();

  it("finds every Map call with its group prefixes and constant routes", () => {
    expect(summary).toEqual([
      "DELETE /api/v1/admin/completed PurgeCompletedCommand",
      "DELETE /api/v1/todos/{id:int} DeleteTodoCommand",
      "GET /api/v1/todos ListTodosQuery",
      "GET /api/v1/todos/{id:int} GetTodoQuery",
      "GET /health Health",
      "POST /api/v1/todos CreateTodoCommand",
      "POST /api/v1/todos/{id:int}/complete CompleteTodoCommand",
    ]);
  });

  it("points at the Map call and names the types that may handle it", () => {
    const create = routes.find((r) => r.name === "CreateTodoCommand")!;
    expect(create.rel).toBe(join("Features", "Todos", "TodoEndpoints.cs"));
    expect(create.line).toBe(lineOf(create.rel, "todos.MapPost(Routes.Todos.Collection"));
    const lineText = readFileSync(join(FIXTURE, create.rel), "utf8").split("\n")[create.line]!;
    expect(create.col).toBe(lineText.indexOf("MapPost"));
    expect(create.handlerTypes[0]).toBe("CreateTodoCommand");
    expect(create.owner).toBe("TodoEndpoints");
    const list = routes.find((r) => r.name === "ListTodosQuery")!;
    expect(list.handlerTypes).toContain("ListTodosQuery");
  });

  it("matches a request by method and template, route parameters included", () => {
    expect(routeFor(routes, "POST", "/api/v1/todos")?.name).toBe("CreateTodoCommand");
    expect(routeFor(routes, "GET", "/api/v1/todos?done=true")?.name).toBe("ListTodosQuery");
    expect(routeFor(routes, "GET", "/api/v1/todos/42")?.name).toBe("GetTodoQuery");
    expect(routeFor(routes, "HEAD", "/api/v1/todos/42")?.name).toBe("GetTodoQuery");
    expect(routeFor(routes, "GET", "/api/v1/todos/abc")).toBeNull();
    expect(routeFor(routes, "POST", "/API/V1/todos/7/complete")?.name).toBe("CompleteTodoCommand");
    expect(routeFor(routes, "DELETE", "/api/v1/admin/completed")?.name).toBe("PurgeCompletedCommand");
    expect(routeFor(routes, "PUT", "/api/v1/todos/1")).toBeNull();
    expect(routeFor(routes, "GET", "/missing")).toBeNull();
  });

  it("finds the handler method of a request type", () => {
    const rel = join("Features", "Todos", "Commands", "CreateTodoCommand.cs");
    const text = readFileSync(join(FIXTURE, rel), "utf8");
    expect(handlerLine(text, "CreateTodoCommand")).toEqual({
      line: lineOf(rel, "public Task<Todo> HandleAsync(CreateTodoCommand"),
      symbol: "CreateTodoCommand.HandleAsync",
    });
    expect(handlerLine("public sealed record Ping;", "Ping")).toEqual({ line: 0, symbol: "Ping" });
    expect(handlerLine("class Other {}", "Ping")).toBeNull();
  });
});

describe("routes the way the sample app writes them", () => {
  it("reads literal routes, WithName and a group of an extension block", () => {
    const text = `
internal static class AuthEndpoints
{
    extension(WebApplication app)
    {
        public WebApplication MapAuthEndpoints()
        {
            RouteGroupBuilder endpoints = app.MapGroup("")
                .WithTags("Auth");

            // POST api/v1/auth/password/forgot, from Routes.Auth.ForgotPassword
            endpoints.MapPost("api/v1/auth/password/forgot", static async (
                    [FromServices] IRequestPipeline<PasswordForgotCommand, Outcome<Done, RequestErrors.Invalid>> pipeline,
                    [AsParameters] PasswordForgotCommand request) =>
                    (await pipeline.SendAsync(request, CancellationToken.None)).ToHttpResult(static _ => TypedResults.NoContent()))
                .WithName("PasswordForgotCommand")
                .WithDescription("Redeem it with POST api/v1/auth/password/reset.");
            return app;
        }
    }
}`;
    const [route] = minimalApiRoutes([{ path: "/p/AuthEndpoints.cs", rel: "AuthEndpoints.cs", text }]);
    expect(route).toMatchObject({
      methods: ["POST"],
      template: "/api/v1/auth/password/forgot",
      name: "PasswordForgotCommand",
      handlerTypes: ["PasswordForgotCommand"],
      line: 11,
    });
  });

  it("resolves constants of nested and partial classes, concatenation and interpolation", () => {
    const routes = `public partial class Routes {
  public static class Auth { public const string Login = "api/v1/auth/login"; }
  public static class Roles { public const string Collection = "api/v1/roles"; public const string Item = Collection + "/{id}"; }
  public static class Permissions { public const string Item = $"{Base}/{{id}}"; private const string Base = @"api/v1/permissions"; }
}`;
    const usage = `app.MapPost(Routes.Auth.Login, Login).WithName(nameof(LoginCommand));
app.MapGet(Routes.Roles.Item, (int id) => id);
app.MapMethods(Routes.Permissions.Item, new[] { "PUT", "PATCH" }, Update);
// app.MapGet("/commented-out", () => 1);
app.MapGet("/" + "literal", () => "x");`;
    const found = minimalApiRoutes([
      { path: "/p/Routes.cs", rel: "Routes.cs", text: routes },
      { path: "/p/Program.cs", rel: "Program.cs", text: usage },
    ]).map((r) => `${r.methods.join(",")} ${r.template}`);
    expect(found).toEqual([
      "POST /api/v1/auth/login",
      "GET /api/v1/roles/{id}",
      "PUT,PATCH /api/v1/permissions/{id}",
      "GET /literal",
    ]);
  });

  it("evaluates string expressions", () => {
    const constants = new Constants();
    constants.add(["R", "A"], '"a"');
    expect(evaluate('R.A + "/b"', constants)).toBe("a/b");
    expect(evaluate('$"{R.A}/c"', constants)).toBe("a/c");
    expect(evaluate("Unknown", constants)).toBeNull();
    expect(evaluate('"""raw"""', constants)).toBe("raw");
  });
});

describe("matching", () => {
  it("prefers literal segments and honours constraints, optional and catch-all parameters", () => {
    expect(matchTemplate("/a/{id:int}", "/a/3")).not.toBeNull();
    expect(matchTemplate("/a/{id:int}", "/a/x")).toBeNull();
    expect(matchTemplate("/a/{id?}", "/a")).not.toBeNull();
    expect(matchTemplate("/files/{**path}", "/files/a/b/c")).not.toBeNull();
    expect(matchTemplate("/a/b", "/a/b")! > matchTemplate("/a/{x}", "/a/b")!).toBe(true);
  });

  it("names the libraries that answer their own paths", () => {
    expect(libraryFor("/swagger/v1/swagger.json")).toBe("Swashbuckle");
    expect(libraryFor("/swagger/index.html")).toBe("Swashbuckle");
    expect(libraryFor("/scalar/v1")).toBe("Scalar");
    expect(libraryFor("/api/v1/todos")).toBeNull();
  });
});
