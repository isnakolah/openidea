import { lazyComponent } from "@/ui";
import { registerSettingsPage } from "@/workbench/contributions";

export function activateSettingsPages(): () => void {
  return registerSettingsPage({
    id: "vcs.azureDevOps",
    title: "Azure DevOps",
    order: 10,
    keywords: ["azure", "devops", "pull request", "pat", "personal access token", "az", "token"],
    component: lazyComponent(() => import("./settings/AzureDevOpsSettingsPage").then((m) => m.AzureDevOpsSettingsPage)),
  });
}
