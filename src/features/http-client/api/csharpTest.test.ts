import { describe, expect, it } from "vitest";
import { bestExample, csharpTest, hash, needsOthers, originOf, readStyle, testClass } from "./csharpTest";
import { parseFlow, printCheck, printPass, type Check } from "./flowFile";

const example = (body: string, usings = "", attribute = "Fact") => `using System.Net;
${usings}
namespace My.Tests.Journeys;

public class TokenJourney(Factory factory) : IntegrationTestBase(factory)
{
    [${attribute}]
    public async Task Works()
    {
${body}
    }
}
`;
const FLUENT = example(
  `        LoginDTO user = FakeData.Login.Generate();
        Client.SetBearerToken(await Client.CreateSoloUser(user.Email, user.Password));
        HttpResponseMessage me = await Client.GetAsync("/me");
        me.StatusCode.Should().Be(HttpStatusCode.OK);`,
);
const PLAIN = example(
  `        Assert.Equal(1, (await Client.GetAsync("/me")).Content.Headers.Count());`,
  "using Xunit;",
);

const written = (checks: readonly Check[], o: { example?: string; as?: string; more?: string } = {}) =>
  csharpTest(
    parseFlow(
      `# @flow Keep a todo\n${o.as ? `# @as ${o.as}\n` : ""}\n### Read it\nGET {{host}}/api/todos/{{todoId}}\n\n> {%\n${checks.map(printCheck).join("\n")}\n${printPass({ name: "todoId", from: "id" })}\n%}\n${o.more ?? ""}`,
    ),
    "Keep a todo",
    "http/flows/keep.http",
    readStyle(o.example ?? FLUENT)!,
    null,
  );

describe("a check as C#", () => {
  it.each<[Check, string]>([
    [{ subject: "status", op: "is", value: "404" }, ".StatusCode.Should().Be(HttpStatusCode.NotFound);"],
    [{ subject: "status", op: "is", value: "418" }, ".StatusCode.Should().Be((HttpStatusCode)418);"],
    [{ subject: "status", op: "less", value: "300" }, ".StatusCode < 300).Should().BeTrue();"],
    [{ subject: "id", op: "is", value: "{{todoId}}" }, '.GetProperty("id").ToString().Should().Be(todoId);'],
    [{ subject: "done", op: "is", value: "true" }, '.GetProperty("done").GetBoolean().Should().Be(true);'],
    [{ subject: "amount", op: "is", value: "3" }, '.GetProperty("amount").GetDecimal().Should().Be(3m);'],
    [{ subject: "title", op: "isNot", value: '"x"' }, '.GetProperty("title").GetString().Should().NotBe("x");'],
    [{ subject: "data", op: "count", value: "2" }, '.GetProperty("data").GetArrayLength().Should().Be(2);'],
    [{ subject: "data[0].id", op: "isSet", value: "" }, '.GetProperty("data")[0].GetProperty("id").ValueKind is not'],
    [{ subject: "deletedAt", op: "isNotSet", value: "" }, '.TryGetProperty("deletedAt", out var missing'],
    [
      { subject: "*[0].id", op: "is", value: '"a"' },
      ".EnumerateObject().SelectMany(p => p.Value.EnumerateArray()).ElementAt(0)",
    ],
  ])("%o", (check, line) => expect(written([check])).toContain(line));

  it("looks for a value in every item of a list", () => {
    const has = { subject: "data.*.id", op: "contains", value: "{{todoId}}" } as const;
    const found = '.GetProperty("data").EnumerateArray().Any(x => x.GetProperty("id").ToString() == todoId)';
    expect(written([has])).toContain(`${found}).Should().BeTrue();`);
    expect(written([{ ...has, op: "isNot" }])).toMatch(/\(!\w+\.GetProperty\("data"\)/);
    const own = written([{ subject: "*.amount", op: "contains", value: "3" }]);
    expect(own).toMatch(/\(\w+\.EnumerateArray\(\)\.Any\(x => x\.GetProperty\("amount"\)\.ToString\(\) == "3"\)\)/);
  });

  it("asserts the way the example does", () => {
    expect(written([{ subject: "status", op: "is", value: "200" }], { example: PLAIN })).toMatch(
      /Assert\.Equal\(HttpStatusCode\.OK, \w+\.StatusCode\);/,
    );
  });
});

it("takes the example's namespace, base class, sign-in and attribute", () => {
  const code = written([]);
  for (const part of [
    "namespace My.Tests.Journeys;",
    "public class KeepTodoJourney(Factory factory) : IntegrationTestBase(factory)",
    "// Arrange",
    "Client.SetBearerToken(await Client.CreateSoloUser(user.Email, user.Password));",
    '[Fact(DisplayName = "Keep a todo: Read it")]',
  ])
    expect(code).toContain(part);
  expect(code).not.toContain('"/me"');
  expect(written([], { as: "none" })).not.toContain("SetBearerToken");
  expect(written([], { example: FLUENT.replace("[Fact]", "[Test]") })).toContain("    [Test]\n");
  expect(readStyle("class Todo { }")).toBeNull();
});

it("knows its own file, and that someone edited it", () => {
  const code = written([]);
  expect(originOf(code)).toEqual({ flow: "http/flows/keep.http", edited: false });
  expect(originOf(code.replace("Read it", "Read them"))).toEqual({ flow: "http/flows/keep.http", edited: true });
  expect(originOf(FLUENT)).toBeNull();
  expect(hash("a")).not.toBe(hash("b"));
});

it("names the class after the flow and picks the example signed in as its user", () => {
  expect(testClass("Complete a todo", { suffix: "Journey" })).toBe("CompleteTodoJourney");
  const admin = { path: "/t/AdminJourney.cs", text: FLUENT.replace("CreateSoloUser", "CreateAdmin") };
  const member = { path: "/t/TokenJourney.cs", text: FLUENT };
  const generated = { path: "/t/KeepTodoJourney.cs", text: written([]) };
  expect(bestExample([admin, member, generated], "Member")).toBe(member.path);
  expect(bestExample([admin, member, generated], "Admin")).toBe(admin.path);
  expect(bestExample([generated])).toBeNull();
});

it("says who else a flow needs", () => {
  const more = "\n### As an admin\n# @as Admin\nGET {{host}}/a\n\n### Signed out\n# @as none\nGET {{host}}/a\n";
  expect(needsOthers(parseFlow(`# @flow A\n# @as Member\n\n### One\nGET {{host}}/a\n${more}`))).toEqual(["Admin"]);
});
