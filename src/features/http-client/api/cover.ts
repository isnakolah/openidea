/** Which flow covers which endpoint, and which flows use a route that is gone. Pure. */
import type { EndpointEntry } from "@/workbench/contributions";
import type { Flow, FlowStep } from "./flowFile";
import { templateKey } from "./openapi";

export type Route = Pick<EndpointEntry, "method" | "url">;

/** `POST /api/v1/todos/{id}`: an endpoint's name in `withoutFlow` and between tools. */
export const routeName = (e: Route) => `${e.method} ${e.url.replace(/\{(\w+):[^}]*\}/g, "{$1}")}`;

/** The path a step's URL asks for, without its host and query; null for another server's address. */
export function pathOf(url: string): string | null {
  const m = /^(?:\{\{\s*[\w.-]+\s*\}\}|https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?)?(\/[^?#]*)?/.exec(
    url.trim(),
  );
  if (!m || (!m[0] && url)) return null;
  return m[1] ?? "/";
}

/** The endpoint a request goes to: the same template, else the one whose `{…}` take its values. */
export function endpointOf<E extends Route>(endpoints: readonly E[], method: string, url: string): E | null {
  const path = pathOf(url);
  if (path === null) return null;
  const key = templateKey(path);
  const own = endpoints.filter((e) => e.method === method || e.method === "*");
  const exact = own.find((e) => templateKey(e.url) === key);
  if (exact) return exact;
  const parts = key.split("/");
  // `/todos/mine` before `/todos/{id}`: the route with the most fixed parts wins.
  let best: E | null = null;
  let fixed = -1;
  for (const e of own) {
    const route = templateKey(e.url).split("/");
    if (route.length !== parts.length || !route.every((r, i) => r === "{}" || r === parts[i])) continue;
    const same = route.filter((r) => r !== "{}").length;
    if (same > fixed) [best, fixed] = [e, same];
  }
  return best;
}

export interface GoneStep {
  step: number;
  /** The one endpoint it was surely renamed to; null when several, or none, could be. */
  now: Route | null;
}

const FILLERS = new Set(["a", "an", "the", "of", "by", "to", "for", "and", "one"]);
const wordsOf = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z\d]+/)
    .filter((w) => w && !FILLERS.has(w))
    .map((w) => w.replace(/s$/, ""));

/** Whether a step's name says what the endpoint's handler does: "Archive a todo", `TodoArchiveCommand`. */
const sameDeed = (title: string, handler: string | undefined): boolean => {
  const deed = wordsOf(title);
  const own = new Set(wordsOf(handler ?? ""));
  return deed.length > 1 && deed.every((w) => own.has(w));
};

/** Steps whose route no endpoint has any more. */
export function goneSteps(flow: Flow, endpoints: readonly (Route & { methodName?: string })[]): GoneStep[] {
  if (!endpoints.length) return [];
  const used = new Set(
    flow.steps.flatMap((s) => {
      const e = endpointOf(endpoints, s.method, s.url);
      return e ? [routeName(e)] : [];
    }),
  );
  return flow.steps.flatMap((s, step) => {
    const path = pathOf(s.url);
    if (path === null || endpointOf(endpoints, s.method, s.url)) return [];
    const parts = templateKey(path).split("/");
    const close = endpoints.filter((e) => {
      if (e.method !== s.method || used.has(routeName(e))) return false;
      const route = templateKey(e.url).split("/");
      return route.length === parts.length && route.filter((r, i) => r !== parts[i]).length === 1;
    });
    const named = close.length > 1 ? close.filter((e) => sameDeed(s.title, e.methodName)) : close;
    return [{ step, now: named.length === 1 ? named[0]! : null }];
  });
}

/** `url` on the route `to`, keeping its host, query and values. */
export function moveUrl(url: string, to: string): string {
  const path = pathOf(url) ?? "/";
  const at = url.indexOf(path);
  const values = path.split("/").filter((p) => /\{\{.*\}\}/.test(p));
  const next = to
    .split("/")
    .map((part) => (/^\{.*\}$/.test(part) ? (values.shift() ?? `{{${part.slice(1, -1).replace(/:.*$/, "")}}}`) : part))
    .join("/");
  return url.slice(0, at) + next + url.slice(at + path.length);
}

export interface Covered {
  /** Files of the flows that use an endpoint, by `routeName`. */
  byRoute: ReadonlyMap<string, readonly string[]>;
}

export function coverage(flows: readonly { path: string; flow: Flow }[], endpoints: readonly Route[]): Covered {
  const byRoute = new Map<string, string[]>();
  for (const { path, flow } of flows)
    for (const s of flow.steps) {
      const e = endpointOf(endpoints, s.method, s.url);
      if (!e) continue;
      const name = routeName(e);
      const list = byRoute.get(name) ?? [];
      if (!list.includes(path)) byRoute.set(name, [...list, path]);
    }
  return { byRoute };
}

/** The steps that set each value a step uses: `todoId` → step 0. */
export function setBy(steps: readonly FlowStep[], upTo = steps.length): Map<string, number> {
  const out = new Map<string, number>();
  steps.slice(0, upTo).forEach((s, i) => {
    for (const p of s.passes) out.set(p.name, i);
    for (const m of s.script.matchAll(/client\.global\.set\(\s*["']([^"']+)["']/g)) out.set(m[1]!, i);
  });
  return out;
}
