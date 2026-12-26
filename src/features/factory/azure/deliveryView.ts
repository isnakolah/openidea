/**
 * The Delivery view of a task's page: there for a task whose pull request is merged, once Azure and
 * Azure DevOps are set up. Its tab says the furthest environment the change reached, in red where
 * it fails.
 */
import { createElement } from "react";
import type { TaskDetail } from "@/platform/ipc";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { lazyComponent } from "@/ui";
import { registerTaskSubView } from "../task/taskViews";
import { chipOf, mergedPullRequest, type DeliveryChip } from "./delivery";
import { deliveryReady, touchDelivery, useDeliveries } from "./deliveryStore";
import { useAzure } from "./store";

const DeliveryPage = lazyComponent(() => import("./DeliveryPage").then((m) => m.DeliveryPage));

/** The chip of the task's change; `undefined` where the view has nothing to show, `null` while it is not known. */
function chipOfTask(detail: TaskDetail): DeliveryChip | null | undefined {
  if (!deliveryReady()) return undefined;
  const pr = mergedPullRequest(detail.card);
  if (!pr) return undefined;
  const read = useDeliveries.getState().byPr[pr.id];
  if (!read) touchDelivery(pr);
  return read?.delivery ? chipOf(read.delivery) : null;
}

/** The tab's small text: where the change got to. */
function deliveryCount(detail: TaskDetail): string | null {
  const chip = chipOfTask(detail);
  if (chip === undefined) return null;
  return chip && !chip.before && chip.state !== "notYet" ? chip.env : "";
}

const deliveryFailed = (detail: TaskDetail): boolean => chipOfTask(detail)?.state === "failing";

export function registerDeliveryView(): () => void {
  // The tabs ask when they draw; a new entry draws them again when what they say changed.
  const register = () =>
    registerTaskSubView({
      id: "delivery",
      count: deliveryCount,
      failed: deliveryFailed,
      render: ({ detail }) => createElement(DeliveryPage, { detail }),
    });
  let unregister = register();
  const again = () => {
    unregister = register();
  };
  const offs = [
    useDeliveries.subscribe((s, before) => s.byPr !== before.byPr && again()),
    useAzure.subscribe((s, before) => s.config !== before.config && again()),
    useProjectWorkflow.subscribe((s, before) => s.workflow !== before.workflow && again()),
  ];
  return () => {
    offs.forEach((off) => off());
    unregister();
  };
}
