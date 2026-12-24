/**
 * Reads of a project that is not open. The only place that knows the commands' names: the generated bindings
 * replace the bodies and the types here.
 */
import {
  callDesktop,
  isTauri,
  type ChangeKind,
  type DecisionOption,
  type RequestId,
  type TaskState,
} from "@/platform/ipc";
import { filesLeftOpen } from "./leftOff";

export interface FrontFile {
  path: string;
  relPath: string;
  /** Of a change. */
  status: ChangeKind | null;
}

export interface FrontQuestion {
  id: string;
  revision: number;
  task: number | null;
  by: string;
  question: string;
  options: DecisionOption[];
  /** Ids of the options that need words or a look first: they open the project at the task. */
  inWindow: string[];
}

export interface FrontWork {
  id: number;
  /** "CRT-733", "PR 12" or "#42". */
  name: string;
  title: string;
  state: TaskState;
}

export interface FrontFactory {
  paused: boolean;
  running: number;
  needsYou: number;
  question: FrontQuestion | null;
  work: FrontWork[];
  /** Tasks finished since the person last looked. */
  doneSince: number | null;
}

/** A part that could not be read. `newer`: a newer OpenIDEA ran the factory last. */
export interface FrontProblem {
  part: "files" | "changes" | "commits" | "factory";
  reason: "tooSlow" | "notAllowed" | "newer" | "unreadable";
}

export interface ProjectFront {
  files: FrontFile[];
  isRepository: boolean;
  /** `null`: no repository, or `problems` says why not. */
  changes: { total: number; files: FrontFile[] } | null;
  commits: { hash: string; shortHash: string; subject: string; author: string; timeMs: number }[];
  /** `null`: not in the factory, or `problems` says why it is not known. */
  factory: FrontFactory | null;
  problems: FrontProblem[];
}

export type ProjectFactoryAct =
  { type: "decide"; decision: string; revision: number; option: string } | { type: "resume" };

const NOTHING: ProjectFront = {
  files: [],
  isRepository: false,
  changes: null,
  commits: [],
  factory: null,
  problems: [],
};

/** Cancelled with `commands.cancelRequest(request)`. */
export function readProjectFront(path: string, request: RequestId): Promise<ProjectFront> {
  if (!isTauri()) return Promise.resolve(NOTHING);
  // Only this window's storage knows the open tabs; the backend leaves out those that are gone.
  return callDesktop<ProjectFront>("project_front", { path, request, open: filesLeftOpen(path) });
}

/** Answers a question of its factory, or lets it go on; how the factory is then. */
export function actOnProjectFactory(path: string, act: ProjectFactoryAct): Promise<FrontFactory> {
  return callDesktop<FrontFactory>("project_factory_act", { path, act });
}
