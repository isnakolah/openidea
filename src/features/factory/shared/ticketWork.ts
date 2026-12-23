/** Work on a Jira ticket that was done outside the team, as the host found and linked it. */
import { executeAction } from "@/platform/actions";
import { t, tx } from "@/platform/i18n";
import type { FactorySnapshot, TicketWork } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";

const NONE: readonly TicketWork[] = [];

/** What is linked to ticket `key`: conversations, branches, commits, pull requests, each the newest first. */
export const workOn = (factory: FactorySnapshot | null | undefined, key: string): readonly TicketWork[] =>
  factory?.tickets?.find((n) => n.key === key)?.work ?? NONE;

function kindOf({ kind, count }: TicketWork): string {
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

export function openWork({ kind, target, outside, url }: TicketWork): void {
  if (kind === "conversation")
    // One held in another app is brought in first.
    void (outside ? executeAction("agents.importSessions") : executeAction("agents.openTask", target));
  else if (kind === "branch") void executeAction("vcs.showLog", { branch: target });
  else if (kind === "commits") void executeAction("vcs.showCommit", target);
  else if (url) void openExternalUrl(url);
}

/** The few words a card has room for: who is at it now, else how much there is. */
export function workInShort(work: readonly TicketWork[]): string | null {
  if (work.length === 0) return null;
  const busy = work.find((w) => w.state === "working")?.who;
  return busy ? tx`${busy} is on it` : t("factory.ticketWork.linked", { count: work.length });
}
