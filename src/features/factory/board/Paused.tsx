/** The factory is paused: what stopped with it, and what of this window still runs. */
import { useEffect, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, IconButton } from "@/ui";
import { runningAgentTasks, runningProcesses, stopRunningProcesses } from "@/workbench/contributions";
import { worded } from "../shared/hostWords";
import { plainNames } from "../shared/names";
import { Note } from "../shared/ui";

const LOOK_MS = 2000;

interface StillRunning {
  /** Agent sessions, by their id. */
  sessions: ReadonlySet<string>;
  /** The person's own runs, by name. */
  runs: readonly string[];
}

/** Nobody tells when one ends, so it is asked while the line shows. */
function useStillRunning(): StillRunning | null {
  const [still, setStill] = useState<StillRunning | null>(null);
  useEffect(() => {
    let gone = false;
    const look = async () => {
      const [agents, runs] = await Promise.all([
        runningAgentTasks().catch(() => []),
        runningProcesses().catch(() => []),
      ]);
      if (!gone) setStill({ sessions: new Set(agents.map((a) => a.id)), runs: runs.map((r) => r.name) });
    };
    void look();
    const timer = setInterval(() => void look(), LOOK_MS);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, []);
  return still;
}

export function Paused({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const still = useStillRunning();
  const { pausedReason, members } = factory;
  const paused = members.filter((m) => m.role !== "lead" && m.task !== null && m.state === "paused");
  // They have a moment to end their turn before they are stopped.
  const ending = paused.filter((m) => m.session !== null && still?.sessions.has(m.session)).length;
  const stopped = paused.length - ending;
  const runs = still?.runs ?? [];
  const count = runs.length;
  const names = runs.join(", ");
  const said = still
    ? [
        paused.length === 0 && tx("No agent was at work."),
        stopped > 0 && (stopped === 1 ? tx("Stopped: 1 agent.") : tx`Stopped: ${stopped} agents.`),
        ending > 0 && (ending === 1 ? tx("1 agent is ending its step.") : tx`${ending} agents are ending their step.`),
        count > 0 && (count === 1 ? tx("Still running: 1 run.") : tx`Still running: ${count} runs.`),
      ].filter(Boolean)
    : [];
  return (
    <Note
      tone="info"
      action={
        <>
          {count > 0 && (
            <IconButton
              icon="stop"
              size="small"
              title={tx`Stop ${names}`}
              data-tooltip-focus=""
              onClick={() => void stopRunningProcesses(false)}
            />
          )}
          <Button size="small" onClick={() => void executeAction("factory.resume")}>
            Resume
          </Button>
        </>
      }
    >
      <b>{tx("The factory is paused.")}</b>{" "}
      {[pausedReason ? plainNames(worded(pausedReason)) : tx("Every step so far is saved."), ...said].join(" ")}
    </Note>
  );
}
