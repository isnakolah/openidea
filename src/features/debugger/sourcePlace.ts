/** Which copy of the files a debug session works with: the project's, or that of a worktree. */
import type { LaunchConfig, RunConfig } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useWorkPlaces } from "@/workbench/contributions";
import { JAVA_ADAPTER, JAVA_ANALYZER_ADAPTER, KOTLIN_ADAPTER, worktreeOf } from "./java";

/** Debuggers that find a breakpoint by its class or module, whose name is the same in every copy. */
const BY_NAME = new Set([JAVA_ADAPTER, JAVA_ANALYZER_ADAPTER, KOTLIN_ADAPTER, "kotlin-lsp", "elixir-ls-debugger"]);

/**
 * `launch` with its copy named to the host, which then sends no breakpoints of the other copies and shows the
 * session's own files. Unchanged without a factory, for debuggers that go by path, and for a process that
 * was attached to by hand: nobody knows which copy it runs.
 */
export function inItsPlace(launch: LaunchConfig, runConfig: RunConfig | undefined): LaunchConfig {
  const root = useProject.getState().project?.root;
  if (!root || !BY_NAME.has(launch.adapter)) return launch;
  const worktree = worktreeOf(runConfig, root);
  if (!worktree && (!useWorkPlaces.getState().factory || (launch.request === "attach" && !runConfig))) return launch;
  try {
    const extra = JSON.parse(launch.extraJson?.trim() || "{}") as object;
    const place = { project: root, worktree: worktree ?? root };
    return { ...launch, extraJson: JSON.stringify({ ...extra, __openideaPlace: place }) };
  } catch {
    // The host says what is wrong with it.
    return launch;
  }
}
