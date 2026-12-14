import { lazyComponent } from "@/ui";
import { registerSettingsPage } from "@/workbench/contributions";

export function activateSettingsPages(): () => void {
  return registerSettingsPage({
    id: "vcs.jira",
    title: "Jira",
    order: 11,
    keywords: ["jira", "ticket", "issue", "pat", "personal access token", "token", "keychain"],
    component: lazyComponent(() => import("./settings/JiraSettingsPage").then((m) => m.JiraSettingsPage)),
  });
}
