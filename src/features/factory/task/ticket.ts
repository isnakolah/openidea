/** Going to a Jira ticket's page, and what the person does with the ticket on the board. */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { editorService, notifications, searchEndpoints } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { cardOfTicket } from "../shared/ticketSummary";
import { act, refreshFactory, refused, useFactory } from "../store";
import { knownTicket, readTicket, rememberTicket } from "./jira";
import { goBack, openTask, showTab } from "./open";

/** The page of a ticket that has no card of its own: the team works on it, or it is not on the board. */
export const TICKET_KIND = "factory.ticket";

export interface TicketTab {
  key: string;
}

/** What a tab with a ticket is called: "CRT-820 Guests can cancel an order", once its title is known. */
export function ticketTitle(key: string, title?: string): string {
  const known = title ?? knownTicket(key)?.summary;
  return known ? `${key} ${known}` : key;
}

export async function openTicket(key: string): Promise<void> {
  if (!useFactory.getState().factory) await refreshFactory();
  const { factory } = useFactory.getState();
  const card = factory && cardOfTicket(factory, key);
  if (card) return openTask(card.id);
  const data: TicketTab = { key };
  await editorService().openInput({ kind: TICKET_KIND, key: `${TICKET_KIND}:${key}`, data });
}

/** The ticket becomes the team's task, and its page is that task's now, with the keyboard on it. */
export async function handOver(task: number): Promise<void> {
  if (!(await act({ type: "handToTeam", task }))) return;
  await openTask(task);
  await showTab({ task, view: "place" }, true);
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
      title: moved ? tx`Moved ${key} to ${status}` : tx`${key} already has the status ${status}`,
      userInitiated: true,
      system: false,
      actions: back ? [{ label: tx("Undo"), undo: true, run: () => void moveTicketTo(key, from) }] : undefined,
    });
  } catch (e) {
    refused(tx`${key} did not move in Jira`, e);
  }
}

/** Takes the person off the ticket's watchers in Jira, and its card off the board. */
export async function stopFollowing(key: string, task: number): Promise<void> {
  try {
    await factoryClient().ticketWatch(key, false);
  } catch (e) {
    return refused(tx`You still follow ${key}`, e);
  }
  if (!(await act({ type: "setAside", task, reason: tx("You no longer follow it.") }))) return;
  await goBack();
  const follow = async () => {
    try {
      await factoryClient().ticketWatch(key, true);
    } catch (e) {
      return refused(tx`You don't follow ${key}`, e);
    }
    // It comes back where it was; Jira may have moved it since.
    if (await act({ type: "takeBack", task }))
      await factoryClient()
        .refreshSources(null)
        .catch(() => undefined);
  };
  notifications().notify({
    level: "info",
    title: tx`You no longer follow ${key}.`,
    userInitiated: true,
    system: false,
    actions: [{ label: tx("Undo"), undo: true, run: () => void follow() }],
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
