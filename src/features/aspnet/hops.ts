/**
 * The services a browser request went through: the route that served it (a BFF), the use case
 * that route calls, the generated API client method that use case calls, and the route of the
 * other project that method reaches (matched by its operation name, `.WithName(…)`, or by the
 * method and path the generated client sends), and on from there.
 */
import type { NetworkHop, NetworkSourceRef } from "@/workbench/contributions";
import { maskComments, routeFor, type CSharpSource, type MinimalApiRoute } from "./minimalApi";
import type { ProjectRef } from "./projects";

/** What hop resolution reads; `routeIndex` answers it from the workspace, tests from fixtures. */
export interface HopLookup {
  routes: readonly MinimalApiRoute[];
  projectOf(path: string): Promise<ProjectRef | null>;
  /** C# files that may declare a class implementing `iface` (`ICreateScopeUseCase`). */
  implementations(iface: string): Promise<CSharpSource[]>;
  /** C# files that may declare the client method `method` (`CreateOrganizationScopeV1Async`). */
  clientMethods(method: string): Promise<CSharpSource[]>;
  /** The loopback ports a project serves on, when known. */
  portsOf?(project: ProjectRef): Promise<readonly number[]>;
}

/** At most this many services in a chain. */
const MAX_HOPS = 4;

const lineAt = (text: string, offset: number) => text.slice(0, offset).split("\n").length - 1;
const escape = (s: string) => s.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");

/** The class implementing `iface` in `text` and the line of its `ExecuteAsync` (or `Handle…`). */
export function findUseCase(text: string, iface: string): { className: string; line: number; symbol: string } | null {
  const masked = maskComments(text);
  // `class X(…primary constructor…) : Base, IFace` or `class X : IFace`.
  const decl = new RegExp(`\\bclass\\s+([A-Za-z_]\\w*)[^{;]*?:[^{;]*\\b${escape(iface)}\\b`).exec(masked);
  if (!decl) return null;
  const className = decl[1]!;
  const body = masked.slice(decl.index);
  const method = /\b(ExecuteAsync|Execute|HandleAsync|Handle|InvokeAsync|Invoke)\s*\(/.exec(body);
  if (!method) return { className, line: lineAt(masked, decl.index), symbol: className };
  return { className, line: lineAt(masked, decl.index + method.index), symbol: `${className}.${method[1]}` };
}

/**
 * Calls of generated API client methods in `text` from `from` on: a call on a field or parameter
 * typed `I…Client` (`[Field] IApiClient apiClient` becomes `_apiClient` too).
 */
export function clientCallsIn(text: string, from = 0): { client: string; method: string; line: number }[] {
  const masked = maskComments(text);
  const vars = new Map<string, string>();
  for (const m of masked.matchAll(/\b(I[A-Z]\w*Client)\s+(_?[A-Za-z]\w*)\b/g)) {
    const name = m[2]!;
    vars.set(name, m[1]!);
    if (!name.startsWith("_")) vars.set(`_${name}`, m[1]!);
  }
  const out: { client: string; method: string; line: number }[] = [];
  if (!vars.size) return out;
  const call = /\b(_?[A-Za-z]\w*)\s*\.\s*([A-Z]\w*Async)\s*\(/g;
  call.lastIndex = from;
  for (let m = call.exec(masked); m; m = call.exec(masked)) {
    const client = vars.get(m[1]!);
    if (client) out.push({ client, method: m[2]!, line: lineAt(masked, m.index + m[0].indexOf(m[2]!)) });
  }
  return out;
}

/** The HTTP method and path a generated (NSwag) client method sends, from its body. */
export function clientOperation(text: string, method: string): { method: string; path: string } | null {
  const decl = new RegExp(`\\bTask\\s*<[^()]*>\\s+${escape(method)}\\s*\\(`, "g");
  for (let m = decl.exec(text); m; m = decl.exec(text)) {
    const rest = text.slice(m.index + m[0].length);
    const next =
      /\b(?:public|private|protected|internal)\s+(?:virtual\s+|async\s+|static\s+|override\s+)*[\w.]*\s*Task\b/.exec(
        rest,
      );
    const body = next ? rest.slice(0, next.index) : rest;
    const path = /\/\/\s*Operation Path:\s*"([^"]*)"/.exec(body)?.[1];
    const verb = /HttpMethod\s*\(\s*"([A-Za-z]+)"\s*\)/.exec(body)?.[1];
    if (path !== undefined && verb) return { method: verb.toUpperCase(), path: `/${path.replace(/^\/+/, "")}` };
  }
  return null;
}

/** `CreateOrganizationScopeV1Async` and an operation name `CreateOrganizationScopeV1` name the same endpoint. */
export function sameOperation(clientMethod: string, operation: string): "exact" | "unversioned" | null {
  const op = (s: string) => s.replace(/Async$/, "").toLowerCase();
  const bare = (s: string) => op(s).replace(/v\d+$/, "");
  if (op(clientMethod) === op(operation)) return "exact";
  if (bare(clientMethod) === bare(operation)) return "unversioned";
  return null;
}

/** A route template's path filled with sample values, to match it with `routeFor`. */
const samplePath = (template: string) => template.replace(/\{[^}]+\}/g, "x");

function portOf(url: string): number | null {
  try {
    const u = new URL(url);
    return u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80;
  } catch {
    return null;
  }
}

interface Step {
  route: MinimalApiRoute;
  project: ProjectRef | null;
  useCase?: NetworkSourceRef;
  calls?: NetworkSourceRef & { method: string };
}

async function stepOf(lookup: HopLookup, route: MinimalApiRoute): Promise<Step> {
  const project = await lookup.projectOf(route.path);
  const step: Step = { route, project };
  if (!route.useCaseType) return step;
  for (const source of await lookup.implementations(route.useCaseType)) {
    const found = findUseCase(source.text, route.useCaseType);
    if (!found) continue;
    step.useCase = { path: source.path, line: found.line, symbol: found.symbol };
    const masked = maskComments(source.text);
    const at = new RegExp(`\\bclass\\s+${escape(found.className)}\\b`).exec(masked)?.index ?? 0;
    const call = clientCallsIn(source.text, at)[0];
    if (call)
      step.calls = { path: source.path, line: call.line, symbol: `${call.client}.${call.method}`, method: call.method };
    break;
  }
  return step;
}

/** The route of another project that the client method `method` reaches. */
async function calledRoute(lookup: HopLookup, method: string, from: Step, seen: Set<MinimalApiRoute>) {
  const others: MinimalApiRoute[] = [];
  for (const route of lookup.routes) {
    if (seen.has(route)) continue;
    // oxlint-disable-next-line no-await-in-loop -- project lookups are cached
    const project = await lookup.projectOf(route.path);
    if (from.project && project && project.csproj === from.project.csproj) continue;
    others.push(route);
  }
  const named = (kind: "exact" | "unversioned") =>
    others.find((r) => r.name !== null && sameOperation(method, r.name) === kind);
  const byName = named("exact") ?? named("unversioned");
  if (byName) return byName;
  for (const source of await lookup.clientMethods(method)) {
    const op = clientOperation(source.text, method);
    if (!op) continue;
    const route = routeFor(others, op.method, samplePath(op.path));
    if (route) return route;
  }
  return null;
}

function labelOf(step: Step, index: number, count: number): string {
  const name = step.project?.name ?? step.route.owner ?? step.route.rel;
  if (
    count > 1 &&
    index === 0 &&
    step.calls &&
    /(?:^|[./\\])(?:web|bff)\b|bff/i.test(step.project?.name ?? step.route.path)
  )
    return "BFF";
  if (index > 0 && /api/i.test(step.project?.name ?? "")) return "API";
  return name;
}

/** The route that served a browser request: the project serving the request's port first, when known. */
export async function servingRoute(lookup: HopLookup, method: string, url: string): Promise<MinimalApiRoute | null> {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return null;
  }
  const port = portOf(url);
  if (port !== null && lookup.portsOf) {
    const mine: MinimalApiRoute[] = [];
    for (const route of lookup.routes) {
      // oxlint-disable-next-line no-await-in-loop -- project and port lookups are cached
      const project = await lookup.projectOf(route.path);
      // oxlint-disable-next-line no-await-in-loop -- cached per project
      if (project && (await lookup.portsOf(project)).includes(port)) mine.push(route);
    }
    const found = mine.length ? routeFor(mine, method, path) : null;
    if (found) return found;
  }
  return routeFor(lookup.routes, method, path);
}

/** The hops of a request to `url`, first the route that served it; empty when no route did. */
export async function resolveHops(lookup: HopLookup, method: string, url: string): Promise<NetworkHop[]> {
  const first = await servingRoute(lookup, method, url);
  if (!first) return [];
  const steps: Step[] = [await stepOf(lookup, first)];
  const seen = new Set([first]);
  while (steps.length < MAX_HOPS) {
    const last = steps[steps.length - 1]!;
    if (!last.calls) break;
    // oxlint-disable-next-line no-await-in-loop -- each hop follows from the one before
    const next = await calledRoute(lookup, last.calls.method, last, seen);
    if (!next) break;
    seen.add(next);
    // oxlint-disable-next-line no-await-in-loop -- each hop follows from the one before
    steps.push(await stepOf(lookup, next));
  }
  return steps.map((step, i) => {
    const r = step.route;
    const hop: NetworkHop = {
      label: labelOf(step, i, steps.length),
      project: step.project?.name ?? null,
      method: r.methods[0] ?? method.toUpperCase(),
      template: r.template,
      route: { path: r.path, line: r.line, symbol: r.name ?? `${r.methods[0] ?? ""} ${r.template}`.trim() },
      authorization: r.authorization,
      responseType: r.responseType,
    };
    if (step.useCase) hop.useCase = step.useCase;
    if (step.calls) hop.calls = { path: step.calls.path, line: step.calls.line, symbol: step.calls.symbol };
    return hop;
  });
}
