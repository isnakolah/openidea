/**
 * The project's API as the window knows it: the setup, the request files and flows, the OpenAPI
 * document, the address and the sign-in profiles. Everything is found; nothing here is needed to
 * send a request.
 */
import { create } from "zustand";
import {
  call,
  commands,
  isTauri,
  nextRequestId,
  onIdeEvent,
  type FileEntry,
  type HttpProfileState,
} from "@/platform/ipc";
import { ipcPath } from "@/platform/paths";
import { relativePath, useProject } from "@/platform/project";
import { streamSearch } from "@/platform/textSearch";
import { useDebugRunSessions, useWebRunConfigs, type EndpointEntry } from "@/workbench/contributions";
import { hostOf } from "../endpoints";
import { useEndpoints } from "../endpointsWindow/store";
import { coverage, type Covered } from "./cover";
import { readText, writeText } from "./files";
import { parseFlow, titleOfFile, type Flow } from "./flowFile";
import { operationOf, readOpenApi, type OpenApi } from "./openapi";
import { changeSetup, FOLDER, isLocal, readSetup, resolveFrom, SETUP_FILE, type ApiSetup } from "./setup";

export interface ApiFile {
  path: string;
  /** From the project root. */
  rel: string;
  text: string;
  flow: Flow;
  title: string;
}

interface ApiState {
  root: string | null;
  /** The `http` folder, whether it exists yet or not. */
  dir: string;
  setup: ApiSetup | null;
  /** `api.json` exists but isn't valid JSON. */
  setupBroken: boolean;
  flows: readonly ApiFile[];
  /** Request files that aren't flows: `auth.http`, `todos.http`. */
  files: readonly ApiFile[];
  rules: string | null;
  openapi: OpenApi | null;
  /** Where the document came from, relative to the project, or the running API's path. */
  openapiFrom: string | null;
  profiles: readonly HttpProfileState[];
  address: string | null;
  /** The `http` folders with a setup, for a project with several APIs. */
  apis: readonly string[];
  loaded: boolean;
}

const EMPTY: ApiState = {
  root: null,
  dir: "",
  setup: null,
  setupBroken: false,
  flows: [],
  files: [],
  rules: null,
  openapi: null,
  openapiFrom: null,
  profiles: [],
  address: null,
  apis: [],
  loaded: false,
};

export const useApi = create<ApiState>(() => EMPTY);

const RULES_FILE = "rules.md";
export const rulesPath = () => `${useApi.getState().dir}/${RULES_FILE}`;
export const setupPath = () => `${useApi.getState().dir}/${SETUP_FILE}`;
export const flowsDir = (s: Pick<ApiState, "dir" | "setup"> = useApi.getState()) =>
  s.setup?.flows ? resolveFrom(s.dir, s.setup.flows) : `${s.dir}/flows`;

/** The folder `http` belongs in: the deepest one above every endpoint, outside `src`. */
export function apiFolder(root: string, paths: readonly string[]): string {
  const dirs = paths.filter((p) => p.startsWith(`${root}/`)).map((p) => p.slice(0, p.lastIndexOf("/")).split("/"));
  if (!dirs.length) return root;
  let common = dirs[0]!;
  for (const dir of dirs) {
    let same = 0;
    while (same < common.length && common[same] === dir[same]) same++;
    common = common.slice(0, same);
  }
  const depth = root.split("/").length;
  const src = common.findIndex((part, i) => i >= depth && /^(?:src|app|lib|source)$/i.test(part));
  const out = (src >= 0 ? common.slice(0, src) : common.length > depth + 2 ? common.slice(0, depth) : common).join("/");
  return out.length < root.length ? root : out;
}

async function httpFiles(dir: string, depth = 0): Promise<string[]> {
  const entries = await call(commands.fsReadDir(dir)).catch((): FileEntry[] => []);
  const below = await Promise.all(
    entries.map((e) => {
      const path = ipcPath(e.path);
      if (e.kind === "dir") return depth < 3 ? httpFiles(path, depth + 1) : [];
      return /\.(?:http|rest)$/i.test(e.name) ? [path] : [];
    }),
  );
  return below.flat().sort();
}

export async function findByText(pattern: string, include: string[]): Promise<string[]> {
  const found: string[] = [];
  await streamSearch(
    nextRequestId(),
    {
      pattern,
      isRegex: true,
      caseSensitive: true,
      wholeWord: false,
      include,
      exclude: ["**/node_modules/**", "**/bin/**", "**/obj/**", "**/target/**", "**/dist/**", "**/postman/**"],
      scope: { kind: "project" },
      maxMatches: 400,
      skipLargeFiles: false,
    },
    (f) => {
      const path = ipcPath(f.path);
      if (!/\/(?:node_modules|bin|obj|target|dist)\//.test(path)) found.push(path);
    },
  );
  return found;
}

const readApiFile = async (root: string, path: string): Promise<ApiFile | null> => {
  const text = await readText(path);
  if (text === null) return null;
  const flow = parseFlow(text);
  return { path, rel: relativePath(root, path), text, flow, title: flow.title ?? titleOfFile(path) };
};

let seq = 0;

const currentRoot = () => {
  const root = useProject.getState().project?.root;
  return root ? ipcPath(root).replace(/\/$/, "") : null;
};

const CHOSEN = "openidea.api.chosen.v1";
/** Where the endpoints say the `http` folder goes, for the Settings window, which has none. */
const GUESSED = "openidea.api.folder.v1";
const byProject = (key: string): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
};
const keep = (key: string, root: string, dir: string) => {
  const kept = byProject(key);
  if (kept[root] !== dir) localStorage.setItem(key, JSON.stringify({ ...kept, [root]: dir }));
};

/** Shows another of the project's APIs: its setup, flows and address. */
export async function chooseApi(dir: string): Promise<void> {
  const root = currentRoot();
  if (!root) return;
  keep(CHOSEN, root, dir);
  await loadApi();
}

/** A setup of its own for another API of the project, in `dir`, shown at once. */
export async function addApi(dir: string, setup: ApiSetup): Promise<void> {
  const path = `${dir}/${SETUP_FILE}`;
  if ((await readText(path)) === null) await writeText(path, changeSetup(null, setup));
  await chooseApi(dir);
}

/** Reads the `http` folder again. */
export async function loadApi(): Promise<void> {
  if (!isTauri()) return;
  const mine = ++seq;
  const root = currentRoot();
  if (!root) {
    useApi.setState(EMPTY);
    return;
  }
  const endpoints = useEndpoints.getState().endpoints;
  const setups = await findByText(String.raw`[{]`, [`**/${FOLDER}/${SETUP_FILE}`]).catch(() => []);
  const own = `${apiFolder(
    root,
    endpoints.map((e) => e.file),
  )}/${FOLDER}`;
  if (endpoints.length) keep(GUESSED, root, own);
  const guess = endpoints.length ? own : (byProject(GUESSED)[root] ?? own);
  const apis = setups.sort((a, b) => a.length - b.length || a.localeCompare(b)).map((p) => p.replace(/\/[^/]+$/, ""));
  const chosen = byProject(CHOSEN)[root];
  const dir = apis.length
    ? (apis.find((d) => d === chosen) ?? apis[0]!)
    : await call(commands.fsReadDir(guess)).then(
        () => guess,
        () =>
          call(commands.fsReadDir(`${root}/${FOLDER}`)).then(
            () => `${root}/${FOLDER}`,
            () => guess,
          ),
      );
  const setupText = await readText(`${dir}/${SETUP_FILE}`);
  const setup = setupText === null ? null : readSetup(setupText);
  const flowFolder = flowsDir({ dir, setup });
  const paths = [
    ...new Set([...(await httpFiles(dir)), ...(flowFolder.startsWith(`${dir}/`) ? [] : await httpFiles(flowFolder))]),
  ];
  const files = (await Promise.all(paths.map((p) => readApiFile(root, p)))).filter((f) => f !== null);
  const rules = await readText(`${dir}/${RULES_FILE}`);
  if (mine !== seq) return;
  const isFlow = (f: ApiFile) => f.flow.title !== null || f.path.startsWith(`${flowFolder}/`);
  useApi.setState({
    root,
    dir,
    apis,
    setup,
    setupBroken: setupText !== null && setup === null,
    flows: files.filter(isFlow),
    files: files.filter((f) => !isFlow(f)),
    rules,
    loaded: true,
  });
  await Promise.all([findAddress(), refreshProfiles(), loadOpenApi(mine)]);
}

/** One file again, after it was written or edited. */
export async function reloadFile(path: string): Promise<void> {
  const { root } = useApi.getState();
  if (!root) return;
  const file = await readApiFile(root, path);
  useApi.setState((s) => {
    const swap = (list: readonly ApiFile[]) =>
      file ? list.map((f) => (f.path === path ? file : f)) : list.filter((f) => f.path !== path);
    return { flows: swap(s.flows), files: swap(s.files) };
  });
  if (file && ![...useApi.getState().flows, ...useApi.getState().files].some((f) => f.path === path)) await loadApi();
}

export async function refreshProfiles(): Promise<void> {
  const { dir, setup } = useApi.getState();
  const profiles = setup?.profiles ? await call(commands.httpProfiles(`${dir}/auth.http`, null)).catch(() => []) : [];
  useApi.setState({ profiles });
}

type Environments = Record<string, Record<string, unknown> | undefined>;

/** The environment files that set `{{host}}`, the one that wins first. */
async function hostFiles(): Promise<{ path: string; env: string; text: string; host: string }[]> {
  const { dir, setup } = useApi.getState();
  const env = setup?.environment;
  if (!env) return [];
  const paths = ["http-client.private.env.json", "http-client.env.json"].map((name) => `${dir}/${name}`);
  const texts = await Promise.all(paths.map(readText));
  return paths.flatMap((path, i) => {
    const text = texts[i];
    try {
      const host = (JSON.parse(text ?? "{}") as Environments)[env]?.host;
      return text && typeof host === "string" ? [{ path, env, text, host }] : [];
    } catch {
      return [];
    }
  });
}

/** A project whose environment sets `{{host}}` keeps it there: nothing else would be used. */
export async function moveHost(address: string): Promise<void> {
  const file = (await hostFiles())[0];
  if (!file) return;
  const all = JSON.parse(file.text) as Environments;
  const changed = { ...all, [file.env]: { ...all[file.env], host: address } };
  await writeText(file.path, `${JSON.stringify(changed, null, 2)}\n`);
  await findAddress();
}

/** Where requests go: the environment's `host`, the setup's address, a run configuration's, else what the code says. */
export async function findAddress(): Promise<void> {
  const { setup } = useApi.getState();
  const config = webConfig();
  const host = (await hostFiles())[0]?.host.replace(/\/+$/, "");
  let address =
    (host && /^https?:\/\/[^{}]+$/.test(host) ? host : null) ??
    setup?.address ??
    (config && isLocal(config.url) ? new URL(config.url).origin : null);
  const first = useEndpoints.getState().endpoints[0];
  if (!address && first) address = await hostOf(first.entry).catch(() => null);
  useApi.setState({ address });
}

/** The run configuration that starts the API: the one the setup names, a running one, the only one. */
export function webConfig() {
  const { configs } = useWebRunConfigs.getState();
  const { setup } = useApi.getState();
  return (
    configs.find((c) => c.name === setup?.runConfiguration) ??
    configs.find((c) => setup?.address && c.url.startsWith(setup.address)) ??
    configs.find((c) => c.running) ??
    configs[0] ??
    null
  );
}

/** The debugger's session of the API. */
export const debugSession = () => {
  const id = webConfig()?.id;
  return (
    useDebugRunSessions
      .getState()
      .sessions.find((s) => s.configId === id && s.status !== "terminated" && s.status !== "stopping") ?? null
  );
};

/** Run or debugged from the IDE. */
export const apiRuns = () => !!webConfig()?.running || !!debugSession();

/** Documents a framework serves while it runs. */
const SERVED: Record<string, string[]> = {
  FastAPI: ["/openapi.json"],
  Spring: ["/v3/api-docs"],
  "ASP.NET Core": ["/openapi/v1.json", "/swagger/v1/swagger.json"],
};

async function served(path: string): Promise<string | null> {
  const { address } = useApi.getState();
  if (!address) return null;
  try {
    const answer = await call(
      commands.httpExecute(nextRequestId(), null, `GET ${address}${path}`, 0, null, null, [], null),
    );
    return answer.response?.status === 200 ? answer.response.body : null;
  } catch {
    return null;
  }
}

async function loadOpenApi(mine = seq): Promise<void> {
  const { setup, dir, root } = useApi.getState();
  const endpoints = useEndpoints.getState().endpoints;
  const set = (openapi: OpenApi | null, openapiFrom: string | null) => {
    if (mine === seq) useApi.setState({ openapi, openapiFrom });
  };
  const chosen = setup?.openapi;
  if (chosen) {
    const text = chosen.startsWith("/") ? await served(chosen) : await readText(resolveFrom(dir, chosen));
    return set(text ? await readOpenApi(text) : null, chosen);
  }
  const paths = [
    ...(await findByText(String.raw`^\s*[{]?\s*"(?:openapi|swagger)"\s*:\s*"[23]`, ["*.json"]).catch(() => [])),
    ...(await findByText(String.raw`^(?:openapi|swagger)\s*:\s*['"]?[23]`, ["*.yaml", "*.yml"]).catch(() => [])),
  ].slice(0, 12);
  let best: { doc: OpenApi; path: string; hits: number } | null = null;
  for (const path of paths) {
    // oxlint-disable-next-line no-await-in-loop -- a handful of candidates, large files one at a time
    // oxlint-disable-next-line no-await-in-loop -- few files, and one may be large
    const doc = await readText(path).then((t) => (t ? readOpenApi(t) : null));
    if (!doc) continue;
    const hits = endpoints.filter((e) => operationOf(doc, e.method, e.path)).length;
    // A document that describes none of the project's routes is someone else's API.
    if ((hits || !endpoints.length) && (!best || hits > best.hits)) best = { doc, path, hits };
  }
  if (best) return set(best.doc, relativePath(root ?? "", best.path));
  if (apiRuns())
    for (const path of SERVED[endpoints[0]?.framework ?? ""] ?? []) {
      // oxlint-disable-next-line no-await-in-loop -- the first address that answers
      const text = await served(path);
      // oxlint-disable-next-line no-await-in-loop
      const doc = text ? await readOpenApi(text) : null;
      if (doc) return set(doc, path);
    }
  set(null, null);
}

export async function saveSetup(change: Partial<ApiSetup>): Promise<void> {
  const path = setupPath();
  const text = await readText(path);
  if (text !== null && readSetup(text) === null) throw new Error(`${path} is not valid JSON`);
  await writeText(path, changeSetup(text, change));
  useApi.setState((s) => ({ setup: readSetup(changeSetup(text, change)) ?? s.setup }));
  await Promise.all([findAddress(), refreshProfiles()]);
  if ("openapi" in change) await loadOpenApi();
}

let covered: { flows: unknown; endpoints: unknown; value: Covered } | null = null;

/** Which flow covers which endpoint, worked out once per change. */
export function currentCoverage(
  flows = useApi.getState().flows,
  endpoints = useEndpoints.getState().endpoints,
): Covered {
  if (covered?.flows !== flows || covered.endpoints !== endpoints)
    covered = {
      flows,
      endpoints,
      value: coverage(
        flows,
        endpoints.map((e) => e.entry),
      ),
    };
  return covered.value;
}

export const entries = (): EndpointEntry[] => useEndpoints.getState().endpoints.map((e) => e.entry);

export function installApi(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void loadApi(), 250);
  };
  const offFiles = onIdeEvent("fsChanged", (e) => {
    if (!useApi.getState().loaded) return;
    const { dir, openapiFrom } = useApi.getState();
    const changed = [...e.created, ...e.modified, ...e.removed].map((p) => ipcPath(String(p)));
    if (
      changed.some(
        (p) =>
          p.startsWith(`${dir}/`) ||
          /\/http-client(?:\.private)?\.env\.json$/.test(p) ||
          (openapiFrom && p.endsWith(`/${openapiFrom}`)),
      )
    )
      soon();
  });
  const offEndpoints = useEndpoints.subscribe((s, prev) => {
    if (s.endpoints !== prev.endpoints && s.loaded) soon();
  });
  const offConfigs = useWebRunConfigs.subscribe((s, prev) => {
    if (s.configs === prev.configs || !useApi.getState().loaded) return;
    void findAddress();
    if (!useApi.getState().openapi && s.configs.some((c) => c.running)) void loadOpenApi();
  });
  const offProject = useProject.subscribe((s, prev) => {
    if (s.project?.root === prev.project?.root) return;
    seq++;
    useApi.setState(EMPTY);
  });
  return () => {
    clearTimeout(timer);
    offFiles();
    offEndpoints();
    offConfigs();
    offProject();
  };
}
