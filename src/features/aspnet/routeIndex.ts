/**
 * The project's ASP.NET Core minimal-API routes, scanned once and read again after C# files
 * change, and the browser's Network linker built on them: which handler served a request, and
 * that request's lines in the run console (matched by its W3C trace id).
 */
import { tx } from "@/platform/i18n";
import { call, commands, isTauri, nextRequestId, onIdeEvent } from "@/platform/ipc";
import { ipcPath } from "@/platform/paths";
import { relativePath, useProject } from "@/platform/project";
import { streamSearch } from "@/platform/textSearch";
import {
  registerNetworkRequestLinker,
  runOutput,
  type NetworkHandlerLink,
  type NetworkRequestInfo,
  type NetworkRequestLinker,
} from "@/workbench/contributions";
import {
  handlerLine,
  libraryFor,
  minimalApiRoutes,
  routeFor,
  type CSharpSource,
  type MinimalApiRoute,
} from "./minimalApi";

/** Files that call a `Map…` method or declare a `const string` (a route constant). */
const ROUTE_FILES = String.raw`\.\s*Map[A-Z]\w*\s*\(|\bconst\s+string\b`;
/** A large solution's routes fit well inside this many files. */
const MAX_FILES = 4000;
const READ_BATCH = 32;

interface Index {
  root: string;
  sources: Promise<CSharpSource[]>;
  routes: Promise<MinimalApiRoute[]>;
}

let cached: Index | null = null;
const handlers = new Map<string, Promise<NetworkHandlerLink["handler"] | null>>();

function reset() {
  cached = null;
  handlers.clear();
}

async function scan(root: string): Promise<CSharpSource[]> {
  const found: string[] = [];
  await streamSearch(
    nextRequestId(),
    {
      pattern: ROUTE_FILES,
      isRegex: true,
      caseSensitive: true,
      wholeWord: false,
      include: ["*.cs"],
      exclude: [],
      scope: { kind: "project" },
      maxMatches: 100_000,
      skipLargeFiles: true,
    },
    (f) => {
      const path = ipcPath(f.path);
      if (!/\/(?:bin|obj)\//.test(path) && found.length < MAX_FILES) found.push(path);
    },
  );
  const sources: CSharpSource[] = [];
  for (let i = 0; i < found.length; i += READ_BATCH) {
    const batch = found.slice(i, i + READ_BATCH);
    // oxlint-disable-next-line no-await-in-loop -- reads in bounded batches instead of thousands at once
    const texts = await Promise.all(batch.map((p) => call(commands.fsReadText(p)).catch(() => null)));
    batch.forEach((path, j) => {
      const text = texts[j];
      if (text) sources.push({ path, rel: relativePath(root, path), text });
    });
  }
  return sources;
}

function current(root: string): Index {
  if (cached?.root !== root) {
    const sources = scan(root);
    const index: Index = { root, sources, routes: sources.then(minimalApiRoutes) };
    // A failed scan is tried again on the next request.
    index.routes.catch(() => {
      if (cached === index) cached = null;
    });
    cached = index;
  }
  return cached;
}

/** The project's minimal-API routes. */
export function aspNetRoutes(root: string): Promise<MinimalApiRoute[]> {
  return current(root).routes;
}

async function readText(path: string): Promise<string | null> {
  try {
    return await call(commands.fsReadText(path));
  } catch {
    return null;
  }
}

/**
 * Where `type` is handled: the indexed sources first, then the language server's workspace
 * symbols (Roslyn), then a file named after the type (or its handler).
 */
async function locateHandler(root: string, type: string): Promise<NetworkHandlerLink["handler"] | null> {
  const inText = (path: string, text: string | null) => {
    const found = text ? handlerLine(text, type) : null;
    return found ? { path, line: found.line, symbol: found.symbol, handles: found.symbol !== type } : null;
  };
  const tryFile = async (path: string) => inText(path, await readText(path));
  let declaration: { path: string; line: number; symbol: string } | null = null;
  const consider = (hit: ReturnType<typeof inText>) => {
    if (!hit) return null;
    const { handles, ...location } = hit;
    if (handles) return location;
    declaration ??= location;
    return null;
  };

  for (const source of await current(root).sources) {
    if (!source.text.includes(type)) continue;
    const done = consider(inText(source.path, source.text));
    if (done) return done;
  }
  try {
    const symbols = await call(commands.lspWorkspaceSymbols(nextRequestId(), type));
    const paths = [
      ...new Set(
        symbols
          .filter((s) => s.name === type || s.name === `${type}Handler` || s.name.startsWith(`${type}<`))
          .map((s) => ipcPath(s.location.path)),
      ),
    ];
    for (const path of paths.slice(0, 5)) {
      // oxlint-disable-next-line no-await-in-loop -- stops at the first file that handles it
      const done = consider(await tryFile(path));
      if (done) return done;
    }
  } catch {
    // No C# language server running: fall back to file names.
  }
  for (const name of [`${type}.cs`, `${type}Handler.cs`]) {
    let paths: string[] = [];
    try {
      // oxlint-disable-next-line no-await-in-loop -- the second name only when the first finds nothing
      paths = (await call(commands.findFilesNamed(name))).map(ipcPath);
    } catch {
      paths = [];
    }
    for (const path of paths.slice(0, 3)) {
      // oxlint-disable-next-line no-await-in-loop -- stops at the first file that handles it
      const done = consider(await tryFile(path));
      if (done) return done;
    }
  }
  return declaration;
}

function handlerOf(root: string, type: string) {
  let found = handlers.get(type);
  if (!found) {
    found = locateHandler(root, type).catch(() => null);
    handlers.set(type, found);
  }
  return found;
}

const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]|(?:[\w-]+\.)*localhost)$/i;

/** The request's path when it went to an app on this machine, else null. */
function localPath(url: string): string | null {
  try {
    const parsed = new URL(url);
    return LOOPBACK.test(parsed.hostname) ? parsed.pathname : null;
  } catch {
    return null;
  }
}

/** "Handled by" for a request: the handler of the route that serves it, or the library that answers it. */
export async function handlerFor(req: NetworkRequestInfo): Promise<NetworkHandlerLink | null> {
  const root = useProject.getState().project?.root;
  if (!root || !isTauri()) return null;
  const path = localPath(req.url);
  if (path === null) return null;
  const route = routeFor(await aspNetRoutes(root), req.method, path);
  if (!route) {
    const library = libraryFor(path);
    return library ? { kind: "library", label: tx`${library} · library` } : null;
  }
  const endpoint = { path: route.path, line: route.line };
  for (const type of route.handlerTypes) {
    // oxlint-disable-next-line no-await-in-loop -- the most likely type first; the rest only when it isn't found
    const handler = await handlerOf(root, type);
    if (handler) return { kind: "handler", label: type, handler, endpoint };
  }
  return {
    kind: "handler",
    label: route.name ?? `${route.methods[0] ?? ""} ${route.template}`.trim(),
    handler: { path: route.path, line: route.line, symbol: route.name ?? route.template },
    endpoint,
  };
}

/** A W3C trace id as log lines print it (ASP.NET's `TraceId:…` scope, JSON `"TraceId"`, OpenTelemetry). */
const TRACE_ID = /\b[0-9a-f]{32}\b/i;

/**
 * The run console's lines of the request with `traceId`, or null when the app's log carries no
 * trace ids at all (Server log is then disabled, with the reason).
 */
export async function serverLogFor(traceId: string): Promise<string[] | null> {
  const lines = runOutput()?.linesMatching;
  if (!lines) return null;
  const id = traceId.toLowerCase();
  const matching = lines((line) => line.toLowerCase().includes(id));
  if (matching.length) return matching;
  return lines((line) => TRACE_ID.test(line), 1).length ? [] : null;
}

const linker: NetworkRequestLinker = { handlerFor, serverLogFor };

export function registerAspNetRequestLinker(): () => void {
  const unregister = registerNetworkRequestLinker(linker);
  const unsubscribe = onIdeEvent("fsChanged", (e) => {
    const changed = [...e.created, ...e.modified, ...e.removed].map(String);
    if (changed.some((p) => p.endsWith(".cs"))) reset();
  });
  const offProject = useProject.subscribe((s, prev) => {
    if (s.project?.root !== prev.project?.root) reset();
  });
  return () => {
    offProject();
    unsubscribe();
    unregister();
    reset();
  };
}
