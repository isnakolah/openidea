/**
 * Where runs work: the project's own folder or a worktree of it. One configuration may run once in
 * each. In this feature a place is the root of its worktree and `null` is the project, which is all
 * there is without a factory.
 */
import { create } from "zustand";
import { t, tx } from "@/platform/i18n";
import { call, commands, isTauri, onIdeEvent, type RunConfig, type RunInfo, type RunOwner } from "@/platform/ipc";
import { findJavaModule, isJvmApplication } from "@/platform/javaLaunch";
import { isAbsolutePath, isSameOrInside } from "@/platform/paths";
import { basename, pathKey, samePath, useProject } from "@/platform/project";
import { placeOfRoot, useWorkPlaces } from "@/workbench/contributions";
import { buildTask } from "./buildTask";
import { buildCMake } from "./cmake";

/** The root of a worktree; `null` is the project. */
export type Place = string | null;

export const projectRoot = () => useProject.getState().project?.root ?? null;

/** `root` when it is a worktree, spelled as its place is; `null` for the project and for no root. */
export function worktreeAt(root: string | null | undefined): Place {
  const project = projectRoot();
  if (!root || !project || samePath(root, project)) return null;
  return placeOfRoot(root)?.root ?? root;
}

/** The place Run works in now: the one that is kept, else the open tab's, else the project. */
export function currentPlace(): Place {
  const { factory, kept, tab, places } = useWorkPlaces.getState();
  if (!factory || kept === "project") return null;
  const at = (id: string | null) => {
    const found = places.find((p) => p.id === id);
    // Places of the project before this one are not its own.
    return found && placeOfRoot(found.root) ? found : null;
  };
  const place = at(kept) ?? at(tab);
  return place && !place.isProject ? worktreeAt(place.root) : null;
}

/** "CRT-733", "orders": a place in a sentence. */
export function placeName(place: Place): string {
  const root = place ?? projectRoot();
  return root ? (placeOfRoot(root)?.ref ?? basename(root)) : "";
}

// ---------------------------------------------------------------------------
// Which place a start belongs to

/** Marks a configuration whose paths were moved to a worktree (`inPlace`) with its root. */
const PLACE_PARAM = "run.place";

export const placeOfConfig = (config: Pick<RunConfig, "params"> | undefined): Place =>
  worktreeAt(config?.params?.[PLACE_PARAM]);

/** The worktree `path` is in, among those of the factory. */
export function worktreeOfPath(path: string | null | undefined): Place {
  if (!path || !isAbsolutePath(path)) return null;
  const inside = useWorkPlaces
    .getState()
    .places.filter((p) => !p.isProject && isSameOrInside(pathKey(path), pathKey(p.root)) && placeOfRoot(p.root))
    .sort((a, b) => b.root.length - a.root.length);
  return inside[0]?.root ?? null;
}

/**
 * Where a start of `config` works. `asked`: the caller says it. Otherwise a tab that runs again stays
 * where it was, and what is started from a file of a worktree works there.
 */
export function placeFor(
  config: RunConfig,
  asked: string | null | undefined,
  rerunOf?: { root?: string | null },
): Place {
  // SSH, WSL and containers have the project's files only.
  if (config.target) return null;
  if (asked !== undefined) return worktreeAt(asked);
  const known = placeOfConfig(config) ?? worktreeAt(rerunOf?.root);
  if (known !== null) return known;
  const inside = worktreeOfPath(config.cwd);
  return inside !== null && refusalIn(config, inside) === null ? inside : null;
}

/** Why `config` can not run in the worktree `place`, in the words of the host; `null` when it can. */
export function refusalIn(config: RunConfig, place: Place): string | null {
  if (place === null) return null;
  const { name } = config;
  const folder = basename(place);
  if (config.kind === "tomcat")
    return tx`'${name}' can not run in ${folder}: Tomcat deploys only what the project builds. Run it in the project, or open that folder as a project.`;
  const task = config.beforeLaunch?.find((b) => ["tool", "buildArtifacts", "tomcatBuild"].includes(b.kind));
  if (!task) return null;
  return task.kind === "tool"
    ? tx`'${name}' can not run in ${folder}: an external tool runs before it, and that works only in the project.`
    : tx`'${name}' can not run in ${folder}: a build of artifacts runs before it, and that works only in the project.`;
}

const JAVA_DEBUG = "java-debug";

/**
 * Why `config` can not be debugged in `place` though it runs there. java-debug works inside the Java language
 * server, which has imported the project: it starts an application with what it knows of the project. A JVM
 * that Maven or Gradle started is only attached to, and stops in the worktree's files.
 */
export async function debugRefusalIn(config: RunConfig, place: Place): Promise<string | null> {
  if (place === null || !isJvmApplication(config) || (config.debugAdapter ?? JAVA_DEBUG) !== JAVA_DEBUG) return null;
  const module = pathIn(place, config.module ?? "");
  const adapter = await call(commands.javaDebugAdapter(module)).catch(() => JAVA_DEBUG);
  if (adapter !== JAVA_DEBUG) return null;
  const { name } = config;
  const folder = basename(place);
  return tx`'${name}' can not be debugged in ${folder}: the Java debugger knows only the files of the project. Run it there, or open that folder as a project.`;
}

/** A JVM application with its module in `place`, so that its classes are built and found there. */
export async function withModuleIn(config: RunConfig, place: Place): Promise<RunConfig> {
  if (place === null || !isJvmApplication(config)) return config;
  const module = await findJavaModule(config);
  return module === null ? config : { ...config, module: pathIn(place, module) };
}

/** The same path in `place`: a relative one starts at the project's root. */
export function pathIn(place: Place, path: string): string {
  if (place === null) return path;
  if (!isAbsolutePath(path)) return path ? `${place}/${path}` : place;
  // A worktree may lie inside the project.
  if (isSameOrInside(path, place)) return path;
  const root = projectRoot();
  if (!root || !isSameOrInside(path, root)) return path;
  return `${place}${path.slice(root.length)}`;
}

/** The path in the project that `path` of a worktree stands for. */
export function pathOutOf(place: Place, path: string): string {
  const root = projectRoot();
  if (place === null || root === null || !isSameOrInside(path, place)) return path;
  return `${root}${path.slice(place.length)}`;
}

/** `config` with the folder it works in there: its console finds files in that worktree. */
export const shownIn = (config: RunConfig, place: Place): RunConfig =>
  place === null ? config : { ...config, cwd: pathIn(place, config.cwd ?? "") };

/** Fields that name a path from the project's root. */
const PATH_PARAMS: Record<string, readonly string[]> = {
  go: ["module", "outputDir"],
  dotnet: ["project", "targetPath"],
  "dotnet-test": ["project", "targetPath"],
};

/**
 * `config` with every path in the project pointing to the same place in the worktree. For the debugger,
 * which has no place of its own to be told; a plain run is moved by the host.
 */
export function inPlace(config: RunConfig, place: Place): RunConfig {
  const root = projectRoot();
  if (place === null || root === null || placeOfConfig(config) === place) return config;
  const moved = (text: string) => (text === root ? place : text.split(`${root}/`).join(`${place}/`));
  const all = (record: Partial<Record<string, string>> | undefined) =>
    Object.fromEntries(Object.entries(record ?? {}).map(([key, value]) => [key, moved(value ?? "")]));
  const params = all(config.params);
  for (const key of PATH_PARAMS[config.kind] ?? []) if (params[key]) params[key] = pathIn(place, params[key]);
  return {
    ...config,
    command: moved(config.command),
    args: config.args.map(moved),
    cwd: pathIn(place, config.cwd ?? ""),
    env: all(config.env),
    params: { ...params, [PLACE_PARAM]: place },
    ...(config.module == null ? {} : { module: pathIn(place, config.module) }),
    ...(config.envFiles ? { envFiles: config.envFiles.map((file) => pathIn(place, file)) } : {}),
    ...(config.stdinFile ? { stdinFile: pathIn(place, config.stdinFile) } : {}),
    ...(config.outputFile ? { outputFile: pathIn(place, config.outputFile) } : {}),
    ...(config.stopCommand ? { stopCommand: moved(config.stopCommand) } : {}),
  };
}

// ---------------------------------------------------------------------------
// What earlier versions stored

/**
 * The previous version started a configuration in a worktree as another one, `factory:<task>:<id>`.
 * Its id without that, and the task.
 */
export function plainId(id: string): { id: string; task: number | null } {
  const [, task, own] = /^factory:(\d+):(.+)$/s.exec(id) ?? [];
  return task && own ? { id: own, task: Number(task) } : { id, task: null };
}

/** The root of a run a host from before places kept: that of its task, else of the folder it works in. */
export function rootOfOldRun(configId: string, cwd: string | null | undefined): string | undefined {
  const { task } = plainId(configId);
  if (task === null) return undefined;
  const place = useWorkPlaces.getState().places.find((p) => p.task === task);
  return place?.root ?? worktreeOfPath(cwd) ?? cwd ?? undefined;
}

// ---------------------------------------------------------------------------
// The selection of each place

const PICKED_KEY = "openidea.run.selectedIn:";
/** Worktrees come and go; the choices of the latest ones are kept. */
const MAX_PICKED = 40;

function readPicked(root: string): [string, string][] {
  try {
    const raw = JSON.parse(localStorage.getItem(PICKED_KEY + root) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (e): e is [string, string] => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "string",
    );
  } catch {
    return [];
  }
}

/** The configuration chosen in `place`; `null` when it goes along with the project's. */
export function pickedIn(place: string): string | null {
  const root = projectRoot();
  return (root && readPicked(root).find(([at]) => at === place)?.[1]) || null;
}

export function pickIn(place: string, id: string | null) {
  const root = projectRoot();
  if (!root) return;
  const others = readPicked(root).filter(([at]) => at !== place);
  const next = id === null ? others : [[place, id], ...others].slice(0, MAX_PICKED);
  try {
    if (next.length) localStorage.setItem(PICKED_KEY + root, JSON.stringify(next));
    else localStorage.removeItem(PICKED_KEY + root);
  } catch {
    // The choice lasts while the place is shown.
  }
}

// ---------------------------------------------------------------------------
// Build Before Every Run

const BUILD_FIRST_KEY = "openidea.run.buildFirst:";

/** One switch for the project; on until it is turned off. */
export function buildsBeforeRuns(): boolean {
  const root = projectRoot();
  try {
    return root !== null && localStorage.getItem(BUILD_FIRST_KEY + root) !== "0";
  } catch {
    return root !== null;
  }
}

export function toggleBuildFirst() {
  const root = projectRoot();
  if (!root) return;
  try {
    if (buildsBeforeRuns()) localStorage.setItem(BUILD_FIRST_KEY + root, "0");
    else localStorage.removeItem(BUILD_FIRST_KEY + root);
  } catch {
    // Without storage it stays on.
  }
}

/** Commands of these tools that run what was compiled, rather than being a build themselves. */
const RUNS_COMPILED: Record<string, readonly string[]> = {
  cargo: ["run", "test"],
  go: ["run", "test"],
  dotnet: ["run"],
  "dotnet-test": ["test"],
};

/**
 * Whether a build comes before `config` though it has no list of its own to say so. Only with a
 * factory, and only for what is compiled: a script or a web server has nothing to build.
 */
export function buildsFirst(config: RunConfig): boolean {
  if (!useWorkPlaces.getState().factory || config.target) return false;
  if (config.beforeLaunch?.length || config.buildPolicy) return false;
  const verbs = RUNS_COMPILED[config.kind];
  return !!verbs && verbs.includes(config.args[0] ?? "") && buildsBeforeRuns();
}

/** Says to a build action where to build: with a factory it would build the folder shown now. */
export function buildAt(place: Place): { place?: string } {
  const root = place ?? projectRoot();
  return root !== null && useWorkPlaces.getState().factory ? { place: root } : {};
}

/** `buildCMake` in the folder a launch works in. */
export function buildCMakeAt(place: Place, id: string, activate: boolean, title?: string): Promise<string | null> {
  const at = buildAt(place);
  if (!at.place) return title === undefined ? buildCMake(id, activate) : buildCMake(id, activate, title);
  return buildTask("build.buildProject", { cmake: id, activate, ...(title ? { title } : {}), ...at });
}

// ---------------------------------------------------------------------------
// The host's list: what runs in all places, whoever started it, and what waits

export const useHostRuns = create<{ runs: readonly RunInfo[] }>(() => ({ runs: [] }));

/** An app that has not said its port is asked about again for this long. */
const PORT_WAIT_MS = 60_000;
const PORT_ASK_MS = 3_000;

/** Keeps `useHostRuns` current while the project has a factory; `told` gets each answer. */
export function followHostRuns(told: (runs: readonly RunInfo[]) => void): () => void {
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const forget = () => {
    turn++;
    clearTimeout(timer);
    if (useHostRuns.getState().runs.length) useHostRuns.setState({ runs: [] });
  };
  const ask = async () => {
    if (!isTauri() || !useWorkPlaces.getState().factory || !projectRoot()) return forget();
    const asked = ++turn;
    clearTimeout(timer);
    // A host from before places has no such list: this window's own runs are all there is to show.
    const runs = await call(commands.runPlaceList()).catch(() => null);
    if (asked !== turn || !Array.isArray(runs)) return;
    useHostRuns.setState({ runs });
    told(runs);
    const now = Date.now();
    if (runs.some((r) => r.running && r.port == null && r.startedMs != null && now - r.startedMs < PORT_WAIT_MS))
      timer = setTimeout(() => void ask(), PORT_ASK_MS);
  };
  const offs = [
    onIdeEvent("runsChanged", () => void ask()),
    useWorkPlaces.subscribe((s, before) => {
      if (s.factory !== before.factory) void ask();
    }),
    useProject.subscribe((s, before) => {
      if (s.project?.root === before.project?.root) return;
      forget();
      void ask();
    }),
  ];
  void ask();
  return () => {
    offs.forEach((off) => off());
    forget();
  };
}

/** Whether a start of `configId` in `place` stands in line for room. */
export const waitsInLine = (runs: readonly RunInfo[], configId: string, place: Place): boolean =>
  runs.some((r) => !r.running && r.configId === configId && worktreeAt(r.root) === place);

// ---------------------------------------------------------------------------
// Words

/** "Orders API in CRT-733". A key of its own: other pairs of words are joined by "in" too. */
export const inPlaceText = (name: string, place: string): string => t("run.inPlace", { name, place });

/** "just now", "12 min ago", "1 h 5 min ago". */
export function agoText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return tx("just now");
  if (minutes < 60) return tx`${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? tx`${hours} h ${rest} min ago` : tx`${hours} h ago`;
}

/** "Orders API in CRT-733, started by the Tester 12 min ago". `who`: the one who started it, translated. */
export function startedText(name: string, ref: string, owner: RunOwner, who: string, ago: string): string {
  if (owner.taken) {
    if (!who) return tx`${name} in ${ref}, yours, started by an agent ${ago}`;
    return owner.role
      ? tx`${name} in ${ref}, yours, started by the ${who} ${ago}`
      : tx`${name} in ${ref}, yours, started by ${who} ${ago}`;
  }
  if (owner.kind === "you") return tx`${name} in ${ref}, started by you ${ago}`;
  if (!who) return tx`${name} in ${ref}, started by an agent ${ago}`;
  return owner.role
    ? tx`${name} in ${ref}, started by the ${who} ${ago}`
    : tx`${name} in ${ref}, started by ${who} ${ago}`;
}

/** "Stop Orders API in CRT-733, the Tester is told". */
export function stopText(name: string, ref: string, owner: RunOwner, who: string): string {
  if (owner.kind === "you" || !who) return tx`Stop ${name} in ${ref}`;
  return owner.role ? tx`Stop ${name} in ${ref}, the ${who} is told` : tx`Stop ${name} in ${ref}, ${who} is told`;
}

/** The menu of places: "1 running". */
export const runningText = (count: number): string => tx`${count} running`;
