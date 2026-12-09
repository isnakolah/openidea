/**
 * Jira: Settings › Version Control › Jira for the site and its personal access token, the
 * `ticket` card of the agent chat (Start task), the actions that move a ticket (only from a
 * click), and ticket search for the ticket pickers. Jira is reached through the `jira_*`
 * commands (REST API v2 with the saved token).
 */
import { registerActions } from "@/platform/actions";
import { lazyComponent } from "@/ui";
import {
  registerChatCardRenderer,
  registerSettingsPage,
  registerTicketSearchProvider,
} from "@/workbench/contributions";
import { jiraActions } from "./actions";
import { jiraTicketSearch } from "./search";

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
    registerActions(jiraActions),
    registerTicketSearchProvider(jiraTicketSearch),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
