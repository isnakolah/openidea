/**
 * Sessions behind the sample's people, so that following one shows the real step line. Only a
 * plain browser has them: the sample stands in for the host here, which is why it writes to the
 * Agents store directly.
 */
import type { AgentEntry, AgentTask } from "@/platform/ipc";
import { at } from "./people";
import { ROOT } from "./task-files";
import { sessionOf } from "./task42";

export interface SampleStep {
  /** What the person said before it: the step line's words. */
  title: string;
  why?: string;
  file?: string;
  line?: number;
  /** What the edit replaced, and what it wrote there. */
  was?: string;
  wrote?: string;
  command?: string;
  running?: boolean;
}

export interface SampleSession {
  name: string;
  /** The Agents session that is their work; by their name when left out. */
  id?: string;
  /** The card they work on. */
  task?: number;
  title: string;
  branch: string;
  since: string;
  steps: SampleStep[];
  /** The person's own conversation, which is over: it has no seat in the factory. */
  own?: boolean;
}

/** The Tester at the game of Coin Run, for the scene that shows it. */
export const coinTester = (id: string): SampleSession => ({
  name: "Tester-1",
  id,
  task: 7,
  title: "Check candidate A",
  branch: "factory/7-score",
  since: "14:15",
  steps: [
    { title: "Check 1: the score starts at 0", command: "visit check-1" },
    {
      title: "Check 2: collect 3 coins, score should be 30",
      why: "Jumping to the second coin",
      command: "visit check-2",
      running: true,
    },
  ],
});

const idOf = (s: SampleSession) => s.id ?? sessionOf(s.name);

const entriesOf = (s: SampleSession): AgentEntry[] => [
  { type: "user", text: s.title, attachments: [], sentMs: at(s.since) },
  ...s.steps.flatMap((step, i): AgentEntry[] => [
    { type: "agent", text: step.why ? `${step.title}. ${step.why}.` : `${step.title}.` },
    {
      type: "tool",
      id: `${idOf(s)}-${i}`,
      title: step.title,
      kind: step.file ? "edit" : "execute",
      status: step.running ? "running" : "completed",
      locations: step.file ? [`${ROOT}/${step.file}`] : [],
      output: null,
      diffs:
        step.file && step.wrote ? [{ path: `${ROOT}/${step.file}`, oldText: step.was ?? "", newText: step.wrote }] : [],
      startedMs: at(s.since) + i * 60_000,
      endedMs: step.running ? null : at(s.since) + i * 60_000 + 40_000,
      command: step.command ?? null,
      surface: step.file ? null : step.command?.startsWith("visit") ? "browser" : "terminal",
      focus: step.file ? { path: `${ROOT}/${step.file}`, line: step.line ?? null } : null,
    } as AgentEntry,
  ]),
];

const taskOf = (s: SampleSession): AgentTask =>
  ({
    projectRoot: ROOT,
    id: idOf(s),
    title: s.title,
    factory: s.own
      ? null
      : { project: "sample", member: s.name, role: s.name.split("-")[0]!.toLowerCase(), task: s.task ?? 42 },
    provider: "claude",
    model: null,
    status: s.own ? "ready" : "running",
    isolation: "worktree",
    cwd: ROOT,
    branch: s.branch,
    base: "main",
    baseCommit: null,
    error: null,
    createdMs: at(s.since),
    updatedMs: at(s.since),
    config: [],
    commands: [],
    usage: null,
    queue: [],
    capabilities: {
      images: false,
      fork: false,
      rollback: false,
      steer: true,
      backgroundTasks: false,
      contextUsage: false,
      sideQuestion: false,
    },
    resetsMs: null,
    retry: null,
    background: [],
    toolProfile: "full",
    stats: {},
    interrupted: null,
    recoveryWindowMins: null,
  }) as unknown as AgentTask;

export async function putSessions(sessions: readonly SampleSession[]): Promise<void> {
  const { useAgents } = await import("@/features/agents/store");
  useAgents.setState((s) => ({
    tasks: new Map([...s.tasks, ...sessions.map((x) => [idOf(x), taskOf(x)] as const)]),
    entries: new Map([...s.entries, ...sessions.map((x) => [idOf(x), entriesOf(x)] as const)]),
  }));
}
