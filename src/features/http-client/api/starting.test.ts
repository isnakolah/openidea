/** Starting a flow from what is there, and saving profiles: what ends up in which file. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  provideAgentsService,
  provideBrowserTraffic,
  provideEditorService,
  provideToolWindowService,
  type BrowserRequest,
} from "@/workbench/contributions";
import { registerAction } from "@/platform/actions";
import { addToFlow, buildFlowFor, createFlowFrom, createFromRecording, createFromTest, saveAsFlow } from "./create";
import { parseFlow } from "./flowFile";
import { addRule, justThisOnce, useKeptFlows } from "./learn";
import { newProfile, readForms, saveForms, testSignIn } from "./profiles";
import { loadApi, useApi } from "./project";
import { useProposals } from "./proposals";
import { isPicked, requestKey, startRecording, stopRecording, useRecording } from "./recording";
import { useRuns } from "./runs";
import { draftOf, sendDraft, useDrafts } from "./send";
import { apiFile, endpoint, fakeBackend, openProject, TODOS, TODOS_DOC } from "./testProject";

type Backend = ReturnType<typeof fakeBackend>;
let back: Backend;
let offs: (() => void)[] = [];
const opened: unknown[] = [];
const told: { text: string }[] = [];

beforeEach(() => {
  back = fakeBackend((s) =>
    s.method === "POST" ? { status: 201, body: { id: "a1b2c3", title: "Write it" } } : { body: { id: "a1b2c3" } },
  );
  opened.length = told.length = 0;
  provideEditorService({
    openInput: async (i: unknown) => void opened.push(i),
    openFile: async (path: string) => void opened.push(path),
  } as never);
  provideToolWindowService({ show: () => {} } as never);
  offs = [registerAction({ id: "agents.enqueue", title: "x", run: ({ arg }) => void told.push(arg as never) })];
  openProject();
  useDrafts.setState({ byRoute: {}, confirming: {}, starting: {} });
  useProposals.setState({ list: [], building: [] });
});
afterEach(() => {
  for (const off of offs) off();
  provideBrowserTraffic(undefined);
  provideAgentsService(undefined as never);
  useRecording.setState({ since: null, stoppedAt: null, requests: [], picked: {} });
  back.restore();
});
const flowFiles = () => Object.keys(back.files).filter((f) => f.includes("/flows/"));
const only = () => parseFlow(back.files[flowFiles()[0]!]!);

describe("recording in the browser", () => {
  const request = (id: number, method: string, url: string, status = 200) =>
    ({ tab: 1, id, method, url: `http://localhost:5000${url}`, status }) as unknown as BrowserRequest;
  const seen = [
    request(1, "GET", "/assets/app.js"),
    request(2, "POST", "/api/todos", 201),
    request(3, "GET", "/api/todos/a1b2c3"),
    request(4, "GET", "/api/todos"),
  ];
  let changed = () => {};
  let listening = 0;
  beforeEach(() => {
    provideBrowserTraffic({
      since: () => seen,
      onChange: (f) => {
        changed = f;
        listening++;
        return () => void listening--;
      },
      bodies: async (r) => ({
        sent: r.id === 2 ? '{"title":"Write it"}' : null,
        received: r.id === 4 ? "[]" : '{"id":"a1b2c3","title":"Write it"}',
      }),
    });
  });

  it("keeps the calls to the project's endpoints, and what someone picks by hand", async () => {
    startRecording();
    changed();
    const picked = () => useRecording.getState().requests.filter((r) => isPicked(useRecording.getState(), r));
    expect(picked().map((r) => r.id)).toEqual([2, 3, 4]);
    useRecording.setState({ picked: { [requestKey(seen[3]!)]: false } });
    stopRecording();
    expect(listening).toBe(0);
    await createFromRecording();
    expect(only().steps.map((s) => [s.method, s.url])).toEqual([
      ["POST", "{{host}}/api/todos"],
      ["GET", "{{host}}/api/todos/{{todoId}}"],
    ]);
    expect(only().steps[0]!.passes).toEqual([{ from: "id", name: "todoId" }]);
    expect(opened).toHaveLength(1);
    expect(useRecording.getState().requests).toEqual([]);
  });

  it("writes nothing when no call was picked", async () => {
    startRecording();
    stopRecording();
    await createFromRecording();
    expect(flowFiles()).toEqual([]);
  });

  it("starts again from nothing", () => {
    startRecording();
    changed();
    startRecording();
    expect(useRecording.getState().requests).toEqual([]);
    expect(listening).toBe(1);
  });
});

describe("starting a flow", () => {
  it("from one endpoint, with what it needs before it", async () => {
    await createFlowFrom([TODOS[2]!]);
    expect(only().steps.map((s) => s.method)).toEqual(["POST", "GET"]);
    expect(only().steps.every((s) => s.checks.length)).toBe(true);
  });

  it("from several without an agent, the delete last", async () => {
    await createFlowFrom([TODOS[3]!, TODOS[2]!]);
    expect(only().steps.map((s) => s.method)).toEqual(["POST", "GET", "DELETE"]);
  });

  it("from several with one: Claude orders them, in the chat", async () => {
    provideAgentsService({} as never);
    await createFlowFrom([TODOS[1]!, TODOS[2]!]);
    expect(flowFiles()).toEqual([]);
    expect(told[0]!.text).toContain("Build one flow from these endpoints");
    expect(useProposals.getState().building).toEqual(["POST /api/todos"]);
    await buildFlowFor(TODOS[3]!);
    expect(told[1]!.text).toContain("DELETE /api/todos/{id}");
  });

  it("never takes the name of a flow that is there", async () => {
    await createFlowFrom([TODOS[1]!]);
    const [path] = flowFiles();
    useApi.setState({ flows: [apiFile(path!.slice(3), back.files[path!]!)] });
    await createFlowFrom([TODOS[1]!]);
    expect(flowFiles()).toHaveLength(2);
  });

  it("from a request that was sent, with checks on what it answered", async () => {
    draftOf(TODOS[2]!);
    await sendDraft("GET /api/todos/{id}");
    const run = useRuns.getState().runs.at(-1)!;
    await saveAsFlow(run, run.info.steps.length - 1);
    expect(only().steps.map((s) => s.method)).toEqual(["POST", "GET"]);
    expect(only().steps.at(-1)!.checks[0]).toMatchObject({ subject: "status", value: "200" });
  });

  it("adds an endpoint to a flow that is there, where it fits", async () => {
    const flow = apiFile(
      "http/flows/keep.http",
      '# @flow Keep\n\n### Create\n# @name create\nPOST {{host}}/api/todos\n\n> {%\nclient.global.set("todoId", response.body.id);\n%}\n\n### Delete\nDELETE {{host}}/api/todos/{{todoId}}\n',
    );
    back.files[flow.path] = flow.text;
    openProject({ flows: [flow] });
    await addToFlow(flow.path, [TODOS[2]!]);
    expect(parseFlow(back.files[flow.path]!).steps.map((s) => s.method)).toEqual(["POST", "GET", "DELETE"]);
  });
});

describe("a correction that becomes a rule", () => {
  it("is kept with the other rules, once the flow it came from is", async () => {
    back.files["/p/http/rules.md"] = "# Rules\n- Names say what a person does\n";
    await addRule("After every edit, check that updatedAt is later", "/p/http/flows/a.http", "text");
    expect(back.files["/p/http/rules.md"]).toBe(
      "# Rules\n- Names say what a person does\n- After every edit, check that updatedAt is later\n",
    );
    expect(useKeptFlows.getState().text["/p/http/flows/a.http"]).toBe("text");
    justThisOnce("/p/http/flows/b.http", "other");
    expect(back.files["/p/http/rules.md"]).not.toContain("other");
  });
});

describe("sign-in profiles on disk", () => {
  const LOGIN = endpoint("POST", "/api/auth/login", { methodName: "login" });
  const json = (schema: unknown) => ({ content: { "application/json": { schema } } });
  const text = { type: "string" };
  const doc = {
    ...TODOS_DOC,
    paths: {
      "/api/auth/login": {
        post: {
          requestBody: json({
            type: "object",
            required: ["email", "password"],
            properties: { email: text, password: text },
          }),
          responses: { 200: json({ type: "object", properties: { accessToken: text } }) },
        },
      },
    },
  } as never;
  const all = () => Object.entries(back.files);

  it("puts the password in one ignored file only, and reads it back", async () => {
    openProject({ openapi: doc }, [...TODOS, LOGIN]);
    back.files["/p/.gitignore"] = "bin/\n";
    const form = { ...newProfile("Member"), fields: { email: "ann@example.com", password: "correct horse" } };
    await saveForms([form]);
    expect(back.files["/p/.gitignore"]).toBe("bin/\nhttp-client.private.env.json\n");
    expect(all().flatMap(([f, t]) => (t.includes("correct horse") ? [f] : []))).toEqual([
      "/p/http/http-client.private.env.json",
    ]);
    const names = all().map(([f]) => f);
    expect(names.indexOf("/p/.gitignore")).toBeLessThan(names.indexOf("/p/http/http-client.private.env.json"));
    expect(JSON.parse(back.files["/p/http/http-client.env.json"]!)).toEqual({
      dev: { host: "http://localhost:5000", memberEmail: "ann@example.com" },
    });
    await loadApi();
    useApi.setState({
      setup: JSON.parse(back.files["/p/http/api.json"]!),
      files: [apiFile("http/auth.http", back.files["/p/http/auth.http"]!)],
    });
    expect((await readForms())[0]).toMatchObject({
      was: "Member",
      signIn: "POST /api/auth/login",
      token: "accessToken",
      sendAs: "Authorization: Bearer",
      fields: form.fields,
    });
  });

  it("stops at a broken variables file instead of writing over it", async () => {
    openProject({ openapi: doc }, [...TODOS, LOGIN]);
    back.files["/p/http/http-client.private.env.json"] = "{ broken";
    await expect(saveForms([newProfile("Member")])).rejects.toThrow("isn't valid JSON");
    expect(back.files["/p/http/http-client.private.env.json"]).toBe("{ broken");
  });

  it("signs in as the profile asked for", async () => {
    const asked: unknown[][] = [];
    const { commands } = await import("@/platform/ipc");
    const state = { name: "Member", signedIn: true };
    Object.assign(commands, {
      httpSignIn: async (...a: unknown[]) => (asked.push(a), { status: "ok", data: null }),
      httpProfiles: async () => ({ status: "ok", data: [state] }),
    });
    useApi.setState({ setup: { profiles: { Member: {} } } as never });
    expect(await testSignIn("Member")).toEqual(state);
    expect(asked[0]!.slice(1)).toEqual(["/p/http/auth.http", null, "http://localhost:5000", "Member", false]);
  });
});

it("builds a flow from a test: Claude gets the test and where it is", async () => {
  await createFromTest("/p/tests/Keep.cs", "Keeps_a_todo", 12, "[Fact] public Task Keeps_a_todo()");
  expect(told[0]).toMatchObject({ text: expect.stringContaining("does what the test Keeps_a_todo does") });
  expect(JSON.stringify(told[0])).toContain("[Fact] public Task Keeps_a_todo()");
  expect(useProposals.getState().building).toEqual(["Keeps_a_todo"]);
});
