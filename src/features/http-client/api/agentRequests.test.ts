import { afterEach, beforeEach, expect, it } from "vitest";
import { byRun, followAgain, pick, saveAgentFlow, sentBy, shownAgent, summary, useFollowing } from "./agentRequests";
import { parseFlow } from "./flowFile";
import { startRun, useRuns, wentWell } from "./runs";
import { fakeBackend, openProject, result, routeOf } from "./testProject";

let back: ReturnType<typeof fakeBackend>;
beforeEach(() => {
  back = fakeBackend((s) =>
    routeOf(s) === "CreateTodo"
      ? { status: 201, body: { id: "7f9c2e0a-1", title: "Write it" } }
      : s.url.endsWith("missing")
        ? { status: 404, state: "failed" }
        : { body: { id: "7f9c2e0a-1" } },
  );
  openProject();
});
afterEach(() => back.restore());

const send = (agent: string | null, method: string, path: string, only = 0, text = "") =>
  startRun(
    "k",
    { text: `${text}### ${method} ${path}\n${method} {{host}}${path}\n`, only, address: "http://localhost:5000" },
    agent,
  );

it("lists one agent's requests in the order they went, not yours and not what only went before", async () => {
  await send(null, "GET", "/api/todos");
  await send("a", "GET", "/api/todos");
  await send("b", "GET", "/api/todos/1");
  const needed = `### Make\n# @name make\nPOST {{host}}/api/todos\n\n`;
  await startRun(
    "k",
    { text: `${needed}### Read\n# @needs make\nGET {{host}}/api/todos/2\n`, only: 1, address: "http://localhost:5000" },
    "a",
  );
  const { runs } = useRuns.getState();
  expect(sentBy(runs, "a").map((s) => s.run.info.steps[s.step]!.url)).toEqual([
    "http://localhost:5000/api/todos",
    "http://localhost:5000/api/todos/2",
  ]);
  expect(sentBy(runs, null)).toHaveLength(3);
  expect(shownAgent(runs, null)).toBe("a");
  expect(shownAgent(runs, "b")).toBe("b");
});

it("keeps the steps of one run together", async () => {
  await send("a", "GET", "/api/todos");
  const flow = "### One\nGET {{host}}/api/todos\n\n### Two\nGET {{host}}/api/todos/2\n";
  for (let i = 0; i < 2; i++)
    // oxlint-disable-next-line no-await-in-loop -- one after the other, as an agent does
    await startRun("k", { text: flow, address: "http://localhost:5000" }, "a");
  expect(byRun(sentBy(useRuns.getState().runs, "a")).map((g) => g.length)).toEqual([1, 2, 2]);
});

it("leaves out steps that were never reached, so the one that failed is the last", async () => {
  const flow = ["a1", "missing", "a2"].map((id) => `### ${id}\nGET {{host}}/api/todos/${id}\n`).join("\n");
  await startRun("k", { text: flow, address: "http://localhost:5000" }, "a");
  const list = sentBy(useRuns.getState().runs, "a");
  expect(list.map((s) => s.run.results[s.step]!.state)).toEqual(["passed", "failed"]);
  expect(summary(list)).toBe("2 sent, 1 failed");
});

it("calls a refusal a check asked for a success", () => {
  const check = { name: "Status is 404", passed: true, message: null, expected: null, actual: null } as never;
  expect(wentWell(result({ status: 404, checks: [check] }))).toBe(true);
  expect(wentWell(result({ status: 404 }))).toBe(false);
  expect(wentWell(result({ status: 200 }))).toBe(true);
  expect(wentWell(result({ status: 200, state: "failed", checks: [check] }))).toBe(false);
  expect(wentWell(result({ status: null, state: "failed" }))).toBe(false);
});

it("sums them up", async () => {
  await send("a", "GET", "/api/todos");
  expect(summary(sentBy(useRuns.getState().runs, "a"))).toBe("1 sent, all pass");
  await send("a", "GET", "/api/todos/missing");
  expect(summary(sentBy(useRuns.getState().runs, "a"))).toBe("2 sent, 1 failed");
});

it("stays on the request you picked until you follow again", () => {
  pick("r:0");
  expect(useFollowing.getState()).toMatchObject({ on: false, picked: "r:0" });
  followAgain();
  expect(useFollowing.getState()).toMatchObject({ on: true, picked: null });
});

it("saves them as a flow that passes the new ID on", async () => {
  await send("a", "POST", "/api/todos");
  await send("a", "GET", "/api/todos/7f9c2e0a-1");
  await saveAgentFlow(sentBy(useRuns.getState().runs, "a"));
  const flow = parseFlow(Object.values(back.files)[0]!);
  expect(flow.steps.map((s) => s.url)).toEqual(["{{host}}/api/todos", "{{host}}/api/todos/{{todoId}}"]);
  expect(flow.steps[0]!.passes).toEqual([{ name: "todoId", from: "id" }]);
});
