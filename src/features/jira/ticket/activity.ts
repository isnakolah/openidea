/** The ticket tab's "Latest": the issue's last events from Jira, each in a short sentence. */
import { useEffect, useState } from "react";
import type { JiraActivity } from "@/bindings";
import { tx } from "@/platform/i18n";
import { call, commands, isTauri } from "@/platform/ipc";

/** How many events "Latest" shows. */
export const LATEST_COUNT = 5;

/** `Tim moved it to Review`, `Daniel commented: Looks good`. */
export function activityText(e: JiraActivity): string {
  const who = e.author ?? tx("Someone");
  const to = e.to ?? "";
  const from = e.from ?? "";
  switch (e.kind) {
    case "status":
      return tx`${who} moved it to ${to}`;
    case "assignee":
      return e.to ? tx`${who} assigned it to ${to}` : tx`${who} unassigned it`;
    case "fixVersion":
      return e.to ? tx`${who} set the fix version to ${to}` : tx`${who} removed the fix version`;
    case "sprint":
      return e.to ? tx`${who} moved it to sprint ${to}` : tx`${who} took it out of the sprint`;
    case "description":
      return tx`${who} edited the description`;
    case "criteria":
      return tx`${who} edited the acceptance criteria`;
    case "comment": {
      const text = e.text ?? "";
      return text ? tx`${who} commented: ${text}` : tx`${who} commented`;
    }
    case "priority":
      return e.to ? tx`${who} set the priority to ${to}` : tx`${who} removed the priority`;
    case "created":
      return tx`${who} created it`;
    case "attachment":
      return e.to ? tx`${who} attached ${to}` : tx`${who} removed the attachment ${from}`;
    case "link":
      return e.to ? tx`${who} linked it to ${to}` : tx`${who} removed the link to ${from}`;
    default:
      return e.kind satisfies never;
  }
}

/** The ticket's latest events, read again when `revision` changes; null until read or when Jira can't be reached. */
export function useTicketActivity(key: string | null, revision: unknown): JiraActivity[] | null {
  const [state, setState] = useState<{ key: string; events: JiraActivity[] } | null>(null);
  useEffect(() => {
    if (!key || !isTauri()) return;
    let live = true;
    call(commands.jiraActivity(null, key, LATEST_COUNT))
      .then((events) => live && setState({ key, events }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [key, revision]);
  return state && state.key === key ? state.events : null;
}
