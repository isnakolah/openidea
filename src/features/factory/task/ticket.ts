/** Going to a Jira ticket's page, and what the person does with the ticket on the board. */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { editorService, notifications, searchEndpoints } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { nameOf, withoutName } from "../shared/names";
import { act, refreshFactory, refused, useFactory } from "../store";
import { knownTicket, readTicket, rememberTicket } from "./jira";
import { openTask, showTab } from "./open";
import { numberOf } from "./pageOf";
import { ticketInput } from "./places";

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
    actions: undo && [{ label: tx("Undo"), undo: true, run: undo }],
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
      actions: back ? [{ label: tx("Undo"), undo: true, run: () => void moveTicketTo(key, from) }] : undefined,
    });
  } catch (e) {
    refused(tx`${key} did not move in Jira`, e);
  }
}

/** The ticket the person stopped following is theirs to follow again; its card comes back where it was. */
export async function follow(key: string, task: number): Promise<void> {
  try {
    await factoryClient().ticketWatch(key, true);
  } catch (e) {
    return refused(tx`You don't follow ${key}`, e);
  }
  // Jira may have moved it since.
  if (await act({ type: "takeBack", task }))
    await factoryClient()
      .refreshSources(null)
      .catch(() => undefined);
}

/** Takes the person off the ticket's watchers in Jira, and its card off the board. The open page stays. */
export async function stopFollowing(key: string, task: number): Promise<void> {
  try {
    await factoryClient().ticketWatch(key, false);
  } catch (e) {
    return refused(tx`You still follow ${key}`, e);
  }
  if (!(await act({ type: "setAside", task, reason: tx("You no longer follow it.") }))) return;
  notifications().notify({
    level: "info",
    title: tx`You no longer follow ${key}.`,
    userInitiated: true,
    system: false,
    actions: [{ label: tx("Undo"), undo: true, run: () => void follow(key, task) }],
  });
}

const shape = (path: string) => path.replace(/\{[^}]*\}/g, "{}").replace(/\/+$/, "");

/** Shows the Endpoints window, and the code of this endpoint when the project has it. */
export async function openEndpoint(method: string, path: string): Promise<void> {
  await executeAction("endpoints.show");
  const all = await searchEndpoints(useProject.getState().project?.root ?? null);
  const found = all.find((e) => e.method.toUpperCase() === method && shape(e.url) === shape(path));
  if (found) await editorService().openFile(found.path, { selection: { line: found.line, col: found.col } });
}

export async function openProjectFile(path: string): Promise<void> {
  const root = useProject.getState().project?.root;
  if (root) await editorService().openFile(`${root}/${path}`);
}

/** Where a tracker is signed in to: Settings › Version Control › Jira. */
export const signInToJira = () => executeAction("file.settings", "vcs.jira");
