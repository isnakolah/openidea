import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerAction } from "@/platform/actions";
import { provideRunOutput } from "@/workbench/contributions";
import {
  checkTest,
  compileError,
  dropTest,
  exampleTest,
  followFlow,
  keepTest,
  loadFlowTests,
  otherExample,
  planTest,
  runTest,
  takenFrom,
  useFlowTests,
  writable,
  writeTestPrompt,
} from "./saveTest";
import { apiFile, fakeBackend, openProject } from "./testProject";

const EXAMPLE = `using System.Net;

namespace My.Tests.Journeys;

public class TokenJourney(CustomWebApplicationFactory factory) : IntegrationTestBase(factory)
{
    [Fact(DisplayName = "Token journey")]
    public async Task Token_Works()
    {
        LoginDTO user = FakeData.Login.Generate();
        Client.SetBearerToken(await Client.CreateSoloUser(user.Email, user.Password));
        HttpResponseMessage me = await Client.GetAsync("/me");
        me.StatusCode.Should().Be(HttpStatusCode.OK);
    }
}
`;
const PATH = "/p/tests/Journeys/TokenJourney.cs";
const flow = (title = "Keep a todo") =>
  apiFile(
    "http/flows/keep.http",
    `# @flow ${title}\n### Create a todo\nPOST {{host}}/api/todos\nContent-Type: application/json\n\n{"title":"x"}\n`,
  );

let back: ReturnType<typeof fakeBackend>;
let offs: (() => void)[] = [];
let tests: { suite: string; test: string; status: string; message?: string; durationMs?: number }[] = [];
const ran: string[] = [];

beforeEach(() => {
  // Text search answers through a Tauri channel.
  Object.defineProperty(window, "__TAURI_INTERNALS__", {
    value: { transformCallback: () => 1, unregisterCallback: () => {} },
    configurable: true,
  });
  back = fakeBackend();
  ran.length = 0;
  tests = [{ suite: "My.Tests.Journeys.KeepATodoJourney", test: "Works", status: "passed", durationMs: 1900 }];
  openProject({ flows: [flow()] });
  useFlowTests.setState({ byFlow: {}, runs: {} });
  offs = [
    registerAction({
      id: "run.runContext",
      title: "x",
      run: (c) => void ran.push((c.arg as { path: string }).path),
    }),
    registerAction({
      id: "run.mcpTestResults",
      title: "x",
      run: (c) =>
        (c.arg as { onResult: (r: unknown) => void }).onResult({
          runs: [{ finished: true, status: "passed", exitCode: 0, tests }],
        }),
    }),
  ];
});
afterEach(() => {
  offs.forEach((f) => f());
  back.restore();
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
});

describe("a flow as a test of the project", () => {
  it("is written beside the project's best example, in its style", async () => {
    back.files[PATH] = EXAMPLE;
    back.files["/p/tests/Unit/OtherTests.cs"] = 'class OtherTests { void A() { client.GetAsync("/"); } }';
    expect(await exampleTest()).toBe(PATH);
    const plan = (await planTest(flow()))!;
    expect(plan).toMatchObject({ example: "tests/Journeys/TokenJourney.cs", notes: [] });
    expect(plan.rel).toMatch(/^tests\/Journeys\/KeepTodoJourney\.cs$/);
    expect(plan.taken).toEqual(["IntegrationTestBase", "CreateSoloUser"]);
    expect(plan.code).toContain("Written from http/flows/keep.http.");
    expect(plan.code).toContain("namespace My.Tests.Journeys;");
  });

  const withTypes = () => {
    back.files[PATH] = EXAMPLE;
    back.files["/p/src/Routes.cs"] =
      'namespace My;\npublic static class Routes { public static class Todos { public const string All = "api/todos"; } }';
    back.files["/p/src/TodoCreateDTO.cs"] =
      "namespace My;\npublic record TodoCreateDTO\n{\n    public string Title { get; init; }\n}\n";
    const schema = { $ref: "#/components/schemas/TodoCreateDTO" };
    openProject({
      flows: [flow()],
      openapi: {
        paths: { "/api/todos": { post: { requestBody: { content: { "application/json": { schema } } } } } },
        components: { schemas: { TodoCreateDTO: { type: "object" } } },
      } as never,
    });
  };

  it("uses the project's routes and types, and says so", async () => {
    withTypes();
    const plan = (await planTest(flow()))!;
    expect(plan.code).toContain("requestUri: Routes.Todos.All");
    expect(plan.code).toContain('new TodoCreateDTO { Title = "x" }');
    expect(plan.plain).toContain("new StringContent(");
    expect(plan.taken).toEqual(["IntegrationTestBase", "Routes.Todos constants", "TodoCreateDTO", "CreateSoloUser"]);
  });

  it("goes back to plain JSON when they don't compile, and stays there", async () => {
    withTypes();
    const plan = (await planTest(flow()))!;
    const off = registerAction({
      id: "run.runContext",
      title: "x",
      run: (c) => {
        const { content } = c.arg as { content: string };
        tests = content.includes("TodoCreateDTO")
          ? []
          : [{ suite: `My.Tests.Journeys.${plan.className}`, test: "Works", status: "passed" }];
      },
    });
    provideRunOutput({
      subscribe: () => () => {},
      linesMatching: () => [],
      sessionLinesMatching: () => [
        {
          configId: "c",
          name: "c",
          cwd: null,
          args: [],
          running: false,
          lines: [`${plan.path}(9,3): error CS0246: No type 'TodoCreateDTO' [/p/T.csproj]`],
        },
      ],
      onSessionsChange: () => () => {},
    } as never);
    back.files[plan.path] = plan.code;
    expect((await runTest(plan)).message).toBe("Line 9: CS0246: No type 'TodoCreateDTO'");
    const { commands } = await import("@/platform/ipc");
    Object.assign(commands, {
      docOpen: (path: string) =>
        Promise.resolve({ status: "ok", data: { id: path, text: back.files[path], version: 1 } }),
      docEdit: (id: string, _: number, e: { changes: { from: number; to: number; insert: string }[] }) => {
        const { from, to, insert } = e.changes[0]!;
        back.files[id] = back.files[id]!.slice(0, from) + insert + back.files[id]!.slice(to);
        return Promise.resolve({ status: "ok", data: 2 });
      },
      docSave: () => Promise.resolve({ status: "ok", data: null }),
      docClose: () => Promise.resolve({ status: "ok", data: null }),
    });
    let told = "";
    expect(await checkTest(plan, (p) => (told = p.code))).toMatchObject({ compiles: true, passed: true });
    expect(told).toBe(plan.plain);
    expect(back.files[plan.path]).toBe(plan.plain);
    await loadFlowTests();
    expect(await followFlow(flow())).toBe(false);
    off();
    provideRunOutput(undefined);
    keepTest(plan.path);
  });

  it("goes where the setup says, in that folder's namespace", async () => {
    back.files[PATH] = EXAMPLE;
    openProject({
      setup: { tests: { example: "../tests/Journeys/TokenJourney.cs", folder: "../tests/Flows" } } as never,
    });
    const plan = (await planTest(flow()))!;
    expect(plan.path).toMatch(/^\/p\/tests\/Flows\//);
    expect(plan.code).toContain("namespace My.Tests.Flows;");
  });

  it("is left to Claude in another stack, with that stack's example", async () => {
    back.files["/p/tests/test_health.py"] = "def test_health(client):\n    client.get('/health')\n";
    back.files["/p/tests/test_order_flow.py"] = "def test_flow(client):\n    client.post('/orders')\n";
    expect(await planTest(flow())).toBeNull();
    expect(await otherExample()).toBe("/p/tests/test_order_flow.py");
    expect(writeTestPrompt("http/flows/keep.http", "tests/test_order_flow.py")).toContain(
      "in the style of tests/test_order_flow.py",
    );
  });

  it("is compiled and run before it is kept, and taken back when it isn't", async () => {
    back.files[PATH] = EXAMPLE;
    const plan = (await planTest(flow()))!;
    tests = [{ suite: `My.Tests.Journeys.${plan.className}`, test: "Works", status: "passed", durationMs: 1900 }];
    expect(await checkTest(plan)).toMatchObject({ compiles: true, passed: true, running: false });
    expect(useFlowTests.getState().runs[plan.className]!.ms).toBe(1900);
    expect(ran).toEqual([plan.path]);
    expect(back.files[plan.path]).toBe(plan.code);
    const deleted: string[] = [];
    const { commands } = await import("@/platform/ipc");
    Object.assign(commands, {
      fsDelete: (path: string) => {
        deleted.push(path);
        delete back.files[path];
        return Promise.resolve({ status: "ok", data: null });
      },
    });
    await dropTest(plan.path);
    expect(deleted).toEqual([plan.path]);
    await dropTest(plan.path);
    expect(deleted).toHaveLength(1);
  });

  it("says why it doesn't pass", async () => {
    tests = [{ suite: "A.KeepTests", test: "Works", status: "failed", message: "Expected 201, got 400" }];
    expect(await runTest({ path: "/p/KeepTests.cs", className: "KeepTests" })).toMatchObject({
      compiles: true,
      passed: false,
      message: "Expected 201, got 400",
    });
    tests = [];
    expect(await runTest({ path: "/p/KeepTests.cs", className: "KeepTests" })).toMatchObject({ compiles: false });
    expect(compileError("/p/A.cs(3,1): error CS0117: 'X' has no 'Y' [/p/A.csproj]")).toMatch(/^error CS0117/);
  });
});

describe("a test that follows its flow", () => {
  const save = async () => {
    back.files[PATH] = EXAMPLE;
    const plan = (await planTest(flow()))!;
    back.files[plan.path] = plan.code;
    await loadFlowTests();
    return plan;
  };
  it("is found by the flow it names, and written again when the flow changes", async () => {
    const plan = await save();
    expect(useFlowTests.getState().byFlow["http/flows/keep.http"]).toMatchObject({ path: plan.path, edited: false });
    expect(await followFlow(flow())).toBe(false);
    const { commands } = await import("@/platform/ipc");
    const edits: unknown[] = [];
    Object.assign(commands, {
      docOpen: () => Promise.resolve({ status: "ok", data: { id: 1, text: plan.code, version: 1 } }),
      docEdit: (_: number, __: number, e: unknown) => (edits.push(e), Promise.resolve({ status: "ok", data: 2 })),
      docSave: () => Promise.resolve({ status: "ok", data: null }),
      docClose: () => Promise.resolve({ status: "ok", data: null }),
    });
    const changed = apiFile("http/flows/keep.http", flow().text.replace("Create a todo", "Write one"));
    expect(await followFlow(changed)).toBe(true);
    expect(edits).toHaveLength(1);
  });
  it("is left alone once someone edited it", async () => {
    const plan = await save();
    back.files[plan.path] = plan.code.replace("Client.", "Client . ");
    await loadFlowTests();
    expect(await writable(plan)).toBe(false);
    const changed = apiFile("http/flows/keep.http", flow().text.replace("Create a todo", "Write one"));
    expect(await followFlow(changed)).toBe(false);
  });
});

it("names what the example lends", () => {
  expect(
    takenFrom({ header: "public class A : Base<Factory>", signIn: ["var u = F.Generate();", "await X.LoginAs(u);"] }),
  ).toEqual(["Base<Factory>", "LoginAs"]);
});
