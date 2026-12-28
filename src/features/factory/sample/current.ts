/**
 * What a sample scene is, and the one that answers now. Scenes and the sample's client both read
 * it, so it imports neither; everybody else has it from `scene`, which chooses the first one.
 */
import type {
  CleanupReceipt,
  DesignBook,
  DesignDifferences,
  DesignVersion,
  FactoryCoverage,
  FactoryFlowRun,
  FactoryHost,
  FactoryModels,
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
import type { SessionNow } from "@/workbench/contributions";
import type { FactoryClient } from "../client";

export interface Scene {
  factory: FactorySnapshot | null;
  /** The factory that was turned off here; its record is kept. */
  off?: FactorySnapshot;
  tasks?: Record<number, TaskDetail>;
  /** Jira tickets by key. */
  tickets?: Record<string, JiraDossier>;
  /** Tasks beside those of the scene, read when their cards are opened; the board has their card and questions. */
  beside?: Record<number, () => TaskDetail>;
  /** What the team made of a ticket once it was handed over, by its card. */
  handed?: Record<number, () => Partial<TaskDetail>>;
  /** Why Jira can't be read; `tickets` is then what was read last. */
  jiraDown?: string | null;
  /** What the Lead writes when it is asked for a comment, by ticket. */
  leadDrafts?: Record<string, string>;
  design?: DesignBook;
  /** What designs change in the built screens, by the name of the state; without it nothing differs. */
  designChanges?: Record<string, DesignDifferences>;
  /** Earlier drawings of a state, by its name, newest first. */
  designVersions?: Record<string, DesignVersion[]>;
  skills?: Skill[];
  retros?: Retro[];
  health?: Health;
  /** What the account has; without it every model the team may name. */
  models?: FactoryModels[];
  /** Of today and, after it, of earlier days. */
  standups?: Standup[];
  hits?: MemoryHit[];
  setup?: Setup | null;
  hosts?: FactoryHost[];
  projects?: FactoryProject[];
  restore?: FactoryRestorePreview;
  cleanup?: CleanupReceipt;
  /** Text of proof by digest, and of changes by `task:letter`, or `task:letter:against` between two candidates. */
  texts?: Record<string, string>;
  /** What the checks of a candidate covered, by `task:letter`. */
  coverage?: Record<string, FactoryCoverage>;
  /** Recorded runs of API flows by digest. */
  flowRuns?: Record<string, FactoryFlowRun>;
  /**
   * What this scene answers in place of the sample's client. Written as a method, `this` is that
   * client: `act(action) { return action.type === "pause" ? mine() : this.act!(action); }`.
   */
  answers?: Partial<FactoryClient>;
  /**
   * What the Lead says to a message in the talk of `task`, or of setup without a task. Without an
   * answer the message stays as it is while the Lead reads it.
   */
  replies?: (asked: { task: number | null; text: string }) => string | null;
  /** What the Lead's session does while a message waits for its answer. */
  leadNow?: SessionNow;
  dark?: boolean;
  /** Shown in the light theme, whatever the window has. */
  light?: boolean;
  /** How wide the window is in the design; the test that opens the scene sets it. */
  width?: number;
  /** Opens what the screen shows, once the workbench is up. */
  open?: () => void | Promise<void>;
}

/** Built on demand, so a scene costs nothing until it is asked for. */
export type Scenes = Record<string, () => Scene>;

let current: Scene | null = null;

export const currentScene = (): Scene | null => current;

/** Makes `scene` the sample that answers. */
export const setScene = (scene: Scene | null) => void (current = scene);
