/** What a session does at this moment, read from its task and the end of its conversation. */
import type { AgentEntry, AgentTask } from "@/bindings";
import { basename } from "@/platform/project";
import type { SessionNow, SessionStep, SessionWatch } from "@/workbench/contributions";
import { toolRunning, toolTarget, type ToolEntry } from "../follow/model";
import { loadEntries, useAgents } from "../store";

const STATE: Record<AgentTask["status"], SessionNow["state"]> = {
  starting: "starting",
  running: "running",
  needsInput: "asks",
  ready: "idle",
  archived: "idle",
  failed: "failed",
  limited: "limited",
};

const stepOf = (e: ToolEntry): SessionStep => {
  const path = toolTarget(e)?.path;
  return { kind: e.kind, tool: e.attribution?.mcpTool ?? "", file: path ? basename(path) : null };
};

const THINKS: SessionStep = { kind: "think", tool: "", file: null };

/** Everything but `heardMs`, which is about when this was seen. */
export function nowOf(task: AgentTask, entries: readonly AgentEntry[]): Omit<SessionNow, "heardMs"> {
  const state = STATE[task.status];
  const works = state === "running" || state === "starting" || state === "asks";
  let asked: string | null = null;
  let step: SessionStep | null = null;
  let said = "";
  let isLast = true;
  for (let i = entries.length - 1; works && i >= 0; i--) {
    const e = entries[i]!;
    if (e.type === "user") {
      if (e.steered) continue;
      // A turn that is over is not what it works on: the next one is only beginning.
      if (e.doneMs == null) asked = e.text;
      break;
    }
    if (e.type === "agent") said ||= e.text.trim();
    else if (e.type === "thought" && isLast) step = THINKS;
    else if (e.type === "tool" && !step && (isLast || toolRunning(e))) step = stepOf(e);
    if (e.type === "agent" || e.type === "thought" || e.type === "tool") isLast = false;
  }
  return {
    state,
    error: task.error,
    asked,
    waiting: [...(task.steering ?? []), ...task.queue].map((q) => q.prompt.text),
    step: asked === null ? null : step,
    said: asked === null ? "" : said,
    retrying: task.retry !== null,
  };
}

interface Known {
  task: AgentTask;
  entries: readonly AgentEntry[] | undefined;
  revision: number;
  now: SessionNow;
}

const known = new Map<string, Known>();

export const sessionWatch: SessionWatch = {
  read(session) {
    const s = useAgents.getState();
    const task = s.tasks.get(session);
    if (!task) {
      known.delete(session);
      return null;
    }
    const entries = s.entries.get(session);
    const revision = s.entryRevisions.get(session) ?? 0;
    const have = known.get(session);
    if (have?.task === task && have.entries === entries && have.revision === revision) return have.now;
    // What was there when it was first looked at says nothing about when that came.
    const heardMs = have?.entries ? Date.now() : (task.updatedMs ?? Date.now());
    const now = { ...nowOf(task, entries ?? []), heardMs };
    known.set(session, { task, entries, revision, now });
    return now;
  },
  subscribe: (listener) => useAgents.subscribe(listener),
  need(session) {
    const s = useAgents.getState();
    if (!s.entries.has(session) && !s.entryLoads.has(session)) void loadEntries(session);
  },
};
