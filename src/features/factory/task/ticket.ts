/** Going to a Jira ticket's page, and what the person does with the ticket on the board. */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { editorService, maybeEditorService, notifications, searchEndpoints } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { nameOf, withoutName } from "../shared/names";
import { noFolder } from "../shared/noFolder";
import { repositoryId } from "../shared/repository";
import { folderOfRepository, type RepositoryFolder } from "../shared/repositoryFolder";
import { act, onlyHere, refreshFactory, refused, useFactory } from "../store";
import { knownTicket, readTicket, rememberTicket } from "./jira";
import { openTask, showTab } from "./open";
import { numberOf } from "./pageOf";
import { TASK_KIND, ticketInput, type TaskTab } from "./places";

export { TICKET_KIND, type TicketTab } from "./places";

/** What a tab with a ticket is called: "CRT-820 Guests can cancel an order", once its title is known. */
export function ticketTitle(key: string, title?: string): string {
  const known = title ?? knownTicket(key)?.summary;
  return `${key} ${withoutName(key, known ?? "")}`.trim();
}

/** The one page of ticket `key`: its card's when it has one, else a tab of its own. */
export async function openTicket(key: string): Promise<void> {
  if (!useFactory.getState().factory) await refreshFactory();
  const task = numberOf(useFactory.getState().factory, key);
  if (task !== null) return openTask(task);
  await editorService().openInput(ticketInput(key));
}

const boardCard = (task: number) => useFactory.getState().factory?.cards.find((c) => c.id === task);

/**
 * Takes what was just handed over back from the team, then does `then`. `undefined` once somebody has it, as with
 * work of the person's own whose checks are ready: the engine refuses it from there on.
 */
export function takingBack(task: number, then?: () => void): (() => void) | undefined {
  const card = boardCard(task);
  const has = useFactory.getState().factory?.members.some((m) => m.task === task);
  if (!card || card.state !== "planned" || card.people.length > 0 || has) return undefined;
  return () => void act({ type: "takeFromTeam", task }).then((done) => done && then?.());
}

/**
 * The ticket becomes the team's task. Its page stays where it is and is that task's now, with the keyboard on it.
 * Undo ends on the board, at the ticket's card.
 */
export async function handOver(task: number): Promise<void> {
  const before = boardCard(task);
  if (!(await act({ type: "handToTeam", task }))) return;
  const undo = takingBack(task, () => void executeAction("factory.board.open", { task }));
  await openTask(task);
  await showTab({ task, view: "place" }, true);
  if (!before) return;
  notifications().notify({
    level: "info",
    title: tx`${nameOf(before)} is handed to the team.`,
    userInitiated: true,
    system: false,
    actions: undo && [{ label: tx("Undo"), undo: true, run: onlyHere(undo) }],
  });
}

/** Moves a ticket to status `to` in Jira, with a way back when Jira's workflow has one. */
export async function moveTicketTo(key: string, to: string): Promise<void> {
  const before = knownTicket(key);
  const from = before?.status?.name;
  try {
    const { moved, status, transition } = await factoryClient().ticketMove(key, to);
    if (before) rememberTicket({ ...before, status: transition?.to ?? { name: status, category: null } });
    const [issue] = await Promise.all([readTicket(key), refreshFactory()]);
    const back = moved && from && (!issue || issue.transitions.some((t) => (t.to?.name ?? t.name) === from));
    notifications().notify({
      level: "info",
      title: moved ? tx`Moved ${key} to ${status}.` : tx`${key} already has the status ${status}.`,
      userInitiated: true,
      system: false,
      actions: back
        ? [{ label: tx("Undo"), undo: true, run: onlyHere(() => void moveTicketTo(key, from)) }]
        : undefined,
    });
  } catch (e) {
    refused(tx`${key} did not move in Jira`, e);
  }
}

/** The ticket the person stopped watching is theirs to watch again; its card comes back where it was. */
export async function watch(key: string, task: number): Promise<void> {
  try {
    await factoryClient().ticketWatch(key, true);
  } catch (e) {
    return refused(tx`You don't watch ${key}`, e);
  }
  // Jira may have moved it since.
  if (await act({ type: "takeBack", task }))
    await factoryClient()
      .refreshSources(null)
      .catch(() => undefined);
}

/** Takes the person off the ticket's watchers in Jira, and its card off the board. The open page stays. */
export async function stopWatching(key: string, task: number): Promise<void> {
  try {
    await factoryClient().ticketWatch(key, false);
  } catch (e) {
    return refused(tx`You still watch ${key}`, e);
  }
  if (!(await act({ type: "setAside", task, reason: tx("You no longer watch it.") }))) return;
  notifications().notify({
    level: "info",
    title: tx`You no longer watch ${key}.`,
    userInitiated: true,
    system: false,
    actions: [{ label: tx("Undo"), undo: true, run: onlyHere(() => void watch(key, task)) }],
  });
}

const shape = (path: string) => path.replace(/\{[^}]*\}/g, "{}").replace(/\/+$/, "");

/** The task whose page is in front; a ticket's own page has none. */
function taskInFront(): number | null {
  const at = maybeEditorService()?.activeInput?.();
  return at?.kind === TASK_KIND ? (at.data as TaskTab).task : null;
}

/** The folder of the repository `task` is in; of home for a ticket that is no task. */
function folderOfTask(task: number | null): RepositoryFolder {
  const { factory, details } = useFactory.getState();
  const card = [...(factory?.cards ?? []), ...(factory?.setAside ?? [])].find((c) => c.id === task);
  const placed = card ?? (task === null ? undefined : details.get(task)?.card);
  return folderOfRepository(placed && repositoryId(placed));
}

/**
 * Shows the Endpoints window, and the code of this endpoint when the project has it. That window lists the project's
 * own, so for a task elsewhere only the code is opened.
 */
export async function openEndpoint(method: string, path: string, task = taskInFront()): Promise<void> {
  const { root, name, away } = folderOfTask(task);
  if (away && root === null) return noFolder(name);
  if (!away) await executeAction("endpoints.show");
  const all = await searchEndpoints(root);
  const found = all.find((e) => e.method.toUpperCase() === method && shape(e.url) === shape(path));
  if (found) return editorService().openFile(found.path, { selection: { line: found.line, col: found.col } });
  if (!away) return;
  const endpoint = `${method} ${path}`;
  notifications().notify({
    level: "info",
    title: tx`${endpoint} was not found in the code of ${name}.`,
    userInitiated: true,
    system: false,
  });
}

/** Opens a file of the repository `task` is in, by its path there. */
export async function openProjectFile(path: string, task = taskInFront()): Promise<void> {
  const { root, name, away } = folderOfTask(task);
  if (root) await editorService().openFile(`${root}/${path}`);
  else if (away) noFolder(name);
}

/** Where a tracker is signed in to: Settings › Version Control › Jira. */
export const signInToJira = () => executeAction("file.settings", "vcs.jira");
