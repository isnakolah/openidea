import { executeAction, registerActions } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import {
  maybeEditorService,
  notifications,
  registerEditorKind,
  registerOverlay,
  registerStatusItem,
} from "@/workbench/contributions";
import { provideWelcomeBand } from "@/workbench/Welcome";
import { useFactory } from "../store";
import { HostChoiceOverlay, useHostChoice } from "./HostChoice";
import { NewFactoryOverlay } from "./NewFactory";
import { continueWish, showNewProject } from "./newProject";
import { SetupStatus } from "./SetupStatus";
import { MissingRunner, runnerTask } from "./MissingRunner";
import { enable, SetupTab } from "./SetupTab";
import { startSetupStore, useSetup } from "./store";
import { dropTab, followTab, SETUP_TAB } from "./tabFollows";
import { WelcomeFactories } from "./WelcomeFactories";

const READY = "factory.setup.ready";

const openTab = () => maybeEditorService()?.openInput(SETUP_TAB, { preview: false });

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
      title: (input) => tx`Runner for #${runnerTask(input) ?? 0}`,
      icon: () => "warning",
    }),
    registerOverlay({ id: "factory.setup.new", component: NewFactoryOverlay }),
    registerOverlay({ id: "factory.setup.host", component: HostChoiceOverlay }),
    registerStatusItem({ id: "factory.setup", align: "left", priority: 60, component: SetupStatus }),
    provideWelcomeBand(WelcomeFactories),
    registerActions([
      {
        id: "factory.setup.new",
        title: "New Factory Project…",
        description: "Say what you want built. A team of agents plans, builds and tests it.",
        category: "Software Factory",
        icon: "hot-reload",
        keywords: ["software factory", "new project", "idea", "agents", "team"],
        run: showNewProject,
      },
      {
        id: "factory.setup.enable",
        title: "Enable Software Factory…",
        description: "Reads this project's history and shows one review before anything is written.",
        category: "Software Factory",
        icon: "hot-reload",
        keywords: ["agents", "team", "set up", "rebuild history"],
        when: "projectOpen",
        enabled: () => !useFactory.getState().factory,
        run: async () => {
          await openTab();
          const { setup, stopped, busy } = useSetup.getState();
          if (!busy && (!setup || stopped)) await enable();
        },
      },
      {
        id: "factory.setup.open",
        title: "Open the Factory Review",
        category: "Software Factory",
        when: "projectOpen",
        enabled: () => !!useSetup.getState().setup,
        run: async () => void (await openTab()),
      },
      {
        id: "factory.setup.host",
        title: "Choose Where the Factory Lives…",
        category: "Software Factory",
        when: "projectOpen",
        enabled: () => !!useSetup.getState().setup,
        run: () => useHostChoice.setState({ open: true }),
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
        id: "factory.setup.background",
        title: "Close the Factory Setup Tab",
        hidden: true,
        run: async () => void (await maybeEditorService()?.closeInput?.(SETUP_TAB.key)),
      },
      {
        id: "factory.setup.later",
        title: "Decide on the Factory Later",
        hidden: true,
        run: async () => {
          await maybeEditorService()?.closeInput?.(SETUP_TAB.key);
          notifications().notify({
            level: "info",
            title: "The review is saved",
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
          await maybeEditorService()?.closeInput?.(SETUP_TAB.key);
          await executeAction("factory.board.open");
          await executeAction("factory.lead.open");
        },
      },
    ]),
    startSetupStore(),
    followTab(),
    useProject.subscribe((s, before) => {
      if (s.project && s.project.root !== before.project?.root) void continueWish();
    }),
    useSetup.subscribe((s, before) => {
      // Told only when it finished while nobody was watching the tab.
      if (!before.setup?.reading || !s.setup || s.setup.reading || s.stopped) return;
      if (maybeEditorService()?.activeInput?.()?.key === SETUP_TAB.key || s.setup.idea !== null) return;
      notifications().notify({
        level: "info",
        title: "The factory review is ready",
        key: READY,
        actions: [{ label: "Open the Review", run: () => void executeAction("factory.setup.open") }],
      });
    }),
  ];
  void continueWish();
  return () => disposers.reverse().forEach((d) => d());
}
