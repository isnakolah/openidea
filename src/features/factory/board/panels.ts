import { toolWindowService } from "@/workbench/contributions";

/** Whether the Lead is on screen; not before the workbench has tool windows. */
export function leadShown(): boolean {
  try {
    return toolWindowService().isVisible("factory-lead");
  } catch {
    return false;
  }
}
