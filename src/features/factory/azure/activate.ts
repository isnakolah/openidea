/**
 * The Azure view of Work, its actions, and the dialog that asks before any change. The view's tab
 * has a dot while something fails or waits for the person. It is there for a project with
 * `.openidea/azure.toml`, or with Azure DevOps in its workflow (so that the first run can be made).
 * Also the board's part: where merged changes run (cards, band, a task's Delivery tab) and what
 * Azure has waiting for the person.
 */
import { createElement } from "react";
import { registerActions } from "@/platform/actions";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { lazyComponent } from "@/ui";
import { registerOverlay } from "@/workbench/contributions";
import { openWorkView, registerWorkView } from "../board/workViews";
import { startDelivery } from "./deliveryStore";
import { registerDeliveryView } from "./deliveryView";
import { startIncidents } from "./incident/store";
import { ConfirmHost } from "./parts/Confirm";
import { azureNews, go, refreshAll, startAzureStore, togglePause, useAzure } from "./store";
import { provideAzureWaits } from "./waits";

const AzureView = lazyComponent(() => import("./AzureView").then((m) => m.AzureView));

const CATEGORY = "Software Factory";
const WHEN = "factoryOpen";

/** The project has Azure settings, or Azure DevOps in its workflow: the view is there. */
const azureShown = (): boolean => !!useAzure.getState().config || !!useProjectWorkflow.getState().workflow?.azureDevops;

export function activateAzure(): () => void {
  // The tab row asks for the dot when it draws; a new entry makes it draw again when the news changed.
  const register = () =>
    registerWorkView({
      id: "azure",
      dot: () => azureNews(useAzure.getState()),
      render: () => createElement(AzureView),
    });
  let unregister: (() => void) | null = null;
  let news: string | null = null;
  const follow = () => {
    if (!azureShown()) {
      unregister?.();
      unregister = null;
      return;
    }
    const now = azureNews(useAzure.getState());
    if (unregister && now === news) return;
    news = now;
    unregister = register();
  };
  follow();
  const disposers = [
    startAzureStore(),
    startDelivery(),
    startIncidents(),
    useAzure.subscribe(follow),
    useProjectWorkflow.subscribe(follow),
    provideAzureWaits(),
    registerDeliveryView(),
    registerOverlay({ id: "factory.azure.confirm", component: ConfirmHost }),
    registerActions([
      {
        id: "factory.azure.open",
        title: "Show Azure",
        description: "The system as it runs in Azure, in the Azure view of Work",
        category: CATEGORY,
        when: WHEN,
        keywords: ["azure", "cloud", "environments", "container apps", "alerts", "pipelines", "cost"],
        enabled: azureShown,
        run: () => openWorkView("azure"),
      },
      {
        id: "factory.azure.settings",
        title: "Azure Settings",
        category: CATEGORY,
        icon: "settings",
        when: WHEN,
        keywords: ["subscription", "resource groups", "azure.toml"],
        enabled: azureShown,
        run: async () => {
          go({ tab: "settings" });
          await openWorkView("azure");
        },
      },
      {
        id: "factory.azure.pause",
        title: "Pause Reading Azure",
        category: CATEGORY,
        when: WHEN,
        toggled: () => useAzure.getState().paused,
        run: togglePause,
      },
      {
        id: "factory.azure.refresh",
        title: "Read Azure Again",
        category: CATEGORY,
        icon: "refresh",
        when: WHEN,
        enabled: () => !!useAzure.getState().config,
        run: refreshAll,
      },
    ]),
  ];
  return () => {
    disposers.reverse().forEach((d) => d());
    unregister?.();
  };
}
