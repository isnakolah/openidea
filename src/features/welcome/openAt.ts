/** Opens a listed project and goes on in it: at a file, a commit, a task. */
import { executeAction, getAction, isActionEnabled } from "@/platform/actions";
import { getContext } from "@/platform/context";
import type { RecentProject } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { editorService } from "@/workbench/contributions";
import { openRecent } from "./recent";

const STEP_MS = 100;
const GIVE_UP_MS = 15_000;

/** Runs `id` as soon as the project that just opened can do it: its repository or factory is read first. */
async function whenReady(id: string, arg?: unknown): Promise<void> {
  const root = useProject.getState().project?.root;
  for (let waited = 0; waited < GIVE_UP_MS; waited += STEP_MS) {
    if (useProject.getState().project?.root !== root) return;
    const action = getAction(id);
    if (action && isActionEnabled(action, getContext(), arg)) break;
    // oxlint-disable-next-line no-await-in-loop -- waits for the project to load
    await new Promise((done) => setTimeout(done, STEP_MS));
  }
  const action = getAction(id);
  if (action && isActionEnabled(action, getContext(), arg)) await executeAction(id, arg);
}

/** Whether this window shows the project now; one that is open elsewhere came to the front there. */
const openHere = async (project: Pick<RecentProject, "path" | "name">) =>
  (await openRecent(project)) && useProject.getState().project !== null;

export async function openAndRun(project: Pick<RecentProject, "path" | "name">, id: string, arg?: unknown) {
  if (await openHere(project)) await whenReady(id, arg);
}

export async function openAtFile(project: Pick<RecentProject, "path" | "name">, path: string) {
  if (await openHere(project)) await editorService().openFile(path, { focus: true });
}
