/** Claude at every place: what is offered there, and that its answers come back to it. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import { commands } from "@/platform/ipc";
import {
  provideAgentsService,
  provideEditorService,
  type AgentsService,
  type EnqueueProgress,
} from "@/workbench/contributions";
import { ContextMenuHost } from "@/ui";
import { endpointRow } from "../../endpointsWindow/model";
import { endpointContext, queryContext, requestContext, runContext, staleContext, useAsked } from "../claude";
import { goneSteps } from "../cover";
import { draftOf, runFlow, stepOf, useDrafts } from "../send";
import { useFlowStep } from "../open";
import { useProposals } from "../proposals";
import { useRuns } from "../runs";
import { apiFile, fakeBackend, openProject, TODOS } from "../testProject";
import { askFlow, askGroup, jsonIn } from "./asking";
import { FlowEditor } from "./FlowEditor";
import { FlowsSection } from "./FlowsSection";
import { Answers, showAskMenu } from "./Parts";
import { RequestPanel } from "./RequestPanel";
import { SqlList } from "./SqlList";

const FLOW = apiFile(
  "http/flows/keep.http",
  "# @flow Keep a todo\n### Create a todo\nPOST {{host}}/api/todos\n\n### Read it back\nGET {{host}}/api/todos/{{todoId}}\n",
);
const OLD = apiFile("http/flows/old.http", "# @flow Old\n### List\nGET {{host}}/api/tasks\n");
const EDIT = { path: "/p/src/Todos.cs", oldText: "old", newText: "new" };

interface Told {
  text: string;
  context: { label: string; body?: string }[];
  onProgress: (p: EnqueueProgress) => void;
}
let back: ReturnType<typeof fakeBackend>;
let offs: (() => void)[] = [];
let told: Told[] = [];
let aside: string[] = [];
let opened: unknown[] = [];
let answer: string;
let status = 200;

beforeEach(() => {
  localStorage.clear();
  told = [];
  aside = [];
  opened = [];
  answer = "Because the `title` is **empty**.";
  status = 200;
  back = fakeBackend(() =>
    status === 200
      ? { status, body: { id: "a1" } }
      : { status, state: "failed", checks: [{ name: "Status is 200", passed: false, message: "was 400" }] },
  );
  useRuns.setState({ runs: [], exchanges: {} });
  useDrafts.setState({ byRoute: {}, confirming: {}, starting: {} });
  useProposals.setState({ list: [], building: [] });
  useFlowStep.setState({ byPath: {} });
  useAsked.setState({ byPlace: {} });
  provideAgentsService({} as AgentsService);
  provideEditorService({ openInput: async () => {}, openFile: async () => {} } as never);
  offs = [
    registerAction({
      id: "agents.askAside",
      title: "x",
      run: ({ arg }) => {
        const a = arg as { text: string; onAnswer: (s: string) => void };
        aside.push(a.text);
        a.onAnswer(answer);
      },
    }),
    registerAction({ id: "agents.enqueue", title: "x", run: ({ arg }) => void told.push(arg as Told) }),
    registerAction({ id: "agents.openTask", title: "x", run: ({ arg }) => void opened.push(arg) }),
  ];
});
afterEach(() => {
  cleanup();
  offs.forEach((f) => f());
  provideAgentsService(undefined);
  provideEditorService(undefined);
  vi.restoreAllMocks();
  back.restore();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const progress = (more: Partial<EnqueueProgress>): EnqueueProgress => ({
  state: "queued",
  taskId: "t",
  chat: "Todo endpoints",
  ahead: 0,
  reply: "",
  edits: [],
  ...more,
});

describe("a step of a flow", () => {
  const open = () =>
    render(
      <>
        <FlowEditor input={{ kind: "api-flow", key: "f", data: { path: FLOW.path } }} />
        <ContextMenuHost />
      </>,
    );
  const rightClick = (at: number) =>
    fireEvent.contextMenu(within(screen.getByRole("listbox", { name: "Steps" })).getAllByRole("option")[at]!);
  const items = () => screen.getAllByRole("menuitem").map((e) => e.textContent);

  it("is asked about from its menu, and the answer is shown with it", async () => {
    openProject({ flows: [FLOW] });
    open();
    rightClick(1);
    const field = screen.getByPlaceholderText("Ask Claude about step 2…");
    await waitFor(() => expect(document.activeElement).toBe(field));
    fireEvent.change(field, { target: { value: "Why this one?" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await screen.findByText("Why this one?");
    expect(screen.getByRole("log").textContent).toContain("Because the title is empty.");
    expect(screen.getByText("title").tagName).toBe("CODE");
    expect(aside[0]).toContain("About step 2, Read it back");
    expect(told).toEqual([]);
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("shows an answer's list as a list", async () => {
    answer = "Two reasons:\n- The `title` is empty\n2. **Nobody** signed in\n\n## Next\nSend one.";
    openProject({ flows: [FLOW] });
    open();
    rightClick(0);
    const field = screen.getByPlaceholderText("Ask Claude about step 1…");
    fireEvent.change(field, { target: { value: "Why?" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await screen.findByText("Why?");
    const said = screen.getByRole("log").textContent;
    expect(said).toContain("Two reasons:•The title is empty2.Nobody signed inNextSend one.");
  });
  it("says of each offer whether it is answered here or goes to the chat", async () => {
    openProject({ flows: [FLOW] });
    open();
    rightClick(0);
    expect(items().slice(0, 3)).toEqual([
      "Explain This Stepanswers here",
      "Add Missing Checksgoes to chat",
      "Run This Step",
    ]);
  });
  it("is run, moved, signed out and taken out from its menu, and undone", async () => {
    openProject({ flows: [FLOW] });
    open();
    const rows = () =>
      within(screen.getByRole("listbox", { name: "Steps" }))
        .getAllByRole("option")
        .map((o) => o.textContent);
    const pick = (name: RegExp) => fireEvent.click(screen.getByRole("menuitem", { name }));
    rightClick(1);
    pick(/^Run This Step/);
    await waitFor(() => expect(back.sent.at(-1)!.request.only).toBe(1));
    rightClick(1);
    pick(/^Move Up/);
    expect(rows()[0]).toContain("Read it back");
    rightClick(0);
    pick(/^Send Signed Out/);
    rightClick(0);
    expect(screen.getByRole("menuitem", { name: /^Send Signed In/ })).toBeTruthy();
    pick(/^Remove Step/);
    expect(rows()).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole("listbox", { name: "Steps" }), { key: "z", metaKey: true, ctrlKey: true });
    expect(rows()).toHaveLength(2);
  });
  it("is added at the end from the list of endpoints, with what it needs first", async () => {
    openProject({ flows: [FLOW] });
    open();
    fireEvent.click(button("Add Step"));
    const field = screen.getByLabelText("Search endpoints");
    fireEvent.change(field, { target: { value: "delete todos" } });
    fireEvent.keyDown(field, { key: "Enter" });
    const rows = within(screen.getByRole("listbox", { name: "Steps" })).getAllByRole("option");
    // The flow passes no `todoId` on, so what makes one comes with it.
    expect(rows.slice(2).map((r) => r.textContent)).toEqual([
      expect.stringContaining("POST"),
      expect.stringContaining("DELETE"),
    ]);
    expect(rows[3]!.getAttribute("aria-selected")).toBe("true");
  });
  it("offers the way out of a failure first, and goes on from the step before", async () => {
    status = 400;
    openProject({ flows: [FLOW] });
    open();
    fireEvent.click(button("Run"));
    await screen.findByText("Failed at step 1");
    rightClick(0);
    expect(items().slice(0, 5)).toEqual([
      "Explain Why It Failedanswers here",
      "Fix the Codegoes to chat",
      "Change the Checkgoes to chat",
      "Run This Step",
      "Rerun from Step 1",
    ]);
  });
  it("shows where a change stands, then the chat's answer, its diff and the way back", async () => {
    openProject({ flows: [FLOW] });
    open();
    rightClick(0);
    fireEvent.click(screen.getByRole("menuitem", { name: /Add Missing Checks/ }));
    await waitFor(() => expect(told).toHaveLength(1));
    const log = () => screen.getByRole("log").textContent;
    expect(log()).toContain("Add Missing Checks");
    act(() => told[0]!.onProgress(progress({ ahead: 1 })));
    expect(log()).toContain("Queued in Todo endpoints, 1 ahead");
    act(() => told[0]!.onProgress(progress({ state: "working" })));
    expect(log()).toContain("Working on it in Todo endpoints");
    act(() => told[0]!.onProgress(progress({ state: "done", reply: "Done. 5 of 5 pass.", edits: [EDIT] })));
    expect(log()).toContain("Done. 5 of 5 pass.");
    expect(button("Show Diff")).toBeTruthy();
    fireEvent.click(button("Open Chat"));
    await waitFor(() => expect(opened).toEqual(["t"]));
    // The file isn't as the chat left it, so nothing is undone.
    fireEvent.click(button("Undo"));
    expect(screen.queryByText("Undone")).toBeNull();
  });
});

it("says when a change was taken out of the queue", async () => {
  openProject();
  render(
    <>
      <Answers place="x" />
      <ContextMenuHost />
    </>,
  );
  act(() => showAskMenu({ clientX: 1, clientY: 1 }, { ...askGroup("Todos", TODOS), place: "x" }, []));
  answer = "[chat] I'll look at the tests.";
  fireEvent.click(screen.getByRole("menuitem", { name: /What Should I Test First/ }));
  await screen.findByText("I'll look at the tests.");
  expect(screen.getByText("Moved to the chat.")).toBeTruthy();
  act(() => told[0]!.onProgress(progress({ state: "gone" })));
  expect(screen.getByText("Taken out of the chat's queue.")).toBeTruthy();
});

it("has no ask field without an agent", () => {
  provideAgentsService(undefined);
  render(<ContextMenuHost />);
  act(() => showAskMenu({ clientX: 1, clientY: 1 }, askGroup(), [{ label: "Run" }]));
  expect(screen.getAllByRole("menuitem")).toHaveLength(1);
  expect(screen.queryByRole("textbox")).toBeNull();
});

describe("an endpoint's request", () => {
  const ask = async (label: string) => {
    render(<RequestPanel row={endpointRow(TODOS[1]!, 1, null)} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask Claude" }));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${label}`) }));
  };
  it("is filled in by Claude, to look over before it is sent", async () => {
    openProject();
    answer = '```json\n{"title": "Water the plants"}\n```';
    await ask("Fill It In");
    await screen.findByText("Filled in. Look it over before you send it.");
    expect(screen.getByDisplayValue("Water the plants")).toBeTruthy();
    expect(aside[0]).toContain("The request as the form has it");
    expect(back.sent).toEqual([]);
  });
  it("is filled in by a chat too, when nobody else can answer", async () => {
    openProject();
    offs.shift()!();
    await ask("Fill It In");
    await waitFor(() => expect(told).toHaveLength(1));
    act(() => told[0]!.onProgress(progress({ state: "done", reply: 'Here:\n{"title": "Water the plants"}' })));
    await screen.findByText("Filled in. Look it over before you send it.");
    expect(screen.getByDisplayValue("Water the plants")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open Chat" })).toBeNull();
  });
  it("stays as it was when the answer is no body", async () => {
    openProject();
    draftOf(TODOS[1]!);
    const before = stepOf(Object.values(useDrafts.getState().byRoute)[0]!).body;
    answer = "I can't tell what a title is for.";
    await ask("Fill It In");
    await screen.findByText(answer);
    expect(stepOf(Object.values(useDrafts.getState().byRoute)[0]!).body).toBe(before);
  });
  it.each([
    ['{"a": 1}', '{"a": 1}'],
    ['Here:\n```json\n{"a": {{id}}}\n```', '{"a": {{id}}}'],
    ['["a", {"b": 1}]', '["a", {"b": 1}]'],
    ['Here it is: {"a": [{"b": true}]} Send it.', '{"a": [{"b": true}]}'],
    ["It takes {title}.", null],
    ["no", null],
  ])("reads the body in %s", (text, body) => expect(jsonIn(text)).toBe(body));
});

it("answers about a query under that query", async () => {
  openProject();
  const queries = [{ ms: 4, sql: "SELECT Id FROM Todo", values: null, verb: "SELECT", tables: ["Todo"], at: null }];
  render(
    <>
      <SqlList queries={queries} entry={TODOS[1]!} place="p" />
      <ContextMenuHost />
    </>,
  );
  fireEvent.contextMenu(button(/Todo/));
  expect(screen.getByRole("menuitem", { name: "Copy Query" })).toBeTruthy();
  fireEvent.click(screen.getByRole("menuitem", { name: /Why Is This Slow/ }));
  await waitFor(() => expect(screen.getByRole("log").textContent).toContain("Because the title is empty."));
});

describe("flows", () => {
  it("answers what to test first while there are none", async () => {
    openProject();
    render(<FlowsSection query="" />);
    fireEvent.click(button("What Should I Test First?"));
    await screen.findByText(/Because the/);
    expect(aside[0]).toContain("4 of 4 without a flow");
  });
  it("offers what each flow is in need of", async () => {
    openProject({ flows: [FLOW, OLD] });
    const offers = (f: typeof FLOW) => askFlow(f).actions!.map((a) => a.label);
    expect(offers(FLOW)).toEqual(["What Does It Test?", "Cover More Errors"]);
    expect(offers(OLD)).toEqual(["What Changed?", "Update the Flow"]);
    status = 400;
    await runFlow(FLOW.path);
    expect(offers(FLOW)).toEqual(["Explain Why It Failed", "Fix the Code", "Change the Check"]);
    expect((await askFlow(FLOW).context()).body).toContain("Status is 200: was 400");
  });
});

describe("what goes with a question", () => {
  it("a request: the form, what is still asked and the last answer", async () => {
    openProject();
    const draft = draftOf(TODOS[1]!);
    const last = { run: null as never, step: 0 };
    const body = (await requestContext({ ...draft, asks: [{ name: "teamId" } as never] }, null)).body!;
    expect(body).toContain(endpointContext(TODOS[1]!).body);
    expect(body).toContain("POST {{host}}/api/todos");
    expect(body).toContain("The user still has to give: teamId.");
    status = 400;
    openProject({ flows: [FLOW] });
    await runFlow(FLOW.path);
    last.run = useRuns.getState().runs[0] as never;
    expect((await requestContext(draft, last)).body).toContain("The last time it was sent:");
  });
  it("a run: its timings and those of the runs before it", async () => {
    openProject({ flows: [FLOW] });
    await runFlow(FLOW.path);
    const now = useRuns.getState().runs[0]!;
    const before = { ...now, info: { ...now.info, id: "older", startedMs: 1 } };
    const run = { ...now, info: { ...now.info, startedMs: 9 } };
    useRuns.setState({ runs: [run, before] });
    const context = await runContext(run, 0);
    expect(context.label).toBe("Keep a todo");
    expect(context.body!.match(/Keep a todo: /g)).toHaveLength(2);
    expect(context.body).toContain("Earlier runs, newest first:");
    expect((await runContext(before, 0)).body).not.toContain("Earlier runs");
  });
  it("a query: the line that runs it", () => {
    const query = { sql: "SELECT 1", source: { path: "/p/src/Todos.cs", line: 11 } };
    expect(queryContext({ query, times: 1, ms: 2 } as never, null).body).toContain("/p/src/Todos.cs:12");
  });
  it("an out-of-date flow: the commit that changed the route", async () => {
    openProject({ flows: [OLD] }, TODOS.slice(0, 1));
    const line = (commit: string, summary: string) =>
      vi.spyOn(commands, "vcsBlame").mockResolvedValue({
        status: "ok",
        data: Array.from({ length: 20 }, () => ({ commit, author: "", timeMs: 0, summary })),
      });
    const body = async () => (await staleContext(OLD, goneSteps(OLD.flow, TODOS.slice(0, 1)))).body!;
    line("a1b2c3d4e5f6", "Rename tasks to todos");
    expect(await body()).toContain('is now GET /api/todos since commit a1b2c3d4, "Rename tasks to todos"');
    line("0000000000", "");
    expect(await body()).toContain("since an edit that isn't committed yet");
  });
});
