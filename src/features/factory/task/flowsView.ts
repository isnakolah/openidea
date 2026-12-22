/** Adds the Flows view to a task's page, with its actions and the runs it follows. */
import { createElement } from "react";
import { lazyComponent } from "@/ui";
import { registerFlowActions } from "./flowActions";
import { followFlowRuns } from "./flowRuns";
import { flowCount, flowsFailed } from "./flows";
import { registerTaskSubView } from "./taskViews";

const FlowsPage = lazyComponent(() => import("./FlowsPage").then((m) => m.FlowsPage));

export function activateFlows(): () => void {
  const disposers = [
    followFlowRuns(),
    registerFlowActions(),
    registerTaskSubView({
      id: "flows",
      count: flowCount,
      failed: flowsFailed,
      render: ({ detail }) => createElement(FlowsPage, { detail }),
    }),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
