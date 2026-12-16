/** The API testing tools as the IDE answers them (`McpUiRequest::Api`, `ide_host::mcp::api`). */
import { executeAction } from "@/platform/actions";
import { relativePath } from "@/platform/project";
import { type HttpRunResult, type HttpStepResult, type McpRunAgent } from "@/platform/ipc";
import { formatSql, groupQueries, logError, readableLog } from "@/platform/serverLog";
import { useWebRunConfigs } from "@/workbench/contributions";
import { refreshEndpoints, useEndpoints } from "../endpointsWindow/store";
import { noteCaught } from "./agentRequests";
import { describeEndpoint } from "./brief";
import { masked, maskedHeaders, maskedLine } from "./claude";
import { endpointOf, pathOf, routeName } from "./cover";
import { emptyStep, parseFlow, replaceStep, type FlowStep } from "./flowFile";
import { bundle, define, groupOf, paramOf, variableOf } from "./needs";
import { currentCoverage, entries, loadApi, useApi, type ApiFile } from "./project";
import { DEFAULT_RULES } from "./good";
import { planFlows } from "./plans";
import { propose, useProposals, type ProposeArgs } from "./proposals";
import { lastResult, loadExchange, startRun, stepName, troubleOf, useRuns } from "./runs";
import { otherExample, planTest, runTest, saveTest, writable, writeTestPrompt } from "./saveTest";
import { runFlow, startApi } from "./send";
import { resolveFrom } from "./setup";
import { traceOf } from "./trace";
import { settleSlips } from "./upkeep";

type Args = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" ? v : "");
const pretty = (v: unknown) => JSON.stringify(v, null, 2);
const MAX_BODY = 20_000;

async function ready(): Promise<void> {
  if (!useEndpoints.getState().loaded) await refreshEndpoints();
  if (!useApi.getState().loaded) await loadApi();
}

// ---------------------------------------------------------------------------

function listEndpoints(args: Args): string {
  const { flows, profiles, rules, address, setup } = useApi.getState();
  const words = text(args.query).toLowerCase().split(/\s+/).filter(Boolean);
  const covered = currentCoverage().byRoute;
  const all = entries();
  const list = all.filter(
    (e) =>
      (!args.uncovered || !covered.has(routeName(e))) &&
      words.every((w) =>
        `${routeName(e)} ${e.handler ?? ""} ${e.methodName} ${e.controller}`.toLowerCase().includes(w),
      ),
  );
  const results = useRuns.getState().flows;
  // A long list with every field would fill the conversation: names first, details when asked for.
  const brief = list.length > 25;
  return pretty({
    address,
    total: all.length,
    withoutFlow: all.filter((e) => !covered.has(routeName(e))).length,
    endpoints: brief
      ? list.map((e) => `${routeName(e)}${covered.has(routeName(e)) ? "" : " (no flow)"}`)
      : list.map(describeEndpoint),
    ...(brief ? { note: "Pass `query` (a group or path) for fields, error codes and what each needs first." } : {}),
    profiles: profiles.map((p) => ({ name: p.name, signedIn: p.signedIn, default: p.name === setup?.defaultProfile })),
    flows: flows.map((f) => ({
      path: f.rel,
      title: f.title,
      steps: f.flow.steps.map((s) => s.title),
      last: lastResult(results, f)
        ? lastResult(results, f)!.passed
          ? "passed"
          : `failed at step ${lastResult(results, f)!.failedAt}`
        : "not run",
    })),
    rules: rules ?? DEFAULT_RULES,
  });
}

// ---------------------------------------------------------------------------

interface Wanted {
  method: string;
  /** With its query. */
  path: string;
  body?: string;
  headers?: [string, string][];
  profile?: string | null;
  values?: Record<string, string>;
}

/** The request as a file to send: the endpoint's own when the project has it, with what was given. */
export function requestFor(w: Wanted): {
  text: string;
  index: number;
  path: string;
  missing: string[];
  needs: string[];
} {
  const { dir, files, flows, openapi } = useApi.getState();
  const endpoints = entries();
  const method = w.method.toUpperCase();
  const [bare, query] = w.path.replace(/^https?:\/\/[^/]+/, "").split(/\?(.*)/s);
  const route = bare!.startsWith("/") ? bare! : `/${bare}`;
  const entry = endpointOf(endpoints, method, route);
  const given = (s: FlowStep): FlowStep => ({
    ...s,
    body: w.body ?? s.body,
    headers: [
      ...s.headers.filter(([k]) => !w.headers?.some(([n]) => n.toLowerCase() === k.toLowerCase())),
      ...(w.headers ?? []),
    ],
    // The agent looks at the answer itself.
    checks: [],
    passes: [],
    script: "",
  });
  if (!entry) {
    const step = given(
      emptyStep({
        id: "request",
        title: `${method} ${route}`,
        method,
        url: `{{host}}${route}${query ? `?${query}` : ""}`,
      }),
    );
    if (step.body && !step.headers.some(([k]) => /^content-type$/i.test(k)))
      step.headers.push(["Content-Type", "application/json"]);
    return {
      text: replaceStep("### x\nGET /\n", 0, step),
      index: 0,
      path: `${dir}/request.http`,
      missing: [],
      needs: [],
    };
  }
  const path = `${dir}/${groupOf(entry).toLowerCase()}.http`;
  const made = bundle(
    files.find((f) => f.path === path)?.text ?? "",
    entry,
    endpoints,
    openapi,
    flows.map((f) => f.flow),
  );
  let source = made.text;
  const step = given(parseFlow(source).steps[made.index]!);
  const pattern = entry.url.split("/");
  const asked = route.split("/");
  const filled: string[] = [];
  const parts = pattern.map((part, i) => {
    const name = paramOf(part);
    if (!name) return part;
    const value = w.values?.[name] ?? (paramOf(asked[i] ?? "") === null ? asked[i] : undefined);
    if (value !== undefined && value !== "") {
      filled.push(variableOf(entry.url, pattern.slice(0, i + 1).filter(Boolean).length - 1));
      return value;
    }
    return null;
  });
  const own = (pathOf(step.url) ?? "").split("/");
  step.url = `{{host}}${parts.map((p, i) => p ?? own[i] ?? "").join("/")}${query ? `?${query}` : (/\?.*$/.exec(step.url)?.[0] ?? "")}`;
  // What only a value given here needed is not made first.
  if (parts.every((p) => p !== null)) step.needs = [];
  source = replaceStep(source, made.index, step);
  for (const [name, value] of Object.entries(w.values ?? {}))
    if (made.asks.some((a) => a.name === name)) source = define(source, name, value);
  // Deleting the first record of a list is nobody's choice.
  const unchosen = entry.method === "DELETE" ? made.taken.filter((t) => t.listed) : [];
  return {
    text: source,
    index: made.index,
    path,
    missing: [...made.asks, ...unchosen]
      .map((a) => a.name)
      .filter((n) => !(n in (w.values ?? {})) && !filled.includes(n)),
    needs: step.needs,
  };
}

async function withApiRunning(run: () => Promise<HttpRunResult>): Promise<HttpRunResult> {
  const first = await run();
  if (!first.results.some((r) => troubleOf(r) === "notRunning")) return first;
  await startApi();
  return run();
}

const bodyOf = async (r: HttpStepResult) => {
  const x = r.exchange ? await loadExchange(r.exchange) : null;
  const body = x?.response?.body;
  if (body === undefined || body === null) return null;
  const safe = masked(body);
  return safe.length > MAX_BODY ? `${safe.slice(0, MAX_BODY)}… (${safe.length} characters)` : safe;
};

const failedChecks = (r: HttpStepResult) =>
  r.checks.filter((c) => !c.passed).map((c) => (c.message ? `${c.name}: ${c.message}` : c.name));

export async function send(w: Wanted, agent: string | null) {
  const made = requestFor(w);
  if (made.missing.length)
    throw new Error(
      `${made.missing.join(", ")} can't be told from the project. Pass ${made.missing.length > 1 ? "them" : "it"} in \`values\`, or ask the user.`,
    );
  const { address } = useApi.getState();
  const title = parseFlow(made.text).steps[made.index]!.title;
  const result = await withApiRunning(() =>
    startRun(
      `agent:${agent ?? ""}`,
      { path: made.path, text: made.text, only: made.index, address, profile: w.profile ?? null, title },
      agent,
    ),
  );
  const last = result.results.at(-1);
  const step = result.run.steps.at(-1);
  if (!last || !step) throw new Error("Nothing was sent.");
  if (agent) settleSlips(agent, step.method, step.url);
  const earlier = result.results.slice(0, -1);
  return {
    id: last.exchange,
    request: `${step.method} ${step.url}`,
    as: last.signIn?.profile ?? (w.profile === "none" ? "signed out" : undefined),
    status: last.status,
    statusText: last.statusText,
    ms: last.totalMs === null ? null : Math.round(last.totalMs),
    ...(last.error ? { error: last.error } : {}),
    ...(earlier.length
      ? {
          sentFirst: earlier.map(
            (r, i) => `${result.run.steps[i]!.name ?? result.run.steps[i]!.url}: ${r.status ?? r.error ?? "not sent"}`,
          ),
        }
      : {}),
    body: await bodyOf(last),
  };
}

async function requestDetails(args: Args): Promise<string> {
  const id = text(args.request);
  const { runs } = useRuns.getState();
  const run = id
    ? runs.find((r) => r.results.some((x) => x?.exchange === id))
    : runs.find((r) => r.results.some((x) => x?.exchange));
  const at = run
    ? id
      ? run.results.findIndex((x) => x?.exchange === id)
      : run.results.findLastIndex((x) => !!x?.exchange)
    : -1;
  if (!run || at < 0)
    throw new Error(
      id
        ? `No request ${id} was sent since the project opened.`
        : "No request was sent yet: use send_request or run_flow.",
    );
  const result = run.results[at]!;
  const info = run.info.steps[at]!;
  const exchange = await loadExchange(result.exchange!);
  const trace = await traceOf(result.traceId);
  const entry = endpointOf(entries(), info.method, info.url);
  const error = trace?.lines ? logError(trace.lines) : null;
  return pretty({
    id: result.exchange,
    request: {
      line: `${exchange?.request.method ?? info.method} ${masked(exchange?.request.url ?? info.url)}`,
      as: info.profile ?? undefined,
      headers: maskedHeaders(exchange?.request.headers ?? []),
      body: exchange?.request.body ? masked(exchange.request.body) : undefined,
    },
    response: exchange?.response
      ? {
          status: exchange.response.status,
          ms: Math.round(result.totalMs ?? 0),
          headers: maskedHeaders(exchange.response.headers),
          body: await bodyOf(result),
        }
      : { error: result.error },
    checks: result.checks.map((c) => ({
      check: c.name,
      passed: c.passed,
      ...(c.message ? { message: c.message } : {}),
    })),
    valuesUsed: Object.fromEntries(result.uses.map((u) => [u.name, u.secret ? "(hidden)" : u.value])),
    sql: trace?.lines
      ? groupQueries(trace.queries).map((g) => ({ times: g.times, ms: g.ms, sql: formatSql(g.query.sql) }))
      : "The server's log doesn't show its queries by request.",
    ...(error ? { serverError: { message: maskedLine(error.message), frames: error.frames } } : {}),
    serverLog: trace?.lines
      ? readableLog(trace.lines)
          .slice(-40)
          .map((l) => `${l.time} ${maskedLine(l.text)}`)
      : "Not available: the API was started outside the IDE, or its log has no trace ids.",
    handler: entry ? `${entry.handler ?? entry.methodName} (${entry.rel}:${entry.line + 1})` : "unknown",
  });
}

function fileAt(rel: string): ApiFile {
  const { root, flows, files } = useApi.getState();
  const path = resolveFrom(root ?? "", rel);
  const own = [...flows, ...files].find((f) => f.path === path || f.rel === rel);
  if (own) return own;
  const p = useProposals.getState().list.find((x) => x.path === path || x.rel === rel);
  if (p) return { path: p.path, rel: p.rel, text: p.text, flow: parseFlow(p.text), title: p.title };
  throw new Error(`No flow at ${rel}. Flows: ${flows.map((f) => f.rel).join(", ") || "none yet"}.`);
}

async function runAFlow(args: Args, agent: string | null): Promise<string> {
  const file = fileAt(text(args.path));
  const from = typeof args.from === "number" && args.from > 1 ? args.from - 1 : undefined;
  const result = await withApiRunning(() => runFlow(file.path, { from, text: file.text, title: file.title, agent }));
  return pretty({
    flow: file.title,
    passed: result.passed,
    ms: Math.round(result.totalMs ?? 0),
    steps: await Promise.all(
      result.run.steps.map(async (s, i) => {
        const r = result.results[i];
        return {
          step: stepName(s),
          state: r?.state ?? "skipped",
          status: r?.status ?? null,
          ms: r?.totalMs === null || r?.totalMs === undefined ? null : Math.round(r.totalMs),
          id: r?.exchange ?? undefined,
          ...(r && r.state === "failed"
            ? { failed: [...failedChecks(r), ...(r.error ? [r.error] : [])], body: await bodyOf(r) }
            : {}),
        };
      }),
    ),
  });
}

async function saveAsTest(args: Args): Promise<string> {
  const file = fileAt(text(args.path));
  const plan = await planTest(file);
  if (!plan) {
    const example = await otherExample();
    const { root } = useApi.getState();
    return (
      `The IDE writes xUnit, NUnit and MSTest tests by itself; this project's tests are yours to write. ` +
      `${writeTestPrompt(file.rel, example && root ? relativePath(root, example) : null)}\n\n${masked(file.text)}`
    );
  }
  const own = !(await writable(plan));
  const run = await (own ? runTest(plan) : saveTest(plan));
  if (own)
    return (
      `${plan.rel} was edited by hand, so it was only run: it ` +
      `${run.compiles && run.passed ? "compiles and passes" : `${run.compiles ? "fails" : "doesn't run yet"}: ${run.message ?? "see the Run tool window"}`}. ` +
      `Change it yourself if the flow's change matters to it.`
    );
  const notes = plan.notes.length ? `\n${plan.notes.map((n) => `- ${n}`).join("\n")}` : "";
  if (run.compiles && run.passed)
    return `Saved as ${plan.rel}, in the style of ${plan.example}. It compiles and passes.${notes}`;
  return (
    `Saved as ${plan.rel}, in the style of ${plan.example}, but it ${run.compiles ? "fails" : "doesn't run yet"}: ${run.message ?? "see the Run tool window"}.${notes}\n` +
    `Fix what the message says, then call save_flow_as_test again: it builds and runs the test each time. Keep its requests and checks the same as the flow's.`
  );
}

// ---------------------------------------------------------------------------
// curl and others, sent from here instead

const HTTPIE = new Set(["http", "https", "httpie", "xh", "xhs"]);

/** What a typed HTTP client's words ask for; null when they can't be read. */
export function readClient(words: readonly string[]): Wanted | null {
  const [program = "", ...args] = words;
  let method = "";
  let url = "";
  const headers: [string, string][] = [];
  const data: string[] = [];
  const fields: Record<string, unknown> = {};
  const query: string[] = [];
  const header = (h: string) => {
    const at = h.indexOf(":");
    if (at > 0) headers.push([h.slice(0, at).trim(), h.slice(at + 1).trim()]);
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (HTTPIE.has(program)) {
      if (a.startsWith("-")) {
        if (/^(?:-a|--auth|-o|--output|--timeout|--verify|--session|-A)$/.test(a)) i++;
        continue;
      }
      if (!url && /^[A-Z]+$/.test(a)) method = a;
      else if (!url) url = a;
      else if (/^[\w.-]+==/.test(a)) query.push(a.replace("==", "="));
      else if (/^[\w.-]+:=/.test(a)) {
        const at = a.indexOf(":=");
        try {
          fields[a.slice(0, at)] = JSON.parse(a.slice(at + 2));
        } catch {
          return null;
        }
      } else if (/^[\w.-]+=/.test(a)) fields[a.slice(0, a.indexOf("="))] = a.slice(a.indexOf("=") + 1);
      else if (/^[\w-]+:/.test(a)) header(a);
      else return null;
      continue;
    }
    const [flag, joined] =
      a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, null];
    const value = () => joined ?? args[++i] ?? "";
    if (/^(?:-X|--request|--method)$/.test(flag)) method = value();
    else if (/^-X\w+/.test(a)) method = a.slice(2);
    else if (/^(?:-H|--header)$/.test(flag)) header(value());
    else if (/^(?:-d|--data|--data-raw|--data-binary|--data-ascii|--json|--body-data|--post-data)$/.test(flag)) {
      const v = value();
      // A file's content isn't in the command.
      if (v.startsWith("@")) return null;
      data.push(v);
    } else if (/^(?:-F|--form|-T|--upload-file|-K|--config|--post-file|--body-file)$/.test(flag)) return null;
    else if (
      /^(?:-o|-w|-u|-A|-b|-c|-e|-m|-x|--output|--write-out|--user|--user-agent|--cookie|--cookie-jar|--max-time|--connect-timeout|--retry|--cacert|--output-document|-O|--resolve)$/.test(
        flag,
      )
    ) {
      if (!(program === "curl" && flag === "-O")) value();
    } else if (/^(?:-I|--head)$/.test(flag)) method = "HEAD";
    else if (a === "--url") url = value();
    else if (a.startsWith("-")) continue;
    else url = a;
  }
  if (!url) return null;
  if (url.startsWith(":")) url = `localhost${url}`;
  if (query.length) url += `${url.includes("?") ? "&" : "?"}${query.join("&")}`;
  const body = data.length ? data.join("&") : Object.keys(fields).length ? JSON.stringify(fields) : undefined;
  return {
    method: (method || (body !== undefined ? "POST" : "GET")).toUpperCase(),
    path: url,
    ...(body === undefined ? {} : { body }),
    ...(headers.length ? { headers } : {}),
  };
}

/** Whether `url` is the project's own API: its address, or a run configuration's. */
export function isProjectAddress(url: string): boolean {
  const origin = (u: string) => {
    try {
      const { port, protocol } = new URL(/^\w+:\/\//.test(u) ? u : `http://${u}`);
      return port || (protocol === "https:" ? "443" : "80");
    } catch {
      return null;
    }
  };
  const own = [useApi.getState().address, ...useWebRunConfigs.getState().configs.map((c) => c.url)].flatMap((u) =>
    u ? [origin(u)] : [],
  );
  const asked = origin(url);
  return asked !== null && own.includes(asked);
}

async function insteadOfCommand(args: Args, agent: string | null): Promise<string> {
  const requests = (args.requests as string[][] | undefined) ?? [];
  const read = requests.map(readClient);
  const urls = requests.map(
    (words, i) => read[i]?.path ?? words.find((w) => /localhost|127\.0\.0\.1|\[::1\]|^:\d/.test(w)) ?? "",
  );
  if (!urls.some(isProjectAddress)) return JSON.stringify({ sent: false });
  if (agent)
    noteCaught({
      taskId: agent,
      command: requests.map((r) => maskedLine(r.join(" "))).join(" && "),
      kind: "notRun",
      seen: 0,
      at: Date.now(),
    });
  const only = read[0];
  if (args.alone && only) {
    const path = only.path.replace(/^(?:https?:\/\/)?[^/]+/, "") || "/";
    // `Authorization` was typed or pasted: the profile signs in, unless someone named another.
    const answer = await send({ ...only, path }, agent);
    return JSON.stringify({
      sent: true,
      ...answer,
      note: "Not run as a command: sent from the Endpoints window, where the user follows it. Use send_request next time.",
    });
  }
  const names = read.flatMap((r) => (r ? [`${r.method} ${r.path.replace(/^(?:https?:\/\/)?[^/]+/, "") || "/"}`] : []));
  return JSON.stringify({
    refused:
      `Not run: requests to this project's API are sent with send_request, so the user can follow them in "Claude's requests". ` +
      `Send ${[...new Set(names)].join(", ") || "them"} with it, one at a time, and read each answer before the next.`,
  });
}

// ---------------------------------------------------------------------------

export interface ToolCall {
  tool: string;
  args: Args;
  agent: McpRunAgent | null;
  onResult: (value: string) => void;
}

export async function runTool(a: ToolCall): Promise<string> {
  await ready();
  const agent = a.agent?.taskId ?? null;
  const args = a.args ?? {};
  switch (a.tool) {
    case "list_endpoints":
      return listEndpoints(args);
    case "get_request_details":
      return requestDetails(args);
    case "send_request": {
      const headers = Object.entries((args.headers as Record<string, string> | undefined) ?? {});
      const body =
        args.body === undefined ? undefined : typeof args.body === "string" ? args.body : JSON.stringify(args.body);
      void executeAction("http.followAgent", { agent });
      return pretty(
        await send(
          {
            method: text(args.method) || "GET",
            path: text(args.path),
            ...(body === undefined ? {} : { body }),
            ...(headers.length ? { headers } : {}),
            profile: text(args.profile) || null,
            values: args.values as Record<string, string> | undefined,
          },
          agent,
        ),
      );
    }
    case "run_flow":
      void executeAction("http.followAgent", { agent });
      return runAFlow(args, agent);
    case "plan_flows":
      void executeAction("http.reviewFlows", { quiet: true });
      return planFlows(args.flows, agent);
    case "propose_flow":
      return propose(args as unknown as ProposeArgs, agent);
    case "save_flow_as_test":
      return saveAsTest(args);
    case "instead_of_command":
      void executeAction("http.followAgent", { agent });
      return insteadOfCommand(args, agent);
    default:
      throw new Error(`Unknown tool ${a.tool}`);
  }
}
