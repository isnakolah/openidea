/** What the API Setup tab knows and what each of its buttons does. */
import { create } from "zustand";
import { executeActionOrThrow } from "@/platform/actions";
import { open as pickFile } from "@/platform/dialog";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { relativePath } from "@/platform/project";
import { editorService, maybeAgentsService, toolWindowService, useWebRunConfigs } from "@/workbench/contributions";
import { chooseItem, pickItems, promptInput } from "@/workbench/inputDialogs";
import { projectContext, tellChat } from "./claude";
import { readText } from "./files";
import { openProfiles } from "./open";
import {
  addApi,
  apiRuns,
  entries,
  findAddress,
  loadApi,
  moveHost,
  saveSetup,
  setupPath,
  useApi,
  webConfig,
} from "./project";
import { apiName, testKind, type Known, type Part, type TraceState } from "./ready";
import { guessSignIn } from "./profiles";
import { useRuns } from "./runs";
import { exampleTest, otherExample } from "./saveTest";
import { launchApi, startApi } from "./send";
import { routeName } from "./cover";
import { FOLDER, relativeFrom } from "./setup";
import { useTraces, type Trace } from "./trace";
import { chooseDocument } from "./ui/NoEndpoints";

/** What `crates/ide-host/src/api_trace.rs` adds its hook to: needs no change in the project. */
const HOOKED_KINDS = new Set([
  "dotnet",
  "application",
  "spring-boot",
  "jar-application",
  "npm",
  "node",
  "python",
  "flask",
  "fastapi",
]);
/** The API is a process of the build tool's or the container's, not the one the IDE starts. */
const INDIRECT_KINDS = new Set(["maven", "gradle", "tomcat"]);
const HOOKED_FRAMEWORKS = new Set(["ASP.NET Core", "Spring", "FastAPI", "Flask"]);

/** Whether the API's SQL and log are seen: what the newest answer showed, else what would happen. */
export function traceState(
  config: { running: boolean; kind?: string } | null,
  framework: string | undefined,
  off: boolean,
  newest: Pick<Trace, "lines"> | null | undefined,
): TraceState {
  if (off) return "unsupported";
  if (newest?.lines) return "on";
  const kind = config?.kind ?? "";
  const hooked = HOOKED_KINDS.has(kind) || (HOOKED_FRAMEWORKS.has(framework ?? "") && !INDIRECT_KINDS.has(kind));
  // Nothing was sent yet: an API started from here reports by itself.
  if (newest === undefined) return hooked && config ? (config.running ? "unknown" : "on") : "unknown";
  if (!config?.running) return "elsewhere";
  return hooked ? "restart" : "unsupported";
}

const useExample = create<{ path: string | null; kind: string | null }>(() => ({ path: null, kind: null }));

export async function lookAgain(): Promise<void> {
  await loadApi();
  const path = (await exampleTest().catch(() => null)) ?? (await otherExample().catch(() => null));
  const text = path ? await readText(path) : null;
  useExample.setState({
    path: path && relativePath(useApi.getState().root ?? "", path),
    kind: path && text ? testKind(path, text) : null,
  });
}

export function useKnown(): Known {
  const s = useApi();
  const example = useExample();
  useWebRunConfigs((x) => x.configs);
  const traces = useTraces((x) => x.byId);
  const runs = useRuns((x) => x.runs);
  const config = webConfig();
  const endpoints = entries();
  const answered = runs.flatMap((r) => r.results).find((r) => r?.status !== null && r?.traceId);
  const signIn = guessSignIn(endpoints, s.openapi);
  return {
    endpoints,
    setup: s.setup,
    address: s.address,
    config,
    openapiFrom: s.openapiFrom,
    profiles: s.profiles,
    signIn: signIn ? routeName(signIn) : null,
    token: Object.values(s.setup?.profiles ?? {}).find((p) => p.token)?.token ?? null,
    reload: config?.reloads ?? null,
    trace: traceState(
      config && { ...config, running: apiRuns() },
      endpoints[0]?.framework,
      s.setup?.trace === false,
      answered ? (traces[answered.traceId!] ?? null) : undefined,
    ),
    example: example.path,
    exampleKind: example.kind,
  };
}

async function changeAddress(): Promise<void> {
  const { configs } = useWebRunConfigs.getState();
  const typed = tx("Type an address…");
  if (configs.length) {
    const key = await pickItems({
      title: tx("Address"),
      multiple: false,
      items: [...configs.map((c) => ({ key: c.name, label: c.name, description: c.url })), { key: "", label: typed }],
    });
    if (!key?.length) return;
    if (key[0]) {
      await saveSetup({ runConfiguration: key[0], address: undefined });
      const url = configs.find((c) => c.name === key[0])?.url;
      return url ? moveHost(new URL(url).origin) : undefined;
    }
  }
  const address = await promptInput({
    title: tx("Address"),
    initial: useApi.getState().address ?? "",
    placeholder: "https://localhost:5001",
    validate: (v) => (/^https?:\/\/[^/\s]+/.test(v.trim()) ? null : tx("Start it with http:// or https://")),
  });
  if (!address) return;
  const clean = address.trim().replace(/\/+$/, "");
  await saveSetup({ address: clean });
  await moveHost(clean);
}

async function changeEndpoints(): Promise<void> {
  const fromCode = tx("Your code");
  const fromDocument = tx("An OpenAPI document");
  const listed = tx("A list in http/api.json, written by Claude");
  const chosen = await chooseItem({
    title: tx("Where the endpoints come from"),
    items: [fromCode, fromDocument, ...(maybeAgentsService() ? [listed] : [])],
  });
  if (chosen === fromCode) await saveSetup({ endpoints: undefined });
  else if (chosen === fromDocument) await chooseDocument(true);
  else if (chosen === listed)
    await tellChat(
      projectContext(),
      `List this project's HTTP endpoints in ${setupPath()} under "endpoints", as {"route": "GET /orders/{id}", "handler": "src/orders.py:31"}. Keep its other keys.`,
    );
}

async function chooseDatabase(): Promise<void> {
  const sources = await call(commands.dbSources());
  const add = tx("Add a data source…");
  if (!sources.length) return toolWindowService().show("database", true);
  const chosen = await chooseItem({ title: tx("The API's database"), items: [...sources.map((s) => s.name), add] });
  if (chosen === add) toolWindowService().show("database", true);
  else if (chosen) await saveSetup({ database: chosen });
}

async function chooseExample(): Promise<void> {
  const { dir, root, setup } = useApi.getState();
  const path = await pickFile({ title: tx("Choose a test to use as the example"), defaultPath: root ?? undefined });
  if (typeof path !== "string") return;
  await saveSetup({ tests: { ...setup?.tests, example: relativeFrom(dir, path) } });
  await lookAgain();
}

const SET_UP_TRACE =
  "Make this API's log name each request, so the IDE can show a request's SQL and log lines: every log line (and the SQL its data layer logs) must carry the W3C trace id of the request it belongs to, " +
  "taken from the incoming traceparent header. Use what the framework has for it, change configuration rather than code where that is enough, and don't log parameter values. Then restart the API and check it with send_request.";

export async function change(part: Part): Promise<void> {
  switch (part.id) {
    case "endpoints":
      return changeEndpoints();
    case "address":
      return changeAddress();
    case "openapi":
      return chooseDocument(false);
    case "signIn":
      return openProfiles();
    case "reload": {
      const config = webConfig();
      return executeActionOrThrow("run.editConfigs", config?.id);
    }
    case "trace":
      if (part.action === "Set Up") return tellChat(projectContext(), SET_UP_TRACE);
      if (part.action === "Look Again") return lookAgain();
      if (part.action === "Change") return void (await editorService().openFile(setupPath(), { focus: true }));
      return restart();
    case "database":
      return chooseDatabase();
    case "tests":
      return chooseExample();
  }
}

/** Started again from here, the API reports its SQL and log. */
export async function restart(): Promise<void> {
  if (!webConfig()) return changeAddress();
  await launchApi();
  await startApi();
}

/** Another API of the same project: its own folder, setup and flows. */
export async function addAnother(): Promise<void> {
  const { root, apis, dir } = useApi.getState();
  if (!root) return;
  const known = new Set([...apis, dir]);
  const folder = await pickFile({ title: tx("Choose the other API's folder"), directory: true, defaultPath: root });
  if (typeof folder !== "string") return;
  const own = `${folder.replace(/\/$/, "")}/${FOLDER}`;
  if (known.has(own)) throw new Error(tx("That API is here already."));
  const now = webConfig();
  const others = useWebRunConfigs.getState().configs.filter((c) => c.name !== now?.name);
  const config =
    others.length > 1
      ? await chooseItem({ title: tx("What starts it?"), items: others.map((c) => c.name) })
      : others[0]?.name;
  // Two setups tell the APIs apart, so the first one gets a file too.
  if (!apis.includes(dir))
    await saveSetup(now ? { runConfiguration: now.name } : { address: useApi.getState().address ?? undefined });
  await addApi(own, config ? { runConfiguration: config } : {});
  await findAddress();
}

export const nameOfApi = (dir: string): string => {
  const s = useApi.getState();
  return dir === s.dir
    ? apiName(webConfig(), s.address)
    : relativePath(s.root ?? "", dir.replace(/\/[^/]+$/, "")) || apiName(null, null);
};
