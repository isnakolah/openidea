/** Work on a Jira ticket that was done outside the team, as the host found and linked it. */
import { executeAction } from "@/platform/actions";
import { t, tx } from "@/platform/i18n";
import type { FactorySnapshot, TicketWork } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { notifications } from "@/workbench/contributions";
import { act, onlyHere } from "../store";
import { noFolder } from "./noFolder";
import { folderOfRepository } from "./repositoryFolder";
import type { InRepository } from "./repositoryTypes";

const NONE: readonly TicketWork[] = [];

/** What is linked to ticket `key`: conversations, branches, commits, pull requests, each the newest first. */
export const workOn = (factory: FactorySnapshot | null | undefined, key: string): readonly TicketWork[] =>
  factory?.tickets?.find((n) => n.key === key)?.work ?? NONE;

function kindOf({ kind, count }: Pick<TicketWork, "kind" | "count">): string {
  switch (kind) {
    case "conversation":
      return tx("Conversation");
    case "branch":
      return tx("Branch");
    case "commits":
      return t("factory.ticketWork.commits", { count });
    case "pullRequest":
      return tx("Pull request");
  }
}

/** "Conversation · Claude Code · its branch names it". */
export const aboutWork = (work: TicketWork): string =>
  [kindOf(work), work.who, tx(work.why)].filter(Boolean).join(" · ");

/** Its name, which opens it. */
export const nameOfWork = ({ kind, target, title }: TicketWork): string =>
  kind === "pullRequest" ? `${target} ${title}` : title;

/** Shows a commit or the tip of a branch in the Git log of the repository at `root`, which is not the window's own. */
const showInLogOf = (root: string, revision: string) =>
  executeAction("vcs.log.revealBookmark", `git-log:${encodeURIComponent(root)}#${revision}`);

export function openWork({ kind, target, outside, url, repository }: TicketWork & InRepository): void {
  if (kind === "branch" || kind === "commits") {
    const { root, name, away } = folderOfRepository(repository);
    if (away && root === null) return noFolder(name);
    if (away && root !== null) return void showInLogOf(root, target);
  }
  if (kind === "conversation")
    // One held in another app is brought in first.
    void (outside ? executeAction("agents.importSessions") : executeAction("agents.openTask", target));
  else if (kind === "branch") void executeAction("vcs.showLog", { branch: target });
  else if (kind === "commits") void executeAction("vcs.showCommit", target);
  else if (url) void openExternalUrl(url);
}

/** "Take the branch off CRT-806". */
export function takeOffLabel({ kind }: Pick<TicketWork, "kind">, key: string): string {
  switch (kind) {
    case "conversation":
      return tx`Take the conversation off ${key}`;
    case "branch":
      return tx`Take the branch off ${key}`;
    case "commits":
      return tx`Take the commits off ${key}`;
    case "pullRequest":
      return tx`Take the pull request off ${key}`;
  }
}

/** Takes work off the ticket whose card is `task`, with a way back. False when it is still there. */
export async function takeOff({ id, change }: TicketWork, key: string, task: number): Promise<boolean> {
  if (!change || !(await act({ type: "undoChange", change }))) return false;
  notifications().notify({
    level: "info",
    title: tx`Taken off ${key}. It stays off unless new work names the ticket.`,
    userInitiated: true,
    system: false,
    actions: [
      { label: tx("Undo"), undo: true, run: onlyHere(() => void act({ type: "putBackWork", task, work: id })) },
    ],
  });
  return true;
}

/** The few words a card has room for: who is at it now, else how much there is. */
export function workInShort(work: readonly TicketWork[]): string | null {
  if (work.length === 0) return null;
  const busy = work.find((w) => w.state === "working")?.who;
  return busy ? tx`${busy} is on it` : t("factory.ticketWork.linked", { count: work.length });
}
