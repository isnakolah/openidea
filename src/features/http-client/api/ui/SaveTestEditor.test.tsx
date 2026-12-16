/** The Save as Test tab: nothing is kept before it compiles and passes. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { registerAction } from "@/platform/actions";
import { provideAgentsService, provideEditorService, type AgentsService } from "@/workbench/contributions";
import { useFlowTests } from "../saveTest";
import { apiFile, fakeBackend, openProject } from "../testProject";
import { SaveTestEditor } from "./SaveTestEditor";

const EXAMPLE = `using System.Net;

namespace My.Tests.Journeys;

public class TokenJourney(CustomWebApplicationFactory factory) : IntegrationTestBase(factory)
{
    [Fact(DisplayName = "Token journey")]
    public async Task Token_Works()
    {
        HttpResponseMessage me = await Client.GetAsync("/me");
        me.StatusCode.Should().Be(HttpStatusCode.OK);
    }
}
`;
const FLOW = apiFile(
  "http/flows/keep.http",
  "# @flow Keep a todo\n### Create a todo\nPOST {{host}}/api/todos\n\n### List them\nGET {{host}}/api/todos\n",
);
const WRITTEN = "/p/tests/Journeys/KeepTodoJourney.cs";

let back: ReturnType<typeof fakeBackend>;
let offs: (() => void)[] = [];
let status: string;
let opened: string[] = [];
let told: string[] = [];

beforeEach(() => {
  // Text search answers through a Tauri channel.
  Object.defineProperty(window, "__TAURI_INTERNALS__", {
    value: { transformCallback: () => 1, unregisterCallback: () => {} },
    configurable: true,
  });
  localStorage.clear();
  status = "passed";
  opened = [];
  told = [];
  back = fakeBackend();
  openProject({ flows: [FLOW] });
  useFlowTests.setState({ byFlow: {}, runs: {} });
  provideAgentsService({} as AgentsService);
  provideEditorService({
    openInput: async () => {},
    closeInput: async () => {},
    openFile: async (path: string) => void opened.push(path),
  } as never);
  offs = [
    registerAction({ id: "run.runContext", title: "x", run: () => {} }),
    registerAction({
      id: "run.mcpTestResults",
      title: "x",
      run: ({ arg }) =>
        (arg as { onResult: (r: unknown) => void }).onResult({
          runs: [
            {
              finished: true,
              status,
              exitCode: 0,
              tests: [{ suite: "My.Tests.Journeys.KeepTodoJourney", test: "Works", status, message: "Expected 201" }],
            },
          ],
        }),
    }),
    registerAction({
      id: "agents.enqueue",
      title: "x",
      run: ({ arg }) => void told.push((arg as { text: string }).text),
    }),
  ];
});
afterEach(() => {
  cleanup();
  offs.forEach((f) => f());
  provideAgentsService(undefined);
  provideEditorService(undefined);
  back.restore();
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
});

const show = () =>
  render(<SaveTestEditor input={{ kind: "api-save-test", key: "t", data: { path: FLOW.path } } as never} />);
const save = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save" });

it("is saved once it compiled and passed, and opened", async () => {
  back.files["/p/tests/Journeys/TokenJourney.cs"] = EXAMPLE;
  show();
  await waitFor(() => expect(save().disabled).toBe(false));
  expect(screen.getByRole("region", { name: "Test source" }).textContent).toContain("class KeepTodoJourney");
  fireEvent.click(screen.getByRole("button", { name: /List them/ }));
  expect(screen.getByRole("button", { name: /List them/ }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(save());
  expect(opened).toEqual([WRITTEN]);
  cleanup();
  expect(back.files[WRITTEN]).toContain("Written from http/flows/keep.http.");
});

it("can't be saved while it fails, and says why", async () => {
  status = "failed";
  back.files["/p/tests/Journeys/TokenJourney.cs"] = EXAMPLE;
  show();
  await screen.findByText("Expected 201");
  expect(save().disabled).toBe(true);
  expect(back.files[WRITTEN]).toBeDefined();
  status = "passed";
  fireEvent.click(screen.getByRole("button", { name: "Check Again" }));
  await waitFor(() => expect(save().disabled).toBe(false));
  // Closed without saving: the project is as it was.
  cleanup();
  await waitFor(() => expect(back.files[WRITTEN]).toBeUndefined());
});

it("leaves a test someone edited alone", async () => {
  back.files["/p/tests/Journeys/TokenJourney.cs"] = EXAMPLE;
  back.files[WRITTEN] = "// Mine now\nclass KeepTodoJourney { }\n";
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Open Yours" }));
  expect(opened).toEqual([WRITTEN]);
  expect(save().disabled).toBe(true);
  expect(back.files[WRITTEN]).toContain("Mine now");
});

it("is Claude's to write where the project has no C# test to follow", async () => {
  back.files["/p/tests/test_todos.py"] = 'def test_todos(client):\n    client.get("/api/todos")\n';
  show();
  await screen.findByText("Claude writes this one");
  fireEvent.click(screen.getByRole("button", { name: "Ask Claude to Write It" }));
  await screen.findByRole("button", { name: "Sent to the Chat" });
  expect(told[0]).toContain("tests/test_todos.py");
});
