/**
 * Run executors contributed by other features (Run with Coverage, Profile):
 * the executor plans what to launch, the run shows in the Run tool window like
 * any other, and the executor hears when the process exits.
 */
import { tx } from "@/platform/i18n";
import type { RunConfig } from "@/platform/ipc";
import { executeAction } from "@/platform/actions";
import { notifications, useRunExecutors, type ExecutorLaunch } from "@/workbench/contributions";
import { containerExecutorBlocked } from "./remote";
import { placeFor, placeName, type Place } from "./places";
import { prepareLaunch, startRun } from "./store";

/** Why an executor can not run `config` in `place` (`label`: its menu entry): each works on the project's own files. */
export function executorRefusal(label: string, config: RunConfig, place: Place): string | null {
  if (config.target || place === null) return null;
  const folder = placeName(place);
  return tx`${label} works only in the project, not in ${folder}`;
}

/**
 * `base`: the configuration `config` was derived from (tests selected in a run's tree), kept for reruns.
 * `asked`: where it is to run; left out, where the configuration belongs.
 */
export async function runWithExecutor(
  config: RunConfig,
  executorId: string,
  base?: RunConfig,
  asked?: Place,
): Promise<void> {
  const executor = useRunExecutors.getState().executors.get(executorId);
  if (!executor) return;
  const refusal = executorRefusal(executor.label(config.name), config, placeFor(config, asked));
  if (refusal) {
    notifications().notify({
      group: "run",
      level: "warning",
      title: refusal,
      body: tx("Run it in the project, or open that folder as a project."),
      userInitiated: true,
    });
    return;
  }
  if (!executor.checksTarget && containerExecutorBlocked(config)) return;
  // Debug runs the before-launch tasks itself.
  if (!executor.debug && !(await prepareLaunch(config))) return;
  let plan: ExecutorLaunch | null;
  try {
    plan = await executor.prepare(config);
  } catch (e) {
    notifications().notify({
      group: "run",
      level: "error",
      title: `Cannot run '${config.name}'`,
      body: e instanceof Error ? e.message : String(e),
      userInitiated: true,
    });
    return;
  }
  if (!plan) return;
  const { launch, resolved, finished, beforeStop } = plan;
  if (executor.debug) {
    await executeAction("run.debugConfig", launch);
    return;
  }
  await startRun(config, undefined, base, {
    launch,
    resolved,
    onExit: (exitCode, stopped) => finished({ exitCode, stopped }),
    beforeStop,
  });
}
