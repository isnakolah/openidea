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
  runConfigurationChecks,
  runOutput,
  useWebRunConfigs,
  type NetworkHandlerLink,
  type NetworkHop,
  type NetworkHopLog,
  type NetworkRequestInfo,
  type NetworkRequestLinker,
} from "@/workbench/contributions";
import { resolveHops, servingRoute, type HopLookup } from "./hops";
import { handlerLine, libraryFor, minimalApiRoutes, type CSharpSource, type MinimalApiRoute } from "./minimalApi";
import {
  isInProject,
  launchSettingsPorts,
  loopbackPort,
  projectRef,
  runStartsProject,
  type ProjectRef,
} from "./projects";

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
/** The `.csproj` of each folder, or null when it has none. */
const csprojOfDir = new Map<string, Promise<string | null>>();
const launchPorts = new Map<string, Promise<number[]>>();
const sourceFiles = new Map<string, Promise<CSharpSource[]>>();
/** The projects hops named, by name: `hopLogsFor` finds their run consoles. */
const hopProjects = new Map<string, ProjectRef>();

function reset() {
  cached = null;
  handlers.clear();
  csprojOfDir.clear();
  launchPorts.clear();
  sourceFiles.clear();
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

function csprojIn(dir: string): Promise<string | null> {
  let found = csprojOfDir.get(dir);
  if (!found) {
    found = call(commands.fsReadDir(dir))
      .then((entries) => {
        const csproj = entries.find((e) => e.kind !== "dir" && /\.csproj$/i.test(e.name));
        return csproj ? `${dir}/${csproj.name}` : null;
      })
      .catch(() => null);
    csprojOfDir.set(dir, found);
  }
  return found;
}

/** The project of a file: the `.csproj` in the deepest folder above it, up to the project root. */
async function projectOf(root: string, path: string): Promise<ProjectRef | null> {
  const top = root.replace(/\/+$/, "");
  let dir = path.slice(0, path.lastIndexOf("/"));
  while (dir.length >= top.length && dir.startsWith(top)) {
    // oxlint-disable-next-line no-await-in-loop -- the nearest folder first; each answer is cached
    const csproj = await csprojIn(dir);
    if (csproj) return projectRef(csproj);
    const up = dir.lastIndexOf("/");
    if (up <= 0) break;
    dir = dir.slice(0, up);
  }
  return null;
}

/** Where a project serves: its launch profiles' URLs and the web run configurations that start it. */
async function portsOf(project: ProjectRef): Promise<number[]> {
  let fromProfiles = launchPorts.get(project.dir);
  if (!fromProfiles) {
    fromProfiles = readText(`${project.dir}/Properties/launchSettings.json`).then((t) =>
      t ? launchSettingsPorts(t) : [],
    );
    launchPorts.set(project.dir, fromProfiles);
  }
  const ports = new Set(await fromProfiles);
  const configs = runConfigurationChecks()?.configurations() ?? [];
  for (const web of useWebRunConfigs.getState().configs) {
    const config = configs.find((c) => c.id === web.id);
    const port = loopbackPort(web.url);
    if (
      config &&
      port &&
      runStartsProject(
        { name: config.name, cwd: config.cwd, args: [...config.args, config.params?.project ?? ""] },
        project,
      )
    )
      ports.add(port);
  }
  return [...ports];
}

/** The C# files a search finds (bounded), read once per query. */
function filesMatching(key: string, find: () => Promise<string[]>): Promise<CSharpSource[]> {
  let found = sourceFiles.get(key);
  if (!found) {
    const root = useProject.getState().project?.root ?? "";
    found = find()
      .then(async (paths) => {
        const unique = [...new Set(paths)].filter((p) => !/\/(?:bin|obj)\//.test(p)).slice(0, 8);
        const texts = await Promise.all(unique.map(readText));
        return unique.flatMap((path, i) => {
          const text = texts[i];
          return text ? [{ path, rel: relativePath(root, path), text }] : [];
        });
      })
      .catch(() => []);
    sourceFiles.set(key, found);
  }
  return found;
}

async function searchCs(pattern: string): Promise<string[]> {
  const paths: string[] = [];
  await streamSearch(
    nextRequestId(),
    {
      pattern,
      isRegex: true,
      caseSensitive: true,
      wholeWord: false,
      include: ["*.cs"],
      exclude: [],
      scope: { kind: "project" },
      maxMatches: 50,
      skipLargeFiles: false,
    },
    (f) => paths.push(ipcPath(f.path)),
  );
  return paths;
}

async function namedFiles(name: string): Promise<string[]> {
  try {
    return (await call(commands.findFilesNamed(name))).map(ipcPath);
  } catch {
    return [];
  }
}

function hopLookup(root: string, routes: readonly MinimalApiRoute[]): HopLookup {
  return {
    routes,
    projectOf: (path) => projectOf(root, path),
    // `ICreateScopeUseCase` lives in `CreateScopeUseCase.cs` by convention; else search for it.
    implementations: (iface) =>
      filesMatching(`impl:${iface}`, async () => {
        const named = await namedFiles(`${iface.replace(/^I(?=[A-Z])/, "")}.cs`);
        return named.length ? named : searchCs(String.raw`\bclass\s+\w+[^{;]*:[^{;]*\b${iface}\b`);
      }),
    clientMethods: (method) =>
      filesMatching(`client:${method}`, () => searchCs(String.raw`Task<[^>]*>\s+${method}\s*\(`)),
    portsOf,
  };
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
  const routes = await aspNetRoutes(root);
  const lookup = hopLookup(root, routes);
  const route = await servingRoute(lookup, req.method, req.url);
  if (!route) {
    const library = libraryFor(path);
    return library ? { kind: "library", label: tx`${library} · library` } : null;
  }
  const endpoint = { path: route.path, line: route.line };
  const hops = await hopsOf(lookup, req);
  const withHops = (link: NetworkHandlerLink): NetworkHandlerLink => {
    if (!hops.length) return link;
    // The handler found by type stands in for a use case the route doesn't name.
    const [first, ...rest] = hops;
    const useCase = first!.useCase ?? (link.handler && link.handler.path !== route.path ? link.handler : undefined);
    return { ...link, hops: [useCase ? { ...first!, useCase } : first!, ...rest] };
  };
  for (const type of route.handlerTypes) {
    // oxlint-disable-next-line no-await-in-loop -- the most likely type first; the rest only when it isn't found
    const handler = await handlerOf(root, type);
    if (handler) return withHops({ kind: "handler", label: type, handler, endpoint });
  }
  const useCase = hops[0]?.useCase;
  return withHops({
    kind: "handler",
    label: route.name ?? `${route.methods[0] ?? ""} ${route.template}`.trim(),
    handler: useCase ?? { path: route.path, line: route.line, symbol: route.name ?? route.template },
    endpoint,
  });
}

async function hopsOf(lookup: HopLookup, req: NetworkRequestInfo): Promise<NetworkHop[]> {
  try {
    const hops = await resolveHops(lookup, req.method, req.url);
    for (const hop of hops) {
      // oxlint-disable-next-line no-await-in-loop -- cached per folder
      const project = hop.project ? await lookup.projectOf(hop.route.path) : null;
      if (project) hopProjects.set(project.name, project);
    }
    return hops;
  } catch {
    return [];
  }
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

interface SessionLines {
  configId: string;
  name: string;
  cwd: string | null;
  args: readonly string[];
  lines: string[];
}

/** The Run session that runs `project`: in its folder, naming it in its arguments, or by name. */
function sessionForHop(sessions: readonly SessionLines[], project: ProjectRef | undefined): SessionLines | undefined {
  if (!project) return undefined;
  return (
    sessions.find((s) => s.cwd && isInProject(s.cwd, project)) ??
    sessions.find((s) => runStartsProject(s, project)) ??
    sessions.find((s) => s.name.toLowerCase().includes(project.name.toLowerCase()))
  );
}

/** Each hop's lines with `traceId`, from the run console of the project that served it. */
export async function hopLogsFor(traceId: string, hops: readonly NetworkHop[]): Promise<NetworkHopLog[]> {
  const output = runOutput();
  const id = traceId.toLowerCase();
  const matching = output?.sessionLinesMatching?.((line) => line.toLowerCase().includes(id)) ?? [];
  const traced = output?.sessionLinesMatching?.((line) => TRACE_ID.test(line), 1) ?? [];
  return hops.map((hop) => {
    const project = hop.project ? hopProjects.get(hop.project) : undefined;
    const session = sessionForHop(matching, project);
    // A console that never printed a trace id can't show this request's lines.
    const hasIds =
      !!session && (session.lines.length > 0 || !!traced.find((t) => t.configId === session.configId)?.lines.length);
    return { label: hop.label, project: hop.project, lines: session && hasIds ? session.lines : null };
  });
}

/** Whether a live Run session serves each hop's project. */
export function hopsRunning(hops: readonly NetworkHop[]): boolean[] {
  const live = (runOutput()?.sessionLinesMatching?.(() => false, 0) ?? []).filter((s) => s.running);
  return hops.map((hop) => !!sessionForHop(live, hop.project ? hopProjects.get(hop.project) : undefined));
}

/** For tests: the project a hop names, as `handlerFor` records it. */
export function rememberHopProject(project: ProjectRef) {
  hopProjects.set(project.name, project);
}

const linker: NetworkRequestLinker = { handlerFor, serverLogFor, hopLogsFor, hopsRunning };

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
