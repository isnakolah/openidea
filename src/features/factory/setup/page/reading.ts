import { AGENTS_WINDOW, pickAgent, toolWindowService } from "@/workbench/contributions";
import { ROOM_FOR_AGENTS } from "../../board/tabs";
import { LEAD_ROW } from "../../place/rows";
import { startSetup } from "../store";

/** Reads the project, or goes on where an earlier reading stopped, with the Lead beside it. */
export async function readOn(): Promise<boolean> {
  const setup = await startSetup({ idea: null, kind: null, sources: null, host: null });
  if (!setup) return false;
  pickAgent(LEAD_ROW, { quiet: true });
  if (window.innerWidth >= ROOM_FOR_AGENTS) toolWindowService().show(AGENTS_WINDOW, false);
  return true;
}
