/** Starting a result, and taking it from the member that drives it. */
import { executeAction, executeActionOrThrow, getAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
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

export function choose(shown: Shown) {
  const project = useFactory.getState().factory?.projectId ?? null;
  useBrowserView.setState({ project, chosen: shown });
}

export async function watch(shown: Shown | null) {
  if (shown !== null) choose(shown);
  await openWorkView("browser");
}

let turn = 0;

/** Runs the result of a task in its worktree, or the merged one in the project, without opening a tab. */
export async function start(shown: Shown): Promise<void> {
  const configs = ofProject(useWebRunConfigs.getState().configs);
  const web = configs.find((c) => c.running) ?? configs[0];
  if (!web) return;
  const mine = ++turn;
  const done = () => turn === mine && useBrowserView.setState({ starting: null });
  choose(shown);
  useBrowserView.setState({ starting: shown });
  setTimeout(done, STARTED_MS);
  try {
    if (shown === "merged") {
      await executeActionOrThrow("run.startInBackground", { id: web.id });
      return;
    }
    const { workspace } = await loadTask(shown);
    const config = runConfigurationChecks()
      ?.configurations()
      .find((c) => c.id === web.id);
    if (!workspace.path || !config) throw new Error(tx("Its worktree is not there any more."));
    await executeActionOrThrow("run.runConfig", {
      // The factory's own browser shows it.
      config: { ...config, params: { ...config.params, opensIn: "none" } },
      place: workspace.path,
      // Refused, or over before it served a page: nothing to wait for.
      onExit: () => void done(),
    });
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
