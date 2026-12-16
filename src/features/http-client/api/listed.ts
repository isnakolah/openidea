/**
 * Endpoints the IDE can't read from code: listed in `http/api.json` (by Claude or by hand), or
 * the ones an OpenAPI document describes.
 */
import { onIdeEvent } from "@/platform/ipc";
import { ipcPath } from "@/platform/paths";
import { relativePath } from "@/platform/project";
import { endpointsChanged, registerEndpointProvider, type EndpointEntry } from "@/workbench/contributions";
import { readText } from "./files";
import { readOpenApi, type OpenApi } from "./openapi";
import { readSetup, resolveFrom, SETUP_FILE, type ApiSetup } from "./setup";
import { useApi } from "./project";

const ROUTE = /^\s*(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|\*)\s+(\/\S*)\s*$/i;

/** What one listed route is: its method and path, and the file and line of its handler. */
export function listedEntry(
  item: string | { route: string; handler?: string },
  root: string,
  setupPath: string,
  setupLine: number,
): EndpointEntry | null {
  const route = typeof item === "string" ? item : item.route;
  const m = ROUTE.exec(route ?? "");
  if (!m) return null;
  const handler = typeof item === "string" ? undefined : item.handler;
  const at = handler && /^(.*?)(?::(\d+))?$/.exec(handler);
  const path = at ? resolveFrom(root, at[1]!) : setupPath;
  return {
    method: m[1]!.toUpperCase(),
    // `:id` and `<id>` are other frameworks' `{id}`.
    url: m[2]!.replace(/:([A-Za-z_]\w*)/g, "{$1}").replace(/<(?:\w+:)?(\w+)>/g, "{$1}"),
    framework: "Listed",
    handler: at ? at[1]!.slice(at[1]!.lastIndexOf("/") + 1) : undefined,
    controller: "",
    methodName: "",
    path,
    rel: relativePath(root, path),
    line: at ? Math.max(0, Number(at[2] ?? 1) - 1) : setupLine,
    col: 0,
  };
}

const METHODS = ["get", "post", "put", "patch", "delete", "head", "options"];

/** What the document puts before every path: Swagger 2's `basePath`, the path of the first server. */
function basePath(doc: OpenApi): string {
  const server = Array.isArray(doc.servers) ? (doc.servers[0] as { url?: unknown } | undefined)?.url : undefined;
  const base =
    typeof doc.basePath === "string"
      ? doc.basePath
      : typeof server === "string"
        ? server.replace(/^https?:\/\/[^/]+/, "")
        : "";
  return base.replace(/\/+$/, "");
}

/** The document's own operations, grouped by its tags. */
export function documentedEntries(doc: OpenApi, root: string, path: string, text: string): EndpointEntry[] {
  const base = basePath(doc);
  return Object.entries(doc.paths).flatMap(([url, item]) =>
    METHODS.flatMap((method) => {
      const op = (item as Record<string, unknown>)[method] as { tags?: unknown[]; operationId?: unknown } | undefined;
      if (!op) return [];
      const at = text.indexOf(JSON.stringify(url));
      return [
        {
          method: method.toUpperCase(),
          url: `${base}${url}`.replace(/^\/\//, "/"),
          framework: "OpenAPI",
          handler: typeof op.operationId === "string" ? op.operationId : undefined,
          controller: typeof op.tags?.[0] === "string" ? op.tags[0] : "",
          methodName: typeof op.operationId === "string" ? op.operationId : "",
          path,
          rel: relativePath(root, path),
          line: at < 0 ? 0 : text.slice(0, at).split("\n").length - 1,
          col: 0,
        },
      ];
    }),
  );
}

export async function listedEndpoints(
  root: string,
  setup: ApiSetup | null,
  dir: string,
  setupText: string,
): Promise<EndpointEntry[]> {
  if (!setup?.endpoints) return [];
  if (setup.endpoints === "openapi") {
    if (!setup.openapi || setup.openapi.startsWith("/")) return [];
    const path = resolveFrom(dir, setup.openapi);
    const text = await readText(path);
    const doc = text ? await readOpenApi(text) : null;
    return doc ? documentedEntries(doc, root, path, text!) : [];
  }
  const lines = setupText.split("\n");
  return setup.endpoints.flatMap((item) => {
    const route = typeof item === "string" ? item : item.route;
    const line = lines.findIndex((l) => l.includes(JSON.stringify(route).slice(1, -1)));
    const entry = listedEntry(item, root, `${dir}/${SETUP_FILE}`, Math.max(0, line));
    return entry ? [entry] : [];
  });
}

export function registerListedEndpoints(): () => void {
  const off = registerEndpointProvider({
    id: "api.listed",
    endpoints: async (root) => {
      const dir = useApi.getState().dir || `${root}/http`;
      const text = await readText(`${dir}/${SETUP_FILE}`);
      return text ? listedEndpoints(root, readSetup(text), dir, text) : [];
    },
  });
  const offFiles = onIdeEvent("fsChanged", (e) => {
    const changed = [...e.created, ...e.modified, ...e.removed].map((p) => ipcPath(String(p)));
    const { setup, dir } = useApi.getState();
    const doc = setup?.endpoints === "openapi" && setup.openapi ? resolveFrom(dir, setup.openapi) : null;
    if (changed.some((p) => p.endsWith(`/${SETUP_FILE}`) || p === doc)) endpointsChanged();
  });
  return () => {
    off();
    offFiles();
  };
}
