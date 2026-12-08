/**
 * The test tree as an agent reads it (`run_tests`, `get_test_results`, `rerun_failed_tests`):
 * structured results of a run, capped in size, and the configurations "Rerun Failed Tests" starts.
 */
import type { RunConfig } from "@/platform/ipc";
import { baseConfigOf, failedTests, isLive, rerunFailedPlan, runtime, useRun, type RunSession } from "./store";
import { nodeStatus, type TestCounts, type TestNode, type TestResults } from "./testing/results";
import type { TestStatus } from "./testing/types";

/** Tests listed per run at most, failed ones first; the rest are counted in `omitted`. */
export const MAX_TESTS = 150;
/** Characters of one failure's message. */
const MAX_MESSAGE_CHARS = 4000;
/** Lines of a test's output that stand for its message when it reported no failure details. */
const MESSAGE_TAIL_LINES = 30;
/** Characters of all messages of a run together; later failures get their first line only. */
const MAX_MESSAGES_CHARS = 60_000;

export interface AgentTestItem {
  suite: string;
  test: string;
  status: TestStatus;
  message?: string;
  location?: { file: string; line?: number };
  durationMs?: number;
}

export interface AgentTestRun {
  runId: number | null;
  configuration: string;
  /** The process ended and its results were read in full. */
  finished: boolean;
  status: "passed" | "failed" | "running" | "stopped" | "noTests";
  exitCode: number | null;
  counts: TestCounts;
  durationMs?: number;
  tests: AgentTestItem[];
  /** Tests left out of `tests`. */
  omitted?: number;
}

const ORDER: Record<TestStatus, number> = { failed: 0, running: 1, skipped: 2, passed: 3 };

function leaves(nodes: readonly TestNode[], out: TestNode[] = []): TestNode[] {
  for (const n of nodes) {
    if (n.children.length === 0) out.push(n);
    // A suite that failed on its own (a hook, a file that would not load) with no failed test in it.
    else if (n.own === "failed" && !n.children.some((c) => nodeStatus(c) === "failed")) out.push(n);
    leaves(n.children, out);
  }
  return out;
}

/** A failed test's message: its failure details, else the end of what it printed. */
function messageOf(node: TestNode): string | undefined {
  const failure = node.failureLines ? node.output.slice(-node.failureLines) : node.output.slice(-MESSAGE_TAIL_LINES);
  const text = failure.join("\n").trim();
  if (!text) return undefined;
  return text.length > MAX_MESSAGE_CHARS ? `${text.slice(0, MAX_MESSAGE_CHARS)}…` : text;
}

/** One run's results as the agent reads them. */
export function agentTestRun(
  tests: TestResults,
  run: { runId: number | null; configuration: string; live: boolean; stopped: boolean; exitCode: number | null },
): AgentTestRun {
  const counts = tests.counts();
  const all = leaves(tests.roots)
    .map((node) => ({ node, status: nodeStatus(node) }))
    .filter((t): t is { node: TestNode; status: TestStatus } => t.status !== null)
    .sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  let budget = MAX_MESSAGES_CHARS;
  const items = all.slice(0, MAX_TESTS).map(({ node, status }): AgentTestItem => {
    const item: AgentTestItem = {
      suite: node.path.slice(0, -1).join(" › "),
      test: node.name,
      status,
    };
    if (status === "failed") {
      let message = messageOf(node);
      if (message && message.length > budget) message = message.split("\n")[0];
      if (message) {
        budget = Math.max(0, budget - message.length);
        item.message = message;
      }
    }
    if (node.location) item.location = { file: node.location.path, line: node.location.line };
    if (node.durationMs !== undefined) item.durationMs = node.durationMs;
    return item;
  });
  const finished = !run.live && tests.finished;
  const status: AgentTestRun["status"] = run.live
    ? "running"
    : counts.failed > 0
      ? "failed"
      : run.stopped
        ? "stopped"
        : counts.total === 0
          ? run.exitCode !== null && run.exitCode !== 0
            ? "failed"
            : "noTests"
          : "passed";
  const out: AgentTestRun = {
    runId: run.runId,
    configuration: run.configuration,
    finished,
    status,
    exitCode: run.exitCode,
    counts,
    tests: items,
  };
  const duration = tests.totalDurationMs();
  if (duration !== undefined) out.durationMs = duration;
  if (all.length > items.length) out.omitted = all.length - items.length;
  return out;
}

const withTests = (s: RunSession) => !!runtime(s.id)?.tests;

/** The tab showing run `runId`, or the latest run with tests. */
function sessionFor(runId: number | null): RunSession | undefined {
  const sessions = useRun.getState().sessions;
  if (runId !== null) return sessions.find((s) => s.runId === runId);
  return [...sessions].filter(withTests).sort((a, b) => b.startedAt - a.startedAt)[0];
}

/** Waits until the run's results are complete (its exit handled), or `ms` passed. */
function settled(sessionId: string, ms: number): Promise<void> {
  const done = () => {
    const s = useRun.getState().sessions.find((x) => x.id === sessionId);
    return !s || (!isLive(s) && s.endedAt !== null);
  };
  if (done() || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(finish, ms);
    const stop = useRun.subscribe(() => {
      if (done()) finish();
    });
    function finish() {
      clearTimeout(timer);
      stop();
      resolve();
    }
  });
}

/** The results of runs `runIds` (none: the latest run with tests), each waited for up to `waitMs`. */
export async function agentTestResults(runIds: readonly number[], waitMs: number): Promise<{ runs: AgentTestRun[] }> {
  const wanted = runIds.length ? [...runIds] : [null];
  const runs: AgentTestRun[] = [];
  for (const runId of wanted) {
    const found = sessionFor(runId);
    if (!found)
      throw new Error(
        runId === null
          ? "No test run in the Run tool window: run tests first"
          : `Run ${runId} is not in the Run tool window: its tab was closed or shows a later run`,
      );
    // oxlint-disable-next-line no-await-in-loop -- each run is read once its own results are complete
    await settled(found.id, waitMs);
    const session = useRun.getState().sessions.find((s) => s.id === found.id) ?? found;
    const tests = runtime(session.id)?.tests;
    if (!tests) throw new Error(`'${session.config.name}' is not a test run: it has no test tree`);
    runs.push(
      agentTestRun(tests, {
        runId: session.runId,
        configuration: session.config.name,
        live: isLive(session),
        stopped: !!session.stopped,
        exitCode: session.exitCode,
      }),
    );
  }
  return { runs };
}

/** What `rerun_failed_tests` starts: the tab of run `runId` (none: the latest with failed tests) and its configurations. */
export async function agentRerunPlan(runId: number | null): Promise<{ session: string; configs: RunConfig[] }> {
  const sessions = useRun.getState().sessions;
  const session =
    runId !== null
      ? sessions.find((s) => s.runId === runId)
      : [...sessions].filter((s) => failedTests(s.id).length > 0).sort((a, b) => b.startedAt - a.startedAt)[0];
  if (!session)
    throw new Error(runId !== null ? `Run ${runId} is not in the Run tool window` : "No test run has failed tests");
  if (isLive(session)) throw new Error(`'${session.config.name}' still runs: wait for its results first`);
  if (!failedTests(session.id).length) throw new Error(`'${session.config.name}' has no failed tests`);
  const plan = await rerunFailedPlan(session.id);
  if (!plan?.configs.length)
    throw new Error(
      `The failed tests of '${session.config.name}' can't be run on their own: run the whole configuration`,
    );
  return { session: session.id, configs: plan.configs };
}

/** Parameter of a configuration `rerun_failed_tests` starts: the tab of the run whose failed tests it runs. */
export const RERUN_SESSION_PARAM = "mcp.rerunSession";

/**
 * Where a configuration an agent starts runs: a rerun of failed tests in the tab of the run they
 * failed in, with that run's configuration as its base (as the Run tool window's Rerun Failed Tests).
 */
export function agentRerunTarget(config: RunConfig): { config: RunConfig; reuse?: string; base?: RunConfig } {
  const tab = config.params?.[RERUN_SESSION_PARAM];
  if (!tab) return { config };
  const { [RERUN_SESSION_PARAM]: _, ...params } = config.params ?? {};
  const cleaned = { ...config, params };
  const session = useRun.getState().sessions.find((s) => s.id === tab);
  if (!session) return { config: cleaned };
  return { config: cleaned, reuse: isLive(session) ? undefined : session.id, base: baseConfigOf(session) };
}
