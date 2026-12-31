/** The project's flows as tests, for the Tests window. */
import { tx } from "@/platform/i18n";
import type { FlowTest, FlowTests, FlowTestStep } from "@/workbench/contributions";
import type { HttpStepResult } from "@/platform/ipc";
import { useEndpoints } from "../endpointsWindow/store";
import { endpointOf, routeName } from "./cover";
import { stepRuns } from "./flowRun";
import { openFlow } from "./open";
import { entries, loadApi, useApi, type ApiFile } from "./project";
import { lastResult, useRuns } from "./runs";
import { runFlow } from "./send";

/** Why a step failed, as a test's output says it. */
export function stepOutput(request: string, result: HttpStepResult | null): string[] {
  if (!result) return [];
  const failed = result.checks.filter((c) => !c.passed).map((c) => (c.message ? `${c.name}: ${c.message}` : c.name));
  const answer = result.status === null ? [] : [`${result.status} ${result.statusText}`.trim()];
  const why = [result.error, result.scriptError].filter((s): s is string => !!s);
  if (result.state === "skipped") return [request, "", tx("Not reached")];
  return [request, ...answer, ...(failed.length || why.length ? ["", ...failed, ...why] : [])];
}

function testOf(file: ApiFile): FlowTest {
  const { runs, flows } = useRuns.getState();
  const endpoints = entries();
  const ran = stepRuns(runs, file.path, file.flow.steps);
  const last = ran.some(Boolean) ? undefined : lastResult(flows, file);
  const steps = file.flow.steps.map((step, i): FlowTestStep => {
    const at = ran[i];
    const found = endpointOf(endpoints, step.method, step.url);
    const request = `${step.method} ${step.url}`;
    const state = at?.result?.state;
    // Before the first run of this session, what the last one of another left.
    const kept = last && (last.failedAt === null || i + 1 < last.failedAt ? "passed" : i + 1 === last.failedAt);
    return {
      title: step.title || request,
      line: step.requestLine,
      endpoint: found && { name: routeName(found), path: found.path, line: found.line },
      status: at?.live
        ? "running"
        : state === "passed" || state === "failed"
          ? state
          : kept === true
            ? "failed"
            : kept || null,
      durationMs: at?.result && state !== "skipped" ? (at.result.totalMs ?? undefined) : undefined,
      output: stepOutput(request, at?.result ?? null),
    };
  });
  return { path: file.path, title: file.title, steps };
}

export const flowTests: FlowTests = {
  load: () => {
    if (!useApi.getState().loaded) void loadApi();
  },
  list: () => useApi.getState().flows.map(testOf),
  onChange: (changed) => {
    const offs = [
      useApi.subscribe((s, prev) => void (s.flows !== prev.flows && changed())),
      useRuns.subscribe((s, prev) => void ((s.runs !== prev.runs || s.flows !== prev.flows) && changed())),
      useEndpoints.subscribe((s, prev) => void (s.endpoints !== prev.endpoints && changed())),
    ];
    return () => offs.forEach((off) => off());
  },
  run: async (paths) => {
    for (const path of paths) {
      // oxlint-disable-next-line no-await-in-loop -- in order, so one flow's data can't disturb another's
      await runFlow(path).catch(() => null);
    }
  },
  open: (path, step) => openFlow(path, step === undefined ? {} : { step }),
};
