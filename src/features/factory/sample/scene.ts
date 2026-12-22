/**
 * Sample factories for a plain browser, one per screen of the design: `/?factory=Board` shows
 * the workbench as the design's Board screen does. Each area adds its screens to `scenes`.
 */
import type {
  CleanupReceipt,
  DesignBook,
  FactoryCoverage,
  FactoryFlowRun,
  FactoryHost,
  FactoryProject,
  FactoryRestorePreview,
  FactorySnapshot,
  JiraDossier,
  Health,
  MemoryHit,
  Retro,
  Setup,
  Skill,
  Standup,
  TaskDetail,
} from "@/platform/ipc";
import { isTauri } from "@/platform/ipc";
import { toolWindowService } from "@/workbench/contributions";
import { workScenes } from "./board";
import { checksScenes } from "./checks";
import { flowScenes } from "./flows";
import { healthScenes } from "./health";
import { activityScenes } from "./scenes/activity";
import { boardScenes } from "./scenes/board";
import { changesScenes } from "./scenes/changes";
import { browserScenes } from "./scenes/browser";
import { coinScenes } from "./scenes/coin";
import { designScenes } from "./scenes/design";
import { leadScenes } from "./scenes/lead";
import { manageScenes } from "./scenes/manage";
import { reviewScenes } from "./scenes/review";
import { setupScenes } from "./scenes/setup";
import { standupScenes } from "./scenes/standup";
import { taskScenes } from "./scenes/task";
import { taskPageScenes } from "./scenes/taskPage";
import { usageScenes } from "./usage";
import { ticketScenes } from "./ticket";

export interface Scene {
  factory: FactorySnapshot | null;
  /** The factory that was turned off here; its record is kept. */
  off?: FactorySnapshot;
  tasks?: Record<number, TaskDetail>;
  /** Jira tickets by key. */
  tickets?: Record<string, JiraDossier>;
  /** Why Jira can't be read; `tickets` is then what was read last. */
  jiraDown?: string | null;
  /** What the Lead writes when it is asked for a comment, by ticket. */
  leadDrafts?: Record<string, string>;
  design?: DesignBook;
  skills?: Skill[];
  retros?: Retro[];
  health?: Health;
  /** Of today and, after it, of earlier days. */
  standups?: Standup[];
  hits?: MemoryHit[];
  setup?: Setup | null;
  hosts?: FactoryHost[];
  projects?: FactoryProject[];
  restore?: FactoryRestorePreview;
  cleanup?: CleanupReceipt;
  /** Text of proof and diffs by digest or `task:letter`. */
  texts?: Record<string, string>;
  /** What the checks of a candidate covered, by `task:letter`. */
  coverage?: Record<string, FactoryCoverage>;
  /** Recorded runs of API flows by digest. */
  flowRuns?: Record<string, FactoryFlowRun>;
  dark?: boolean;
  /** Opens what the screen shows, once the workbench is up. */
  open?: () => void | Promise<void>;
}

/** Built on demand, so a scene costs nothing until it is asked for. */
export type Scenes = Record<string, () => Scene>;

const scenes: Scenes = {
  ...boardScenes,
  ...workScenes,
  ...browserScenes,
  ...taskScenes,
  ...taskPageScenes,
  ...changesScenes,
  ...checksScenes,
  ...flowScenes,
  ...usageScenes,
  ...ticketScenes,
  ...leadScenes,
  ...standupScenes,
  ...reviewScenes,
  ...activityScenes,
  ...setupScenes,
  ...manageScenes,
  ...healthScenes,
  ...designScenes,
  ...coinScenes,
};

let current: Scene | null | undefined;

export function currentScene(): Scene | null {
  if (current !== undefined) return current;
  const name = isTauri() ? null : new URLSearchParams(location.search).get("factory");
  current = (name && scenes[name]?.()) || null;
  return current;
}

/** Makes `scene` the sample that answers (tests). */
export const setScene = (scene: Scene | null) => void (current = scene);

export function startScene(): () => void {
  const scene = currentScene();
  if (!scene) return () => {};
  // The project tree and the restored tabs come first; the scene opens over them.
  const timer = setTimeout(async () => {
    if (scene.dark) document.documentElement.dataset.theme = "dark";
    // The design's screens show the factory alone, without the project tree beside it.
    toolWindowService().hide("project");
    await scene.open?.();
    // Says to whoever takes a picture that the screen is up.
    document.documentElement.dataset.factoryScene = "open";
  }, 600);
  return () => clearTimeout(timer);
}
