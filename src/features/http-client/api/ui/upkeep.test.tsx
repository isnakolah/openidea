/** Where a person keeps flows up to date: the commit notice, a flow whose route changed, and the rule's page. */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands } from "@/platform/ipc";
import { provideEditorService, useSettingsPages } from "@/workbench/contributions";
import { deferredSettingsPages } from "../../../deferredSettingsPages";
import { useFlowStep } from "../open";
import { loadApi, useApi } from "../project";
import { apiFile, endpoint, fakeBackend, openProject, TODOS } from "../testProject";
import { FlowCommitNotice } from "./CommitNotice";
import { FlowEditor } from "./FlowEditor";
import { FlowSettingsPage } from "./SettingsPage";

let back: ReturnType<typeof fakeBackend>;
const SETUP = "/p/http/api.json";
const setup = () => JSON.parse(back.files[SETUP]!) as Record<string, unknown>;

beforeEach(() => {
  back = fakeBackend();
  localStorage.clear();
  openProject();
  useFlowStep.setState({ byPath: {} });
  provideEditorService({ openFile: () => Promise.resolve(), open: () => {} } as never);
});
afterEach(() => {
  back.restore();
  provideEditorService(undefined as never);
});

describe("the commit notice", () => {
  const files = ["/p/src/Todos.cs"];
  beforeEach(() => {
    back.files[files[0]!] = "\n[List]\n\n[Create]\n";
    Object.assign(commands, { vcsFileAt: () => Promise.resolve({ status: "ok", data: "\n[List]\nlistTodo" }) });
    openProject({}, [
      endpoint("GET", "/api/todos", { line: 1, methodName: "listTodo" }),
      endpoint("POST", "/api/todos", { line: 3, methodName: "createTodo" }),
    ]);
  });

  it("names how many new endpoints have no flow, and offers one", async () => {
    render(<FlowCommitNotice files={files} />);
    const notice = await screen.findByRole("status");
    expect(notice.textContent).toContain("1 new endpoint has no flow");
    expect(notice.title).toBe("POST /api/todos");
    fireEvent.click(within(notice).getByRole("button", { name: "Create Flow" }));
    await waitFor(() => expect(Object.keys(back.files).some((f) => f.startsWith("/p/http/flows/"))).toBe(true));
  });

  it.each([
    ["the files add none", { files: ["/p/src/Other.cs"] }],
    ["nothing is committed", { files: [] }],
    ["a flow covers it", { flow: "### A\nPOST {{host}}/api/todos\n" }],
    ["it needs none", { setup: { withoutFlow: ["POST /api/todos"] } }],
    ["the project doesn't want the reminder", { setup: { upkeep: { people: "editor" } } }],
  ])("stays away when %s", async (_when, given: { files?: string[]; flow?: string; setup?: object }) => {
    if (given.flow) useApi.setState({ flows: [apiFile("http/flows/a.http", given.flow)] });
    if (given.setup) useApi.setState({ setup: given.setup as never });
    render(<FlowCommitNotice files={given.files ?? files} />);
    await new Promise((done) => setTimeout(done, 350));
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("a flow whose route changed", () => {
  const open = (text: string, endpoints = TODOS) => {
    const file = apiFile("http/flows/a.http", text);
    back.files[file.path] = text;
    openProject({ flows: [file] }, endpoints);
    render(<FlowEditor input={{ kind: "api-flow", id: "f", data: { path: file.path } } as never} />);
    return file.path;
  };
  const step = (n: number) => document.querySelector(`[data-step="${n - 1}"]`)!;

  it("shows the old and the new route, and moves and runs it", async () => {
    const path = open("# @flow A\n### List\nGET {{host}}/api/todos\n\n### Create\nPOST {{host}}/api/tasks\n");
    expect(await screen.findByText("1 step uses a route that was renamed.")).toBeTruthy();
    expect(screen.getByText("- POST {{host}}/api/tasks")).toBeTruthy();
    expect(screen.getByText("+ POST {{host}}/api/todos")).toBeTruthy();
    expect(within(step(2) as HTMLElement).getByLabelText("route changed")).toBeTruthy();
    expect(within(step(1) as HTMLElement).queryByLabelText("route changed")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Update and Run" }));
    await waitFor(() => expect(back.files[path]).toContain("POST {{host}}/api/todos"));
    await waitFor(() => expect(back.sent).toHaveLength(1));
    expect(back.sent[0]!.request.only ?? null).toBeNull();
  });

  it("opens on the step that has to ask, and guesses nothing", async () => {
    const path = open(
      "# @flow A\n### List\nGET {{host}}/api/todos\n\n### Put it away\nPOST {{host}}/api/todos/1/bin\n",
      [
        ...TODOS,
        endpoint("POST", "/api/todos/{id}/archive", { methodName: "archiveTodo" }),
        endpoint("POST", "/api/todos/{id}/close", { methodName: "closeTodo" }),
      ],
    );
    expect(await screen.findByText(/No endpoint answers POST .* any more/)).toBeTruthy();
    expect(step(2).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("button", { name: "Update and Run" })).toBeNull();
    expect(screen.getByRole("button", { name: "Choose an Endpoint" })).toBeTruthy();
    expect(back.files[path]).toContain("/api/todos/1/bin");
  });
});

describe("the rule's page", () => {
  it("is in the Settings window too", () => {
    const pages = deferredSettingsPages.find(([id]) => id === "http.settings")!;
    const off = pages[1]();
    expect(useSettingsPages.getState().pages.get("tools.apiFlows")).toMatchObject({
      title: "API Flows",
      group: "Tools",
    });
    off();
  });

  it("writes each choice to the project's setup", async () => {
    render(<FlowSettingsPage />);
    const choice = (name: string) => screen.getByRole<HTMLInputElement>("radio", { name });
    expect(choice("Require a flow and a passing test").checked).toBe(true);
    expect(choice("Remind me at commit").checked).toBe(true);
    fireEvent.click(choice("Require a flow only"));
    await waitFor(() => expect(setup()).toMatchObject({ upkeep: { agents: "flow" } }));
    fireEvent.click(choice("Do nothing"));
    await waitFor(() => expect(setup()).toMatchObject({ upkeep: { agents: "flow", people: "off" } }));
    const flows = screen.getByLabelText("Flows");
    fireEvent.change(flows, { target: { value: "api-flows" } });
    fireEvent.blur(flows);
    await waitFor(() => expect(setup()).toMatchObject({ flows: "api-flows" }));
  });

  it("lists the endpoints that need no flow, and takes one off", async () => {
    back.files[SETUP] = JSON.stringify({ withoutFlow: ["GET /health", "GET /ready"] });
    openProject({ setup: { withoutFlow: ["GET /health", "GET /ready"] } });
    render(<FlowSettingsPage />);
    fireEvent.click(screen.getAllByRole("button", { name: "Needs a Flow" })[0]!);
    await waitFor(() => expect(setup()).toMatchObject({ withoutFlow: ["GET /ready"] }));
  });

  it("finds the same folder in a window that has no endpoints", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    openProject({}, [endpoint("GET", "/a", { path: "/p/apps/api/src/A.cs" })]);
    await loadApi();
    const { dir } = useApi.getState();
    expect(dir).toBe("/p/apps/api/http");
    openProject({}, []);
    await loadApi();
    expect(useApi.getState().dir).toBe(dir);
    vi.unstubAllGlobals();
  });
});
