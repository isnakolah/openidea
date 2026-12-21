/** Everything an agent sent to the API, as the user follows it: Claude's requests. */
import { create } from "zustand";
import { agentMayReveal } from "@/platform/agentReveal";
import { tx } from "@/platform/i18n";
import { writeNewFlow, failed } from "./create";
import { flowText } from "./good";
import { useProject } from "@/platform/project";
import { openAgentRequests } from "./open";
import { useApi, entries } from "./project";
import { recordedSteps, recordedTitle, type RecordedCall } from "./recording";
import { loadExchange, useRuns, type Run } from "./runs";

export interface Sent {
  key: string;
  run: Run;
  step: number;
}

/** A command that was not run, or was stopped, because it sent requests of its own. */
export interface Caught {
  taskId: string;
  command: string;
  kind: "notRun" | "stopped";
  seen: number;
  at: number;
}

export const useFollowing = create<{
  /** The newest request opens by itself. Opening another one pauses it. */
  on: boolean;
  /** The request shown; null for the newest. */
  picked: string | null;
  /** Whose requests; null for whoever sent last. */
  agent: string | null;
  caught: readonly Caught[];
}>(() => ({ on: true, picked: null, agent: null, caught: [] }));

/** The requests of one agent's session, oldest first, without what only went before to make them possible. */
export function sentBy(runs: readonly Run[], agent: string | null): Sent[] {
  return runs
    .filter((r) => r.info.agent !== null && (agent === null || r.info.agent === agent))
    .toReversed()
    .flatMap((run) =>
      run.info.steps.flatMap((s, step) =>
        s.neededBy === null &&
        run.results[step]?.state !== "skipped" &&
        (run.results[step] || run.current === step || !run.done)
          ? [{ key: `${run.info.id}:${step}`, run, step }]
          : [],
      ),
    );
}

/** Requests of one run together: a flow tried several times isn't one long list. */
export function byRun(list: readonly Sent[]): Sent[][] {
  const out: Sent[][] = [];
  for (const s of list)
    if (out.at(-1)?.[0]!.run === s.run) out.at(-1)!.push(s);
    else out.push([s]);
  return out;
}

/** Whose requests the tab shows: the picked session's, else the last one to send. */
export const shownAgent = (runs: readonly Run[], picked: string | null): string | null =>
  picked ?? runs.find((r) => r.info.agent !== null)?.info.agent ?? null;

export function summary(list: readonly Sent[]): string {
  const states = list.map((s) => s.run.results[s.step]?.state ?? null);
  const bad = states.filter((s) => s === "failed").length;
  const waiting = states.some((s) => s === null);
  const sent = list.length === 1 ? tx("1 sent") : tx`${list.length} sent`;
  return tx`${sent}, ${waiting ? tx("sending") : bad ? tx`${bad} failed` : tx("all pass")}`;
}

export const pick = (key: string) => useFollowing.setState({ picked: key, on: false });
export const followAgain = () => useFollowing.setState({ picked: null, on: true });

/** An agent starts sending: its requests show in the editor area, without taking the keyboard. */
export function followAgent(agent: string | null): void {
  useFollowing.setState({ agent });
  const { on } = useFollowing.getState();
  if (on && agentMayReveal()) openAgentRequests({ focus: false, preview: false });
}

/** Follow shows the requests of a call: the last one sent before it ended (`until`), without taking the keyboard. */
export function showFollowedRequest(call: { task: string | null; until: number | null }): void {
  const list = sentBy(useRuns.getState().runs, call.task);
  const { until } = call;
  const shown = until === null ? list.at(-1) : list.findLast((s) => (s.run.info.startedMs ?? 0) <= until);
  useFollowing.setState({ agent: call.task, picked: shown?.key ?? null, on: !shown });
  openAgentRequests({ focus: false, preview: false });
}

export const noteCaught = (c: Caught) => useFollowing.setState((s) => ({ caught: [...s.caught, c].slice(-30) }));

/** The requests as one flow: what one answered and a later one used is passed on. */
export async function saveAgentFlow(list: readonly Sent[]): Promise<void> {
  try {
    const calls: RecordedCall[] = [];
    for (const { run, step } of list) {
      const id = run.results[step]?.exchange;
      // oxlint-disable-next-line no-await-in-loop -- kept exchanges, answered from memory
      const x = id ? (useRuns.getState().exchanges[id] ?? (await loadExchange(id))) : null;
      if (x)
        calls.push({
          method: x.request.method,
          url: x.request.url,
          status: x.response?.status ?? null,
          sent: x.request.body || null,
          received: x.response?.body ?? null,
        });
    }
    const { steps } = recordedSteps(calls, entries(), useApi.getState().openapi);
    if (!steps.length) return;
    const title = recordedTitle(steps);
    await writeNewFlow(title, flowText(title, null, steps));
  } catch (e) {
    failed(tx("Cannot create the flow"))(e);
  }
}

export const installAgentRequests = () =>
  useProject.subscribe((s, p) => {
    if (s.project?.root !== p.project?.root) useFollowing.setState({ on: true, picked: null, agent: null, caught: [] });
  });
