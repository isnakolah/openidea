/**
 * The project's ticket-to-PR workflow (`.openidea/workflow.toml`), read again when the file
 * changes. A project without the file has none: the agent chat stays plain. The `workflowEnabled`
 * context key says whether the project has one.
 */
import { create } from "zustand";
import type { Workflow_Serialize as Workflow } from "@/bindings";
import { setContext } from "./context";
import { call, commands, isTauri, onIdeEvent } from "./ipc";
import { useProject } from "./project";

export const WORKFLOW_FILE = ".openidea/workflow.toml";

interface ProjectWorkflowState {
  workflow: Workflow | null;
  /** Why the file couldn't be read, when it couldn't. */
  error: string | null;
}

export const useProjectWorkflow = create<ProjectWorkflowState>(() => ({ workflow: null, error: null }));

function set(state: ProjectWorkflowState) {
  useProjectWorkflow.setState(state);
  setContext("workflowEnabled", state.workflow !== null);
}

const isWorkflowFile = (path: string) => path.replace(/\\/g, "/").endsWith(`/${WORKFLOW_FILE}`);

/** Keeps {@link useProjectWorkflow} and `workflowEnabled` in step with the project's file. */
export function installProjectWorkflow(): () => void {
  let generation = 0;
  const load = async () => {
    const gen = ++generation;
    if (!useProject.getState().project || !isTauri()) return set({ workflow: null, error: null });
    try {
      const workflow = await call(commands.workflowGet());
      if (gen === generation) set({ workflow, error: null });
    } catch (e) {
      if (gen === generation) set({ workflow: null, error: e instanceof Error ? e.message : String(e) });
    }
  };
  void load();
  const project = useProject.subscribe((s, prev) => {
    if (s.project?.root !== prev.project?.root) void load();
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const files = onIdeEvent("fsChanged", (e) => {
    if (![...e.created, ...e.modified, ...e.removed].some(isWorkflowFile)) return;
    clearTimeout(timer);
    timer = setTimeout(() => void load(), 100);
  });
  return () => {
    generation++;
    project();
    files();
    clearTimeout(timer);
    set({ workflow: null, error: null });
  };
}
