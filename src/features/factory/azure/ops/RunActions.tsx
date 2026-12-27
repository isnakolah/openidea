/**
 * What can be done to pipelines from the Pipelines page: start a pipeline on a branch, run a
 * finished run again on its commit, cancel one that goes, and retry a stage. Each shows the exact
 * command first (`parts/Confirm`) and runs in the terminal, as the person.
 */
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import type { AdoRun, AdoTimelineRecord } from "@/platform/ipc";
import { Button, IconButton, Input } from "@/ui";
import { envOfStage } from "../delivery";
import { cancelRun, retryStage, runPipeline, type AdoProject, type AzPlan } from "../plans";
import { askFirst } from "../parts/Confirm";
import { useAzure } from "../store";
import styles from "./ops.module.css";

/** Azure DevOps takes a moment to show what changed. */
const AFTER_MS = 5_000;

/** Whether a stage named so deploys to an environment marked prod. */
function useProdStage() {
  const envs = useAzure((s) => s.config?.environments ?? null);
  return (stage: Pick<AdoTimelineRecord, "name" | "identifier">) => {
    const name = envOfStage(stage, envs?.map((e) => e.name) ?? []);
    return !!envs?.find((e) => e.name === name)?.prod;
  };
}

async function ask(plan: AzPlan, prod: boolean, onDone: () => void) {
  if (await askFirst(plan, { prod })) setTimeout(onDone, AFTER_MS);
}

const goes = (run: AdoRun) => run.status === "notStarted" || run.status === "inProgress" || run.status === "postponed";

/** Run… for the picked pipeline: a branch to run it on, main by default. */
export function RunPipeline({
  devops,
  pipeline,
  branch: first,
  onDone,
}: {
  devops: AdoProject;
  pipeline: { id: number; name: string };
  branch: string;
  onDone: () => void;
}) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [branch, setBranch] = useState(first);
  if (!open)
    return (
      <Button size="small" icon="run" onClick={() => setOpen(true)}>
        Run Pipeline…
      </Button>
    );
  const go = () => {
    if (!branch.trim()) return;
    setOpen(false);
    void ask(runPipeline(devops, pipeline, branch), false, onDone);
  };
  return (
    <form
      className={styles.inlineForm}
      aria-label={tx`Run ${pipeline.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <Input
        autoFocus
        value={branch}
        onChange={(e) => setBranch(e.target.value)}
        aria-label={tx`Branch to run ${pipeline.name} on`}
        placeholder={tx("Branch")}
      />
      <Button size="small" type="submit" icon="run" disabled={!branch.trim()}>
        Run
      </Button>
      <Button size="small" onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </form>
  );
}

/** Cancel Run while it goes; Run Again, on the same commit, once it ended. */
export function RunActions({
  devops,
  run,
  stages,
  onDone,
}: {
  devops: AdoProject;
  run: AdoRun;
  stages: readonly AdoTimelineRecord[];
  onDone: () => void;
}) {
  const prodStage = useProdStage();
  const prod = stages.some(prodStage);
  const pipeline = { id: run.definitionId, name: run.definitionName };
  if (run.status === "cancelling") return null;
  if (goes(run))
    return (
      <Button size="small" icon="stop" onClick={() => void ask(cancelRun(devops, run), prod, onDone)}>
        Cancel Run
      </Button>
    );
  // A pull request's merge commit may be gone; its run goes again on the pull request as it is now.
  const commit = run.sourceBranch.startsWith("refs/pull/") ? null : run.sourceVersion;
  return (
    <Button
      size="small"
      icon="rerun"
      onClick={() => void ask(runPipeline(devops, pipeline, run.sourceBranch, commit), prod, onDone)}
    >
      Run Again
    </Button>
  );
}

/**
 * Retry on a stage of a run that ended: a failed or canceled stage runs its failed jobs again, a
 * stage that succeeded runs all its jobs again (deploys again).
 */
export function StageRetry({
  devops,
  run,
  stage,
  className,
  onDone,
}: {
  devops: AdoProject;
  run: AdoRun;
  stage: AdoTimelineRecord;
  className?: string;
  onDone: () => void;
}) {
  const tx = useTx();
  const prodStage = useProdStage();
  if (goes(run) || run.status === "cancelling" || !stage.identifier || stage.state !== "completed") return null;
  const failed = stage.result === "failed" || stage.result === "canceled" || stage.result === "partiallySucceeded";
  if (!failed && stage.result !== "succeeded") return null;
  const ref = { name: stage.name, identifier: stage.identifier };
  return (
    <IconButton
      size="small"
      className={className}
      data-quiet={failed ? undefined : ""}
      icon={failed ? "rerun" : "restart"}
      title={failed ? tx`Retry the stage ${stage.name}` : tx`Run the stage ${stage.name} again`}
      onClick={() => void ask(retryStage(devops, run, ref, !failed), prodStage(stage), onDone)}
    />
  );
}
