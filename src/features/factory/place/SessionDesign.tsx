/** After the last message of a member's own session: the design its last turn drew, offered or compared. */
import { useEffect, useState } from "react";
import { hostSupports } from "@/platform/hostCommands";
import { call, commands, type AgentEntry, type AgentTask } from "@/platform/ipc";
import { DesignPeek } from "../shared/DesignPeek";
import { designInRecord, designOfTurn, type MemberTurn } from "../shared/designPlace";
import { loadTask, useFactory } from "../store";

type Known = ReturnType<typeof useFactory.getState>;

/** The conversation as it is kept: no agent is asked for anything. */
const entriesOf = async (session: string): Promise<readonly AgentEntry[]> =>
  hostSupports("agent_conversation")
    ? (await call(commands.agentConversation(session, null))).entries
    : call(commands.agentEntries(session, null));

const OVER = new Set<AgentTask["status"]>(["ready", "archived", "failed", "limited"]);

/** What everybody wrote, as far as this window has read it. */
function* messagesOf({ factory, details }: Known) {
  yield* factory?.leadTalk ?? [];
  for (const { messages } of details.values()) yield* messages;
}

function turnOf(s: Known, { id, factory: seat, updatedMs }: AgentTask, since: number | null): MemberTurn | null {
  if (!seat || since === null) return null;
  const isNow = s.factory?.members.find((m) => m.name === seat.member)?.session === id;
  return { member: seat.member, fromMs: since, toMs: isNow ? Infinity : (updatedMs ?? since) };
}

/** What the record says of the turn, see `designInRecord`. */
function recorded(s: Known, task: AgentTask, since: number | null) {
  const turn = turnOf(s, task, since);
  return turn ? designInRecord(messagesOf(s), turn) : undefined;
}

/** `since`: when the last turn started. */
export function SessionDesign({ task, since = null }: { task: AgentTask; since?: number | null }) {
  const { id } = task;
  const isOver = !!task.factory && (OVER.has(task.status) || task.turnEnded === true);
  const about = task.factory?.task ?? null;
  const turn = `${id}:${since}`;
  const told = useFactory((s) => (isOver ? recorded(s, task, since) : undefined));
  const isUntold = isOver && told === undefined;
  const [read, setRead] = useState<{ turn: string; spot: string | null } | null>(null);
  useEffect(() => {
    if (!isUntold) return;
    let live = true;
    const look = async () => {
      // What it wrote may be on a task this window has not read yet: with it the record may tell.
      if (about !== null && !useFactory.getState().details.has(about)) await loadTask(about).catch(() => undefined);
      if (!live || recorded(useFactory.getState(), task, since) !== undefined) return;
      const spot = designOfTurn(await entriesOf(id));
      if (live) setRead({ turn, spot });
    };
    // The conversation itself says when it can't be read.
    look().catch(() => undefined);
    return () => {
      live = false;
    };
    // Once for each turn, not for each change of its session.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isUntold, about, turn]);
  if (!isOver) return null;
  const spot = told === undefined ? (read?.turn === turn ? read.spot : null) : (told?.spot ?? null);
  if (spot === null) return null;
  return (
    <div data-transcript-item="">
      <DesignPeek of={`session:${id}`} spot={spot} shelf={told?.shelf} />
    </div>
  );
}
