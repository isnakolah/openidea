/** A project with an API for tests: its endpoints and files in the stores, and a server that answers runs. */
import { useProject } from "@/platform/project";
import {
  commands,
  type HttpExchange,
  type HttpRunRequest,
  type HttpRunResult,
  type HttpRunStep,
  type HttpStepResult,
} from "@/platform/ipc";
import type { EndpointEntry } from "@/workbench/contributions";
import { endpointRow } from "../endpointsWindow/model";
import { useEndpoints } from "../endpointsWindow/store";
import { endpointOf } from "./cover";
import { parseFlow, type FlowStep } from "./flowFile";
import type { OpenApi } from "./openapi";
import { useApi, type ApiFile } from "./project";
import { apply, useRuns } from "./runs";

export const ROOT = "/p";

export const endpoint = (method: string, url: string, more: Partial<EndpointEntry> = {}): EndpointEntry => ({
  method,
  url,
  controller: "TodosController",
  methodName: `${method.toLowerCase()}Todo`,
  path: `${ROOT}/src/Todos.cs`,
  rel: "src/Todos.cs",
  line: 4,
  col: 0,
  framework: "ASP.NET Core",
  ...more,
});

export const TODOS = [
  endpoint("GET", "/api/todos", { line: 1, handler: "ListTodos" }),
  endpoint("POST", "/api/todos", { line: 3, handler: "CreateTodo" }),
  endpoint("GET", "/api/todos/{id}", { line: 5, handler: "GetTodo" }),
  endpoint("DELETE", "/api/todos/{id}", { line: 7, handler: "DeleteTodo" }),
];

const json = (schema: unknown) => ({ content: { "application/json": { schema } } });
const todo = { type: "object", properties: { id: { type: "string" }, title: { type: "string" } } };
export const TODOS_DOC = {
  openapi: "3.1.0",
  paths: {
    "/api/todos": {
      get: { responses: { 200: json({ type: "array", items: todo }) } },
      post: {
        requestBody: json({
          type: "object",
          required: ["title"],
          properties: { title: { type: "string", example: "Write it" } },
        }),
        responses: { 201: json(todo), 400: {} },
      },
    },
    "/api/todos/{id}": { get: { responses: { 200: json(todo), 404: {} } }, delete: { responses: { 204: {} } } },
  },
} as unknown as OpenApi;

export const apiFile = (rel: string, text: string): ApiFile => {
  const flow = parseFlow(text);
  return { path: `${ROOT}/${rel}`, rel, text, flow, title: flow.title ?? rel };
};

export function openProject(state: Partial<ReturnType<typeof useApi.getState>> = {}, endpoints = TODOS): void {
  useProject.setState({ project: { root: ROOT, name: "p" } as never });
  useEndpoints.setState({ endpoints: endpoints.map((e, i) => endpointRow(e, i, null)), loaded: true, loading: false });
  useApi.setState({
    root: ROOT,
    dir: `${ROOT}/http`,
    setup: null,
    setupBroken: false,
    flows: [],
    files: [],
    rules: null,
    openapi: TODOS_DOC,
    openapiFrom: null,
    profiles: [],
    address: "http://localhost:5000",
    apis: [],
    loaded: true,
    ...state,
  });
  useRuns.setState({ runs: [], exchanges: {}, flows: {}, sending: {} });
}

export const result = (more: Partial<HttpStepResult> = {}): HttpStepResult => ({
  step: 0,
  state: "passed",
  exchange: null,
  startMs: 0,
  totalMs: 12,
  ttfbMs: 10,
  status: 200,
  statusText: "OK",
  size: 2,
  error: null,
  checks: [],
  scriptError: null,
  uses: [],
  saved: [],
  traceId: null,
  signIn: null,
  resent: false,
  tried: [],
  unnoticed: [],
  ...more,
});

export const exchange = (
  status: number,
  body: unknown,
  request: Partial<HttpExchange["request"]> = {},
  headers: [string, string][] = [],
): HttpExchange =>
  ({
    entry: { id: "x", error: null },
    request: { method: "GET", url: "http://localhost:5000/api/todos", headers: [], body: "", ...request },
    response: {
      status,
      statusText: "",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
    },
  }) as unknown as HttpExchange;

type Answer = Partial<HttpStepResult> & { body?: unknown };

/**
 * Files by path, and an API that answers each step as `answer` says. Returns what was written and
 * sent; `restore` puts the real commands back.
 */
export function fakeBackend(
  answer: (step: FlowStep, request: HttpRunRequest) => Answer = () => ({}),
  { answers = () => true }: { answers?: () => boolean } = {},
) {
  const files: Record<string, string> = {};
  const sent: { request: HttpRunRequest; agent: string | null }[] = [];
  const kept = new Map<string, HttpExchange>();
  const ok = <T>(data: T) => Promise.resolve({ status: "ok" as const, data });
  const no = (kind: string) => Promise.resolve({ status: "error" as const, error: { kind, message: kind } });
  const before = { ...commands };
  let runs = 0;
  const waiting = new Map<string, () => void>();
  const run = async (id: string, request: HttpRunRequest, agent: string | null): Promise<HttpRunResult> => {
    const { steps } = parseFlow(request.text);
    const wanted = request.only;
    const chosen =
      wanted === null || wanted === undefined
        ? steps.map((s, i) => [s, i] as const)
        : [
            ...steps.map((s, i) => [s, i] as const).filter(([s]) => steps[wanted]!.needs.includes(s.id ?? "")),
            [steps[wanted]!, wanted] as const,
          ];
    const info = {
      id,
      title: request.title ?? "",
      file: request.path,
      only: request.only,
      startedMs: 1,
      agent,
      steps: chosen.map(([s, i]): HttpRunStep => ({
        file: request.path,
        request: i,
        line: 0,
        name: s.id,
        title: s.title,
        method: s.method,
        url: s.url.replace("{{host}}", request.address ?? ""),
        profile: request.profile,
        neededBy: wanted !== null && wanted !== undefined && i !== wanted ? (steps[wanted]!.id ?? "") : null,
      })),
    };
    apply({ type: "started", run: info });
    let failed = false;
    const results: HttpStepResult[] = [];
    for (const [step, [s, at]] of chosen.entries()) {
      if (failed) {
        const skipped = result({ step, state: "skipped", status: null, statusText: "" });
        apply({ type: "stepDone", run: id, result: skipped });
        results.push(skipped);
        continue;
      }
      const { hold, holdAt } = request;
      const last = step > 0 && step === chosen.length - 1;
      if (hold && (holdAt === null || holdAt === undefined ? last : at === holdAt))
        // oxlint-disable-next-line no-await-in-loop -- waits like the runner does
        await new Promise<void>((go) => {
          waiting.set(hold, go);
          apply({ type: "held", run: id, hold });
        });
      const { body, ...more } = answer(s, request);
      const status = more.status === undefined ? 200 : more.status;
      const exchangeId = status === null ? null : `${id}-${step}`;
      if (exchangeId)
        kept.set(exchangeId, exchange(status ?? 0, body ?? {}, { method: s.method, url: info.steps[step]!.url }));
      const r = result({ step, exchange: exchangeId, ...more, status });
      failed = r.state === "failed";
      apply({ type: "stepDone", run: id, result: r });
      results.push(r);
    }
    const passed = !failed;
    apply({ type: "finished", run: id, passed, stopped: false, totalMs: 20 });
    return { run: info, results, passed, stopped: false, totalMs: 20 } as HttpRunResult;
  };
  Object.assign(commands, {
    fsDelete: (path: string) => {
      delete files[path];
      return ok(null);
    },
    fsReadText: (path: string) => (path in files ? ok(files[path]!) : no("notFound")),
    fsReadDir: () => ok([]),
    fsCreateDir: () => ok(null),
    fsCreateFileBytes: (path: string, base64: string) => {
      files[path] = new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
      return ok(null);
    },
    docOpen: (path: string) => ok({ id: path, text: files[path] ?? "", version: 1 }),
    docEdit: (path: string, _version: number, edit: { changes: { from: number; to: number; insert: string }[] }) => {
      for (const c of edit.changes) files[path] = files[path]!.slice(0, c.from) + c.insert + files[path]!.slice(c.to);
      return ok(2);
    },
    docSave: () => ok(null),
    docClose: () => ok(null),
    searchStart: (
      _id: unknown,
      query: { pattern: string; include: string[] },
      channel: { onmessage: (e: unknown) => void },
    ) => {
      const names = query.include.map(
        (glob) => new RegExp(`^${glob.replace(/^.*\//, "").replace(/\./g, "\\.").replace(/\*/g, ".*")}$`),
      );
      const text = new RegExp(query.pattern, "m");
      for (const [path, content] of Object.entries(files))
        if (names.some((n) => n.test(path.slice(path.lastIndexOf("/") + 1))) && text.test(content))
          channel.onmessage({ type: "file", file: { path } });
      channel.onmessage({ type: "done", summary: null });
      return ok(null);
    },
    httpHistoryGet: (id: string) => (kept.has(id) ? ok(kept.get(id)!) : no("notFound")),
    httpAnswers: () => ok(answers()),
    httpPortHolder: () => ok(null),
    httpPortRelease: () => ok(null),
    httpTrace: () => ok({ watching: false, entries: [] }),
    httpContinue: (hold: string) => {
      waiting.get(hold)?.();
      return ok(null);
    },
    httpRun: async (_id: unknown, request: HttpRunRequest, agent: string | null) => {
      sent.push({ request, agent });
      return ok(await run(`run${++runs}`, request, agent));
    },
  });
  return { files, sent, restore: () => void Object.assign(commands, before) };
}

/** The route a step of the fake API asks for. */
export const routeOf = (s: FlowStep) => endpointOf(TODOS, s.method, s.url)?.handler ?? "";
