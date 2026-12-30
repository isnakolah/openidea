/**
 * The workflow of a project: `/?factory=WorkflowQuick` in the setup head, `WorkflowOpen` with its dialog,
 * `WorkflowTeam` on the Team page and `WorkflowLimit` with what a quick task may take.
 */
import { executeAction } from "@/platform/actions";
import type { Delegation, WorkSteps } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { useToolWindowLayout } from "@/workbench/toolwindows/store";
import { setNow } from "../../shared/format";
import type { Scene, Scenes } from "../current";
import { factoryAnswers, ordersFactory } from "../factory";
import { sevenDays } from "../health";
import { at } from "../people";
import { ALL_READ } from "../setupPlan";
import { setupWay } from "../setupWay";

const NOW = "14:02";

const QUICK: WorkSteps = { checks: false, commits: false, test: false };
const FULL: WorkSteps = { checks: true, commits: true, test: true };

const quick: Partial<Delegation> = { steps: QUICK, autoLand: false, landing: { type: "merge" } };
const withChecks: Partial<Delegation> = { ...quick, steps: FULL };
const byPull: Partial<Delegation> = { steps: FULL, autoLand: true, landing: { type: "pullRequest", target: null } };

/** Loaded on demand: the store reads the sample. */
const setupStore = () => import("../../setup/store");

/** The plan with this workflow, and its dialog when it is `open`. */
function inSetup(workflow: Partial<Delegation>, open = false): Scene {
  setNow(at(NOW));
  const { goOn: _, ...way } = setupWay("whole", ALL_READ);
  const setup = way.setup!;
  setup.delegation = { ...setup.delegation, ...workflow };
  return {
    ...way,
    tasks: {},
    hosts: [setup.host],
    dark: true,
    open: async () => {
      setNow(at(NOW));
      const { project } = useProject.getState();
      if (project) useProject.setState({ project: { ...project, name: "orders", displayName: "orders" } });
      useToolWindowLayout.setState((s) => ({ sizes: { ...s.sizes, right: 380 } }));
      const [{ loadSetup, useSetup }, { BOARD, openTab }] = await Promise.all([
        setupStore(),
        import("../../board/tabs"),
      ]);
      await loadSetup();
      await openTab(BOARD);
      toolWindowService().show(AGENTS_WINDOW, false);
      if (!open) return;
      const until = performance.now() + 2000;
      while (!document.querySelector("[data-fact=workflow]") && performance.now() < until)
        // oxlint-disable-next-line no-await-in-loop -- polls until the page has drawn it
        await new Promise((next) => setTimeout(next, 16));
      useSetup.setState({ open: { fact: "workflow" } });
    },
  };
}

/** A page of the Factory view with this workflow. */
function inFactory(workflow: Partial<Delegation>, page: "team" | "limits", edit = false): Scene {
  setNow(at(NOW));
  const health = sevenDays();
  const factory = ordersFactory(health);
  return {
    factory: { ...factory, delegation: { ...factory.delegation, ...workflow } },
    health,
    answers: factoryAnswers,
    dark: true,
    open: async () => {
      setNow(at(NOW));
      await executeAction("factory.board.open");
      await executeAction("factory.health.open");
      const { openSection, useSection } = await import("../../manage/state");
      await openSection(page);
      if (edit) useSection.setState({ editing: page });
    },
  };
}

export const workflowScenes: Scenes = {
  WorkflowQuick: () => inSetup(quick),
  WorkflowOpen: () => inSetup(quick, true),
  WorkflowOpenChecks: () => inSetup(withChecks, true),
  WorkflowPulls: () => inSetup(byPull),
  WorkflowTicket: () => inSetup(byPull, true),
  WorkflowTeam: () => inFactory(quick, "team"),
  WorkflowTeamChecks: () => inFactory(withChecks, "team"),
  WorkflowTeamPulls: () => inFactory(byPull, "team"),
  WorkflowTeamEdit: () => inFactory(quick, "team", true),
  WorkflowLimit: () => inFactory(quick, "limits"),
  WorkflowLimitEdit: () => inFactory(quick, "limits", true),
};
