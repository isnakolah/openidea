/** A flow's steps beside what they did last, also when only part of the flow ran again. */
import { tx } from "@/platform/i18n";
import type { HttpStepResult } from "@/platform/ipc";
import type { FlowStep } from "./flowFile";
import { effectOf } from "./results";
import { unreached, type Run } from "./runs";
import { placesIn, stepsSent } from "./sent";
import type { Trace } from "./trace";

export interface StepRun {
  run: Run;
  step: number;
  result: HttpStepResult | null;
  /** Being sent now. */
  live: boolean;
}

/** Per flow step, the newest run that has it; null where it never ran. */
export function stepRuns(
  runs: readonly Run[],
  path: string,
  steps: readonly (Pick<FlowStep, "method" | "request"> | FlowStep)[],
): (StepRun | null)[] {
  const own = runs.filter((r) => r.info.file === path);
  // A step keeps its answer when others were put before it since.
  const whole = steps.every((s): s is FlowStep => "preamble" in s) ? steps : null;
  const places = new Map<Run, ReturnType<typeof placesIn> | null>();
  const placesOf = (r: Run) => {
    if (!places.has(r)) places.set(r, r.text === undefined || !whole ? null : placesIn(stepsSent(r.text), whole));
    return places.get(r)!;
  };
  return steps.map((s, i) => {
    for (const run of own) {
      const place = placesOf(run);
      const request = place ? place[i]?.request : (s.request ?? i);
      const step = run.info.steps.findIndex((x) => x.request === request && x.file === path);
      if (step < 0 || run.info.steps[step]!.method !== s.method) continue;
      const result = run.results[step] ?? null;
      const live = run.current === step;
      // A flow stopped before this step says nothing about it; a running one will.
      if (!result && !live && run.done) {
        if (run.info.only === null) return null;
        continue;
      }
      return { run, step, result, live };
    }
    return null;
  });
}

export interface Outcome {
  state: "running" | "passed" | "failed" | "partly" | "unreached";
  failedAt: number | null;
  passed: number;
  totalMs: number;
}

/** "Failed at step 5, 4 passed, 197 ms"; null before anything ran. */
export function outcome(list: readonly (StepRun | null)[]): Outcome | null {
  if (!list.some(Boolean)) return null;
  const failed = list.findIndex((s) => s?.result?.state === "failed");
  const passed = list.filter((s) => s?.result?.state === "passed").length;
  const running = list.some((s) => s && !s.run.done);
  return {
    state: running
      ? "running"
      : failed >= 0
        ? unreached(list[failed]!.result!)
          ? "unreached"
          : "failed"
        : passed === list.length
          ? "passed"
          : "partly",
    failedAt: failed < 0 ? null : failed,
    passed,
    totalMs: list.reduce((sum, s) => sum + (s?.result?.totalMs ?? 0), 0),
  };
}

/** What a step did in a word or two: "200, not 401", "1 row added", "read only". */
export function shortResult(
  s: StepRun | null,
  trace: Trace | null,
  step: Pick<FlowStep, "method" | "url" | "passes" | "checks">,
): string {
  if (!s) return "";
  if (s.live) return tx("sending…");
  const { result } = s;
  if (!result) return "";
  if (result.status === null) return tx("not sent");
  const expected = step.checks.find((c) => c.subject === "status" && c.op === "is")?.value;
  if (result.state === "failed") {
    if (expected && String(result.status) !== expected) return tx`${result.status}, not ${expected}`;
    const bad = result.checks.filter((c) => !c.passed).length;
    return bad ? (bad === 1 ? tx("1 check failed") : tx`${bad} checks failed`) : String(result.status);
  }
  if (/(?:log-?in|sign-?in)\/?(?:\?|$)/i.test(step.url) && result.status < 300) return tx("signed in");
  return effectOf(step.method, step.checks, trace) || String(result.status);
}

/** Where to rerun from so step `at` has its values: the step before it, or the first. */
export const rerunFrom = (at: number) => Math.max(0, at - 1);
