import { executeAction, registerActions } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { BOARD } from "../board/tabs";
import { taskName } from "../shared/names";
import { trackerOf } from "../shared/trackers";
import {
  maybeEditorService,
  notifications,
  provideProjectFactories,
  registerEditorKind,
  registerOverlay,
  registerStatusItem,
} from "@/workbench/contributions";
import { useFactory } from "../store";
import { NewFactoryOverlay } from "./NewFactory";
import { continueWish, keepWish, showNewProject } from "./newProject";
import { installOpenForNewProject } from "./openInParent";
import { registerFactoryKind } from "./kind";
import { SetupStatus } from "./SetupStatus";
import { MissingRunner, runnerTask } from "./MissingRunner";
import { projectFactories } from "./projectFactories";
import { followEnable } from "./page/enable";
import { leaveSourceOut, readSourceAgain } from "./plan/corrections";
import { SetupTab } from "./SetupTab";
import { isUnaccepted, startSetupStore, useSetup } from "./store";
import { followTab, SETUP_TAB } from "./tabFollows";
import { dropTab } from "./wanted";

const READY = "factory.setup.ready";

/** A project made from an idea has a review of its own; an existing one is set up on the Work tab. */
const hasReview = () => {
  const { setup } = useSetup.getState();
  return isUnaccepted(setup) && setup.idea !== null;
};

/** The task asked for, else the first card held for want of a runner. */
function runnerFor(arg: unknown): number | null {
  const task = (arg as { task?: unknown } | undefined)?.task;
  if (typeof task === "number") return task;
  return useFactory.getState().factory?.cards.find((c) => c.hold?.reason === "missingRunner")?.id ?? null;
}

export function activateSetup(): () => void {
  const disposers = [
    registerEditorKind({
      kind: "factory.setup",
      component: SetupTab,
      title: () => tx("Factory setup"),
      icon: () => "hot-reload",
      restorable: true,
      onClose: dropTab,
    }),
    registerEditorKind({
      kind: "factory.runner",
      component: MissingRunner,
      title: (input) => tx`Runner for ${taskName(runnerTask(input) ?? 0)}`,
      icon: () => "warning",
    }),
    registerOverlay({ id: "factory.setup.new", component: NewFactoryOverlay }),
    registerFactoryKind(),
    installOpenForNewProject(keepWish, continueWish),
    registerStatusItem({ id: "factory.setup", align: "left", priority: 60, component: SetupStatus }),
    provideProjectFactories(projectFactories),
    registerActions([
      {
        id: "factory.setup.new",
        title: "New Factory Project…",
        description: "Say what you want built. A team of agents plans, builds and tests it.",
        category: "Software Factory",
        icon: "plus",
        keywords: ["software factory", "new project", "idea", "agents", "team"],
        // `{ idea }`: what was typed on Welcome or in the project dropdown.
        run: ({ arg }) => showNewProject((arg as { idea?: string } | undefined)?.idea),
      },
      {
        id: "factory.setup.open",
        title: "Open the Review",
        description: "The review of the project you described, before its team starts",
        category: "Software Factory",
        when: "projectOpen",
        enabled: hasReview,
        run: async () => void (await maybeEditorService()?.openInput(SETUP_TAB, { preview: false })),
      },
      {
        id: "factory.setup.runner",
        title: "Show Checks That Could Not Run",
        category: "Software Factory",
        keywords: ["runner", "missing", "tool", "proof pending"],
        when: "projectOpen",
        enabled: ({ arg }) => runnerFor(arg) !== null,
        run: async ({ arg }) => {
          const task = runnerFor(arg);
          if (task === null) return;
          await maybeEditorService()?.openInput(
            { kind: "factory.runner", key: `factory.runner:${task}`, data: { task } },
            { preview: false },
          );
        },
      },
      {
        id: "factory.setup.source.leaveOut",
        title: "Leave a Tracker Out of the Factory",
        category: "Software Factory",
        // `{ source }`: the id of a tracker.
        hidden: true,
        when: "projectOpen",
        enabled: ({ arg }) => isUnaccepted(useSetup.getState().setup) && trackerOf(arg) !== null,
        run: ({ arg }) => leaveSourceOut(trackerOf(arg)!),
      },
      {
        id: "factory.setup.source.bringBack",
        title: "Read a Tracker That Was Left Out Again",
        category: "Software Factory",
        hidden: true,
        when: "projectOpen",
        enabled: ({ arg }) => isUnaccepted(useSetup.getState().setup) && trackerOf(arg) !== null,
        run: ({ arg }) => readSourceAgain(trackerOf(arg)!),
      },
      {
        id: "factory.setup.later",
        title: "Decide on the Factory Later",
        hidden: true,
        run: async () => {
          await maybeEditorService()?.closeInput?.(SETUP_TAB.key);
          notifications().notify({
            level: "info",
            title: "The review is saved.",
            body: "Nothing was started. Open it again from the status bar.",
            key: READY,
            system: false,
            userInitiated: true,
          });
        },
      },
      {
        id: "factory.setup.started",
        title: "Show the New Factory",
        hidden: true,
        run: async () => {
          // First the board, then the setup goes: the area is never without a page in between.
          await executeAction("factory.board.open");
          await maybeEditorService()?.closeInput?.(SETUP_TAB.key);
          await executeAction("factory.lead.open");
        },
      },
    ]),
    followEnable(),
    startSetupStore(),
    followTab(),
    useProject.subscribe((s, before) => {
      if (s.project && s.project.root !== before.project?.root) void continueWish();
    }),
    useSetup.subscribe((s, before) => {
      // Told only when it finished while nobody was watching the tab.
      if (!before.setup?.reading || !s.setup || s.setup.reading || s.stopped || s.setup.stopped) return;
      if (maybeEditorService()?.activeInput?.()?.key === BOARD || s.setup.idea !== null || s.setup.error) return;
      notifications().notify({
        level: "info",
        title: "The factory's plan is ready.",
        key: READY,
        actions: [{ label: "Open the Board", run: () => void executeAction("factory.board.open") }],
      });
    }),
  ];
  void continueWish();
  return () => disposers.reverse().forEach((d) => d());
}
