/** Follows a message sent by `agents.enqueue` to its answer, for the place it was sent from. */
import type { AgentEntry, AgentTask } from "@/bindings";
import type { AgentFileEdit, EnqueueProgress } from "@/workbench/contributions";
import { isBusy } from "../model";
import { loadEntries, useAgents } from "../store";

/** What was asked, in the chat's own list: its turn, once the message is in the conversation. */
interface Sent {
  text: string;
  /** Messages with this same text that were there before it. */
  before: number;
  /** It has been seen waiting in the queue. */
  queued: boolean;
  /** The agent has been seen working on it. */
  busy: boolean;
}

const same = (a: string, b: string) => a.trim() === b.trim();
const asked = (entries: readonly AgentEntry[], text: string) =>
  entries.flatMap((e, i) => (e.type === "user" && same(e.text, text) ? [i] : []));

/** The chat's title; empty while a new chat is still called after the message that started it. */
function named(task: AgentTask | undefined, text: string): string {
  const title = task?.title ?? "";
  return text.trim().startsWith(title.replace(/(?:…|\.\.\.)$/, "")) ? "" : title;
}

/** Null while it can't be told yet: sent, but neither queued nor in the conversation. */
export function progressOf(
  task: AgentTask | undefined,
  entries: readonly AgentEntry[],
  sent: Sent,
): EnqueueProgress | null {
  const base = { taskId: task?.id ?? "", chat: named(task, sent.text), ahead: 0, reply: "", edits: [] };
  if (!task || task.status === "archived") return { ...base, state: "gone" };
  const at = asked(entries, sent.text)[sent.before];
  if (at === undefined) {
    const ahead = task.queue.findIndex((q) => same(q.prompt.text, sent.text));
    if (ahead >= 0) return { ...base, state: "queued", ahead };
    return sent.queued && !isBusy(task.status) ? { ...base, state: "gone" } : null;
  }
  const message = entries[at] as Extract<AgentEntry, { type: "user" }>;
  const next = entries.findIndex((e, i) => i > at && e.type === "user" && !e.steered);
  const ended = next >= 0 || !!message.doneMs || (sent.busy && !isBusy(task.status));
  if (!ended) return { ...base, state: "working" };
  const turn = entries.slice(at + 1, next < 0 ? undefined : next);
  return {
    ...base,
    state: "done",
    reply: turn.findLast((e) => e.type === "agent")?.text.trim() ?? "",
    edits: turn.flatMap((e): AgentFileEdit[] =>
      e.type === "tool" && e.status === "completed"
        ? e.diffs.map((d) => ({ path: String(d.path), oldText: d.oldText ?? null, newText: d.newText ?? null }))
        : [],
    ),
  };
}

/** Call before sending `text` to `taskId`; the returned function starts following it. */
export async function followMessage(
  taskId: string | null,
  text: string,
  onProgress: (p: EnqueueProgress) => void,
): Promise<(taskId: string) => void> {
  if (taskId && !useAgents.getState().entries.has(taskId)) await loadEntries(taskId).catch(() => {});
  const sent: Sent = {
    text,
    before: asked((taskId && useAgents.getState().entries.get(taskId)) || [], text).length,
    queued: false,
    busy: false,
  };
  return (id) => {
    let shown = "";
    const look = () => {
      const s = useAgents.getState();
      const task = s.tasks.get(id);
      const p = progressOf(task, s.entries.get(id) ?? [], sent);
      if (!p) return;
      sent.queued ||= p.state === "queued";
      sent.busy ||= p.state === "working" && !!task && isBusy(task.status);
      const key = `${p.state} ${p.ahead} ${p.chat}`;
      if (key === shown) return;
      shown = key;
      if (p.state === "done" || p.state === "gone") stop();
      onProgress(p);
    };
    const stop = useAgents.subscribe((s, prev) => {
      if (s.entries.get(id) !== prev.entries.get(id) || s.tasks.get(id) !== prev.tasks.get(id)) look();
    });
    look();
  };
}
