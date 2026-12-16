import { lazyComponent } from "@/ui";
import { registerSettingsPages } from "@/workbench/contributions";

/** The API Flows page (also used by the Settings window). */
export function activateSettingsPages(): () => void {
  return registerSettingsPages([
    {
      id: "tools.apiFlows",
      title: "API Flows",
      group: "Tools",
      order: 530,
      keywords: ["http", "endpoint", "flow", "test", "agent", "commit"],
      component: lazyComponent(() => import("./api/ui/SettingsPage").then((m) => m.FlowSettingsPage)),
    },
  ]);
}
