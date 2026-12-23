/**
 * What other features ask of API testing, through its hidden actions: running or debugging a flow
 * of any checkout of the project, its handler, and its database. Paths are absolute.
 */
import { tx } from "@/platform/i18n";
import type { HttpRunResult } from "@/platform/ipc";
import { editorService, maybeDatabaseService, notifications } from "@/workbench/contributions";
import { debugFlowStep, handlerOf } from "./debug";
import { readText } from "./files";
import { shortUrl } from "./form";
import { openSetup } from "./open";
import { loadApi, useApi, webConfig } from "./project";
import { apiSource } from "./rows";
import { answers, runFlow, startApi } from "./send";

export interface AskedRun {
  path: string;
  /** The request to start at, with the values the last run left. */
  from?: number | null;
  env?: string | null;
  /** Where the API of the flow's own checkout answers, over what its files say. */
  address?: string | null;
  onResult?: (result: HttpRunResult) => void;
}

const isHere = (path: string) => {
  const { root } = useApi.getState();
  return !!root && path.startsWith(`${root}/`);
};

export async function runAskedFlow({ path, from, env, address, onResult }: AskedRun): Promise<void> {
  const text = await readText(path);
  if (text === null) throw new Error(tx`There is no file ${path}`);
  // The project's own API is started first; another checkout's is not this window's to start.
  const own = useApi.getState().address ?? webConfig()?.url;
  if (!address && isHere(path) && webConfig() && own && !(await answers(own))) await startApi();
  const result = await runFlow(path, {
    text,
    from: from ?? undefined,
    env: env ?? undefined,
    address: address ?? undefined,
  });
  onResult?.(result);
}

export interface AskedDebug {
  path: string;
  /** 0-based, in the flow's own steps. */
  step: number;
  /** Stop on this line (0-based) instead of the handler's first statement. */
  stop?: { path: string; line: number } | null;
}

export async function debugAskedStep({ path, step, stop }: AskedDebug): Promise<void> {
  const known = () => [...useApi.getState().flows, ...useApi.getState().files].some((f) => f.path === path);
  // A window that has just opened has not read its flows yet.
  if (!known()) await loadApi();
  if (!known()) throw new Error(tx`There is no file ${path}`);
  await debugFlowStep(path, step, stop);
}

export interface AskedHandler {
  method: string;
  url: string;
  /** The checkout to open it in, when it is not this window's. */
  root?: string | null;
}

export async function openAskedHandler({ method, url, root }: AskedHandler): Promise<void> {
  const handler = await handlerOf(method, url);
  if (!handler) {
    const route = shortUrl(url).replace(/\{\{\s*([\w.-]+)\s*\}\}/g, "{$1}");
    throw new Error(tx`Nothing in the code answers ${method} ${route}`);
  }
  const own = useApi.getState().root;
  const path = root && own && handler.path.startsWith(`${own}/`) ? root + handler.path.slice(own.length) : handler.path;
  await editorService().openFile(path, { selection: { line: handler.line, col: 0 }, focus: true });
}

/** `sql` in a console of the API's database, not run; API Setup, saying why, when it names no database here. */
export async function openAskedConsole({ sql }: { sql: string }): Promise<void> {
  if (!useApi.getState().loaded) await loadApi();
  const source = await apiSource(useApi.getState().setup?.database);
  const database = maybeDatabaseService();
  if (!source?.id || !database) {
    notifications().notify({
      level: "info",
      title: tx("Choose the API's database first"),
      body: tx("The console opens on the database that API Setup names."),
      key: "api-console",
    });
    return openSetup();
  }
  await database.openConsoleWith(source.id, sql);
}
