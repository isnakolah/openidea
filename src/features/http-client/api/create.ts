/** Every way a flow starts: described to Claude, from endpoints, a request, the browser, a test, or empty. */
import { tx } from "@/platform/i18n";
import { maybeAgentsService, notifications, type EndpointEntry } from "@/workbench/contributions";
import { brief } from "./brief";
import { endpointContext, projectContext, tellChat, type ApiContext } from "./claude";
import { endpointOf, routeName } from "./cover";
import { writeText } from "./files";
import { insertStep, parseFlow, replaceStep, slug, variablesOf, type Flow, type FlowStep } from "./flowFile";
import { flowText, usesOf } from "./good";
import { bundle, groupOf, stepFor } from "./needs";
import { suggestedChecks } from "./openapi";
import { openFlow } from "./open";
import { entries, flowsDir, loadApi, useApi, type ApiFile } from "./project";
import { setBuilding, useProposals } from "./proposals";
import { forgetRecording, recordedFlow, recordedTitle } from "./recording";
import { jsonOf } from "./results";
import { NotStarted } from "./send";
import { useRuns, type Run } from "./runs";

export const failed = (title: string) => (e: unknown) =>
  e instanceof NotStarted ||
  notifications().notify({ level: "error", title, body: e instanceof Error ? e.message : String(e), key: "api-flow" });

/** A file name no flow has. */
export function freePath(title: string): string {
  const taken = new Set(useApi.getState().flows.map((f) => f.path));
  const base = `${flowsDir()}/${slug(title)}`;
  let path = `${base}.http`;
  for (let n = 2; taken.has(path); n++) path = `${base}-${n}.http`;
  return path;
}

export async function writeNewFlow(title: string, text: string): Promise<string> {
  const path = freePath(title);
  await writeText(path, text);
  await loadApi();
  openFlow(path);
  return path;
}

export const newFlow = () => writeNewFlow(tx("New flow"), `# @flow ${tx("New flow")}\n`);

/** The steps of `text` up to `index`, only those it needs, in order. */
export function neededSteps(text: string, index: number): FlowStep[] {
  const { steps } = parseFlow(text);
  const out: number[] = [];
  const add = (at: number) => {
    const step = steps[at];
    if (!step || out.includes(at)) return;
    for (const id of step.needs) add(steps.findIndex((s) => s.id === id));
    out.push(at);
  };
  add(index);
  return out.map((i) => ({ ...steps[i]!, needs: [] }));
}

/** A sent request, with what went before it, as a flow of its own. */
export async function saveAsFlow(run: Run, step: number): Promise<void> {
  try {
    const { flows, files, openapi } = useApi.getState();
    const { exchanges } = useRuns.getState();
    const steps = run.info.steps.slice(0, step + 1).flatMap((info, i) => {
      const file = [...files, ...flows].find((f) => f.path === (info.file ?? run.info.file));
      const own = file?.flow.steps[info.request];
      const entry = endpointOf(entries(), info.method, info.url);
      const made = own && own.method === info.method ? own : entry && stepFor(entry, entries(), openapi);
      if (!made) return [];
      const id = run.results[i]?.exchange;
      const answer = id ? exchanges[id]?.response : null;
      const sent = jsonOf(made.body);
      const more = answer
        ? suggestedChecks(
            answer.status,
            typeof sent === "object" && sent !== null ? (sent as Record<string, unknown>) : {},
            jsonOf(answer.body),
          )
        : [];
      const checks = [...made.checks, ...more.filter((c) => !made.checks.some((m) => m.subject === c.subject))];
      return [{ ...made, needs: [], checks }];
    });
    const last = steps.at(-1);
    if (!last) return;
    await writeNewFlow(last.title, flowText(last.title, null, steps));
  } catch (e) {
    failed(tx("Cannot create the flow"))(e);
  }
}

/** The endpoints in an order that works: what one needs goes before it. */
export function flowFrom(list: readonly EndpointEntry[], title: string): string {
  const { openapi, flows } = useApi.getState();
  let text = "";
  const order: string[] = [];
  for (const e of list) {
    const made = bundle(
      text,
      e,
      entries(),
      openapi,
      flows.map((f) => f.flow),
    );
    text = made.text;
    order.push(...neededSteps(text, made.index).map((s) => s.id ?? s.title));
  }
  const { steps } = parseFlow(text);
  const rank = (m: string) => (m === "DELETE" ? 1 : 0);
  const unique = [...new Set(order)].map((id) => steps.find((s) => (s.id ?? s.title) === id)!).filter(Boolean);
  // What is deleted can't be read afterwards.
  return flowText(
    title,
    null,
    unique.map((s) => ({ ...s, needs: [] })).toSorted((a, b) => rank(a.method) - rank(b.method)),
  );
}

const HOW =
  "Read the handlers first. When it takes more than one flow, call plan_flows with the list before you write any: the user unticks " +
  "what they don't want. Then call propose_flow once per flow: it checks and proves each one on the running API, and the user reviews it. Name flows after what a person does. Cover the error cases the document lists. " +
  "When one flow can't be proven, go on with the others and say at the end what is left; never change the API to make a flow pass unless the user asked for it.";

const tell = async (
  context: ApiContext,
  text: string,
  building: readonly string[],
  about: readonly EndpointEntry[] = [],
) => {
  setBuilding([...new Set([...useProposals.getState().building, ...building])]);
  const body = [HOW, context.body, brief(about)].filter(Boolean).join("\n\n");
  await tellChat({ ...context, body }, text);
};

export const describeFlow = (text: string) => tell(projectContext(), `Build a flow: ${text}`, [text]);

export function buildGroup(group: string, list: readonly EndpointEntry[]): Promise<void> {
  return tell(
    projectContext(group, list),
    `Build flows that cover the ${group} endpoints without a flow.`,
    [group],
    list,
  );
}

export const buildAll = (groups: readonly string[]) =>
  tell(
    projectContext(),
    "Build flows that cover every endpoint without a flow, one group at a time, the main journeys first.",
    groups,
    entries(),
  );

export const buildFlowFor = (e: EndpointEntry) =>
  maybeAgentsService()
    ? tell(
        endpointContext(e),
        `Build a flow that covers \`${routeName(e)}\`, or add it to the flow where it fits.`,
        [routeName(e)],
        [e],
      )
    : createFlowFrom([e]);

/** From the selected endpoints. Without an agent the IDE orders them itself. */
export async function createFlowFrom(list: readonly EndpointEntry[]): Promise<void> {
  if (!list.length) return;
  if (list.length > 1 && maybeAgentsService()) {
    const routes = list.map(routeName);
    return tell(
      projectContext(undefined, list),
      "Build one flow from these endpoints, in the order a person would use them.",
      [routes[0]!],
      list,
    );
  }
  const { steps } = parseFlow(flowFrom(list, "x"));
  const title = list.length === 1 ? (steps.at(-1)?.title ?? routeName(list[0]!)) : groupOf(list[0]!);
  await writeNewFlow(title, flowText(title, null, steps)).catch(failed(tx("Cannot create the flow")));
}

export async function createFromRecording(): Promise<void> {
  try {
    const { steps } = await recordedFlow();
    if (!steps.length) return;
    const title = recordedTitle(steps);
    await writeNewFlow(title, flowText(title, null, steps));
    forgetRecording();
  } catch (e) {
    failed(tx("Cannot create the flow"))(e);
  }
}

/** "Create Flow from Journey": Claude reads what a test covers. */
export const createFromTest = (path: string, name: string, line: number, body: string) =>
  tell(
    { label: name, path, startLine: line, endLine: line, body },
    `Build a flow that does what the test ${name} does, step for step, against the running API.`,
    [name],
  );

// ---------------------------------------------------------------------------
// Adding to a flow that is there

export interface Fit {
  file: ApiFile;
  /** 0-based step it goes after; -1 for the start. */
  after: number;
}

/** Where `entry` fits: flows that already have the values it needs, before they delete what it uses. */
export function fitsIn(entry: EndpointEntry, flows: readonly ApiFile[] = useApi.getState().flows): Fit[] {
  const step = stepFor(entry, entries(), useApi.getState().openapi);
  const needed = variablesOf({ ...step, headers: [], checks: [] }).filter((v) => v !== "host");
  return flows.flatMap((file) => {
    const { steps } = file.flow;
    const sets = new Map<string, number>();
    steps.forEach((s, i) => s.passes.forEach((p) => sets.has(p.name) || sets.set(p.name, i)));
    if (needed.some((v) => !sets.has(v))) return [];
    const last = needed.length ? needed.at(-1)! : null;
    const related = last
      ? steps.map((s, i) => (variablesOf(s).includes(last) && s.method !== "DELETE" ? i : -1))
      : steps.map((s, i) => {
          const e = endpointOf(entries(), s.method, s.url);
          return e && groupOf(e) === groupOf(entry) ? i : -1;
        });
    const at = Math.max(...related, ...needed.map((v) => sets.get(v)!), -1);
    if (at < 0) return [];
    const gone = last ? steps.findIndex((s) => s.method === "DELETE" && variablesOf(s).includes(last)) : -1;
    return [{ file, after: gone >= 0 && gone <= at ? gone - 1 : at }];
  });
}

/** `text` with a request for `entry` after step `after`, and what it needs when the flow has none. */
export function withEndpoint(text: string, entry: EndpointEntry, after: number): { text: string; at: number } {
  const { openapi } = useApi.getState();
  const { steps } = parseFlow(text);
  const ids = new Set(steps.map((s) => s.id));
  const own = stepFor(entry, entries(), openapi);
  const sets = new Set(steps.slice(0, after + 1).flatMap((s) => s.passes.map((p) => p.name)));
  const missing = variablesOf({ ...own, headers: [], checks: [] }).filter((v) => v !== "host" && !sets.has(v));
  const adding: FlowStep[] = [];
  if (missing.length) {
    const made = bundle(
      "",
      entry,
      entries(),
      openapi,
      useApi.getState().flows.map((f) => f.flow),
    );
    adding.push(...neededSteps(made.text, made.index));
  } else adding.push({ ...own, needs: [] });
  // Without an OpenAPI document nothing says the status: any success will do until someone is stricter.
  const asked = adding.at(-1)!;
  if (!asked.checks.length)
    adding.splice(-1, 1, { ...asked, checks: [{ subject: "status", op: "less", value: "300" }] });
  let out = text;
  let at = after + 1;
  for (const step of adding) {
    let id = step.id ?? "step";
    for (let n = 2; ids.has(id); n++) id = `${step.id ?? "step"}${n}`;
    ids.add(id);
    out = insertStep(out, at, { ...step, id });
    at++;
  }
  return { text: out, at: at - 1 };
}

export async function addToFlow(path: string, list: readonly EndpointEntry[], after?: number): Promise<void> {
  const file = useApi.getState().flows.find((f) => f.path === path);
  if (!file) return;
  try {
    let { text } = file;
    let at = after ?? fitsIn(list[0]!, [file])[0]?.after ?? file.flow.steps.length - 1;
    for (const e of list) ({ text, at } = withEndpoint(text, e, at));
    await writeText(path, text);
    await loadApi();
    openFlow(path, { step: at });
  } catch (e) {
    failed(tx("Cannot change the flow"))(e);
  }
}

// ---------------------------------------------------------------------------
// Editing a flow's text

export const changeFlowStep = (text: string, at: number, change: (s: FlowStep) => FlowStep): string => {
  const step = parseFlow(text).steps[at];
  return step ? replaceStep(text, at, change(step)) : text;
};

/** The flow's title and profile are lines of its head. */
export function changeHead(text: string, head: Partial<Pick<Flow, "title" | "as">>): string {
  const lines = text.split("\n");
  const first = lines.findIndex((l) => /^\s*###/.test(l));
  const end = first < 0 ? lines.length : first;
  let own = lines.slice(0, end);
  for (const [tag, value] of [
    ["flow", head.title],
    ["as", head.as],
  ] as const) {
    if (value === undefined) continue;
    const at = own.findIndex((l) => new RegExp(String.raw`^\s*(?:#|//)\s*@${tag}\b`).test(l));
    if (at >= 0) own = value === null ? own.toSpliced(at, 1) : own.toSpliced(at, 1, `# @${tag} ${value}`);
    else if (value !== null)
      own =
        tag === "flow"
          ? [`# @flow ${value}`, ...own]
          : own.toSpliced(own.findIndex((l) => /@flow\b/.test(l)) + 1, 0, `# @as ${value}`);
  }
  return [...own, ...lines.slice(end)].join("\n");
}

/** Who uses the values step `at` passes on. 0-based steps. */
export const usersOf = (steps: readonly FlowStep[], at: number, name: string): number[] =>
  steps.flatMap((_, i) => (i > at && usesOf(steps, i).some((u) => u.name === name && u.from === at) ? [i] : []));
