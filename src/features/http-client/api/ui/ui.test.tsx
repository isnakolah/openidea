/** The API testing views over a fake API: what each shows, and what its buttons do. */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerAction } from "@/platform/actions";
import {
  provideAgentsService,
  provideBrowserTraffic,
  provideEditorService,
  provideToolWindowService,
  type AgentsService,
  useWebRunConfigs,
} from "@/workbench/contributions";
import { endpointRow } from "../../endpointsWindow/model";
import { useFollowing } from "../agentRequests";
import { parseFlow } from "../flowFile";
import { useApiDialog, useFlowStep, useReviewing, useShownRun } from "../open";
import { useApi } from "../project";
import { dropPlan, planFlows, usePlans } from "../plans";
import { useProposals, type Proposal } from "../proposals";
import { useReload, type Resent } from "../reload";
import { startRun, useRuns } from "../runs";
import { runAsEveryone, runFlow, useDrafts } from "../send";
import { apiFile, endpoint, fakeBackend, openProject, routeOf, TODOS } from "../testProject";
import { runTool } from "../tools";
import { useTraces } from "../trace";
import { useGates } from "../upkeep";
import { AgentEditor } from "./AgentEditor";
import { ChatItems } from "./ChatItems";
import { EveryoneEditor } from "./EveryoneEditor";
import { FlowEditor } from "./FlowEditor";
import { FlowsSection } from "./FlowsSection";
import { NoEndpoints } from "./NoEndpoints";
import { ProfilesDialog } from "./ProfilesDialog";
import { PickedPanel, RequestPanel } from "./RequestPanel";
import { ReviewEditor } from "./ReviewEditor";
import { RunsView } from "./RunsView";
import { stepRanges } from "./SaveTestEditor";
import { SetupEditor } from "./SetupEditor";

let back: ReturnType<typeof fakeBackend>;
let offs: (() => void)[] = [];
let refuse = 0;
const told: { text: string; context: { label: string }[] }[] = [];
const opened: { kind?: string; path?: string }[] = [];
const button = (name: string | RegExp) => screen.getByRole("button", { name });

const FLOW = apiFile(
  "http/flows/keep.http",
  `# @flow Keep a todo
### Create a todo
# @name create
POST {{host}}/api/todos
Content-Type: application/json

{"title": "Write it"}

### Read it back
GET {{host}}/api/todos/{{todoId}}
`,
);

beforeEach(() => {
  localStorage.clear();
  told.length = opened.length = 0;
  refuse = 0;
  back = fakeBackend((s) => {
    if (refuse === -1)
      return { status: null, statusText: "", state: "failed", error: "sign in: tcp connect error: Connection refused" };
    if (refuse)
      return {
        status: refuse,
        statusText: refuse === 400 ? "Bad Request" : "Unauthorized",
        state: "failed",
        body: { errors: { title: ["Required."] } },
      };
    if (routeOf(s) === "CreateTodo")
      return { status: 201, statusText: "Created", body: { id: "a1", title: "Write it" } };
    return { statusText: "OK", body: { id: "a1", title: "Write it" } };
  });
  openProject();
  useRuns.setState({ runs: [], exchanges: {} });
  useReload.setState({ on: {}, log: {}, waiting: {}, taking: null });
  useDrafts.setState({ byRoute: {}, confirming: {}, starting: {} });
  useProposals.setState({ list: [], building: [] });
  useFlowStep.setState({ byPath: {} });
  useReviewing.setState({ id: null });
  useShownRun.setState({ id: null });
  useFollowing.setState({ on: true, picked: null, agent: null, caught: [] });
  provideAgentsService({} as AgentsService);
  provideToolWindowService({ show: () => {} } as never);
  provideEditorService({
    openInput: (i: { kind: string }) => (opened.push(i), Promise.resolve()),
    openFile: (path: string) => (opened.push({ path }), Promise.resolve()),
  } as never);
  offs = [
    registerAction({ id: "agents.enqueue", title: "x", run: (c) => void told.push(c.arg as never) }),
    registerAction({ id: "http.followAgent", title: "x", run: () => {} }),
  ];
});
afterEach(() => {
  offs.forEach((f) => f());
  provideAgentsService(undefined);
  provideEditorService(undefined);
  back.restore();
});

describe("an endpoint in the panel", () => {
  const show = (at: number) => render(<RequestPanel row={endpointRow(TODOS[at]!, at, null)} />);
  it("sends with its form and shows the answer in place", async () => {
    show(1);
    const title = screen.getByLabelText(/^title/i);
    fireEvent.change(title, { target: { value: "Buy milk" } });
    fireEvent.click(button(/^Send$/));
    await screen.findByText(/201 Created/);
    const { request } = back.sent[0]!;
    expect(JSON.parse(parseFlow(request.text).steps[request.only!]!.body)).toEqual({ title: "Buy milk" });
  });
  it("puts the server's message at the field it is about", async () => {
    refuse = 400;
    show(1);
    fireEvent.click(button(/^Send$/));
    await screen.findAllByText(/400 Bad Request/);
    expect((await screen.findAllByText("Required.")).length).toBeGreaterThan(0);
  });
  it("offers to start the API when a request it needs met nothing", async () => {
    refuse = -1;
    useWebRunConfigs.setState({
      configs: [{ id: "api", name: "Api", url: "http://localhost:5000", running: false }] as never,
    });
    show(2);
    fireEvent.click(button(/^(?:Send|Run)$/));
    expect(await screen.findByRole("button", { name: "Start and Send" })).toBeTruthy();
    expect(screen.queryByText(/tcp connect/)).toBeNull();
  });
  it("offers to set up sign-in when the API wants someone", async () => {
    refuse = 401;
    show(1);
    fireEvent.click(button(/^Send$/));
    fireEvent.click(await screen.findByRole("button", { name: "Set Up Sign-In" }));
    expect(useApiDialog.getState().profiles).toBe(true);
    act(() => useApiDialog.setState({ profiles: false }));
  });
  it("asks for a value nothing gives, before the form", async () => {
    const odd = endpoint("GET", "/api/reports/{reportKey}");
    openProject({}, [odd]);
    render(<RequestPanel row={endpointRow(odd, 0, null)} />);
    const ask = screen.getByText(/What should reportKey be/);
    const field = screen.getByLabelText(/^reportKey/);
    expect(ask.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect((button("Send") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button("Type a Value"));
    const value = screen.getAllByRole("textbox").find((e) => e.getAttribute("aria-label") === "reportKey")!;
    fireEvent.change(value, { target: { value: "monthly" } });
    fireEvent.keyDown(value, { key: "Enter" });
    await waitFor(() => expect((button("Send") as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText(/What should reportKey be/)).toBeNull();
  });
  it("asks before it deletes the first one of a list, and says it once", async () => {
    openProject({}, [TODOS[0]!, TODOS[3]!]);
    render(<RequestPanel row={endpointRow(TODOS[3]!, 1, null)} />);
    expect(screen.getByText(/todoId is the first one from GET \/api\/todos/)).toBeTruthy();
    fireEvent.click(button("Run"));
    expect(await screen.findByText(/This will delete the first todo from GET \/api\/todos/)).toBeTruthy();
    expect(screen.queryByText(/todoId is the first one/)).toBeNull();
    expect(back.sent).toEqual([]);
    fireEvent.click(button("Delete It"));
    await waitFor(() => expect(back.sent).toHaveLength(1));
  });
  it("shows what each code change brought, and the one that is picked", async () => {
    useWebRunConfigs.setState({
      configs: [{ id: "api", name: "Api", url: "http://localhost:5000", running: true }] as never,
    });
    show(0);
    fireEvent.click(button("Send Again When Code Changes"));
    expect(screen.getByText("Sends again when you save a change to the code.")).toBeTruthy();
    await waitFor(() => expect(useRuns.getState().runs[0]?.done).toBeTruthy());
    const run = useRuns.getState().runs[0]!;
    const entry = (at: number, what: string, before: string | null): Resent => ({
      at,
      file: "Todos.cs",
      what,
      status: before === null ? null : 200,
      fields: { added: before?.includes("title") ? [] : ["title"], removed: [], changed: [] },
      how: before === null ? null : "reloaded",
      ms: 800,
      sent: before === null ? null : { run, step: 0, before },
    });
    const now = '{\n  "id": "a1",\n  "title": "Write it"\n}';
    const log = [
      entry(3, "title added", '{\n  "id": "a1"\n}'),
      entry(2, "didn't compile, not sent", null),
      entry(1, "no difference", now),
    ];
    act(() => useReload.setState({ log: { "GET /api/todos": log } }));
    expect(screen.getByText("Sent again after Todos.cs")).toBeTruthy();
    expect(screen.getByText("reloaded in 800 ms")).toBeTruthy();
    expect(screen.getByText(/1 field added/)).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText("Response body").textContent).toContain('+  "title"'));
    const rows = () => screen.getAllByRole("button", { pressed: true }).map((b) => b.textContent);
    expect(rows().some((t) => t?.includes("title added"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /no difference/ }));
    await waitFor(() => expect(screen.getByLabelText("Response body").textContent).not.toContain("+"));
    // The next change is shown by itself.
    act(() =>
      useReload.setState({ log: { "GET /api/todos": [entry(4, "title added again", '{\n  "id": "a1"\n}'), ...log] } }),
    );
    expect(rows().some((t) => t?.includes("title added again"))).toBe(true);
    fireEvent.click(button("Send Again When Code Changes"));
    expect(screen.queryByText("Since you turned this on")).toBeNull();
  });
  it("offers a flow when none covers it, and names the one that does", async () => {
    const view = show(0);
    fireEvent.click(button("Build Flow"));
    await waitFor(() => expect(told[0]?.context[0]?.label).toBe("GET /api/todos"));
    view.unmount();
    act(() => useApi.setState({ flows: [FLOW] }));
    show(1);
    expect(screen.getByText("In 1 flow")).toBeTruthy();
  });
  it("makes one flow of several", () => {
    render(<PickedPanel entries={TODOS.slice(0, 2)} />);
    expect(button("Create Flow from 2 Endpoints")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Run as Everyone" })).toBeNull();
  });
});

describe("the Flows section", () => {
  it("offers to have them built when there are none", async () => {
    render(<FlowsSection query="" />);
    expect(screen.getByText("none yet")).toBeTruthy();
    const ask = screen.getByLabelText("Describe a flow…");
    fireEvent.change(ask, { target: { value: "A todo is completed twice" } });
    fireEvent.keyDown(ask, { key: "Enter" });
    await waitFor(() => expect(told[0]!.text).toContain("A todo is completed twice"));
    act(() => useProposals.setState({ building: [] }));
    fireEvent.click(button("Build All"));
    await waitFor(() => expect(told).toHaveLength(2));
    expect(screen.getByText("Claude is building 1")).toBeTruthy();
  });
  it("offers an empty one without Claude", () => {
    provideAgentsService(undefined);
    render(<FlowsSection query="" />);
    expect(screen.getByText("New Flow")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Build All" })).toBeNull();
  });
  it("records in the running frontend, not in the API's own page", () => {
    const page: unknown[] = [];
    offs.push(registerAction({ id: "browser.openUrl", title: "x", run: (c) => void page.push(c.arg) }));
    provideBrowserTraffic({ since: () => [], onChange: () => () => {}, bodies: () => Promise.resolve(null) });
    useWebRunConfigs.setState({
      configs: [
        { id: "api", name: "Api", url: "http://localhost:5000", running: true },
        { id: "web", name: "web", url: "http://localhost:5173", running: true },
      ],
    });
    render(<FlowsSection query="" />);
    fireEvent.click(button("Record in Browser"));
    expect(page).toEqual([{ url: "http://localhost:5173" }]);
    expect(screen.getByText("Recording")).toBeTruthy();
    fireEvent.click(button("Stop"));
    expect(screen.getByText("Recorded")).toBeTruthy();
    fireEvent.click(button("Discard"));
    useWebRunConfigs.setState({ configs: [] });
    provideBrowserTraffic(undefined);
  });
  it("counts what passes", async () => {
    openProject({ flows: [FLOW] });
    render(<FlowsSection query="" />);
    expect(screen.getByText("1")).toBeTruthy();
    await act(() => runFlow(FLOW.path));
    expect(screen.getByText("1 of 1 pass")).toBeTruthy();
  });
});

it("gives three ways on when no endpoint is found", async () => {
  render(<NoEndpoints />);
  fireEvent.click(button("Ask Claude to List Them"));
  await waitFor(() => expect(told[0]!.text).toContain("/p/http/api.json"));
  expect(button("Use an OpenAPI Document")).toBeTruthy();
  expect(button("Type a Request")).toBeTruthy();
});

describe("a flow in its tab", () => {
  const show = () => render(<FlowEditor input={{ kind: "api-flow", key: "f", data: { path: FLOW.path } }} />);
  const steps = () => within(screen.getByRole("listbox", { name: "Steps" })).getAllByRole("option");
  it("lists its steps, what it covers, and runs", async () => {
    openProject({ flows: [FLOW] });
    show();
    expect(steps().map((s) => s.textContent)).toEqual([
      expect.stringContaining("Create a todo"),
      expect.stringContaining("Read it back"),
    ]);
    expect(screen.getByText("GET /api/todos/{id}")).toBeTruthy();
    fireEvent.click(button("Run"));
    await screen.findByText(/2 passed/);
  });
  it("moves, runs and removes a step from the keyboard", async () => {
    openProject({ flows: [FLOW] });
    show();
    fireEvent.keyDown(steps()[1]!, { key: "ArrowUp", altKey: true });
    expect(steps()[0]!.textContent).toContain("Read it back");
    fireEvent.keyDown(steps()[0]!, { key: "Delete" });
    expect(steps()).toHaveLength(1);
    fireEvent.keyDown(steps()[0]!, { key: "z", metaKey: true, ctrlKey: true });
  });
  it("shows a renamed route as a change to accept", () => {
    const old = apiFile("http/flows/old.http", "# @flow Old\n### List\nGET {{host}}/api/tasks\n");
    openProject({ flows: [old] }, TODOS.slice(0, 1));
    render(<FlowEditor input={{ kind: "api-flow", key: "o", data: { path: old.path } }} />);
    expect(screen.getByText("1 step uses a route that was renamed.")).toBeTruthy();
    expect(screen.getByText("- GET {{host}}/api/tasks")).toBeTruthy();
    expect(screen.getByText("+ GET {{host}}/api/todos")).toBeTruthy();
    expect(button("Update and Run")).toBeTruthy();
  });
  it("says where it failed and offers to go on from there", async () => {
    refuse = 400;
    openProject({ flows: [FLOW] });
    show();
    fireEvent.click(button("Run"));
    await screen.findByText("Failed at step 1");
    expect(button("Rerun from Step 1")).toBeTruthy();
  });
});

describe("the waterfall", () => {
  it("has a bar per step, and the same as text", async () => {
    openProject({ flows: [FLOW] });
    await runFlow(FLOW.path);
    render(<RunsView />);
    const rows = within(screen.getByRole("listbox", { name: "Keep a todo" })).getAllByRole("option");
    expect(rows).toHaveLength(2);
    fireEvent.click(button("Show as Text"));
    expect(screen.getByText(/Create a todo/, { selector: "pre" })).toBeTruthy();
  });
});

describe("what an agent sends", () => {
  const send = (method: string, path: string) =>
    act(() =>
      runTool({ tool: "send_request", args: { method, path }, agent: { taskId: "t" } as never, onResult: () => {} }),
    );
  it("opens the newest by itself until you pick another", async () => {
    render(<AgentEditor />);
    expect(screen.getByText("Claude hasn't sent anything yet")).toBeTruthy();
    await send("GET", "/api/todos");
    await send("DELETE", "/api/todos/a1");
    const rows = () => [...document.querySelectorAll("[data-sent]")];
    expect(rows().map((r) => r.getAttribute("aria-expanded"))).toEqual(["false", "true"]);
    fireEvent.click(rows()[0]!);
    expect(screen.getByText("Following paused")).toBeTruthy();
    await send("GET", "/api/todos/a1");
    expect(rows().map((r) => r.getAttribute("aria-expanded"))).toEqual(["true", "false", "false"]);
    fireEvent.click(button("Follow Again"));
    expect(rows().map((r) => r.getAttribute("aria-expanded"))).toEqual(["false", "false", "true"]);
  });
});

describe("a flow an agent tries", () => {
  const tried = async () => {
    back.restore();
    back = fakeBackend((s) =>
      s.method === "GET" ? { status: 500, state: "failed" } : { status: 201, body: { id: "a1" } },
    );
    openProject();
    const text = `${FLOW.text}\n### Delete it\nDELETE {{host}}/api/todos/{{todoId}}\n`;
    const { startRun } = await import("../runs");
    await act(() => startRun("k", { text, title: "Keep a todo", address: "http://localhost:5000" }, "t"));
  };
  it("opens at the step that failed and counts what wasn't sent", async () => {
    await tried();
    render(<AgentEditor />);
    const rows = [...document.querySelectorAll("[data-sent]")];
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain("3 steps, 1 not sent");
    expect(rows[2]!.textContent).toContain("500");
    expect(rows[2]!.getAttribute("aria-expanded")).toBe("true");
  });
  it("is listed by its name, not as one of its requests", async () => {
    await tried();
    render(<RunsView />);
    expect(screen.getByRole("button", { name: /Keep a todo\s*failed/ })).toBeTruthy();
  });
});

describe("reviewing a proposed flow", () => {
  const proposal: Proposal = {
    id: "p1",
    path: "/p/http/flows/new.http",
    rel: "http/flows/new.http",
    title: "Keep a todo",
    summary: "Creates one and reads it back.",
    text: FLOW.text,
    before: null,
    catches: [],
    untested: ["Two people at once"],
    agent: "t",
    state: "ready",
    tries: 1,
    proof: { ranFromNothing: true, twice: true, noticed: [], rules: [], problems: [], apiBug: null, blocked: null },
    at: 1,
    without: [],
  };
  it("keeps it, without the step left out", async () => {
    useProposals.setState({ list: [proposal] });
    render(<ReviewEditor />);
    expect(screen.getByText("Creates one and reads it back.")).toBeTruthy();
    expect(screen.getByText("Two people at once")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Leave Out" })[1]!);
    fireEvent.click(button("Save 1 Step"));
    await waitFor(() => expect(back.files[proposal.path]).toBeTruthy());
    expect(parseFlow(back.files[proposal.path]!).steps).toHaveLength(1);
    expect(await screen.findByText("Nothing to review")).toBeTruthy();
    await waitFor(() => expect(opened.at(-1)).toMatchObject({ kind: "api-flow" }));
  });
  it("says what each step did, and the error it answers with", () => {
    const text = FLOW.text.replace(
      "GET {{host}}/api/todos/{{todoId}}\n",
      'GET {{host}}/api/todos/{{todoId}}\n\n> {%\nclient.test("Status is 404", function() {\n  client.assert(response.status === 404);\n});\nclient.test("code is todo.not_found", function() {\n  client.assert(response.body.code === "todo.not_found");\n});\n%}\n',
    );
    const trace = { lines: [], queries: [], changes: [{ table: "Todo", kind: "added", rows: 1 }], endedAt: 1 };
    useTraces.setState({ byId: { t1: trace as never } });
    useProposals.setState({ list: [{ ...proposal, text, proof: { ...proposal.proof!, traces: ["t1", null] } }] });
    render(<ReviewEditor />);
    const [made, read] = screen.getAllByRole("option");
    expect(made!.textContent).toContain("1 row added");
    expect(read!.textContent).toContain("todo.not_found404");
  });
  it("calls a server error a bug in the API, with both ways out", async () => {
    useProposals.setState({
      list: [{ ...proposal, state: "bug", proof: { ...proposal.proof!, apiBug: "Expected 201, got 500" } }],
    });
    render(<ReviewEditor />);
    expect(screen.getByText("Expected 201, got 500")).toBeTruthy();
    expect(button("The Docs Are Wrong")).toBeTruthy();
    fireEvent.click(button("Fix the Code"));
    await waitFor(() => expect(told[0]!.text).toContain("fix it"));
  });
  it("marks the step that failed and those never sent, not just what was hoped for", async () => {
    const text = `${FLOW.text}
> {%
client.test("Status is 200", function () {
  client.assert(response.status === 200);
});
client.test("title is set", function () {
  client.assert(response.body.title != null);
});
%}

### Delete it
DELETE {{host}}/api/todos/{{todoId}}
`;
    const went: NonNullable<Proposal["proof"]>["went"] = [
      { state: "passed", status: 201, failed: [] },
      { state: "failed", status: 400, failed: ["Status is 200"] },
      { state: "skipped", status: null, failed: [] },
    ];
    useProposals.setState({
      list: [{ ...proposal, text, state: "bug", proof: { ...proposal.proof!, apiBug: "x", went } }],
    });
    render(<ReviewEditor />);
    const steps = screen.getAllByRole("option");
    expect(steps.map((s) => s.textContent)).toEqual([
      expect.stringContaining("201"),
      expect.stringContaining("400, not 200"),
      expect.stringContaining("not sent"),
    ]);
    act(() => useProposals.setState((s) => ({ list: s.list.map((p) => ({ ...p, state: "help", tries: 3 })) })));
    expect(screen.getByText("Read it back answered 400, not 200")).toBeTruthy();
    const ask = screen.getByRole("textbox", { name: "Ask for a change" });
    fireEvent.change(ask, { target: { value: "Use another user" } });
    fireEvent.keyDown(ask, { key: "Enter" });
    expect(useProposals.getState().list[0]!.tries).toBe(0);
    await waitFor(() => expect(told.at(-1)).toMatchObject({ task: "t", context: [{ label: "Keep a todo" }] }));
    expect((told.at(-1)!.context[0] as { path?: string }).path).toBeUndefined();
    fireEvent.click(screen.getAllByRole("option")[1]!);
    const marks = ["Status is 200", "title is set"].map((t) => screen.getByText(t).previousElementSibling!.outerHTML);
    expect(marks[0]).not.toBe(marks[1]);
  });
  it("reads the endpoints itself when their window was never open", async () => {
    const { withEndpoints } = await import("./withEndpoints");
    const { useEndpoints } = await import("../../endpointsWindow/store");
    const { registerEndpointProvider } = await import("@/workbench/contributions");
    offs.push(registerEndpointProvider({ id: "test", endpoints: () => Promise.resolve(TODOS) }));
    useEndpoints.setState({ endpoints: [], loaded: false, loading: false });
    useProposals.setState({ list: [proposal] });
    const View = withEndpoints(() => Promise.resolve(ReviewEditor));
    render(<View />);
    expect(await screen.findByText("POST, GET")).toBeTruthy();
  });
});

describe("after a chat's last message", () => {
  const task = { id: "t" } as never;
  const send = (path: string) =>
    startRun("k", { text: `### x\nGET {{host}}${path}\n`, only: 0, address: "http://localhost:5000" }, "t");

  it("lists what the turn sent, and opens the one you press", async () => {
    await send("/api/todos");
    const view = render(<ChatItems task={task} since={0} />);
    const card = within(screen.getByRole("region", { name: "Requests" }));
    expect(card.getByText("1 request")).toBeTruthy();
    fireEvent.click(card.getByText("/api/todos"));
    expect(useFollowing.getState().on).toBe(false);
    expect(opened.at(-1)?.kind).toBe("api-agent");
    // The next turn starts with none.
    view.rerender(<ChatItems task={task} since={Date.now() + 60_000} />);
    expect(screen.queryByRole("region", { name: "Requests" })).toBeNull();
  });

  it("names the person only when every request went as them", async () => {
    const as = (profile: string) =>
      act(() =>
        startRun(
          "k",
          { text: "### x\nGET {{host}}/api/todos\n", only: 0, address: "http://localhost:5000", profile },
          "t",
        ),
      );
    await as("Member");
    await as("Member");
    render(<ChatItems task={task} since={0} />);
    expect(screen.getByText("2 requests as Member")).toBeTruthy();
    await as("Other org");
    expect(screen.getByText("3 requests")).toBeTruthy();
  });

  it("offers a proven flow for review, and says what it still needs otherwise", () => {
    const flow = { id: "p1", agent: "t", title: "Keep a todo", text: FLOW.text, without: [], state: "ready" };
    useProposals.setState({ list: [flow as never, { ...flow, id: "p2", title: "Other", state: "bug" } as never] });
    render(<ChatItems task={task} />);
    const card = within(screen.getByRole("region", { name: "Proposed flows" }));
    expect(card.getByText("2 steps")).toBeTruthy();
    expect(card.getByText("possible bug in your API")).toBeTruthy();
    fireEvent.click(card.getAllByRole("button", { name: "Review" })[0]!);
    expect(useReviewing.getState().id).toBe("p1");
  });

  it("shows the plan, and builds what stays ticked", async () => {
    const told = planFlows(
      [{ title: "Complete a todo", about: "create, complete, read back" }, { title: "Edit" }],
      "t",
    );
    render(<ChatItems task={task} />);
    const card = within(screen.getByRole("region", { name: "Plan" }));
    expect(card.getByText("2 flows planned")).toBeTruthy();
    expect(card.getByText("create, complete, read back")).toBeTruthy();
    fireEvent.click(card.getByRole("checkbox", { name: "Edit" }));
    fireEvent.click(card.getByRole("button", { name: "Build 1 Flow" }));
    expect(await told).toContain('"Complete a todo"');
    expect(screen.queryByRole("region", { name: "Plan" })).toBeNull();
  });

  it("shows the plan in the review tab until there is a flow to review", () => {
    void planFlows([{ title: "Complete a todo" }, { title: "Edit" }], "t");
    render(<ReviewEditor />);
    expect(screen.getByRole("button", { name: "Build 2 Flows" })).toBeTruthy();
    const flow = { id: "p1", agent: "t", title: "Keep a todo", text: FLOW.text, without: [], state: "ready" };
    act(() => useProposals.setState({ list: [{ ...flow, summary: "", catches: [], untested: [] } as never] }));
    expect(screen.queryByRole("button", { name: "Build 2 Flows" })).toBeNull();
    act(() => dropPlan(usePlans.getState().list[0]!.id));
  });

  it("can't build a plan with nothing ticked, but can discard it", async () => {
    const told = planFlows([{ title: "Keep a todo" }, { title: "Delete a todo" }], "t");
    render(<ChatItems task={task} />);
    const card = within(screen.getByRole("region", { name: "Plan" }));
    for (const box of card.getAllByRole("checkbox")) fireEvent.click(box);
    expect((card.getByRole("button", { name: "Build 0 Flows" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(card.getByRole("button", { name: "Discard" }));
    expect(await told).toContain("wants none");
  });

  it("shows what the turn owes, and lets only a person waive it", () => {
    const item = { route: "POST /api/todos", flow: true, title: "Keep a todo", steps: 2, flowPassed: true };
    const gate = {
      taskId: "t",
      rule: "test",
      state: "stuck",
      tries: 3,
      reason: null,
      items: [
        {
          ...item,
          test: "KeepTodo.cs",
          testCompiles: false,
          testPassed: false,
          problem: "KeepTodo.cs(31,9): error CS0117: no",
        },
      ],
    };
    useGates.setState({ byTask: { t: gate as never } });
    render(<ChatItems task={task} />);
    const card = within(screen.getByRole("region", { name: "Flow and test" }));
    expect(card.getByText("Still not done after 3 tries")).toBeTruthy();
    expect(card.getByText("CS0117, line 31")).toBeTruthy();
    fireEvent.click(card.getByRole("button", { name: "Finish Without Tests" }));
    expect(useGates.getState().byTask.t?.state).toBe("waived");
  });
});

it("shows each endpoint as each profile, and what changed", async () => {
  openProject({ setup: { profiles: { Member: {} }, everyone: { "GET /api/todos": { Member: 403 } } } as never });
  await runAsEveryone("Todos as everyone", TODOS.slice(0, 1));
  render(<EveryoneEditor input={{ kind: "api-everyone", key: "e", data: { title: "Todos as everyone" } }} />);
  expect(screen.getByText("Member can now use GET /api/todos, which used to answer 403.")).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Signed out" })).toBeTruthy();
  fireEvent.click(button("Accept as Expected"));
  await waitFor(() => expect(back.files["/p/http/api.json"]).toContain("200"));
});

it("says what is ready in the setup, and what each part needs", async () => {
  render(<SetupEditor />);
  await waitFor(() =>
    expect(document.querySelector('[data-part="endpoints"]')?.textContent).toContain("4 in ASP.NET Core"),
  );
  expect(document.querySelector('[data-part="address"]')?.textContent).toContain("http://localhost:5000");
  expect(document.querySelectorAll("[data-part]")).toHaveLength(8);
});

it("doesn't save sign-in profiles with the same name", async () => {
  render(<ProfilesDialog />);
  act(() => useApiDialog.setState({ profiles: true }));
  const name = await screen.findByLabelText("Name");
  expect((name as HTMLInputElement).value).toBe("Member");
  fireEvent.click(button("Add Profile"));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Member" } });
  expect(screen.getByText("Two profiles have the same name.")).toBeTruthy();
  expect((button("OK") as HTMLButtonElement).disabled).toBe(true);
  act(() => useApiDialog.setState({ profiles: false }));
});

it("finds each step's lines in the generated test", () => {
  const code = [
    "class A",
    "{",
    "    void T()",
    "    {",
    "        // Step 1: a",
    "        x();",
    "        // Step 2: b",
    "        y();",
    "    }",
    "}",
  ];
  expect(stepRanges(code.join("\n"))).toEqual([
    { from: 4, to: 5 },
    { from: 6, to: 7 },
  ]);
});
