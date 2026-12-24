/**
 * What can be done with a step of a task's API flow. Each is the IDE's own: the flow runs and is
 * debugged by API testing (`http.*`), its file opens in the editor, its SQL in a database console.
 */
import { create } from "zustand";
import { executeActionOrThrow, registerActions } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { HttpRunResult, TaskDetail, TaskFlow } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { editorService } from "@/workbench/contributions";
import { isOpenHere, switchCheckout } from "@/workbench/switchCheckout";
import { askLeadAbout } from "../board/leadAsk";
import { worded } from "../shared/hostWords";
import { taskName } from "../shared/names";
import { loadTask, refused, useFactory } from "../store";
import { flowsOf, failedStep, routeOf } from "./flows";
import { arrive } from "./open";
import { openTaskSubView } from "./taskViews";

interface FlowRef {
  task: number;
  /** The flow, as the task's record names it. */
  file: string;
}
interface StepRef extends FlowRef {
  /** 0-based, in the flow's own steps. */
  step: number;
}
interface RunRef extends FlowRef {
  /** The request of the file to go on from. */
  from?: number | null;
  env?: string | null;
  /** Start the API of the task's workspace first. */
  start?: boolean;
}

interface Asked {
  state: "running" | "noApi" | "failed";
  why?: string;
}

/** What the view says about a run asked for here, by flow: that it is under way, or why it did not start. */
export const useFlowAsks = create<{ byFlow: Readonly<Record<string, Asked>> }>(() => ({ byFlow: {} }));
export const askKey = ({ task, file }: FlowRef) => `${task}:${file}`;

const ask = (key: string, value: Asked | null) =>
  useFlowAsks.setState((s) => {
    const { [key]: _, ...rest } = s.byFlow;
    return { byFlow: value ? { ...rest, [key]: value } : rest };
  });

const why = (error: unknown) => worded(error instanceof Error ? error.message : String(error));

async function flowAt({ task, file }: FlowRef): Promise<{ detail: TaskDetail; flow: TaskFlow; path: string }> {
  const detail = useFactory.getState().details.get(task) ?? (await loadTask(task));
  const flow = flowsOf(detail).find((f) => f.file === file);
  if (!flow?.path) throw new Error(tx`${file} is not on this computer any more`);
  return { detail, flow, path: flow.path };
}

const workspaceOf = ({ workspace }: TaskDetail) => (workspace.state === "ready" ? workspace.path : null);

/** Where the task's own result answers now. */
export const addressOf = ({ workspace }: TaskDetail) =>
  workspace.running && /^https?:\/\//.test(workspace.running) ? workspace.running.replace(/\/+$/, "") : null;

const isInside = (path: string, folder: string) => path.startsWith(`${folder.replace(/\/+$/, "")}/`);

/**
 * Does `action` in the checkout that has the task's files, going there when the window shows
 * another one: its run configurations and its debugger are the ones that serve these files.
 */
async function inWorkspace(detail: TaskDetail, path: string, action: string, arg: unknown): Promise<void> {
  const folder = workspaceOf(detail);
  // The files of a task that landed are the project's own.
  if (!folder || !isInside(path, folder) || isOpenHere(folder)) return executeActionOrThrow(action, arg);
  const task = detail.card.id;
  const from = useProject.getState().project?.root ?? "";
  const go = { task, from, action, arg };
  const shown = await switchCheckout(folder, detail.workspace.branch ?? detail.card.title, () => arriveAnd(go), {
    action: "factory.flows.arrive",
    arg: go,
  });
  if (shown === false) throw new Error(tx`The files of ${taskName(task)} could not be opened here.`);
}

interface Arrival {
  task: number;
  from: string;
  action: string;
  arg: unknown;
}

async function arriveAnd({ task, from, action, arg }: Arrival): Promise<void> {
  await arrive(task, from);
  await executeActionOrThrow(action, arg).catch((e: unknown) => refused("Can't do this with the flow", e));
}

const unreachable = (result: HttpRunResult) =>
  result.results.some(
    (r) => r.status === null && /connection refused|tcp connect|error trying to connect/i.test(r.error ?? ""),
  );

/**
 * Runs the flow, or goes on from a step with the values the last run left. Only the API of the
 * task's own files proves something of it, so without one it is offered to start it.
 */
async function runFlow({ start, from = null, env = null, ...ref }: RunRef): Promise<void> {
  const key = askKey(ref);
  ask(key, { state: "running" });
  try {
    const { detail, path } = await flowAt(ref);
    const folder = workspaceOf(detail);
    const address = addressOf(detail);
    const elsewhere = !!folder && isInside(path, folder) && !isOpenHere(folder);
    if (elsewhere && !address) {
      if (!start) return ask(key, { state: "noApi" });
      await inWorkspace(detail, path, "http.runFlow", { path, from, env });
      return ask(key, null);
    }
    let answered = true;
    const onResult = (result: HttpRunResult) => void (answered = !unreachable(result));
    await executeActionOrThrow("http.runFlow", { path, from, env, address, onResult });
    ask(key, answered ? null : { state: "noApi" });
  } catch (error) {
    ask(key, { state: "failed", why: why(error) });
  }
}

async function openFile({ step, ...ref }: FlowRef & { step?: number }): Promise<void> {
  try {
    const { flow, path } = await flowAt(ref);
    const line = step === undefined ? undefined : flow.steps[step]?.line;
    await editorService().openFile(path, {
      focus: true,
      selection: line === undefined ? undefined : { line, col: 0 },
    });
  } catch (error) {
    refused("Can't open the flow's file", error);
  }
}

/** The API under the debugger, stopped where the Tester found what goes wrong, else in the step's handler. */
async function debugStep({ step, ...ref }: StepRef): Promise<void> {
  try {
    const { detail, flow, path } = await flowAt(ref);
    const root = path.slice(0, -(flow.file.length + 1));
    const stop = flow.run?.stop && !flow.run.stale ? flow.run.stop : null;
    await inWorkspace(detail, path, "http.debugFlowStep", {
      path,
      step,
      stop: stop && { path: `${root}/${stop.path}`, line: stop.line },
    });
  } catch (error) {
    refused("Can't debug this step", error);
  }
}

async function openHandler({ step, ...ref }: StepRef): Promise<void> {
  try {
    const { flow, path } = await flowAt(ref);
    const { method, url } = flow.steps[step]!;
    await executeActionOrThrow("http.openHandler", { method, url, root: path.slice(0, -(flow.file.length + 1)) });
  } catch (error) {
    refused("Can't open the handler", error);
  }
}

async function askTeam({ step, ...ref }: StepRef): Promise<void> {
  const detail = useFactory.getState().details.get(ref.task) ?? (await loadTask(ref.task));
  const flow = flowsOf(detail).find((f) => f.file === ref.file);
  const at = flow?.steps[step];
  if (!flow || !at) return;
  const answer = at.status === null ? "" : ` ${at.status}`;
  askLeadAbout({
    task: ref.task,
    label: tx`${flow.title}, step ${step + 1}`,
    text: `${flow.file}:${at.line + 1}\n${step + 1}. ${at.title}: ${at.method} ${routeOf(at.url)}${answer}`,
    what: "step",
  });
}

const refIn = <T extends FlowRef>(arg: unknown): T | null => {
  const ref = arg as Partial<FlowRef> | null | undefined;
  return typeof ref?.task === "number" && typeof ref.file === "string" ? (ref as T) : null;
};
/** Hidden: each needs the flow, and most a step, which the view gives. */
const onFlow = <T extends FlowRef>(id: string, title: string, run: (ref: T) => Promise<void>) => ({
  id,
  title,
  category: "Software Factory",
  hidden: true,
  when: "projectOpen",
  run: async ({ arg }: { arg?: unknown }) => {
    const ref = refIn<T>(arg);
    if (ref) await run(ref);
  },
});

export const registerFlowActions = () =>
  registerActions([
    {
      // `{ task?, path?, step? }`
      id: "factory.flows.show",
      title: "Show Flows of the Task",
      description: "Shows the API flows that prove the open task, at the step that failed.",
      category: "Software Factory",
      icon: "api-flow",
      when: "projectOpen",
      enabled: ({ arg }) =>
        typeof (arg as { task?: number } | null | undefined)?.task === "number" ||
        useFactory.getState().openTask !== null,
      run: async ({ arg }) => {
        const at = (arg ?? {}) as { task?: number; path?: string; step?: number };
        const task = at.task ?? useFactory.getState().openTask;
        if (task === null) return;
        const detail = await loadTask(task);
        const flow = flowsOf(detail).find((f) => failedStep(f.steps) !== null);
        const step = at.step ?? (flow ? (failedStep(flow.steps) ?? undefined) : undefined);
        await openTaskSubView(task, "flows", { path: at.path ?? flow?.file, step });
      },
    },
    onFlow<RunRef>("factory.flows.run", "Run Flow", runFlow),
    onFlow<StepRef>("factory.flows.openFile", "Open Flow File", openFile),
    onFlow<StepRef>("factory.flows.debug", "Debug This Step", debugStep),
    onFlow<StepRef>("factory.flows.handler", "Open Handler", openHandler),
    onFlow<StepRef>("factory.flows.ask", "Ask the Team", askTeam),
    {
      // `{ sql }`: the console is filled in, not run.
      id: "factory.flows.console",
      title: "Open in a Console",
      category: "Software Factory",
      hidden: true,
      when: "projectOpen",
      run: async ({ arg }) => {
        const { sql } = (arg ?? {}) as { sql?: string };
        if (!sql) return;
        await executeActionOrThrow("http.openConsole", { sql }).catch((e: unknown) =>
          refused("Can't open the console", e),
        );
      },
    },
    {
      // Run in a workspace's window by the frame that is about to show it.
      id: "factory.flows.arrive",
      title: "Arrive at a Task's Flow",
      category: "Software Factory",
      hidden: true,
      run: async ({ arg }) => arriveAnd(arg as Arrival),
    },
  ]);
