/**
 * Start from the browser: the calls the app made while someone used it, as one flow. Values an
 * answer gave and a later call used are passed on; what a page loads by itself is left out.
 */
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import {
  maybeBrowserTraffic,
  toolWindowService,
  type BrowserRequest,
  type EndpointEntry,
} from "@/workbench/contributions";
import { endpointOf } from "./cover";
import { emptyStep, type FlowStep, type PassOn } from "./flowFile";
import { nameOf, paramOf, variableOf } from "./needs";
import { operationOf, suggestedChecks, needsSignIn, type OpenApi } from "./openapi";
import { entries, useApi } from "./project";
import { isSecretColumn } from "./rows";
import { SIGNED_OUT } from "./setup";

export interface RecordedCall {
  method: string;
  url: string;
  status: number | null;
  sent: string | null;
  received: string | null;
}

const parse = (text: string | null): unknown => {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return undefined;
  }
};

/** Every value of an answer with the path to it, IDs first. */
export function valuesOf(body: unknown, at = "", depth = 0): { path: string; value: string }[] {
  if (depth > 3 || typeof body !== "object" || body === null) return [];
  const list = Array.isArray(body)
    ? body.slice(0, 5).map((v, i) => [`[${i}]`, v] as const)
    : Object.entries(body).map(([k, v]) => [`${at ? "." : ""}${k}`, v] as const);
  return list
    .flatMap(([key, v]) =>
      typeof v === "string" || typeof v === "number"
        ? [{ path: at + key, value: String(v) }]
        : valuesOf(v, at + key, depth + 1),
    )
    .toSorted((a, b) => Number(/id$/i.test(b.path)) - Number(/id$/i.test(a.path)));
}

/** A value that can only be the same one by being passed on: an ID, a token, not `1` or `true`. */
const worthPassing = (value: string, path: string) => value.length >= 6 || (/id$/i.test(path) && /^\d+$/.test(value));

/** The recorded calls as steps, and which values became variables. */
export function recordedSteps(
  calls: readonly RecordedCall[],
  endpoints: readonly EndpointEntry[],
  doc: OpenApi | null,
): { steps: FlowStep[]; passed: { name: string; from: string }[] } {
  const known = new Map<string, { name: string; step: number; path: string }>();
  const steps: FlowStep[] = [];
  const passed: { name: string; from: string }[] = [];
  const used = new Set<string>();
  const ids = new Set<string>();
  const names = new Set<string>();
  const take = (value: string, name: string): string | null => {
    const from = known.get(value);
    if (!from) return null;
    if (!used.has(value)) {
      used.add(value);
      let free = name;
      for (let n = 2; names.has(free); n++) free = `${name}${n}`;
      names.add(free);
      from.name = free;
      const pass: PassOn = { from: from.path, name: free };
      steps[from.step]!.passes.push(pass);
      passed.push({ name: free, from: steps[from.step]!.title });
    }
    return `{{${from.name}}}`;
  };
  for (const call of calls) {
    const at = new URL(call.url);
    const entry = endpointOf(endpoints, call.method, at.pathname);
    if (!entry) continue;
    const route = entry.url.split("/").filter(Boolean);
    const path = at.pathname
      .split("/")
      .filter(Boolean)
      .map((part, i) =>
        paramOf(route[i] ?? "") === null ? part : (take(decodeURIComponent(part), variableOf(entry.url, i)) ?? part),
      )
      .join("/");
    const replace = (value: unknown, key: string): unknown => {
      if (Array.isArray(value)) return value.map((v) => replace(v, key));
      if (typeof value === "object" && value !== null)
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, replace(v, k)]));
      if (typeof value === "string") {
        // What someone typed as a password is never written to a file.
        const given = take(value, key);
        if (given) return given;
        return isSecretColumn(key) ? `{{${key}}}` : value;
      }
      return value;
    };
    const search = at.search
      .split("&")
      .map((part) => {
        const [, key, value] = /^([^=]*)=(.*)$/.exec(part) ?? [];
        if (key === undefined || !value) return part;
        const name = key.replace(/^\?/, "").replace(/\W+/g, "_");
        const given = take(new URLSearchParams(`v=${value}`).get("v") ?? value, name);
        return given || isSecretColumn(name) ? `${key}=${given ?? `{{${name}}}`}` : part;
      })
      .join("&");
    const sent = parse(call.sent);
    const body = sent === undefined ? "" : JSON.stringify(replace(sent, "value"), null, 2);
    const { id, title } = nameOf(entry, endpoints);
    let free = id;
    for (let n = 2; ids.has(free); n++) free = `${id}${n}`;
    ids.add(free);
    const received = parse(call.received);
    const op = operationOf(doc, entry.method, entry.url);
    const first = Array.isArray(received) ? {} : received;
    const plain =
      typeof sent === "object" && sent !== null && !Array.isArray(sent) ? (sent as Record<string, unknown>) : {};
    const step = emptyStep({
      id: free,
      title,
      method: call.method,
      url: `{{host}}/${path}${search}`,
      headers: body ? [["Content-Type", "application/json"]] : [],
      body,
      as: doc && op && needsSignIn(doc, op) === false ? SIGNED_OUT : null,
      checks: suggestedChecks(
        call.status,
        Object.fromEntries(Object.entries(plain).filter(([k]) => !isSecretColumn(k))),
        first,
      ),
    });
    steps.push(step);
    for (const v of valuesOf(received))
      if (worthPassing(v.value, v.path) && !known.has(v.value))
        known.set(v.value, { name: "", step: steps.length - 1, path: v.path });
  }
  return { steps, passed };
}

// ---------------------------------------------------------------------------

interface Recording {
  /** Null when not recording. */
  since: number | null;
  stoppedAt: number | null;
  requests: readonly BrowserRequest[];
  /** Requests someone took out or added, by tab and number. */
  picked: Readonly<Record<string, boolean>>;
}
export const useRecording = create<Recording>(() => ({ since: null, stoppedAt: null, requests: [], picked: {} }));

export const requestKey = (r: Pick<BrowserRequest, "tab" | "id">) => `${r.tab}:${r.id}`;
/** Whether a request belongs in the flow: it goes to one of the project's endpoints. */
export const isCall = (r: BrowserRequest): boolean => {
  try {
    return !!endpointOf(entries(), r.method, new URL(r.url).pathname);
  } catch {
    return false;
  }
};
export const isPicked = (s: Pick<Recording, "picked">, r: BrowserRequest) => s.picked[requestKey(r)] ?? isCall(r);

let off: (() => void) | undefined;

export function startRecording(): void {
  const traffic = maybeBrowserTraffic();
  if (!traffic) return;
  off?.();
  const since = Date.now();
  useRecording.setState({ since, stoppedAt: null, requests: [], picked: {} });
  off = traffic.onChange(() => useRecording.setState({ requests: traffic.since(since) }));
  toolWindowService().show("endpoints", false);
}

export function stopRecording(): void {
  off?.();
  off = undefined;
  useRecording.setState({ stoppedAt: Date.now() });
}

export function forgetRecording(): void {
  off?.();
  off = undefined;
  useRecording.setState({ since: null, stoppedAt: null, requests: [], picked: {} });
}

/** The picked calls with what was sent and received. */
export async function recordedFlow(): Promise<ReturnType<typeof recordedSteps>> {
  const traffic = maybeBrowserTraffic();
  const s = useRecording.getState();
  const calls = await Promise.all(
    s.requests
      .filter((r) => isPicked(s, r))
      .map(async (r) => {
        const body = await traffic?.bodies(r);
        return {
          method: r.method,
          url: r.url,
          status: r.status,
          sent: body?.sent ?? null,
          received: body?.received ?? null,
        };
      }),
  );
  return recordedSteps(calls, entries(), useApi.getState().openapi);
}

export const recordedTitle = (steps: readonly FlowStep[]) =>
  steps.findLast((s) => s.method !== "GET")?.title ?? steps.at(-1)?.title ?? tx("Recorded flow");
