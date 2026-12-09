/**
 * What the Network tool window asks once per request and keeps: the code that handled it (the
 * ASP.NET linker's hops), each hop's server log for its trace, its kept bodies, and the
 * workspace files that configure a remote host.
 */
import { create } from "zustand";
import { nextRequestId } from "@/platform/ipc";
import { ipcPath } from "@/platform/paths";
import { relativePath, useProject } from "@/platform/project";
import { streamSearch } from "@/platform/textSearch";
import type { NetworkHandlerLink, NetworkHopLog, NetworkRequestLinker } from "@/workbench/contributions";
import type { NetworkBody, NetworkEntry } from "../model";
import { browserNative } from "../native";
import { CONFIG_FILES, configRole, hostPattern } from "./model";

export interface ConfigHit {
  path: string;
  rel: string;
  role: string;
}

interface Links {
  handlers: Record<string, NetworkHandlerLink | null | undefined>;
  /** Server log lines by trace id (`null`: the app's log carries no trace ids). */
  logs: Record<string, string[] | null | undefined>;
  hopLogs: Record<string, NetworkHopLog[] | undefined>;
  bodies: Record<string, NetworkBody | null | undefined>;
  configs: Record<string, ConfigHit[] | undefined>;
}

export const useNetworkLinks = create<Links>(() => ({ handlers: {}, logs: {}, hopLogs: {}, bodies: {}, configs: {} }));
const asked = new Set<string>();

export const requestKey = (e: Pick<NetworkEntry, "method" | "url">) => `${e.method} ${e.url}`;
export const bodyKey = (view: number, id: number) => `${view}:${id}`;

function once(key: string, run: () => void) {
  if (asked.has(key)) return;
  asked.add(key);
  run();
}

export function askHandler(linker: NetworkRequestLinker, e: NetworkEntry) {
  const key = requestKey(e);
  once(
    `h:${key}`,
    () =>
      void linker
        .handlerFor({ method: e.method, url: e.url, status: e.status, traceId: e.traceId })
        .then((link) => useNetworkLinks.setState((s) => ({ handlers: { ...s.handlers, [key]: link } })))
        .catch(() => useNetworkLinks.setState((s) => ({ handlers: { ...s.handlers, [key]: null } }))),
  );
}

/** Logs change while the app runs: asked again each time the request is selected. */
export function askLogs(linker: NetworkRequestLinker, traceId: string, link: NetworkHandlerLink | null | undefined) {
  void linker
    .serverLogFor(traceId)
    .then((lines) => useNetworkLinks.setState((s) => ({ logs: { ...s.logs, [traceId]: lines } })))
    .catch(() => useNetworkLinks.setState((s) => ({ logs: { ...s.logs, [traceId]: null } })));
  const hops = link?.hops;
  if (!hops?.length || !linker.hopLogsFor) return;
  void linker
    .hopLogsFor(traceId, hops)
    .then((list) => useNetworkLinks.setState((s) => ({ hopLogs: { ...s.hopLogs, [traceId]: list } })))
    .catch(() => {});
}

export function askBody(view: number, entry: NetworkEntry) {
  if (!entry.hasBody && !entry.hasPayload) return;
  const key = bodyKey(view, entry.id);
  // A body arrives after its response: ask again once the entry says it is kept.
  once(
    `b:${key}:${entry.hasBody ? 1 : 0}`,
    () =>
      void browserNative
        .networkBody(view, entry.id)
        .then((body) => useNetworkLinks.setState((s) => ({ bodies: { ...s.bodies, [key]: body } })))
        .catch(() => useNetworkLinks.setState((s) => ({ bodies: { ...s.bodies, [key]: null } }))),
  );
}

/** The kept body of a request, read now (Copy response body, Copy as cURL). */
export async function bodyOf(view: number, entry: NetworkEntry): Promise<NetworkBody | null> {
  const cached = useNetworkLinks.getState().bodies[bodyKey(view, entry.id)];
  if (cached && (cached.response !== null || !entry.hasBody)) return cached;
  if (!entry.hasBody && !entry.hasPayload) return null;
  try {
    return await browserNative.networkBody(view, entry.id);
  } catch {
    return null;
  }
}

/** Workspace configuration files that name `host` (appsettings, tfvars, .env). */
export function askConfigs(host: string) {
  const root = useProject.getState().project?.root;
  if (!root || !host) return;
  once(`c:${root}:${host}`, () => {
    const hits: ConfigHit[] = [];
    void streamSearch(
      nextRequestId(),
      {
        pattern: hostPattern(host),
        isRegex: true,
        caseSensitive: false,
        wholeWord: false,
        include: CONFIG_FILES,
        exclude: [],
        scope: { kind: "project" },
        maxMatches: 200,
        skipLargeFiles: true,
      },
      (f) => {
        const path = ipcPath(f.path);
        if (/\/(?:bin|obj|node_modules)\//.test(path) || hits.some((h) => h.path === path) || hits.length >= 12) return;
        const rel = relativePath(root, path);
        hits.push({ path, rel, role: configRole(rel) });
      },
    )
      .catch(() => {})
      .finally(() => useNetworkLinks.setState((s) => ({ configs: { ...s.configs, [host]: hits } })));
  });
}

/** Forgets what was read about a page's requests (Clear). */
export function forgetBodies(view: number) {
  useNetworkLinks.setState((s) => ({
    bodies: Object.fromEntries(Object.entries(s.bodies).filter(([k]) => !k.startsWith(`${view}:`))),
  }));
  for (const key of [...asked]) if (key.startsWith(`b:${view}:`)) asked.delete(key);
}
