/**
 * What a session does now at a glance: its newest step in small, and which one it is. Only to look
 * at: whoever shows it decides what a click does. Many are on screen at once, so each reads only its
 * own session, and nothing while it is out of sight.
 */
import { memo, useMemo } from "react";
import type { AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { stripAnsi } from "@/ui/ansi";
import { StepFound } from "../follow/StepPage";
import type { Step } from "../follow/steps";
import { isBusy } from "../model";
import { Picture } from "./Picture";
import { addressOf, pictureOf, resultOf } from "./result";
import { useCodePage, useLastSaid, useSessionSteps, useShownAgents } from "./session";
import { useResultState } from "./StepBody";
import { StepWords } from "./StepWords";
import { TileCode } from "./TileCode";
import styles from "./Tile.module.css";

/** Lines of an output a tile has room for. */
const TAIL = 20;

function TileOutput({ step }: { step: Step }) {
  const stateOf = useResultState();
  const result = useMemo(() => resultOf(step), [step]);
  const tail = useMemo(() => stripAnsi(result.output).trimEnd().split("\n").slice(-TAIL).join("\n"), [result.output]);
  return (
    <div className={styles.command}>
      <div className={styles.commandText}>{result.command}</div>
      <div className={styles.state} data-state={result.state}>
        {stateOf(result)}
      </div>
      {tail && (
        <div className={styles.output}>
          <pre>{tail}</pre>
        </div>
      )}
    </div>
  );
}

interface TileBodyProps {
  step: Step;
  steps: readonly Step[];
  task: AgentTask;
}

function TileFile({ step, steps, task }: TileBodyProps) {
  const tx = useTx();
  const page = useCodePage(task.id, step, steps);
  if (page === undefined) return null;
  if (page === null)
    return (
      <p className={styles.note}>{step.running ? tx("Nothing is written yet") : tx("The file is no longer there")}</p>
    );
  return <TileCode page={page} caret={isBusy(task.status) ? (page.last?.to ?? null) : null} />;
}

function TileBody(props: TileBodyProps) {
  const { step, task } = props;
  switch (step.place) {
    case "code":
      return <TileFile {...props} />;
    case "page":
    case "browser": {
      const picture = pictureOf(step);
      if (picture) return <Picture image={picture} />;
      return (
        <div className={styles.command}>
          <div className={styles.commandText}>{addressOf(step) ?? step.path}</div>
          {step.calls.map((c) => (
            <div key={c.id} className={styles.state}>
              {c.title}
            </div>
          ))}
        </div>
      );
    }
    case "find":
    case "database":
    case "api":
      return (
        <div className={styles.found}>
          <StepFound step={step} root={task.cwd} still />
        </div>
      );
    default:
      return <TileOutput step={step} />;
  }
}

function Quiet({ task }: { task: AgentTask }) {
  const tx = useTx();
  const said = useLastSaid(task.id);
  return (
    <div className={styles.note}>
      <p>{isBusy(task.status) ? tx("Reading the code…") : tx("Nothing has been done yet")}</p>
      {said && <p>{said}</p>}
    </div>
  );
}

export const Tile = memo(function Tile({ session }: { session: string }) {
  const task = useShownAgents((s) => s.tasks.get(session));
  const steps = useSessionSteps(session);
  if (!task) return null;
  const step = steps.at(-1);
  return (
    <div className={styles.tile} data-testid="session-tile" data-session={session}>
      <div className={styles.body}>
        {step ? <TileBody key={step.id} step={step} steps={steps} task={task} /> : <Quiet task={task} />}
      </div>
      {step && (
        <div className={styles.foot}>
          <StepWords steps={steps} />
        </div>
      )}
    </div>
  );
});
