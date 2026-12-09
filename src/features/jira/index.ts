/**
 * Jira: Settings › Version Control › Jira for the site and its personal access token, the
 * `ticket` card of the agent chat (Start task), the actions that move a ticket (only from a
 * click), ticket search for the ticket pickers, and the ticket tab (`jira.ticket`) that shows an
 * issue in the editor for @Claude comments and local edits until "Update in Jira". Jira is
 * reached through the `jira_*` commands (REST API v2 with the saved token).
 */
import { registerActions } from "@/platform/actions";
import { lazyComponent } from "@/ui";
import {
  registerChatCardRenderer,
  registerEditorKind,
  registerSettingsPage,
  registerTicketSearchProvider,
} from "@/workbench/contributions";
import { jiraActions } from "./actions";
import { jiraTicketSearch } from "./search";
import { TICKET_KIND } from "./ticket/ticketModel";
import { ticketTabTitle } from "./ticket/ticketTitle";

export function activate(): () => void {
  const disposers = [
    registerSettingsPage({
      id: "vcs.jira",
      title: "Jira",
      order: 11,
      keywords: ["jira", "ticket", "issue", "pat", "personal access token", "token", "keychain"],
      component: lazyComponent(() => import("./settings/JiraSettingsPage").then((m) => m.JiraSettingsPage)),
    }),
    registerChatCardRenderer(
      "ticket",
      lazyComponent(() => import("./ticket/TicketCard").then((m) => m.TicketCard)),
    ),
    registerChatCardRenderer(
      "ticketEdit",
      lazyComponent(() => import("./ticket/TicketEditCard").then((m) => m.TicketEditCard)),
    ),
    registerEditorKind({
      kind: TICKET_KIND,
      restorable: true,
      keepAlive: true,
      component: lazyComponent(() => import("./ticket/TicketTab").then((m) => m.TicketTab)),
      title: ticketTabTitle,
      icon: () => "issue-open",
    }),
    registerActions(jiraActions),
    registerTicketSearchProvider(jiraTicketSearch),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
