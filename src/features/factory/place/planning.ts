/** Before the start there is no factory yet, only what is found and planned for one. */
import type { Setup } from "@/platform/ipc";
import { useSetup } from "../setup/store";
import { useFactory } from "../store";

/** Not accepted yet; what was found can still be read after the start. */
const planningOf = (setup: Setup | null | undefined): Setup | null =>
  setup && setup.acceptedMs == null ? setup : null;

/** The setup that is open in a project without a factory. */
export const planning = (): Setup | null =>
  useFactory.getState().factory === null ? planningOf(useSetup.getState().setup) : null;

export function usePlanning(): Setup | null {
  const hasNone = useFactory((s) => s.factory === null);
  const setup = useSetup((s) => planningOf(s.setup));
  return hasNone ? setup : null;
}
