import { executeAction, getAction, isActionEnabled } from "@/platform/actions";
import { getContext, setContext, useContextKeys, type ContextKeys } from "@/platform/context";
import { pathKey } from "@/platform/project";

/** The folder a build names, or "" for one that builds wherever Build works. */
const folderOf = (arg: unknown): string =>
  typeof arg === "object" && arg !== null && "place" in arg && typeof arg.place === "string" ? pathKey(arg.place) : "";

/** The last before-launch build asked for in each folder, while one is still running or waiting there. */
const lastIn = new Map<string, Promise<string | null>>();

/** `build.running` is about the folder shown now, `build.runningIn` lists all of them. */
const buildsIn = (folder: string, ctx: ContextKeys): boolean =>
  folder === ""
    ? !!ctx["build.running"]
    : String(ctx["build.runningIn"] ?? "")
        .split("\n")
        .includes(folder);

// A build and its action end in the same tick. One still unanswered a tick after its folder stopped
// being built belongs to a window that was reset (its project closed): later builds must not wait
// for it. Another folder that is shown meanwhile changes nothing for it.
useContextKeys.subscribe((now, before) => {
  for (const [folder, stale] of lastIn) {
    if (!buildsIn(folder, before) || buildsIn(folder, now)) continue;
    setTimeout(() => {
      if (lastIn.get(folder) === stale && !buildsIn(folder, getContext())) lastIn.delete(folder);
    }, 0);
  }
});

/**
 * Runs a before-launch build and returns why it failed, or `null`. The builds of configurations
 * started together (a Compound) run one after another; cancelling one cancels the waiting ones.
 * Each folder has a line of its own.
 */
export function buildTask(action: string, arg: unknown): Promise<string | null> {
  const folder = folderOf(arg);
  const last = lastIn.get(folder);
  const task = last
    ? last.catch(() => null).then((error) => (error === "Build cancelled" ? error : dispatch(action, arg)))
    : dispatch(action, arg);
  lastIn.set(folder, task);
  const done = () => {
    if (lastIn.get(folder) === task) lastIn.delete(folder);
  };
  task.then(done, done);
  return task;
}

/** A build that names its folder waits for that one only. */
function canBuild(arg: unknown): boolean {
  const project = getAction("build.buildProject");
  if (!project || typeof arg !== "object" || arg === null || !("place" in arg)) return !getContext()["build.running"];
  return isActionEnabled(project, undefined, { place: arg.place });
}

/** Dispatches an awaitable build and consumes only its fresh completion status. */
async function dispatch(action: string, arg: unknown): Promise<string | null> {
  if (!getAction(action)) return "Building is not available";
  if (!canBuild(arg)) return "A build is already running";
  setContext("build.lastStatus", null);
  if (!(await executeAction(action, arg))) return "A build is already running";
  switch (getContext()["build.lastStatus"]) {
    case "success":
      return null;
    case "cancelled":
      return "Build cancelled";
    case "failed":
      return "Build failed";
    default:
      return "Build did not start";
  }
}
