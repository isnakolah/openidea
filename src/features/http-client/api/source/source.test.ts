import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { history } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { contributedAt, CONTRIBUTED_HOVER, type ContributedHover } from "@/editor/api";
import { gotoContributedStop } from "@/editor/navigation";
import { defaultTextEditorWrapperFor, provideEditorService, useTextEditorWrappers } from "@/workbench/contributions";
import { useHttpClient } from "../../store";
import { activateApi } from "../activate";
import { stepRuns } from "../flowRun";
import { addCheck, setMethod, setUrl } from "../httpEdit";
import { parseHttp } from "../httpFile";
import { editHttp, httpDoc, redoHttp, revealStep, undoHttp } from "../httpDoc";
import { checkResults, runHttp, stepIsStale } from "../httpRun";
import { environmentItems } from "../environmentMenu";
import { openFlow, useAskedView, useFlowStep } from "../open";
import { newRun, useRuns } from "../runs";
import { endpoint, fakeBackend, openProject, result } from "../testProject";
import { fitPath, httpCompletion } from "./complete";
import { environmentValues } from "./environment";
import { runButtons } from "./gutter";
import { fileHost } from "./host";
import { fileSourceExtension, isRequestFile } from ".";
import { lineEnds } from "./lineEnds";

const PATH = "/p/http/flows/orders.http";
const ORDERS = [
  endpoint("GET", "/api/orders"),
  endpoint("POST", "/api/orders"),
  endpoint("GET", "/api/orders/{id}"),
  endpoint("DELETE", "/api/orders/{id}"),
  endpoint("GET", "/api/orders/{id}/items/{itemId}"),
];
const TEXT = `# @flow Keep an order
@region = north

### Create an order
# @name create
POST {{host}}/api/orders
Content-Type: application/json

{"ticket": "CRT-733"}

> {%
client.test("status", () => client.assert(response.status === 201));
client.global.set("orderId", response.body.id);
%}

### Read it back
# @needs create
GET {{host}}/api/orders/{{orderId}}

> {%
client.test("ticket", () => client.assert(response.body.ticket === "CRT-733"));
%}
`;

let back: ReturnType<typeof fakeBackend>;
let views: EditorView[] = [];

function open(text = TEXT, path = PATH): EditorView {
  const parent = document.body.appendChild(document.createElement("div"));
  const view = new EditorView({ parent, doc: text, extensions: [history(), fileSourceExtension(path)] });
  views.push(view);
  return view;
}

const complete = (marked: string, explicit = false) => {
  const pos = marked.indexOf("|");
  const state = EditorState.create({
    doc: marked.replace("|", ""),
    extensions: EditorState.languageData.of(() => []),
  });
  return httpCompletion(fileHost(PATH))(new CompletionContext(state, pos, explicit)) as Promise<CompletionResult | null>;
};
const labels = (r: CompletionResult | null) => r?.options.map((o) => o.label) ?? [];

beforeEach(() => {
  back = fakeBackend((s) =>
    s.method === "POST"
      ? {
          status: 201,
          statusText: "Created",
          body: { id: "a1", ticket: "CRT-733" },
          checks: [{ name: "status", passed: true, message: null }],
          saved: [{ name: "orderId", value: "a1", secret: false, from: null }],
        }
      : {
          state: "failed",
          body: { ticket: "CRT-734" },
          uses: [{ name: "orderId", value: "a1", secret: false, from: 0 }],
          checks: [{ name: "ticket", passed: false, message: "assertion failed" }],
        },
  );
  openProject({ address: "http://localhost:8080", openapi: null }, ORDERS);
  useFlowStep.setState({ byPath: {} });
  useHttpClient.setState({ environments: { [PATH]: [] }, environmentSources: { [PATH]: [] }, envByFile: {} });
});
afterEach(() => {
  for (const v of views) v.destroy();
  views = [];
  document.body.replaceChildren();
  back.restore();
});

describe("the text beside the form", () => {
  it("is read as it is typed, and an edit from the form is one step of undo", () => {
    const view = open();
    expect(httpDoc(PATH)!.file.steps.map((s) => s.title)).toEqual(["Create an order", "Read it back"]);
    editHttp(PATH, setMethod(httpDoc(PATH)!.file, 1, "PUT"));
    editHttp(PATH, setUrl(httpDoc(PATH)!.file, 1, "{{host}}/api/orders"));
    expect(view.state.doc.toString()).toBe(TEXT.replace("GET {{host}}/api/orders/{{orderId}}", "PUT {{host}}/api/orders"));
    expect(undoHttp(PATH)).toBe(true);
    expect(httpDoc(PATH)!.file.steps[1]).toMatchObject({ method: "PUT", url: "{{host}}/api/orders/{{orderId}}" });
    undoHttp(PATH);
    expect(httpDoc(PATH)!.text).toBe(TEXT);
    redoHttp(PATH);
    expect(httpDoc(PATH)!.file.steps[1]!.method).toBe("PUT");
  });

  it("refuses edits it can't write, and forgets the text once no editor shows it", async () => {
    const view = open();
    expect(editHttp(PATH, null)).toBe(false);
    expect(editHttp(PATH, [])).toBe(true);
    expect(editHttp(PATH, [{ from: 0, to: 99_999, insert: "" }])).toBe(false);
    const second = open();
    view.destroy();
    await Promise.resolve();
    expect(httpDoc(PATH)).not.toBeNull();
    second.destroy();
    await Promise.resolve();
    expect(httpDoc(PATH)).toBeNull();
  });

  it("puts the caret on a step, and Next Method goes from request to request", () => {
    const view = open();
    revealStep(PATH, 1);
    const line = () => view.state.doc.lineAt(view.state.selection.main.head).text;
    expect(line()).toBe("GET {{host}}/api/orders/{{orderId}}");
    expect(gotoContributedStop(view, -1)).toBe(true);
    expect(line()).toBe("POST {{host}}/api/orders");
    gotoContributedStop(view, -1);
    expect(line()).toBe("POST {{host}}/api/orders");
    gotoContributedStop(view, 1);
    expect(line()).toBe("GET {{host}}/api/orders/{{orderId}}");
    expect(gotoContributedStop(new EditorView({ doc: "plain" }), 1)).toBe(false);
  });
});

describe("runs", () => {
  it("sends the text as it is shown, and puts what came back at the ends of its lines", async () => {
    const view = open();
    view.dispatch({ changes: { from: 0, insert: "# not saved\n" } });
    await runHttp(PATH);
    await vi.waitFor(() => expect(view.dom.querySelectorAll("[data-http-result]")).toHaveLength(5));
    expect(back.sent[0]!.request).toMatchObject({ path: PATH, text: `# not saved\n${TEXT}`, only: null, envDir: null });
    const ends = [...view.dom.querySelectorAll<HTMLElement>("[data-http-result]")];
    expect(ends.map((e) => [e.textContent, e.dataset.tone])).toEqual([
      ["201 Created, 12 ms", "good"],
      ["passed", "good"],
      ['= "a1"', "plain"],
      ["200 OK, 12 ms", "good"],
      ['was "CRT-734", expected "CRT-733"', "bad"],
    ]);
    expect(ends[4]!.closest(".cm-line")!.textContent).toContain('client.test("ticket"');
    ends[3]!.click();
    expect(useFlowStep.getState().byPath[PATH]).toBe(1);
  });

  it("marks what an edit made old, and undo makes it fresh again", async () => {
    const view = open();
    await runHttp(PATH);
    const { runs, exchanges } = useRuns.getState();
    const now = () => {
      const { file } = httpDoc(PATH)!;
      return lineEnds(file, stepRuns(runs, PATH, file.steps), exchanges).map((e) => [e.step, e.stale]);
    };
    const fresh = [
      [0, false],
      [0, false],
      [0, false],
      [1, false],
      [1, false],
    ];
    expect(now()).toEqual(fresh);
    editHttp(PATH, setUrl(httpDoc(PATH)!.file, 1, "{{host}}/api/orders"));
    expect(now().slice(2)).toEqual([
      [0, false],
      [1, true],
      [1, true],
    ]);
    undoHttp(PATH);
    expect(now()).toEqual(fresh);
    // A step put in between takes nobody's answer.
    view.dispatch({
      changes: { from: TEXT.indexOf("### Read it back"), insert: "### New\nGET {{host}}/api/orders\n\n" },
    });
    expect(now()).toEqual([...fresh.slice(0, 3), [2, false], [2, false]]);
  });

  it("says nothing about a check that was added or changed since", async () => {
    open();
    await runHttp(PATH);
    const [run] = useRuns.getState().runs;
    editHttp(PATH, addCheck(httpDoc(PATH)!.file, 0, { subject: "id", op: "isSet", value: "" }));
    const { file, text } = httpDoc(PATH)!;
    expect(stepIsStale(run!, file.steps[0]!, text)).toBe(false);
    expect(checkResults(file.steps[0]!, run!.results[0]!)).toEqual([
      { name: "status", passed: true, message: null },
      null,
    ]);
    const changed = parseHttp(TEXT.replace("=== 201", "=== 200"));
    const ends = lineEnds(changed, stepRuns([run!], PATH, changed.steps), {});
    expect(ends.filter((e) => e.step === 0).map((e) => e.text)).toEqual(["201 Created, 12 ms", '= "a1"']);
  });

  it("says in words why a request was not sent, and hides what is secret", () => {
    const file = parseHttp(TEXT.replace('"orderId", response.body.id', '"token", response.body.token'));
    const at = (over: Parameters<typeof result>[0]) => {
      const run = newRun({ id: "r", title: "", file: PATH, only: null, startedMs: 1, agent: "Claude", steps: [] });
      return lineEnds(file, [{ run, step: 0, live: false, result: result(over) }, null], {})[0]!;
    };
    const none = { status: null, statusText: null, state: "failed" as const };
    expect(at({ ...none, error: "Unresolved variable(s): region (os error 2)" })).toMatchObject({
      text: "not sent",
      tone: "bad",
      more: "region has no value, so it wasn't sent.",
    });
    expect(at({ ...none, error: "io: broken pipe (os error 32)" }).more).toBe("It wasn't sent.");
    const run = newRun({ id: "r", title: "", file: PATH, only: null, startedMs: 1, agent: "Claude", steps: [] });
    const saved = [{ name: "token", value: "s3cret", secret: true, from: null }];
    const texts = lineEnds(file, [{ run, step: 0, live: false, result: result({ saved }) }, null], {}).map((e) => e.text);
    expect(texts.join()).not.toContain("s3cret");
    expect(texts).toHaveLength(2);
  });

  it("runs one request, or the whole flow, from the gutter", () => {
    expect(runButtons(parseHttp(TEXT), true).map((b) => [b.line, b.request, b.name])).toEqual([
      [0, null, "Keep an order"],
      [5, 0, "Create an order"],
      [17, 1, "Read it back"],
    ]);
    const withRun = parseHttp("run ./auth.http\n\n### A\nGET https://orders.example.test/a\n");
    expect(runButtons(withRun, true).map((b) => [b.line, b.request])).toEqual([
      [0, 0],
      [3, 1],
    ]);
  });
});

describe("completion", () => {
  it("offers whole requests for a method, with the path values named as the flow names them", async () => {
    const r = await complete(`${TEXT}\n### Clean up\nDELETE|`);
    const whole = r!.options.find((o) => o.label.startsWith("DELETE {{"))!;
    expect(whole).toMatchObject({ label: "DELETE {{host}}/api/orders/{{orderId}}", typeText: "Delete an order" });
    expect(labels(r)).toContain("DELETE");
    expect(labels(await complete("### A\n|"))).toEqual([]);
    expect(labels(await complete("### A\n|", true))).toContain("POST {{host}}/api/orders");
  });

  it("completes the path of an address, keeping what it already says", async () => {
    expect(labels(await complete("GET {{host}}/api/or|"))).toEqual([
      "/api/orders",
      "/api/orders/{{orderId}}",
      "/api/orders/{{orderId}}/items/{{itemId}}",
    ]);
    expect(labels(await complete("GET {{host}}/api/orders/{{mine}}/i|"))).toEqual([
      "/api/orders/{{mine}}/items/{{itemId}}",
    ]);
    expect(fitPath("/api/users/", "/api/orders/{id}")).toBeNull();
    expect(labels(await complete("POST {{host}}/a\n\nGET /api|"))).toEqual([]);
  });

  it("offers the variables a request can read, with their last values", async () => {
    open();
    await runHttp(PATH);
    const at = `${TEXT}\n### Clean up\nDELETE {{host}}/api/orders/{{|`;
    const r = await complete(at);
    expect(r!.options.slice(0, 3)).toMatchObject([
      { label: "orderId", detail: "a1", typeText: "Create an order" },
      { label: "region", detail: "north" },
      { label: "host", detail: "http://localhost:8080" },
    ]);
    expect(labels(r)).toContain("$uuid");
    // Above the step that passes it on, it is nothing yet.
    expect(labels(await complete(TEXT.replace("/api/orders\n", "/api/orders/{{|\n")))).not.toContain("orderId");
  });

  it("closes the braces once, wherever they are", async () => {
    for (const [text, want] of [
      ["GET {{host}}/{{re|", "GET {{host}}/{{region}}"],
      ["GET {{host}}/{{re|}}", "GET {{host}}/{{region}}"],
      ["GET {{host}}/{{re|gi}}/x", "GET {{host}}/{{region}}/x"],
    ] as const) {
      const r = (await complete(`@region = north\n\n${text}`))!;
      const o = r.options.find((x) => x.label === "region")!;
      const head = "@region = north\n\n".length;
      const view = new EditorView({ doc: `@region = north\n\n${text.replace("|", "")}` });
      (o.apply as (...a: unknown[]) => void)(view, o, r.from, head + text.indexOf("|"));
      expect(view.state.sliceDoc(head)).toBe(want);
      expect(view.state.sliceDoc(0, view.state.selection.main.head).endsWith("{{region}}")).toBe(true);
    }
  });

  it("knows headers, their values in this file, tags, needs, and the fields of the last answer", async () => {
    expect(labels(await complete("GET {{host}}/a\nAcc|"))).toContain("Accept");
    const own = "### A\nGET {{host}}/a\nX-Region: north\n\n### B\nGET {{host}}/b\nX-Region: |";
    expect(labels(await complete(own))).toEqual(["north"]);
    expect(labels(await complete("### A\n# @|\nGET {{host}}/a"))).toEqual(["name", "needs", "as", "flow"]);
    expect(labels(await complete(TEXT.replace("# @needs create", "# @needs |")))).toEqual(["create"]);
    open();
    await runHttp(PATH);
    const script = TEXT.replace("response.body.id", "response.body.|");
    expect((await complete(script))!.options).toMatchObject([
      { label: "id", detail: '"a1"' },
      { label: "ticket", detail: '"CRT-733"' },
    ]);
    expect(labels(await complete('GET {{host}}/a\nContent-Type: application/json\n\n{"a|'))).toEqual([]);
  });
});

describe("hover and environment", () => {
  it("says what a variable was last and what gives it", async () => {
    const view = open();
    await runHttp(PATH);
    const at = TEXT.lastIndexOf("orderId");
    const hover = contributedAt<ContributedHover>(view.state, CONTRIBUTED_HOVER, at)!;
    expect(hover(view.state, at)!.markdown).toBe("` a1 `\n\nfrom Create an order");
    expect(hover(view.state, 0)).toBeNull();
  });

  it("reads the environment as a request does, and hides what is private", () => {
    const values = environmentValues(
      JSON.stringify({ $shared: { version: 1, region: "south" }, dev: { region: "north" } }),
      JSON.stringify({ dev: { password: "p", user: "noor@example.test" } }),
      "dev",
    );
    expect(values).toEqual({
      password: { value: "p", secret: true },
      user: { value: "noor@example.test", secret: true },
      region: { value: "north", secret: false },
      version: { value: "1", secret: false },
    });
    expect(environmentValues("{ broken", null, "dev")).toEqual({});
  });

  it("lists the environments with the chosen one checked", () => {
    const sources = [
      { dir: "/p/http", label: "http/http-client.env.json", environments: ["dev", "test"], error: null },
      { dir: "/p", label: "http-client.env.json", environments: ["prod"], error: null },
    ];
    useHttpClient.setState({ environmentSources: { [PATH]: sources }, envByFile: { [PATH]: "test" } });
    const rows = environmentItems(PATH).flatMap((i) => ("label" in i && i.label ? [[i.label, "checked" in i && !!i.checked]] : []));
    expect(rows).toEqual([
      ["Environment", false],
      ["No Environment", false],
      ["dev", false],
      ["test", true],
      ["Environment file", false],
      ["http/http-client.env.json", true],
      ["http-client.env.json", false],
      ["Reload Environments", false],
      ["Add Environment to Public File", false],
      ["Add Environment to Private File", false],
    ]);
  });
});

describe("which files it opens", () => {
  it("is every .http and .rest file", () => {
    const off = activateApi();
    const { wrappers } = useTextEditorWrappers.getState();
    const of = (path: string) => defaultTextEditorWrapperFor(wrappers, path)?.id;
    expect(["/p/a.http", "/p/A.HTTP", "/p/a.rest"].map(of)).toEqual(Array(3).fill("http.requests"));
    expect(["/p/a.https", "/p/http", "/p/a.http.md"].map(isRequestFile)).toEqual([false, false, false]);
    off();
  });

  it("opens a flow in its file's tab, on the asked step and view", () => {
    const openFile = vi.fn(async () => {});
    provideEditorService({ openFile } as never);
    openFlow(PATH, { step: 1, view: "source" });
    expect(openFile).toHaveBeenCalledWith(PATH, { focus: true, preview: undefined });
    expect(useFlowStep.getState().byPath[PATH]).toBe(1);
    expect(useAskedView.getState().byPath[PATH]).toBe("source");
  });
});

it("keeps up with typing in 5,000 lines", async () => {
  const one = TEXT.slice(TEXT.indexOf("###"));
  const text = `# @flow Long\n\n${one.repeat(Math.ceil(5000 / one.split("\n").length))}`;
  const view = open(text);
  await runHttp(PATH);
  await vi.waitFor(() => expect(view.dom.querySelector("[data-http-result]")).not.toBeNull());
  const times = Array.from({ length: 15 }, () => {
    const from = performance.now();
    view.dispatch({ changes: { from: 0, insert: "#" }, userEvent: "input.type" });
    return performance.now() - from;
  }).sort((a, b) => a - b);
  console.info(`a key in ${view.state.doc.lines} lines: ${times[7]!.toFixed(1)} ms`);
  expect(times[7]).toBeLessThan(60);
  await vi.waitFor(() => expect(httpDoc(PATH)!.file.text).toBe(view.state.doc.toString()));
});
