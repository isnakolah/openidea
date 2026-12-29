/** Starting a result, and taking it from the member that drives it. */
import { executeAction, executeActionOrThrow, getAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { commands, type RunConfig } from "@/platform/ipc";
import { runConfigurationChecks, useBrowserPages, useWebRunConfigs } from "@/workbench/contributions";
import { act, loadTask, refused, useFactory } from "../store";
import { lookAt, ofProject, useBrowserView, type Look, type Shown } from "./browserModel";
import { openWorkView } from "./workViews";

/** How long a result may take to serve its first page before the view stops waiting for it. */
const STARTED_MS = 90_000;

export function look(): Look | null {
  const { factory, details } = useFactory.getState();
  if (!factory) return null;
  const { service: pages } = useBrowserPages.getState();
  return lookAt({ factory, details, web: useWebRunConfigs.getState().configs, pages, view: useBrowserView.getState() });
}

/** `compared`: the quick task whose copy this is looked at beside. */
export function choose(shown: Shown, compared: number | null = null) {
  const project = useFactory.getState().factory?.projectId ?? null;
  useBrowserView.setState({ project, chosen: shown, compared });
}

export async function watch(shown: Shown | null) {
  if (shown !== null) choose(shown);
  await openWorkView("browser");
}

/** Shows one of the two copies of a quick task's product: its own, or the main checkout's. */
export async function compare(task: number, shown: Shown): Promise<void> {
  if (look()?.running.includes(shown)) choose(shown, task);
  else await start(shown, task);
}

/** What this window runs for a task: the folder and the configuration. */
const started = new Map<number, { place: string; config: string }>();

async function runThere(task: number, config: RunConfig | undefined, onExit?: () => void): Promise<void> {
  const { workspace } = await loadTask(task);
  if (!workspace.path || !config) throw new Error(tx("Its worktree is not there any more."));
  started.set(task, { place: workspace.path, config: config.id });
  await executeActionOrThrow("run.runConfig", { config, place: workspace.path, onExit });
}

/** Runs a product without a page from the task's folder. */
export async function startThere(task: number, config: RunConfig): Promise<void> {
  try {
    await runThere(task, config);
  } catch (e) {
    refused("The result did not start", e);
  }
}

/** Stops what this window started for `task`; what an agent runs there is not touched. */
export async function stopStarted(task: number): Promise<void> {
  const own = started.get(task);
  if (!own) return;
  started.delete(task);
  try {
    const runs = (await commands.runList()).filter(
      (r) => r.running && r.root === own.place && r.configId === own.config,
    );
    await Promise.all(runs.map((r) => executeAction("run.stopProcess", r.id)));
  } catch {
    // Nothing runs that can be read: the host stops what is left in the folder it takes away.
  }
}

let turn = 0;

/** Runs the result of a task in its worktree, or the merged one in the project, without opening a tab. */
export async function start(shown: Shown, compared: number | null = null): Promise<void> {
  const configs = ofProject(useWebRunConfigs.getState().configs);
  const web = configs.find((c) => c.running) ?? configs[0];
  if (!web) return;
  const mine = ++turn;
  const done = () => turn === mine && useBrowserView.setState({ starting: null });
  choose(shown, compared);
  useBrowserView.setState({ starting: shown });
  setTimeout(done, STARTED_MS);
  try {
    if (shown === "merged") {
      await executeActionOrThrow("run.startInBackground", { id: web.id });
      return;
    }
    const config = runConfigurationChecks()
      ?.configurations()
      .find((c) => c.id === web.id);
    // The factory's own browser shows it.
    const own = config && { ...config, params: { ...config.params, opensIn: "none" } };
    // Refused, or over before it served a page: nothing to wait for.
    await runThere(shown, own, () => void done());
  } catch (e) {
    done();
    refused("The result did not start", e);
  }
}

/** The member stops at its next step and the page is the person's, or the other way round. */
export async function hold(on: boolean): Promise<void> {
  const now = look();
  if (!now?.driver || now.held === on) return;
  const receipt = await act({ type: "holdMember", member: now.driver.name, hold: on });
  const { service } = useBrowserPages.getState();
  if (receipt && now.page) service?.drive(now.page, on ? "person" : "agent");
}

export function history(op: "back" | "forward" | "reload") {
  const page = look()?.page;
  if (page) useBrowserPages.getState().service?.history(page, op);
}

export async function openInBrowser(): Promise<void> {
  const now = look();
  if (now?.page) await useBrowserPages.getState().service?.show(now.page);
  else if (now?.url) await executeAction("browser.openUrl", { url: now.url });
}

/** The tab where a product that is no web page runs, when there is one. */
export function openPlace(surface: string): (() => void) | null {
  if (getAction(`${surface}.place`)) return () => void executeAction(`${surface}.place`, { task: null });
  const window = `toolwindow.${surface}`;
  return getAction(window) ? () => void executeAction(window) : null;
}
