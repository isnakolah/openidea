/** Ways into the Azure view from elsewhere in the factory: a card's band, a task's Delivery tab, what waits. */
import { create } from "zustand";
import { useProject } from "@/platform/project";
import { openWorkView } from "../board/workViews";
import { go, type AzureRoute } from "./store";

/** What the Pipelines tab shows: a run, and the pipeline whose runs it lists. */
interface PipelinesPick {
  /** The project it was picked in: another one shows nothing picked. */
  root: string | null;
  run: number | null;
  definition: number | null;
}

export const usePipelinesPick = create<PipelinesPick>(() => ({ root: null, run: null, definition: null }));

const rootNow = () => useProject.getState().project?.root ?? null;

/** Picks `change` in the Pipelines tab. */
export function pickInPipelines(change: Partial<Omit<PipelinesPick, "root">>): void {
  const s = usePipelinesPick.getState();
  const root = rootNow();
  usePipelinesPick.setState({ ...(s.root === root ? s : { run: null, definition: null }), ...change, root });
}

/** The pick of this project. */
export const usePicked = (): Omit<PipelinesPick, "root"> => {
  const root = useProject((s) => s.project?.root ?? null);
  const run = usePipelinesPick((s) => (s.root === root ? s.run : null));
  const definition = usePipelinesPick((s) => (s.root === root ? s.definition : null));
  return { run, definition };
};

/** Shows `route` in the Azure view of Work. */
export async function openAzure(route: AzureRoute): Promise<void> {
  go(route);
  await openWorkView("azure");
}

/** Shows run `run` in Pipelines, among all the runs. */
export function showRun(run: number): Promise<void> {
  pickInPipelines({ run, definition: null });
  return openAzure({ tab: "pipelines" });
}
