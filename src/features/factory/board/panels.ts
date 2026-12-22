import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";

/** Whether the list that shows what waits for the person is on screen; not before the workbench has tool windows. */
export function agentsShown(): boolean {
  try {
    return toolWindowService().isVisible(AGENTS_WINDOW);
  } catch {
    return false;
  }
}
