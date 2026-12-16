import { describe, expect, it } from "vitest";
import { csharpTest, readStyle, usedCode } from "./csharpTest";
import { csharpType, readerOf, routeConstants, routeFor, type ProjectCode } from "./csharpTypes";
import { parseFlow } from "./flowFile";

const ROUTES = `namespace My.Api;

public partial class Routes
{
    // a brace in a comment { doesn't count
    public static class Todos
    {
        public const string Collection = "api/v1/todos";
        public const string Item       = "api/v1/todos/{id}";
        public const string Stats      = "/api/v1/todos/stats";
        private const string Hidden = "api/v1/hidden";
        public const string NotARoute = "todos";
    }
    internal static class Inner { public const string X = "api/x"; }
}
`;
const CREATE = `namespace My.Api.Todos;

public sealed record TodoCreateDTO : IValidatable
{
    [Example("Write { it }")]
    public string Title { get; init; } = "";
    public string? Notes { get; init; }
    [JsonPropertyName("tag_names")]
    public List<string>? Tags { get; init; }
    [JsonIgnore]
    public long Version { get; init; }

    public void Validate(Rules rules) { rules.For(Title).NotEmpty(); }
}
`;
const VIEW = `namespace My.Api.Todos;
partial record TodoViewModel { public static int From => 1; }
public sealed partial record TodoViewModel
{
    public string Id { get; init; } = string.Empty;
    public string Title { get; init; } = "";
    public bool Completed { get; init; }
    public DateTime? CompletedAt { get; init; }
    public DateTime CreatedAt { get; init; }
}
`;
const EXAMPLE = `using System.Net;

namespace My.Tests.Journeys;

public class TokenJourney(CustomWebApplicationFactory factory) : IntegrationTestBase(factory)
{
    [Fact(DisplayName = "Token journey")]
    public async Task Token_Works()
    {
        Client.SetBearerToken(await Client.CreateSoloUser("a@b.c", "p"));
        HttpResponseMessage me = await Client.GetAsync("/me");
        me.StatusCode.Should().Be(HttpStatusCode.OK);
        UserViewModel? user = await me.Content.ReadResourceAsync<UserViewModel>();
    }
}
`;

describe("what a project's C# says", () => {
  it("finds the route constants a test can name", () => {
    expect(routeConstants(ROUTES).map((r) => [r.name, r.value])).toEqual([
      ["Routes.Todos.Collection", "api/v1/todos"],
      ["Routes.Todos.Item", "api/v1/todos/{id}"],
      ["Routes.Todos.Stats", "/api/v1/todos/stats"],
    ]);
    expect(routeConstants(ROUTES)[0]!.namespace).toBe("My.Api");
  });

  it("names an address by its route, the most exact one first", () => {
    const routes = routeConstants(ROUTES);
    expect(routeFor("{{host}}/api/v1/todos/stats", routes)!.route.name).toBe("Routes.Todos.Stats");
    expect(routeFor("{{host}}/api/v1/todos/{{todoId}}", routes)).toMatchObject({
      route: { name: "Routes.Todos.Item" },
      values: [{ placeholder: "{id}", value: "{{todoId}}" }],
    });
    expect(routeFor("{{host}}/api/v2/todos", routes)).toBeNull();
    expect(routeFor("{{host}}/", routes)).toBeNull();
  });

  it("reads a type's properties by their JSON names", () => {
    const type = csharpType(CREATE, "TodoCreateDTO")!;
    expect(type).toMatchObject({ namespace: "My.Api.Todos", positional: false });
    expect([...type.properties.keys()]).toEqual(["title", "notes", "tag_names"]);
    expect(type.properties.get("notes")).toEqual({ name: "Notes", type: "string", nullable: true, required: false });
    // The part of a partial record that declares them.
    expect(csharpType(VIEW, "TodoViewModel")!.properties.size).toBe(5);
    const positional = csharpType("public record Pair(string Left, int? Right);", "Pair")!;
    expect(positional.positional).toBe(true);
    expect(positional.properties.get("right")).toMatchObject({ type: "int", nullable: true });
    expect(csharpType(CREATE, "Other")).toBeNull();
  });

  it("reads answers the way the tests do", () => {
    expect(readerOf(EXAMPLE)).toBe("ReadResourceAsync");
    expect(readerOf("x.Content.ReadFromJsonAsync<JsonElement>()")).toBe("ReadFromJsonAsync");
  });
});

describe("a test in the project's own words", () => {
  const sends = csharpType(CREATE, "TodoCreateDTO");
  const answers = csharpType(VIEW, "TodoViewModel");
  const code = (steps: ProjectCode["steps"]): ProjectCode => ({
    routes: routeConstants(ROUTES),
    steps,
    read: "ReadResourceAsync",
  });
  const style = readStyle(EXAMPLE)!;
  const write = (text: string, steps: ProjectCode["steps"], example = style) =>
    csharpTest(parseFlow(text), "Keep a todo", "http/flows/keep.http", example, null, code(steps));
  const test = (name: string, condition: string) =>
    `client.test("${name}", function () {\n  client.assert(${condition});\n});`;
  const create = (body: string, checks = test("title is x", 'response.body.title === "x"')) =>
    `# @flow Keep a todo\n### Create it\n# @name create\nPOST {{host}}/api/v1/todos\nContent-Type: application/json\n\n${body}\n\n> {%\n${test("Status is 201", "response.status === 201")}\n${checks}\nclient.global.set("todoId", response.body.id);\n%}\n`;

  it("sends and reads the project's types at its routes", () => {
    const text = write(
      `${create('{"title":"x","notes":null}')}\n### Read it\n# @name read\nGET {{host}}/api/v1/todos/{{todoId}}?full=true\n\n> {%\n${test("completed is false", "response.body.completed === false")}\n${test("completedAt is not set", "response.body.completedAt == null")}\n%}\n`,
      [
        { sends, answers },
        { sends: null, answers },
      ],
    );
    expect(text).toContain(
      'await Client.PostAsJsonAsync(\n            requestUri: Routes.Todos.Collection,\n            value: new TodoCreateDTO { Title = "x", Notes = null }\n        );',
    );
    expect(text).toContain(
      "TodoViewModel? createBody = await createResponse.Content.ReadResourceAsync<TodoViewModel>();",
    );
    expect(text).toContain('createBody!.Title.Should().Be("x");');
    expect(text).toContain("string todoId = createBody.Id;");
    expect(text).toContain('await Client.GetAsync(Routes.Todos.Item.Replace("{id}", todoId) + "?full=true");');
    expect(text).toContain("readBody!.Completed.Should().BeFalse();");
    expect(text).toContain("readBody.CompletedAt.Should().BeNull();");
    expect(text).toContain("using My.Api;");
    expect(text).toContain("using My.Api.Todos;");
    expect(text).not.toContain("JsonElement");
    expect(text).not.toContain("using System.Text.Json;");
    expect(
      usedCode(
        text,
        code([
          { sends, answers },
          { sends: null, answers },
        ]),
      ),
    ).toEqual({ routes: ["Routes.Todos"], types: ["TodoCreateDTO", "TodoViewModel"] });
  });

  it("stays with JSON where an object would say something else", () => {
    const body = (json: string) => write(create(json), [{ sends, answers }]);
    // A field the type doesn't have, the wrong kind of value, and one left out that has no null.
    for (const json of ['{"title":"x","extra":1}', '{"title":5}', '{"notes":"n"}', "[1]"]) {
      expect(body(json)).toContain("new StringContent(");
      expect(body(json)).not.toContain("new TodoCreateDTO");
    }
    const patched = write(create('{"title":"x"}').replace("POST", "PATCH"), [{ sends, answers }]);
    expect(patched).toContain("new StringContent(");
    const deep = write(create('{"title":"x"}', test("owner.name is y", 'response.body.owner.name === "y"')), [
      { sends, answers },
    ]);
    expect(deep).toContain("JsonElement createBody");
  });

  it("keeps a request's own headers", () => {
    const text = write(create('{"title":"x"}').replace("Content-Type", "Idempotency-Key: {{$uuid}}\nContent-Type"), [
      { sends, answers },
    ]);
    expect(text).toContain("new(HttpMethod.Post, Routes.Todos.Collection);");
    expect(text).toContain('Content = JsonContent.Create(new TodoCreateDTO { Title = "x" });');
    expect(text).toContain("await Client.SendAsync(createRequest);");
  });

  it("sends a signed-out step without using the constructor's parameter twice", () => {
    const signedOut = "# @flow Keep a todo\n### Read it\n# @name read\n# @as none\nGET {{host}}/api/v1/todos\n";
    const text = write(signedOut, []);
    expect(text).not.toContain("factory.CreateClient");
    expect(text.indexOf("Authorization = null;")).toBeLessThan(text.indexOf("GetAsync(Routes"));
    expect(text.indexOf("Authorization = signedIn;")).toBeGreaterThan(text.indexOf("GetAsync(Routes"));
    const other = readStyle(
      EXAMPLE.replace("me.StatusCode", "using var c = Factory.CreateClient();\n        me.StatusCode"),
    )!;
    expect(write(signedOut, [], other)).toContain("using HttpClient signedOut = Factory.CreateClient();");
  });
});
