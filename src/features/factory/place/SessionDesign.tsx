/** After the last message of a member's own session: the design its last turn drew, offered or compared. */
import { useEffect, useState } from "react";
import { hostSupports } from "@/platform/hostCommands";
import { call, commands, type AgentEntry, type AgentTask } from "@/platform/ipc";
import { DesignPeek } from "../shared/DesignPeek";
import { designOfTurn } from "../shared/designPlace";

/** The conversation as it is kept: no agent is asked for anything. */
const entriesOf = async (session: string): Promise<readonly AgentEntry[]> =>
  hostSupports("agent_conversation")
    ? (await call(commands.agentConversation(session, null))).entries
    : call(commands.agentEntries(session, null));

const OVER = new Set<AgentTask["status"]>(["ready", "archived", "failed", "limited"]);

/** `since`: when the last turn started. */
export function SessionDesign({ task, since = null }: { task: AgentTask; since?: number | null }) {
  const { id } = task;
  const isOver = !!task.factory && (OVER.has(task.status) || task.turnEnded === true);
  const turn = `${id}:${since}`;
  const [found, setFound] = useState<{ turn: string; spot: string | null } | null>(null);
  useEffect(() => {
    if (!isOver) return;
    let live = true;
    entriesOf(id).then(
      (entries) => live && setFound({ turn, spot: designOfTurn(entries) }),
      // The conversation itself says when it can't be read.
      () => {},
    );
    return () => {
      live = false;
    };
  }, [id, isOver, turn]);
  if (!isOver || found?.turn !== turn || found.spot === null) return null;
  return (
    <div data-transcript-item="">
      <DesignPeek of={`session:${id}`} spot={found.spot} />
    </div>
  );
}
