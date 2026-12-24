/** Reads of a project that is not open. The rest of Welcome does not know the commands behind them. */
import {
  call,
  commands,
  isTauri,
  type FrontFactory,
  type ProjectFactoryAct,
  type ProjectFront,
  type RequestId,
} from "@/platform/ipc";
import { filesLeftOpen } from "./leftOff";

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
  return call(commands.projectFront(path, request, filesLeftOpen(path)));
}

/** Answers a question of its factory, or lets it go on; how the factory is then. */
export const actOnProjectFactory = (path: string, act: ProjectFactoryAct): Promise<FrontFactory> =>
  call(commands.projectFactoryAct(path, act));
