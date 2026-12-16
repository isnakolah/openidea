import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerAction } from "@/platform/actions";
import { useApi } from "./project";
import { useProject } from "@/platform/project";
import {
  change,
  discard,
  installProposals,
  keep,
  keptText,
  MAX_TRIES,
  propose,
  toReview,
  useProposals,
  type ProposeArgs,
} from "./proposals";
import { fakeBackend, openProject, routeOf, TODOS_DOC } from "./testProject";
import { parseFlow } from "./flowFile";

const status = (value: number) => ({ subject: "status", op: "is", value });
const FLOW: ProposeArgs = {
  title: "Keep a todo",
  summary: "Creates one and reads it back",
  steps: [
    {
      title: "Create a todo",
      method: "POST",
      path: "/api/todos",
      body: { title: "Write it" },
      checks: [status(201), { subject: "title", op: "is", value: "Write it" }],
      passes: { todoId: "id" },
    },
    {
      title: "Read it back",
      method: "GET",
      path: "/api/todos/{{todoId}}",
      checks: [status(200), { subject: "title", op: "is", value: "Write it" }],
    },
  ],
};
const only = () => useProposals.getState().list[0]!;

let back: ReturnType<typeof fakeBackend>;
let off: () => void;
const serve = (answer: Parameters<typeof fakeBackend>[0]) => {
  back?.restore();
  back = fakeBackend(answer);
};
const works: Parameters<typeof fakeBackend>[0] = (s) => ({
  status: routeOf(s) === "CreateTodo" ? 201 : 200,
  body: { id: "a1", title: "Write it" },
  checks: s.checks.map((c) => ({ name: `${c.subject}`, passed: true, message: null })),
});

beforeEach(() => {
  openProject({ openapi: TODOS_DOC });
  useProposals.setState({ list: [], building: [] });
  off = registerAction({ id: "http.reviewFlows", title: "x", run: () => {} });
});
afterEach(() => {
  off();
  back.restore();
});

describe("a flow Claude proposes", () => {
  it("runs twice from nothing, then waits for a person", async () => {
    serve(works);
    const told = await propose(FLOW, "task-1");
    expect(told).toContain("Proven");
    expect(told).toContain("POST /api/todos, GET /api/todos/{id}");
    expect(back.sent.map((s) => [s.request.prove, s.agent])).toEqual([
      [true, "task-1"],
      [false, "task-1"],
    ]);
    expect(only()).toMatchObject({ state: "ready", rel: "http/flows/keep-a-todo.http", before: null });
    // Nothing is in the project until it is kept.
    expect(back.files).toEqual({});
    await keep(only().id);
    expect(parseFlow(back.files["/p/http/flows/keep-a-todo.http"]!).steps).toHaveLength(2);
    expect(useProposals.getState().list).toEqual([]);
  });

  it("is refused before anything is sent when it can't be right", async () => {
    serve(works);
    const told = await propose({ ...FLOW, title: "", steps: [{ ...FLOW.steps[0]!, checks: [] }] }, null);
    expect(told).toMatch(/^Not written\./);
    expect(told).toContain("no title");
    expect(told).toContain("no check");
    expect(back.sent).toEqual([]);
    expect(useProposals.getState().list).toEqual([]);
  });

  it("gets three tries, then asks the person", async () => {
    serve((s) => ({ ...works(s, {} as never), tried: ["status 500"], unnoticed: ["status 500"] }));
    for (let n = 1; n < MAX_TRIES; n++) {
      // oxlint-disable-next-line no-await-in-loop -- one try after the other
      expect(await propose(FLOW, null)).toContain(`try ${n} of ${MAX_TRIES}`);
      expect(only()).toMatchObject({ state: "fixing", tries: n });
      expect(toReview(useProposals.getState().list)).toEqual([]);
    }
    expect(await propose(FLOW, null)).toContain("Build the flows that are left");
    expect(only().state).toBe("help");
    expect(toReview(useProposals.getState().list)).toHaveLength(1);
  });

  it("is kept without the steps someone left out", async () => {
    serve(works);
    await propose(FLOW, null);
    change(only().id, { without: [1] });
    expect(parseFlow(keptText(only())).steps.map((s) => s.title)).toEqual(["Create a todo"]);
  });

  it("shows what it changes in a flow that is there already", async () => {
    serve(works);
    await propose(FLOW, null);
    const before = only().text;
    await keep(only().id);
    const flow = parseFlow(before);
    useApi.setState({
      flows: [
        {
          path: "/p/http/flows/keep-a-todo.http",
          rel: "http/flows/keep-a-todo.http",
          text: before,
          flow,
          title: "Keep a todo",
        },
      ],
    });
    await propose({ ...FLOW, path: "http/flows/keep-a-todo.http" }, null);
    expect(only()).toMatchObject({ before, path: "/p/http/flows/keep-a-todo.http" });
  });

  it("isn't judged when the API can't run", async () => {
    serve(() => ({ state: "failed", status: null, error: "tcp connect error: Connection refused" }));
    const told = await propose(FLOW, null);
    expect(told).toContain("not proven");
    expect(only().state).toBe("help");
    expect(only().proof!.blocked).toBeTruthy();
  });
});

it("shows a bug Claude found, and insists on the check that proves it", async () => {
  const bug = "Reading a todo gives the database key, not its ID.";
  serve(works);
  expect(await propose({ ...FLOW, bug }, "a")).toMatch(/nothing checks this bug.*Add the check that fails/s);
  expect(only().state).toBe("fixing");
  serve((s) =>
    routeOf(s) === "CreateTodo"
      ? works(s, {} as never)
      : { state: "failed", status: 200, checks: [{ name: "id", passed: false, message: "got 11" }] as never },
  );
  expect(await propose({ ...FLOW, bug }, "a")).toMatch(/looks like a bug in the API/);
  expect(only()).toMatchObject({ state: "bug", proof: { apiBug: bug } });
});

it("keeps what waits for review when the app restarts, each project its own", async () => {
  localStorage.clear();
  serve(works);
  let stop = installProposals();
  await propose(FLOW, "a");
  const waiting = only();
  expect(waiting.state).toBe("ready");
  useProject.setState({ project: { root: "/other", name: "o" } as never });
  expect(useProposals.getState().list).toEqual([]);
  stop();
  useProposals.setState({ list: [] });
  openProject({ openapi: TODOS_DOC });
  stop = installProposals();
  expect(only()).toEqual(waiting);
  discard(waiting.id);
  stop();
  useProposals.setState({ list: [waiting] });
  installProposals()();
  expect(useProposals.getState().list).toEqual([]);
});
