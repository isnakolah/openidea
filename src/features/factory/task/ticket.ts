/** Going to a Jira ticket's page, and what the person does with the ticket on the board. */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { editorService, notifications, searchEndpoints } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { cardOfTicket } from "../shared/ticketSummary";
import { act, refused, useFactory } from "../store";
import { goBack, openTask } from "./open";

/** The page of a ticket that has no card of its own: the team works on it, or it is not on the board. */
export const TICKET_KIND = "factory.ticket";

export interface TicketTab {
  key: string;
}

export async function openTicket(key: string): Promise<void> {
  const { factory } = useFactory.getState();
  const card = factory && cardOfTicket(factory, key);
  if (card) return openTask(card.id);
  const data: TicketTab = { key };
  await editorService().openInput({ kind: TICKET_KIND, key: `${TICKET_KIND}:${key}`, data });
}

/** The ticket becomes the team's task, and its page is that task's now. */
export async function handOver(task: number): Promise<void> {
  if (await act({ type: "handToTeam", task })) await openTask(task);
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
    await act({ type: "takeBack", task });
  };
  notifications().notify({
    level: "info",
    title: tx`You no longer follow ${key}.`,
    userInitiated: true,
    system: false,
    actions: [{ label: tx("Undo"), run: () => void follow() }],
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
