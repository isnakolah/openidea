/**
 * An existing project becomes a factory on the Work tab: `/?factory=SetupStart` with its one button, `SetupReading`
 * while the project is read, `SetupReady` with the plan, `SetupStarted` with the running board, and the others with
 * what can be missing on the way.
 */
import { executeAction } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { AGENTS_WINDOW, maybeEditorService, registerEditorKind, toolWindowService } from "@/workbench/contributions";
import { useToolWindowLayout } from "@/workbench/toolwindows/store";
import { setNow } from "../../shared/format";
import type { Scene, Scenes } from "../current";
import { tableDesign } from "../design";
import { at } from "../people";
import { fromIdea } from "../setup";
import { ALL_READ, lookOf, type SetupCase } from "../setupPlan";
import { setupWay, twoAtWork } from "../setupWay";

const NOW = "14:02";
/** The step that reads the conversations: the first cards are on the board. */
const HALFWAY = 4;

/** Loaded on demand: the store reads the sample. */
const setupStore = () => import("../../setup/store");

/** The window is called as the project of the design. */
function callItOrders() {
  const { project } = useProject.getState();
  if (project) useProject.setState({ project: { ...project, name: "orders", displayName: "orders" } });
}

/** `find` once the page has drawn it; nothing after two seconds. */
async function drawn<T>(find: () => T | null | undefined): Promise<T | null> {
  const until = performance.now() + 2000;
  let found = find();
  while (!found && performance.now() < until) {
    // oxlint-disable-next-line no-await-in-loop -- polls until the page has drawn it
    await new Promise((next) => setTimeout(next, 16));
    found = find();
  }
  return found ?? null;
}

interface Shown {
  kase?: SetupCase;
  /** How far it is; before anything was read without it. */
  from?: number | "started";
  light?: boolean;
  /** Without the Lead's window. */
  alone?: boolean;
  width?: number;
}

/** `open` runs with the project named and nothing opened yet. */
function scene({ kase = "whole", from, light = false, width }: Shown, open: (goOn: () => void) => unknown): Scene {
  setNow(at(NOW));
  const { goOn, ...way } = setupWay(kase, from ?? null);
  return {
    ...way,
    tasks: {},
    hosts: way.setup ? [way.setup.host] : undefined,
    dark: !light,
    light,
    width,
    open: async () => {
      setNow(at(NOW));
      callItOrders();
      await open(goOn);
    },
  };
}

/** The Work tab at `from`, with the Lead beside it. */
function onWork(shown: Shown, then?: (goOn: () => void) => unknown): Scene {
  return scene(shown, async (goOn) => {
    useToolWindowLayout.setState((s) => ({ sizes: { ...s.sizes, right: 380 } }));
    const [{ loadSetup }, { BOARD, openTab }] = await Promise.all([setupStore(), import("../../board/tabs")]);
    await loadSetup();
    await openTab(BOARD);
    if (shown.alone) toolWindowService().hide(AGENTS_WINDOW);
    else toolWindowService().show(AGENTS_WINDOW, false);
    await then?.(goOn);
  });
}

/** Nothing was read yet: the page with its one button. */
const startPage = (kase?: SetupCase): Scene => scene({ kase }, () => executeAction("factory.setup.enable"));

/** The plan with the popover of a card or a fact. */
const plan = (shown: Shown, open: { card: string } | { fact: "build" | "tests" }): Scene =>
  onWork({ from: ALL_READ, ...shown }, async () => {
    await drawn(() =>
      document.querySelector("fact" in open ? `[data-fact=${open.fact}]` : "[data-plan-board] [data-card]"),
    );
    (await setupStore()).useSetup.setState({ open });
  });

/** A plan that was read before the project had a repository: it gets one first, and is read again. */
function planWithoutGit(): Scene {
  const shown = onWork({ kase: "noGit", from: ALL_READ });
  let made = false;
  if (shown.setup?.facts) shown.setup.facts.git = "noRepository";
  Object.assign(shown.answers!, {
    setupLook: async () => lookOf("noGit", made),
    setupRepository: async () => void (made = true),
  });
  return shown;
}

/** The plan of a project where finished work is merged here, not sent out as a pull request. */
function planThatMerges(light = false): Scene {
  const shown = onWork({ from: ALL_READ, light });
  const { delegation } = shown.setup!;
  shown.setup!.delegation = { ...delegation, autoLand: true, landing: { type: "merge" } };
  return shown;
}

/** Work was found, and none of it is the team's yet. */
function nobodysPlan(): Scene {
  const shown = onWork({ from: ALL_READ });
  for (const f of shown.setup!.found) if (f.whose === "team") f.whose = "you";
  return shown;
}

/** Work while the project is planned from an idea, in a tab of its own. */
function plannedElsewhere(): Scene {
  const shown = onWork({});
  return { ...shown, setup: fromIdea() };
}

function startedTwo(light = false): Scene {
  const shown = onWork({ from: "started", light });
  return { ...shown, factory: twoAtWork(shown.factory!) };
}

/** A page that cannot be drawn, beside Work, which still opens. */
const pageFails = (light = false): Scene =>
  onWork({ from: "started", light }, async () => {
    const kind = "sample.fails";
    registerEditorKind({
      kind,
      component: () => {
        throw new Error("This page has no data to show");
      },
      title: () => "ORD-733",
      icon: () => "document",
      singleton: true,
    });
    await maybeEditorService()?.openInput({ kind, key: kind });
  });

const askToUndo = async () => {
  const button = await drawn(() =>
    [...document.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')].find((b) =>
      b.textContent?.startsWith("Undo the Start"),
    ),
  );
  button?.click();
};

const readOnByItself = (goOn: () => void) => {
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) goOn();
};

export const setupPageScenes: Scenes = {
  SetupFind: () =>
    scene({}, async () => {
      const { showSearchEverywhere } = await import("@/features/search/everywhere/store");
      showSearchEverywhere("all", { query: "factory" });
    }),
  SetupSettings: () => scene({}, () => executeAction("file.settings", "factory")),
  SetupStart: () => startPage(),
  SetupReading: () => onWork({ from: HALFWAY }, readOnByItself),
  SetupReady: () => onWork({ from: ALL_READ }),
  SetupDesign: () => ({ ...onWork({ from: ALL_READ }), design: tableDesign() }),
  SetupReadyLight: () => onWork({ from: ALL_READ, light: true }),
  SetupMerge: () => planThatMerges(),
  SetupMergeLight: () => planThatMerges(true),
  SetupNoTeam: nobodysPlan,
  SetupNewIdea: plannedElsewhere,
  SetupCard: () => plan({}, { card: "deposits" }),
  SetupStarted: () => onWork({ from: "started" }),
  SetupStartedTwo: () => startedTwo(),
  SetupStartedTwoLight: () => startedTwo(true),
  PageFailed: () => pageFails(),
  PageFailedLight: () => pageFails(true),
  SetupUndoLight: () => onWork({ from: "started", light: true }, askToUndo),
  SetupNoGit: () => startPage("noGit"),
  SetupPlanNoGit: planWithoutGit,
  SetupRemote: () => startPage("remote"),
  SetupTool: () => plan({ kase: "tool" }, { fact: "build" }),
  SetupFailing: () => plan({ kase: "failing" }, { fact: "tests" }),
  SetupNothing: () => onWork({ kase: "nothing", from: ALL_READ }),
  SetupNarrow: () => onWork({ from: ALL_READ, alone: true, width: 1000 }),
};
