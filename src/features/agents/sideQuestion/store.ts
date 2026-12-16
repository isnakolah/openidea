/**
 * Side questions: `/btw <question>` in a chat, and the comments that only ask something. The
 * agent answers from the conversation beside the turn it is running; neither the question nor
 * the answer joins the conversation. `/btw` answers stay as cards above the composer until
 * dismissed, for as long as the window is open.
 */
import { create } from "zustand";
import type { AgentTask } from "@/bindings";
import { call, commands, isErrorKind, nextRequestId } from "@/platform/ipc";
import { enqueueDestination } from "../askBox/enqueue";
import { pickAgent } from "../commitMessage";
import { runOneShot } from "../oneShot";
import { homeProjectRoot, useAgents } from "../store";

export interface SideQuestion {
  /** The request answering it, which `cancelRequest` stops. */
  id: number;
  question: string;
  /** Null until answered. */
  answer: string | null;
  error: string | null;
}

const NONE: readonly SideQuestion[] = [];

const useSideQuestions = create<{ byTask: ReadonlyMap<string, readonly SideQuestion[]> }>(() => ({
  byTask: new Map(),
}));

export const useTaskSideQuestions = (task: string) => useSideQuestions((s) => s.byTask.get(task) ?? NONE);

function update(task: string, f: (list: readonly SideQuestion[]) => readonly SideQuestion[]) {
  useSideQuestions.setState((s) => {
    const byTask = new Map(s.byTask);
    const next = f(byTask.get(task) ?? NONE);
    if (next.length) byTask.set(task, next);
    else byTask.delete(task);
    return { byTask };
  });
}

/**
 * Whether the task's agent answers side questions. A chat last opened before the agent reported
 * it goes by the agent: Claude Code does.
 */
export function canAskAside(task: Pick<AgentTask, "status" | "provider" | "capabilities">): boolean {
  if (task.status === "archived") return false;
  if (task.capabilities?.sideQuestion) return true;
  const base = useAgents.getState().providers.find((p) => p.id === task.provider)?.base;
  return (base ?? task.provider) === "claude";
}

/** The question of a `/btw` message ("" when it has none yet); null when `text` isn't one. */
export function parseBtw(text: string): string | null {
  const match = /^\/btw(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return match ? (match[1] ?? "").trim() : null;
}

/** `/btw`: shows the question above the composer, then its answer. */
export async function askBtw(task: string, question: string): Promise<void> {
  const id = nextRequestId();
  update(task, (list) => [...list, { id, question, answer: null, error: null }]);
  const settle = (result: Partial<SideQuestion>) =>
    update(task, (list) => list.map((q) => (q.id === id ? { ...q, ...result } : q)));
  try {
    settle({ answer: await call(commands.agentSideQuestion(task, question, id)) });
  } catch (e) {
    // Dismissed while it was being answered: its card is gone already.
    if (!isErrorKind(e, "cancelled")) settle({ error: e instanceof Error ? e.message : String(e) });
  }
}

/** Takes a card away, and stops its answer when there is none yet. */
export function dismissSideQuestion(task: string, q: SideQuestion) {
  update(task, (list) => list.filter((x) => x.id !== q.id));
  if (q.answer === null && q.error === null) void commands.cancelRequest(q.id);
}

/** The `arg` of `agents.askAside`. */
export interface AskAsideArg {
  text: string;
  /** What a short hidden task is asked when no chat can answer; without it nobody is. */
  alone?: string;
  /** The open session that wrote this file is asked, when there is one. */
  preferSessionForPath?: string;
  /** Gets the answer; not called when nobody can answer aside. */
  onAnswer: (answer: string) => void;
}

export function isAskAsideArg(arg: unknown): arg is AskAsideArg {
  const a = arg as Partial<AskAsideArg> | null;
  return !!a && typeof a.text === "string" && typeof a.onAnswer === "function";
}

/** Asks the chat `agents.enqueue` would send to, beside its work. */
export async function askAside(arg: AskAsideArg): Promise<void> {
  const { taskId } = enqueueDestination(arg.preferSessionForPath);
  const task = taskId ? useAgents.getState().tasks.get(taskId) : undefined;
  if (task && canAskAside(task))
    return arg.onAnswer(await call(commands.agentSideQuestion(task.id, arg.text, nextRequestId())));
  const projectRoot = homeProjectRoot();
  if (!arg.alone || !projectRoot) return;
  const { tasks, providers, draft } = useAgents.getState();
  const agent = pickAgent(tasks.values(), providers, draft);
  if (!agent) return;
  const { signal } = new AbortController();
  arg.onAnswer(await runOneShot({ prompt: arg.alone, ...agent, projectRoot, signal, toolless: false }));
}
